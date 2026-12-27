import express from 'express';
import { randomBytes } from 'node:crypto';
import { pool } from './db.js';

// The seller puts two drafts together, or takes one item out into its own order
export const combine = express.Router();
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TOTAL = `UPDATE orders SET
    total_amount = (SELECT CASE WHEN bool_and(unit_price IS NOT NULL)
                    THEN sum(unit_price * quantity) END FROM order_items WHERE order_id = $1),
    updated_at = now(), version = version + 1
  WHERE id = $1`;

// Runs the work in one transaction; only the seller's own drafts can be touched
function change(work) {
  return async (req, res, next) => {
    if (!req.is('application/json')) return res.sendStatus(415);
    if (!UUID.test(req.params.id)) return res.sendStatus(404);
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const draft = async (id) => (await client.query(
        `SELECT * FROM orders WHERE id = $1 AND vendor_id = $2 AND status = 'DRAFT' FOR UPDATE`,
        [id, req.vendorId])).rows[0];
      const problem = await work(client, draft, req);
      if (problem) {
        await client.query('ROLLBACK');
        return res.status(409).json({ error: problem });
      }
      await client.query('COMMIT');
      res.json({ ok: true });
    } catch (err) {
      await client.query('ROLLBACK');
      next(err);
    } finally {
      client.release();
    }
  };
}

const record = (client, vendorId, orderId, action, value) => client.query(
  `INSERT INTO audit_log (vendor_id, entity_type, entity_id, action, new_value, actor, actor_id)
   VALUES ($1, 'ORDER', $2, $3, $4, 'VENDOR', $1)`, [vendorId, orderId, action, value]);

combine.post('/:id/combine', express.json(), change(async (client, draft, req) => {
  const { from } = req.body ?? {};
  if (!UUID.test(from ?? '') || from === req.params.id) return 'Choose another order';
  const keep = await draft(req.params.id);
  const gone = await draft(from);
  if (!keep || !gone || keep.customer_id !== gone.customer_id) return 'These orders cannot be combined';

  await client.query('UPDATE order_items SET order_id = $1 WHERE order_id = $2', [keep.id, gone.id]);
  await client.query('UPDATE field_sources SET order_id = $1 WHERE order_id = $2', [keep.id, gone.id]);
  await client.query('UPDATE extraction_runs SET order_id = $1 WHERE order_id = $2', [keep.id, gone.id]);
  await client.query('UPDATE review_items SET order_id = $1 WHERE order_id = $2', [keep.id, gone.id]);
  await client.query('UPDATE payments SET matched_order_id = $1 WHERE matched_order_id = $2', [keep.id, gone.id]);
  // The order kept wins; blanks are filled from the other one
  await client.query(
    `UPDATE orders k SET delivery_at = COALESCE(k.delivery_at, g.delivery_at),
       delivery_text = COALESCE(k.delivery_text, g.delivery_text),
       fulfilment = COALESCE(k.fulfilment, g.fulfilment), address = COALESCE(k.address, g.address),
       notes = NULLIF(concat_ws('; ', k.notes, g.notes), ''),
       needs_review = k.needs_review OR g.needs_review,
       payment_status = CASE WHEN k.payment_status = 'UNPAID' THEN g.payment_status ELSE k.payment_status END
     FROM orders g WHERE k.id = $1 AND g.id = $2`, [keep.id, gone.id]);
  await client.query(TOTAL, [keep.id]);
  await client.query('DELETE FROM orders WHERE id = $1', [gone.id]);
  await record(client, req.vendorId, keep.id, 'COMBINED', { from: gone.order_no });
}));

combine.post('/:id/separate', express.json(), change(async (client, draft, req) => {
  const { itemId } = req.body ?? {};
  const order = await draft(req.params.id);
  if (!order || !UUID.test(itemId ?? '')) return 'This order cannot be separated';
  const { rows: items } = await client.query('SELECT * FROM order_items WHERE order_id = $1', [order.id]);
  const item = items.find((i) => i.id === itemId);
  if (!item || items.length < 2) return 'An order needs at least one item';

  const { rows: [made] } = await client.query(
    `INSERT INTO orders (vendor_id, customer_id, order_no, delivery_at, delivery_text, fulfilment, address)
     SELECT vendor_id, customer_id, $2, delivery_at, delivery_text, fulfilment, address
     FROM orders WHERE id = $1 RETURNING id`,
    [order.id, `ORD-${randomBytes(4).toString('hex').toUpperCase()}`]);
  await client.query('UPDATE order_items SET order_id = $1 WHERE id = $2', [made.id, item.id]);
  // The new order keeps a link to the messages it came from
  await client.query(
    `INSERT INTO field_sources (order_id, message_id, field_name, extracted_value, confidence)
     SELECT $1, message_id, field_name, extracted_value, confidence FROM field_sources WHERE order_id = $2`,
    [made.id, order.id]);
  await client.query(TOTAL, [order.id]);
  await client.query(TOTAL, [made.id]);
  await record(client, req.vendorId, made.id, 'SEPARATED', { from: order.order_no });
}));
