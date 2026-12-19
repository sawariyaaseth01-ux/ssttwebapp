import { useEffect, useState } from 'react';
import { apiRequest } from '../api/client';
import { useAuth } from '../context/AuthContext';
import BrandLogo from './BrandLogo';
import FloatingChatWidget from './FloatingChatWidget';

export default function AppShell({ route, navigate, children }) {
  const { authenticated, user, locked, marketOpen, todayIst, accountAction, logout, notify } = useAuth();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [noticeMinimized, setNoticeMinimized] = useState(false);
  const [flyers, setFlyers] = useState([]);
  const [adminCounts, setAdminCounts] = useState({});

  useEffect(() => {
    if (!authenticated || user?.rotate || locked) {
      setFlyers([]);
      return;
    }
    apiRequest('/api/notices', { headers: { 'X-Desk-Poll': '1' } })
      .then((res) => setFlyers(res.flyers || []))
      .catch(() => {});
  }, [authenticated, user?.rotate, locked, route]);

  useEffect(() => {
    if (!authenticated || user?.role !== 'admin') {
      setAdminCounts({});
      return;
    }
    apiRequest('/api/admin/overview', { headers: { 'X-Desk-Poll': '1' } })
      .then((res) => {
        const active = (res.orders || []).filter((o) => !['Settled', 'Cancelled'].includes(o.phase));
        setAdminCounts({
          domestic: active.filter((o) => o.side === 'transfer').length,
          usdtSell: active.filter((o) => o.product === 'usdt' && o.side === 'sell').length,
          usdtBuy: active.filter((o) => o.product === 'usdt' && o.side === 'buy').length,
          aedSell: active.filter((o) => o.product === 'aed' && o.side === 'sell').length,
          aedBuy: active.filter((o) => o.product === 'aed' && o.side === 'buy').length,
          trash: (res.trashedProducts?.length || 0) + (res.trashedTokens?.length || 0),
        });
      })
      .catch(() => {});
  }, [authenticated, user?.role, route]);

  const adminModules = [
    { key: 'rates', label: '1. UPDATE RATES', path: '/admin/rates', icon: '📈' },
    { key: 'products', label: '2. PRODUCTS', path: '/admin/products', icon: '📦' },
    { key: 'domestic', label: '3. DOMESTIC TRANSFERS', path: '/admin/domestic', icon: '🚚', count: adminCounts.domestic },
    { key: 'usdt-sell', label: '4. USDT SALE', path: '/admin/usdt-sell', icon: '💰', count: adminCounts.usdtSell },
    { key: 'usdt-buy', label: '5. USDT PURCHASE', path: '/admin/usdt-buy', icon: '🛒', count: adminCounts.usdtBuy },
    { key: 'aed-sell', label: '6. AED SALE', path: '/admin/aed-sell', icon: '🇦🇪', count: adminCounts.aedSell },
    { key: 'aed-buy', label: '7. AED PURCHASE', path: '/admin/aed-buy', icon: '💎', count: adminCounts.aedBuy },
    { key: 'clients', label: '8. CLIENTS & IDs', path: '/admin/clients', icon: '👥' },
    { key: 'groups', label: '9. GROUPS', path: '/admin/groups', icon: '🗂️' },
    { key: 'tokens', label: '10. TOKEN POOL', path: '/admin/tokens', icon: '🎫' },
    { key: 'notices', label: '11. NOTICE FLYERS', path: '/admin/notices', icon: '📢' },
    { key: 'support', label: '12. CHATBOT & SUPPORT', path: '/support', icon: '💬' },
    { key: 'attendance', label: '13. ATTENDANCE', path: '/admin/attendance', icon: '🕒' },
    { key: 'history', label: '14. RATE HISTORY', path: '/admin/history', icon: '📊' },
    { key: 'trash', label: '15. TRASH BIN', path: '/admin/trash', icon: '🗑', count: adminCounts.trash },
    { key: 'hours', label: '16. HOURS & HOLIDAYS', path: '/admin/hours', icon: '⏰' },
    { key: 'policies', label: '17. POLICIES & SOUND', path: '/admin/policies', icon: '🔔' },
  ];

  const clientNav = [
    { key: 'overview', label: 'Desk Overview', path: '/', icon: '◈' },
    { key: 'markets', label: 'Markets & Quotes', path: '/markets', icon: '⟐' },
    { key: 'orders', label: 'Orders & Settlement', path: '/orders', icon: '⇄' },
    { key: 'transfers', label: 'Domestic Transfers', path: '/transfers', icon: '⤢' },
    { key: 'statement', label: 'Account Statement', path: '/statement', icon: '▤' },
  ];

  const deskResources = [
    { key: 'notices', label: 'Notice Board', path: '/notices', icon: '✦' },
    { key: 'support', label: 'Support Concierge', path: '/support', icon: '✉' },
    { key: 'guide', label: 'Policies & Safety', path: '/guide', icon: '§' },
  ];

  const go = (path) => {
    setDrawerOpen(false);
    navigate(path);
  };

  const handleLock = async () => {
    try {
      await accountAction({ action: 'lock' });
      notify('Workspace locked. Enter your 4-digit PIN to resume.', 'info');
      go('/account');
    } catch (err) {
      notify(err.message, 'error');
    }
  };

  const isRouteActive = (item) => {
    if (item.path === '/') return route === '/';
    return route === item.path || route.startsWith(item.path + '/');
  };

  return (
    <div className="desk-shell">
      {drawerOpen && (
        <div
          className="modal-backdrop mobile-only"
          style={{ justifyContent: 'flex-start', padding: 0, zIndex: 55 }}
          onClick={() => setDrawerOpen(false)}
        />
      )}

      <aside className={`desk-rail ${drawerOpen ? 'open' : ''}`} aria-label="Primary navigation">
        <div className="rail-brand">
          <button
            type="button"
            onClick={() => go('/')}
            style={{ background: 'none', border: 'none', padding: 0, cursor: 'pointer', textAlign: 'left' }}
          >
            <BrandLogo />
          </button>
          <button
            type="button"
            className="mobile-only btn btn-outline btn-sm"
            style={{ background: '#192638', color: '#fff', borderColor: 'rgba(255,255,255,0.15)' }}
            onClick={() => setDrawerOpen(false)}
          >
            ✕
          </button>
        </div>

        <nav className="rail-nav">
          {user?.role === 'admin' ? (
            <>
              <div>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '0 8px 10px' }}>
                  <div>
                    <div className="rail-group-label" style={{ padding: 0, color: '#f3d06b', fontSize: 11.5 }}>
                      SSTT ADMIN CONTROL
                    </div>
                    <div style={{ fontSize: 10.5, color: '#9fb0c4' }}>All 17 Management Modules</div>
                  </div>
                  <button
                    type="button"
                    className="btn btn-outline btn-sm"
                    style={{ background: '#17273b', color: '#f3d06b', borderColor: 'rgba(212,175,55,0.45)', fontSize: 11, padding: '4px 8px' }}
                    onClick={() => go('/')}
                  >
                    🏠 Home
                  </button>
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                  {adminModules.map((item) => {
                    const active = route === item.path || (route === '/admin' && item.key === 'rates');
                    return (
                      <button
                        key={item.key}
                        type="button"
                        className={`rail-link ${active ? 'active' : ''}`}
                        onClick={() => go(item.path)}
                        style={{ fontSize: 12.5, minHeight: 40, padding: '8px 10px' }}
                      >
                        <span>{item.icon}</span>
                        <span style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{item.label}</span>
                        {item.count > 0 && <span className="rail-badge">🔔 {item.count}</span>}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <div className="rail-group-label">Client Portal Views</div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                  {clientNav.map((item) => (
                    <button
                      key={item.key}
                      type="button"
                      className={`rail-link ${isRouteActive(item) || (item.key === 'markets' && route.startsWith('/product/')) ? 'active' : ''}`}
                      onClick={() => go(item.path)}
                    >
                      <span>{item.icon}</span>
                      <span>{item.label}</span>
                    </button>
                  ))}
                </div>
              </div>
            </>
          ) : (
            <>
              <div>
                <div className="rail-group-label">Trading Desk</div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                  {clientNav.map((item) => (
                    <button
                      key={item.key}
                      type="button"
                      className={`rail-link ${isRouteActive(item) || (item.key === 'markets' && route.startsWith('/product/')) ? 'active' : ''}`}
                      onClick={() => go(item.path)}
                    >
                      <span>{item.icon}</span>
                      <span>{item.label}</span>
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <div className="rail-group-label">Desk Resources</div>
                <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                  {deskResources.map((item) => (
                    <button
                      key={item.key}
                      type="button"
                      className={`rail-link ${isRouteActive(item) ? 'active' : ''}`}
                      onClick={() => go(item.path)}
                    >
                      <span>{item.icon}</span>
                      <span>{item.label}</span>
                    </button>
                  ))}
                </div>
              </div>
            </>
          )}
        </nav>

        <div className="rail-footer">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 4 }}>
            <span
              className="dot-pulse"
              style={{ color: marketOpen ? '#34d399' : '#f87171' }}
            />
            <strong style={{ color: '#e2e8f0' }}>{marketOpen ? 'Desk Live' : 'Desk Closed'}</strong>
          </div>
          <div>Mon–Sat · 11:30 AM – 7:00 PM IST</div>
        </div>
      </aside>

      <div className="desk-main-wrap">
        <header className="desk-topbar">
          <div className="topbar-left">
            <button
              type="button"
              className="mobile-only btn btn-outline btn-sm"
              onClick={() => setDrawerOpen(true)}
              aria-label="Open menu"
            >
              ☰ Menu
            </button>
            <span className={`badge ${marketOpen ? 'badge-open' : 'badge-closed'}`}>
              <span className="dot-pulse" />
              {marketOpen ? 'Desk Open' : 'Desk Closed'}
            </span>
            {todayIst && (
              <span className="desktop-only font-mono" style={{ fontSize: 12, color: 'var(--ink-secondary)' }}>
                {todayIst} · IST
              </span>
            )}
          </div>

          <div className="topbar-right">
            {authenticated ? (
              <>
                {user?.hasPin && !user?.rotate && !locked && (
                  <button type="button" className="btn btn-outline btn-sm desktop-only" onClick={handleLock}>
                    Lock PIN
                  </button>
                )}
                <button type="button" className="btn btn-outline btn-sm" onClick={() => go('/account')}>
                  <span
                    style={{
                      width: 22,
                      height: 22,
                      borderRadius: '50%',
                      background: '#0b121c',
                      color: '#f3dc98',
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      fontSize: 11,
                      fontWeight: 800,
                    }}
                  >
                    {user?.name?.[0]?.toUpperCase() || 'U'}
                  </span>
                  <span>{user?.name}</span>
                </button>
                <button type="button" className="btn btn-dark btn-sm desktop-only" onClick={logout}>
                  Sign out
                </button>
              </>
            ) : (
              <button type="button" className="btn btn-gold btn-sm" onClick={() => go('/login')}>
                Sign in to Desk
              </button>
            )}
          </div>
        </header>

        {authenticated && flyers.length > 0 && (
          <div className="notice-marquee-bar no-print" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10 }}>
            {noticeMinimized ? (
              <div style={{ fontSize: 12, fontWeight: 700, paddingLeft: 12, cursor: 'pointer' }} onClick={() => navigate('/notices')}>
                📢 Desk Notices ({flyers.length}) — minimized
              </div>
            ) : (
              <div className="notice-marquee-track" onClick={() => navigate('/notices')} role="button" tabIndex={0} style={{ flex: 1 }}>
                {flyers.map((f) => (
                  <span key={f.id} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                    <span>📢</span>
                    <strong style={{ color: '#edcd85' }}>{f.title}:</strong>
                    <span>{f.body}</span>
                  </span>
                ))}
              </div>
            )}
            <button
              type="button"
              onClick={() => setNoticeMinimized((prev) => !prev)}
              style={{
                background: 'rgba(255,255,255,0.12)',
                color: '#f8e39b',
                border: '1px solid rgba(212,175,55,0.4)',
                borderRadius: 6,
                padding: '2px 8px',
                fontSize: 11.5,
                fontWeight: 700,
                cursor: 'pointer',
                marginRight: 8,
                flexShrink: 0,
              }}
              title={noticeMinimized ? 'Maximize notice banner' : 'Minimize notice banner'}
            >
              {noticeMinimized ? '+' : '—'}
            </button>
          </div>
        )}

        <main className="desk-content">{children}</main>
        <FloatingChatWidget />
      </div>

      <nav className="mobile-dock" aria-label="Quick navigation">
        <button type="button" className={route === '/markets' || route.startsWith('/product/') ? 'active' : ''} onClick={() => go('/markets')}>
          <span>⟐</span>
          <span>Markets</span>
        </button>
        <button type="button" className={route.startsWith('/orders') ? 'active' : ''} onClick={() => go('/orders')}>
          <span>⇄</span>
          <span>Orders</span>
        </button>
        <button type="button" className={route === '/transfers' ? 'active' : ''} onClick={() => go('/transfers')}>
          <span>⤢</span>
          <span>Transfers</span>
        </button>
        <button type="button" className={route === '/support' ? 'active' : ''} onClick={() => go('/support')}>
          <span>✉</span>
          <span>Support</span>
        </button>
      </nav>
    </div>
  );
}
