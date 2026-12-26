import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { app } from '../src/app.js';
import { pool } from '../src/db.js';
import '../scripts/login-for-tests.js';
import { ocr } from '../src/ocr.js';
import { parseReceipt } from '../src/receipt.js';

delete process.env.GEMINI_API_KEY;
const server = app.listen(0, '127.0.0.1');
await new Promise((resolve) => server.once('listening', resolve));
const base = `http://127.0.0.1:${server.address().port}`;
after(async () => { server.close(); await pool.end(); });
const post = async (path, body) => fetch(base + path, {
  method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
const digits = (n) => Array.from({ length: n }, () => Math.floor(Math.random() * 10)).join('');

test('receipt text is picked apart', () => {
  const r = parseReceipt('Amount: Rs 1,800\nFrom: Priya S\nUTR: 412398765432\nDate: 25 Dec 2026, 4:55 pm');
  assert.deepEqual(r, { amount: 1800, utr: '412398765432', payer: 'Priya S', paidAt: '2026-12-25T16:55:00+05:30' });
});

test('TC18, TC19: payment is matched, verified by the seller, and reuse is flagged', async (t) => {
  const from = `91${digits(10)}`;
  const utr = `4${digits(11)}`;
  let text = `Amount: Rs 900\nFrom: Meena\nUTR: ${utr}\nDate: ${new Date().toDateString()}`;
  t.mock.method(ocr, 'read', async () => ({ text, confidence: 0.9 }));
  const send = async (extra) =>
    (await (await post('/api/simulator/send', { from, name: 'Meena', ...extra })).json()).result;
  const image = () => ({ image: { mime_type: 'image/png', data: Buffer.from(digits(20)).toString('base64') } });

  assert.equal(await send({ text: '1kg choco truffle' }), 'drafted');
  const first = image();
  assert.equal(await send(first), 'payment-matched');
  assert.equal(await send(first), 'duplicate-image');
  assert.equal(await send(image()), 'duplicate-utr');

  const { rows: [p] } = await pool.query('SELECT id, matched_order_id FROM payments WHERE utr_number = $1', [utr]);
  assert.equal((await post(`/api/payments/${p.id}/verify`, {})).status, 200);
  assert.equal((await post(`/api/payments/${p.id}/reject`, {})).status, 409);
  const { rows: [o] } = await pool.query('SELECT payment_status FROM orders WHERE id = $1', [p.matched_order_id]);
  assert.equal(o.payment_status, 'VERIFIED');

  text = `Amount: Rs 55\nUTR: 5${digits(11)}`;
  assert.equal(await send(image()), 'unmatched');
  text = 'blurry';
  assert.equal(await send(image()), 'unreadable');
});
