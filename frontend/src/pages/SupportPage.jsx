import { useCallback, useEffect, useState } from 'react';
import { apiRequest } from '../api/client';
import { useAuth } from '../context/AuthContext';

export default function SupportPage({ navigate }) {
  const { authenticated, user, marketOpen, notify } = useAuth();
  const [clients, setClients] = useState([]);
  const [targetClientId, setTargetClientId] = useState(null);
  const [thread, setThread] = useState([]);
  const [body, setBody] = useState('');
  const [busy, setBusy] = useState(false);

  const loadThread = useCallback(
    async (clientId) => {
      if (!authenticated) return;
      try {
        const qs = clientId ? `?clientId=${clientId}` : '';
        const res = await apiRequest(`/api/support${qs}`);
        setClients(res.clients || []);
        setTargetClientId(res.targetClientId);
        setThread(res.thread || []);
      } catch (err) {
        notify(err.message, 'error');
      }
    },
    [authenticated, notify]
  );

  useEffect(() => {
    loadThread();
  }, [loadThread]);

  if (!authenticated) {
    return (
      <div className="card" style={{ maxWidth: 460, margin: '36px auto', textAlign: 'center' }}>
        <h2 style={{ marginTop: 0 }}>Desk Support Concierge</h2>
        <p style={{ fontSize: 13.5, color: 'var(--ink-secondary)' }}>Sign in to open a private conversation with the trading desk.</p>
        <button type="button" className="btn btn-gold" onClick={() => navigate('/login')}>Sign In</button>
      </div>
    );
  }

  const sendMsg = async (e) => {
    e.preventDefault();
    if (!body.trim()) return;
    setBusy(true);
    try {
      const res = await apiRequest('/api/support', {
        method: 'POST',
        body: { body, ...(user?.role === 'admin' ? { clientId: targetClientId } : {}) },
      });
      setThread(res.thread || []);
      setBody('');
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      <div className="page-header" style={{ marginBottom: 0 }}>
        <div>
          <div className="eyebrow">Private Desk Messaging</div>
          <h1 className="page-title">Support Concierge</h1>
          <p className="page-subtitle">
            {marketOpen
              ? 'Desk representatives are online (Mon–Sat, 11:30 AM – 7:00 PM IST).'
              : 'Desk is currently offline. Leave your inquiry and mobile number for follow-up.'}
          </p>
        </div>
      </div>

      <div className={user?.role === 'admin' ? 'grid-split' : ''}>
        {user?.role === 'admin' && (
          <section className="card" style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            <h2 style={{ margin: '0 0 6px', fontSize: 16 }}>Client Threads ({clients.length})</h2>
            {clients.length === 0 ? (
              <p style={{ margin: 0, fontSize: 13, color: 'var(--ink-secondary)' }}>No client accounts created yet.</p>
            ) : (
              clients.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => loadThread(c.id)}
                  className="btn btn-outline"
                  style={{
                    justifyContent: 'space-between',
                    borderColor: targetClientId === c.id ? 'var(--gold-500)' : 'var(--border-light)',
                    background: targetClientId === c.id ? '#fffbeb' : '#ffffff',
                  }}
                >
                  <span>{c.name}</span>
                  {c.waiting ? <span className="badge badge-warn">Waiting</span> : <span style={{ fontSize: 11, color: 'var(--ink-muted)' }}>{c.phone}</span>}
                </button>
              ))
            )}
          </section>
        )}

        <section className="card" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10, minHeight: 280, maxHeight: 420, overflowY: 'auto', padding: 6 }}>
            {thread.length === 0 ? (
              <div style={{ margin: 'auto', textAlign: 'center', color: 'var(--ink-muted)', fontSize: 13.5 }}>
                Send a message below to start a private support conversation.
              </div>
            ) : (
              thread.map((m) => {
                const isMine = (user?.role === 'admin' && m.sender === 'admin') || (user?.role === 'client' && m.sender === 'client');
                return (
                  <div
                    key={m.id}
                    style={{
                      alignSelf: isMine ? 'flex-end' : 'flex-start',
                      maxWidth: '82%',
                      padding: '10px 14px',
                      borderRadius: 14,
                      background: isMine ? '#0b121c' : m.sender === 'bot' ? '#fffbeb' : '#f1ede4',
                      color: isMine ? '#ffffff' : 'var(--ink-primary)',
                      border: m.sender === 'bot' ? '1px solid var(--amber-border)' : '1px solid transparent',
                    }}
                  >
                    <div style={{ fontSize: 10.5, fontWeight: 700, opacity: 0.75, marginBottom: 3 }}>
                      {m.sender === 'admin' ? 'Trading Desk' : m.sender === 'bot' ? 'Desk Assistant' : 'Client'} · {m.createdLabel}
                    </div>
                    <div style={{ fontSize: 13.5, lineHeight: 1.45, whiteSpace: 'pre-wrap' }}>{m.body}</div>
                  </div>
                );
              })
            )}
          </div>

          {targetClientId && (
            <form onSubmit={sendMsg} style={{ display: 'flex', gap: 8, borderTop: '1px solid var(--border-light)', paddingTop: 12 }}>
              <input
                className="input"
                required
                maxLength={2000}
                placeholder="Write a message..."
                value={body}
                onChange={(e) => setBody(e.target.value)}
              />
              <button type="submit" className="btn btn-gold" disabled={busy}>
                {busy ? 'Sending...' : 'Send'}
              </button>
            </form>
          )}
        </section>
      </div>
    </div>
  );
}
