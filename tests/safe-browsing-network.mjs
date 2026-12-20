import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { launch, until, wait } from './browser.mjs';

const binary = process.argv[2];
assert(!existsSync(join(dirname(binary), 'foxium-phishing-domains.txt')),
  'Use an isolated installation without the bundled phishing list');

const browser = await launch({ binary, lang: 'en-US', backgroundNetworking: true });
try {
  await browser.tab.navigate('chrome://settings/security');
  const statusText = `(() => {
    function find(root) {
      const element = root.querySelector('#foxiumProtectionStatus');
      if (element) return element.innerText;
      for (const child of root.querySelectorAll('*')) {
        if (!child.shadowRoot) continue;
        const result = find(child.shadowRoot);
        if (result) return result;
      }
      return null;
    }
    return find(document);
  })()`;
  const status = await until(async () => {
    await wait(5000);
    const text = await browser.tab.evaluate(statusText).catch(() => null);
    if (text?.includes('CERT Polska local threat list is active')) return text;
    await browser.tab.send('Page.reload');
    return false;
  }, 90000);
  assert(status.includes('Google Safe Browsing'));
  console.log('PASS: live CERT Polska list activated without a bundled snapshot');
} finally {
  await browser.close();
}
