import React, { useState, useEffect, useCallback } from 'react';
import { CheckCircle2, AlertTriangle, X } from 'lucide-react';
import {
  api,
  getStoredSession,
  clearStoredSession,
  setUnauthorizedHandler,
} from './services/api';
import LoginPage from './components/LoginPage';
import Sidebar, { MENU_ITEMS } from './components/Sidebar';
import TopHeader from './components/TopHeader';
import DashboardPage from './pages/DashboardPage';
import ProductsPage from './pages/ProductsPage';
import StockInPage from './pages/StockInPage';
import VerifyStockPage from './pages/VerifyStockPage';
import PosPage from './pages/PosPage';
import StockBalancePage from './pages/StockBalancePage';
import SalesReportPage from './pages/SalesReportPage';

export default function App() {
  const [user, setUser] = useState(() => getStoredSession()?.user || null);
  const [loginNotice, setLoginNotice] = useState('');
  const [activeMenu, setActiveMenu] = useState('home');
  const [sidebarOpen, setSidebarOpen] = useState(false);

  // ข้อมูลหลักจาก Google Sheets
  const [products, setProducts] = useState([]);
  const [pendingStockIn, setPendingStockIn] = useState([]);
  const [recentStockIn, setRecentStockIn] = useState([]);
  const [todaySales, setTodaySales] = useState([]);
  const [summary, setSummary] = useState({
    todaySalesAmount: 0,
    todayBillsCount: 0,
    todayRowsCount: 0,
    todayItemsQty: 0,
    totalProducts: 0,
    lowStockCount: 0,
    pendingStockInCount: 0,
  });
  const [loadingInit, setLoadingInit] = useState(false);
  const [initError, setInitError] = useState('');

  // ระบบแจ้งเตือน Toast มุมขวาล่าง
  const [toast, setToast] = useState(null);

  const showToast = useCallback((message, type = 'success') => {
    setToast({ message, type, id: Date.now() });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 4000);
    return () => clearTimeout(timer);
  }, [toast]);

  // ลงทะเบียนตัวดักจับเมื่อ Token หมดอายุ (UNAUTHORIZED) เพื่อเด้งกลับหน้า Login อัตโนมัติ
  useEffect(() => {
    setUnauthorizedHandler((msg) => {
      setUser(null);
      setLoginNotice(msg || 'เซสชันหมดอายุ กรุณาเข้าสู่ระบบใหม่อีกครั้ง');
    });
  }, []);

  const fetchInitData = useCallback(async (silent = false) => {
    if (!silent) setLoadingInit(true);
    setInitError('');
    try {
      const res = await api.getInitData();
      if (res && res.success) {
        setProducts(Array.isArray(res.products) ? res.products : []);
        setPendingStockIn(
          Array.isArray(res.pendingStockIn) ? res.pendingStockIn : []
        );
        setRecentStockIn(
          Array.isArray(res.recentStockIn) ? res.recentStockIn : []
        );
        setTodaySales(Array.isArray(res.todaySales) ? res.todaySales : []);
        if (res.summary) {
          setSummary(res.summary);
        }
      } else {
        setInitError(res?.message || 'ไม่สามารถดึงข้อมูลเริ่มต้นได้');
      }
    } catch (err) {
      if (err?.code !== 'UNAUTHORIZED') {
        setInitError(
          err?.message ||
            'เชื่อมต่อ Google Apps Script ไม่สำเร็จ กรุณาตรวจสอบการ Deploy'
        );
      }
    } finally {
      setLoadingInit(false);
    }
  }, []);

  useEffect(() => {
    if (user) {
      fetchInitData();
    }
  }, [user, fetchInitData]);

  const handleLoginSuccess = (loggedInUser) => {
    setLoginNotice('');
    setActiveMenu('home');
    setUser(loggedInUser);
  };

  const handleLogout = () => {
    clearStoredSession();
    setUser(null);
    setProducts([]);
    setPendingStockIn([]);
    setRecentStockIn([]);
    setTodaySales([]);
    setLoginNotice('');
  };

  if (!user) {
    return (
      <LoginPage
        onLoginSuccess={handleLoginSuccess}
        initialNotice={loginNotice}
      />
    );
  }

  const currentMenuObj =
    MENU_ITEMS.find((m) => m.id === activeMenu) || MENU_ITEMS[0];

  const lowStockCount = products.filter(
    (p) => p.status === 'active' && Number(p.stock) < 5
  ).length;

  return (
    <div className="min-h-screen flex bg-slate-50 text-slate-800">
      {/* แถบเมนูด้านข้าง */}
      <Sidebar
        activeMenu={activeMenu}
        onSelectMenu={setActiveMenu}
        isOpen={sidebarOpen}
        onClose={() => setSidebarOpen(false)}
        lowStockCount={lowStockCount}
        pendingVerifyCount={pendingStockIn.length}
      />

      {/* พื้นที่ฝั่งขวาทั้งหมด */}
      <div className="flex-1 flex flex-col min-w-0">
        <TopHeader
          title={currentMenuObj.label}
          user={user}
          onToggleSidebar={() => setSidebarOpen((prev) => !prev)}
          onLogout={handleLogout}
          onRefresh={() => fetchInitData(false)}
          isRefreshing={loadingInit}
        />

        {/* แถบ Toast แจ้งเตือน */}
        {toast && (
          <div className="fixed bottom-5 right-5 z-50 max-w-sm w-full px-4 sm:px-0">
            <div
              className={`flex items-start gap-3 px-4 py-3.5 rounded-2xl shadow-lg border ${
                toast.type === 'error'
                  ? 'bg-red-50 border-red-200 text-red-800'
                  : 'bg-emerald-50 border-emerald-200 text-emerald-900'
              }`}
            >
              {toast.type === 'error' ? (
                <AlertTriangle className="w-5 h-5 text-red-500 shrink-0 mt-0.5" />
              ) : (
                <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
              )}
              <div className="text-sm font-medium flex-1">{toast.message}</div>
              <button
                type="button"
                onClick={() => setToast(null)}
                className="text-slate-400 hover:text-slate-600"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}

        {/* แจ้งเตือนกรณีโหลดข้อมูลหลักไม่สำเร็จ */}
        {initError && (
          <div className="mx-4 sm:mx-6 mt-4 p-4 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-sm flex flex-wrap items-center justify-between gap-3">
            <span>⚠️ {initError}</span>
            <button
              type="button"
              onClick={() => fetchInitData(false)}
              className="px-3 py-1.5 rounded-lg bg-amber-600 text-white text-xs font-semibold hover:bg-amber-700 transition"
            >
              ลองเชื่อมต่อใหม่
            </button>
          </div>
        )}

        {/* พื้นที่แสดงเนื้อหาตามเมนูที่เลือก (ไม่ใช้ BrowserRouter) */}
        <main className="flex-1 p-4 sm:p-6 max-w-7xl w-full mx-auto">
          {activeMenu === 'home' && (
            <DashboardPage
              products={products}
              pendingStockIn={pendingStockIn}
              todaySales={todaySales}
              summary={summary}
              loading={loadingInit}
              onNavigate={setActiveMenu}
            />
          )}

          {activeMenu === 'products' && (
            <ProductsPage
              products={products}
              loading={loadingInit}
              onRefresh={() => fetchInitData(true)}
              showToast={showToast}
            />
          )}

          {activeMenu === 'stock-in' && (
            <StockInPage
              products={products}
              recentStockIn={recentStockIn}
              loading={loadingInit}
              onRefresh={() => fetchInitData(true)}
              onNavigate={setActiveMenu}
              showToast={showToast}
            />
          )}

          {activeMenu === 'verify-stock' && (
            <VerifyStockPage
              pendingStockIn={pendingStockIn}
              recentStockIn={recentStockIn}
              loading={loadingInit}
              onRefresh={() => fetchInitData(true)}
              showToast={showToast}
            />
          )}

          {activeMenu === 'pos' && (
            <PosPage
              products={products}
              loading={loadingInit}
              onRefresh={() => fetchInitData(true)}
              showToast={showToast}
            />
          )}

          {activeMenu === 'stock-balance' && (
            <StockBalancePage
              products={products}
              loading={loadingInit}
              onNavigate={setActiveMenu}
            />
          )}

          {activeMenu === 'sales-report' && (
            <SalesReportPage showToast={showToast} />
          )}
        </main>
      </div>
    </div>
  );
}
