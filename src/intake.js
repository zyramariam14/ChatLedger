import { pool } from './db.js';
import { applyReading } from './orders.js';

// Saves one message and drafts or updates an order in a single transaction,
// so a failure leaves nothing behind and the retry is processed again.
export async function handleMessage({ phoneNumberId, contact, message, raw }) {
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
       RETURNING id`,
      [vendorId, message.from, contact?.profile?.name ?? null]);

    const saved = await one(
      `INSERT INTO messages (vendor_id, customer_id, wamid, direction, type, body, sent_at, raw_payload)
       VALUES ($1, $2, $3, 'IN', 'text', $4, to_timestamp($5), $6)
       ON CONFLICT (wamid) DO NOTHING RETURNING id`,
      [vendorId, customer.id, message.id, message.text.body, Number(message.timestamp), raw]);
    if (!saved) { await client.query('ROLLBACK'); return 'duplicate'; }

    const result = await applyReading(client, {
      vendorId, customerId: customer.id, messageId: saved.id, text: message.text.body,
    });
    await client.query("UPDATE messages SET processing_status = 'DONE' WHERE id = $1", [saved.id]);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}
