import { useEffect, useState } from 'react';
import Reply from './Reply.jsx';
import { api } from './api.js';
import { rupees } from './ui.jsx';

const india = (value) => new Date(value).toLocaleString('sv-SE', { timeZone: 'Asia/Kolkata' });

function toForm({ order, items }) {
  const [day, time] = order.delivery_at ? india(order.delivery_at).split(' ') : [order.day ?? '', ''];
  return {
    id: order.id, order_no: order.order_no, version: order.version, day, time: time.slice(0, 5),
    fulfilment: order.fulfilment ?? '', address: order.address ?? '', notes: order.notes ?? '', dirty: false,
    items: items.map((i) => ({ key: i.id, id: i.id, product_id: i.product_id, quantity: Number(i.quantity),
      unit: i.unit, unit_price: i.unit_price ?? '', variant_note: i.variant_note ?? '' })),
  };
}

const known = (o) => o.items.every((i) => i.unit_price !== '');
const sum = (o) => Math.round(o.items.reduce((n, i) => n + Number(i.unit_price) * Number(i.quantity), 0) * 100) / 100;
const missing = (o) => [
  !o.day && 'which day',
  !o.time && 'what time',
  !o.fulfilment && 'pick up or delivery',
  o.fulfilment === 'DELIVERY' && !o.address.trim() && 'your address',
].filter(Boolean);

// One message for all the customer's open orders
function compose(name, orders, products) {
  const lines = orders.map((o, n) => {
    const what = o.items.map((i) => `${Number(i.quantity)} ${i.unit} ${products.find((p) => p.id === i.product_id)?.name ?? 'item'}`).join(', ');
    const day = o.day ? new Date(`${o.day}T00:00`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' }) : '';
    let line = what + (day ? `, ${day}` : '');
    if (o.time) {
      const [h, m] = o.time.split(':').map(Number);
      line += `, ${h % 12 || 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'am' : 'pm'}`;
    }
    if (o.fulfilment === 'PICKUP') line += ', pick up';
    if (o.fulfilment === 'DELIVERY') line += `, delivery${o.address.trim() ? ` to ${o.address.trim()}` : ''}`;
    if (known(o)) line += ` (${rupees(sum(o))})`;
    const ask = missing(o);
    return `${orders.length > 1 ? `${n + 1}. ` : ''}${line}.${ask.length ? ` Please tell me ${ask.join(', ')}.` : ''}`;
  });
  const done = orders.every((o) => !missing(o).length && known(o));
  return `Hi${name ? ` ${name}` : ''}, here is your order:\n${lines.join('\n')}${done ? '\nReply YES to confirm.' : ''}`;
}

// All the customer's drafts on one slip. Dashed boxes are what is still missing.
export default function Slip({ detail, onShow, onChanged }) {
  const all = [{ order: detail.order, items: detail.items }, ...detail.others.map((o) => ({ order: o, items: o.items }))]
    .sort((a, b) => String(a.order.delivery_at ?? a.order.day ?? '9').localeCompare(String(b.order.delivery_at ?? b.order.day ?? '9')));
  const stamp = all.map(({ order }) => `${order.id}:${order.version}`).join();
  const [forms, setForms] = useState(() => all.map(toForm));
  const [products, setProducts] = useState([]);
  const [message, setMessage] = useState(null);
  const [error, setError] = useState('');
  const dirty = forms.some((f) => f.dirty);

  useEffect(() => {
    api('/api/account/products').then(setProducts).catch((e) => setError(e.message));
  }, []);

  // Take in new messages, but never overwrite what you are typing
  useEffect(() => {
    if (!dirty) setForms(all.map(toForm));
  }, [stamp]);

  const change = (id, values) => {
    setMessage(null);
    setForms((list) => list.map((f) => (f.id === id ? { ...f, ...values, dirty: true } : f)));
  };
  const changeItem = (f, key, values) => change(f.id, { items: f.items.map((i) => (i.key === key ? { ...i, ...values } : i)) });

  async function save() {
    for (const f of forms.filter((x) => x.dirty)) {
      if (f.time && !f.day) throw new Error(`Choose a day for ${f.order_no}`);
      await api(`/api/orders/${f.id}`, 'PUT', {
        version: f.version, items: f.items, fulfilment: f.fulfilment, address: f.address, notes: f.notes,
        day: f.day, delivery_at: f.day && f.time ? `${f.day}T${f.time}` : '',
      });
      setForms((list) => list.map((x) => (x.id === f.id ? { ...x, version: f.version + 1, dirty: false } : x)));
    }
  }

  async function run(work) {
    setError('');
    try { await work(); } catch (err) { setError(err.message); }
  }

  const submit = (event) => {
    event.preventDefault();
    run(async () => {
      await save();
      setMessage({ text: compose(detail.order.display_name, forms, products), at: Date.now() });
      await onChanged();
    });
  };
  const confirm = (f) => run(async () => {
    await save();
    await api(`/api/orders/${f.id}/confirm`, 'POST');
    await onChanged(f.id === detail.order.id ? f.id : undefined);
  });
  const combine = (keep, gone) => run(async () => {
    await api(`/api/orders/${keep.id}/combine`, 'POST', { from: gone.id });
    await onChanged(keep.id);
  });
  const separate = (f, item) => run(async () => {
    await api(`/api/orders/${f.id}/separate`, 'POST', { itemId: item.id });
    await onChanged();
  });

  const gaps = forms.reduce((n, f) => n + missing(f).length, 0);
  const need = (value) => (value ? '' : 'need');

  return (
    <>
      <form className="order-form" onSubmit={submit}>
        {error && (
          <p className="warning" role="alert">{error}{' '}
            <button type="button" onClick={() => { setError(''); setForms(all.map(toForm)); }}>Reload the slip</button>
          </p>
        )}
        {forms.map((f, n) => (
          <section key={f.id} aria-label={f.order_no}>
            <div className="slip-head">
              <h2>{forms.length > 1 ? `Order ${n + 1}` : f.order_no}</h2>
              {forms.length > 1 && <small>{f.order_no}</small>}
            </div>
            {f.items.map((i) => (
              <div key={i.key} className="pair">
                <label className="wide">Item
                  <select required value={i.product_id ?? ''} onChange={(e) => {
                    const p = products.find((x) => x.id === e.target.value);
                    changeItem(f, i.key, { product_id: p.id, unit: p.unit, unit_price: p.base_price ?? '' });
                  }}>
                    {products.filter((p) => p.is_active || p.id === i.product_id).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                  </select>
                </label>
                <label>Quantity ({i.unit})
                  <input type="number" min="0.01" step="0.01" required value={i.quantity} onChange={(e) => changeItem(f, i.key, { quantity: e.target.value })} />
                </label>
                <label>Price per {i.unit} ₹
                  <input type="number" min="0" step="0.01" className={need(i.unit_price !== '')} value={i.unit_price} onChange={(e) => changeItem(f, i.key, { unit_price: e.target.value })} />
                </label>
                <label className="wide">Item note
                  <input value={i.variant_note} onChange={(e) => changeItem(f, i.key, { variant_note: e.target.value })} />
                </label>
                <div className="wide tools">
                  {f.id === detail.order.id && <button type="button" className="link" onClick={() => onShow(`item:${i.product_id}`)}>Find in chat</button>}
                  {f.items.length > 1 && (
                    <>
                      <button type="button" className="link" disabled={dirty} onClick={() => separate(f, i)}>Separate</button>
                      <button type="button" className="link" onClick={() => change(f.id, { items: f.items.filter((x) => x.key !== i.key) })}>Remove</button>
                    </>
                  )}
                </div>
              </div>
            ))}
            <button type="button" className="link" onClick={() => {
              const p = products.find((x) => x.is_active);
              if (p) change(f.id, { items: [...f.items, { key: crypto.randomUUID(), product_id: p.id, quantity: 1, unit: p.unit, unit_price: p.base_price ?? '', variant_note: '' }] });
            }}>Add item</button>
            <div className="pair">
              <label>Day<input type="date" className={need(f.day)} value={f.day} onChange={(e) => change(f.id, { day: e.target.value })} /></label>
              <label>Time<input type="time" className={need(f.time)} value={f.time} onChange={(e) => change(f.id, { time: e.target.value })} /></label>
              <label className="wide">Delivery or pick up
                <select className={need(f.fulfilment)} value={f.fulfilment} onChange={(e) => change(f.id, { fulfilment: e.target.value })}>
                  <option value="">Not said yet</option>
                  <option value="PICKUP">Pick up</option>
                  <option value="DELIVERY">Delivery</option>
                </select>
              </label>
              {f.fulfilment === 'DELIVERY' && (
                <label className="wide">Address<input className={need(f.address.trim())} value={f.address} onChange={(e) => change(f.id, { address: e.target.value })} /></label>
              )}
              <label className="wide">Order notes<input value={f.notes} onChange={(e) => change(f.id, { notes: e.target.value })} /></label>
            </div>
            {f.id === detail.order.id && <button type="button" className="link" onClick={() => onShow('delivery')}>Find day and delivery in chat</button>}
            <div className="tools">
              <button type="button" onClick={() => confirm(f)}>Confirm order{forms.length > 1 ? ` ${n + 1}` : ''}</button>
              {n > 0 && <button type="button" disabled={dirty} onClick={() => combine(forms[0], f)}>Combine with order 1</button>}
            </div>
          </section>
        ))}
        <p className="total">Total: {forms.every(known) ? rupees(forms.reduce((n, f) => n + sum(f), 0)) : 'Not known'}</p>
        <button className="confirm">{gaps ? 'Ask for missing details' : 'Write confirmation'}</button>
        {dirty && <p className="empty">Changes are saved when you press this button.</p>}
      </form>
      {message && <Reply key={message.at} order={detail.order} title="Message to send the customer" message={message.text} />}
    </>
  );
}
