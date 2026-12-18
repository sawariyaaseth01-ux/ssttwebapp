import { useEffect, useMemo, useState } from 'react';
import { apiRequest } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { formatINR, phaseTone } from '../utils/format';

export default function OrdersPage({ navigate }) {
  const { authenticated, notify } = useAuth();
  const [orders, setOrders] = useState([]);
  const [phaseGroup, setPhaseGroup] = useState('all');
  const [sideFilter, setSideFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!authenticated) {
      setLoading(false);
      return;
    }
    (async () => {
      try {
        const res = await apiRequest('/api/orders');
        setOrders(res.orders || []);
      } catch (err) {
        notify(err.message, 'error');
      } finally {
        setLoading(false);
      }
    })();
  }, [authenticated, notify]);

  const filtered = useMemo(() => {
    return orders.filter((o) => {
      if (phaseGroup === 'pending' && !['Requested', 'Quoted', 'Accepted', 'Token issued'].includes(o.phase)) return false;
      if (phaseGroup === 'unsettled' && !['Receipt submitted', 'Payment confirmed', 'Delivery details received', 'Office notified'].includes(o.phase)) return false;
      if (phaseGroup === 'settled' && o.phase !== 'Settled') return false;
      if (phaseGroup === 'cancelled' && o.phase !== 'Cancelled') return false;
      if (sideFilter !== 'all' && o.side !== sideFilter) return false;
      if (search.trim()) {
        const q = search.trim().toLowerCase();
        const hay = `${o.id} ${o.product} ${o.side} ${o.phase} ${o.clientName || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [orders, phaseGroup, sideFilter, search]);

  if (!authenticated) {
    return (
      <div className="card" style={{ maxWidth: 460, margin: '36px auto', textAlign: 'center' }}>
        <h2 style={{ marginTop: 0 }}>Transactions & Settlements</h2>
        <p style={{ fontSize: 13.5, color: 'var(--ink-secondary)' }}>
          Sign in to view your pending, unsettled, and settled trade requests.
        </p>
        <button type="button" className="btn btn-gold" onClick={() => navigate('/login')}>
          Sign In
        </button>
      </div>
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      <div className="page-header" style={{ marginBottom: 0 }}>
        <div>
          <div className="eyebrow">Settlement Ledger</div>
          <h1 className="page-title">Orders & Settlements</h1>
          <p className="page-subtitle">Track quotes, serial tokens, payment receipts, and delivery proofs.</p>
        </div>
        <button type="button" className="btn btn-gold" onClick={() => navigate('/markets')}>
          + New Market Quote
        </button>
      </div>

      <div className="card" style={{ display: 'flex', flexWrap: 'wrap', gap: 12, alignItems: 'center', justifyContent: 'space-between' }}>
        <div className="tab-bar">
          {[
            ['all', 'All'],
            ['pending', 'Pending'],
            ['unsettled', 'Unsettled'],
            ['settled', 'Settled'],
            ['cancelled', 'Cancelled'],
          ].map(([key, label]) => (
            <button key={key} type="button" className={`tab-btn ${phaseGroup === key ? 'active' : ''}`} onClick={() => setPhaseGroup(key)}>
              {label}
            </button>
          ))}
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
          <select className="select" style={{ width: 140 }} value={sideFilter} onChange={(e) => setSideFilter(e.target.value)}>
            <option value="all">All Sides</option>
            <option value="buy">Buy</option>
            <option value="sell">Sell</option>
            <option value="transfer">Transfer</option>
          </select>
          <input
            className="input"
            style={{ width: 210 }}
            placeholder="Search #ID, USDT, AED..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
      </div>

      <div className="card">
        {loading ? (
          <div>Loading orders...</div>
        ) : filtered.length === 0 ? (
          <p style={{ margin: 0, color: 'var(--ink-secondary)', fontSize: 13.5 }}>No matching transactions found.</p>
        ) : (
          <div className="table-wrap">
            <table className="desk-table">
              <thead>
                <tr>
                  <th>Reference</th>
                  <th>Product</th>
                  <th>Quantity</th>
                  <th>Total INR</th>
                  <th>Stage</th>
                  <th>Timestamp</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((o) => (
                  <tr key={o.id}>
                    <td className="font-mono" style={{ fontWeight: 700 }}>#{String(o.id).padStart(5, '0')}</td>
                    <td>
                      <strong style={{ textTransform: 'uppercase' }}>{o.product}</strong> · {o.side}
                      {o.clientName ? <div style={{ fontSize: 11.5, color: 'var(--ink-muted)' }}>{o.clientName}</div> : null}
                    </td>
                    <td className="font-mono">{o.qty ? o.qty.toLocaleString('en-IN') : '—'}</td>
                    <td className="font-mono" style={{ fontWeight: 700 }}>{formatINR(o.total)}</td>
                    <td><span className={`badge ${phaseTone(o.phase)}`}>{o.phase}</span></td>
                    <td style={{ fontSize: 12, color: 'var(--ink-secondary)' }}>{o.createdLabel}</td>
                    <td style={{ textAlign: 'right' }}>
                      <button type="button" className="btn btn-dark btn-sm" onClick={() => navigate(`/orders/${o.id}`)}>
                        Manage →
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
