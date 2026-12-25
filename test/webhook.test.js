import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { app } from '../src/app.js';
import { pool } from '../src/db.js';
import { build } from '../scripts/payload.js';

delete process.env.GEMINI_API_KEY; // tests use the rules, so results are repeatable
const server = app.listen(0);
const url = `http://localhost:${server.address().port}/webhook`;
after(async () => { server.close(); await pool.end(); });
const phone = () => `91${Math.floor(1e9 + Math.random() * 8e9)}`; // a new customer each time
const send = (req) => fetch(url, req);
const say = async (from, text) =>
  (await (await send(build(text, undefined, from))).json()).results[0];
const orders = async (from) => (await pool.query(
  `SELECT o.*, i.quantity, i.variant_note FROM orders o
   JOIN order_items i ON i.order_id = o.id JOIN customers c ON c.id = o.customer_id
   WHERE c.wa_id = $1 ORDER BY o.created_at`, [from])).rows;

test('TC1: valid order message creates a draft', async () => {
  assert.equal(await say(phone(), '1kg choco truffle please'), 'drafted');
});
test('TC2: repeated wamid is ignored', async () => {
  const req = build('1kg choco truffle', `wamid.repeat-${Date.now()}`, phone());
  await send(req);
  assert.deepEqual(await (await send(req)).json(), { results: ['duplicate'] });
});
test('TC3: wrong signature is rejected', async () => {
  const req = build('1kg choco truffle');
  req.headers['x-hub-signature-256'] = 'sha256=bad';
  assert.equal((await send(req)).status, 401);
});
test('TC4: chat without an order is saved only', async () => {
  assert.equal(await say(phone(), 'hello, are you open?'), 'saved');
});
test('TC16: follow-ups update the same draft', async () => {
  const from = phone();
  await say(from, '1kg choco truffle tomorrow 5 ku');
  assert.equal(await say(from, 'make it 2kg eggless'), 'updated');
  const rows = await orders(from);
  assert.equal(rows.length, 1);
  assert.equal(Number(rows[0].quantity), 2);
  assert.equal(Number(rows[0].total_amount), 1800);
  assert.equal(rows[0].variant_note, 'eggless');
  assert.equal(rows[0].delivery_at.toISOString().slice(11, 16), '11:30'); // 5 pm IST
});
test('TC17: change after confirmation is flagged, order unchanged', async () => {
  const from = phone();
  await say(from, '1kg choco truffle');
  await pool.query("UPDATE orders SET status = 'CONFIRMED' WHERE id = $1", [(await orders(from))[0].id]);
  assert.equal(await say(from, 'make it 3kg'), 'change-requested');
  assert.equal(Number((await orders(from))[0].quantity), 1);
});
