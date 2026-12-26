import express from 'express';
import { pool } from './db.js';

export const review = express.Router();
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

review.get('/', async (req, res, next) => {
  try {
    const { rows: items } = await pool.query(
      `SELECT r.id, r.type, r.severity, r.detail, r.created_at, o.order_no, c.display_name,
              p.id AS payment_id, p.amount, p.utr_number, p.status AS payment_status,
              p.matched_order_id
       FROM review_items r
       LEFT JOIN orders o ON o.id = r.order_id
       LEFT JOIN messages m ON m.id = r.message_id
       LEFT JOIN customers c ON c.id = COALESCE(o.customer_id, m.customer_id)
       LEFT JOIN payments p ON p.id = r.payment_id
       WHERE r.status = 'OPEN' AND r.vendor_id = $1
       ORDER BY r.created_at DESC`, [req.vendorId]);
    const { rows: orders } = await pool.query(
      `SELECT o.id, o.order_no, o.total_amount, c.display_name FROM orders o
       JOIN customers c ON c.id = o.customer_id
       WHERE o.vendor_id = $1 AND o.payment_status <> 'VERIFIED' AND o.status NOT IN ('CANCELLED', 'ARCHIVED')
       ORDER BY o.created_at DESC`, [req.vendorId]);
    res.json({ items, orders });
  } catch (err) { next(err); }
});

// Close an item: the seller must say what was done or why it is being ignored
review.post('/:id', express.json(), async (req, res, next) => {
  if (!req.is('application/json')) return res.sendStatus(415);
  const { action, note } = req.body ?? {};
  if (!UUID.test(req.params.id)) return res.sendStatus(404);
  if (!['resolve', 'dismiss'].includes(action) || typeof note !== 'string' || !note.trim()) {
    return res.status(400).json({ error: 'A note is needed' });
  }
  try {
    const { rows: [done] } = await pool.query(
      `WITH r AS (
         UPDATE review_items SET status = $2, resolved_at = now(), resolved_by = vendor_id,
                resolution_note = $3
         WHERE id = $1 AND vendor_id = $4 AND status = 'OPEN' RETURNING id, vendor_id)
       INSERT INTO audit_log (vendor_id, entity_type, entity_id, action, new_value, actor, actor_id)
       SELECT vendor_id, 'REVIEW_ITEM', id, $2, jsonb_build_object('note', $3::text), 'VENDOR', vendor_id FROM r
       RETURNING entity_id`,
      [req.params.id, action === 'resolve' ? 'RESOLVED' : 'DISMISSED', note.trim().slice(0, 500), req.vendorId]);
    if (!done) return res.status(409).json({ error: 'This item is already closed' });
    res.json({ ok: true });
  } catch (err) { next(err); }
});
