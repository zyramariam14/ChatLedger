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

test('TC22: the seller edits a draft, and a confirmed order cannot be edited', async () => {
  const from = `91${Math.floor(1e9 + Math.random() * 8e9)}`;
  const say = (text) => call('POST', '/api/simulator/send', { from, name: `Edit${from}`, text });
  await say('1kg choco truffle');
  const { orders: [{ id }] } = await get(`/api/dashboard?q=Edit${from}`);
  const { order, items: [item] } = await get(`/api/orders/${id}`);

  const changes = { version: order.version, delivery_at: '2030-01-05T17:00', address: '5 Beach Road',
    items: [{ product_id: item.product_id, quantity: 2, unit: 'kg', unit_price: '850', variant_note: 'eggless' }] };
  assert.equal((await call('PUT', `/api/orders/${id}`, changes)).status, 200);
  const saved = await get(`/api/orders/${id}`);
  assert.equal(Number(saved.order.total_amount), 1700);
  assert.equal(saved.order.delivery_at, '2030-01-05T11:30:00.000Z');
  assert.equal(saved.order.address, '5 Beach Road');

  // The old form is now out of date
  assert.equal((await call('PUT', `/api/orders/${id}`, changes)).status, 409);
  // A follow-up message keeps the price the seller typed
  await say('make it 3kg');
  const later = await get(`/api/orders/${id}`);
  assert.equal(Number(later.order.total_amount), 2550);

  assert.equal((await call('POST', `/api/orders/${id}/confirm`, {})).status, 200);
  assert.equal((await call('PUT', `/api/orders/${id}`, { ...changes, version: later.order.version + 1 })).status, 409);
  const history = await get(`/api/dashboard/${id}/history`);
  assert.ok(history.some((h) => h.action === 'FIELD_EDITED'));
});
