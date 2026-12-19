import { useCallback, useEffect, useState } from 'react';
import { apiRequest } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { formatINR, phaseTone } from '../utils/format';

export default function MarketsPage({ overviewMode = false, navigate }) {
  const { authenticated, notify } = useAuth();
  const [data, setData] = useState({ products: [], stars: [], marketOpen: false, version: '' });
  const [recentOrders, setRecentOrders] = useState([]);
  const [rateHistory, setRateHistory] = useState([]);
  const [filter, setFilter] = useState('all');
  const [loading, setLoading] = useState(true);

  const loadMarkets = useCallback(async () => {
    try {
      const m = await apiRequest('/api/markets');
      setData(m);
      if (overviewMode && authenticated) {
        try {
          const o = await apiRequest('/api/orders');
          setRecentOrders((o.orders || []).slice(0, 5));
        } catch {
          setRecentOrders([]);
        }
      }
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setLoading(false);
    }
  }, [authenticated, notify, overviewMode]);

  useEffect(() => {
    loadMarkets();
  }, [loadMarkets]);

  // Live background version polling without bumping session idle timer
  useEffect(() => {
    const timer = setInterval(async () => {
      try {
        const res = await apiRequest('/api/market-version', { headers: { 'X-Desk-Poll': '1' } });
        if (data.version && res.version !== data.version) {
          loadMarkets();
        }
      } catch {
        // Ignore transient poll errors
      }
    }, 15000);
    return () => clearInterval(timer);
  }, [data.version, loadMarkets]);

  const toggleStar = async (e, pid) => {
    e.stopPropagation();
    if (!authenticated) {
      navigate('/login');
      return;
    }
    try {
      const res = await apiRequest(`/api/products/${pid}/star`, { method: 'POST', body: {} });
      setData((prev) => ({
        ...prev,
        stars: res.starred ? [...new Set([...prev.stars, pid])] : prev.stars.filter((id) => id !== pid),
      }));
    } catch (err) {
      notify(err.message, 'error');
    }
  };

  const sortedProducts = [...data.products].sort((a, b) => {
    const aStar = data.stars.includes(a.id) ? 0 : 1;
    const bStar = data.stars.includes(b.id) ? 0 : 1;
    return aStar - bStar;
  });

  const visibleProducts =
    filter === 'starred' ? sortedProducts.filter((p) => data.stars.includes(p.id)) : sortedProducts;
  const featured = sortedProducts[0];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 22 }}>
      <div className="page-header" style={{ marginBottom: 0 }}>
        <div>
          <div className="eyebrow">{overviewMode ? 'Private Treasury Desk' : 'Live Quote Board'}</div>
          <h1 className="page-title">{overviewMode ? 'Desk Overview' : 'Markets & Rates'}</h1>
          <p className="page-subtitle">
            {authenticated
              ? 'Live desk-managed rates in INR. Star any instrument to pin it to the top of your board.'
              : 'Preview reference rates. Sign in with your referral account to access live desk quotes and trading.'}
          </p>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <button type="button" className="btn btn-outline" onClick={() => navigate('/transfers')}>
            Domestic Transfers
          </button>
          {!authenticated && (
            <button type="button" className="btn btn-gold" onClick={() => navigate('/login')}>
              Sign In
            </button>
          )}
        </div>
      </div>

      {overviewMode && (
        <div className="grid-split">
          {featured ? (
            <section className="card-obsidian" style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 18, flexWrap: 'wrap' }}>
              <div style={{ flex: 1, minWidth: 220 }}>
                <div className="eyebrow" style={{ color: '#f3dc98' }}>Featured Desk Instrument</div>
                <h2 style={{ margin: '4px 0 8px', fontSize: 24 }}>
                  {featured.label} <span className="font-mono" style={{ fontSize: 15, color: '#f3dc98' }}>{featured.code}</span>
                </h2>
                <div style={{ display: 'flex', gap: 24, marginBottom: 16 }}>
                  <div>
                    <div style={{ fontSize: 11, color: '#94a3b8', textTransform: 'uppercase', fontWeight: 700 }}>Client Buy</div>
                    <div className="font-mono" style={{ fontSize: 24, fontWeight: 800, color: '#f3dc98' }}>
                      {featured.buySuspended ? 'SUSPENDED' : formatINR(featured.baseBuyRate)}
                    </div>
                  </div>
                  <div>
                    <div style={{ fontSize: 11, color: '#94a3b8', textTransform: 'uppercase', fontWeight: 700 }}>Client Sell</div>
                    <div className="font-mono" style={{ fontSize: 24, fontWeight: 800, color: '#ffffff' }}>
                      {featured.sellSuspended ? 'SUSPENDED' : formatINR(featured.baseSellRate)}
                    </div>
                  </div>
                </div>
                <button type="button" className="btn btn-gold" onClick={() => navigate(`/product/${featured.id}`)}>
                  Open Quote & Slab Matrix →
                </button>
              </div>
              <img src="/market-art.svg" alt="" style={{ width: 120, opacity: 0.9 }} className="desktop-only" />
            </section>
          ) : (
            <div className="card">No published instruments available.</div>
          )}

          <section className="card" style={{ display: 'flex', flexDirection: 'column', justifyContent: 'space-between', gap: 12 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span style={{ fontWeight: 800, fontSize: 15 }}>Trading Desk Schedule</span>
              <span className={`badge ${data.marketOpen ? 'badge-open' : 'badge-closed'}`}>
                <span className="dot-pulse" />
                {data.marketOpen ? 'Open Now' : 'Closed Now'}
              </span>
            </div>
            <div>
              <div className="font-mono" style={{ fontSize: 20, fontWeight: 800 }}>11:30 AM – 7:00 PM</div>
              <div style={{ fontSize: 13, color: 'var(--ink-secondary)', marginTop: 2 }}>Monday to Saturday · IST</div>
            </div>
            <div style={{ display: 'flex', gap: 6 }}>
              {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d, idx) => (
                <span
                  key={d}
                  style={{
                    flex: 1,
                    textAlign: 'center',
                    padding: '6px 0',
                    borderRadius: 8,
                    fontSize: 11,
                    fontWeight: 700,
                    background: idx === 6 ? 'var(--crimson-bg)' : 'var(--bg-subtle)',
                    color: idx === 6 ? 'var(--crimson-ink)' : 'var(--ink-primary)',
                  }}
                >
                  {d}
                </span>
              ))}
            </div>
          </section>
        </div>
      )}

      <section style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
          <h2 style={{ margin: 0, fontSize: 18 }}>
            Live Instruments <span className="badge badge-neutral" style={{ marginLeft: 6 }}>{visibleProducts.length}</span>
          </h2>
          <div className="tab-bar">
            <button type="button" className={`tab-btn ${filter === 'all' ? 'active' : ''}`} onClick={() => setFilter('all')}>
              All Products
            </button>
            <button type="button" className={`tab-btn ${filter === 'starred' ? 'active' : ''}`} onClick={() => setFilter('starred')}>
              ★ Starred ({data.stars.length})
            </button>
            {authenticated && (
              <button
                type="button"
                className={`tab-btn ${filter === 'history' ? 'active' : ''}`}
                onClick={async () => {
                  setFilter('history');
                  try {
                    const res = await apiRequest('/api/rate-history');
                    setRateHistory(res.history || []);
                  } catch (err) {
                    notify(err.message, 'error');
                  }
                }}
              >
                Rate History
              </button>
            )}
          </div>
        </div>

        {filter === 'history' ? (
          <div className="card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <h3 style={{ margin: 0, fontSize: 16 }}>Main Rate Update History</h3>
            <div className="table-wrap">
              <table className="desk-table">
                <thead>
                  <tr>
                    <th>Date &amp; Time (IST)</th>
                    <th>Product</th>
                    <th>Main Buy (INR)</th>
                    <th>Main Sell (INR)</th>
                  </tr>
                </thead>
                <tbody>
                  {rateHistory.length === 0 && (
                    <tr><td colSpan={4} style={{ textAlign: 'center', color: 'var(--ink-muted)' }}>No main rate updates logged yet.</td></tr>
                  )}
                  {rateHistory.map((rh) => (
                    <tr key={rh.id}>
                      <td style={{ fontSize: 12.5 }}>{rh.createdLabel}</td>
                      <td><strong>{rh.product_name}</strong></td>
                      <td className="font-mono">{formatINR(rh.base_buy_rate)}</td>
                      <td className="font-mono">{formatINR(rh.base_sell_rate)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        ) : loading ? (
          <div className="card">Loading market rates...</div>
        ) : visibleProducts.length === 0 ? (
          <div className="card" style={{ color: 'var(--ink-secondary)', fontSize: 13.5 }}>
            {filter === 'starred' ? 'No starred products yet. Tap ★ on any instrument to pin it.' : 'No live instruments published.'}
          </div>
        ) : (
          <div className="grid-markets">
            {visibleProducts.map((p) => {
              const isStarred = data.stars.includes(p.id);
              const tradeable = p.inStock !== false && ((p.buyEnabled && !p.buySuspended) || (p.sellEnabled && !p.sellSuspended));
              return (
                <article
                  key={p.id}
                  className="card"
                  onClick={() => navigate(`/product/${p.id}`)}
                  style={{
                    cursor: 'pointer',
                    borderColor: isStarred ? 'var(--gold-500)' : 'var(--border-light)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 14,
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 8 }}>
                    <div>
                      <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--ink-muted)', textTransform: 'uppercase' }}>
                        {p.category}
                      </div>
                      <h3 style={{ margin: '2px 0 0', fontSize: 17 }}>{p.code}</h3>
                      <div style={{ fontSize: 12.5, color: 'var(--ink-secondary)' }}>{p.label}</div>
                    </div>
                    <button
                      type="button"
                      className="btn btn-outline btn-sm"
                      aria-label={isStarred ? `Unstar ${p.code}` : `Star ${p.code}`}
                      onClick={(e) => toggleStar(e, p.id)}
                      style={{
                        color: isStarred ? 'var(--gold-600)' : 'var(--ink-muted)',
                        borderColor: isStarred ? 'var(--gold-500)' : 'var(--border-light)',
                      }}
                    >
                      {isStarred ? '★' : '☆'}
                    </button>
                  </div>

                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                    <div style={{ background: '#f8f6f1', padding: '10px 12px', borderRadius: 12 }}>
                      <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--emerald-ink)' }}>BUY RATE</div>
                      <div className="font-mono" style={{ fontSize: 18, fontWeight: 800, marginTop: 2 }}>
                        {p.buySuspended ? 'PAUSED' : formatINR(p.baseBuyRate)}
                      </div>
                    </div>
                    <div style={{ background: '#f8f6f1', padding: '10px 12px', borderRadius: 12 }}>
                      <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--ink-secondary)' }}>SELL RATE</div>
                      <div className="font-mono" style={{ fontSize: 18, fontWeight: 800, marginTop: 2 }}>
                        {p.sellSuspended ? 'PAUSED' : formatINR(p.baseSellRate)}
                      </div>
                    </div>
                  </div>

                  {Array.isArray(p.notices) && p.notices.length > 0 && (
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                      {p.notices.map((note, idx) => (
                        <div
                          key={idx}
                          style={{
                            padding: '6px 10px',
                            borderRadius: 9,
                            background: '#fffbeb',
                            border: '1px solid #fde68a',
                            color: '#92400e',
                            fontSize: 12,
                            fontWeight: 600,
                          }}
                        >
                          Notice: {note}
                        </div>
                      ))}
                    </div>
                  )}

                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 12.5, gap: 6 }}>
                    <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                      <span className={`badge ${p.inStock === false ? 'badge-closed' : 'badge-open'}`}>
                        {p.inStock === false ? 'OUT OF STOCK' : 'IN STOCK'}
                      </span>
                      <span className={`badge ${tradeable ? 'badge-open' : 'badge-neutral'}`}>
                        {p.inStock === false ? 'Paused' : tradeable ? 'Active' : 'Indicative'}
                      </span>
                    </div>
                    <span style={{ fontWeight: 700, color: 'var(--gold-600)' }}>Open Workbench →</span>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      {overviewMode && authenticated && (
        <section className="card">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
            <h2 style={{ margin: 0, fontSize: 17 }}>Recent Activity</h2>
            <button type="button" className="btn btn-outline btn-sm" onClick={() => navigate('/orders')}>
              All Transactions →
            </button>
          </div>
          {recentOrders.length === 0 ? (
            <p style={{ margin: 0, fontSize: 13.5, color: 'var(--ink-secondary)' }}>
              No requests submitted yet. Select any live market above to open a quote.
            </p>
          ) : (
            <div className="table-wrap">
              <table className="desk-table">
                <thead>
                  <tr>
                    <th>Reference</th>
                    <th>Instrument</th>
                    <th>Total INR</th>
                    <th>Stage</th>
                    <th></th>
                  </tr>
                </thead>
                <tbody>
                  {recentOrders.map((o) => (
                    <tr key={o.id}>
                      <td className="font-mono" style={{ fontWeight: 700 }}>#{String(o.id).padStart(5, '0')}</td>
                      <td>
                        <strong style={{ textTransform: 'uppercase' }}>{o.product}</strong> · {o.side}
                      </td>
                      <td className="font-mono" style={{ fontWeight: 700 }}>{formatINR(o.total)}</td>
                      <td><span className={`badge ${phaseTone(o.phase)}`}>{o.phase}</span></td>
                      <td style={{ textAlign: 'right' }}>
                        <button type="button" className="btn btn-outline btn-sm" onClick={() => navigate(`/orders/${o.id}`)}>
                          Open
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
