'use strict';
const { createMock } = require('../test/mock-smartsheet');
const { createApp, createStore } = require('../server');
const seed = require('../seed/seed.json');
(async () => {
  const mock = createMock({ maxPageSize: 5000 });
  const srv = await mock.listen(0);
  const store = createStore({ token: 'TEST', base: 'http://127.0.0.1:' + srv.address().port, folderId: '900', sheetIds: {}, pollMs: 5000 });
  await store.init();
  const groups = {};
  for (const o of seed.ops) { const [c, id] = o.path.split('/'); (groups[c] = groups[c] || []).push({ id, data: o.data }); }
  for (const [c, items] of Object.entries(groups)) await store.importMany(c, items, true);
  const app = createApp(store, {});
  app.listen(parseInt(process.env.PORT, 10) || 3800, () => console.log('ready'));
})();
