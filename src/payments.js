import { createHash, randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { pool } from './db.js';
import { ocr } from './ocr.js';
import { downloadMedia } from './media.js';
import { vision } from './vision.js';
import { lookHash, distance } from './imagehash.js';
import { parseReceipt, scoreOrder } from './receipt.js';

export const UPLOADS = new URL('../uploads/', import.meta.url);
const TYPES = { 'image/png': 'png', 'image/jpeg': 'jpg' };
const MATCH_AT = 60;
// Meta sends a message again if the answer is slow, so remember what is still being read
const busy = new Set();

export async function handlePayment(event) {
  const { id } = event.message;
  if (busy.has(id)) return 'duplicate';
  busy.add(id);
  try { return await readPayment(event); } finally { busy.delete(id); }
}

async function readPayment({ phoneNumberId, contact, message, raw }) {
  const extension = TYPES[message.image?.mime_type];
  if (!extension) return 'unsupported';
  const seen = await pool.query('SELECT 1 FROM messages WHERE wamid = $1', [message.id]);
  if (seen.rowCount) return 'duplicate';
  // The simulator puts the image in the message; real WhatsApp sends an id to download
  const bytes = message.image.data ? Buffer.from(message.image.data, 'base64')
    : message.image.id ? await downloadMedia(message.image.id) : Buffer.alloc(0);
  if (!bytes.length) return 'unsupported';
  // Read before the transaction, so the database is not locked while OCR runs
  let read = { text: '', confidence: 0, engine: null };
  try { read = await ocr.read(bytes); } catch (err) { console.error('OCR failed:', err.message); }
  let receipt = parseReceipt(read.text);
  if (receipt.amount === null || receipt.utr === null) {
    try {
      const backup = await vision.read(bytes, message.image.mime_type);
      if (backup) { read = backup; receipt = parseReceipt(backup.text); }
    } catch (err) { console.error('Vision backup failed:', err.message); }
  }
  const hash = await lookHash(bytes);
  const sha256 = createHash('sha256').update(bytes).digest('hex');

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const one = async (sql, args) => (await client.query(sql, args)).rows[0];
    const shop = await one(
      'SELECT vendor_id FROM business_profiles WHERE phone_number_id = $1', [phoneNumberId]);
    if (!shop) { await client.query('ROLLBACK'); return 'unknown-seller'; }
    const vendorId = shop.vendor_id;
    const customer = await one(
      `INSERT INTO customers (vendor_id, wa_id, display_name) VALUES ($1, $2, $3)
       ON CONFLICT (vendor_id, wa_id)
       DO UPDATE SET display_name = COALESCE(EXCLUDED.display_name, customers.display_name)
       RETURNING id, display_name`, [vendorId, message.from, contact?.profile?.name ?? null]);
    // The image bytes are stored as a file, not inside the message row
    const stored = JSON.stringify(raw, (key, value) => (key === 'data' ? '[image]' : value));
    const saved = await one(
      `INSERT INTO messages (vendor_id, customer_id, wamid, direction, type, body, sent_at,
                             raw_payload, processing_status)
       VALUES ($1, $2, $3, 'IN', 'image', $4, to_timestamp($5), $6, 'DONE')
       ON CONFLICT (wamid) DO NOTHING RETURNING id`,
      [vendorId, customer.id, message.id, 'Payment screenshot', Number(message.timestamp), stored]);
    if (!saved) { await client.query('ROLLBACK'); return 'duplicate'; }

    const copy = await one(
      `SELECT p.id AS payment_id, p.matched_order_id FROM media_files f
       JOIN messages m ON m.id = f.message_id
       LEFT JOIN payments p ON p.media_id = f.id
       WHERE f.sha256 = $1 AND m.vendor_id = $2 LIMIT 1`, [sha256, vendorId]);
    const name = `${randomUUID()}.${extension}`;
    await mkdir(UPLOADS, { recursive: true });
    await writeFile(new URL(name, UPLOADS), bytes);
    const media = await one(
      `INSERT INTO media_files (message_id, storage_path, mime_type, sha256, perceptual_hash)
       VALUES ($1, $2, $3, $4, $5) RETURNING id`,
      [saved.id, `uploads/${name}`, message.image.mime_type, sha256, hash]);

    const flag = (type, severity, orderId, paymentId) => client.query(
      `INSERT INTO review_items (vendor_id, type, severity, order_id, payment_id, message_id, detail)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [vendorId, type, severity, orderId, paymentId, saved.id,
       { message: 'Payment screenshot', amount: receipt.amount, utr: receipt.utr }]);
    const finish = async (result) => { await client.query('COMMIT'); return result; };

    if (copy) {
      await flag('DUPLICATE_IMAGE', 'HIGH', copy.matched_order_id, copy.payment_id);
      return finish('duplicate-image');
    }
    if (receipt.utr) {
      const used = await one(
        'SELECT id, matched_order_id FROM payments WHERE utr_number = $1 AND vendor_id = $2',
        [receipt.utr, vendorId]);
      if (used) {
        await flag('DUPLICATE_UTR', 'HIGH', used.matched_order_id, used.id);
        return finish('duplicate-utr');
      }
    }

    const readable = receipt.amount !== null && receipt.utr !== null;
    // Receipts from one app look alike, so a look-alike only counts when no UTR tells them apart
    if (!receipt.utr && hash) {
      const { rows: others } = await client.query(
        `SELECT f.perceptual_hash AS hash, p.id AS payment_id, p.matched_order_id FROM media_files f
         JOIN messages m ON m.id = f.message_id JOIN payments p ON p.media_id = f.id
         WHERE m.vendor_id = $1 AND f.id <> $2 AND f.perceptual_hash IS NOT NULL`,
        [vendorId, media.id]);
      const alike = others.find((o) => distance(o.hash, hash) <= 4);
      if (alike) {
        await flag('DUPLICATE_IMAGE', 'MEDIUM', alike.matched_order_id, alike.payment_id);
        return finish('lookalike-image');
      }
    }
    let best = { score: 0, order: null };
    if (readable) {
      const { rows: orders } = await client.query(
        `SELECT * FROM orders WHERE customer_id = $1 AND payment_status <> 'VERIFIED'
           AND status NOT IN ('CANCELLED', 'ARCHIVED') ORDER BY created_at DESC FOR UPDATE`,
        [customer.id]);
      for (const order of orders) {
        const score = scoreOrder(receipt, order, customer.display_name, orders.length);
        // The amount must be right before an order is suggested
        if (Number(order.total_amount) === receipt.amount && score > best.score) best = { score, order };
      }
    }
    const matched = best.score >= MATCH_AT ? best.order : null;
    const payment = await one(
      `INSERT INTO payments (vendor_id, media_id, matched_order_id, amount, utr_number, paid_at,
         payer_name, ocr_engine, ocr_confidence, match_score, status, raw_text)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
       ON CONFLICT (utr_number) DO NOTHING RETURNING id`,
      [vendorId, media.id, matched?.id ?? null, receipt.amount, receipt.utr, receipt.paidAt,
       receipt.payer?.slice(0, 100) ?? null, read.engine, read.confidence.toFixed(2), best.score,
       readable ? 'PROOF_RECEIVED' : 'UNREADABLE', read.text]);
    if (!payment) { await flag('DUPLICATE_UTR', 'HIGH', null, null); return finish('duplicate-utr'); }
    if (!readable) { await flag('LOW_CONFIDENCE', 'MEDIUM', null, payment.id); return finish('unreadable'); }
    if (!matched) { await flag('UNMATCHED_PAYMENT', 'MEDIUM', null, payment.id); return finish('unmatched'); }
    await client.query(
      "UPDATE orders SET payment_status = 'PROOF_RECEIVED', updated_at = now() WHERE id = $1",
      [matched.id]);
    return finish('payment-matched');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

// Only the seller decides whether money really arrived
export async function decidePayment(id, decision, vendorId) {
  const verify = decision === 'verify';
  const { rows: [done] } = await pool.query(
    `WITH p AS (
       UPDATE payments SET status = $2,
              verified_by = CASE WHEN $3 THEN vendor_id END,
              verified_at = CASE WHEN $3 THEN now() END
       WHERE id = $1 AND vendor_id = $4 AND status = 'PROOF_RECEIVED' AND matched_order_id IS NOT NULL
       RETURNING id, vendor_id, matched_order_id),
     o AS (
       UPDATE orders SET updated_at = now(), payment_status = CASE
           WHEN $3 THEN 'VERIFIED'
           WHEN EXISTS (SELECT 1 FROM payments x WHERE x.matched_order_id = orders.id
                        AND x.id <> (SELECT id FROM p) AND x.status = 'VERIFIED') THEN 'VERIFIED'
           WHEN EXISTS (SELECT 1 FROM payments x WHERE x.matched_order_id = orders.id
                        AND x.id <> (SELECT id FROM p) AND x.status = 'PROOF_RECEIVED') THEN 'PROOF_RECEIVED'
           ELSE 'UNPAID' END
       WHERE id = (SELECT matched_order_id FROM p))
     INSERT INTO audit_log (vendor_id, entity_type, entity_id, action, new_value, actor, actor_id)
     SELECT vendor_id, 'PAYMENT', id, $2, '{}', 'VENDOR', vendor_id FROM p
     RETURNING entity_id`,
    [id, verify ? 'VERIFIED' : 'REJECTED', verify, vendorId]);
  return Boolean(done);
}

// The seller moves a proof to the right order
export async function linkPayment(id, orderId, vendorId) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rows: [payment] } = await client.query(
      "SELECT * FROM payments WHERE id = $1 AND vendor_id = $2 AND status = 'PROOF_RECEIVED' FOR UPDATE",
      [id, vendorId]);
    const { rows: [order] } = await client.query(
      `SELECT id FROM orders WHERE id = $1 AND vendor_id = $2 AND payment_status <> 'VERIFIED'
         AND status NOT IN ('CANCELLED', 'ARCHIVED') FOR UPDATE`, [orderId, payment?.vendor_id ?? null]);
    if (!payment || !order) { await client.query('ROLLBACK'); return false; }
    await client.query('UPDATE payments SET matched_order_id = $2 WHERE id = $1', [id, orderId]);
    await client.query(
      "UPDATE orders SET payment_status = 'PROOF_RECEIVED', updated_at = now() WHERE id = $1", [orderId]);
    if (payment.matched_order_id && payment.matched_order_id !== orderId) {
      await client.query(
        `UPDATE orders SET updated_at = now(), payment_status = CASE
           WHEN EXISTS (SELECT 1 FROM payments p WHERE p.matched_order_id = orders.id AND p.status = 'VERIFIED') THEN 'VERIFIED'
           WHEN EXISTS (SELECT 1 FROM payments p WHERE p.matched_order_id = orders.id AND p.status = 'PROOF_RECEIVED') THEN 'PROOF_RECEIVED'
           ELSE 'UNPAID' END
         WHERE id = $1`, [payment.matched_order_id]);
    }
    await client.query(
      `INSERT INTO audit_log (vendor_id, entity_type, entity_id, action, old_value, new_value, actor, actor_id)
       VALUES ($1, 'PAYMENT', $2, 'RELINKED', $3, $4, 'VENDOR', $1)`,
      [payment.vendor_id, id, { order: payment.matched_order_id }, { order: orderId }]);
    await client.query('COMMIT');
    return true;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}
