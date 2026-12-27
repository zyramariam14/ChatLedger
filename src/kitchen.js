import express from 'express';
import { pool } from './db.js';
import { findDate } from './reader.js';

// What has to be made on one day, and who gets it when
export const kitchen = express.Router();
const india = (value) => new Date(value).toLocaleString('sv-SE', { timeZone: 'Asia/Kolkata' });
export const tomorrow = () => india(Date.now() + 86400000).slice(0, 10);

kitchen.get('/', async (req, res, next) => {
  try {
    const day = /^\d{4}-\d\d-\d\d$/.test(req.query.day ?? '') ? req.query.day : tomorrow();
    const { rows } = await pool.query(
      `SELECT o.id, o.order_no, o.status, o.delivery_at, o.delivery_text, o.fulfilment, o.address,
              o.notes, o.updated_at, c.display_name,
              json_agg(json_build_object('product', i.product_name, 'quantity', i.quantity,
                       'unit', i.unit, 'note', i.variant_note) ORDER BY i.product_name) AS items
       FROM orders o JOIN customers c ON c.id = o.customer_id
       JOIN order_items i ON i.order_id = o.id
       WHERE o.vendor_id = $1 AND o.status IN ('DRAFT', 'CONFIRMED', 'PREPARING')
       GROUP BY o.id, c.display_name`, [req.vendorId]);

    const wanted = rows.map((o) => {
      if (o.delivery_at) {
        const [date, time] = india(o.delivery_at).split(' ');
        return { ...o, date, time: time.slice(0, 5) };
      }
      // A day given without a time, read as it was meant when last saved
      return { ...o, date: findDate(String(o.delivery_text ?? '').toLowerCase(), o.updated_at), time: null };
    }).filter((o) => o.date === day)
      .sort((a, b) => (a.time ?? '99').localeCompare(b.time ?? '99'));

    // Only confirmed orders are counted; drafts are listed apart so nothing is baked by mistake
    const confirmed = wanted.filter((o) => o.status !== 'DRAFT');
    const totals = new Map();
    for (const order of confirmed) {
      for (const item of order.items) {
        const key = `${item.product}|${item.unit}|${item.note ?? ''}`;
        const total = totals.get(key) ?? { product: item.product, unit: item.unit, note: item.note, quantity: 0 };
        total.quantity = Math.round((total.quantity + Number(item.quantity)) * 100) / 100;
        totals.set(key, total);
      }
    }
    res.json({ day, totals: [...totals.values()], orders: confirmed, unconfirmed: wanted.filter((o) => o.status === 'DRAFT') });
  } catch (err) { next(err); }
});
