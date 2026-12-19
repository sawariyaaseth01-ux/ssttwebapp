import { useCallback, useEffect, useState } from 'react';
import { apiRequest } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { formatINR, phaseTone } from '../utils/format';
import { playNotifySound, SOUND_OPTIONS } from '../utils/sound';

const EMPTY_PRODUCT = {
  id: '',
  name: '',
  shortName: '',
  disclaimer: '',
  sellNote: '',
  isLive: true,
  inStock: true,
  directSellOpen: false,
  baseBuyRate: 100,
  baseSellRate: 98.5,
  buyEnabled: true,
  buySuspended: false,
  buyRobotMode: true,
  sellEnabled: false,
  sellSuspended: false,
  sellRobotMode: false,
  buySlabs: [{ min: 1, max: 999999999, offset: 0, manualRate: '' }],
  sellSlabs: [],
};

const EMPTY_TOKEN = {
  product: 'usdt',
  denomination: '',
  serial: '',
  holder: '',
  mobile: '',
  city: '',
  amount: '',
  remarks: '',
};

export default function AdminPage({ navigate, initialTab = 'rates' }) {
  const { user, refreshSession, notify } = useAuth();
  const [tab, setTab] = useState(initialTab);

  useEffect(() => {
    setTab(initialTab || 'rates');
  }, [initialTab]);
  const [data, setData] = useState(null);
  const [orderFilter, setOrderFilter] = useState('all');

  // Forms
  const [editingProduct, setEditingProduct] = useState(null);
  const [tokenForm, setTokenForm] = useState(EMPTY_TOKEN);
  const [editingTokenId, setEditingTokenId] = useState('');
  const [clientForm, setClientForm] = useState({ id: '', name: '', clientCode: '', email: '', phone: '', referral: '', groupId: '' });
  const [groupForm, setGroupForm] = useState({ name: '', holder: '', phone: '', email: '' });
  const [hoursForm, setHoursForm] = useState({ hours: 'auto', holidays: '' });
  const [noticeForm, setNoticeForm] = useState({ title: '', body: '', channel: 'Both', file: null });
  const [quickRates, setQuickRates] = useState({});
  const [productNotices, setProductNotices] = useState({});
  const [policiesForm, setPoliciesForm] = useState({ terms: [], safety: [] });
  const [soundChoice, setSoundChoice] = useState('chime');
  const [confirmTrash, setConfirmTrash] = useState(null);

  const loadOverview = useCallback(async () => {
    try {
      const res = await apiRequest('/api/admin/overview');
      setData(res);
      setHoursForm({ hours: res.settings?.hours || 'auto', holidays: res.settings?.holidays || '' });
      const ratesMap = {};
      const noticesMap = {};
      (res.products || []).forEach((p) => {
        ratesMap[p.id] = { baseBuyRate: p.baseBuyRate, baseSellRate: p.baseSellRate };
        noticesMap[p.id] = Array.isArray(p.notices) ? [...p.notices] : [];
      });
      setQuickRates(ratesMap);
      setProductNotices(noticesMap);
      if (res.policies) {
        setPoliciesForm({
          terms: Array.isArray(res.policies.terms) ? res.policies.terms.map((t) => [...t]) : [],
          safety: Array.isArray(res.policies.safety) ? [...res.policies.safety] : [],
        });
        setSoundChoice(res.policies.notifySound || 'chime');
      }
    } catch (err) {
      notify(err.message, 'error');
    }
  }, [notify]);

  useEffect(() => {
    if (user?.role === 'admin') {
      loadOverview();
    }
  }, [user, loadOverview]);

  if (!user || user.role !== 'admin') {
    return (
      <div className="card" style={{ maxWidth: 460, margin: '36px auto', textAlign: 'center' }}>
        <h2 style={{ marginTop: 0 }}>Administrator Access Required</h2>
        <p style={{ fontSize: 13.5, color: 'var(--ink-secondary)' }}>Sign in with an administrator account to manage desk operations.</p>
        <button type="button" className="btn btn-gold" onClick={() => navigate('/login')}>Sign In</button>
      </div>
    );
  }

  if (!data) return <div className="card">Loading Operations Control Center...</div>;

  const queueMatches = (o) => {
    if (tab === 'domestic') return o.side === 'transfer';
    if (tab === 'usdt-sell') return o.product === 'usdt' && o.side === 'sell';
    if (tab === 'usdt-buy') return o.product === 'usdt' && o.side === 'buy';
    if (tab === 'aed-sell') return o.product === 'aed' && o.side === 'sell';
    if (tab === 'aed-buy') return o.product === 'aed' && o.side === 'buy';
    return true;
  };

  const isQueueTab = ['orders', 'domestic', 'usdt-sell', 'usdt-buy', 'aed-sell', 'aed-buy'].includes(tab);

  const filteredOrders = data.orders.filter((o) => {
    if (!queueMatches(o)) return false;
    if (orderFilter === 'actionable') return !['Settled', 'Cancelled'].includes(o.phase);
    if (orderFilter === 'settled') return o.phase === 'Settled';
    if (tab === 'orders') {
      if (orderFilter === 'usdt') return o.product === 'usdt';
      if (orderFilter === 'aed') return o.product === 'aed';
      if (orderFilter === 'domestic') return o.side === 'transfer';
    }
    return true;
  });

  const queueMeta = {
    domestic: '3. DOMESTIC TRANSFERS QUEUE',
    'usdt-sell': '4. USDT SALE (CLIENT → DESK)',
    'usdt-buy': '5. USDT PURCHASE (DESK → CLIENT)',
    'aed-sell': '6. AED SALE (CLIENT → DESK)',
    'aed-buy': '7. AED PURCHASE (DESK → CLIENT)',
    orders: 'ALL ORDER QUEUES',
  };

  const openTokensCount = data.tokens.filter((t) => !t.assigned).length;
  const activeOrdersCount = data.orders.filter((o) => !['Settled', 'Cancelled'].includes(o.phase)).length;

  const saveProduct = async (e) => {
    e.preventDefault();
    try {
      await apiRequest('/api/admin/products', { method: 'POST', body: editingProduct });
      notify('Product rates and slabs saved.', 'success');
      setEditingProduct(null);
      await loadOverview();
      await refreshSession();
    } catch (err) {
      notify(err.message, 'error');
    }
  };

  const updateSlab = (side, idx, field, val) => {
    const key = `${side}Slabs`;
    setEditingProduct((prev) => ({
      ...prev,
      [key]: prev[key].map((s, i) => (i === idx ? { ...s, [field]: val } : s)),
    }));
  };

  const addSlab = (side) => {
    const key = `${side}Slabs`;
    setEditingProduct((prev) => ({
      ...prev,
      [key]: [...prev[key], { min: 1, max: 9999, offset: 0, manualRate: '' }],
    }));
  };

  const removeSlab = (side, idx) => {
    const key = `${side}Slabs`;
    setEditingProduct((prev) => ({
      ...prev,
      [key]: prev[key].filter((_, i) => i !== idx),
    }));
  };

  const toggleAfterHoursOverride = async () => {
    const nextHours = data.settings.hours === 'open' ? 'auto' : 'open';
    try {
      await apiRequest('/api/admin/hours', {
        method: 'PUT',
        body: { hours: nextHours, holidays: data.settings.holidays || '' },
      });
      notify(nextHours === 'open' ? 'Website is now LIVE (After-Hours Override Active).' : 'Returned to regular IST schedule (11:30 AM – 7:00 PM).', 'success');
      await loadOverview();
      await refreshSession();
    } catch (err) {
      notify(err.message, 'error');
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      {/* TOP DARK NAVY WEBSITE LIVE & AFTER-HOURS CONTROL BAR */}
      <div
        className="card-obsidian"
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: 14,
          padding: '16px 22px',
          border: '1px solid rgba(212, 175, 55, 0.35)',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
          <span
            className="dot-pulse"
            style={{
              width: 14,
              height: 14,
              color: data.marketOpen ? '#34d399' : '#f87171',
              flexShrink: 0,
            }}
          />
          <div>
            <div style={{ fontSize: 13.5, fontWeight: 800, color: '#ffffff', letterSpacing: '0.03em' }}>
              WEBSITE LIVE &amp; AFTER-HOURS CONTROL
            </div>
            <div style={{ fontSize: 12.5, fontWeight: 700, color: data.marketOpen ? '#34d399' : '#fca5a5', marginTop: 2 }}>
              Status:{' '}
              {data.settings.hours === 'open'
                ? 'LIVE (After-Hours Override Enabled)'
                : data.marketOpen
                ? 'LIVE (Regular Working Hours: 11:30 AM – 7:00 PM IST)'
                : 'CLOSED (Outside Regular Hours: 11:30 AM – 7:00 PM IST)'}
            </div>
          </div>
        </div>
        <button type="button" className="btn btn-gold" onClick={toggleAfterHoursOverride}>
          {data.settings.hours === 'open' ? '⏸ Return to Regular Hours' : '🚀 Make Website Go Live After Hours'}
        </button>
      </div>

      {/* KPI Summary */}
      <div className="grid-kpi">
        <div className="card">
          <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--ink-muted)' }}>ACTIVE ORDERS</div>
          <div className="font-mono" style={{ fontSize: 24, fontWeight: 800, marginTop: 4 }}>{activeOrdersCount}</div>
        </div>
        <div className="card">
          <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--ink-muted)' }}>OPEN POOL TOKENS</div>
          <div className="font-mono" style={{ fontSize: 24, fontWeight: 800, marginTop: 4, color: 'var(--emerald-ink)' }}>{openTokensCount}</div>
        </div>
        <div className="card">
          <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--ink-muted)' }}>REFERRED CLIENTS</div>
          <div className="font-mono" style={{ fontSize: 24, fontWeight: 800, marginTop: 4 }}>{data.clients.length}</div>
        </div>
        <div className="card">
          <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--ink-muted)' }}>DESK AVAILABILITY</div>
          <div style={{ marginTop: 6 }}>
            <span className={`badge ${data.marketOpen ? 'badge-open' : 'badge-closed'}`}>
              {data.marketOpen ? 'Open' : 'Closed'} ({data.settings.hours})
            </span>
          </div>
        </div>
      </div>

      {confirmTrash && (
        <div
          className="card"
          style={{
            borderColor: '#dc2626',
            background: '#fef2f2',
            display: 'flex',
            flexWrap: 'wrap',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: 12,
          }}
        >
          <div style={{ fontSize: 13.5, color: '#991b1b', fontWeight: 700 }}>
            {confirmTrash.step === 1
              ? `Step 1 of 2: Move "${confirmTrash.label}" to Trash Bin?`
              : `Step 2 of 2 (Final Confirm): Confirm moving "${confirmTrash.label}" to Trash Bin. You can restore it anytime.`}
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            {confirmTrash.step === 1 ? (
              <button
                type="button"
                className="btn btn-danger btn-sm"
                onClick={() => setConfirmTrash({ ...confirmTrash, step: 2 })}
              >
                Continue (Step 1/2)
              </button>
            ) : (
              <button
                type="button"
                className="btn btn-danger btn-sm"
                onClick={async () => {
                  try {
                    const url =
                      confirmTrash.type === 'product'
                        ? `/api/admin/products/${confirmTrash.id}`
                        : `/api/admin/tokens/${confirmTrash.id}`;
                    await apiRequest(url, { method: 'DELETE' });
                    notify(`${confirmTrash.label} moved to Trash Bin.`, 'info');
                    setConfirmTrash(null);
                    await loadOverview();
                  } catch (err) {
                    notify(err.message, 'error');
                  }
                }}
              >
                Yes, Move to Trash
              </button>
            )}
            <button type="button" className="btn btn-outline btn-sm" onClick={() => setConfirmTrash(null)}>
              Cancel
            </button>
          </div>
        </div>
      )}

      {/* 0. QUICK UPDATE RATES */}
      {tab === 'rates' && (
        <section className="card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <h2 style={{ margin: 0, fontSize: 18, fontWeight: 800 }}>1. UPDATE RATES, STOCK &amp; PRODUCT NOTICES</h2>
          {data.products.map((p) => {
            const draft = quickRates[p.id] || { baseBuyRate: p.baseBuyRate, baseSellRate: p.baseSellRate };
            const suspended = Boolean(p.buySuspended && p.sellSuspended);
            return (
              <div
                key={p.id}
                style={{
                  padding: 14,
                  borderRadius: 14,
                  border: '1px solid var(--border-light)',
                  display: 'flex',
                  flexWrap: 'wrap',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: 12,
                }}
              >
                <div>
                  <strong>{p.name}</strong> <span style={{ fontSize: 12, color: 'var(--ink-muted)' }}>({p.shortName})</span>
                  <div style={{ fontSize: 12, color: 'var(--ink-secondary)' }}>
                    Robot slabs auto-recalculate from base rates
                  </div>
                </div>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'flex-end' }}>
                  <label className="field" style={{ width: 115 }}>
                    <span className="field-label">Buy (INR)</span>
                    <input
                      className="input font-mono"
                      type="number"
                      step="0.01"
                      value={draft.baseBuyRate}
                      onChange={(e) => setQuickRates({ ...quickRates, [p.id]: { ...draft, baseBuyRate: e.target.value } })}
                    />
                  </label>
                  <label className="field" style={{ width: 115 }}>
                    <span className="field-label">Sell (INR)</span>
                    <input
                      className="input font-mono"
                      type="number"
                      step="0.01"
                      value={draft.baseSellRate}
                      onChange={(e) => setQuickRates({ ...quickRates, [p.id]: { ...draft, baseSellRate: e.target.value } })}
                    />
                  </label>
                  <button
                    type="button"
                    className="btn btn-gold"
                    onClick={async () => {
                      try {
                        await apiRequest(`/api/admin/products/${p.id}/rates`, {
                          method: 'PATCH',
                          body: { baseBuyRate: draft.baseBuyRate, baseSellRate: draft.baseSellRate },
                        });
                        notify(`Live rates updated for ${p.name}.`, 'success');
                        await loadOverview();
                      } catch (err) {
                        notify(err.message, 'error');
                      }
                    }}
                  >
                    Update Live
                  </button>
                  <button
                    type="button"
                    className={`btn ${suspended ? 'btn-outline' : 'btn-danger'}`}
                    onClick={async () => {
                      try {
                        await apiRequest(`/api/admin/products/${p.id}/rates`, {
                          method: 'PATCH',
                          body: { buySuspended: !suspended, sellSuspended: !suspended },
                        });
                        notify(suspended ? `${p.name} rates resumed.` : `${p.name} rates suspended.`, 'info');
                        await loadOverview();
                      } catch (err) {
                        notify(err.message, 'error');
                      }
                    }}
                  >
                    {suspended ? 'Resume Rates' : 'Suspend Rates'}
                  </button>
                  <button
                    type="button"
                    className={`btn ${p.inStock === false ? 'btn-gold' : 'btn-outline'}`}
                    onClick={async () => {
                      try {
                        const nextStock = p.inStock === false;
                        await apiRequest(`/api/admin/products/${p.id}/rates`, {
                          method: 'PATCH',
                          body: { inStock: nextStock },
                        });
                        notify(`${p.name} marked ${nextStock ? 'IN STOCK' : 'OUT OF STOCK'}.`, 'info');
                        await loadOverview();
                      } catch (err) {
                        notify(err.message, 'error');
                      }
                    }}
                  >
                    {p.inStock === false ? 'Mark In Stock' : 'Mark Out of Stock'}
                  </button>
                </div>

                {/* Editable Product Notices */}
                <div style={{ width: '100%', paddingTop: 10, borderTop: '1px dashed var(--border-light)', display: 'flex', flexDirection: 'column', gap: 8 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                    <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--ink-secondary)' }}>
                      Product Notices (shown below rates on client portal)
                    </span>
                    <div style={{ display: 'flex', gap: 6 }}>
                      <button
                        type="button"
                        className="btn btn-outline btn-sm"
                        onClick={() =>
                          setProductNotices((prev) => ({
                            ...prev,
                            [p.id]: [...(prev[p.id] || []), ''],
                          }))
                        }
                      >
                        + Add Notice
                      </button>
                      <button
                        type="button"
                        className="btn btn-dark btn-sm"
                        onClick={async () => {
                          try {
                            const cleaned = (productNotices[p.id] || []).map((n) => n.trim()).filter(Boolean);
                            await apiRequest(`/api/admin/products/${p.id}/rates`, {
                              method: 'PATCH',
                              body: { notices: cleaned },
                            });
                            notify(`Notices saved for ${p.name}.`, 'success');
                            await loadOverview();
                          } catch (err) {
                            notify(err.message, 'error');
                          }
                        }}
                      >
                        Save Notices
                      </button>
                    </div>
                  </div>
                  {(productNotices[p.id] || []).map((noticeText, idx) => (
                    <div key={idx} style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                      <input
                        className="input"
                        placeholder={`Notice #${idx + 1} for ${p.shortName}...`}
                        value={noticeText}
                        onChange={(e) => {
                          const next = [...(productNotices[p.id] || [])];
                          next[idx] = e.target.value;
                          setProductNotices((prev) => ({ ...prev, [p.id]: next }));
                        }}
                      />
                      <button
                        type="button"
                        className="btn btn-danger btn-sm"
                        onClick={() => {
                          const next = (productNotices[p.id] || []).filter((_, i) => i !== idx);
                          setProductNotices((prev) => ({ ...prev, [p.id]: next }));
                        }}
                      >
                        ✕
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            );
          })}
        </section>
      )}

      {/* 1. ORDER QUEUES (SPLIT PER MODULE OR ALL) */}
      {isQueueTab && (
        <section className="card" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
            <h2 style={{ margin: 0, fontSize: 18, fontWeight: 800 }}>{queueMeta[tab] || 'ORDER QUEUES'} ({filteredOrders.length})</h2>
            <div className="tab-bar">
              {[
                ['all', 'All'],
                ['actionable', 'Pending / Active'],
                ...(tab === 'orders' ? [['usdt', 'USDT'], ['aed', 'AED'], ['domestic', 'Domestic']] : []),
                ['settled', 'Settled'],
              ].map(([k, lbl]) => (
                <button key={k} type="button" className={`tab-btn ${orderFilter === k ? 'active' : ''}`} onClick={() => setOrderFilter(k)}>
                  {lbl}
                </button>
              ))}
            </div>
          </div>
          <div className="table-wrap">
            <table className="desk-table">
              <thead>
                <tr>
                  <th>Ref</th>
                  <th>Client</th>
                  <th>Instrument</th>
                  <th>Total INR</th>
                  <th>Stage</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {filteredOrders.length === 0 && (
                  <tr>
                    <td colSpan={6} style={{ textAlign: 'center', color: 'var(--ink-muted)', padding: '20px 12px' }}>
                      No orders in this queue right now.
                    </td>
                  </tr>
                )}
                {filteredOrders.map((o) => (
                  <tr key={o.id}>
                    <td className="font-mono" style={{ fontWeight: 700 }}>#{String(o.id).padStart(5, '0')}</td>
                    <td>{o.clientName}</td>
                    <td style={{ textTransform: 'uppercase', fontWeight: 700 }}>{o.product} · {o.side}</td>
                    <td className="font-mono" style={{ fontWeight: 700 }}>{formatINR(o.total)}</td>
                    <td><span className={`badge ${phaseTone(o.phase)}`}>{o.phase}</span></td>
                    <td style={{ textAlign: 'right' }}>
                      <button type="button" className="btn btn-dark btn-sm" onClick={() => navigate(`/orders/${o.id}`)}>
                        Process →
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* 2. PRODUCTS (SLABS, ROBOT SETTINGS & LIVE CONTROL) */}
      {tab === 'products' && (
        <section style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
            <h2 style={{ margin: 0, fontSize: 19, fontWeight: 800 }}>2. PRODUCTS (SLABS, ROBOT SETTINGS &amp; LIVE CONTROL)</h2>
            <button type="button" className="btn btn-gold btn-sm" onClick={() => setEditingProduct(JSON.parse(JSON.stringify(EMPTY_PRODUCT)))}>
              + Add New Product
            </button>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {data.products.map((p) => {
              const isExpanded = editingProduct && editingProduct.id === p.id;
              const suspended = Boolean(p.buySuspended && p.sellSuspended);
              return (
                <div
                  key={p.id}
                  className="card"
                  style={{
                    padding: '14px 18px',
                    display: 'flex',
                    flexWrap: 'wrap',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: 12,
                    borderColor: isExpanded ? 'var(--gold-500)' : 'var(--border-light)',
                  }}
                >
                  <button
                    type="button"
                    onClick={() => setEditingProduct(isExpanded ? null : JSON.parse(JSON.stringify(p)))}
                    style={{
                      background: 'none',
                      border: 'none',
                      padding: 0,
                      cursor: 'pointer',
                      textAlign: 'left',
                      display: 'flex',
                      alignItems: 'center',
                      gap: 10,
                      flex: 1,
                      minWidth: 220,
                    }}
                  >
                    <span style={{ fontSize: 12, color: 'var(--navy)' }}>{isExpanded ? '▼' : '▶'}</span>
                    <strong style={{ fontSize: 15, color: 'var(--navy)' }}>{p.name} ({p.shortName})</strong>
                    <span style={{ fontSize: 12.5, color: 'var(--ink-muted)' }}>
                      ({p.buySlabs?.length || 0} BUY Slabs · {p.sellSlabs?.length || 0} SELL Slabs — Click to view)
                    </span>
                  </button>

                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <button
                      type="button"
                      className={`badge ${p.inStock === false ? 'badge-closed' : 'badge-open'}`}
                      style={{ border: 'none', cursor: 'pointer' }}
                      onClick={async () => {
                        const nextStock = p.inStock === false;
                        await apiRequest(`/api/admin/products/${p.id}/rates`, { method: 'PATCH', body: { inStock: nextStock } });
                        notify(`${p.name} marked ${nextStock ? 'IN STOCK' : 'OUT OF STOCK'}.`, 'info');
                        await loadOverview();
                      }}
                    >
                      ● {p.inStock === false ? 'OUT OF STOCK' : 'IN STOCK'}
                    </button>
                    <span className={`badge ${p.isLive && !suspended ? 'badge-open' : 'badge-closed'}`}>
                      ● {suspended ? 'SUSPENDED' : p.isLive ? 'LIVE' : 'HIDDEN'}
                    </span>
                    <button
                      type="button"
                      className="btn btn-outline btn-sm"
                      style={{ color: '#b91c1c', borderColor: '#fecaca' }}
                      onClick={async () => {
                        await apiRequest(`/api/admin/products/${p.id}/rates`, {
                          method: 'PATCH',
                          body: { buySuspended: !suspended, sellSuspended: !suspended },
                        });
                        notify(suspended ? `${p.name} resumed.` : `${p.name} suspended.`, 'info');
                        await loadOverview();
                      }}
                    >
                      {suspended ? 'Resume' : 'Suspend / Hide'}
                    </button>
                    <button
                      type="button"
                      className="btn btn-danger btn-sm"
                      onClick={() => setConfirmTrash({ type: 'product', id: p.id, label: `${p.name} (${p.shortName})`, step: 1 })}
                    >
                      Delete
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          {editingProduct && (
            <form className="card" onSubmit={saveProduct} style={{ display: 'flex', flexDirection: 'column', gap: 16, borderColor: 'var(--gold-500)' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <h3 style={{ margin: 0 }}>
                  {editingProduct.id ? `Edit ${editingProduct.name} (Slabs & Robot Settings)` : 'Add New Product (Custom Slabs + Plus/Minus Robot)'}
                </h3>
                <button type="button" className="btn btn-outline btn-sm" onClick={() => setEditingProduct(null)}>Close</button>
              </div>

              <div className="grid-form">
                <label className="field">
                  <span className="field-label">Product Name</span>
                  <input className="input" required value={editingProduct.name} onChange={(e) => setEditingProduct({ ...editingProduct, name: e.target.value })} />
                </label>
                <label className="field">
                  <span className="field-label">Symbol</span>
                  <input className="input" required maxLength={15} value={editingProduct.shortName} onChange={(e) => setEditingProduct({ ...editingProduct, shortName: e.target.value })} />
                </label>
                <label className="field">
                  <span className="field-label">Disclaimer</span>
                  <input className="input" value={editingProduct.disclaimer || ''} onChange={(e) => setEditingProduct({ ...editingProduct, disclaimer: e.target.value })} />
                </label>
              </div>

              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 18 }}>
                <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13, fontWeight: 700 }}>
                  <input type="checkbox" checked={Boolean(editingProduct.isLive)} onChange={(e) => setEditingProduct({ ...editingProduct, isLive: e.target.checked })} />
                  Publish Live
                </label>
                <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13, fontWeight: 700 }}>
                  <input type="checkbox" checked={editingProduct.inStock !== false} onChange={(e) => setEditingProduct({ ...editingProduct, inStock: e.target.checked })} />
                  In Stock (Allow Purchases)
                </label>
                <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13, fontWeight: 700 }}>
                  <input type="checkbox" checked={Boolean(editingProduct.directSellOpen)} onChange={(e) => setEditingProduct({ ...editingProduct, directSellOpen: e.target.checked })} />
                  Accept Direct Sell Orders
                </label>
              </div>

              <div className="grid-two">
                {['buy', 'sell'].map((side) => (
                  <div key={side} style={{ padding: 14, borderRadius: 14, background: '#f8f6f1', display: 'flex', flexDirection: 'column', gap: 10 }}>
                    <h4 style={{ margin: 0, textTransform: 'uppercase' }}>{side} Configuration</h4>
                    <label className="field">
                      <span className="field-label">Base Rate (INR)</span>
                      <input
                        className="input font-mono"
                        type="number"
                        step="0.01"
                        min="0.01"
                        required
                        value={editingProduct[`base${side === 'buy' ? 'Buy' : 'Sell'}Rate`]}
                        onChange={(e) => setEditingProduct({ ...editingProduct, [`base${side === 'buy' ? 'Buy' : 'Sell'}Rate`]: e.target.value })}
                      />
                    </label>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 12, fontSize: 12.5, fontWeight: 700 }}>
                      <label><input type="checkbox" checked={Boolean(editingProduct[`${side}Enabled`])} onChange={(e) => setEditingProduct({ ...editingProduct, [`${side}Enabled`]: e.target.checked })} /> Enabled</label>
                      <label><input type="checkbox" checked={Boolean(editingProduct[`${side}Suspended`])} onChange={(e) => setEditingProduct({ ...editingProduct, [`${side}Suspended`]: e.target.checked })} /> Suspended</label>
                      <label><input type="checkbox" checked={Boolean(editingProduct[`${side}RobotMode`])} onChange={(e) => setEditingProduct({ ...editingProduct, [`${side}RobotMode`]: e.target.checked })} /> Robot Mode (+/-)</label>
                    </div>

                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <strong style={{ fontSize: 12 }}>Quantity Slabs</strong>
                      <button type="button" className="btn btn-outline btn-sm" onClick={() => addSlab(side)}>+ Slab</button>
                    </div>

                    {(editingProduct[`${side}Slabs`] || []).map((s, idx) => (
                      <div key={idx} style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 0.8fr 0.8fr auto', gap: 6, alignItems: 'center' }}>
                        <input className="input font-mono" type="number" placeholder="Min" value={s.min} onChange={(e) => updateSlab(side, idx, 'min', e.target.value)} />
                        <input className="input font-mono" type="number" placeholder="Max" value={s.max} onChange={(e) => updateSlab(side, idx, 'max', e.target.value)} />
                        <input className="input font-mono" type="number" step="0.01" placeholder="Offset" value={s.offset} onChange={(e) => updateSlab(side, idx, 'offset', e.target.value)} />
                        <input className="input font-mono" type="number" step="0.01" placeholder="Manual" value={s.manualRate ?? ''} onChange={(e) => updateSlab(side, idx, 'manualRate', e.target.value)} />
                        <button type="button" className="btn btn-danger btn-sm" onClick={() => removeSlab(side, idx)}>✕</button>
                      </div>
                    ))}
                  </div>
                ))}
              </div>

              <button type="submit" className="btn btn-gold">Save Product Settings</button>
            </form>
          )}
        </section>
      )}

      {/* 3. SERIAL TOKEN POOL (SAVED VS USED + TICK + TRASH) */}
      {tab === 'tokens' && (() => {
        const savedTokens = data.tokens.filter((t) => !t.assigned && !t.usedManual);
        const usedTokens = data.tokens.filter((t) => t.assigned || t.usedManual);
        return (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            <div className="grid-two">
              <section className="card">
                <h2 style={{ margin: '0 0 12px', fontSize: 17 }}>Saved Tokens ({savedTokens.length})</h2>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  {savedTokens.length === 0 && <div style={{ fontSize: 13, color: 'var(--ink-muted)' }}>No saved tokens in pool.</div>}
                  {savedTokens.map((t) => (
                    <div key={t.id} style={{ padding: 10, borderRadius: 12, border: '1px solid var(--border-light)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                      <label style={{ display: 'flex', alignItems: 'center', gap: 10, cursor: 'pointer', flex: 1 }}>
                        <input
                          type="checkbox"
                          title="Tick to mark as Used Token"
                          checked={false}
                          onChange={async () => {
                            try {
                              await apiRequest(`/api/admin/tokens/${t.id}/toggle-used`, { method: 'POST' });
                              notify(`Token ${t.serial} moved to Used Tokens.`, 'success');
                              await loadOverview();
                            } catch (err) {
                              notify(err.message, 'error');
                            }
                          }}
                        />
                        <div>
                          <strong className="font-mono">{t.serial}</strong> · <span style={{ textTransform: 'uppercase', fontSize: 12 }}>{t.product}</span>
                          <div style={{ fontSize: 11.5, color: 'var(--ink-secondary)' }}>{t.fields?.holder} · {t.fields?.city}</div>
                        </div>
                      </label>
                      <div style={{ display: 'flex', gap: 6 }}>
                        <button
                          type="button"
                          className="btn btn-dark btn-sm"
                          onClick={() => {
                            setEditingTokenId(String(t.id));
                            setTokenForm({ product: t.product, ...t.fields });
                          }}
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          className="btn btn-danger btn-sm"
                          onClick={() => setConfirmTrash({ type: 'token', id: t.id, label: `Token ${t.serial}`, step: 1 })}
                        >
                          Delete
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </section>

              <section className="card">
                <h2 style={{ margin: '0 0 12px', fontSize: 17 }}>Used Tokens ({usedTokens.length})</h2>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                  {usedTokens.length === 0 && <div style={{ fontSize: 13, color: 'var(--ink-muted)' }}>No used tokens yet.</div>}
                  {usedTokens.map((t) => (
                    <div key={t.id} style={{ padding: 10, borderRadius: 12, border: '1px solid var(--border-light)', background: '#f8fafc', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                      <label style={{ display: 'flex', alignItems: 'center', gap: 10, cursor: t.assigned ? 'default' : 'pointer', flex: 1 }}>
                        <input
                          type="checkbox"
                          checked={true}
                          disabled={Boolean(t.assigned)}
                          title={t.assigned ? 'Assigned to an order' : 'Untick to move back to Saved Tokens'}
                          onChange={async () => {
                            try {
                              await apiRequest(`/api/admin/tokens/${t.id}/toggle-used`, { method: 'POST' });
                              notify(`Token ${t.serial} returned to Saved Tokens.`, 'info');
                              await loadOverview();
                            } catch (err) {
                              notify(err.message, 'error');
                            }
                          }}
                        />
                        <div>
                          <strong className="font-mono">{t.serial}</strong> · <span style={{ textTransform: 'uppercase', fontSize: 12 }}>{t.product}</span>
                          <div style={{ fontSize: 11.5, color: 'var(--ink-secondary)' }}>{t.fields?.holder} · {t.fields?.city}</div>
                        </div>
                      </label>
                      {t.assigned ? (
                        <button type="button" className="btn btn-outline btn-sm" onClick={() => navigate(`/orders/${t.assigned}`)}>
                          Order #{t.assigned}
                        </button>
                      ) : (
                        <button
                          type="button"
                          className="btn btn-danger btn-sm"
                          onClick={() => setConfirmTrash({ type: 'token', id: t.id, label: `Token ${t.serial}`, step: 1 })}
                        >
                          Delete
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </section>
            </div>

            <form
              className="card"
              onSubmit={async (e) => {
                e.preventDefault();
                try {
                  if (editingTokenId) {
                    await apiRequest(`/api/admin/tokens/${editingTokenId}`, { method: 'PUT', body: tokenForm });
                    notify('Open token updated.', 'success');
                  } else {
                    await apiRequest('/api/admin/tokens', { method: 'POST', body: tokenForm });
                    notify('Token added to pool.', 'success');
                  }
                  setTokenForm(EMPTY_TOKEN);
                  setEditingTokenId('');
                  loadOverview();
                } catch (err) {
                  notify(err.message, 'error');
                }
              }}
              style={{ display: 'flex', flexDirection: 'column', gap: 10 }}
            >
              <h3 style={{ margin: 0 }}>{editingTokenId ? 'Edit Open Token' : 'Add New Token'}</h3>
              <div className="grid-form">
                <label className="field">
                  <span className="field-label">Product</span>
                  <select className="select" value={tokenForm.product} onChange={(e) => setTokenForm({ ...tokenForm, product: e.target.value })}>
                    {data.products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                    <option value="domestic">Domestic Transfer</option>
                  </select>
                </label>
                {['denomination', 'serial', 'holder', 'mobile', 'city', 'amount', 'remarks'].map((k) => (
                  <label key={k} className="field">
                    <span className="field-label" style={{ textTransform: 'capitalize' }}>{k}</span>
                    <input
                      className="input"
                      required={k !== 'remarks'}
                      value={tokenForm[k] || ''}
                      onChange={(e) => setTokenForm({ ...tokenForm, [k]: e.target.value })}
                    />
                  </label>
                ))}
              </div>
              <div style={{ display: 'flex', gap: 8 }}>
                <button type="submit" className="btn btn-gold" style={{ flex: 1 }}>Save Token</button>
                {editingTokenId && (
                  <button type="button" className="btn btn-outline" onClick={() => { setEditingTokenId(''); setTokenForm(EMPTY_TOKEN); }}>
                    Cancel
                  </button>
                )}
              </div>
            </form>
          </div>
        );
      })()}

      {/* 3B. RATE HISTORY */}
      {tab === 'history' && (
        <section className="card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <h2 style={{ margin: 0, fontSize: 17 }}>Main Rate Update History ({data.rateHistory?.length || 0})</h2>
          <div style={{ overflowX: 'auto' }}>
            <table className="desk-table">
              <thead>
                <tr>
                  <th>Date &amp; Time (IST)</th>
                  <th>Product</th>
                  <th>Main Buy (INR)</th>
                  <th>Main Sell (INR)</th>
                  <th>Updated By</th>
                </tr>
              </thead>
              <tbody>
                {(data.rateHistory || []).length === 0 && (
                  <tr><td colSpan={5} style={{ textAlign: 'center', color: 'var(--ink-muted)' }}>No rate updates logged yet.</td></tr>
                )}
                {(data.rateHistory || []).map((rh) => (
                  <tr key={rh.id}>
                    <td style={{ fontSize: 12.5 }}>{rh.createdLabel}</td>
                    <td><strong>{rh.product_name}</strong></td>
                    <td className="font-mono">{formatINR(rh.base_buy_rate)}</td>
                    <td className="font-mono">{formatINR(rh.base_sell_rate)}</td>
                    <td style={{ fontSize: 12.5 }}>{rh.updated_by}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* 3C. ATTENDANCE */}
      {tab === 'attendance' && (
        <section className="card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <h2 style={{ margin: 0, fontSize: 17 }}>User Attendance Log ({data.attendance?.length || 0})</h2>
          <div style={{ overflowX: 'auto' }}>
            <table className="desk-table">
              <thead>
                <tr>
                  <th>Date &amp; Time (IST)</th>
                  <th>User</th>
                  <th>ID / Email</th>
                  <th>Role</th>
                  <th>Event</th>
                  <th>IP</th>
                </tr>
              </thead>
              <tbody>
                {(data.attendance || []).length === 0 && (
                  <tr><td colSpan={6} style={{ textAlign: 'center', color: 'var(--ink-muted)' }}>No login/logout events recorded yet.</td></tr>
                )}
                {(data.attendance || []).map((att) => (
                  <tr key={att.id}>
                    <td style={{ fontSize: 12.5 }}>{att.createdLabel}</td>
                    <td><strong>{att.user_name}</strong></td>
                    <td className="font-mono" style={{ fontSize: 12 }}>{att.client_code || att.email || '—'}</td>
                    <td style={{ textTransform: 'uppercase', fontSize: 11.5 }}>{att.role}</td>
                    <td>
                      <span className={`badge ${att.event === 'login' ? 'badge-open' : 'badge-closed'}`}>
                        {att.event.toUpperCase()}
                      </span>
                    </td>
                    <td className="font-mono" style={{ fontSize: 12 }}>{att.ip || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* 3D. TRASH BIN */}
      {tab === 'trash' && (
        <div className="grid-two">
          <section className="card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <h2 style={{ margin: 0, fontSize: 17 }}>Trashed Products ({data.trashedProducts?.length || 0})</h2>
            {(data.trashedProducts || []).length === 0 && (
              <div style={{ fontSize: 13, color: 'var(--ink-muted)' }}>No deleted products in Trash Bin.</div>
            )}
            {(data.trashedProducts || []).map((tp) => (
              <div key={tp.id} style={{ padding: 12, borderRadius: 12, border: '1px solid var(--border-light)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                <div>
                  <strong>{tp.name} ({tp.shortName})</strong>
                  <div style={{ fontSize: 11.5, color: 'var(--ink-muted)' }}>Deleted: {tp.deletedLabel}</div>
                </div>
                <div style={{ display: 'flex', gap: 6 }}>
                  <button
                    type="button"
                    className="btn btn-gold btn-sm"
                    onClick={async () => {
                      await apiRequest(`/api/admin/products/${tp.id}/restore`, { method: 'POST' });
                      notify(`${tp.name} restored.`, 'success');
                      loadOverview();
                    }}
                  >
                    Restore
                  </button>
                  <button
                    type="button"
                    className="btn btn-danger btn-sm"
                    onClick={async () => {
                      await apiRequest(`/api/admin/products/${tp.id}/purge`, { method: 'DELETE' });
                      notify(`${tp.name} permanently deleted.`, 'info');
                      loadOverview();
                    }}
                  >
                    Purge
                  </button>
                </div>
              </div>
            ))}
          </section>

          <section className="card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <h2 style={{ margin: 0, fontSize: 17 }}>Trashed Tokens ({data.trashedTokens?.length || 0})</h2>
            {(data.trashedTokens || []).length === 0 && (
              <div style={{ fontSize: 13, color: 'var(--ink-muted)' }}>No deleted tokens in Trash Bin.</div>
            )}
            {(data.trashedTokens || []).map((tt) => (
              <div key={tt.id} style={{ padding: 12, borderRadius: 12, border: '1px solid var(--border-light)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                <div>
                  <strong className="font-mono">{tt.serial}</strong> · <span style={{ textTransform: 'uppercase', fontSize: 12 }}>{tt.product}</span>
                  <div style={{ fontSize: 11.5, color: 'var(--ink-muted)' }}>Deleted: {tt.deletedLabel}</div>
                </div>
                <div style={{ display: 'flex', gap: 6 }}>
                  <button
                    type="button"
                    className="btn btn-gold btn-sm"
                    onClick={async () => {
                      await apiRequest(`/api/admin/tokens/${tt.id}/restore`, { method: 'POST' });
                      notify(`Token ${tt.serial} restored.`, 'success');
                      loadOverview();
                    }}
                  >
                    Restore
                  </button>
                  <button
                    type="button"
                    className="btn btn-danger btn-sm"
                    onClick={async () => {
                      await apiRequest(`/api/admin/tokens/${tt.id}/purge`, { method: 'DELETE' });
                      notify(`Token ${tt.serial} permanently deleted.`, 'info');
                      loadOverview();
                    }}
                  >
                    Purge
                  </button>
                </div>
              </div>
            ))}
          </section>
        </div>
      )}

      {/* 4. CLIENTS */}
      {tab === 'clients' && (
        <div className="grid-split">
          <section className="card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <h2 style={{ margin: '0 0 4px', fontSize: 17 }}>Client Directory ({data.clients.length})</h2>
            {data.clients.map((c) => (
              <div key={c.id} style={{ padding: 12, borderRadius: 12, border: '1px solid var(--border-light)', display: 'flex', flexDirection: 'column', gap: 8 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                  <div>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                      <strong>{c.name}</strong>
                      {c.client_code && (
                        <span className="badge badge-info font-mono" style={{ fontSize: 12 }}>
                          ID: {c.client_code}
                        </span>
                      )}
                    </div>
                    <div style={{ fontSize: 11.5, color: 'var(--ink-muted)', marginTop: 2 }}>
                      {c.phone || 'No phone'} · Ref: {c.referral || 'Desk'} · Group: {c.group_name || 'Independent'}
                      {c.email ? ` · ${c.email}` : ''}
                    </div>
                  </div>
                  <div style={{ display: 'flex', gap: 6 }}>
                    {c.client_code && (
                      <button
                        type="button"
                        className="btn btn-outline btn-sm"
                        onClick={async () => {
                          try {
                            await navigator.clipboard.writeText(c.client_code);
                            notify(`Copied Client ID ${c.client_code}`, 'success');
                          } catch {
                            notify('Copy failed.', 'error');
                          }
                        }}
                      >
                        Copy ID
                      </button>
                    )}
                    <button
                      type="button"
                      className="btn btn-outline btn-sm"
                      onClick={() => setClientForm({ id: c.id, name: c.name, clientCode: c.client_code || '', email: c.email || '', phone: c.phone || '', referral: c.referral || '', groupId: c.group_id || '' })}
                    >
                      Edit
                    </button>
                    <button
                      type="button"
                      className={`btn btn-sm ${c.locked ? 'btn-gold' : 'btn-danger'}`}
                      onClick={async () => {
                        await apiRequest(`/api/admin/clients/${c.id}/lock`, { method: 'POST', body: {} });
                        notify(c.locked ? 'Client unlocked.' : 'Client locked and sessions revoked.', 'info');
                        loadOverview();
                      }}
                    >
                      {c.locked ? 'Unlock' : 'Lock'}
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </section>

          <form
            className="card"
            onSubmit={async (e) => {
              e.preventDefault();
              try {
                if (clientForm.id) {
                  await apiRequest(`/api/admin/clients/${clientForm.id}`, { method: 'PUT', body: clientForm });
                  notify('Client updated.', 'success');
                } else {
                  const res = await apiRequest('/api/admin/clients', { method: 'POST', body: clientForm });
                  notify(`Client created! ID: ${res.client?.client_code}`, 'success');
                }
                setClientForm({ id: '', name: '', clientCode: '', email: '', phone: '', referral: '', groupId: '' });
                loadOverview();
              } catch (err) {
                notify(err.message, 'error');
              }
            }}
            style={{ display: 'flex', flexDirection: 'column', gap: 10 }}
          >
            <h3 style={{ margin: 0 }}>{clientForm.id ? 'Edit Client' : 'Create Client (ID-Only Login)'}</h3>
            <label className="field">
              <span className="field-label">Full Name</span>
              <input className="input" required value={clientForm.name} onChange={(e) => setClientForm({ ...clientForm, name: e.target.value })} />
            </label>
            <div className="field">
              <span className="field-label">Client ID (Alphabets &amp; Numbers Only — leave blank to auto-generate)</span>
              <div style={{ display: 'flex', gap: 6 }}>
                <input
                  className="input font-mono"
                  placeholder="e.g. ST4K9M2P"
                  pattern="[A-Za-z0-9]{4,32}"
                  value={clientForm.clientCode}
                  onChange={(e) => setClientForm({ ...clientForm, clientCode: e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '') })}
                />
                <button
                  type="button"
                  className="btn btn-outline btn-sm"
                  onClick={() => {
                    const letters = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
                    const digits = '23456789';
                    const all = letters + digits;
                    const picks = [letters[Math.floor(Math.random() * letters.length)], digits[Math.floor(Math.random() * digits.length)]];
                    for (let i = 0; i < 6; i += 1) picks.push(all[Math.floor(Math.random() * all.length)]);
                    setClientForm({ ...clientForm, clientCode: picks.sort(() => Math.random() - 0.5).join('') });
                  }}
                >
                  Generate ID
                </button>
              </div>
            </div>
            <label className="field"><span className="field-label">Phone (Optional)</span><input className="input" value={clientForm.phone} onChange={(e) => setClientForm({ ...clientForm, phone: e.target.value })} /></label>
            <label className="field"><span className="field-label">Email (Optional)</span><input className="input" type="email" value={clientForm.email} onChange={(e) => setClientForm({ ...clientForm, email: e.target.value })} /></label>
            <label className="field"><span className="field-label">Referred By (Optional)</span><input className="input" value={clientForm.referral} onChange={(e) => setClientForm({ ...clientForm, referral: e.target.value })} /></label>
            <label className="field">
              <span className="field-label">Group</span>
              <select className="select" value={clientForm.groupId} onChange={(e) => setClientForm({ ...clientForm, groupId: e.target.value })}>
                <option value="">Independent</option>
                {data.groups.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
              </select>
            </label>
            <div style={{ display: 'flex', gap: 8 }}>
              <button type="submit" className="btn btn-gold" style={{ flex: 1 }}>Save Client</button>
              {clientForm.id && <button type="button" className="btn btn-outline" onClick={() => setClientForm({ id: '', name: '', clientCode: '', email: '', phone: '', referral: '', groupId: '' })}>Cancel</button>}
            </div>
          </form>
        </div>
      )}

      {/* 5. GROUPS */}
      {tab === 'groups' && (
        <div className="grid-split">
          <section className="card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <h2 style={{ margin: 0, fontSize: 17 }}>Referral Groups ({data.groups.length})</h2>
            {data.groups.map((g) => (
              <div key={g.id} style={{ padding: 12, borderRadius: 12, border: '1px solid var(--border-light)' }}>
                <strong>{g.name}</strong>
                <div style={{ fontSize: 12.5, color: 'var(--ink-secondary)' }}>Holder: {g.holder} · {g.phone} · {g.email}</div>
              </div>
            ))}
          </section>
          <form
            className="card"
            onSubmit={async (e) => {
              e.preventDefault();
              try {
                await apiRequest('/api/admin/groups', { method: 'POST', body: groupForm });
                notify('Referral group created.', 'success');
                setGroupForm({ name: '', holder: '', phone: '', email: '' });
                loadOverview();
              } catch (err) {
                notify(err.message, 'error');
              }
            }}
            style={{ display: 'flex', flexDirection: 'column', gap: 10 }}
          >
            <h3 style={{ margin: 0 }}>Create Referral Group</h3>
            <label className="field"><span className="field-label">Group Name</span><input className="input" required value={groupForm.name} onChange={(e) => setGroupForm({ ...groupForm, name: e.target.value })} /></label>
            <label className="field"><span className="field-label">Holder Name</span><input className="input" required value={groupForm.holder} onChange={(e) => setGroupForm({ ...groupForm, holder: e.target.value })} /></label>
            <label className="field"><span className="field-label">Mobile</span><input className="input" required value={groupForm.phone} onChange={(e) => setGroupForm({ ...groupForm, phone: e.target.value })} /></label>
            <label className="field"><span className="field-label">Email</span><input className="input" type="email" required value={groupForm.email} onChange={(e) => setGroupForm({ ...groupForm, email: e.target.value })} /></label>
            <button type="submit" className="btn btn-gold">Create Group</button>
          </form>
        </div>
      )}

      {/* 6. HOURS & HOLIDAYS */}
      {tab === 'hours' && (
        <form
          className="card"
          style={{ maxWidth: 560, display: 'flex', flexDirection: 'column', gap: 14 }}
          onSubmit={async (e) => {
            e.preventDefault();
            try {
              await apiRequest('/api/admin/hours', { method: 'PUT', body: hoursForm });
              notify('Desk operating hours updated.', 'success');
              await loadOverview();
              await refreshSession();
            } catch (err) {
              notify(err.message, 'error');
            }
          }}
        >
          <h2 style={{ margin: 0, fontSize: 17 }}>Desk Operating Hours & Holidays</h2>
          <label className="field">
            <span className="field-label">Operating Mode</span>
            <select className="select" value={hoursForm.hours} onChange={(e) => setHoursForm({ ...hoursForm, hours: e.target.value })}>
              <option value="auto">Follow IST Schedule (Mon–Sat 11:30 AM – 7:00 PM)</option>
              <option value="open">Force Open Desk Override</option>
              <option value="closed">Force Closed Desk Override</option>
            </select>
          </label>
          <label className="field">
            <span className="field-label">Holiday Dates (YYYY-MM-DD separated by spaces)</span>
            <textarea className="textarea font-mono" rows={3} value={hoursForm.holidays} onChange={(e) => setHoursForm({ ...hoursForm, holidays: e.target.value })} />
          </label>
          <button type="submit" className="btn btn-gold">Save Operating Hours</button>
        </form>
      )}

      {/* 7. NOTICE FLYERS */}
      {tab === 'notices' && (
        <div className="grid-split">
          <section className="card" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <h2 style={{ margin: 0, fontSize: 17 }}>Published Flyers ({data.flyers.length})</h2>
            {data.flyers.map((f) => (
              <div key={f.id} style={{ padding: 12, borderRadius: 12, border: '1px solid var(--border-light)', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
                <div>
                  <strong>{f.title}</strong> · <span className="badge badge-info">{f.channel}</span>
                  <div style={{ fontSize: 12, color: 'var(--ink-secondary)' }}>{f.body}</div>
                </div>
                <button
                  type="button"
                  className="btn btn-danger btn-sm"
                  onClick={async () => {
                    await apiRequest(`/api/admin/notices/${f.id}`, { method: 'DELETE' });
                    notify('Notice deleted.', 'info');
                    loadOverview();
                  }}
                >
                  Delete
                </button>
              </div>
            ))}
          </section>

          <form
            className="card"
            onSubmit={async (e) => {
              e.preventDefault();
              try {
                const fd = new FormData();
                fd.append('title', noticeForm.title);
                fd.append('body', noticeForm.body);
                fd.append('channel', noticeForm.channel);
                if (noticeForm.file) fd.append('file', noticeForm.file);
                await apiRequest('/api/admin/notices', { method: 'POST', body: fd, isFormData: true });
                notify('Notice flyer published.', 'success');
                setNoticeForm({ title: '', body: '', channel: 'Both', file: null });
                loadOverview();
              } catch (err) {
                notify(err.message, 'error');
              }
            }}
            style={{ display: 'flex', flexDirection: 'column', gap: 10 }}
          >
            <h3 style={{ margin: 0 }}>Publish Notice Flyer</h3>
            <label className="field"><span className="field-label">Headline</span><input className="input" required value={noticeForm.title} onChange={(e) => setNoticeForm({ ...noticeForm, title: e.target.value })} /></label>
            <label className="field"><span className="field-label">Message</span><textarea className="textarea" rows={3} required value={noticeForm.body} onChange={(e) => setNoticeForm({ ...noticeForm, body: e.target.value })} /></label>
            <label className="field">
              <span className="field-label">Target Audience</span>
              <select className="select" value={noticeForm.channel} onChange={(e) => setNoticeForm({ ...noticeForm, channel: e.target.value })}>
                <option value="Both">Both (Website & Mobile)</option>
                <option value="Website">Website Only</option>
                <option value="Mobile">Mobile Only</option>
              </select>
            </label>
            <label className="field">
              <span className="field-label">Optional Flyer Image (Saved to Supabase Storage)</span>
              <input className="input" type="file" accept="image/png,image/jpeg,image/webp" onChange={(e) => setNoticeForm({ ...noticeForm, file: e.target.files?.[0] || null })} />
            </label>
            <button type="submit" className="btn btn-gold">Publish Notice</button>
          </form>
        </div>
      )}

      {/* 8. POLICIES & NOTIFICATION SOUND */}
      {tab === 'policies' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <section className="card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
            <h2 style={{ margin: 0, fontSize: 17 }}>Notification Sound</h2>
            <p style={{ margin: 0, fontSize: 13, color: 'var(--ink-secondary)' }}>
              Choose which sound plays when a notification banner pops up, or mute it.
            </p>
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center' }}>
              <select className="select" style={{ maxWidth: 260 }} value={soundChoice} onChange={(e) => setSoundChoice(e.target.value)}>
                {SOUND_OPTIONS.map(([val, label]) => (
                  <option key={val} value={val}>{label}</option>
                ))}
              </select>
              <button
                type="button"
                className="btn btn-outline"
                onClick={() => playNotifySound(soundChoice)}
              >
                Preview Sound
              </button>
              <button
                type="button"
                className="btn btn-gold"
                onClick={async () => {
                  try {
                    await apiRequest('/api/admin/sound', { method: 'PUT', body: { notifySound: soundChoice } });
                    await refreshSession();
                    playNotifySound(soundChoice);
                    notify('Notification sound saved.', 'success');
                  } catch (err) {
                    notify(err.message, 'error');
                  }
                }}
              >
                Save Sound
              </button>
            </div>
          </section>

          <section className="card" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
              <h2 style={{ margin: 0, fontSize: 17 }}>Editable Terms &amp; Wallet Safety</h2>
              <button
                type="button"
                className="btn btn-gold"
                onClick={async () => {
                  try {
                    await apiRequest('/api/admin/policies', { method: 'PUT', body: policiesForm });
                    notify('Terms & Wallet Safety updated for all clients.', 'success');
                    await loadOverview();
                  } catch (err) {
                    notify(err.message, 'error');
                  }
                }}
              >
                Save Terms &amp; Safety
              </button>
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <strong>Terms &amp; Operating Rules</strong>
              <button
                type="button"
                className="btn btn-outline btn-sm"
                onClick={() => setPoliciesForm((prev) => ({ ...prev, terms: [...prev.terms, ['', '']] }))}
              >
                + Add Term
              </button>
            </div>
            {policiesForm.terms.map(([title, body], idx) => (
              <div key={idx} style={{ padding: 12, borderRadius: 12, border: '1px solid var(--border-light)', display: 'flex', flexDirection: 'column', gap: 8 }}>
                <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                  <input
                    className="input"
                    placeholder="Rule title..."
                    value={title}
                    onChange={(e) => {
                      const next = policiesForm.terms.map((t, i) => (i === idx ? [e.target.value, t[1]] : t));
                      setPoliciesForm((prev) => ({ ...prev, terms: next }));
                    }}
                  />
                  <button
                    type="button"
                    className="btn btn-danger btn-sm"
                    onClick={() => setPoliciesForm((prev) => ({ ...prev, terms: prev.terms.filter((_, i) => i !== idx) }))}
                  >
                    Remove
                  </button>
                </div>
                <textarea
                  className="textarea"
                  rows={2}
                  placeholder="Rule description..."
                  value={body}
                  onChange={(e) => {
                    const next = policiesForm.terms.map((t, i) => (i === idx ? [t[0], e.target.value] : t));
                    setPoliciesForm((prev) => ({ ...prev, terms: next }));
                  }}
                />
              </div>
            ))}

            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 6 }}>
              <strong>Wallet Safety Measures</strong>
              <button
                type="button"
                className="btn btn-outline btn-sm"
                onClick={() => setPoliciesForm((prev) => ({ ...prev, safety: [...prev.safety, ''] }))}
              >
                + Add Safety Rule
              </button>
            </div>
            {policiesForm.safety.map((rule, idx) => (
              <div key={idx} style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                <input
                  className="input"
                  placeholder={`Safety rule #${idx + 1}...`}
                  value={rule}
                  onChange={(e) => {
                    const next = policiesForm.safety.map((r, i) => (i === idx ? e.target.value : r));
                    setPoliciesForm((prev) => ({ ...prev, safety: next }));
                  }}
                />
                <button
                  type="button"
                  className="btn btn-danger btn-sm"
                  onClick={() => setPoliciesForm((prev) => ({ ...prev, safety: prev.safety.filter((_, i) => i !== idx) }))}
                >
                  Remove
                </button>
              </div>
            ))}
          </section>
        </div>
      )}
    </div>
  );
}
