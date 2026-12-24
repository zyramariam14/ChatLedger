import { createHmac, randomUUID } from 'node:crypto';
export function build(text, id = `wamid.${randomUUID()}`) {
  const body = JSON.stringify({ entry: [{ changes: [{ value: {
    metadata: { phone_number_id: process.env.PHONE_NUMBER_ID },
    contacts: [{ wa_id: '919123456789', profile: { name: 'Priya' } }],
    messages: [{ from: '919123456789', id, type: 'text',
      timestamp: String(Math.floor(Date.now() / 1000)), text: { body: text } }],
  } }] }] });
  const signature = 'sha256=' + createHmac('sha256', process.env.APP_SECRET).update(body).digest('hex');
  return { method: 'POST', body,
    headers: { 'content-type': 'application/json', 'x-hub-signature-256': signature } };
}
