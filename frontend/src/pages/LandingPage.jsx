import { useState } from 'react';
import { useAuth } from '../context/AuthContext';

export default function LandingPage({ navigate, mode = 'client' }) {
  const { login, marketOpen, todayIst, notify } = useAuth();
  const [identifier, setIdentifier] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const isAdminPortal = mode === 'admin';

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      const cleaned = isAdminPortal ? identifier.trim() : identifier.trim().toUpperCase();
      const res = await login(cleaned, isAdminPortal ? 'admin' : 'client');
      notify('Signed in successfully.', 'success');
      if (res.user?.role === 'admin') {
        navigate('/admin/rates');
      } else {
        navigate('/');
      }
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="login-page">
      <div className="login">
        <div className="authbox">
          {/* Left Royal Brand Panel */}
          <div className="brand">
            <img src="/sstt-logo.jpg" alt="SSTT Emblem" />
            <div className="ornament">
              <span>✦</span>
            </div>
            <div>SANWARIYA SETH TRUST</div>
            <svg className="waves" viewBox="0 0 400 160" preserveAspectRatio="none" aria-hidden="true">
              <path d="M0 110 Q100 55 200 100 T400 85" />
              <path d="M0 128 Q110 78 210 118 T400 104" />
              <path d="M0 144 Q120 98 220 134 T400 122" />
            </svg>
          </div>

          {/* Right Access / Sign In Panel (Single-Box Client ID or Admin Email) */}
          <div className="access">
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
              <span className="eyebrow" style={{ marginBottom: 0 }}>{isAdminPortal ? 'ADMIN DESK' : 'CLIENT DESK'}</span>
              <span className={`badge ${marketOpen ? 'badge-open' : 'badge-closed'}`}>
                <span className="dot-pulse" />
                {marketOpen ? 'Desk Open' : 'Desk Closed'}
              </span>
            </div>

            <h1>{isAdminPortal ? 'Admin Sign in' : 'Sign in'}</h1>
            <p>
              {isAdminPortal
                ? 'Enter your Administrator email to access operations control.'
                : 'Enter your Client ID to access your workspace.'}
            </p>

            <form onSubmit={handleSubmit} autoComplete="off" style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
              <label className="field">
                <span className="field-label">{isAdminPortal ? 'Administrator Email' : 'Client ID'}</span>
                <input
                  className="input font-mono"
                  type={isAdminPortal ? 'email' : 'text'}
                  name="desk_identifier"
                  required
                  autoComplete="off"
                  data-lpignore="true"
                  data-form-type="other"
                  placeholder={isAdminPortal ? 'e.g. admin@domain.com' : 'e.g. ST4K9M2P'}
                  value={identifier}
                  onChange={(e) => setIdentifier(e.target.value)}
                />
              </label>

              <button type="submit" className="btn primary" disabled={submitting} style={{ width: '100%' }}>
                <span>{submitting ? 'Signing in...' : 'Sign in'}</span>
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" style={{ width: 17, height: 17 }} aria-hidden="true">
                  <path d="M5 12h14M13 6l6 6-6 6" />
                </svg>
              </button>
            </form>
          </div>
        </div>
      </div>

      <footer className="login-credit">
        <div
          style={{
            maxWidth: 1000,
            margin: '0 auto',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            textAlign: 'center',
            gap: 2,
          }}
        >
          <span>Designed &amp; Developed by</span>
          <strong>ELVRIX TechSolutions™</strong>
          <span>© 2026</span>
        </div>
      </footer>
    </div>
  );
}
