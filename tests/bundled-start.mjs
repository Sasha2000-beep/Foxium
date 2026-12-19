import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { launch, root, until } from './browser.mjs';

const binary = process.argv[2];
const report = process.argv[3];
const key = readFileSync(join(root, 'extensions', 'Start-component-public-key.txt'), 'utf8').trim();
const extensionId = createHash('sha256').update(Buffer.from(key, 'base64')).digest('hex')
  .slice(0, 32).replace(/[0-9a-f]/g, digit => String.fromCharCode(97 + parseInt(digit, 16)));
const results = [];

for (const lang of ['ru', 'en-US']) {
  const browser = await launch({ binary, lang, offline: true });
  try {
    await browser.tab.navigate('chrome://newtab/');
    const result = await until(async () => {
      try {
        return await browser.tab.evaluate(`(async () => {
          if (chrome.runtime?.id !== '${extensionId}') return null;
          const settings = document.getElementById('open-settings');
          const shortcuts = document.querySelectorAll('img[src*="icons/"]');
          if (!settings || !shortcuts.length) return null;
          return {
            url: location.href,
            version: chrome.runtime.getManifest().version,
            title: document.title,
            icons: [...shortcuts].filter(img => img.complete && img.naturalWidth > 0).length,
            stylesLoaded: [...document.styleSheets].some(sheet => sheet.href?.endsWith('/style.css')),
            permissionHistory: await chrome.permissions.contains({ permissions: ['history'] }),
            permissionTopSites: await chrome.permissions.contains({ permissions: ['topSites'] }),
            stored: await chrome.storage.local.get(null) !== undefined,
            privacyDefaults: ['suggestions','icons','sync'].every(name =>
              document.getElementById('privacy-' + name)?.checked === false),
          };
        })()`);
      } catch {
        return null;
      }
    }, 15000);
    assert.equal(result.version, '1.14.14');
    assert.equal(result.permissionHistory, false);
    assert.equal(result.permissionTopSites, false);
    assert.equal(result.stylesLoaded, true);
    assert.equal(result.stored, true);
    assert.equal(result.privacyDefaults, true);
    assert.ok(result.icons > 0);
    const requestCount = await browser.tab.evaluate(`(async () => {
      let count = 0;
      const original = window.fetch;
      window.fetch = (...args) => { if (String(args[0]).includes('suggestqueries.google.com')) count++; return original(...args); };
      try {
        const query = document.querySelector('.search').elements.q;
        query.focus();
        query.value = 'local privacy test';
        query.dispatchEvent(new Event('input'));
        await new Promise(resolve => setTimeout(resolve, 600));
        return count;
      } finally { window.fetch = original; }
    })()`);
    assert.equal(requestCount, 0);
    result.suggestionsOptIn = true;
    results.push({ lang, profile: browser.profile, ...result });
  } finally {
    await browser.close();
  }
}
const result = { binary, extensionId, results };
writeFileSync(report, JSON.stringify(result, null, 2));
console.log(JSON.stringify(result, null, 2));
