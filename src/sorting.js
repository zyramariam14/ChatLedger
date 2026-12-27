// Decides which of a customer's live orders a new message is about.
import { findDate } from './reader.js';

const MOVING = /\b(make it|make that|change|instead|move|reschedule|postpone)\b/;
const ADDING = /\b(also|add|another|one more|too|as well)\b/;

const india = (value) => new Date(value).toLocaleString('sv-SE', { timeZone: 'Asia/Kolkata' });

// The day (YYYY-MM-DD) and time (HH:MM) an order is wanted, as far as known
export function slotOf(order, now = new Date()) {
  if (order.delivery_at) {
    const [day, time] = india(order.delivery_at).split(' ');
    return { day, time: time.slice(0, 5) };
  }
  return { day: findDate(String(order.delivery_text ?? '').toLowerCase(), now), time: null };
}

// opens: live orders, newest first, each with items. Returns one of
// { order } change this one, { order: null } start a new one,
// { unclear } ask the seller, { locked } a change to a confirmed order
export function pickOrder(opens, read, text, products, now = new Date()) {
  const lower = text.toLowerCase();
  const drafts = opens.filter((o) => o.status === 'DRAFT');
  const locked = opens.find((o) => o.status !== 'DRAFT');
  const ids = read.items
    .map((i) => products.find((p) => p.name.toLowerCase() === i.product?.toLowerCase())?.id)
    .filter(Boolean);
  const holds = (o) => ids.every((id) => o.items.some((i) => i.product_id === id));
  const said = { day: findDate(lower, now), time: read.deliveryAt ? india(read.deliveryAt).slice(11, 16) : null };

  if (MOVING.test(lower) || (!ids.length && read.items.length)) {
    if (!drafts.length) return locked ? { locked } : { order: null };
    const candidates = ids.length ? drafts.filter(holds) : drafts;
    if (candidates.length === 1) return { order: candidates[0] };
    return { unclear: true };
  }

  // A time, a method or an address with no item completes an order already there
  if (!ids.length) {
    if (!drafts.length) return locked ? { locked } : { order: null };
    if (drafts.length === 1) return { order: drafts[0] };
    const onDay = said.day ? drafts.filter((d) => slotOf(d, now).day === said.day) : [];
    if (onDay.length === 1) return { order: onDay[0] };
    const waiting = drafts.filter((d) => (said.time && !slotOf(d, now).time)
      || (read.fulfilment && !d.fulfilment) || (read.address && d.fulfilment === 'DELIVERY' && !d.address));
    return waiting.length === 1 ? { order: waiting[0] } : { unclear: true };
  }

  // Items for a different day or time are a separate delivery
  const fits = drafts.filter((d) => {
    const slot = slotOf(d, now);
    return (!said.day || !slot.day || slot.day === said.day)
      && (!said.time || !slot.time || slot.time === said.time);
  });
  if (!fits.length) return { order: null };
  if (fits.length === 1) return { order: fits[0] };
  if (said.day || said.time) return { order: fits[0] };
  const same = ADDING.test(lower) ? [] : fits.filter(holds);
  return same.length === 1 ? { order: same[0] } : { unclear: true };
}
