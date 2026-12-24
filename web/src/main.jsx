import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.jsx';
import Simulator from './Simulator.jsx';
import './styles.css';

function Shell() {
  const [page, setPage] = useState('review');
  const [chats, setChats] = useState({}); // kept while switching pages
  return (
    <>
      <header>
        ChatLedger
        <button className={page === 'review' ? 'on' : ''} onClick={() => setPage('review')}>Order review</button>
        <button className={page === 'simulator' ? 'on' : ''} onClick={() => setPage('simulator')}>Simulator</button>
      </header>
      {page === 'review' ? <App /> : <Simulator chats={chats} setChats={setChats} />}
    </>
  );
}

createRoot(document.getElementById('root')).render(<Shell />);
