import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readWithRules } from '../src/reader.js';

const products = [{ name: 'Chocolate Truffle Cake', aliases: ['choco truffle'] }];
const now = new Date('2026-12-27T10:00:00+05:30'); // a Sunday
const read = (text, current) => readWithRules(text, products, current, now);

test('TC26: pick up or delivery, day, date and address are read from the message', () => {
  const pickup = read('1kg choco truffle, will pick up saturday 4pm');
  assert.equal(pickup.fulfilment, 'PICKUP');
  assert.equal(pickup.deliveryAt, '2027-01-02T16:00:00+05:30');

  const delivery = read('2kg choco truffle on 5th jan 6 pm, deliver to 12 Beach Road, Adyar');
  assert.equal(delivery.fulfilment, 'DELIVERY');
  assert.equal(delivery.deliveryAt, '2027-01-05T18:00:00+05:30');
  assert.equal(delivery.address, '12 Beach Road, Adyar');
});

test('TC27: a day without a time is kept, and a later time completes it', () => {
  const first = read('1kg choco truffle for friday');
  assert.equal(first.deliveryAt, null);
  assert.match(first.deliveryText, /^Fri,? 1 Jan$/);
  const later = read('5 pm', { delivery_text: first.deliveryText });
  assert.equal(later.deliveryAt, '2027-01-01T17:00:00+05:30');
  assert.equal(read('are you open today?').intent, 'none');
});
