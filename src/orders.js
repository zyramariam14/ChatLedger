import { randomBytes } from 'node:crypto';
import { readOrder } from './reader.js';

// Turns one saved message into a new draft, an update to the draft, or a change request.
export async function applyReading(client, { vendorId, customerId, messageId, text }) {
  const all = async (sql, args) => (await client.query(sql, args)).rows;
  const one = async (sql, args) => (await all(sql, args))[0];

  const products = await all('SELECT * FROM products WHERE vendor_id = $1 AND is_active', [vendorId]);
  // The customer's most recent live order inside the follow-up window
  const open = await one(
    `SELECT o.* FROM orders o JOIN business_profiles b ON b.vendor_id = o.vendor_id
     WHERE o.customer_id = $1 AND o.status IN ('DRAFT', 'CONFIRMED', 'PREPARING')
       AND o.updated_at > now() - make_interval(hours => b.context_window_hours)
     ORDER BY o.created_at DESC LIMIT 1 FOR UPDATE OF o`, [customerId]);
  const openItems = open ? await all('SELECT * FROM order_items WHERE order_id = $1', [open.id]) : [];
  const current = open && {
    status: open.status, delivery_at: open.delivery_at,
    items: openItems.map((i) => ({ product: i.product_name, quantity: Number(i.quantity), unit: i.unit })),
  };

  const read = await readOrder(text, products, current);
  const run = (orderId) => client.query(
    `INSERT INTO extraction_runs (message_id, order_id, model, prompt_version, raw_output,
                                  overall_confidence, needs_review, status)
     VALUES ($1, $2, $3, 'v1', $4, $5, $6, $7)`,
    [messageId, orderId, read.model, read, read.confidence, read.confidence < 0.7, read.status]);
  const flag = (orderId, type) => client.query(
    `INSERT INTO review_items (vendor_id, type, order_id, message_id, detail)
     VALUES ($1, $2, $3, $4, $5)`, [vendorId, type, orderId, messageId, { message: text }]);

  if (read.intent === 'none') { await run(null); return 'saved'; }

  // A locked order is never edited by a message
  if (open && open.status !== 'DRAFT' && read.intent === 'change') {
    await flag(open.id, 'CHANGE_REQUEST_LOCKED');
    await run(open.id);
    return 'change-requested';
  }

  const match = (name) => products.find((p) => p.name.toLowerCase() === name?.toLowerCase());
  const draft = open?.status === 'DRAFT' ? open : null;
  let unsure = read.confidence < 0.7 || Boolean(read.fallback);
  let order = draft;

  if (!order) {
    // A new order needs at least one known product with a quantity
    const usable = read.items.filter((i) => match(i.product) && i.quantity);
    if (!usable.length) { await run(null); return 'saved'; }
    unsure ||= usable.length < read.items.length;
    order = await one(
      `INSERT INTO orders (vendor_id, customer_id, order_no) VALUES ($1, $2, $3) RETURNING *`,
      [vendorId, customerId, `ORD-${randomBytes(4).toString('hex').toUpperCase()}`]);
  }

  for (const item of read.items) {
    const product = match(item.product);
    const existing = await all('SELECT * FROM order_items WHERE order_id = $1', [order.id]);
    // "make it 2kg" names no product: only safe when the order has one item
    const target = product ? existing.find((i) => i.product_id === product.id)
      : !item.product && existing.length === 1 ? existing[0] : null;
    if (target) {
      const unit = item.unit ?? target.unit;
      const known = products.find((p) => p.id === target.product_id);
      await client.query(
        `UPDATE order_items SET quantity = $2, unit = $3, unit_price = $4,
                variant_note = COALESCE($5, variant_note) WHERE id = $1`,
        [target.id, item.quantity ?? target.quantity, unit,
         known && unit === known.unit ? known.base_price : null, item.note]);
    } else if (product && item.quantity) {
      const unit = item.unit ?? product.unit;
      await client.query(
        `INSERT INTO order_items (order_id, product_id, product_name, quantity, unit, unit_price,
                                  variant_note, confidence)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
        [order.id, product.id, product.name, item.quantity, unit,
         unit === product.unit ? product.base_price : null, item.note, read.confidence]);
    } else {
      unsure = true;
    }
  }

  if (read.deliveryText && !read.deliveryAt) unsure = true;
  const after = await one(
    `UPDATE orders SET
       total_amount = (SELECT CASE WHEN bool_and(unit_price IS NOT NULL)
                       THEN sum(unit_price * quantity) END FROM order_items WHERE order_id = $1),
       delivery_at = COALESCE($2, delivery_at), delivery_text = COALESCE($3, delivery_text),
       updated_at = now(), version = version + $4
     WHERE id = $1 RETURNING total_amount`,
    [order.id, read.deliveryAt, read.deliveryText, draft ? 1 : 0]);
  unsure ||= after.total_amount === null;
  if (unsure) {
    await client.query('UPDATE orders SET needs_review = TRUE WHERE id = $1', [order.id]);
    await flag(order.id, 'LOW_CONFIDENCE');
  }
  await client.query(
    `INSERT INTO field_sources (order_id, message_id, field_name, extracted_value, confidence)
     VALUES ($1, $2, 'order', $3, $4)`, [order.id, messageId, text, read.confidence]);
  await client.query(
    `INSERT INTO audit_log (vendor_id, entity_type, entity_id, action, new_value, actor)
     VALUES ($1, 'ORDER', $2, $3, $4, $5)`,
    [vendorId, order.id, draft ? 'UPDATED_FROM_MESSAGE' : 'CREATED', { message: text },
     read.model === 'rules' ? 'SYSTEM' : 'LLM']);
  await run(order.id);
  return draft ? 'updated' : 'drafted';
}
