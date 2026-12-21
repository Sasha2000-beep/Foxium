import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createContext, runInContext } from 'node:vm';
import { setImmediate } from 'node:timers/promises';

const source = readFileSync(join(process.argv[2], 'components', 'translate', 'core',
  'browser', 'translate_script.cc'), 'utf8');
const script = source.match(/R"FOXIUM\(([\s\S]+?)\)FOXIUM"/)[1];

function makePage(provider, consent = true) {
  const element = { closest: () => null, isContentEditable: false, checkVisibility: () => true };
  const hidden = { ...element, checkVisibility: () => false };
  const visible = { data: ' Hello world ', isConnected: true, parentElement: element };
  const secret = { data: 'Hidden text', isConnected: true, parentElement: hidden };
  const calls = [];
  const notices = [];
  const context = createContext({
    __foxiumTranslationProvider: provider,
    AbortController, AbortSignal, URL, URLSearchParams, performance,
    navigator: { language: 'ru' }, NodeFilter: { SHOW_TEXT: 4 },
    document: { body: {}, documentElement: {}, createTreeWalker() {
      const nodes = [visible, secret];
      return { nextNode: () => nodes.shift() };
    } },
    window: { confirm: text => { notices.push(text); return consent; } },
    fetch: async (url, options) => {
      calls.push({url: url.href, credentials: options.credentials, text: options.body.get('q')});
      return { ok: true, json: async () => [[['Привет\nмир']], null, 'en'] };
    },
  });
  runInContext(script, context);
  return { api: context.cr.googleTranslate, visible, secret, calls, notices };
}

const names = ['Google Translate', 'Yandex Translate', 'DeepL', 'Microsoft Translator'];
for (const [provider, name] of names.entries()) {
  const page = makePage(provider);
  assert(page.api.translate('en', 'ru'));
  assert(page.notices[0].includes(name));
  if (provider) {
    const request = page.api.takeRequest();
    assert.equal(request.text, 'Hello world');
    assert.equal(request.source, 'en');
    assert.equal(request.target, 'ru');
    assert.equal(page.api.takeRequest(), null);
    page.api.completeRequest(request.id, true, 'Привет\nмир', 'en');
    assert.equal(page.calls.length, 0, 'Alternative provider must not call Google');
  }
  await setImmediate();
  assert.equal(page.visible.data, ' Привет\nмир ');
  assert.equal(page.secret.data, 'Hidden text');
  assert.equal(page.api.finished, true);
  if (!provider) {
    assert.equal(page.calls.length, 1);
    assert.equal(page.calls[0].credentials, 'omit');
  }
  page.api.revert();
  assert.equal(page.visible.data, ' Hello world ');
  console.log('PASS:', name);
}

const refused = makePage(1, false);
assert.equal(refused.api.translate('en', 'ru'), false);
assert.equal(refused.api.takeRequest(), null);
assert.equal(refused.visible.data, ' Hello world ');

const failed = makePage(2);
failed.api.translate('en', 'ru');
failed.api.completeRequest(failed.api.takeRequest().id, false, '', '');
await setImmediate();
assert.equal(failed.api.error, true);
assert.equal(failed.visible.data, ' Hello world ');
assert.equal(failed.calls.length, 0);
console.log('PASS: consent declined and provider failure');
