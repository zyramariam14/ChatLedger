import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { downloadMedia } from '../src/media.js';

const real = globalThis.fetch;
after(() => { globalThis.fetch = real; });

test('TC23: a WhatsApp image is downloaded by its id, and the token goes only to Meta', async () => {
  process.env.WHATSAPP_TOKEN = 'test-token';
  let link = 'https://lookaside.fbsbx.com/file';
  const calls = [];
  globalThis.fetch = async (url, options) => {
    calls.push([String(url), options.headers.authorization]);
    return String(url).startsWith('https://graph.facebook.com/')
      ? Response.json({ url: link }) : new Response('image-bytes');
  };
  assert.equal((await downloadMedia('12345')).toString(), 'image-bytes');
  assert.deepEqual(calls.map(([url]) => url), ['https://graph.facebook.com/v23.0/12345', link]);
  assert.equal(calls[1][1], 'Bearer test-token');

  link = 'https://evil.example.com/file';
  await assert.rejects(downloadMedia('12345'), /Unexpected media host/);
  assert.equal(calls.length, 3);
});
