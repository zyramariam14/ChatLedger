import { useCallback, useEffect, useState } from 'react';
import { Avatar, Status, label, method, rupees, when } from './ui.jsx';

const NEXT = { CONFIRMED: 'Start preparing', PREPARING: 'Mark delivered', DELIVERED: 'Archive' };
const STATUSES = ['DRAFT', 'CONFIRMED', 'PREPARING', 'DELIVERED', 'ARCHIVED', 'CANCELLED'];
const COLUMNS = [['DRAFT', 'Drafts'], ['CONFIRMED', 'Confirmed'], ['PREPARING', 'Preparing'], ['DELIVERED', 'Delivered']];
const time = (v) => new Date(v).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' });
const day = (v) => new Date(v).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
const clock = (v) => new Date(v).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: 'numeric', minute: '2-digit' });
const soonest = (a, b) => (a.delivery_at ? Date.parse(a.delivery_at) : Infinity) - (b.delivery_at ? Date.parse(b.delivery_at) : Infinity) || 0;

export default function Dashboard() {
  const [view, setView] = useState('board');
  const [status, setStatus] = useState('');
  const [query, setQuery] = useState('');
  const [data, setData] = useState(null);
  const [due, setDue] = useState([]); // deliveries today and tomorrow, whatever is being searched
  const [open, setOpen] = useState(null); // order whose history is shown
  const [history, setHistory] = useState([]);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    const get = async (params) => {
      const res = await fetch(`/api/dashboard?${new URLSearchParams(params)}`);
      if (!res.ok) throw new Error('Could not load the dashboard. Is the backend running?');
      return res.json();
    };
    const found = await get({ status: view === 'table' ? status : '', q: query });
    const all = query || (view === 'table' && status) ? await get({ status: '', q: '' }) : found;
    const days = [day(Date.now()), day(Date.now() + 86400000)];
    setData(found);
    setDue(all.orders.filter((o) => o.delivery_at && days.includes(day(o.delivery_at))
      && ['DRAFT', 'CONFIRMED', 'PREPARING'].includes(o.status)).sort(soonest));
  }, [view, status, query]);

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

  const actions = (o) => (
    <div className="actions">
      {NEXT[o.status] && <button className="confirm" onClick={() => move(o, 'next')}>{NEXT[o.status]}</button>}
      <button onClick={() => showHistory(o)}>History</button>
      {['DRAFT', 'CONFIRMED', 'PREPARING'].includes(o.status) && <button onClick={() => move(o, 'cancel')}>Cancel</button>}
    </div>
  );

  const c = data?.counts;
  return (
    <div className="dash">
      {error && <p className="error" role="alert">{error}</p>}
      {c && (
        <div className="top">
          <div className="due">
            <h2>Due today and tomorrow</h2>
            {due.length === 0 && <p>Nothing due. Orders with a delivery date show up here.</p>}
            <ul>
              {due.map((o) => (
                <li key={o.id}>
                  <b>{day(o.delivery_at) === day(Date.now()) ? 'Today' : 'Tomorrow'} {clock(o.delivery_at)}</b>
                  <span>{method(o.fulfilment) && `${method(o.fulfilment)}, `}{o.display_name}: {o.items}</span>
                  <Status value={o.status} />
                </li>
              ))}
            </ul>
          </div>
          <div className="tally">
            <div>Drafts to review<strong>{c.draft}</strong></div>
            <div>Payments to verify<strong>{c.to_verify}</strong></div>
            <div>In progress<strong>{c.in_progress}</strong></div>
            <div>All orders<strong>{c.total}</strong></div>
            <div className="money">Verified payments<strong>{rupees(c.verified_amount)}</strong></div>
          </div>
        </div>
      )}
      <div className="filters">
        <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search name, order or item" aria-label="Search" />
        {view === 'table' && (
          <select value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Status">
            <option value="">All statuses</option>
            {STATUSES.map((s) => <option key={s} value={s}>{label(s)}</option>)}
          </select>
        )}
        <div className="chips">
          {[['board', 'Board'], ['table', 'Table']].map(([key, text]) => (
            <button key={key} className={view === key ? 'on' : ''} aria-pressed={view === key} onClick={() => setView(key)}>{text}</button>
          ))}
        </div>
      </div>
      {view === 'board' ? (
        <div className="board">
          {COLUMNS.map(([key, title]) => {
            const orders = (data?.orders ?? []).filter((o) => o.status === key).sort(soonest);
            return (
              <section key={key} className="column">
                <h3>{title}<span>{orders.length}</span></h3>
                <div>
                  {orders.length === 0 && <p className="empty">No orders here.</p>}
                  {orders.map((o) => (
                    <article key={o.id}>
                      <header><Avatar name={o.display_name} /><strong>{o.display_name ?? 'Customer'}</strong>
                        <b>{o.total_amount == null ? '' : rupees(o.total_amount)}</b></header>
                      <p>{o.items}</p>
                      <small>{o.order_no}</small>
                      {(o.fulfilment || o.delivery_at) && <p><strong>{method(o.fulfilment) ?? 'Wanted'}</strong> {o.delivery_at ? when(o.delivery_at) : 'date not set'}</p>}
                      {o.payment_status !== 'UNPAID' && <div><Status value={o.payment_status} /></div>}
                      {actions(o)}
                    </article>
                  ))}
                </div>
              </section>
            );
          })}
        </div>
      ) : (
        <div className="scroll">
          <table>
            <thead><tr><th>Order</th><th>Customer</th><th>Items</th><th>Total</th><th>Status</th><th>Payment</th><th>Actions</th></tr></thead>
            <tbody>
              {data?.orders.map((o) => (
                <tr key={o.id}>
                  <td>{o.order_no}</td>
                  <td>{o.display_name}</td>
                  <td>{o.items}</td>
                  <td>{o.total_amount == null ? '-' : rupees(o.total_amount)}</td>
                  <td><Status value={o.status} /></td>
                  <td><Status value={o.payment_status} /></td>
                  <td>{actions(o)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {data?.orders.length === 0 && <p>No orders found.</p>}
        </div>
      )}
      {open && (
        <div className="history" role="dialog" aria-label={`History of ${open.order_no}`}>
          <h3>History of {open.order_no}</h3>
          <button onClick={() => setOpen(null)}>Close</button>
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
