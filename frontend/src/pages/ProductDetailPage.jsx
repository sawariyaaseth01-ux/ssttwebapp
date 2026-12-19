import { useEffect, useMemo, useState } from 'react';
import { apiRequest } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { createNonce, formatINR } from '../utils/format';

export default function ProductDetailPage({ pid, navigate }) {
  const { authenticated, user, cities, notify } = useAuth();
  const [product, setProduct] = useState(null);
  const [marketOpen, setMarketOpen] = useState(false);
  const [starred, setStarred] = useState(false);
  const [side, setSide] = useState('buy');
  const [quantity, setQuantity] = useState('');
  const [pickupCity, setPickupCity] = useState('Dubai (DXB)');
  const [paymentCity, setPaymentCity] = useState('Delhi');
  const [settlementMode, setSettlementMode] = useState('Cash in India');
  const [indiaCity, setIndiaCity] = useState('Jaipur');
  const [proofDetails, setProofDetails] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [nonce, setNonce] = useState(() => createNonce());

  useEffect(() => {
    (async () => {
      try {
        const res = await apiRequest(`/api/products/${pid}`);
        setProduct(res.product);
        setMarketOpen(res.marketOpen);
        setStarred(res.starred);
      } catch (err) {
        notify(err.message, 'error');
      }
    })();
  }, [pid, notify]);

  const activeSlabs = useMemo(() => {
    if (!product) return [];
    return side === 'buy' ? product.buySlabs || [] : product.sellSlabs || [];
  }, [product, side]);

  const numericQty = Number(quantity);
  const matchedSlab = useMemo(() => {
    if (!Number.isInteger(numericQty) || numericQty <= 0) return null;
    return activeSlabs.find((s) => numericQty >= s.min && numericQty <= s.max) || null;
  }, [activeSlabs, numericQty]);

  const computedTotal = matchedSlab ? numericQty * Number(matchedSlab.effectiveRate) : 0;

  if (!product) {
    return <div className="card">Loading instrument workbench...</div>;
  }

  const sideAllowed =
    product.inStock !== false &&
    product[`${side}Enabled`] &&
    !product[`${side}Suspended`] &&
    (side === 'buy' || product.directSellOpen);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!matchedSlab) {
      notify('Enter an integer quantity within one of the listed slabs.', 'error');
      return;
    }
    setSubmitting(true);
    try {
      const payload = {
        nonce,
        product: product.id,
        side,
        quantity: numericQty,
        expectedRate: matchedSlab.effectiveRate,
      };
      if (product.id === 'aed') {
        if (side === 'buy') {
          payload.city = pickupCity;
          payload.paymentCity = paymentCity;
        } else {
          payload.mode = settlementMode;
          payload.city = indiaCity;
          payload.proof = proofDetails;
        }
      }
      const res = await apiRequest('/api/orders', { method: 'POST', body: payload });
      notify('Trade request submitted.', 'success');
      navigate(`/orders/${res.order.id}`);
    } catch (err) {
      notify(err.message, 'error');
      setNonce(createNonce());
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      <div className="page-header" style={{ marginBottom: 0 }}>
        <div>
          <button type="button" className="btn btn-outline btn-sm" onClick={() => navigate('/markets')} style={{ marginBottom: 10 }}>
            ← Back to Markets
          </button>
          <h1 className="page-title">
            {product.code} / INR <span style={{ fontSize: 16, fontWeight: 600, color: 'var(--ink-secondary)' }}>· {product.label}</span>
          </h1>
        </div>
        {authenticated && (
          <button
            type="button"
            className="btn btn-outline"
            onClick={async () => {
              const res = await apiRequest(`/api/products/${product.id}/star`, { method: 'POST', body: {} });
              setStarred(res.starred);
            }}
          >
            {starred ? '★ Starred on Watchlist' : '☆ Add to Watchlist'}
          </button>
        )}
      </div>

      {product.disclaimer && (
        <div className="badge badge-warn" style={{ padding: '12px 16px', borderRadius: 14, whiteSpace: 'normal', lineHeight: 1.5 }}>
          {product.disclaimer}
        </div>
      )}

      <div className="grid-split">
        {/* Left: Live Quantity Slab Matrix */}
        <section className="card" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
            <h2 style={{ margin: 0, fontSize: 17 }}>Quantity Rate Matrix</h2>
            <div className="tab-bar">
              <button type="button" className={`tab-btn ${side === 'buy' ? 'active' : ''}`} onClick={() => setSide('buy')}>
                Client Buy Slabs
              </button>
              <button type="button" className={`tab-btn ${side === 'sell' ? 'active' : ''}`} onClick={() => setSide('sell')}>
                Client Sell Slabs
              </button>
            </div>
          </div>

          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 16, background: '#f8f6f1', padding: 14, borderRadius: 14 }}>
            <div>
              <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--ink-muted)' }}>BASE {side.toUpperCase()} RATE</div>
              <div className="font-mono" style={{ fontSize: 22, fontWeight: 800 }}>
                {product[`${side}Suspended`] ? 'SUSPENDED' : formatINR(side === 'buy' ? product.baseBuyRate : product.baseSellRate)}
              </div>
            </div>
            <span className={`badge ${product.inStock === false ? 'badge-closed' : 'badge-open'}`}>
              {product.inStock === false ? 'OUT OF STOCK' : 'IN STOCK'}
            </span>
          </div>

          {Array.isArray(product.notices) && product.notices.length > 0 && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
              {product.notices.map((note, idx) => (
                <div
                  key={idx}
                  style={{
                    padding: '8px 12px',
                    borderRadius: 10,
                    background: '#fffbeb',
                    border: '1px solid #fde68a',
                    color: '#92400e',
                    fontSize: 13,
                    fontWeight: 600,
                  }}
                >
                  Desk Notice: {note}
                </div>
              ))}
            </div>
          )}

          {activeSlabs.length === 0 ? (
            <p style={{ margin: 0, fontSize: 13.5, color: 'var(--ink-secondary)' }}>
              Indicative rate only. Contact Desk Support for location availability and physical settlement quotes.
            </p>
          ) : (
            <div className="table-wrap">
              <table className="desk-table">
                <thead>
                  <tr>
                    <th>Tier</th>
                    <th>Quantity Range</th>
                    <th>Effective INR</th>
                  </tr>
                </thead>
                <tbody>
                  {activeSlabs.map((s) => {
                    const isMatched = matchedSlab && matchedSlab.id === s.id;
                    return (
                      <tr key={s.id} className={isMatched ? 'active-row' : ''}>
                        <td style={{ fontWeight: 700 }}>
                          {s.label} {isMatched && <span className="badge badge-warn">Matched</span>}
                        </td>
                        <td className="font-mono">
                          {s.min.toLocaleString('en-IN')}
                          {s.max >= 999999999 ? ' & above' : ` – ${s.max.toLocaleString('en-IN')}`}
                        </td>
                        <td className="font-mono" style={{ fontWeight: 800, color: 'var(--emerald-ink)' }}>
                          {formatINR(s.effectiveRate)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          {product.sellNote && side === 'sell' && (
            <div className="badge badge-info" style={{ padding: '10px 14px', borderRadius: 12, whiteSpace: 'normal' }}>
              {product.sellNote}
            </div>
          )}
        </section>

        {/* Right: Order Ticket */}
        <section className="card" style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <h2 style={{ margin: 0, fontSize: 17 }}>
            {side === 'buy' ? `Buy ${product.code}` : `Sell ${product.code}`} Ticket
          </h2>

          {!sideAllowed ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <p style={{ margin: 0, fontSize: 13.5, color: 'var(--ink-secondary)' }}>
                {product.inStock === false
                  ? `${product.code} is currently Out of Stock. Live rates remain visible, while new purchases are temporarily paused.`
                  : product[`${side}Suspended`]
                  ? `The ${side} side for ${product.code} is temporarily suspended by the desk.`
                  : `To ${side} ${product.code} at listed rates, please contact ${product.id === 'usdt' ? 'your upline referral' : 'Desk Support'}.`}
              </p>
              <button type="button" className="btn btn-outline" onClick={() => navigate('/support')}>
                Contact Desk Support →
              </button>
            </div>
          ) : !authenticated ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <p style={{ margin: 0, fontSize: 13.5, color: 'var(--ink-secondary)' }}>
                Sign in with your referral account to place an order on {product.code}.
              </p>
              <button type="button" className="btn btn-gold" onClick={() => navigate('/login')}>
                Sign In to Trade
              </button>
            </div>
          ) : user?.role === 'admin' ? (
            <p style={{ margin: 0, fontSize: 13.5, color: 'var(--ink-secondary)' }}>
              Administrator accounts manage quotes and settlements. Use a client account to submit trade tickets.
            </p>
          ) : (
            <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <label className="field">
                <span className="field-label">Quantity ({product.code})</span>
                <input
                  className="input font-mono"
                  type="number"
                  min={1}
                  step={1}
                  required
                  placeholder="Enter exact unit quantity"
                  value={quantity}
                  onChange={(e) => setQuantity(e.target.value)}
                />
              </label>

              {product.id === 'aed' && side === 'buy' && (
                <>
                  <label className="field">
                    <span className="field-label">AED Pickup City</span>
                    <input className="input" required value={pickupCity} onChange={(e) => setPickupCity(e.target.value)} />
                  </label>
                  <label className="field">
                    <span className="field-label">India Payment City (Ex-Delhi Base)</span>
                    <input className="input" required value={paymentCity} onChange={(e) => setPaymentCity(e.target.value)} />
                  </label>
                </>
              )}

              {product.id === 'aed' && side === 'sell' && (
                <>
                  <label className="field">
                    <span className="field-label">India Settlement Mode</span>
                    <select className="select" value={settlementMode} onChange={(e) => setSettlementMode(e.target.value)}>
                      <option value="Cash in India">Cash in India</option>
                      <option value="Bank / UPI transfer">Bank / UPI transfer</option>
                    </select>
                  </label>
                  {settlementMode === 'Cash in India' && (
                    <label className="field">
                      <span className="field-label">Supported Indian City</span>
                      <select className="select" value={indiaCity} onChange={(e) => setIndiaCity(e.target.value)}>
                        {(cities.length ? cities : ['Mumbai', 'Delhi', 'Jaipur', 'Ahmedabad', 'Surat', 'Indore', 'Bhopal', 'Udaipur', 'Chittorgarh', 'Jodhpur']).map((c) => (
                          <option key={c} value={c}>{c}</option>
                        ))}
                      </select>
                    </label>
                  )}
                  <label className="field">
                    <span className="field-label">
                      {settlementMode === 'Cash in India' ? 'INR Cash Token Details' : 'Bank Account / UPI Details'}
                    </span>
                    <input
                      className="input"
                      required
                      maxLength={300}
                      placeholder="Enter reference or UPI/Bank details"
                      value={proofDetails}
                      onChange={(e) => setProofDetails(e.target.value)}
                    />
                  </label>
                </>
              )}

              <div style={{ background: '#0b121c', color: '#f8fafc', borderRadius: 14, padding: 14 }}>
                <div style={{ fontSize: 11, color: '#94a3b8', fontWeight: 700, textTransform: 'uppercase' }}>
                  Live Quote Summary
                </div>
                {matchedSlab ? (
                  <div style={{ marginTop: 6 }}>
                    <div className="font-mono" style={{ fontSize: 22, fontWeight: 800, color: '#f3dc98' }}>
                      {formatINR(computedTotal)}
                    </div>
                    <div style={{ fontSize: 12, color: '#cbd5e1', marginTop: 2 }}>
                      {matchedSlab.label} · {numericQty.toLocaleString('en-IN')} × {formatINR(matchedSlab.effectiveRate)}
                    </div>
                  </div>
                ) : (
                  <div style={{ fontSize: 13, color: '#cbd5e1', marginTop: 4 }}>
                    Enter a quantity matching one of the slabs to calculate total INR.
                  </div>
                )}
              </div>

              <button type="submit" className="btn btn-gold" disabled={!marketOpen || !matchedSlab || submitting}>
                {!marketOpen ? 'Desk Closed (Mon–Sat 11:30 AM–7:00 PM IST)' : submitting ? 'Submitting...' : `Submit ${side.toUpperCase()} Request`}
              </button>
            </form>
          )}
        </section>
      </div>
    </div>
  );
}
