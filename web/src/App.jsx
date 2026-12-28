import { useCallback, useEffect, useRef, useState } from 'react';
import Delivery from './Delivery.jsx';
import EditOrder from './EditOrder.jsx';
import Reply from './Reply.jsx';
import Slip from './Slip.jsx';
import { Avatar, Status, method, rupees, when } from './ui.jsx';

async function getJson(url, options) {
  const res = await fetch(url, options);
  if (!res.ok) throw new Error(`Request failed (${res.status}). Is the backend running?`);
  return res.json();
}

const FILTERS = [['', 'All'], ['DRAFT', 'Drafts'], ['CONFIRMED', 'Confirmed']];
const time = (value) => new Date(value).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' });

export default function App({ focus }) {
  const [orders, setOrders] = useState([]);
  const [selected, setSelected] = useState(focus?.id ?? null);
  const [detail, setDetail] = useState(null);
  const [error, setError] = useState('');
  const [filter, setFilter] = useState('');
  const [query, setQuery] = useState('');
  const chatEnd = useRef(null);
  const [creating, setCreating] = useState(false);
  const [found, setFound] = useState(null); // message a clicked detail came from
  const bubbles = useRef({});

  const loadOrders = useCallback(async () => {
    try {
      const rows = await getJson('/api/orders');
      setOrders(rows);
      setSelected((current) => current ?? rows[0]?.id ?? null);
      setError('');
    } catch (err) { setError(err.message); }
  }, []);

  // Show the order an alert asked for, even if a search or filter would hide it
  useEffect(() => {
    if (!focus) return;
    setSelected(focus.id);
    setFilter('');
    setQuery('');
    setCreating(false);
    setFound(null);
  }, [focus]);

  // Bring that order into view in the list
  useEffect(() => {
    if (focus) document.querySelector('.row.active')?.scrollIntoView({ block: 'nearest' });
  }, [focus, orders.length]);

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

  // Show the newest message when an order is opened or a message arrives
  const messageCount = detail?.messages.length;
  useEffect(() => {
    const box = chatEnd.current?.parentElement;
    if (box) box.scrollTop = box.scrollHeight;
  }, [detail?.order.id, messageCount]);

  // Scrolls the chat to the message a detail came from
  function show(field) {
    const all = detail.sources;
    const source = all.filter((s) => s.field_name === field).at(-1) ?? all.at(-1);
    if (!source) return;
    setFound(source.message_id);
    const bubble = bubbles.current[source.message_id];
    // Scroll only the chat box, not the whole page
    if (bubble) bubble.parentElement.scrollTop = bubble.offsetTop - bubble.parentElement.offsetTop - 12;
  }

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
  const order = shown?.order;
  const wanted = order && (order.delivery_at ? when(order.delivery_at) : order.delivery_text);
  const confirmation = () => `Your order ${order.order_no} is confirmed: ${shown.items.map((i) => `${Number(i.quantity)} ${i.unit} ${i.product_name}`).join(', ')}.`
    + (order.fulfilment || wanted ? ` ${method(order.fulfilment) ?? 'Wanted'}${wanted ? `: ${wanted}` : ''}.` : '')
    + (order.fulfilment === 'DELIVERY' && order.address ? ` Address: ${order.address}.` : '')
    + (order.total_amount == null ? '' : ` Total ${rupees(order.total_amount)}.`) + ' Thank you!';
  const listed = orders.filter((o) => (!filter || o.status === filter)
    && `${o.display_name} ${o.order_no} ${o.product_name}`.toLowerCase().includes(query.toLowerCase()));

  return (
    <>
      {error && <p className="error" role="alert">{error}</p>}
      <div className="workspace">
        <div className="inbox">
          <button className="confirm" onClick={() => setCreating(true)}>New order</button>
          <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search name or item" aria-label="Search orders" />
          <div className="chips">
            {FILTERS.map(([value, text]) => (
              <button key={text} className={filter === value ? 'on' : ''} onClick={() => setFilter(value)}>{text}</button>
            ))}
          </div>
          <div className="list">
            {listed.length === 0 && <p className="empty">{orders.length ? 'Nothing matches.' : 'No orders yet. Send a message in the Simulator.'}</p>}
            {listed.map((o) => (
              <button key={o.id} className={o.id === selected ? 'row active' : 'row'} onClick={() => { setSelected(o.id); setCreating(false); setFound(null); }}>
                <Avatar name={o.display_name} />
                <span className="who"><strong>{o.display_name ?? 'Customer'}</strong><small>{o.product_name}</small></span>
                <span className="end"><b>{o.total_amount == null ? '' : rupees(o.total_amount)}</b><Status value={o.status} /></span>
              </button>
            ))}
          </div>
        </div>

        <section className="chat" aria-label="Chat">
          {shown && !creating && <h2><Avatar name={shown.order.display_name} />{shown.order.display_name ?? 'Customer'}</h2>}
          <div className="messages">
            {!creating && shown?.messages.length === 0 && <p className="empty">No messages. This order was added by hand.</p>}
            {!creating && shown?.messages.map((m) => (
              <div key={m.id} ref={(el) => { bubbles.current[m.id] = el; }}
                className={`bubble${m.is_source ? ' source' : ''}${found === m.id ? ' found' : ''}`}>
                {m.body}
                <small>{time(m.sent_at)}</small>
              </div>
            ))}
            <span ref={chatEnd} />
          </div>
          {shown && !creating && shown.messages.length > 0 && <p className="key">Use “Find in chat” or click a detail to see its message.</p>}
        </section>

        <section className="slip" aria-label="Order slip">
          {creating && (
            <EditOrder onCancel={() => setCreating(false)}
              onDone={async (id) => { setCreating(false); setSelected(id); setFilter(''); setQuery(''); await loadOrders(); }} />
          )}
          {!creating && shown && (
            <>
              {order.status === 'DRAFT' && (
                <Slip key={order.id} detail={shown} onShow={show} onChanged={async (id) => {
                  if (id) setSelected(id);
                  await loadOrders();
                }} />
              )}
              {order.status !== 'DRAFT' && (<>
              <div className="slip-head">
                <h2>{shown.order.order_no}</h2>
                <Status value={shown.order.status} />
              </div>
              <table>
                <thead><tr><th>Item</th><th>Quantity</th><th>Price per unit</th></tr></thead>
                <tbody>
                  {shown.items.map((i) => (
                    <tr key={i.id}>
                      <td><button className="link detail" onClick={() => show(`item:${i.product_id}`)}>{i.product_name}</button>{i.variant_note && <small> ({i.variant_note})</small>}</td>
                      <td>{Number(i.quantity)} {i.unit}</td>
                      <td>{i.unit_price == null ? 'Not known' : `₹${Number(i.unit_price)}`}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <p><button className="link detail" onClick={() => show('delivery')}>
                {method(order.fulfilment) ?? 'Delivery or pick up not said'}: {wanted ?? 'date not given'}
              </button></p>
              {order.address && <p><button className="link detail" onClick={() => show('address')}>Address: {order.address}</button></p>}
              {['CONFIRMED', 'PREPARING'].includes(order.status) && (
                <Delivery key={order.id} order={order} onSaved={loadOrders} />
              )}
              {shown.order.notes && <p>Notes: {shown.order.notes}</p>}
              <p className="total">Total: {shown.order.total_amount == null ? 'Not known' : rupees(shown.order.total_amount)}</p>
              {shown.order.needs_review && <p className="warning">Some details need checking.</p>}
              </>)}
              {shown.payments.map((p) => (
                <div key={p.id} className="payment">
                  <p><strong>Payment proof: ₹{Number(p.amount)}</strong> · <Status value={p.status} /></p>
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
              {order.status === 'CONFIRMED' && (
                <Reply key={`${order.id}:${order.version}`} order={order} title="Reply to send the customer" message={confirmation()} />
              )}
            </>
          )}
        </section>
      </div>
    </>
  );
}
