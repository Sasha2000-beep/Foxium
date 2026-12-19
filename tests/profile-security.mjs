import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { launch, wait } from './browser.mjs';

const email = 'synthetic@example.invalid';
const browser = await launch({
  binary: process.argv[2], offline: true, gui: true,
  prepare(profile) {
    mkdirSync(join(profile, 'Default'), { recursive: true });
    writeFileSync(join(profile, 'Default', 'Preferences'), JSON.stringify({
      foxium: { account_card: { provider: 'google', name: 'Test Display', email }, other_accounts: {} },
    }));
  },
});
try {
  await browser.tab.navigate('chrome://newtab/');
  await wait(2000);
} finally {
  await browser.close();
}
const prefs = JSON.parse(readFileSync(join(browser.profile, 'Default', 'Preferences'), 'utf8'));
assert.equal(typeof prefs.foxium.account_card.sealed_dpapi, 'string');
assert(!JSON.stringify(prefs.foxium.account_card).includes(email));
console.log('PASS: existing account display data migrated to DPAPI');
