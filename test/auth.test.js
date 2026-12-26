import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { app } from '../src/app.js';
import { pool } from '../src/db.js';

delete process.env.GEMINI_API_KEY;
const server = app.listen(0, '127.0.0.1');
await new Promise((resolve) => server.once('listening', resolve));
const base = `http://127.0.0.1:${server.address().port}`;
after(async () => { server.close(); await pool.end(); });

const call = (path, { cookie, body, method = body ? 'POST' : 'GET' } = {}) => fetch(base + path, {
  method, headers: { 'content-type': 'application/json', ...(cookie && { cookie }) },
  body: body && JSON.stringify(body) });
const cookieOf = (res) => res.headers.get('set-cookie')?.split(';')[0];
const unique = () => `${Date.now()}${Math.floor(Math.random() * 1e4)}`;
const register = async () => {
  const email = `test${unique()}@example.com`;
  const res = await call('/api/auth/register', { body: {
    email, password: 'right-password', businessName: 'Test Bakery', whatsappNumber: '919876500000' } });
  assert.equal(res.status, 201);
  return { email, cookie: cookieOf(res) };
};

test('TC15: a wrong password shows an error and starts no session', async () => {
  const { email } = await register();
  const bad = await call('/api/auth/login', { body: { email, password: 'wrong-password' } });
  assert.equal(bad.status, 401);
  assert.equal(bad.headers.get('set-cookie'), null);
  const good = await call('/api/auth/login', { body: { email, password: 'right-password' } });
  assert.equal(good.status, 200);
  assert.equal((await call('/api/auth/me', { cookie: cookieOf(good) })).status, 200);
});

test('five wrong passwords block further tries', async () => {
  const { email } = await register();
  const attempt = (password) => call('/api/auth/login', { body: { email, password } });
  for (let i = 0; i < 5; i++) await attempt('wrong-password');
  assert.equal((await attempt('right-password')).status, 429);
});

test('pages need a login, and a changed cookie is refused', async () => {
  const { cookie } = await register();
  for (const path of ['/api/orders', '/api/review', '/api/dashboard', '/api/account/products']) {
    assert.equal((await call(path)).status, 401);
    assert.equal((await call(path, { cookie })).status, 200);
  }
  const forged = cookie.slice(0, -1) + (cookie.endsWith('0') ? '1' : '0');
  assert.equal((await call('/api/orders', { cookie: forged })).status, 401);
});

test('a seller adds a product, gets an order, and no other seller can reach it', async () => {
  const owner = await register();
  const other = await register();
  const add = await call('/api/account/products', { cookie: owner.cookie, body: {
    name: 'Rose Milk Cake', aliases: 'rose cake', unit: 'kg', base_price: '700' } });
  assert.equal(add.status, 201);
  const sent = await (await call('/api/simulator/send', { cookie: owner.cookie, body: {
    from: `91${Math.floor(1e9 + Math.random() * 8e9)}`, name: 'Asha', text: '2kg rose cake' } })).json();
  assert.equal(sent.result, 'drafted');

  const [order] = await (await call('/api/orders', { cookie: owner.cookie })).json();
  assert.equal(Number(order.total_amount), 1400);
  assert.deepEqual(await (await call('/api/orders', { cookie: other.cookie })).json(), []);
  assert.equal((await call(`/api/orders/${order.id}`, { cookie: other.cookie })).status, 404);
  assert.equal((await call(`/api/orders/${order.id}/confirm`, { cookie: other.cookie, body: {} })).status, 409);
  assert.equal((await call(`/api/dashboard/${order.id}/stage`, {
    cookie: other.cookie, body: { action: 'cancel', from: 'DRAFT' } })).status, 409);
  assert.deepEqual(await (await call(`/api/dashboard/${order.id}/history`, { cookie: other.cookie })).json(), []);
});
