import { useEffect, useState } from 'react';
import { api } from './api.js';

// Stored time shown as India time, in the shape the date box needs
const local = (value) => (value
  ? new Date(value).toLocaleString('sv-SE', { timeZone: 'Asia/Kolkata' }).slice(0, 16).replace(' ', 'T') : '');

// Edits a draft, or writes a new order by hand when no order is given
export default function EditOrder({ order = null, items = [], onDone, onCancel }) {
  // Copied once when editing starts, so the 3-second refresh does not overwrite your typing
  const [version] = useState(order?.version);
  const [customer, setCustomer] = useState({ name: '', phone: '91' });
  const [rows, setRows] = useState(() => items.map((i) => ({ key: i.id, product_id: i.product_id,
    quantity: Number(i.quantity), unit: i.unit, unit_price: i.unit_price ?? '', variant_note: i.variant_note ?? '' })));
  const [extra, setExtra] = useState({ fulfilment: order?.fulfilment ?? '', delivery_at: local(order?.delivery_at), address: order?.address ?? '', notes: order?.notes ?? '' });
  const [products, setProducts] = useState([]);
  const [error, setError] = useState('');

  useEffect(() => {
    api('/api/account/products').then((list) => {
      setProducts(list);
      // A new order starts with one item
      const first = list.find((p) => p.is_active);
      if (!order && first) setRows((all) => (all.length ? all : [{ key: crypto.randomUUID(), product_id: first.id, quantity: 1, unit: first.unit, unit_price: first.base_price ?? '', variant_note: '' }]));
    }).catch((e) => setError(e.message));
  }, []);

  const change = (key, values) => setRows((all) => all.map((r) => (r.key === key ? { ...r, ...values } : r)));
  const priceOf = (productId, unit) => {
    const p = products.find((x) => x.id === productId);
    return p && p.unit === unit ? p.base_price ?? '' : '';
  };
  const choices = (current) => products.filter((p) => p.is_active || p.id === current);

  function add() {
    const p = products.find((x) => x.is_active);
    if (p) setRows((all) => [...all, { key: crypto.randomUUID(), product_id: p.id, quantity: 1, unit: p.unit, unit_price: p.base_price ?? '', variant_note: '' }]);
  }

  async function save(event) {
    event.preventDefault();
    setError('');
    try {
      const saved = order
        ? await api(`/api/orders/${order.id}`, 'PUT', { version, items: rows, ...extra })
        : await api('/api/orders', 'POST', { ...customer, items: rows, ...extra });
      await onDone(saved.id);
    } catch (err) { setError(err.message); }
  }

  const field = (key) => ({ value: extra[key], onChange: (e) => setExtra({ ...extra, [key]: e.target.value }) });
  const complete = rows.every((r) => r.unit_price !== '');
  const total = rows.reduce((sum, r) => sum + Number(r.unit_price) * Number(r.quantity), 0);

  return (
    <form className="stack" onSubmit={save}>
      <h2>{order ? `Edit ${order.order_no}` : 'New order'}</h2>
      {!order && (
        <>
          <label>Customer name<input required value={customer.name} onChange={(e) => setCustomer({ ...customer, name: e.target.value })} /></label>
          <label>Phone number with country code<input required inputMode="numeric" value={customer.phone} onChange={(e) => setCustomer({ ...customer, phone: e.target.value })} /></label>
        </>
      )}
      {error && <p className="warning" role="alert">{error}</p>}
      {rows.map((r) => (
        <fieldset key={r.key}>
          <label>Product
            <select value={r.product_id ?? ''} required onChange={(e) => {
              const p = products.find((x) => x.id === e.target.value);
              change(r.key, { product_id: p.id, unit: p.unit, unit_price: p.base_price ?? '' });
            }}>
              {choices(r.product_id).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </label>
          <label>Quantity<input type="number" min="0.01" step="0.01" required value={r.quantity}
            onChange={(e) => change(r.key, { quantity: e.target.value })} /></label>
          <label>Unit
            <select value={r.unit} onChange={(e) => change(r.key, { unit: e.target.value, unit_price: priceOf(r.product_id, e.target.value) })}>
              <option>kg</option><option>pcs</option>
            </select>
          </label>
          <label>Price per unit ₹<input type="number" min="0" step="0.01" value={r.unit_price}
            onChange={(e) => change(r.key, { unit_price: e.target.value })} /></label>
          <label>Item note<input value={r.variant_note} onChange={(e) => change(r.key, { variant_note: e.target.value })} /></label>
          {rows.length > 1 && <button type="button" onClick={() => setRows((all) => all.filter((x) => x.key !== r.key))}>Remove item</button>}
        </fieldset>
      ))}
      <button type="button" onClick={add}>Add another item</button>
      <label>Delivery or pick up
        <select {...field('fulfilment')}>
          <option value="">Not decided</option>
          <option value="DELIVERY">Delivery</option>
          <option value="PICKUP">Pick up</option>
        </select>
      </label>
      <label>Date and time wanted<input type="datetime-local" {...field('delivery_at')} /></label>
      <label>Address<input {...field('address')} /></label>
      <label>Order notes<input {...field('notes')} /></label>
      <p className="total">Total: {complete ? `₹${Math.round(total * 100) / 100}` : 'Not known'}</p>
      <button className="confirm">{order ? 'Save changes' : 'Create order'}</button>
      <button type="button" onClick={onCancel}>Cancel</button>
    </form>
  );
}
