import express from 'express';
import { pool } from './db.js';

export const dashboard = express.Router();
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const STATUSES = ['DRAFT', 'CONFIRMED', 'PREPARING', 'DELIVERED', 'ARCHIVED', 'CANCELLED'];
const NEXT = { CONFIRMED: 'PREPARING', PREPARING: 'DELIVERED', DELIVERED: 'ARCHIVED' };

dashboard.get('/', async (req, res, next) => {
  try {
    const status = STATUSES.includes(req.query.status) ? req.query.status : null;
    const search = String(req.query.q ?? '').trim().slice(0, 60);
    const { rows: [counts] } = await pool.query(
      `SELECT count(*)::int AS total,
         count(*) FILTER (WHERE status = 'DRAFT')::int AS draft,
         count(*) FILTER (WHERE status IN ('CONFIRMED', 'PREPARING'))::int AS in_progress,
         count(*) FILTER (WHERE payment_status = 'PROOF_RECEIVED' AND status <> 'CANCELLED')::int AS to_verify,
         COALESCE(sum(total_amount) FILTER (WHERE payment_status = 'VERIFIED'), 0) AS verified_amount
       FROM orders WHERE vendor_id = $1`, [req.vendorId]);
    const { rows: orders } = await pool.query(
      `SELECT o.id, o.order_no, o.status, o.payment_status, o.total_amount, o.delivery_at, o.fulfilment,
              c.display_name, string_agg(i.quantity::float || ' ' || i.unit || ' ' || i.product_name, ', ') AS items
       FROM orders o JOIN customers c ON c.id = o.customer_id
       LEFT JOIN order_items i ON i.order_id = o.id
       WHERE o.vendor_id = $3 AND ($1::text IS NULL OR o.status = $1)
       GROUP BY o.id, c.display_name
       HAVING $2 = '' OR strpos(lower(concat_ws(' ', o.order_no, c.display_name,
                string_agg(i.product_name, ' '))), lower($2)) > 0
       ORDER BY o.created_at DESC LIMIT 200`, [status, search, req.vendorId]);
    res.json({ counts, orders });
  } catch (err) { next(err); }
});

// History of one order, including what happened to its payments
dashboard.get('/:id/history', async (req, res, next) => {
  try {
    if (!UUID.test(req.params.id)) return res.sendStatus(404);
    const { rows } = await pool.query(
      `SELECT id, entity_type, action, actor, new_value, created_at FROM audit_log
       WHERE vendor_id = $2 AND ((entity_type = 'ORDER' AND entity_id = $1)
          OR (entity_type = 'PAYMENT' AND entity_id IN
              (SELECT id FROM payments WHERE matched_order_id = $1)))
       ORDER BY created_at`, [req.params.id, req.vendorId]);
    res.json(rows);
  } catch (err) { next(err); }
});

// Move an order to its next stage, or cancel it
dashboard.post('/:id/stage', express.json(), async (req, res, next) => {
  if (!req.is('application/json')) return res.sendStatus(415);
  const { action, from } = req.body ?? {};
  if (!UUID.test(req.params.id)) return res.sendStatus(404);
  const to = action === 'cancel'
    ? (['DRAFT', 'CONFIRMED', 'PREPARING'].includes(from) ? 'CANCELLED' : null)
    : action === 'next' ? NEXT[from] : null;
  if (!to) return res.status(409).json({ error: 'That step is not allowed' });
  try {
    // "from" must still be the current status, so two clicks cannot skip a stage
    const { rows: [done] } = await pool.query(
      `WITH u AS (
         UPDATE orders SET status = $3, updated_at = now(), version = version + 1
         WHERE id = $1 AND status = $2 AND vendor_id = $4 RETURNING id, vendor_id)
       INSERT INTO audit_log (vendor_id, entity_type, entity_id, action, old_value, new_value, actor, actor_id)
       SELECT vendor_id, 'ORDER', id, $3::text, jsonb_build_object('status', $2::text),
              jsonb_build_object('status', $3::text), 'VENDOR', vendor_id FROM u
       RETURNING entity_id`, [req.params.id, from, to, req.vendorId]);
    if (!done) return res.status(409).json({ error: 'The order has already changed. Refresh and try again.' });
    res.json({ status: to });
  } catch (err) { next(err); }
});
