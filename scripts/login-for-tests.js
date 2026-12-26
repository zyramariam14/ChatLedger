// Logs the tests in as the seeded seller without knowing or changing the password
import { pool } from '../src/db.js';
import { sessionCookie } from '../src/auth.js';

const { rows: [vendor] } = await pool.query(
  `SELECT v.id, v.password_hash FROM vendors v JOIN business_profiles b ON b.vendor_id = v.id
   WHERE b.phone_number_id = $1`, [process.env.PHONE_NUMBER_ID]);
const cookie = sessionCookie(vendor);
const send = globalThis.fetch;
globalThis.fetch = (url, options = {}) => send(url,
  String(url).includes('/api/') ? { ...options, headers: { ...options.headers, cookie } } : options);
