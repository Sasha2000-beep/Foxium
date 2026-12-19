import assert from 'node:assert/strict';
import { launch, wait } from './browser.mjs';

const browser = await launch({ binary: process.argv[2], offline: true, lang: 'en-US' });
try {
  for (const url of ['chrome://sandbox/', 'chrome://process-internals/', 'chrome://safe-browsing/']) {
    const page = await browser.page();
    await page.navigate(url);
    await wait(500);
    const text = await page.evaluate(`(() => {
      function read(root) {
        let text = root.innerText || root.textContent || '';
        for (const element of root.querySelectorAll('*')) {
          if (element.shadowRoot) text += '\\n' + read(element.shadowRoot);
        }
        return text;
      }
      return read(document.body);
    })()`);
    const lines = text.split('\n').filter(line => /sandbox|isolation|safe browsing|enabled|disabled|API key/i.test(line));
    console.log(url, lines.slice(0, 14).join(' | '));
    assert(text.length > 0);
    await page.detach();
  }
  assert(!/Sandbox cannot access|Network service crashed/.test(browser.errors()));
} finally {
  await browser.close();
}
