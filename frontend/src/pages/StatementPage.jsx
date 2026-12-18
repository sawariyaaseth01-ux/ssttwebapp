import { useEffect, useState } from 'react';
import { apiRequest, apiUrl } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { formatINR, phaseTone } from '../utils/format';

export default function StatementPage({ navigate }) {
  const { authenticated, user, todayIst, notify } = useAuth();
  const [orders, setOrders] = useState([]);

  useEffect(() => {
    if (!authenticated) return;
    (async () => {
      try {
        const res = await apiRequest('/api/orders');
        setOrders(res.orders || []);
      } catch (err) {
        notify(err.message, 'error');
      }
    })();
  }, [authenticated, notify]);

  if (!authenticated) {
    return (
      <div className="card" style={{ maxWidth: 460, margin: '36px auto', textAlign: 'center' }}>
        <h2 style={{ marginTop: 0 }}>Account Statement</h2>
        <p style={{ fontSize: 13.5, color: 'var(--ink-secondary)' }}>Sign in to export CSV or print your settlement statement.</p>
        <button type="button" className="btn btn-gold" onClick={() => navigate('/login')}>Sign In</button>
      </div>
    );
  }

  const settledTotal = orders.filter((o) => o.phase === 'Settled').reduce((acc, o) => acc + Number(o.total || 0), 0);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      <div className="page-header no-print" style={{ marginBottom: 0 }}>
        <div>
          <div className="eyebrow">Audit & Reporting</div>
          <h1 className="page-title">Account Statement</h1>
          <p className="page-subtitle">{user?.name} · Generated {todayIst} IST</p>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <a href={apiUrl('/api/statement.csv')} className="btn btn-outline">Download CSV</a>
          <button type="button" className="btn btn-gold" onClick={() => window.print()}>Print / Save PDF</button>
        </div>
      </div>

      <div className="grid-kpi">
        <div className="card">
          <div style={{ fontSize: 11.5, color: 'var(--ink-muted)', fontWeight: 700 }}>TOTAL ENTRIES</div>
          <div className="font-mono" style={{ fontSize: 24, fontWeight: 800, marginTop: 4 }}>{orders.length}</div>
        </div>
        <div className="card">
          <div style={{ fontSize: 11.5, color: 'var(--ink-muted)', fontWeight: 700 }}>SETTLED VOLUME (INR)</div>
          <div className="font-mono" style={{ fontSize: 24, fontWeight: 800, marginTop: 4, color: 'var(--emerald-ink)' }}>
            {formatINR(settledTotal)}
          </div>
        </div>
      </div>

      <div className="card">
        <div className="table-wrap">
          <table className="desk-table">
            <thead>
              <tr>
                <th>Reference</th>
                <th>Product</th>
                <th>Side</th>
                <th>Qty</th>
                <th>Rate</th>
                <th>Total INR</th>
                <th>Status</th>
                <th>Date IST</th>
              </tr>
            </thead>
            <tbody>
              {orders.map((o) => (
                <tr key={o.id}>
                  <td className="font-mono" style={{ fontWeight: 700 }}>#{String(o.id).padStart(5, '0')}</td>
                  <td style={{ textTransform: 'uppercase', fontWeight: 700 }}>{o.product}</td>
                  <td>{o.side}</td>
                  <td className="font-mono">{o.qty || '—'}</td>
                  <td className="font-mono">{o.rate ? formatINR(o.rate) : '—'}</td>
                  <td className="font-mono" style={{ fontWeight: 700 }}>{formatINR(o.total)}</td>
                  <td><span className={`badge ${phaseTone(o.phase)}`}>{o.phase}</span></td>
                  <td style={{ fontSize: 12 }}>{o.createdLabel}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
