import { useState } from 'react';
import { api } from './api.js';

const india = (value) => new Date(value).toLocaleString('sv-SE', { timeZone: 'Asia/Kolkata' });

// Move the day, time or place of a confirmed order. Items and price stay locked.
export default function Delivery({ order, onSaved }) {
  const [form, setForm] = useState(null);
  const [error, setError] = useState('');

  function open() {
    const [day, time] = order.delivery_at ? india(order.delivery_at).split(' ') : [order.day ?? '', ''];
    setError('');
    setForm({ version: order.version, day, time: time.slice(0, 5),
      fulfilment: order.fulfilment ?? '', address: order.address ?? '' });
  }

  async function save(event) {
    event.preventDefault();
    try {
      await api(`/api/orders/${order.id}/delivery`, 'PUT', form);
      setForm(null);
      await onSaved();
    } catch (err) { setError(err.message); }
  }

  if (!form) return <p><button type="button" onClick={open}>Change delivery</button></p>;
  const set = (name) => (e) => setForm({ ...form, [name]: e.target.value });

  return (
    <form className="order-form" onSubmit={save}>
      {error && <p className="warning" role="alert">{error}</p>}
      <div className="pair">
        <label>Day<input type="date" required={!!form.time} value={form.day} onChange={set('day')} /></label>
        <label>Time<input type="time" value={form.time} onChange={set('time')} /></label>
        <label className="wide">Delivery or pick up
          <select value={form.fulfilment} onChange={set('fulfilment')}>
            <option value="">Not said yet</option>
            <option value="PICKUP">Pick up</option>
            <option value="DELIVERY">Delivery</option>
          </select>
        </label>
        {form.fulfilment === 'DELIVERY' && (
          <label className="wide">Address<input value={form.address} onChange={set('address')} /></label>
        )}
      </div>
      <div className="tools">
        <button className="confirm">Save delivery</button>
        <button type="button" onClick={() => setForm(null)}>Cancel</button>
      </div>
    </form>
  );
}
