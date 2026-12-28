import express from 'express';
import { randomBytes } from 'node:crypto';
import { pool } from './db.js';
import { shortDate } from './reader.js';

// The seller fixes a draft before confirming it. The old and new values are kept in the history.
export const edit = express.Router();
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const text = (value, max) => String(value ?? '').trim().slice(0, max) || null;

function readEdit(body) {
  const items = [];
  if (!Array.isArray(body?.items) || body.items.length < 1 || body.items.length > 20) {
    return { error: 'An order needs 1 to 20 items' };
  }
  for (const item of body.items) {
    const quantity = Math.round(Number(item?.quantity) * 100) / 100;
    const price = String(item?.unit_price ?? '').trim();
    if (!UUID.test(item?.product_id ?? '')) return { error: 'Choose a product for every item' };
    if (!(quantity > 0 && quantity < 100000)) return { error: 'Quantity must be more than 0' };
    if (!['kg', 'pcs'].includes(item.unit)) return { error: 'Choose kg or pcs' };
    if (price && !(Number(price) >= 0 && Number(price) < 1e8)) return { error: 'Price must be a number' };
    items.push({ productId: item.product_id, quantity, unit: item.unit,
      price: price ? Math.round(Number(price) * 100) / 100 : null, note: text(item.variant_note, 200) });
  }
  // The form sends the seller's local time (India)
  const when = String(body.delivery_at ?? '');
  const deliveryAt = when ? `${when}:00+05:30` : null;
  if (when && (!/^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(when) || Number.isNaN(Date.parse(deliveryAt)))) {
    return { error: 'Choose a valid delivery date and time' };
  }
  const fulfilment = ['DELIVERY', 'PICKUP'].includes(body.fulfilment) ? body.fulfilment : null;
  // A day the customer gave without a time is kept as words
  const day = !deliveryAt && /^\d{4}-\d\d-\d\d$/.test(body.day ?? '') && !Number.isNaN(Date.parse(body.day))
    ? shortDate(body.day) : null;
  const clearDay = !deliveryAt && body.day === '';
  return { items, deliveryAt, day, clearDay, fulfilment, address: text(body.address, 500), notes: text(body.notes, 500) };
}

edit.put('/:id', express.json(), async (req, res, next) => {
  if (!req.is('application/json')) return res.sendStatus(415);
  if (!UUID.test(req.params.id)) return res.sendStatus(404);
  const changes = readEdit(req.body);
  if (changes.error) return res.status(400).json({ error: changes.error });

  const client = await pool.connect();
  const stop = async (status, error) => {
    await client.query('ROLLBACK');
    res.status(status).json({ error });
  };
  try {
    await client.query('BEGIN');
    const all = async (sql, args) => (await client.query(sql, args)).rows;
    const [order] = await all('SELECT * FROM orders WHERE id = $1 AND vendor_id = $2 FOR UPDATE',
      [req.params.id, req.vendorId]);
    if (!order) return await stop(404, 'Order not found');
    if (order.status !== 'DRAFT') return await stop(409, 'Only a draft order can be edited');
    // A customer message may have changed the draft while the form was open
    if (order.version !== req.body.version) {
      return await stop(409, 'The order changed while you were editing. Press Cancel and edit again.');
    }
    const products = await all('SELECT id, name FROM products WHERE vendor_id = $1', [req.vendorId]);
    const before = await all(
      'SELECT product_name, quantity, unit, unit_price, variant_note FROM order_items WHERE order_id = $1', [order.id]);

    await client.query('DELETE FROM order_items WHERE order_id = $1', [order.id]);
    for (const item of changes.items) {
      const product = products.find((p) => p.id === item.productId);
      if (!product) return await stop(400, 'Choose a product for every item');
      await client.query(
        `INSERT INTO order_items (order_id, product_id, product_name, quantity, unit, unit_price, variant_note)
         VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [order.id, product.id, product.name, item.quantity, item.unit, item.price, item.note]);
    }
    const [after] = await all(
      `UPDATE orders SET delivery_at = $2, address = $3, notes = $4, fulfilment = $5,
         delivery_text = CASE WHEN $7 THEN NULL ELSE COALESCE($6, delivery_text) END,
         total_amount = (SELECT CASE WHEN bool_and(unit_price IS NOT NULL)
                         THEN sum(unit_price * quantity) END FROM order_items WHERE order_id = $1),
         needs_review = EXISTS (SELECT 1 FROM order_items WHERE order_id = $1 AND unit_price IS NULL),
         updated_at = now(), version = version + 1
       WHERE id = $1 RETURNING *`,
      [order.id, changes.deliveryAt, changes.address, changes.notes, changes.fulfilment, changes.day, changes.clearDay]);
    if (!after.needs_review) {
      await client.query(
        `UPDATE review_items SET status = 'RESOLVED', resolved_at = now(), resolved_by = vendor_id,
                resolution_note = 'Fixed by editing the order'
         WHERE order_id = $1 AND status = 'OPEN' AND type IN ('LOW_CONFIDENCE', 'MISSING_DETAILS')`, [order.id]);
    }
    await client.query('UPDATE field_sources SET edited_by_vendor = TRUE WHERE order_id = $1', [order.id]);
    const snapshot = (o, items) => ({ items, delivery_at: o.delivery_at, address: o.address,
      notes: o.notes, fulfilment: o.fulfilment, total_amount: o.total_amount });
    await client.query(
      `INSERT INTO audit_log (vendor_id, entity_type, entity_id, action, old_value, new_value, actor, actor_id)
       VALUES ($1, 'ORDER', $2, 'FIELD_EDITED', $3, $4, 'VENDOR', $1)`,
      [req.vendorId, order.id, snapshot(order, before),
        snapshot(after, changes.items)]);
    await client.query('COMMIT');
    res.json({ ok: true });
  } catch (err) {
    await client.query('ROLLBACK');
    // For example a total too large for the column
    if (err.code === '22003') return res.status(400).json({ error: 'The total is too large' });
    next(err);
  } finally {
    client.release();
  }
});

// After confirming, the items and price stay locked. Only the seller can move the delivery.
edit.put('/:id/delivery', express.json(), async (req, res, next) => {
  if (!req.is('application/json')) return res.sendStatus(415);
  if (!UUID.test(req.params.id)) return res.sendStatus(404);
  const { day, time, fulfilment, version } = req.body ?? {};
  const address = text(req.body?.address, 500);
  if (day && (!/^\d{4}-\d\d-\d\d$/.test(day) || Number.isNaN(Date.parse(day)))) {
    return res.status(400).json({ error: 'Choose a valid day' });
  }
  if (time && (!day || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time))) {
    return res.status(400).json({ error: 'Choose a day with a valid time' });
  }
  const deliveryAt = day && time ? `${day}T${time}:00+05:30` : null;
  const client = await pool.connect();
  const stop = async (status, error) => {
    await client.query('ROLLBACK');
    res.status(status).json({ error });
  };
  try {
    await client.query('BEGIN');
    const { rows: [order] } = await client.query(
      'SELECT * FROM orders WHERE id = $1 AND vendor_id = $2 FOR UPDATE', [req.params.id, req.vendorId]);
    if (!order) return await stop(404, 'Order not found');
    if (!['CONFIRMED', 'PREPARING'].includes(order.status)) {
      return await stop(409, 'Delivery can be changed only while the order is confirmed or being prepared');
    }
    if (order.version !== version) return await stop(409, 'The order changed. Press Cancel and try again.');
    const { rows: [after] } = await client.query(
      `UPDATE orders SET delivery_at = $2, delivery_text = $3, fulfilment = $4, address = $5,
         updated_at = now(), version = version + 1 WHERE id = $1 RETURNING *`,
      [order.id, deliveryAt, day && !time ? shortDate(day) : null,
        ['DELIVERY', 'PICKUP'].includes(fulfilment) ? fulfilment : null, address]);
    const snapshot = (o) => ({ delivery_at: o.delivery_at, delivery_text: o.delivery_text,
      fulfilment: o.fulfilment, address: o.address });
    await client.query(
      `INSERT INTO audit_log (vendor_id, entity_type, entity_id, action, old_value, new_value, actor, actor_id)
       VALUES ($1, 'ORDER', $2, 'FIELD_EDITED', $3, $4, 'VENDOR', $1)`,
      [req.vendorId, order.id, snapshot(order), snapshot(after)]);
    await client.query('COMMIT');
    res.json({ ok: true });
  } catch (err) {
    await client.query('ROLLBACK');
    next(err);
  } finally {
    client.release();
  }
});

// An order the seller writes up by hand, such as one taken on a phone call
edit.post('/', express.json(), async (req, res, next) => {
  if (!req.is('application/json')) return res.sendStatus(415);
  const changes = readEdit(req.body);
  if (changes.error) return res.status(400).json({ error: changes.error });
  const name = text(req.body.name, 100);
  const phone = String(req.body.phone ?? '').replace(/[\s+-]/g, '');
  if (!name) return res.status(400).json({ error: 'Enter the customer name' });
  if (!/^\d{10,15}$/.test(phone)) return res.status(400).json({ error: 'Enter the phone number with country code' });

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const one = async (sql, args) => (await client.query(sql, args)).rows[0];
    // A customer who has messaged before keeps the same record and name
    const customer = await one(
      `INSERT INTO customers (vendor_id, wa_id, display_name) VALUES ($1, $2, $3)
       ON CONFLICT (vendor_id, wa_id)
       DO UPDATE SET display_name = COALESCE(customers.display_name, EXCLUDED.display_name)
       RETURNING id`, [req.vendorId, phone, name]);
    const order = await one(
      `INSERT INTO orders (vendor_id, customer_id, order_no, delivery_at, address, notes, fulfilment)
       VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
      [req.vendorId, customer.id, `ORD-${randomBytes(4).toString('hex').toUpperCase()}`,
        changes.deliveryAt, changes.address, changes.notes, changes.fulfilment]);
    for (const item of changes.items) {
      const product = await one('SELECT id, name FROM products WHERE id = $1 AND vendor_id = $2',
        [item.productId, req.vendorId]);
      if (!product) {
        await client.query('ROLLBACK');
        return res.status(400).json({ error: 'Choose a product for every item' });
      }
      await client.query(
        `INSERT INTO order_items (order_id, product_id, product_name, quantity, unit, unit_price, variant_note)
         VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [order.id, product.id, product.name, item.quantity, item.unit, item.price, item.note]);
    }
    await client.query(
      `UPDATE orders SET
         total_amount = (SELECT CASE WHEN bool_and(unit_price IS NOT NULL)
                         THEN sum(unit_price * quantity) END FROM order_items WHERE order_id = $1),
         needs_review = EXISTS (SELECT 1 FROM order_items WHERE order_id = $1 AND unit_price IS NULL)
       WHERE id = $1`, [order.id]);
    await client.query(
      `INSERT INTO audit_log (vendor_id, entity_type, entity_id, action, new_value, actor, actor_id)
       VALUES ($1, 'ORDER', $2, 'CREATED', $3, 'VENDOR', $1)`, [req.vendorId, order.id, { byHand: true }]);
    await client.query('COMMIT');
    res.status(201).json({ id: order.id });
  } catch (err) {
    await client.query('ROLLBACK');
    if (err.code === '22003') return res.status(400).json({ error: 'The total is too large' });
    next(err);
  } finally {
    client.release();
  }
});
