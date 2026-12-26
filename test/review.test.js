import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import sharp from 'sharp';
import { app } from '../src/app.js';
import { pool } from '../src/db.js';
import '../scripts/login-for-tests.js';
import { ocr } from '../src/ocr.js';
import { lookHash, distance } from '../src/imagehash.js';

delete process.env.GEMINI_API_KEY;
const server = app.listen(0, '127.0.0.1');
await new Promise((resolve) => server.once('listening', resolve));
const base = `http://127.0.0.1:${server.address().port}`;
after(async () => { server.close(); await pool.end(); });
const post = async (path, body) => fetch(base + path, {
  method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
const digits = (n) => Array.from({ length: n }, () => Math.floor(Math.random() * 10)).join('');

test('a resized copy of an image has a close look-alike hash', async () => {
  const picture = await sharp({ create: { width: 300, height: 300, channels: 3, background: '#fff' } })
    .composite([{ input: Buffer.from('<svg width="300" height="300"><rect x="30" y="40" width="120" height="200"/></svg>') }])
    .png().toBuffer();
  const smaller = await sharp(picture).resize(150).jpeg().toBuffer();
  assert.ok(distance(await lookHash(picture), await lookHash(smaller)) <= 4);
});

test('TC20: unmatched payment is linked to an order and the item resolved', async (t) => {
  const from = `91${digits(10)}`;
  const utr = `6${digits(11)}`;
  t.mock.method(ocr, 'read', async () => ({ text: `Amount: Rs 850\nUTR: ${utr}`, confidence: 0.9, engine: 'PADDLE' }));
  const send = async (extra) =>
    (await (await post('/api/simulator/send', { from, name: 'Latha', ...extra })).json()).result;
  assert.equal(await send({ text: '1kg choco truffle' }), 'drafted');
  assert.equal(await send({ image: { mime_type: 'image/png', data: Buffer.from(digits(20)).toString('base64') } }), 'unmatched');

  const list = await (await fetch(`${base}/api/review`)).json();
  const item = list.items.find((i) => i.utr_number === utr);
  const order = list.orders.find((o) => o.display_name === 'Latha');
  assert.equal((await post(`/api/payments/${item.payment_id}/link`, { orderId: order.id })).status, 200);
  assert.equal((await post(`/api/review/${item.id}`, { action: 'resolve', note: '' })).status, 400);
  assert.equal((await post(`/api/review/${item.id}`, { action: 'resolve', note: 'Part payment' })).status, 200);
  assert.equal((await post(`/api/review/${item.id}`, { action: 'dismiss', note: 'again' })).status, 409);
  const { rows: [p] } = await pool.query('SELECT matched_order_id FROM payments WHERE utr_number = $1', [utr]);
  assert.equal(p.matched_order_id, order.id);
});
