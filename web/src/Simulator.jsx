import { useState } from 'react';

const CUSTOMERS = [
  { from: '919123456789', name: 'Priya' },
  { from: '919000000002', name: 'Rahul' },
  { from: '919000000003', name: 'Fathima' },
];

const RESULTS = {
  drafted: 'Draft order created',
  saved: 'Message saved, no order found in it',
  duplicate: 'Repeat ignored',
  'unknown-seller': 'No seller has this phone number id',
};

export default function Simulator({ chats, setChats }) {
  const [customer, setCustomer] = useState(CUSTOMERS[0]);
  const [text, setText] = useState('');
  const [signed, setSigned] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const chat = chats[customer.from] ?? [];

  async function send(message) {
    const to = customer;
    setBusy(true);
    setError('');
    try {
      const res = await fetch('/api/simulator/send', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ ...to, ...message, signed }),
      });
      if (!res.ok) throw new Error(`Request failed (${res.status}). Is the backend running?`);
      const reply = await res.json();
      const outcome = reply.status === 401 ? 'Rejected: wrong or missing signature'
        : RESULTS[reply.result] ?? `Server replied ${reply.status}`;
      setChats((all) => ({ ...all, [to.from]: [...(all[to.from] ?? []),
        { text: message.text, id: reply.id, timestamp: reply.timestamp, status: reply.status, outcome }] }));
      return true;
    } catch (err) {
      setError(err.message);
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function submit(event) {
    event.preventDefault();
    if (text.trim() && await send({ text })) setText('');
  }

  const last = chat.at(-1);

  return (
    <div className="simulator">
      <div className="customers">
        {CUSTOMERS.map((c) => (
          <button key={c.from} className={c.from === customer.from ? 'tab active' : 'tab'}
            onClick={() => setCustomer(c)}>{c.name}</button>
        ))}
      </div>
      {error && <p className="error" role="alert">{error}</p>}
      <div className="thread">
        {chat.length === 0 && <p>Type a message as {customer.name}, such as “2kg choco truffle”.</p>}
        {chat.map((m, index) => (
          <div key={index} className="bubble">
            {m.text}
            <small>{m.status} · {m.outcome}</small>
          </div>
        ))}
      </div>
      <form onSubmit={submit}>
        <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Message" aria-label="Message" />
        <button className="confirm" disabled={busy}>Send</button>
      </form>
      <div className="tools">
        <label><input type="checkbox" checked={signed} onChange={(e) => setSigned(e.target.checked)} /> Signature on</label>
        <button disabled={busy || !last}
          onClick={() => send({ text: last.text, id: last.id, timestamp: last.timestamp })}>
          Resend last message
        </button>
      </div>
    </div>
  );
}
