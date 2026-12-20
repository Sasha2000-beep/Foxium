import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { launch, until, wait } from './browser.mjs';

const binary = process.argv[2];
const fixture = process.argv[3] === '--fixture';
const server = createServer((request, response) => {
  response.writeHead(200, {'Content-Type': 'text/plain'});
  response.end('Foxium safe test response');
});
server.listen(0, '127.0.0.1');
await once(server, 'listening');
const port = server.address().port;
const nativePhishing = `http://native-phishing.example.com:${port}/foxium-chromium-fixture`;
let browser;
try {
  browser = await launch({ binary, lang: 'en-US', extraFlags: [
    '--no-proxy-server',
    '--host-resolver-rules=MAP *.example.com 127.0.0.1, MAP example.com 127.0.0.1, MAP * ~NOTFOUND',
    `--mark_as_phishing=${nativePhishing}`,
  ] });
  const settings = await browser.page();
  await settings.navigate('chrome://settings/security');
  const text = `(() => {
    function find(root) {
      const element = root.querySelector('#foxiumProtectionStatus');
      if (element) return element.innerText;
      for (const e of root.querySelectorAll('*')) {
        if (e.shadowRoot) { const result = find(e.shadowRoot); if (result) return result; }
      }
      return null;
    }
    return find(document);
  })()`;
  const status = await until(async () => {
    await wait(2000);
    const value = await settings.evaluate(text);
    if (value?.includes('CERT Polska local threat list is active')) return value;
    await settings.send('Page.reload');
    return false;
  }, 45000);
  assert(status.includes('Google Safe Browsing'));
  console.log('PASS: supplemental local list active in Security settings');
  const checks = [['Native phishing', nativePhishing, true]];
  if (fixture) checks.push(
    ['Listed domain', `http://foxium-fixture.example.com:${port}/`, true],
    ['Listed subdomain', `http://a.b.c.d.e.foxium-fixture.example.com:${port}/path?test=1`, true],
    ['Adjacent unlisted domain', `http://not-foxium-fixture.example.com:${port}/`, false],
    ['Unlisted parent domain', `http://example.com:${port}/benign`, false]);
  for (const [label, url, shouldBlock] of checks) {
    const page = await browser.page();
    const navigation = await page.send('Page.navigate', {url});
    await wait(500);
    const displayed = await page.evaluate(`(document.body?.innerText || '').slice(0,400)`).catch(() => '');
    assert.equal(navigation.errorText === 'net::ERR_BLOCKED_BY_CLIENT' && /dangerous site/i.test(displayed), shouldBlock, label);
    if (!shouldBlock) assert.match(displayed, /Foxium safe test response/, label);
    console.log('PASS:', label);
    await page.detach();
  }
} finally {
  try { await browser?.close(); } finally { server.close(); }
}
