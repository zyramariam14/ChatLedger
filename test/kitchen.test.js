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

test('TC32: the kitchen list counts confirmed orders for the day and lists drafts apart', async () => {
  const product = (await get('/api/account/products')).find((p) => p.name === 'Chocolate Truffle Cake');
  // A day of its own, so other tests' orders are not counted
  const day = `20${40 + Math.floor(Math.random() * 50)}-0${1 + Math.floor(Math.random() * 9)}-1${Math.floor(Math.random() * 9)}`;
  const make = async (quantity, time) => (await (await post('/api/orders', {
    name: 'Kitchen', phone: `91${Math.floor(1e9 + Math.random() * 8e9)}`, delivery_at: `${day}T${time}`,
    items: [{ product_id: product.id, quantity, unit: 'kg', unit_price: '900' }],
  })).json()).id;
  const before = await get(`/api/kitchen?day=${day}`);
  const had = before.totals[0]?.quantity ?? 0;
  const late = await make(2, '18:00');
  const early = await make(1, '09:00');
  await make(5, '12:00'); // stays a draft
  for (const id of [late, early]) await post(`/api/orders/${id}/confirm`, {});
  const list = await get(`/api/kitchen?day=${day}`);
  assert.equal(list.totals[0].quantity - had, 3);
  const mine = list.orders.map((o) => o.id).filter((id) => [early, late].includes(id));
  assert.deepEqual(mine, [early, late]);
  assert.ok(list.unconfirmed.length >= 1);
});
