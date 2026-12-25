import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readOrder } from '../src/reader.js';

const products = [{ name: 'Chocolate Truffle Cake', aliases: ['choco truffle'] }];

test('Gemini answer is used when it has the right shape', async (t) => {
  process.env.GEMINI_API_KEY = 'test';
  t.mock.method(globalThis, 'fetch', async () => Response.json({ candidates: [{ content: { parts: [{ text:
    JSON.stringify({ intent: 'order', confidence: 0.9,
      items: [{ product: 'Chocolate Truffle Cake', quantity: 2, unit: 'kg' }] }) }] } }] }));
  const read = await readOrder('rendu kilo choco truffle', products);
  assert.equal(read.items[0].quantity, 2);
  assert.notEqual(read.model, 'rules');
});

test('rules take over when Gemini fails', async (t) => {
  process.env.GEMINI_API_KEY = 'test';
  t.mock.method(console, 'error', () => {});
  t.mock.method(globalThis, 'fetch', async () => new Response('busy', { status: 503 }));
  const read = await readOrder('1kg choco truffle', products);
  assert.equal(read.model, 'rules');
  assert.equal(read.fallback, true);
});
