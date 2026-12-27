import { useCallback, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.jsx';
import Simulator from './Simulator.jsx';
import Review from './Review.jsx';
import Dashboard from './Dashboard.jsx';
import Settings from './Settings.jsx';
import Login from './Login.jsx';
<<<<<<< HEAD
import Kitchen from './Kitchen.jsx';
=======
>>>>>>> 960b47df8fb8ca9b2f55c1f936123a9ff4ea625a
import Alerts from './Alerts.jsx';
import { Icon } from './ui.jsx';
import '@fontsource-variable/bricolage-grotesque';
import '@fontsource-variable/figtree';
import './styles.css';

const PAGES = { dashboard: 'Dashboard', review: 'Orders', kitchen: 'Kitchen list', flags: 'Review list', simulator: 'Simulator', settings: 'Settings' };

// If the login has expired, any page's request brings back the login screen
const realFetch = window.fetch.bind(window);
window.fetch = async (url, options) => {
  const res = await realFetch(url, options);
  if (res.status === 401 && !String(url).startsWith('/api/auth/')) window.dispatchEvent(new Event('logged-out'));
  return res;
};

function Shell({ me, reload }) {
  const [page, setPage] = useState('review');
  const [chats, setChats] = useState({}); // kept while switching pages
  const [who, setWho] = useState(0);
  const [focus, setFocus] = useState(null); // order an alert asked to open

  // A new object each time, so pressing the same alert again still opens the order
  const open = (next, id) => { setFocus(id ? { id } : null); setPage(next); };

  async function logout() {
    await fetch('/api/auth/logout', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
    await reload();
  }

  return (
    <div className="shell">
      <aside className="side">
        <div className="brand">ChatLedger<span>{me.business_name}</span></div>
        <nav aria-label="Main">
          {Object.entries(PAGES).map(([key, text]) => (
            <button key={key} className={page === key ? 'on' : ''} aria-current={page === key ? 'page' : undefined}
              onClick={() => open(key)}><Icon name={key} />{text}</button>
          ))}
        </nav>
        <button className="out" onClick={logout}><Icon name="logout" />Log out</button>
      </aside>
      <div className="content">
        <h1>{PAGES[page]}</h1>
<<<<<<< HEAD
        <Alerts page={page} onOpen={open} />
=======
        <Alerts page={page} onOpen={setPage} />
>>>>>>> 960b47df8fb8ca9b2f55c1f936123a9ff4ea625a
        {page === 'dashboard' && <Dashboard />}
        {page === 'review' && <App focus={focus} />}
        {page === 'kitchen' && <Kitchen />}
        {page === 'flags' && <Review />}
        {page === 'simulator' && <Simulator chats={chats} setChats={setChats} who={who} setWho={setWho} />}
        {page === 'settings' && <Settings onSaved={reload} />}
      </div>
    </div>
  );
}

function Root() {
  const [me, setMe] = useState(undefined); // undefined: checking, null: logged out
  const [error, setError] = useState('');

  const reload = useCallback(async () => {
    try {
      const res = await fetch('/api/auth/me');
      if (res.status === 401) setMe(null);
      else if (res.ok) setMe(await res.json());
      else throw new Error();
      setError('');
    } catch { setError('Cannot reach the backend. Start it with npm start, then refresh.'); }
  }, []);

  useEffect(() => {
    reload();
    const loggedOut = () => setMe(null);
    window.addEventListener('logged-out', loggedOut);
    return () => window.removeEventListener('logged-out', loggedOut);
  }, [reload]);

  if (error) return <p className="error" role="alert">{error}</p>;
  if (me === undefined) return null;
  return me ? <Shell key={me.email} me={me} reload={reload} /> : <Login onDone={reload} />;
}

createRoot(document.getElementById('root')).render(<Root />);
