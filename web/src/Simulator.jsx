import { useState } from 'react';

const CUSTOMERS = [
  { from: '919123456789', name: 'Priya' },
  { from: '919000000002', name: 'Rahul' },
  { from: '919000000003', name: 'Fathima' },
];

const RESULTS = {
  drafted: 'Draft order created',
  updated: 'Draft order updated',
  'change-requested': 'Order is locked, change sent for review',
  saved: 'Message saved, no order found in it',
  duplicate: 'Repeat ignored',
  'payment-matched': 'Payment proof matched to an order',
  unmatched: 'No order with this amount, sent for review',
  unreadable: 'Screenshot could not be read, sent for review',
  'duplicate-image': 'Same screenshot used again, flagged',
  'duplicate-utr': 'Same payment number used again, flagged',
  'lookalike-image': 'Looks like an earlier screenshot, flagged',
  unsupported: 'Only PNG or JPEG images are supported',
  'unknown-seller': 'No seller has this phone number id',
};

const readFile = (file) => new Promise((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve({ mime_type: file.type, data: reader.result.split(',')[1] });
  reader.onerror = reject;
  reader.readAsDataURL(file);
});

// A plain test image, clearly marked so it cannot pass for a real receipt
function sampleImage(amount, name) {
  const canvas = document.createElement('canvas');
  canvas.width = 800;
  canvas.height = 640;
  const g = canvas.getContext('2d');
  g.fillStyle = '#fff';
  g.fillRect(0, 0, 800, 640);
  g.fillStyle = '#b00020';
  g.font = 'bold 34px Arial';
  g.fillText('SAMPLE TEST DATA - NOT A REAL PAYMENT', 40, 70);
  g.fillStyle = '#000';
  g.font = '34px Arial';
  const when = new Date().toLocaleString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit', hour12: true });
  const utr = String(Math.floor(1e11 + Math.random() * 9e11));
  [`Amount: Rs ${amount}`, `From: ${name}`, `UTR: ${utr}`, `Date: ${when}`]
    .forEach((line, i) => g.fillText(line, 40, 180 + i * 90));
  return { mime_type: 'image/png', data: canvas.toDataURL('image/png').split(',')[1] };
}

export default function Simulator({ chats, setChats, who, setWho }) {
  const customer = CUSTOMERS[who];
  const [text, setText] = useState('');
  const [signed, setSigned] = useState(true);
  const [amount, setAmount] = useState('900');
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
        { text: message.text ?? 'Payment screenshot', image: message.image, id: reply.id, timestamp: reply.timestamp, status: reply.status, outcome }] }));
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
    <div className="sim">
    <div className="simulator">
      <div className="customers">
        {CUSTOMERS.map((c, index) => (
          <button key={c.from} className={c.from === customer.from ? 'tab active' : 'tab'}
            onClick={() => setWho(index)}>{c.name}</button>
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
    </div>
    <div className="panel testing">
      <h2>Test a payment</h2>
      <p>Send a made-up screenshot as {customer.name} to see how it gets matched to an order.</p>
      <div className="tools">
        <label>Amount ₹ <input type="number" min="1" value={amount} onChange={(e) => setAmount(e.target.value)} /></label>
        <button disabled={busy || !amount} onClick={() => send({ image: sampleImage(amount, customer.name) })}>
          Send sample payment
        </button>
        <button disabled={busy || !chat.some((m) => m.image)}
          onClick={() => send({ image: chat.findLast((m) => m.image).image })}>
          Reuse last screenshot
        </button>
      </div>
      <div className="tools">
        <label>Upload screenshot <input type="file" accept="image/png,image/jpeg" disabled={busy}
          onChange={async (e) => {
            const file = e.target.files[0];
            e.target.value = '';
            if (file) send({ image: await readFile(file) });
          }} /></label>
      </div>
      <div className="tools">
        <label><input type="checkbox" checked={signed} onChange={(e) => setSigned(e.target.checked)} /> Signature on</label>
        <button disabled={busy || !last}
          onClick={() => send(last.image ? { image: last.image, id: last.id, timestamp: last.timestamp }
            : { text: last.text, id: last.id, timestamp: last.timestamp })}>
          Resend last message
        </button>
      </div>
    </div>
    </div>
  );
}
