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
const post = (path, body) => fetch(base + path, {
  method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
const get = async (path) => (await fetch(base + path)).json();

test('TC21: filter, move through stages and see history', async () => {
  const name = `Dash${Date.now()}`;
  const from = `91${Math.floor(1e9 + Math.random() * 8e9)}`;
  await post('/api/simulator/send', { from, name, text: '1kg choco truffle' });
  const { orders: [order] } = await get(`/api/dashboard?q=${name}&status=DRAFT`);
  assert.equal(order.display_name, name);
  assert.equal((await get(`/api/dashboard?q=${name}&status=DELIVERED`)).orders.length, 0);

  assert.equal((await post(`/api/orders/${order.id}/confirm`, {})).status, 200);
  const stage = (action, current) => post(`/api/dashboard/${order.id}/stage`, { action, from: current });
  assert.equal((await stage('next', 'CONFIRMED')).status, 200);
  assert.equal((await stage('next', 'CONFIRMED')).status, 409); // stale click
  assert.equal((await stage('next', 'PREPARING')).status, 200);
  assert.equal((await stage('cancel', 'DELIVERED')).status, 409);

  const actions = (await get(`/api/dashboard/${order.id}/history`)).map((h) => h.action);
  assert.deepEqual(actions, ['CREATED', 'CONFIRMED', 'PREPARING', 'DELIVERED']);
});
