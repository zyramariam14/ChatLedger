import express from 'express';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { pool } from './db.js';
import { handleMessage } from './intake.js';
import { simulator } from './simulator.js';
import { handlePayment, decidePayment, linkPayment } from './payments.js';
import { review } from './review.js';
import { dashboard } from './dashboard.js';
import { alerts } from './alerts.js';
import { auth, requireLogin } from './auth.js';
import { account } from './account.js';
import { edit } from './edit.js';
import { privacy } from './privacy.js';
import { combine } from './combine.js';
import { kitchen } from './kitchen.js';
import { alerts } from './alerts.js';
import { findDate } from './reader.js';
import { fileURLToPath } from 'node:url';

function signatureOk(raw, header = '') {
  const expected = Buffer.from(
    'sha256=' + createHmac('sha256', process.env.APP_SECRET).update(raw).digest('hex'));
  const given = Buffer.from(header);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

export const app = express();
app.use('/api/auth', auth);
// Everything else under /api needs a login. The webhook is protected by its signature instead.
app.use('/api', requireLogin);
app.use('/api/account', account);
app.use('/api/orders', edit);
app.use('/api/orders', combine);
app.use('/api/simulator', simulator);
app.use('/api/review', review);
app.use('/api/dashboard', dashboard);
<<<<<<< HEAD
app.use('/api/kitchen', kitchen);
=======
>>>>>>> 960b47df8fb8ca9b2f55c1f936123a9ff4ea625a
app.use('/api/alerts', alerts);

app.get('/privacy', privacy);

// Meta's one-time endpoint check
app.get('/webhook', (req, res) => {
  if (req.query['hub.verify_token'] === process.env.VERIFY_TOKEN) {
    return res.type('text').send(String(req.query['hub.challenge']));
  }
  res.sendStatus(403);
});

// Raw body is needed because the signature covers the exact bytes
app.post('/webhook', express.raw({ type: 'application/json', limit: '8mb' }), async (req, res) => {
  if (!Buffer.isBuffer(req.body) || !signatureOk(req.body, req.get('x-hub-signature-256'))) {
    return res.sendStatus(401);
  }
  let payload;
  try { payload = JSON.parse(req.body); } catch { return res.sendStatus(400); }
  try {
    const results = [];
    for (const entry of payload.entry ?? []) {
      for (const { value } of entry.changes ?? []) {
        for (const message of value.messages ?? []) {
          if (message.type !== 'text' && message.type !== 'image') continue;
          const handle = message.type === 'image' ? handlePayment : handleMessage;
          results.push(await handle({
            phoneNumberId: value.metadata?.phone_number_id,
            contact: value.contacts?.find((c) => c.wa_id === message.from),
            message,
            raw: payload,
          }));
        }
      }
    }
    res.json({ results });
  } catch (err) {
    console.error(err);
    res.sendStatus(500);
  }
});

app.get('/api/orders', async (req, res, next) => {
  try {
    const { rows } = await pool.query(
      `SELECT o.id, o.order_no, o.status, o.total_amount, o.needs_review, c.display_name,
              string_agg(i.product_name, ', ') AS product_name
       FROM orders o JOIN customers c ON c.id = o.customer_id
       JOIN order_items i ON i.order_id = o.id
       WHERE o.vendor_id = $1
       GROUP BY o.id, c.display_name
       ORDER BY o.created_at DESC`, [req.vendorId]);
    res.json(rows);
  } catch (err) { next(err); }
});

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// One order with its items and the customer's chat
app.get('/api/orders/:id', async (req, res, next) => {
  try {
    const { id } = req.params;
    if (!UUID.test(id)) return res.sendStatus(404);
    const { rows: [order] } = await pool.query(
      `SELECT o.*, c.display_name, c.wa_id FROM orders o
       JOIN customers c ON c.id = o.customer_id WHERE o.id = $1 AND o.vendor_id = $2`, [id, req.vendorId]);
    if (!order) return res.sendStatus(404);
    const { rows: items } = await pool.query(
      'SELECT * FROM order_items WHERE order_id = $1', [id]);
    const { rows: messages } = await pool.query(
      `SELECT m.id, m.body, m.sent_at,
              EXISTS (SELECT 1 FROM field_sources f
                      WHERE f.order_id = $1 AND f.message_id = m.id) AS is_source
       FROM messages m WHERE m.customer_id = $2 ORDER BY m.sent_at, m.received_at`,
      [id, order.customer_id]);
    const { rows: flags } = await pool.query(
      "SELECT id, type, detail FROM review_items WHERE order_id = $1 AND status = 'OPEN' ORDER BY created_at",
      [id]);
    const { rows: payments } = await pool.query(
      `SELECT id, amount, utr_number, paid_at, payer_name, match_score, status
       FROM payments WHERE matched_order_id = $1 ORDER BY created_at`, [id]);
    const { rows: sources } = await pool.query(
      'SELECT field_name, message_id FROM field_sources WHERE order_id = $1 ORDER BY created_at', [id]);
    // The customer's other drafts share the same slip
    const { rows: others } = await pool.query(
      `SELECT * FROM orders WHERE customer_id = $1 AND vendor_id = $2 AND status = 'DRAFT' AND id <> $3
       ORDER BY created_at`, [order.customer_id, req.vendorId, id]);
    for (const other of others) {
      other.items = (await pool.query('SELECT * FROM order_items WHERE order_id = $1', [other.id])).rows;
    }
    // A day given without a time still fills the form's day box
    for (const o of [order, ...others]) {
      o.day = o.delivery_at ? null : findDate(String(o.delivery_text ?? '').toLowerCase(), new Date());
    }
    res.json({ order, items, messages, flags, payments, sources, others });
  } catch (err) { next(err); }
});

// Confirming locks the order and records it in the history
app.post('/api/orders/:id/confirm', async (req, res, next) => {
  // Requiring JSON stops other websites from posting here through your browser
  if (!req.is('application/json')) return res.sendStatus(415);
  if (!UUID.test(req.params.id)) return res.sendStatus(404);
  try {
    const { rows: [done] } = await pool.query(
      `WITH updated AS (
         UPDATE orders SET status = 'CONFIRMED', confirmed_at = now(),
                updated_at = now(), version = version + 1
         WHERE id = $1 AND vendor_id = $2 AND status = 'DRAFT' RETURNING id, vendor_id, order_no)
       INSERT INTO audit_log (vendor_id, entity_type, entity_id, action,
                              old_value, new_value, actor, actor_id)
       SELECT vendor_id, 'ORDER', id, 'CONFIRMED', '{"status":"DRAFT"}',
              '{"status":"CONFIRMED"}', 'VENDOR', vendor_id FROM updated
       RETURNING entity_id`, [req.params.id, req.vendorId]);
    if (!done) return res.status(409).json({ error: 'Only a draft order can be confirmed' });
    res.json({ status: 'CONFIRMED' });
  } catch (err) { next(err); }
});

app.get('/api/payments/:id/image', async (req, res, next) => {
  try {
    if (!UUID.test(req.params.id)) return res.sendStatus(404);
    const { rows: [file] } = await pool.query(
      `SELECT f.storage_path, f.mime_type FROM payments p
       JOIN media_files f ON f.id = p.media_id WHERE p.id = $1 AND p.vendor_id = $2`,
      [req.params.id, req.vendorId]);
    if (!file) return res.sendStatus(404);
    res.type(file.mime_type).sendFile(fileURLToPath(new URL(`../${file.storage_path}`, import.meta.url)));
  } catch (err) { next(err); }
});

app.post('/api/payments/:id/link', express.json(), async (req, res, next) => {
  if (!req.is('application/json')) return res.sendStatus(415);
  const { orderId } = req.body ?? {};
  if (!UUID.test(req.params.id) || !UUID.test(orderId ?? '')) return res.sendStatus(404);
  try {
    if (!(await linkPayment(req.params.id, orderId, req.vendorId))) {
      return res.status(409).json({ error: 'This payment cannot be moved to that order' });
    }
    res.json({ ok: true });
  } catch (err) { next(err); }
});

app.post('/api/payments/:id/:decision', async (req, res, next) => {
  if (!req.is('application/json')) return res.sendStatus(415);
  const { id, decision } = req.params;
  if (!UUID.test(id) || !['verify', 'reject'].includes(decision)) return res.sendStatus(404);
  try {
    if (!(await decidePayment(id, decision, req.vendorId))) {
      return res.status(409).json({ error: 'This payment has already been decided' });
    }
    res.json({ ok: true });
  } catch (err) { next(err); }
});
