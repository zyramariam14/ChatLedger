// Real WhatsApp sends only an id for an image. Meta gives a short-lived link for that id,
// and both requests need the access token.
const LIMIT = 5 * 1024 * 1024;

export async function downloadMedia(id) {
  const token = process.env.WHATSAPP_TOKEN;
  if (!token) throw new Error('WHATSAPP_TOKEN is not set in .env');
  if (!/^\w{1,100}$/.test(String(id))) throw new Error('Unexpected media id');
  const get = async (url) => {
    const res = await fetch(url, { headers: { authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(20000) });
    if (res.status === 401) throw new Error('Meta refused WHATSAPP_TOKEN. Temporary tokens expire; generate a new one.');
    if (!res.ok) throw new Error(`Meta media request failed with status ${res.status}`);
    return res;
  };
  const info = await (await get(`https://graph.facebook.com/${process.env.GRAPH_VERSION || 'v23.0'}/${id}`)).json();
  // The token is only ever sent to Meta
  const host = new URL(info.url);
  if (host.protocol !== 'https:' || !/(^|\.)(facebook\.com|fbsbx\.com|fbcdn\.net|whatsapp\.net)$/.test(host.hostname)) {
    throw new Error(`Unexpected media host ${host.hostname}`);
  }
  const bytes = Buffer.from(await (await get(info.url)).arrayBuffer());
  if (bytes.length > LIMIT) throw new Error('Image is too large');
  return bytes;
}
