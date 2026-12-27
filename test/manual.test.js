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
const phone = () => `91${Math.floor(1e9 + Math.random() * 8e9)}`;

test('TC24: the seller creates an order by hand', async () => {
  const product = (await get('/api/account/products')).find((p) => p.name === 'Chocolate Truffle Cake');
  const items = [{ product_id: product.id, quantity: 2, unit: 'kg', unit_price: '900' }];
  assert.equal((await post('/api/orders', { name: '', phone: phone(), items })).status, 400);
  const res = await post('/api/orders', { name: 'Walk In', phone: phone(), items });
  assert.equal(res.status, 201);
  const { order, messages } = await get(`/api/orders/${(await res.json()).id}`);
  assert.equal(order.status, 'DRAFT');
  assert.equal(Number(order.total_amount), 1800);
  assert.equal(messages.length, 0);
});

test('TC25: each detail points to the message it came from', async () => {
  const from = phone();
  const say = (text) => post('/api/simulator/send', { from, name: `Src${from}`, text });
  await say('1kg choco truffle tomorrow 5 pm');
  await say('make it 2kg');
  const { orders: [{ id }] } = await get(`/api/dashboard?q=Src${from}`);
  const { items: [item], messages, sources } = await get(`/api/orders/${id}`);
  const latest = (field) => sources.filter((s) => s.field_name === field).at(-1).message_id;
  assert.equal(latest(`item:${item.product_id}`), messages[1].id);
  assert.equal(latest('delivery'), messages[0].id);
});
