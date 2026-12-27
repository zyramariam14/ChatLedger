import express from 'express';
import bcrypt from 'bcryptjs';
import { createHmac, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import { pool } from './db.js';

// Without SESSION_SECRET everyone is logged out when the server restarts
const SECRET = process.env.SESSION_SECRET || randomBytes(32).toString('hex');
const HOURS = 12;
const MAX_FAILS = 5;
const LOCK_MS = 15 * 60 * 1000;
const fails = new Map(); // email -> { count, until }
const DUMMY = bcrypt.hashSync(randomBytes(16).toString('hex'), 10);

// The password hash is part of the signature, so a new password ends old sessions
const sign = (value, hash) => createHmac('sha256', SECRET).update(`${value}.${hash}`).digest('hex');

export function sessionCookie(vendor) {
  const value = `${vendor.id}.${Date.now() + HOURS * 3600_000}`;
  return `session=${value}.${sign(value, vendor.password_hash)}`;
}

const attributes = () => `Path=/; HttpOnly; SameSite=Strict${process.env.NODE_ENV === 'production' ? '; Secure' : ''}`;
const startSession = (res, vendor) =>
  res.set('Set-Cookie', `${sessionCookie(vendor)}; Max-Age=${HOURS * 3600}; ${attributes()}`);

async function loggedInVendor(req) {
  const found = req.headers.cookie?.match(/(?:^|;\s*)session=([0-9a-f-]{36})\.(\d+)\.([0-9a-f]{64})/);
  if (!found) return null;
  const [, id, expires, given] = found;
  if (Number(expires) < Date.now()) return null;
  const { rows: [vendor] } = await pool.query(
    'SELECT id, email, password_hash FROM vendors WHERE id = $1 AND is_active', [id]).catch((err) => {
    if (err.code === '22P02') return { rows: [] }; // not a real id
    throw err;
  });
  if (!vendor) return null;
  const expected = sign(`${id}.${expires}`, vendor.password_hash);
  return timingSafeEqual(Buffer.from(given), Buffer.from(expected)) ? vendor : null;
}

export async function requireLogin(req, res, next) {
  const vendor = await loggedInVendor(req);
  if (!vendor) return res.status(401).json({ error: 'Please log in' });
  req.vendorId = vendor.id;
  next();
}

export const auth = express.Router();
auth.use(express.json());
// Requiring JSON stops other websites from posting here through your browser
auth.use((req, res, next) => (req.method === 'POST' && !req.is('application/json') ? res.sendStatus(415) : next()));

const cleanEmail = (value) => String(value ?? '').trim().toLowerCase().slice(0, 255);

auth.post('/register', async (req, res, next) => {
  // Switch off once the app has a public address
  if (process.env.SIGNUPS === 'off') return res.status(403).json({ error: 'New accounts are switched off' });
  const email = cleanEmail(req.body?.email);
  const password = String(req.body?.password ?? '');
  const businessName = String(req.body?.businessName ?? '').trim().slice(0, 150);
  const whatsapp = String(req.body?.whatsappNumber ?? '').replace(/[\s+-]/g, '');
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return res.status(400).json({ error: 'Enter a valid email' });
  // bcrypt only reads the first 72 bytes
  if (password.length < 8 || Buffer.byteLength(password) > 72) {
    return res.status(400).json({ error: 'Use a password of 8 to 72 characters' });
  }
  if (!businessName) return res.status(400).json({ error: 'Enter your business name' });
  if (!/^\d{10,15}$/.test(whatsapp)) return res.status(400).json({ error: 'Enter a WhatsApp number with 10 to 15 digits' });

  const hash = await bcrypt.hash(password, 10);
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rows: [vendor] } = await client.query(
      `INSERT INTO vendors (email, password_hash) VALUES ($1, $2)
       ON CONFLICT (email) DO NOTHING RETURNING id, password_hash`, [email, hash]);
    if (!vendor) {
      await client.query('ROLLBACK');
      return res.status(409).json({ error: 'An account with this email already exists' });
    }
    // Stands in for the id Meta gives a real WhatsApp number; the simulator uses it
    await client.query(
      `INSERT INTO business_profiles (vendor_id, business_name, whatsapp_number, phone_number_id)
       VALUES ($1, $2, $3, $4)`, [vendor.id, businessName, whatsapp, `sim${randomInt(1e12, 1e13)}`]);
    await client.query('COMMIT');
    startSession(res, vendor);
    res.status(201).json({ ok: true });
  } catch (err) {
    await client.query('ROLLBACK');
    next(err);
  } finally {
    client.release();
  }
});

auth.post('/login', async (req, res) => {
  const email = cleanEmail(req.body?.email);
  const password = String(req.body?.password ?? '');
  const record = fails.get(email);
  if (record && record.until < Date.now()) fails.delete(email);
  if (fails.get(email)?.count >= MAX_FAILS) {
    return res.status(429).json({ error: 'Too many wrong tries. Wait 15 minutes.' });
  }
  const { rows: [vendor] } = await pool.query(
    'SELECT id, password_hash, is_active FROM vendors WHERE lower(email) = $1', [email]);
  // Compare even when the email is unknown, so both cases take the same time
  const ok = await bcrypt.compare(password, vendor?.password_hash ?? DUMMY);
  if (!ok || !vendor?.is_active) {
    fails.set(email, { count: (fails.get(email)?.count ?? 0) + 1, until: Date.now() + LOCK_MS });
    return res.status(401).json({ error: 'Wrong email or password' });
  }
  fails.delete(email);
  await pool.query('UPDATE vendors SET last_login_at = now() WHERE id = $1', [vendor.id]);
  startSession(res, vendor);
  res.json({ ok: true });
});

auth.post('/logout', (_req, res) => {
  res.set('Set-Cookie', `session=; Max-Age=0; ${attributes()}`);
  res.json({ ok: true });
});

auth.get('/me', requireLogin, async (req, res) => {
  const { rows: [me] } = await pool.query(
    `SELECT v.email, b.business_name FROM vendors v
     LEFT JOIN business_profiles b ON b.vendor_id = v.id WHERE v.id = $1`, [req.vendorId]);
  res.json(me);
});
