import express from 'express';
import { pool } from './db.js';

export const alerts = express.Router();

// What needs attention now: late orders, orders due within 2 hours,
// and open change requests on locked orders.
alerts.get('/', async (req, res, next) => {
  try {
    const { rows: due } = await pool.query(
      `SELECT o.id, o.order_no, o.status, o.delivery_at, o.fulfilment, c.display_name,
              (o.delivery_at < now()) AS overdue,
              string_agg(i.quantity::float || ' ' || i.unit || ' ' || i.product_name, ', ') AS items
       FROM orders o JOIN customers c ON c.id = o.customer_id
       LEFT JOIN order_items i ON i.order_id = o.id
       WHERE o.vendor_id = $1 AND o.delivery_at IS NOT NULL
         AND ((o.status IN ('CONFIRMED', 'PREPARING') AND o.delivery_at < now())
           OR (o.status IN ('DRAFT', 'CONFIRMED', 'PREPARING')
               AND o.delivery_at BETWEEN now() AND now() + interval '2 hours'))
       GROUP BY o.id, c.display_name
       ORDER BY o.delivery_at`, [req.vendorId]);
    const { rows: changeRequests } = await pool.query(
      `SELECT r.id, r.detail, r.created_at, o.id AS order_id, o.order_no, c.display_name
       FROM review_items r
       JOIN orders o ON o.id = r.order_id
       JOIN customers c ON c.id = o.customer_id
       WHERE r.vendor_id = $1 AND r.type = 'CHANGE_REQUEST_LOCKED' AND r.status = 'OPEN'
       ORDER BY r.created_at DESC`, [req.vendorId]);
    res.json({
      overdue: due.filter((o) => o.overdue),
      dueSoon: due.filter((o) => !o.overdue),
      changeRequests,
    });
  } catch (err) { next(err); }
});
