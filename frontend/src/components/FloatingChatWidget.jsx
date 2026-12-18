import { useCallback, useEffect, useState } from 'react';
import { apiRequest } from '../api/client';
import { useAuth } from '../context/AuthContext';

export default function FloatingChatWidget() {
  const { authenticated, user, marketOpen, notify } = useAuth();
  const [open, setOpen] = useState(false);
  const [clients, setClients] = useState([]);
  const [targetClientId, setTargetClientId] = useState(null);
  const [thread, setThread] = useState([]);
  const [body, setBody] = useState('');
  const [busy, setBusy] = useState(false);

  const loadSupport = useCallback(
    async (cid) => {
      if (!authenticated) return;
      try {
        const qs = cid ? `?clientId=${cid}` : '';
        const res = await apiRequest(`/api/support${qs}`, { headers: { 'X-Desk-Poll': '1' } });
        setClients(res.clients || []);
        setTargetClientId(res.targetClientId);
        setThread(res.thread || []);
      } catch {
        // Ignore background poll errors
      }
    },
    [authenticated]
  );

  useEffect(() => {
    if (!authenticated) return undefined;
    loadSupport();
    const timer = setInterval(() => {
      if (open || user?.role === 'admin') {
        loadSupport(targetClientId);
      }
    }, 15000);
    return () => clearInterval(timer);
  }, [authenticated, open, user?.role, targetClientId, loadSupport]);

  if (!authenticated || user?.rotate) return null;

  const waitingCount = user?.role === 'admin' ? clients.filter((c) => c.waiting).length : 0;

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
    <div className="floating-chat-wrap no-print">
      {open ? (
        <div className="floating-chat-panel">
          <div className="floating-chat-head">
            <div>
              <strong style={{ color: '#edcd85', fontSize: 13.5 }}>
                {user?.role === 'admin' ? 'Admin Live Support' : 'SSTT Support Concierge'}
              </strong>
              <div style={{ fontSize: 11, color: marketOpen ? '#6ee7b7' : '#fda4af' }}>
                {marketOpen ? '● Online (11:30 AM – 7:00 PM IST)' : '● Offline — Messages queued'}
              </div>
            </div>
            <button type="button" className="btn btn-outline btn-sm" style={{ minHeight: 30, padding: '4px 10px', background: '#173456', color: '#fff', borderColor: 'rgba(255,255,255,0.2)' }} onClick={() => setOpen(false)}>
              ✕
            </button>
          </div>

          {user?.role === 'admin' && clients.length > 0 && (
            <div style={{ padding: '8px 12px', borderBottom: '1px solid var(--border)', background: '#f8fafc' }}>
              <select
                className="select"
                style={{ minHeight: 36, padding: '6px 10px', fontSize: 12.5 }}
                value={targetClientId || ''}
                onChange={(e) => loadSupport(Number(e.target.value))}
              >
                {clients.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} {c.waiting ? '🔔 (Waiting)' : ''}
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="floating-chat-body">
            {thread.length === 0 ? (
              <div style={{ textAlign: 'center', color: 'var(--ink-muted)', fontSize: 12.5, padding: '24px 10px' }}>
                Send a message to start a private conversation with the desk.
              </div>
            ) : (
              thread.map((m) => {
                const isMine = (user?.role === 'admin' && m.sender === 'admin') || (user?.role === 'client' && m.sender === 'client');
                return (
                  <div
                    key={m.id}
                    style={{
                      alignSelf: isMine ? 'flex-end' : 'flex-start',
                      maxWidth: '84%',
                      padding: '8px 11px',
                      borderRadius: 12,
                      fontSize: 12.5,
                      background: isMine ? 'var(--navy)' : m.sender === 'bot' ? 'var(--cream)' : '#eef2f6',
                      color: isMine ? '#fff' : 'var(--ink)',
                    }}
                  >
                    <div style={{ fontSize: 10, fontWeight: 700, opacity: 0.72, marginBottom: 2 }}>
                      {m.sender === 'admin' ? 'Desk' : m.sender === 'bot' ? 'Assistant' : 'Client'} · {m.createdLabel}
                    </div>
                    <div style={{ whiteSpace: 'pre-wrap' }}>{m.body}</div>
                  </div>
                );
              })
            )}
          </div>

          {targetClientId && (
            <form onSubmit={sendMsg} style={{ display: 'flex', gap: 6, padding: 10, borderTop: '1px solid var(--border)', background: '#fff' }}>
              <input
                className="input"
                style={{ minHeight: 38, padding: '6px 10px', fontSize: 13 }}
                required
                placeholder="Type a message..."
                value={body}
                onChange={(e) => setBody(e.target.value)}
              />
              <button type="submit" className="btn btn-gold btn-sm" style={{ minHeight: 38 }} disabled={busy}>
                Send
              </button>
            </form>
          )}
        </div>
      ) : (
        <button type="button" className="btn btn-gold floating-chat-btn" onClick={() => setOpen(true)}>
          <span>💬 {user?.role === 'admin' ? 'Admin Chat' : 'Help Chat'}</span>
          {waitingCount > 0 && (
            <span className="badge badge-closed" style={{ padding: '2px 7px', fontSize: 11 }}>
              {waitingCount}
            </span>
          )}
        </button>
      )}
    </div>
  );
}
