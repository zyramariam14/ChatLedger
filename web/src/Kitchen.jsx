import { useEffect, useState } from 'react';
import { api } from './api.js';
import { method } from './ui.jsx';

const dayFromNow = (n) => new Date(Date.now() + n * 86400000).toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
const clock = (time) => {
  if (!time) return 'No time';
  const [h, m] = time.split(':').map(Number);
  return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'am' : 'pm'}`;
};
const what = (items) => items.map((i) => `${Number(i.quantity)} ${i.unit} ${i.product}${i.note ? ` (${i.note})` : ''}`).join(', ');

function Orders({ list }) {
  return (
    <ul>
      {list.map((o) => (
        <li key={o.id}>
          <b>{clock(o.time)}</b>
          <div>
            <strong>{o.display_name ?? 'Customer'}</strong>: {what(o.items)}
            <small>
              {method(o.fulfilment) ?? 'Delivery or pick up not said'}
              {o.fulfilment === 'DELIVERY' && `, ${o.address ?? 'address not given'}`}
              {o.notes && `. ${o.notes}`}
            </small>
          </div>
        </li>
      ))}
    </ul>
  );
}

export default function Kitchen() {
  const [day, setDay] = useState(() => dayFromNow(1));
  const [data, setData] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let stale = false;
    const load = () => api(`/api/kitchen?day=${day}`)
      .then((d) => { if (!stale) { setData(d); setError(''); } })
      .catch((e) => { if (!stale) setError(e.message); });
    load();
    const timer = setInterval(load, 5000);
    return () => { stale = true; clearInterval(timer); };
  }, [day]);

  const shown = data?.day === day ? data : null;
  const title = new Date(`${day}T12:00:00+05:30`).toLocaleDateString('en-GB', { timeZone: 'Asia/Kolkata', weekday: 'long', day: 'numeric', month: 'long' });

  return (
    <div className="kitchen">
      <div className="chips no-print">
        <button className={day === dayFromNow(0) ? 'on' : ''} onClick={() => setDay(dayFromNow(0))}>Today</button>
        <button className={day === dayFromNow(1) ? 'on' : ''} onClick={() => setDay(dayFromNow(1))}>Tomorrow</button>
        <input type="date" aria-label="Another day" value={day} onChange={(e) => e.target.value && setDay(e.target.value)} />
        <button onClick={() => window.print()}>Print</button>
      </div>
      {error && <p className="error" role="alert">{error}</p>}
      {shown && (
        <>
          <section className="make">
            <h2>To make on {title}</h2>
            {shown.totals.length === 0 ? <p>No confirmed orders for this day.</p> : (
              <ul>
                {shown.totals.map((t) => (
                  <li key={`${t.product}-${t.unit}-${t.note}`}>
                    <b>{t.quantity} {t.unit}</b>
                    <span>{t.product}{t.note && ` (${t.note})`}</span>
                  </li>
                ))}
              </ul>
            )}
          </section>
          {shown.orders.length > 0 && (<section><h2>Who gets what</h2><Orders list={shown.orders} /></section>)}
          {shown.unconfirmed.length > 0 && (
            <section className="waiting">
              <h2>Not confirmed yet</h2>
              <p>These are not counted above. Confirm them in Orders first.</p>
              <Orders list={shown.unconfirmed} />
            </section>
          )}
        </>
      )}
    </div>
  );
}
