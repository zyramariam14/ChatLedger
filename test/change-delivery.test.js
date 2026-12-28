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

test('TC34: delivery of a confirmed order can be changed, items and price stay the same', async () => {
  const from = `91${Math.floor(1e9 + Math.random() * 8e9)}`;
  await call('POST', '/api/simulator/send', { from, name: `Move${from}`, text: '1kg choco truffle for friday' });
  const [{ id }] = (await get(`/api/dashboard?q=Move${from}`)).orders;
  const change = async (extra) => {
    const { order } = await get(`/api/orders/${id}`);
    return call('PUT', `/api/orders/${id}/delivery`, {
      version: order.version, day: '2027-01-08', time: '17:30', fulfilment: 'DELIVERY', address: '12 Lake Road', ...extra });
  };
  assert.equal((await change()).status, 409); // still a draft
  await call('POST', `/api/orders/${id}/confirm`, {});
  const before = await get(`/api/orders/${id}`);

  assert.equal((await change({ version: 0 })).status, 409);
  assert.equal((await change({ day: '' })).status, 400); // a time needs a day
  assert.equal((await change()).status, 200);
  const moved = await get(`/api/orders/${id}`);
  assert.equal(new Date(moved.order.delivery_at).toISOString(), '2027-01-08T12:00:00.000Z');
  assert.equal(moved.order.address, '12 Lake Road');
  assert.equal(moved.order.status, 'CONFIRMED');
  assert.equal(moved.order.total_amount, before.order.total_amount);
  assert.deepEqual(moved.items, before.items);

  assert.equal((await change({ time: '' })).status, 200);
  assert.equal((await get(`/api/orders/${id}`)).order.day, '2027-01-08');
});
