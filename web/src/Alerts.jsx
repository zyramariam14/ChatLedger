import { useEffect, useState } from 'react';
import { when } from './ui.jsx';

// Shows what needs attention now: late or nearly due orders, and changes asked on locked orders
export default function Alerts({ page, onOpen }) {
  const [data, setData] = useState(null);
  const [all, setAll] = useState(false);

  // Check again every 30 seconds, and when another page opens
  useEffect(() => {
    let stale = false;
    const load = async () => {
      try {
        const res = await fetch('/api/alerts');
        if (!res.ok) return;
        const json = await res.json();
        if (!stale) setData(json);
      } catch { /* the page shows the connection error */ }
    };
    load();
    const timer = setInterval(load, 30000);
    return () => { stale = true; clearInterval(timer); };
  }, [page]);

  const late = data?.overdue ?? [];
  const soon = data?.dueSoon ?? [];
  const changes = data?.changeRequests ?? [];
  if (!late.length && !soon.length && !changes.length) return null;

  return (
    <section className="alerts" aria-label="Alerts">
      {late.slice(0, all ? late.length : 3).map((o) => (
        <p key={o.id} className="alert late">
          <span><b>Late:</b> {o.display_name ?? 'Customer'} · {o.order_no} · {o.items} · was due {when(o.delivery_at)}</span>
          <button onClick={() => onOpen('review', o.id)}>Open order</button>
        </p>
      ))}
      {late.length > 3 && (
        <button className="link more" aria-expanded={all} onClick={() => setAll(!all)}>
          {all ? 'Show fewer' : `Show ${late.length - 3} more late ${late.length === 4 ? 'order' : 'orders'}`}
        </button>
      )}
      {soon.map((o) => (
        <p key={o.id} className="alert soon">
          <span><b>Due soon:</b> {o.display_name ?? 'Customer'} · {o.order_no} · {o.items} · due {when(o.delivery_at)}</span>
          <button onClick={() => onOpen('review', o.id)}>Open order</button>
        </p>
      ))}
      {changes.map((r) => (
        <p key={r.id} className="alert change">
          <span>
            <b>Change asked after confirmation:</b> {r.display_name ?? 'Customer'} · {r.order_no}
            {r.detail?.message && ` · “${r.detail.message}”`}
          </span>
          <button onClick={() => onOpen('flags')}>Open review list</button>
        </p>
      ))}
    </section>
  );
}
