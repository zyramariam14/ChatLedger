// Small pieces shared by the screens
export const label = (s) => (s ? s[0] + s.slice(1).toLowerCase().replaceAll('_', ' ') : '');
export const Status = ({ value }) => <em className={`pill ${value}`}>{label(value)}</em>;
export const rupees = (v) => `₹${Number(v).toLocaleString('en-IN')}`;

export function Avatar({ name }) {
  const hue = [...(name ?? '?')].reduce((n, c) => n + c.charCodeAt(0), 0) % 4;
  return <span className={`avatar a${hue}`} aria-hidden="true">{(name ?? '?')[0].toUpperCase()}</span>;
}

const PATHS = {
  dashboard: 'M4 13h6V4H4zm10 7h6v-9h-6zM4 20h6v-4H4zm10-12h6V4h-6z',
  review: 'M6 3h12v18l-3-2-3 2-3-2-3 2zM9 8h6M9 12h6',
  kitchen: 'M5 11h14v7a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2zM3 11h18M9 7V4m6 3V4',
  flags: 'M5 21V4h13l-2.5 4.5L18 13H5',
  simulator: 'M4 5h16v11H9l-5 4zM8 10h8',
  settings: 'M4 7h10m4 0h2M4 17h4m4 0h8M14 4.5v5M8 14.5v5',
  logout: 'M10 4H5v16h5M14 8l4 4-4 4m4-4H9',
};
export const Icon = ({ name }) => (
  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"
    strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={PATHS[name]} /></svg>
);

export const method = (v) => (v === 'PICKUP' ? 'Pick up' : v === 'DELIVERY' ? 'Delivery' : null);
// Day, date and time, such as "Sat, 2 Jan, 5:00 pm"
export const when = (v) => new Date(v).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', weekday: 'short', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
