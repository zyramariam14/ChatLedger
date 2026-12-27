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
const alerts = async () => (await fetch(`${base}/api/alerts`)).json();

test('TC33: alerts show late orders, nearly due orders and change requests', async () => {
  const name = `Alert${Date.now()}`;
  const from = `91${Math.floor(1e9 + Math.random() * 8e9)}`;
  await post('/api/simulator/send', { from, name, text: '1kg choco truffle' });
  const { orders: [order] } = await (await fetch(`${base}/api/dashboard?q=${name}`)).json();
  assert.equal((await post(`/api/orders/${order.id}/confirm`, {})).status, 200);

  // A confirmed order past its delivery time is late
  await pool.query("UPDATE orders SET delivery_at = now() - interval '1 hour' WHERE id = $1", [order.id]);
  let a = await alerts();
  assert.ok(a.overdue.some((o) => o.id === order.id));
  assert.ok(!a.dueSoon.some((o) => o.id === order.id));

  // A delivery in the next 2 hours is due soon, not late
  await pool.query("UPDATE orders SET delivery_at = now() + interval '1 hour' WHERE id = $1", [order.id]);
  a = await alerts();
  assert.ok(a.dueSoon.some((o) => o.id === order.id));
  assert.ok(!a.overdue.some((o) => o.id === order.id));

  // A change asked after confirmation raises an alert
  await post('/api/simulator/send', { from, name, text: 'make it 2kg' });
  a = await alerts();
  const change = a.changeRequests.find((r) => r.order_no === order.order_no);
  assert.ok(change);
  assert.equal(change.detail.message, 'make it 2kg');

  // Closing the review item clears the alert
  assert.equal((await post(`/api/review/${change.id}`, { action: 'dismiss', note: 'Called the customer' })).status, 200);
  a = await alerts();
  assert.ok(!a.changeRequests.some((r) => r.order_no === order.order_no));

  // A delivered order is no longer due
  assert.equal((await post(`/api/dashboard/${order.id}/stage`, { action: 'next', from: 'CONFIRMED' })).status, 200);
  assert.equal((await post(`/api/dashboard/${order.id}/stage`, { action: 'next', from: 'PREPARING' })).status, 200);
  a = await alerts();
  assert.ok(!a.dueSoon.some((o) => o.id === order.id));
});
