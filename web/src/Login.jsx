import { useState } from 'react';
import { api } from './api.js';

export default function Login({ onDone }) {
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(event) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      await api(`/api/auth/${creating ? 'register' : 'login'}`, 'POST',
        Object.fromEntries(new FormData(event.target)));
      await onDone();
    } catch (err) { setError(err.message); }
    setBusy(false);
  }

  return (
    <div className="panel narrow">
      <h2>{creating ? 'Create your account' : 'Log in'}</h2>
      {error && <p className="warning" role="alert">{error}</p>}
      <form className="stack" onSubmit={submit}>
        <label>Email<input name="email" type="email" autoComplete="username" required /></label>
        <label>Password<input name="password" type="password" required minLength={creating ? 8 : undefined}
          autoComplete={creating ? 'new-password' : 'current-password'} /></label>
        {creating && (
          <>
            <label>Business name<input name="businessName" required /></label>
            <label>WhatsApp number with country code<input name="whatsappNumber" inputMode="numeric" placeholder="919876543210" required /></label>
          </>
        )}
        <button className="confirm" disabled={busy}>{creating ? 'Create account' : 'Log in'}</button>
      </form>
      <p><button className="link" onClick={() => { setCreating(!creating); setError(''); }}>
        {creating ? 'I already have an account' : 'Create a new account'}
      </button></p>
    </div>
  );
}
