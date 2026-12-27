import { useState } from 'react';

// The seller sends the reply; nothing goes to the customer automatically
export default function Reply({ order, title, message }) {
  const [text, setText] = useState(message);
  const [copied, setCopied] = useState(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
    } catch { setCopied(false); }
  }

  return (
    <div className="reply">
      <label htmlFor="reply">{title}</label>
      <textarea id="reply" rows="4" value={text} onChange={(e) => { setText(e.target.value); setCopied(false); }} />
      <button onClick={copy}>{copied ? 'Copied' : 'Copy message'}</button>
      <a href={`https://wa.me/${order.wa_id}?text=${encodeURIComponent(text)}`} target="_blank" rel="noreferrer">Open in WhatsApp</a>
    </div>
  );
}
