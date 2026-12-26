import express from 'express';
import { createHmac, randomUUID } from 'node:crypto';
import { pool } from './db.js';

// Builds a WhatsApp-style message and posts it to our own webhook.
// Signing happens here so the secret never reaches the browser.
export const simulator = express.Router();

simulator.post('/send', express.json({ limit: '6mb' }), async (req, res, next) => {
  // Requiring JSON stops other websites from posting here through your browser
  if (!req.is('application/json')) return res.sendStatus(415);
  const { from, name, text, image, signed = true, id, timestamp } = req.body ?? {};
  if (!/^\d{8,15}$/.test(from) || (!image && (typeof text !== 'string' || !text.trim()))) {
    return res.status(400).json({ error: 'A phone number and message are needed' });
  }
  const messageId = id ?? `wamid.${randomUUID()}`;
  const sentAt = timestamp ?? String(Math.floor(Date.now() / 1000));
  // The message goes to the logged-in seller's own number
  const { rows: [shop] } = await pool.query(
    'SELECT phone_number_id FROM business_profiles WHERE vendor_id = $1', [req.vendorId]);
  const body = JSON.stringify({ entry: [{ changes: [{ value: {
    metadata: { phone_number_id: shop?.phone_number_id },
    contacts: [{ wa_id: from, profile: { name } }],
    messages: [{ from, id: messageId, timestamp: sentAt,
      ...(image ? { type: 'image', image } : { type: 'text', text: { body: text } }) }],
  } }] }] });
  const headers = { 'content-type': 'application/json' };
  if (signed) {
    headers['x-hub-signature-256'] =
      'sha256=' + createHmac('sha256', process.env.APP_SECRET).update(body).digest('hex');
  }
  try {
    const reply = await fetch(`http://127.0.0.1:${req.socket.localPort}/webhook`,
      { method: 'POST', headers, body });
    const data = reply.ok ? await reply.json() : null;
    res.json({ status: reply.status, result: data?.results?.[0] ?? null, id: messageId, timestamp: sentAt });
  } catch (err) { next(err); }
});
