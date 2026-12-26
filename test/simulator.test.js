import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { app } from '../src/app.js';
import { pool } from '../src/db.js';
import '../scripts/login-for-tests.js';

delete process.env.GEMINI_API_KEY;
const FROM = `91${Math.floor(1e9 + Math.random() * 8e9)}`;
const server = app.listen(0, '127.0.0.1');
await new Promise((resolve) => server.once('listening', resolve));
const url = `http://127.0.0.1:${server.address().port}/api/simulator/send`;
after(async () => { server.close(); await pool.end(); });
const send = async (extra) => (await fetch(url, {
  method: 'POST', headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ from: FROM, name: 'Rahul', text: '2kg choco truffle', ...extra }),
})).json();

test('TC5: simulator message creates a draft, resend is ignored', async () => {
  const first = await send();
  assert.equal(first.result, 'drafted');
  const again = await send({ id: first.id, timestamp: first.timestamp });
  assert.equal(again.result, 'duplicate');
});
test('TC6: unsigned simulator message is rejected', async () => {
  assert.equal((await send({ signed: false })).status, 401);
});
