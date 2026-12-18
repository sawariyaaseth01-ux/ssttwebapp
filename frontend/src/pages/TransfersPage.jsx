import { useCallback, useEffect, useState } from 'react';
import { apiRequest } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { createNonce, formatINR, phaseTone } from '../utils/format';

export default function TransfersPage({ navigate }) {
  const { authenticated, user, marketOpen, notify } = useAuth();
  const [transfers, setTransfers] = useState([]);
  const [origin, setOrigin] = useState('');
  const [destination, setDestination] = useState('');
  const [amount, setAmount] = useState('');
  const [weight, setWeight] = useState('');
  const [nonce, setNonce] = useState(() => createNonce());
  const [busy, setBusy] = useState(false);

  const loadTransfers = useCallback(async () => {
    if (!authenticated) return;
    try {
      const res = await apiRequest('/api/orders');
      setTransfers((res.orders || []).filter((o) => o.side === 'transfer'));
    } catch (err) {
      notify(err.message, 'error');
    }
  }, [authenticated, notify]);

  useEffect(() => {
    loadTransfers();
  }, [loadTransfers]);

  const submitTransfer = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await apiRequest('/api/transfers', {
        method: 'POST',
        body: { nonce, origin, destination, amount, weight },
      });
      notify('Domestic transfer request submitted.', 'success');
      navigate(`/orders/${res.order.id}`);
    } catch (err) {
      notify(err.message, 'error');
      setNonce(createNonce());
    } finally {
      setBusy(false);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      <div className="page-header" style={{ marginBottom: 0 }}>
        <div>
          <div className="eyebrow">Inter-City Desk</div>
          <h1 className="page-title">Domestic Transfers</h1>
          <p className="page-subtitle">Arrange secure city-to-city handover with two-way serial token verification.</p>
        </div>
      </div>

      <div className="badge badge-warn" style={{ padding: '12px 16px', borderRadius: 14, whiteSpace: 'normal', lineHeight: 1.5 }}>
        FOR THIS PRODUCT PLEASE CONTACT HELPLINE DIRECTLY. NO RATE NEGOTIATION WILL BE THERE; YOU CAN QUERY DELIVERY AND PICKUP LOCATIONS.
      </div>

      <div className="grid-split">
        <section className="card">
          <h2 style={{ margin: '0 0 12px', fontSize: 17 }}>Request Transfer</h2>
          {!authenticated ? (
            <button type="button" className="btn btn-gold" onClick={() => navigate('/login')}>
              Sign In to Request Transfer
            </button>
          ) : user?.role === 'admin' ? (
            <p style={{ margin: 0, fontSize: 13.5, color: 'var(--ink-secondary)' }}>
              Use a client account to submit transfer requests, or manage incoming requests in Orders.
            </p>
          ) : (
            <form onSubmit={submitTransfer} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div className="grid-form">
                <label className="field">
                  <span className="field-label">From City</span>
                  <input className="input" required placeholder="e.g., Bhopal" value={origin} onChange={(e) => setOrigin(e.target.value)} />
                </label>
                <label className="field">
                  <span className="field-label">To City</span>
                  <input className="input" required placeholder="e.g., Delhi" value={destination} onChange={(e) => setDestination(e.target.value)} />
                </label>
                <label className="field">
                  <span className="field-label">Amount (INR)</span>
                  <input className="input font-mono" type="number" min="0.01" step="0.01" placeholder="250000" value={amount} onChange={(e) => setAmount(e.target.value)} />
                </label>
                <label className="field">
                  <span className="field-label">OR Weight (kg)</span>
                  <input className="input font-mono" type="number" min="0.001" step="0.001" placeholder="1.5" value={weight} onChange={(e) => setWeight(e.target.value)} />
                </label>
              </div>
              <button type="submit" className="btn btn-gold" disabled={!marketOpen || busy}>
                {!marketOpen ? 'Desk Closed' : busy ? 'Submitting...' : 'Send Transfer Request'}
              </button>
            </form>
          )}
        </section>

        <section className="card">
          <h2 style={{ margin: '0 0 12px', fontSize: 17 }}>Recent Transfers</h2>
          {!authenticated ? (
            <p style={{ margin: 0, fontSize: 13, color: 'var(--ink-secondary)' }}>Sign in to see your transfer history.</p>
          ) : transfers.length === 0 ? (
            <p style={{ margin: 0, fontSize: 13, color: 'var(--ink-secondary)' }}>No domestic transfers recorded yet.</p>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {transfers.map((t) => (
                <div
                  key={t.id}
                  style={{
                    padding: 12,
                    borderRadius: 12,
                    border: '1px solid var(--border-light)',
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: 10,
                  }}
                >
                  <div>
                    <strong className="font-mono">#{String(t.id).padStart(5, '0')}</strong> · {t.details?.From} → {t.details?.To}
                    <div style={{ fontSize: 12, color: 'var(--ink-secondary)' }}>
                      {t.total > 0 ? formatINR(t.total) : ''} {t.details?.['Weight (kg)'] ? `· ${t.details['Weight (kg)']} kg` : ''}
                    </div>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <span className={`badge ${phaseTone(t.phase)}`}>{t.phase}</span>
                    <button type="button" className="btn btn-outline btn-sm" onClick={() => navigate(`/orders/${t.id}`)}>
                      Open
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
