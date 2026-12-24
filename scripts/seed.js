import { pool } from '../src/db.js';
const { rows: [v] } = await pool.query(
  `INSERT INTO vendors (email, password_hash) VALUES ('baker@example.com', 'not-a-real-hash')
   ON CONFLICT (email) DO UPDATE SET is_active = TRUE RETURNING id`);
await pool.query(
  `INSERT INTO business_profiles (vendor_id, business_name, whatsapp_number, phone_number_id)
   VALUES ($1, 'Anna''s Cake House', '919876543210', $2) ON CONFLICT (vendor_id) DO NOTHING`,
  [v.id, process.env.PHONE_NUMBER_ID]);
await pool.query(
  `INSERT INTO products (vendor_id, name, aliases, unit, base_price)
   VALUES ($1, 'Chocolate Truffle Cake', '{choco truffle,chocolate truffle}', 'kg', 900)
   ON CONFLICT (vendor_id, name) DO NOTHING`, [v.id]);
await pool.end();
console.log('Seeded one seller and one product');
