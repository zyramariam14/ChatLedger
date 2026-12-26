import { useCallback, useEffect, useState } from 'react';

const NEXT = { CONFIRMED: 'Start preparing', PREPARING: 'Mark delivered', DELIVERED: 'Archive' };
const STATUSES = ['DRAFT', 'CONFIRMED', 'PREPARING', 'DELIVERED', 'ARCHIVED', 'CANCELLED'];
const time = (v) => new Date(v).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' });

export default function Dashboard() {
  const [status, setStatus] = useState('');
  const [query, setQuery] = useState('');
  const [data, setData] = useState(null);
  const [open, setOpen] = useState(null); // order whose history is shown
  const [history, setHistory] = useState([]);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    const res = await fetch(`/api/dashboard?${new URLSearchParams({ status, q: query })}`);
    if (!res.ok) throw new Error('Could not load the dashboard. Is the backend running?');
    setData(await res.json());
  }, [status, query]);

  useEffect(() => { load().catch((e) => setError(e.message)); }, [load]);

  async function showHistory(order) {
    setOpen(order);
    setHistory([]);
    const res = await fetch(`/api/dashboard/${order.id}/history`);
    if (res.ok) setHistory(await res.json());
  }

  async function move(order, action) {
    if (action === 'cancel' && !window.confirm(`Cancel order ${order.order_no}?`)) return;
    setError('');
    try {
      const res = await fetch(`/api/dashboard/${order.id}/stage`, { method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ action, from: order.status }) });
      if (!res.ok) setError((await res.json().catch(() => ({}))).error ?? 'That did not work');
      await load();
      if (open?.id === order.id) await showHistory(order);
    } catch (e) { setError(e.message); }
  }

  const c = data?.counts;
  return (
    <div className="dash">
      {error && <p className="error" role="alert">{error}</p>}
      {c && (
        <div className="cards">
          <div className="card">All orders<strong>{c.total}</strong></div>
          <div className="card">Drafts to review<strong>{c.draft}</strong></div>
          <div className="card">In progress<strong>{c.in_progress}</strong></div>
          <div className="card">Payments to verify<strong>{c.to_verify}</strong></div>
          <div className="card">Verified payments<strong>₹{Number(c.verified_amount)}</strong></div>
        </div>
      )}
      <div className="filters">
        <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search name, order or item" aria-label="Search" />
        <select value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Status">
          <option value="">All statuses</option>
          {STATUSES.map((s) => <option key={s}>{s}</option>)}
        </select>
      </div>
      <div className="scroll">
        <table>
          <thead><tr><th>Order</th><th>Customer</th><th>Items</th><th>Total</th><th>Status</th><th>Payment</th><th>Actions</th></tr></thead>
          <tbody>
            {data?.orders.map((o) => (
              <tr key={o.id}>
                <td>{o.order_no}</td>
                <td>{o.display_name}</td>
                <td>{o.items}</td>
                <td>{o.total_amount == null ? '-' : `₹${Number(o.total_amount)}`}</td>
                <td><em className={o.status}>{o.status}</em></td>
                <td><em className={o.payment_status}>{o.payment_status.replace('_', ' ')}</em></td>
                <td>
                  {NEXT[o.status] && <button onClick={() => move(o, 'next')}>{NEXT[o.status]}</button>}
                  {['DRAFT', 'CONFIRMED', 'PREPARING'].includes(o.status) && <button onClick={() => move(o, 'cancel')}>Cancel</button>}
                  <button onClick={() => showHistory(o)}>History</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {data?.orders.length === 0 && <p>No orders found.</p>}
      </div>
      {open && (
        <div className="history">
          <h3>History of {open.order_no}</h3>
          {history.length === 0 && <p>No changes recorded.</p>}
          <ul>
            {history.map((h) => (
              <li key={h.id}>
                {time(h.created_at)}: {h.entity_type.toLowerCase()} {h.action.toLowerCase().replaceAll('_', ' ')} by {h.actor.toLowerCase()}
                {h.new_value?.message && ` (“${h.new_value.message}”)`}
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
