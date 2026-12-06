'use strict';
/**
 * Try the whole app on your own computer with NO Smartsheet account.
 * Starts a pretend Smartsheet and the real server on http://localhost:3000
 *   npm run demo        then open the URL (no sign-in)
 * Data lives in memory and disappears when you stop it.
 */
const { createMock } = require('../test/mock-smartsheet');
const { createApp, createStore } = require('../server');
(async () => {
  const mock = createMock({ maxPageSize: 5000 });
  const srv = await mock.listen(0);
  const store = createStore({ token: 'TEST', base: 'http://127.0.0.1:' + srv.address().port, folderId: '900', sheetIds: {}, pollMs: 5000 });
  await store.init();
  const app = createApp(store, {});
  const port = parseInt(process.env.PORT, 10) || 3000;
  app.listen(port, () => console.log('Demo running at http://localhost:' + port + '\nTip: open /import and load seed/seed.json for sample data.'));
})();
