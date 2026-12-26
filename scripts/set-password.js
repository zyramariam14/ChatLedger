// Sets the password of an existing seller:  node --env-file=.env scripts/set-password.js [email]
import { appendFile, readFile } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';
import { createInterface } from 'node:readline';
import { Writable } from 'node:stream';
import bcrypt from 'bcryptjs';
import { pool } from '../src/db.js';

const email = process.argv[2] ?? 'baker@example.com';
const hidden = new Writable({ write: (_chunk, _encoding, done) => done() }); // typing is not shown
const rl = createInterface({ input: process.stdin, output: hidden, terminal: Boolean(process.stdin.isTTY) });
process.stdout.write(`New password for ${email} (8 or more characters, it will not show as you type): `);
const password = await new Promise((resolve) => rl.once('line', resolve));
rl.close();
process.stdout.write('\n');

if (password.length < 8 || Buffer.byteLength(password) > 72) {
  console.log('Not changed: use 8 to 72 characters.');
} else {
  const { rowCount } = await pool.query(
    'UPDATE vendors SET password_hash = $2 WHERE email = $1', [email, await bcrypt.hash(password, 10)]);
  console.log(rowCount ? 'Password saved.' : 'No seller has that email.');
  // Keeps you logged in when the server restarts
  const env = await readFile('.env', 'utf8').catch(() => null);
  if (rowCount && env !== null && !/^SESSION_SECRET=/m.test(env)) {
    await appendFile('.env', `\nSESSION_SECRET=${randomBytes(32).toString('hex')}\n`);
    console.log('Added SESSION_SECRET to .env');
  }
}
await pool.end();
