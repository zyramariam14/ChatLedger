import express from 'express';
import { pool } from './db.js';

// Business profile and product list of the logged-in seller
export const account = express.Router();
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

account.use(express.json());
account.use((req, res, next) => (req.method !== 'GET' && !req.is('application/json') ? res.sendStatus(415) : next()));

account.get('/profile', async (req, res) => {
  const { rows: [profile] } = await pool.query(
    `SELECT business_name, whatsapp_number, phone_number_id, address, context_window_hours
     FROM business_profiles WHERE vendor_id = $1`, [req.vendorId]);
  if (!profile) return res.sendStatus(404);
  res.json(profile);
});

account.put('/profile', async (req, res) => {
  const name = String(req.body?.business_name ?? '').trim().slice(0, 150);
  const whatsapp = String(req.body?.whatsapp_number ?? '').replace(/[\s+-]/g, '');
  const address = String(req.body?.address ?? '').trim().slice(0, 500) || null;
  const hours = Number(req.body?.context_window_hours);
  if (!name) return res.status(400).json({ error: 'Enter your business name' });
  if (!/^\d{10,15}$/.test(whatsapp)) return res.status(400).json({ error: 'Enter a WhatsApp number with 10 to 15 digits' });
  if (!Number.isInteger(hours) || hours < 1 || hours > 720) {
    return res.status(400).json({ error: 'Follow-up time must be 1 to 720 hours' });
  }
  const numberId = String(req.body?.phone_number_id ?? '').trim();
  if (numberId && !/^(sim)?\d{5,30}$/.test(numberId)) return res.status(400).json({ error: 'Phone number ID has digits only' });
  // Two sellers with the same id would receive each other's messages
  const used = numberId && (await pool.query(
    'SELECT 1 FROM business_profiles WHERE phone_number_id = $1 AND vendor_id <> $2', [numberId, req.vendorId])).rowCount;
  if (used) return res.status(409).json({ error: 'Another account already uses this Phone number ID' });
  await pool.query(
    `UPDATE business_profiles SET business_name = $2, whatsapp_number = $3, address = $4,
            context_window_hours = $5, phone_number_id = COALESCE($6, phone_number_id),
            updated_at = now() WHERE vendor_id = $1`,
    [req.vendorId, name, whatsapp, address, hours, numberId || null]);
  res.json({ ok: true });
});

function readProduct(body) {
  const name = String(body?.name ?? '').trim().slice(0, 120);
  const aliases = String(body?.aliases ?? '').split(',')
    .map((a) => a.trim().slice(0, 60)).filter(Boolean).slice(0, 20);
  const price = String(body?.base_price ?? '').trim();
  if (!name) return { error: 'Enter a product name' };
  if (!['kg', 'pcs'].includes(body?.unit)) return { error: 'Choose kg or pcs' };
  if (price && !(Number(price) >= 0 && Number(price) < 1e8)) return { error: 'Price must be a number' };
  return { name, aliases, unit: body.unit, price: price ? Number(price) : null, active: body.is_active !== false };
}

const taken = async (vendorId, name, id) => (await pool.query(
  'SELECT 1 FROM products WHERE vendor_id = $1 AND lower(name) = lower($2) AND id IS DISTINCT FROM $3',
  [vendorId, name, id])).rowCount > 0;

account.get('/products', async (req, res) => {
  const { rows } = await pool.query(
    `SELECT id, name, aliases, unit, base_price, is_active FROM products
     WHERE vendor_id = $1 ORDER BY is_active DESC, name`, [req.vendorId]);
  res.json(rows);
});

account.post('/products', async (req, res) => {
  const p = readProduct(req.body);
  if (p.error) return res.status(400).json({ error: p.error });
  if (await taken(req.vendorId, p.name, null)) return res.status(409).json({ error: 'You already have this product' });
  await pool.query(
    `INSERT INTO products (vendor_id, name, aliases, unit, base_price, is_active)
     VALUES ($1, $2, $3, $4, $5, $6)`, [req.vendorId, p.name, p.aliases, p.unit, p.price, p.active]);
  res.status(201).json({ ok: true });
});

// Products are switched off, not deleted, because old orders point to them
account.put('/products/:id', async (req, res) => {
  if (!UUID.test(req.params.id)) return res.sendStatus(404);
  const p = readProduct(req.body);
  if (p.error) return res.status(400).json({ error: p.error });
  if (await taken(req.vendorId, p.name, req.params.id)) return res.status(409).json({ error: 'You already have this product' });
  const { rowCount } = await pool.query(
    `UPDATE products SET name = $3, aliases = $4, unit = $5, base_price = $6, is_active = $7
     WHERE id = $1 AND vendor_id = $2`,
    [req.params.id, req.vendorId, p.name, p.aliases, p.unit, p.price, p.active]);
  if (!rowCount) return res.sendStatus(404);
  res.json({ ok: true });
});
