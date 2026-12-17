import { useEffect, useState } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import AnimatedThemeBackground from './components/AnimatedThemeBackground.jsx';
import TopNavBar, { SHOPEE_CLAIMS, SHOPEE_DOCUMENT_STATUS, SHOPEE_PACKING } from './components/TopNavBar.jsx';
import AccountingPrintBundlePage from './pages/AccountingPrintBundlePage.jsx';
import HistoryPage from './pages/HistoryPage.jsx';
import LoginPage from './pages/LoginPage.jsx';
import PharmCareHistoryPage from './pages/PharmCareHistoryPage.jsx';
import PharmCareReportsPage from './pages/PharmCareReportsPage.jsx';
import PharmCareUploadPage from './pages/PharmCareUploadPage.jsx';
import ShopeeHistoryPage from './pages/ShopeeHistoryPage.jsx';
import ShopeeOrdersPage from './pages/ShopeeOrdersPage.jsx';
import ShopeePackingOrdersPage from './pages/ShopeePackingOrdersPage.jsx';
import ShopeeReportsPage from './pages/ShopeeReportsPage.jsx';
import ShopeeClaimsPage from './pages/ShopeeClaimsPage.jsx';
import ShopeeSalesSummaryPage from './pages/ShopeeSalesSummaryPage.jsx';
import ShopeeDocumentSyncStatusPage from './pages/ShopeeDocumentSyncStatusPage.jsx';
import ShopeeUploadPage from './pages/ShopeeUploadPage.jsx';
import UploadPage from './pages/UploadPage.jsx';
import { getSession, logout } from './services/api.js';

function resolveTheme(pathname) {
  if (pathname.startsWith('/shopee') || pathname.startsWith('/accounting')) {
    return 'shopee';
  }

  if (pathname.startsWith('/pharmcare')) {
    return 'pharmcare';
  }

  return 'default';
}

const COLOR_MODE_STORAGE_KEY = 'colorMode';

function readInitialColorMode() {
  // localStorage can be missing or throw (SSR, privacy modes) — default to light, the look the
  // app has always had.
  try {
    return window.localStorage?.getItem(COLOR_MODE_STORAGE_KEY) === 'dark' ? 'dark' : 'light';
  } catch (error) {
    return 'light';
  }
}

export function AuthenticatedApp({ onLogout, role }) {
  const location = useLocation();
  const shopeeScoped = role === 'shopee_documents';
  const theme = shopeeScoped ? 'shopee' : resolveTheme(location.pathname);
  const [colorMode, setColorMode] = useState(readInitialColorMode);

  useEffect(() => {
    try {
      window.localStorage?.setItem(COLOR_MODE_STORAGE_KEY, colorMode);
    } catch (error) {
      // Persisting the preference is best-effort only.
    }
  }, [colorMode]);

  return (
    <div data-theme={theme} data-color-mode={colorMode}>
      <AnimatedThemeBackground theme={theme} />
      <TopNavBar
        colorMode={colorMode}
        shopeeScoped={shopeeScoped}
        onToggleColorMode={() => setColorMode((mode) => (mode === 'dark' ? 'light' : 'dark'))}
        onLogout={onLogout}
      />
      {shopeeScoped ? (
        <Routes>
          <Route path={SHOPEE_DOCUMENT_STATUS.to} element={<ShopeeDocumentSyncStatusPage />} />
          <Route path={SHOPEE_CLAIMS.to} element={<ShopeeClaimsPage backLink={SHOPEE_DOCUMENT_STATUS} />} />
          <Route path="*" element={<Navigate to={SHOPEE_DOCUMENT_STATUS.to} replace />} />
        </Routes>
      ) : <Routes>
        <Route index element={<UploadPage />} />
        <Route path="history" element={<HistoryPage />} />
        <Route path="accounting/print-bundle" element={<AccountingPrintBundlePage />} />
        <Route path="shopee" element={<Navigate to="/shopee/upload" replace />} />
        <Route path="shopee/upload" element={<ShopeeUploadPage />} />
        <Route path="shopee/inbox" element={<ShopeeReportsPage />} />
        <Route path={SHOPEE_CLAIMS.to} element={<ShopeeClaimsPage />} />
        <Route path="shopee/orders" element={<ShopeeOrdersPage />} />
        <Route path={SHOPEE_PACKING.to} element={<ShopeePackingOrdersPage canRefresh={role === 'admin'} />} />
        <Route path="shopee/sales-summary" element={<ShopeeSalesSummaryPage />} />
        <Route path={SHOPEE_DOCUMENT_STATUS.to} element={<ShopeeDocumentSyncStatusPage />} />
        <Route path="shopee/history" element={<ShopeeHistoryPage />} />
        <Route path="pharmcare" element={<Navigate to="/pharmcare/inbox" replace />} />
        <Route path="pharmcare/upload" element={<PharmCareUploadPage />} />
        <Route path="pharmcare/inbox" element={<PharmCareReportsPage />} />
        <Route path="pharmcare/history" element={<PharmCareHistoryPage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>}
    </div>
  );
}

export default function App() {
  const [role, setRole] = useState(undefined);

  useEffect(() => {
    let cancelled = false;

    getSession()
      .then((payload) => {
        if (!cancelled) {
          setRole(payload?.authenticated ? payload.role || 'user' : null);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setRole(null);
        }
      });

    return () => {
      cancelled = true;
    };
  }, []);

  async function handleLogout() {
    setRole(undefined);
    try {
      await logout();
    } finally {
      setRole(null);
    }
  }

  if (role === undefined) {
    return null;
  }

  if (role === null) {
    return <LoginPage onLoginSuccess={(session) => setRole(session?.role || 'user')} />;
  }

  return <AuthenticatedApp onLogout={handleLogout} role={role} />;
}
