import { useEffect, useState } from 'react';
import { when } from './ui.jsx';

// Shows what needs attention now: late or nearly due orders, and changes asked on locked orders
export default function Alerts({ page, onOpen }) {
  const [data, setData] = useState(null);
  const [open, setOpen] = useState(false);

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
  // One row per order, showing the newest thing the customer asked
  const changes = [];
  for (const r of data?.changeRequests ?? []) {
    const seen = changes.find((c) => c.order_id === r.order_id);
    if (seen) seen.count += 1;
    else changes.push({ ...r, count: 1 });
  }
  if (!late.length && !soon.length && !changes.length) return null;

  const counts = [
    late.length && ['late', `${late.length} late`],
    soon.length && ['soon', `${soon.length} due soon`],
    changes.length && ['change', `${changes.length} ${changes.length === 1 ? 'change' : 'changes'} asked`],
  ].filter(Boolean);
  const go = (page, id) => { setOpen(false); onOpen(page, id); };
  const row = (kind, key, label, text, button, action) => (
    <li key={key} className={kind}>
      <b>{label}</b>
      <span>{text}</span>
      <button onClick={action}>{button}</button>
    </li>
  );

  return (
    <section className="alerts" aria-label="Alerts">
      <button className="summary" aria-expanded={open} onClick={() => setOpen(!open)}>
        {counts.map(([kind, text]) => <em key={kind} className={kind}>{text}</em>)}
        <span>{open ? 'Hide' : 'Show'}</span>
      </button>
      {open && (
        <ul>
          {late.map((o) => row('late', o.id, 'Late',
            `${o.display_name ?? 'Customer'}, ${o.items}, was due ${when(o.delivery_at)}`,
            'Open order', () => go('review', o.id)))}
          {soon.map((o) => row('soon', o.id, 'Due soon',
            `${o.display_name ?? 'Customer'}, ${o.items}, due ${when(o.delivery_at)}`,
            'Open order', () => go('review', o.id)))}
          {changes.map((r) => row('change', r.id, 'Change asked',
            `${r.display_name ?? 'Customer'}, ${r.order_no}: “${r.detail?.message ?? ''}”${r.count > 1 ? ` and ${r.count - 1} more` : ''}`,
            'Review', () => go('flags')))}
        </ul>
      )}
    </section>
  );
}
