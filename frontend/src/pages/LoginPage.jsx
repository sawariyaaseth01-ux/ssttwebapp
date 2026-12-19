import { useState } from 'react';
import { useAuth } from '../context/AuthContext';
import BrandLogo from '../components/BrandLogo';

export default function LoginPage({ navigate }) {
  const { login, notify } = useAuth();
  const [identifier, setIdentifier] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      const res = await login(identifier.trim().toUpperCase(), 'client');
      notify('Signed in successfully.', 'success');
      navigate('/');
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div style={{ maxWidth: 460, margin: '36px auto' }}>
      <div className="card-obsidian" style={{ marginBottom: 16, textAlign: 'center' }}>
        <div style={{ display: 'inline-flex', marginBottom: 12 }}>
          <BrandLogo />
        </div>
        <h1 style={{ margin: 0, fontSize: 22, color: '#edcd85' }}>Client Desk Sign In</h1>
        <p style={{ margin: '6px 0 0', fontSize: 13, color: '#cbd5e1' }}>
          Enter your Client ID to sign in.
        </p>
      </div>

      <form className="card" onSubmit={handleSubmit} autoComplete="off" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <label className="field">
          <span className="field-label">Client ID</span>
          <input
            className="input font-mono"
            type="text"
            required
            autoComplete="off"
            data-lpignore="true"
            placeholder="e.g. ST4K9M2P"
            value={identifier}
            onChange={(e) => setIdentifier(e.target.value)}
          />
        </label>

        <button type="submit" className="btn primary" disabled={submitting} style={{ width: '100%' }}>
          {submitting ? 'Signing in...' : 'Sign In to Workspace'}
        </button>
      </form>
    </div>
  );
}
