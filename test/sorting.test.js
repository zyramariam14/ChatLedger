import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pickOrder } from '../src/sorting.js';
import { readWithRules } from '../src/reader.js';

const products = [
  { id: 'c', name: 'Chocolate Truffle Cake', aliases: ['choco truffle'] },
  { id: 'r', name: 'Red Velvet Cake', aliases: ['red velvet'] },
];
const now = new Date('2026-12-27T10:00:00+05:30');
const noon = { id: 1, status: 'DRAFT', delivery_at: '2027-01-01T12:00:00+05:30', items: [{ product_id: 'c' }] };
const pick = (text, opens) => pickOrder(opens,
  readWithRules(text, products, { delivery_at: opens[0]?.delivery_at }, now), text, products, now);

test('TC28: the day and time decide whether a message starts a new order', () => {
  assert.equal(pick('also 2kg red velvet at 6 pm', [noon]).order, null);
  assert.equal(pick('2kg red velvet on sunday', [noon]).order, null);
  assert.equal(pick('also add 2kg red velvet', [noon]).order, noon);
  assert.equal(pick('make it 6 pm instead', [noon]).order, noon);
});

test('TC29: the seller is asked when two orders could be meant', () => {
  const evening = { id: 2, status: 'DRAFT', delivery_at: '2027-01-01T18:00:00+05:30', items: [{ product_id: 'r' }] };
  assert.equal(pick('2kg red velvet, 6 pm instead', [noon]).unclear, true);
  assert.equal(pick('make it 2kg', [evening, noon]).unclear, true);
  assert.equal(pick('make the red velvet 3kg instead', [evening, noon]).order, evening);
});

test('TC30: after confirmation an extra item is a new order and a change is flagged', () => {
  const done = { ...noon, status: 'CONFIRMED' };
  assert.equal(pick('also 1kg red velvet', [done]).order, null);
  assert.equal(pick('make it 3kg', [done]).locked, done);
});
