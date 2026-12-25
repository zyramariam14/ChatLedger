import { useCallback, useEffect, useState } from 'react';

async function getJson(url, options) {
  const res = await fetch(url, options);
  if (!res.ok) throw new Error(`Request failed (${res.status}). Is the backend running?`);
  return res.json();
}

const time = (value) => new Date(value).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' });

export default function App() {
  const [orders, setOrders] = useState([]);
  const [selected, setSelected] = useState(null);
  const [detail, setDetail] = useState(null);
  const [error, setError] = useState('');

  const loadOrders = useCallback(async () => {
    try {
      const rows = await getJson('/api/orders');
      setOrders(rows);
      setSelected((current) => current ?? rows[0]?.id ?? null);
      setError('');
    } catch (err) { setError(err.message); }
  }, []);

  // Check for new orders every 3 seconds
  useEffect(() => {
    loadOrders();
    const timer = setInterval(loadOrders, 3000);
    return () => clearInterval(timer);
  }, [loadOrders]);

  useEffect(() => {
    if (!selected) return;
    let stale = false;
    getJson(`/api/orders/${selected}`)
      .then((data) => { if (!stale) setDetail(data); })
      .catch((err) => { if (!stale) setError(err.message); });
    return () => { stale = true; };
  }, [selected, orders]);

  async function confirm() {
    try {
      await getJson(`/api/orders/${detail.order.id}/confirm`,
        { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
      await loadOrders();
    } catch (err) { setError(err.message); }
  }

  async function decide(id, decision) {
    try {
      await getJson(`/api/payments/${id}/${decision}`,
        { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
      await loadOrders();
    } catch (err) { setError(err.message); }
  }

  const shown = detail?.order.id === selected ? detail : null;

  return (
    <>
      {error && <p className="error" role="alert">{error}</p>}
      <main>
        <nav>
          {orders.length === 0 && <p>No orders yet.</p>}
          {orders.map((o) => (
            <button key={o.id} className={o.id === selected ? 'row active' : 'row'}
              onClick={() => setSelected(o.id)}>
              <strong>{o.display_name ?? 'Customer'}</strong>
              <span>{o.order_no}</span>
              <em className={o.status}>{o.status}</em>
            </button>
          ))}
        </nav>

        <section className="chat">
          <h2>Chat</h2>
          {shown?.messages.map((m) => (
            <div key={m.id} className={m.is_source ? 'bubble source' : 'bubble'}>
              {m.body}
              <small>{time(m.sent_at)}</small>
            </div>
          ))}
        </section>

        <section className="order">
          <h2>Draft order</h2>
          {shown && (
            <>
              <p>{shown.order.order_no} · <em className={shown.order.status}>{shown.order.status}</em></p>
              <table>
                <thead><tr><th>Item</th><th>Quantity</th><th>Price per unit</th></tr></thead>
                <tbody>
                  {shown.items.map((i) => (
                    <tr key={i.id}>
                      <td>{i.product_name}{i.variant_note && <small> ({i.variant_note})</small>}</td>
                      <td>{Number(i.quantity)} {i.unit}</td>
                      <td>{i.unit_price == null ? 'Not known' : `₹${Number(i.unit_price)}`}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p>Delivery: {shown.order.delivery_at ? time(shown.order.delivery_at) : shown.order.delivery_text ?? 'Not given'}</p>
              <p className="total">Total: {shown.order.total_amount == null ? 'Not known' : `₹${Number(shown.order.total_amount)}`}</p>
              {shown.order.needs_review && <p className="warning">Some details need checking.</p>}
              {shown.payments.map((p) => (
                <div key={p.id} className="payment">
                  <p><strong>Payment proof: ₹{Number(p.amount)}</strong> · <em className={p.status}>{p.status.replace('_', ' ')}</em></p>
                  <p>UTR {p.utr_number}{p.payer_name && ` · from ${p.payer_name}`} · match {p.match_score}/100</p>
                  <a href={`/api/payments/${p.id}/image`} target="_blank" rel="noreferrer">View screenshot</a>
                  {p.status === 'PROOF_RECEIVED' && (
                    <>
                      <p>Check your bank or UPI app before marking it paid.</p>
                      <button className="confirm" onClick={() => decide(p.id, 'verify')}>Mark as paid</button>{' '}
                      <button onClick={() => decide(p.id, 'reject')}>Reject</button>
                    </>
                  )}
                </div>
              ))}
              {shown.flags.map((f) => (
                <p key={f.id} className="warning">
                  {{ CHANGE_REQUEST_LOCKED: 'Change asked after confirmation', DUPLICATE_UTR: 'Same payment number sent again', DUPLICATE_IMAGE: 'Same screenshot sent again' }[f.type] ?? 'Please check'}: “{f.detail?.message}”
                </p>
              ))}
              {shown.order.status === 'DRAFT' && <button className="confirm" onClick={confirm}>Confirm order</button>}
              {shown.order.status === 'CONFIRMED' && (
                <div className="reply">
                  <p>Reply to send the customer:</p>
                  <textarea readOnly rows="3" value={`Your order ${shown.order.order_no} is confirmed: ${shown.items.map((i) => `${Number(i.quantity)} ${i.unit} ${i.product_name}`).join(', ')}${shown.order.delivery_at ? `, delivery ${time(shown.order.delivery_at)}` : ''}. Thank you!`} />
                </div>
              )}
            </>
          )}
        </section>
      </main>
    </>
  );
}
