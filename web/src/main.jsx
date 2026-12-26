import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.jsx';
import Simulator from './Simulator.jsx';
import Review from './Review.jsx';
import Dashboard from './Dashboard.jsx';
import './styles.css';

function Shell() {
  const [page, setPage] = useState('review');
  const [chats, setChats] = useState({}); // kept while switching pages
  const [who, setWho] = useState(0);
  return (
    <>
      <header>
        ChatLedger
        <button className={page === 'dashboard' ? 'on' : ''} onClick={() => setPage('dashboard')}>Dashboard</button>
        <button className={page === 'review' ? 'on' : ''} onClick={() => setPage('review')}>Order review</button>
        <button className={page === 'flags' ? 'on' : ''} onClick={() => setPage('flags')}>Review list</button>
        <button className={page === 'simulator' ? 'on' : ''} onClick={() => setPage('simulator')}>Simulator</button>
      </header>
      {page === 'dashboard' && <Dashboard />}
      {page === 'review' && <App />}
      {page === 'flags' && <Review />}
      {page === 'simulator' && <Simulator chats={chats} setChats={setChats} who={who} setWho={setWho} />}
    </>
  );
}

createRoot(document.getElementById('root')).render(<Shell />);
