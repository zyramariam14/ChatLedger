import { useCallback, useEffect, useState } from 'react';

const TITLES = {
  DUPLICATE_UTR: 'Same payment number used again',
  DUPLICATE_IMAGE: 'Same or look-alike screenshot',
  UNMATCHED_PAYMENT: 'Payment with no matching order',
  MISSING_DETAILS: 'Order details missing',
  CHANGE_REQUEST_LOCKED: 'Change asked after confirmation',
  LOW_CONFIDENCE: 'Please check what was read',
};

function Item({ item, orders, run }) {
  const [note, setNote] = useState('');
  const [orderId, setOrderId] = useState('');
  const movable = item.payment_id && item.payment_status === 'PROOF_RECEIVED'
    && item.type === 'UNMATCHED_PAYMENT';
  return (
    <article>
      <h3>{item.detail?.reason === 'WHICH_ORDER' ? 'Which order is this about?' : TITLES[item.type] ?? item.type}</h3>
      <p>
        {item.display_name ?? 'Customer'}{item.order_no && ` · ${item.order_no}`} · {item.severity}
        {item.detail?.message && ` · “${item.detail.message}”`}
      </p>
      {item.payment_id && (
        <p>
          {item.amount && `₹${Number(item.amount)} · `}{item.utr_number && `UTR ${item.utr_number} · `}
          <a href={`/api/payments/${item.payment_id}/image`} target="_blank" rel="noreferrer">View screenshot</a>
        </p>
      )}
      {movable && (
        <p>
          <select value={orderId} onChange={(e) => setOrderId(e.target.value)} aria-label="Order">
            <option value="">Choose an order…</option>
            {orders.map((o) => (
              <option key={o.id} value={o.id}>
                {o.display_name} · {o.order_no} · {o.total_amount ? `₹${Number(o.total_amount)}` : 'no total'}
              </option>
            ))}
          </select>
          <button disabled={!orderId} onClick={() => run(`/api/payments/${item.payment_id}/link`, { orderId })}>
            Link payment
          </button>
        </p>
      )}
      <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="Note: what did you do?" aria-label="Note" />
      <button disabled={!note.trim()} onClick={() => run(`/api/review/${item.id}`, { action: 'resolve', note })}>Resolve</button>{' '}
      <button disabled={!note.trim()} onClick={() => run(`/api/review/${item.id}`, { action: 'dismiss', note })}>Dismiss</button>
    </article>
  );
}

export default function Review() {
  const [data, setData] = useState({ items: [], orders: [] });
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    const res = await fetch('/api/review');
    if (!res.ok) throw new Error('Could not load the list. Is the backend running?');
    setData(await res.json());
  }, []);

  useEffect(() => { load().catch((err) => setError(err.message)); }, [load]);

  async function run(url, body) {
    setError('');
    try {
      const res = await fetch(url, { method: 'POST',
        headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? 'That did not work');
      await load();
    } catch (err) { setError(err.message); }
  }

  return (
    <div className="review">
      <h2>Open items ({data.items.length})</h2>
      {error && <p className="error" role="alert">{error}</p>}
      {data.items.map((item) => <Item key={item.id} item={item} orders={data.orders} run={run} />)}
    </div>
  );
}
