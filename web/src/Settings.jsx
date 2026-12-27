import { useCallback, useEffect, useState } from 'react';
import { api } from './api.js';

const EMPTY = { name: '', aliases: '', unit: 'kg', base_price: '' };

function ProductForm({ start, label, onSave, onCancel }) {
  const [p, setP] = useState(start);
  const field = (key) => ({ value: p[key], onChange: (e) => setP({ ...p, [key]: e.target.value }) });
  return (
    <form className="product" onSubmit={async (e) => { e.preventDefault(); if (await onSave(p)) setP(EMPTY); }}>
      <input {...field('name')} placeholder="Product name" aria-label="Product name" required />
      <input {...field('aliases')} placeholder="Other names, comma separated" aria-label="Other names" />
      <select {...field('unit')} aria-label="Unit"><option>kg</option><option>pcs</option></select>
      <input {...field('base_price')} type="number" min="0" step="0.01" placeholder="Price ₹" aria-label="Price per unit" />
      <button>{label}</button>
      {onCancel && <button type="button" onClick={onCancel}>Cancel</button>}
    </form>
  );
}

export default function Settings({ onSaved }) {
  const [profile, setProfile] = useState(null);
  const [products, setProducts] = useState([]);
  const [editing, setEditing] = useState(null);
  const [message, setMessage] = useState('');

  const loadProducts = useCallback(async () => setProducts(await api('/api/account/products')), []);
  useEffect(() => {
    api('/api/account/profile').then(setProfile).catch((e) => setMessage(e.message));
    loadProducts().catch((e) => setMessage(e.message));
  }, [loadProducts]);

  async function run(action) {
    setMessage('');
    try { await action(); return true; } catch (e) { setMessage(e.message); return false; }
  }
  const saveProfile = (event) => {
    event.preventDefault();
    run(async () => {
      await api('/api/account/profile', 'PUT', profile);
      await onSaved();
      setMessage('Profile saved.');
    });
  };
  const save = (product, id) => run(async () => {
    await api(`/api/account/products${id ? `/${id}` : ''}`, id ? 'PUT' : 'POST', product);
    setEditing(null);
    await loadProducts();
  });
  const field = (key) => ({ value: profile[key] ?? '', onChange: (e) => setProfile({ ...profile, [key]: e.target.value }) });

  return (
    <div className="settings">
      {message && <p className="notice" role="status">{message}</p>}
      {profile && (
        <div className="panel">
          <h2>Business profile</h2>
          <form className="stack" onSubmit={saveProfile}>
            <label>Business name<input {...field('business_name')} required /></label>
            <label>WhatsApp number with country code<input {...field('whatsapp_number')} required /></label>
            <label>Address<input {...field('address')} /></label>
            <label>Meta Phone number ID, from the WhatsApp API Setup page<input {...field('phone_number_id')} inputMode="numeric" /></label>
            <label>Hours a follow-up message still changes the same order
              <input {...field('context_window_hours')} type="number" min="1" max="720" required /></label>
            <button className="confirm">Save profile</button>
          </form>
        </div>
      )}
      <div className="panel">
        <h2>Products</h2>
        <p>Messages are matched against these names. Add the short names your customers use.</p>
        {products.map((p) => (editing === p.id
          ? <ProductForm key={p.id} label="Save" onCancel={() => setEditing(null)}
              start={{ name: p.name, aliases: (p.aliases ?? []).join(', '), unit: p.unit, base_price: p.base_price ?? '', is_active: p.is_active }}
              onSave={(changed) => save(changed, p.id)} />
          : (
            <div key={p.id} className="product">
              <span><strong>{p.name}</strong>{!p.is_active && ' (off)'}<br />
                <small>{p.base_price == null ? 'No price' : `₹${Number(p.base_price)} per ${p.unit}`}
                  {p.aliases?.length > 0 && ` · also: ${p.aliases.join(', ')}`}</small></span>
              <button onClick={() => setEditing(p.id)}>Edit</button>
              <button onClick={() => save({ ...p, aliases: (p.aliases ?? []).join(', '), is_active: !p.is_active }, p.id)}>
                {p.is_active ? 'Switch off' : 'Switch on'}
              </button>
            </div>
          )))}
        <h3>Add a product</h3>
        <ProductForm start={EMPTY} label="Add" onSave={(p) => save(p)} />
      </div>
    </div>
  );
}
