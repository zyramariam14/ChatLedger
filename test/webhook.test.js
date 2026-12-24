import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { app } from '../src/app.js';
import { pool } from '../src/db.js';
import { build } from '../scripts/payload.js';

const server = app.listen(0);
const url = `http://localhost:${server.address().port}/webhook`;
after(async () => { server.close(); await pool.end(); });
const send = (req) => fetch(url, req);

test('TC1: valid order message creates a draft', async () => {
  const res = await send(build('1kg choco truffle please'));
  assert.deepEqual(await res.json(), { results: ['drafted'] });
});
test('TC2: repeated wamid is ignored', async () => {
  const req = build('1kg choco truffle', `wamid.repeat-${Date.now()}`);
  await send(req);
  assert.deepEqual(await (await send(req)).json(), { results: ['duplicate'] });
});
test('TC3: wrong signature is rejected', async () => {
  const req = build('1kg choco truffle');
  req.headers['x-hub-signature-256'] = 'sha256=bad';
  assert.equal((await send(req)).status, 401);
});
test('TC4: chat without an order is saved only', async () => {
  const res = await send(build('hello, are you open?'));
  assert.deepEqual(await res.json(), { results: ['saved'] });
});
