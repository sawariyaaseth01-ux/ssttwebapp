import { useCallback, useEffect, useState } from 'react';
import { apiRequest } from '../api/client';
import { useAuth } from '../context/AuthContext';
import OrderStepper from '../components/OrderStepper';
import TokenCard from '../components/TokenCard';
import ProofViewerModal from '../components/ProofViewerModal';
import { formatINR, phaseTone } from '../utils/format';

const EMPTY_TOKEN = {
  denomination: '',
  serial: '',
  holder: '',
  mobile: '',
  city: '',
  amount: '',
  remarks: '',
};

export default function OrderDetailPage({ oid, navigate }) {
  const { user, notify } = useAuth();
  const [payload, setPayload] = useState(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [viewerProof, setViewerProof] = useState(null);

  // Action states
  const [charges, setCharges] = useState('0');
  const [termsNote, setTermsNote] = useState('');
  const [selectedPoolId, setSelectedPoolId] = useState('');
  const [tokenForm, setTokenForm] = useState(EMPTY_TOKEN);
  const [tronAddress, setTronAddress] = useState('');
  const [uploadFile, setUploadFile] = useState(null);
  const [paymentCity, setPaymentCity] = useState('');
  const [chatMessage, setChatMessage] = useState('');
  const [cancelReason, setCancelReason] = useState('');
  const [chatMinimized, setChatMinimized] = useState(false);

  const loadOrder = useCallback(async () => {
    try {
      const res = await apiRequest(`/api/orders/${oid}`);
      setPayload(res);
      setPaymentCity(res.order.details['India payment city'] || '');
      if (['Accepted', 'Token issued', 'Receipt submitted', 'Payment confirmed', 'Delivery details received', 'Office notified', 'Settled'].includes(res.order.phase)) {
        setChatMinimized(true);
      }
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setLoading(false);
    }
  }, [oid, notify]);

  useEffect(() => {
    loadOrder();
  }, [loadOrder]);

  if (loading) return <div className="card">Loading settlement ticket...</div>;
  if (!payload) return <div className="card">Order could not be loaded.</div>;

  const { order, events, files, pool } = payload;
  const step = order.nextStep;
  const canAct = Boolean(step && user && step.actor === user.role);

  const submitJsonAction = async (body, successMsg) => {
    setBusy(true);
    try {
      const res = await apiRequest(`/api/orders/${oid}/action`, { method: 'POST', body });
      setPayload(res);
      if (body.action === 'Accept terms') {
        setChatMinimized(true);
      }
      notify(successMsg || 'Order updated.', 'success');
      setChatMessage('');
      setCancelReason('');
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const submitMultipartAction = async (actionName, extraFields = {}) => {
    setBusy(true);
    try {
      const fd = new FormData();
      fd.append('action', actionName);
      Object.entries(extraFields).forEach(([k, v]) => {
        if (v !== undefined && v !== null) fd.append(k, v);
      });
      if (uploadFile) fd.append('file', uploadFile);

      const res = await apiRequest(`/api/orders/${oid}/action`, {
        method: 'POST',
        body: fd,
        isFormData: true,
      });
      setPayload(res);
      setUploadFile(null);
      notify(`${actionName} recorded.`, 'success');
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const handleStepSubmit = (e) => {
    e.preventDefault();
    if (!step) return;
    const action = step.action;
    if (action === 'Quote terms') {
      submitJsonAction({ action, charges, note: termsNote }, 'Quote terms sent to client.');
    } else if (action === 'Accept terms') {
      submitJsonAction({ action }, 'Terms accepted.');
    } else if (action === 'Issue token') {
      if (selectedPoolId) {
        submitJsonAction({ action, tokenId: selectedPoolId }, 'Pool token issued.');
      } else {
        submitJsonAction({ action, ...tokenForm }, 'Token issued to order.');
      }
    } else if (action === 'Upload receipt' || action === 'Complete delivery' || action === 'Confirm receipt') {
      submitMultipartAction(action);
    } else if (action === 'Submit delivery details') {
      if (order.product === 'usdt') {
        submitMultipartAction(action, { address: tronAddress });
      } else {
        submitJsonAction({ action, ...tokenForm }, 'Destination token submitted.');
      }
    } else if (action === 'Notify office') {
      submitJsonAction({ action }, 'Destination office notification recorded.');
    }
  };

  const detailEntries = Object.entries(order.details || {}).filter(
    ([, v]) => typeof v !== 'object' || v === null
  );

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
      <div className="page-header" style={{ marginBottom: 0 }}>
        <div>
          <button type="button" className="btn btn-outline btn-sm" onClick={() => navigate('/orders')} style={{ marginBottom: 10 }}>
            ← Back to Orders
          </button>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
            <h1 className="page-title font-mono">#{String(order.id).padStart(5, '0')}</h1>
            <span className={`badge ${phaseTone(order.phase)}`}>{order.phase}</span>
          </div>
          <p className="page-subtitle">
            {order.side.toUpperCase()} · {order.product.toUpperCase()} · {order.createdLabel} · {order.clientName}
          </p>
        </div>
        <div className="card-obsidian" style={{ padding: '12px 20px', textAlign: 'right' }}>
          <div style={{ fontSize: 10.5, color: '#94a3b8', textTransform: 'uppercase', fontWeight: 700 }}>Settlement Value</div>
          <div className="font-mono" style={{ fontSize: 22, fontWeight: 800, color: '#f3dc98' }}>{formatINR(order.total)}</div>
        </div>
      </div>

      <OrderStepper phase={order.phase} />

      <div className="grid-split">
        {/* Left Column: Details, Tokens & Proofs */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <section className="card">
            <h2 style={{ margin: '0 0 12px', fontSize: 16 }}>Ticket Specifications</h2>
            <div className="grid-form">
              <div style={{ background: '#f8f6f1', padding: '10px 12px', borderRadius: 10 }}>
                <div style={{ fontSize: 11, color: 'var(--ink-muted)', fontWeight: 700 }}>Quantity</div>
                <div className="font-mono" style={{ fontWeight: 700, marginTop: 2 }}>{order.qty.toLocaleString('en-IN')}</div>
              </div>
              <div style={{ background: '#f8f6f1', padding: '10px 12px', borderRadius: 10 }}>
                <div style={{ fontSize: 11, color: 'var(--ink-muted)', fontWeight: 700 }}>Unit Rate</div>
                <div className="font-mono" style={{ fontWeight: 700, marginTop: 2 }}>{formatINR(order.rate)}</div>
              </div>
              {detailEntries.map(([k, v]) => (
                <div key={k} style={{ background: '#f8f6f1', padding: '10px 12px', borderRadius: 10 }}>
                  <div style={{ fontSize: 11, color: 'var(--ink-muted)', fontWeight: 700 }}>{k}</div>
                  <div style={{ fontWeight: 700, marginTop: 2, wordBreak: 'break-word' }}>{String(v)}</div>
                </div>
              ))}
            </div>
          </section>

          {order.details?.['Origin token'] && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <TokenCard title="Origin Payment Token" token={order.details['Origin token']} />
              <section className="card" style={{ display: 'flex', flexDirection: 'column', gap: 10, borderColor: 'var(--gold-500)' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <h3 style={{ margin: 0, fontSize: 15 }}>Direct Chat for Token #{order.details['Origin token'].serial}</h3>
                  <span style={{ fontSize: 11.5, color: 'var(--ink-muted)' }}>Order #{order.id}</span>
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 6, maxHeight: 190, overflowY: 'auto' }}>
                  {events.filter((ev) => ev.action === 'Message').length === 0 ? (
                    <div style={{ fontSize: 12.5, color: 'var(--ink-muted)' }}>
                      Have a question about this token or purchase? Message Admin directly here.
                    </div>
                  ) : (
                    events
                      .filter((ev) => ev.action === 'Message')
                      .map((ev) => (
                        <div key={ev.id} style={{ padding: '8px 10px', borderRadius: 10, background: '#f8f6f1', fontSize: 12.5 }}>
                          <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                            <strong>{ev.actor_name}</strong>
                            <span style={{ color: 'var(--ink-muted)', fontSize: 11 }}>{ev.createdLabel}</span>
                          </div>
                          <div style={{ marginTop: 3 }}>{ev.note}</div>
                        </div>
                      ))
                  )}
                </div>
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    submitJsonAction({ action: 'message', note: chatMessage }, 'Message sent to desk.');
                  }}
                  style={{ display: 'flex', gap: 8 }}
                >
                  <input
                    className="input"
                    required
                    placeholder="Message admin directly about this purchase..."
                    value={chatMessage}
                    onChange={(e) => setChatMessage(e.target.value)}
                  />
                  <button type="submit" className="btn btn-gold" disabled={busy}>Send</button>
                </form>
              </section>
            </div>
          )}

          {order.details?.['Destination token'] && (
            <TokenCard title="Destination Receiving Token" token={order.details['Destination token']} />
          )}

          {files.length > 0 && (
            <section className="card">
              <h2 style={{ margin: '0 0 12px', fontSize: 16 }}>Authenticated Proof Vault (Supabase Storage)</h2>
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {files.map((f) => (
                  <div
                    key={f.id}
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      padding: '10px 12px',
                      borderRadius: 12,
                      border: '1px solid var(--border-light)',
                      background: '#faf9f6',
                    }}
                  >
                    <div>
                      <strong style={{ fontSize: 13 }}>{f.kind}</strong>
                      <div style={{ fontSize: 11.5, color: 'var(--ink-muted)' }}>Proof #{f.id} · {f.mime_type}</div>
                    </div>
                    <div style={{ display: 'flex', gap: 6 }}>
                      <button type="button" className="btn btn-dark btn-sm" onClick={() => setViewerProof(f)}>
                        View
                      </button>
                      <a href={`/api/proofs/${f.id}/download`} className="btn btn-outline btn-sm">
                        Download
                      </a>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}
        </div>

        {/* Right Column: Action Panel + Conversation + Timeline */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          {canAct && (
            <section className="card" style={{ borderColor: 'var(--gold-500)', boxShadow: '0 0 0 2px rgba(199,154,50,0.12)' }}>
              <div className="eyebrow">Required Next Action ({step.actor})</div>
              <h2 style={{ margin: '2px 0 12px', fontSize: 18 }}>{step.action}</h2>

              <form onSubmit={handleStepSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                {step.action === 'Quote terms' && (
                  <>
                    <label className="field">
                      <span className="field-label">Charges (INR)</span>
                      <input className="input font-mono" type="number" min="0" step="0.01" required value={charges} onChange={(e) => setCharges(e.target.value)} />
                    </label>
                    <label className="field">
                      <span className="field-label">Settlement Terms & Instructions</span>
                      <textarea className="textarea" rows={3} required value={termsNote} onChange={(e) => setTermsNote(e.target.value)} />
                    </label>
                  </>
                )}

                {step.action === 'Accept terms' && (
                  <p style={{ margin: 0, fontSize: 13, color: 'var(--ink-secondary)' }}>
                    By accepting, you agree to complete payment/handover against the desk&apos;s token first before destination disbursement.
                  </p>
                )}

                {step.action === 'Issue token' && (
                  <>
                    {pool && pool.length > 0 && (
                      <label className="field">
                        <span className="field-label">Select From Open Token Pool (Optional)</span>
                        <select className="select" value={selectedPoolId} onChange={(e) => setSelectedPoolId(e.target.value)}>
                          <option value="">Enter a new 7-field token manually</option>
                          {pool.map((t) => (
                            <option key={t.id} value={t.id}>{t.serial} — {t.fields?.city}</option>
                          ))}
                        </select>
                      </label>
                    )}
                    {!selectedPoolId && (
                      <div className="grid-form">
                        {Object.keys(EMPTY_TOKEN).map((fieldKey) => (
                          <label key={fieldKey} className="field">
                            <span className="field-label" style={{ textTransform: 'capitalize' }}>{fieldKey}</span>
                            <input
                              className="input"
                              required={fieldKey !== 'remarks'}
                              value={tokenForm[fieldKey]}
                              onChange={(e) => setTokenForm((prev) => ({ ...prev, [fieldKey]: e.target.value }))}
                            />
                          </label>
                        ))}
                      </div>
                    )}
                  </>
                )}

                {step.action === 'Submit delivery details' && order.product === 'usdt' && (
                  <>
                    <label className="field">
                      <span className="field-label">TRON (TRC-20) Wallet Address</span>
                      <input
                        className="input font-mono"
                        required
                        placeholder="T..."
                        value={tronAddress}
                        onChange={(e) => setTronAddress(e.target.value)}
                      />
                    </label>
                    <label className="field">
                      <span className="field-label">Wallet QR Scanner Image (Must match TRON address)</span>
                      <input
                        className="input"
                        type="file"
                        required
                        accept="image/png,image/jpeg,image/webp"
                        onChange={(e) => setUploadFile(e.target.files?.[0] || null)}
                      />
                    </label>
                  </>
                )}

                {step.action === 'Submit delivery details' && order.product !== 'usdt' && (
                  <div className="grid-form">
                    {Object.keys(EMPTY_TOKEN).map((fieldKey) => (
                      <label key={fieldKey} className="field">
                        <span className="field-label" style={{ textTransform: 'capitalize' }}>{fieldKey}</span>
                        <input
                          className="input"
                          required={fieldKey !== 'remarks'}
                          value={tokenForm[fieldKey]}
                          onChange={(e) => setTokenForm((prev) => ({ ...prev, [fieldKey]: e.target.value }))}
                        />
                      </label>
                    ))}
                  </div>
                )}

                {['Upload receipt', 'Confirm receipt', 'Complete delivery'].includes(step.action) && (
                  <label className="field">
                    <span className="field-label">
                      {step.action === 'Upload receipt'
                        ? 'Upload Paid Token Image'
                        : step.action === 'Confirm receipt'
                        ? 'Optional Received-Token Photo'
                        : 'Upload Delivery Proof Image'}
                    </span>
                    <input
                      className="input"
                      type="file"
                      required={step.action !== 'Confirm receipt'}
                      accept="image/png,image/jpeg,image/webp"
                      onChange={(e) => setUploadFile(e.target.files?.[0] || null)}
                    />
                  </label>
                )}

                {step.action === 'Notify office' && (
                  <p style={{ margin: 0, fontSize: 13, color: 'var(--ink-secondary)' }}>
                    Confirm that you have contacted the destination counter office to disburse against the client&apos;s receiving token.
                  </p>
                )}

                <button type="submit" className="btn btn-gold" disabled={busy}>
                  {busy ? 'Processing...' : step.action === 'Notify office' ? 'Record Office Notification' : step.action}
                </button>
              </form>
            </section>
          )}

          {user?.role === 'client' && order.product === 'aed' && order.side === 'buy' && ['Requested', 'Quoted'].includes(order.phase) && (
            <section className="card">
              <h3 style={{ margin: '0 0 8px', fontSize: 15 }}>Update India Payment City</h3>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  submitJsonAction({ action: 'city', paymentCity }, 'India payment city updated.');
                }}
                style={{ display: 'flex', gap: 8 }}
              >
                <input className="input" required value={paymentCity} onChange={(e) => setPaymentCity(e.target.value)} />
                <button type="submit" className="btn btn-outline" disabled={busy}>Update</button>
              </form>
            </section>
          )}

          {step && (
            <section className="card" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                <h3 style={{ margin: 0, fontSize: 16 }}>Order Conversation &amp; Timeline ({events.length})</h3>
                <button
                  type="button"
                  className="btn btn-outline btn-sm"
                  onClick={() => setChatMinimized((prev) => !prev)}
                  title={chatMinimized ? 'Maximize conversation' : 'Minimize conversation'}
                >
                  {chatMinimized ? '+ Maximize' : '— Minimize'}
                </button>
              </div>
              {!chatMinimized && (
                <>
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 8, maxHeight: 260, overflowY: 'auto' }}>
                    {events.map((ev) => (
                      <div key={ev.id} style={{ padding: '9px 12px', borderRadius: 10, background: '#f8f6f1', fontSize: 12.5 }}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}>
                          <strong>{ev.action}</strong>
                          <span style={{ color: 'var(--ink-muted)', fontSize: 11 }}>{ev.createdLabel}</span>
                        </div>
                        <div style={{ fontSize: 11.5, color: 'var(--ink-secondary)' }}>By {ev.actor_name}</div>
                        {ev.note && <div style={{ marginTop: 4 }}>{ev.note}</div>}
                      </div>
                    ))}
                  </div>

                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      submitJsonAction({ action: 'message', note: chatMessage }, 'Message posted.');
                    }}
                    style={{ display: 'flex', gap: 8 }}
                  >
                    <input
                      className="input"
                      required
                      placeholder="Write a message on this order..."
                      value={chatMessage}
                      onChange={(e) => setChatMessage(e.target.value)}
                    />
                    <button type="submit" className="btn btn-dark" disabled={busy}>Send</button>
                  </form>
                </>
              )}

              {(user?.role === 'admin' || user?.role === 'client') && ['Requested', 'Quoted', 'Accepted', 'Token issued'].includes(order.phase) && (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    submitJsonAction({ action: 'cancel', note: cancelReason }, 'Order cancelled and token returned to saved pool.');
                  }}
                  style={{ display: 'flex', gap: 8, paddingTop: 8, borderTop: '1px solid var(--border-light)' }}
                >
                  <input
                    className="input"
                    required={user?.role === 'admin'}
                    placeholder="Reason to cancel & return token (optional)..."
                    value={cancelReason}
                    onChange={(e) => setCancelReason(e.target.value)}
                  />
                  <button type="submit" className="btn btn-danger" disabled={busy}>Cancel Purchase</button>
                </form>
              )}
            </section>
          )}
        </div>
      </div>

      <ProofViewerModal proof={viewerProof} onClose={() => setViewerProof(null)} />
    </div>
  );
}
