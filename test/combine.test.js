import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { app } from '../src/app.js';
import { pool } from '../src/db.js';
import '../scripts/login-for-tests.js';

delete process.env.GEMINI_API_KEY;
const server = app.listen(0, '127.0.0.1');
await new Promise((resolve) => server.once('listening', resolve));
const base = `http://127.0.0.1:${server.address().port}`;
after(async () => { server.close(); await pool.end(); });
const call = (method, path, body) => fetch(base + path, {
  method, headers: { 'content-type': 'application/json' }, body: body && JSON.stringify(body) });
const get = async (path) => (await call('GET', path)).json();

test('TC31: a different day makes a second draft, and drafts can be combined and separated', async () => {
  const from = `91${Math.floor(1e9 + Math.random() * 8e9)}`;
  const say = (text) => call('POST', '/api/simulator/send', { from, name: `Two${from}`, text });
  const mine = async () => (await get(`/api/dashboard?q=Two${from}`)).orders;
  await say('1kg choco truffle for friday');
  await say('also 2kg choco truffle on sunday');
  const two = await mine();
  assert.equal(two.length, 2);
  const [a, b] = two;
  assert.equal((await get(`/api/orders/${a.id}`)).others.length, 1);

  assert.equal((await call('POST', `/api/orders/${a.id}/combine`, { from: b.id })).status, 200);
  assert.equal((await mine()).length, 1);
  const { items } = await get(`/api/orders/${a.id}`);
  assert.equal(items.length, 2);

  assert.equal((await call('POST', `/api/orders/${a.id}/separate`, { itemId: items[0].id })).status, 200);
  assert.equal((await mine()).length, 2);
});
