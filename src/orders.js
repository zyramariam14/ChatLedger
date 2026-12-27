import { randomBytes } from 'node:crypto';
import { findDate, readOrder } from './reader.js';
import { pickOrder, slotOf } from './sorting.js';

// Turns one saved message into a new draft, an update to the draft, or a change request.
export async function applyReading(client, { vendorId, customerId, messageId, text }) {
  const all = async (sql, args) => (await client.query(sql, args)).rows;
  const one = async (sql, args) => (await all(sql, args))[0];

  const products = await all('SELECT * FROM products WHERE vendor_id = $1 AND is_active', [vendorId]);
  // The customer's live orders inside the follow-up window, newest first
  const opens = await all(
    `SELECT o.* FROM orders o JOIN business_profiles b ON b.vendor_id = o.vendor_id
     WHERE o.customer_id = $1 AND o.status IN ('DRAFT', 'CONFIRMED', 'PREPARING')
       AND o.updated_at > now() - make_interval(hours => b.context_window_hours)
     ORDER BY o.created_at DESC FOR UPDATE OF o`, [customerId]);
  for (const o of opens) o.items = await all('SELECT * FROM order_items WHERE order_id = $1', [o.id]);
  // The reader is told about the newest draft
  const open = opens.find((o) => o.status === 'DRAFT') ?? opens[0];
  const current = open && {
    status: open.status, delivery_at: open.delivery_at, delivery_text: open.delivery_text,
    items: open.items.map((i) => ({ product: i.product_name, quantity: Number(i.quantity), unit: i.unit })),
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

  const match = (name) => products.find((p) => p.name.toLowerCase() === name?.toLowerCase());
  const pick = pickOrder(opens, read, text, products);

  // A locked order is never edited by a message
  if (pick.locked) {
    await flag(pick.locked.id, 'CHANGE_REQUEST_LOCKED');
    await run(pick.locked.id);
    return 'change-requested';
  }
  // Two orders could be meant: change nothing and let the seller choose
  if (pick.unclear) {
    await client.query(
      `INSERT INTO review_items (vendor_id, type, order_id, message_id, detail)
       VALUES ($1, 'LOW_CONFIDENCE', $2, $3, $4)`,
      [vendorId, open.id, messageId, { message: text, reason: 'WHICH_ORDER' }]);
    await run(open.id);
    return 'which-order';
  }

  const draft = pick.order;
  // A time with no day must not borrow the day of one order when there are several
  if (!draft && read.deliveryAt && !findDate(text.toLowerCase(), new Date())
      && new Set(opens.map((o) => slotOf(o).day)).size > 1) {
    read.deliveryAt = null;
    read.deliveryText = text.match(/\b\d{1,2}([:.]\d\d)?\s*(am|pm|ku|mani)\b/i)?.[0] ?? null;
  }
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

  const changed = new Set(); // details this message set
  for (const item of read.items) {
    const product = match(item.product);
    const existing = await all('SELECT * FROM order_items WHERE order_id = $1', [order.id]);
    // "make it 2kg" names no product: only safe when the order has one item
    const target = product ? existing.find((i) => i.product_id === product.id)
      : !item.product && existing.length === 1 ? existing[0] : null;
    if (target) {
      changed.add(`item:${target.product_id}`);
      const unit = item.unit ?? target.unit;
      const known = products.find((p) => p.id === target.product_id);
      await client.query(
        `UPDATE order_items SET quantity = $2, unit = $3, unit_price = $4,
                variant_note = COALESCE($5, variant_note) WHERE id = $1`,
        [target.id, item.quantity ?? target.quantity, unit,
         // Keep a price the seller typed, unless the unit changes
         unit === target.unit && target.unit_price !== null ? target.unit_price
           : known && unit === known.unit ? known.base_price : null, item.note]);
    } else if (product && item.quantity) {
      changed.add(`item:${product.id}`);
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
       fulfilment = COALESCE($5, fulfilment), address = COALESCE($6, address),
       updated_at = now(), version = version + $4
     WHERE id = $1 RETURNING total_amount`,
    [order.id, read.deliveryAt, read.deliveryText, draft ? 1 : 0, read.fulfilment ?? null, read.address ?? null]);
  unsure ||= after.total_amount === null;
  if (unsure) {
    await client.query('UPDATE orders SET needs_review = TRUE WHERE id = $1', [order.id]);
    await flag(order.id, 'LOW_CONFIDENCE');
  }
  if (read.deliveryText || read.fulfilment) changed.add('delivery');
  if (read.address) changed.add('address');
  for (const field of changed.size ? changed : ['order']) {
    await client.query(
      `INSERT INTO field_sources (order_id, message_id, field_name, extracted_value, confidence)
       VALUES ($1, $2, $3, $4, $5)`, [order.id, messageId, field, text, read.confidence]);
  }
  await client.query(
    `INSERT INTO audit_log (vendor_id, entity_type, entity_id, action, new_value, actor)
     VALUES ($1, 'ORDER', $2, $3, $4, $5)`,
    [vendorId, order.id, draft ? 'UPDATED_FROM_MESSAGE' : 'CREATED', { message: text },
     read.model === 'rules' ? 'SYSTEM' : 'LLM']);
  await run(order.id);
  return draft ? 'updated' : 'drafted';
}
