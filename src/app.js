import express from 'express';
import { createHmac, timingSafeEqual } from 'node:crypto';
import { pool } from './db.js';
import { handleMessage } from './intake.js';
import { simulator } from './simulator.js';

function signatureOk(raw, header = '') {
  const expected = Buffer.from(
    'sha256=' + createHmac('sha256', process.env.APP_SECRET).update(raw).digest('hex'));
  const given = Buffer.from(header);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

export const app = express();
app.use('/api/simulator', simulator);

// Meta's one-time endpoint check
app.get('/webhook', (req, res) => {
  if (req.query['hub.verify_token'] === process.env.VERIFY_TOKEN) {
    return res.type('text').send(String(req.query['hub.challenge']));
  }
  res.sendStatus(403);
});

// Raw body is needed because the signature covers the exact bytes
app.post('/webhook', express.raw({ type: 'application/json' }), async (req, res) => {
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
          if (message.type !== 'text') continue; // screenshots come in the payment module
          results.push(await handleMessage({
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

// No login yet: the server listens on localhost only (see server.js)
app.get('/api/orders', async (_req, res, next) => {
  try {
    const { rows } = await pool.query(
      `SELECT o.id, o.order_no, o.status, o.total_amount, o.needs_review, c.display_name,
              i.product_name, i.quantity, i.unit
       FROM orders o JOIN customers c ON c.id = o.customer_id
       JOIN order_items i ON i.order_id = o.id
       ORDER BY o.created_at DESC`);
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
      `SELECT o.*, c.display_name FROM orders o
       JOIN customers c ON c.id = o.customer_id WHERE o.id = $1`, [id]);
    if (!order) return res.sendStatus(404);
    const { rows: items } = await pool.query(
      'SELECT * FROM order_items WHERE order_id = $1', [id]);
    const { rows: messages } = await pool.query(
      `SELECT m.id, m.body, m.sent_at,
              EXISTS (SELECT 1 FROM field_sources f
                      WHERE f.order_id = $1 AND f.message_id = m.id) AS is_source
       FROM messages m WHERE m.customer_id = $2 ORDER BY m.sent_at, m.received_at`,
      [id, order.customer_id]);
    res.json({ order, items, messages });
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
         WHERE id = $1 AND status = 'DRAFT' RETURNING id, vendor_id, order_no)
       INSERT INTO audit_log (vendor_id, entity_type, entity_id, action,
                              old_value, new_value, actor, actor_id)
       SELECT vendor_id, 'ORDER', id, 'CONFIRMED', '{"status":"DRAFT"}',
              '{"status":"CONFIRMED"}', 'VENDOR', vendor_id FROM updated
       RETURNING entity_id`, [req.params.id]);
    if (!done) return res.status(409).json({ error: 'Only a draft order can be confirmed' });
    res.json({ status: 'CONFIRMED' });
  } catch (err) { next(err); }
});
