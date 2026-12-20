import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { launch, until, wait } from './browser.mjs';

const binary = process.argv[2];
const report = process.argv[3];
const expectedVersion = process.argv[4] || '203';
const installedVersion = process.argv[5] || '202';
const directory = dirname(binary);
const statePath = join(directory, 'foxium-update-state.json');
const versionPath = join(directory, 'foxium-version.txt');
if (!directory.includes('FoxiumLiveUpdate-') ||
    readFileSync(versionPath, 'utf8').trim() !== installedVersion) {
  throw Error('Use an isolated live update installation');
}
const browser = await launch({ binary, gui: true, offline: true });
const getButton = `(() => {
  function find(root) {
    const direct = root.querySelector('#foxiumUpdateNow');
    if (direct) return direct;
    for (const element of root.querySelectorAll('*')) {
      if (element.shadowRoot) {
        const found = find(element.shadowRoot);
        if (found) return found;
      }
    }
    return null;
  }
  return find(document);
})()`;
const states = [];
try {
  await browser.tab.navigate('chrome://settings/help');
  await until(async () => await browser.tab.evaluate(`!!${getButton} && !${getButton}.disabled`), 20000);
  const second = await browser.page();
  await second.navigate('chrome://version/');
  await browser.tab.evaluate(`${getButton}.click()`);
  const deadline = Date.now() + 600000;
  let state;
  while (Date.now() < deadline) {
    try { state = JSON.parse(readFileSync(statePath, 'utf8')); } catch { state = null; }
    if (state && states.at(-1) !== state.state) {
      states.push(state.state);
      console.log(state.state, state.message);
    }
    if (state?.state === 'error' || state?.state === 'deferred') throw Error(state.message);
    if (state?.state === 'current' && readFileSync(versionPath, 'utf8').trim() === expectedVersion) break;
    await wait(1000);
  }
  assert.equal(readFileSync(versionPath, 'utf8').trim(), expectedVersion);
  assert.ok(states.includes('downloading'));
  assert.ok(states.includes('ready') || states.includes('installing'));
  writeFileSync(report, JSON.stringify({
    binary, profile: browser.profile, originalPid: browser.pid,
    version: Number(expectedVersion), states, updateFinished: true,
  }, null, 2));
  console.log('Live installation succeeded. Verify the restarted process.');
} finally {
  await browser.close().catch(() => {});
}
