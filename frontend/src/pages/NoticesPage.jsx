import { useEffect, useState } from 'react';
import { apiRequest, apiUrl } from '../api/client';
import { useAuth } from '../context/AuthContext';

export default function NoticesPage({ navigate }) {
  const { authenticated, notify } = useAuth();
  const [flyers, setFlyers] = useState([]);
  const [deviceFilter, setDeviceFilter] = useState('All');

  useEffect(() => {
    if (!authenticated) return;
    (async () => {
      try {
        const res = await apiRequest('/api/notices');
        setFlyers(res.flyers || []);
      } catch (err) {
        notify(err.message, 'error');
      }
    })();
  }, [authenticated, notify]);

  if (!authenticated) {
    return (
      <div className="card" style={{ maxWidth: 460, margin: '36px auto', textAlign: 'center' }}>
        <h2 style={{ marginTop: 0 }}>Desk Announcements</h2>
        <p style={{ fontSize: 13.5, color: 'var(--ink-secondary)' }}>Sign in to read official notices and flyers from the trading desk.</p>
        <button type="button" className="btn btn-gold" onClick={() => navigate('/login')}>Sign In</button>
      </div>
    );
  }

  const visible = flyers.filter((f) => deviceFilter === 'All' || f.channel === 'Both' || f.channel === deviceFilter);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      <div className="page-header" style={{ marginBottom: 0 }}>
        <div>
          <div className="eyebrow">Broadcasts</div>
          <h1 className="page-title">Notice Board</h1>
          <p className="page-subtitle">Official announcements published by the SSTT operations desk.</p>
        </div>
        <div className="tab-bar">
          {['All', 'Website', 'Mobile'].map((ch) => (
            <button key={ch} type="button" className={`tab-btn ${deviceFilter === ch ? 'active' : ''}`} onClick={() => setDeviceFilter(ch)}>
              {ch}
            </button>
          ))}
        </div>
      </div>

      {visible.length === 0 ? (
        <div className="card" style={{ color: 'var(--ink-secondary)', fontSize: 13.5 }}>
          No desk announcements for this channel.
        </div>
      ) : (
        <div className="grid-two">
          {visible.map((f) => (
            <article key={f.id} className="card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                <span className="badge badge-info">{f.channel}</span>
                <span style={{ fontSize: 11.5, color: 'var(--ink-muted)' }}>{f.createdLabel}</span>
              </div>
              <h2 style={{ margin: 0, fontSize: 18 }}>{f.title}</h2>
              <p style={{ margin: 0, fontSize: 13.5, color: 'var(--ink-secondary)', lineHeight: 1.55 }}>{f.body}</p>
              {f.hasImage && (
                <img
                  src={apiUrl(`/api/flyers/${f.id}/image`)}
                  alt={f.title}
                  style={{ width: '100%', maxHeight: 280, objectFit: 'cover', borderRadius: 12, border: '1px solid var(--border-light)' }}
                />
              )}
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
