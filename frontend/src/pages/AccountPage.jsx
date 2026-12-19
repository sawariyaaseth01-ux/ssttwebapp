import { useState } from 'react';
import { useAuth } from '../context/AuthContext';

export default function AccountPage({ navigate }) {
  const { authenticated, user, locked, accountAction, logout, notify } = useAuth();
  const [pinInput, setPinInput] = useState('');
  const [newPin, setNewPin] = useState('');
  const [busy, setBusy] = useState(false);

  if (!authenticated || !user) {
    return (
      <div className="card" style={{ maxWidth: 460, margin: '32px auto', textAlign: 'center' }}>
        <h2 style={{ marginTop: 0 }}>Sign In Required</h2>
        <p style={{ color: 'var(--ink-secondary)', fontSize: 13.5 }}>
          Sign in to view your profile and manage your 4-digit Quick PIN.
        </p>
        <button type="button" className="btn btn-gold" onClick={() => navigate('/login')}>
          Go to Sign In
        </button>
      </div>
    );
  }

  const runAction = async (payload, onSuccess) => {
    setBusy(true);
    try {
      const res = await accountAction(payload);
      if (res.message) notify(res.message, 'success');
      if (onSuccess) onSuccess(res);
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  if (locked) {
    return (
      <div style={{ maxWidth: 420, margin: '40px auto' }}>
        <div className="card-obsidian" style={{ textAlign: 'center', marginBottom: 16 }}>
          <div className="eyebrow" style={{ color: '#edcd85', justifyContent: 'center' }}>Session Protected</div>
          <h1 style={{ margin: '4px 0', fontSize: 22 }}>Unlock Workspace</h1>
          <p style={{ margin: 0, fontSize: 13, color: '#cbd5e1' }}>
            Enter your 4-digit Quick PIN for <strong>{user.name}</strong>.
          </p>
        </div>

        <form
          className="card"
          autoComplete="off"
          onSubmit={(e) => {
            e.preventDefault();
            runAction({ action: 'unlock', pin: pinInput }, () => {
              notify('Workspace unlocked.', 'success');
              navigate('/');
            });
          }}
          style={{ display: 'flex', flexDirection: 'column', gap: 14 }}
        >
          <label className="field">
            <span className="field-label">4-Digit Quick PIN</span>
            <input
              className="input font-mono"
              type="text"
              name="desk_pin_unlock"
              inputMode="numeric"
              maxLength={4}
              pattern="[0-9]{4}"
              required
              autoFocus
              autoComplete="off"
              data-lpignore="true"
              data-form-type="other"
              placeholder="••••"
              style={{ textAlign: 'center', fontSize: 24, letterSpacing: '0.5em', WebkitTextSecurity: 'disc' }}
              value={pinInput}
              onChange={(e) => setPinInput(e.target.value.replace(/\D/g, '').slice(0, 4))}
            />
          </label>
          <button type="submit" className="btn btn-gold" disabled={busy}>
            {busy ? 'Unlocking...' : 'Unlock Workspace'}
          </button>
          <button type="button" className="btn btn-outline" onClick={logout}>
            Sign Out
          </button>
        </form>
      </div>
    );
  }

  return (
    <div style={{ maxWidth: 720, margin: '0 auto', display: 'flex', flexDirection: 'column', gap: 18 }}>
      <div className="page-header" style={{ marginBottom: 4 }}>
        <div>
          <div className="eyebrow">Profile &amp; Quick PIN</div>
          <h1 className="page-title">{user.name}</h1>
          <p className="page-subtitle">
            {user.clientCode ? `Client ID: ${user.clientCode} · ` : ''}
            {user.email ? `${user.email} · ` : ''}
            {user.role.toUpperCase()} · Group: {user.groupName}
          </p>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          {user.hasPin && (
            <button
              type="button"
              className="btn btn-outline"
              onClick={() => runAction({ action: 'lock' }, () => notify('Workspace locked.', 'info'))}
            >
              Lock Workspace
            </button>
          )}
          <button type="button" className="btn btn-dark" onClick={logout}>
            Sign Out
          </button>
        </div>
      </div>

      <form
        className="card"
        autoComplete="off"
        onSubmit={(e) => {
          e.preventDefault();
          runAction({ action: 'pin', pin: newPin }, () => setNewPin(''));
        }}
        style={{ display: 'flex', flexDirection: 'column', gap: 12, maxWidth: 420 }}
      >
        <h2 style={{ margin: 0, fontSize: 17 }}>4-Digit Quick PIN</h2>
        <p style={{ margin: 0, fontSize: 12.5, color: 'var(--ink-secondary)' }}>
          Optional quick lock PIN. Client sessions stay signed in for 1 hour, after which Client ID login is required again.
        </p>
        <label className="field">
          <span className="field-label">New 4-Digit PIN</span>
          <input
            className="input font-mono"
            type="text"
            name="desk_pin_set"
            inputMode="numeric"
            maxLength={4}
            pattern="[0-9]{4}"
            required
            autoComplete="off"
            data-lpignore="true"
            data-form-type="other"
            placeholder="••••"
            style={{ WebkitTextSecurity: 'disc' }}
            value={newPin}
            onChange={(e) => setNewPin(e.target.value.replace(/\D/g, '').slice(0, 4))}
          />
        </label>
        <button type="submit" className="btn btn-gold" disabled={busy}>
          Save Quick PIN
        </button>
      </form>
    </div>
  );
}
