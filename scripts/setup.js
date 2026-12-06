'use strict';
/**
 * Opens the sheets listed in sheets.json, adds any missing columns, and optionally loads starter data.
 * (If a collection has no ID in sheets.json and SMARTSHEET_FOLDER_ID is set, its sheet is created in that folder.)
 *
 *   SMARTSHEET_ACCESS_TOKEN=... node scripts/setup.js
 *   ... node scripts/setup.js --seed seed/seed.json            (adds records that don't exist yet)
 *   ... node scripts/setup.js --seed seed/seed.json --overwrite
 *
 * The running server does the same thing automatically at startup, so this is optional.
 * It is useful to create everything once, from your own machine, before the first deploy.
 */
const fs = require('fs');
const path = require('path');
try { require('dotenv').config(); } catch (e) { /* dotenv is optional */ }
const { createStore } = require('../server');
const { COLLECTIONS } = require('../lib/schema');

(async () => {
  const args = process.argv.slice(2);
  const seedIdx = args.indexOf('--seed');
  const seedFile = seedIdx >= 0 ? (args[seedIdx + 1] || path.join(__dirname, '..', 'seed', 'seed.json')) : null;
  const overwrite = args.includes('--overwrite');
  const store = createStore({ pollMs: 3600 * 1000 });
  console.log('Connecting to Smartsheet and preparing ' + Object.keys(COLLECTIONS).length + ' sheets…');
  await store.init();
  for (const s of store.status()) console.log('  ' + s.sheet.padEnd(40) + String(s.rows).padStart(5) + ' rows  ' + s.permalink);
  if (seedFile) {
    if (!fs.existsSync(seedFile)) { console.error('Seed file not found: ' + seedFile); process.exit(1); }
    const j = JSON.parse(fs.readFileSync(seedFile, 'utf8')); const ops = Array.isArray(j) ? j : j.ops;
    const groups = {};
    for (const o of ops) { const [c, id] = String(o.path || '').split('/'); if (o.op === 'set' && COLLECTIONS[c] && id && o.data) (groups[c] = groups[c] || []).push({ id, data: o.data }); }
    let added = 0, skipped = 0;
    for (const [c, items] of Object.entries(groups)) { const r = await store.importMany(c, items, overwrite); added += r.added; skipped += r.skipped; }
    console.log('Seed: added ' + added + ', skipped ' + skipped + ' that already exist.');
  }
  store.close();
  console.log('Done. Share the sheets with anyone who should see them directly in Smartsheet.');
  process.exit(0);
})().catch((e) => { console.error('\nSetup failed: ' + e.message); process.exit(1); });
