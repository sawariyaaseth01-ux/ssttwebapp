import { useCallback, useEffect, useState } from 'react';
import { AuthProvider, useAuth } from './context/AuthContext';
import AppShell from './components/AppShell';
import ToastContainer from './components/ToastContainer';
import RoyalIntro from './components/RoyalIntro';
import LandingPage from './pages/LandingPage';
import MarketsPage from './pages/MarketsPage';
import ProductDetailPage from './pages/ProductDetailPage';
import OrdersPage from './pages/OrdersPage';
import OrderDetailPage from './pages/OrderDetailPage';
import TransfersPage from './pages/TransfersPage';
import StatementPage from './pages/StatementPage';
import NoticesPage from './pages/NoticesPage';
import SupportPage from './pages/SupportPage';
import GuidePage from './pages/GuidePage';
import LoginPage from './pages/LoginPage';
import AccountPage from './pages/AccountPage';
import AdminPage from './pages/AdminPage';

function RouterView() {
  const { loading, authenticated, locked, user } = useAuth();
  const [route, setRoute] = useState(() => window.location.pathname || '/');

  useEffect(() => {
    const onPop = () => setRoute(window.location.pathname || '/');
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  const navigate = useCallback((to) => {
    if (to !== window.location.pathname) {
      window.history.pushState({}, '', to);
      setRoute(to);
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }, []);

  // Enforce mandatory first-login setup or PIN unlock screen when authenticated
  const mustVisitAccount = authenticated && (locked || user?.rotate);
  const effectiveRoute = mustVisitAccount && route !== '/account' && route !== '/login' ? '/account' : route;

  if (!authenticated && (effectiveRoute === '/' || effectiveRoute === '')) {
    return (
      <>
        <RoyalIntro />
        <LandingPage navigate={navigate} mode="client" />
        <ToastContainer />
      </>
    );
  }

  if (!authenticated && effectiveRoute.startsWith('/admin')) {
    return (
      <>
        <RoyalIntro />
        <LandingPage navigate={navigate} mode="admin" />
        <ToastContainer />
      </>
    );
  }

  if (loading) {
    return (
      <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', fontWeight: 600, color: 'var(--ink)' }}>
        Connecting to SSTT Desk...
      </div>
    );
  }

  let page = null;

  if (effectiveRoute === '/') {
    page = <MarketsPage overviewMode navigate={navigate} />;
  } else if (effectiveRoute === '/markets') {
    page = <MarketsPage navigate={navigate} />;
  } else if (effectiveRoute.startsWith('/product/')) {
    const pid = decodeURIComponent(effectiveRoute.slice('/product/'.length));
    page = <ProductDetailPage pid={pid} navigate={navigate} />;
  } else if (effectiveRoute === '/orders') {
    page = <OrdersPage navigate={navigate} />;
  } else if (effectiveRoute.startsWith('/orders/')) {
    const oid = effectiveRoute.slice('/orders/'.length);
    page = <OrderDetailPage oid={oid} navigate={navigate} />;
  } else if (effectiveRoute === '/transfers') {
    page = <TransfersPage navigate={navigate} />;
  } else if (effectiveRoute === '/statement') {
    page = <StatementPage navigate={navigate} />;
  } else if (effectiveRoute === '/notices') {
    page = <NoticesPage navigate={navigate} />;
  } else if (effectiveRoute === '/support') {
    page = <SupportPage navigate={navigate} />;
  } else if (effectiveRoute === '/guide') {
    page = <GuidePage />;
  } else if (effectiveRoute === '/login') {
    page = <LoginPage navigate={navigate} />;
  } else if (effectiveRoute === '/account') {
    page = <AccountPage navigate={navigate} />;
  } else if (effectiveRoute.startsWith('/admin')) {
    const adminSection = effectiveRoute.startsWith('/admin/') ? effectiveRoute.slice('/admin/'.length) : 'rates';
    page = <AdminPage navigate={navigate} initialTab={adminSection || 'rates'} />;
  } else {
    page = <MarketsPage overviewMode navigate={navigate} />;
  }

  return (
    <AppShell route={effectiveRoute} navigate={navigate}>
      {page}
      <ToastContainer />
    </AppShell>
  );
}

export default function App() {
  return (
    <AuthProvider>
      <RouterView />
    </AuthProvider>
  );
}
