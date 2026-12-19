import assert from 'node:assert/strict';
import { existsSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { launch, until } from './browser.mjs';

const binary = process.argv[2];
const report = process.argv[3];
const marker = join(dirname(binary), 'foxium-update-disabled');
if (existsSync(marker)) throw Error('Run this test only in a clean release directory');
const browser = await launch({ binary, offline: true });
const getControls = `(() => {
  function find(root, id) {
    const direct = root.querySelector('#' + id);
    if (direct) return direct;
    for (const element of root.querySelectorAll('*')) {
      if (element.shadowRoot) {
        const found = find(element.shadowRoot, id);
        if (found) return found;
      }
    }
    return null;
  }
  const toggle = find(document, 'foxiumAutoUpdate');
  const button = find(document, 'foxiumUpdateNow');
  return {toggle, button};
})()`;
try {
  await browser.tab.navigate('chrome://settings/help');
  await until(async () => await browser.tab.evaluate(`(() => {
    const {toggle, button} = ${getControls};
    return !!toggle && !!button && !toggle.disabled && !button.disabled;
  })()`), 20000);
  assert.equal(await browser.tab.evaluate(`${getControls}.toggle.checked`), true);
  await browser.tab.evaluate(`${getControls}.toggle.click()`);
  await until(() => existsSync(marker));
  await browser.tab.evaluate(`${getControls}.toggle.click()`);
  await until(() => !existsSync(marker));
  const result = {
    url: 'chrome://settings/help',
    autoUpdateToggle: true,
    manualUpdateButton: true,
    persistedToggle: true,
    autoUpdateEnabled: !existsSync(marker),
  };
  writeFileSync(report, JSON.stringify(result, null, 2));
  console.log(result);
} finally {
  await browser.close();
}
