import React, { useState, useEffect, useCallback, useRef } from 'react';
import { CheckCircle2, AlertTriangle, X } from 'lucide-react';
import {
  api,
  getStoredSession,
  clearStoredSession,
  setUnauthorizedHandler,
} from './services/api';
import LoginPage from './components/LoginPage';
import Sidebar, {
  MENU_ITEMS,
  normalizeRole,
  canAccessMenu,
  getDefaultMenuForRole,
} from './components/Sidebar';
import TopHeader from './components/TopHeader';
import DashboardPage from './pages/DashboardPage';
import ProductsPage from './pages/ProductsPage';
import StockInPage from './pages/StockInPage';
import VerifyStockPage from './pages/VerifyStockPage';
import PosPage from './pages/PosPage';
import SalesBillsPage from './pages/SalesBillsPage';
import StockBalancePage from './pages/StockBalancePage';
import StockOutPage from './pages/StockOutPage';
import SalesReportPage from './pages/SalesReportPage';

function getInitialMenuFromHashOrRole(userObj) {
  if (!userObj) return 'home';
  const hashMenu = (window.location.hash || '').replace(/^#/, '').trim();
  if (hashMenu && canAccessMenu(userObj.role, hashMenu)) {
    return hashMenu;
  }
  return getDefaultMenuForRole(userObj.role);
}

/**
 * ตรวจว่าเป็นหน้าจอมือถือแนวตั้ง แท็บเล็ตเล็ก หรือโทรศัพท์แนวนอน (ความสูงน้อยกว่า 560px)
 * เพื่อให้พับเก็บ Sidebar อัตโนมัติทั้งแนวตั้งและแนวนอนของโทรศัพท์
 */
function checkIsCompactViewport() {
  if (typeof window === 'undefined') return false;
  const isPhoneLandscape =
    window.innerHeight < 560 && window.innerWidth > window.innerHeight;
  return window.innerWidth < 1024 || isPhoneLandscape;
}

export default function App() {
  const [user, setUser] = useState(() => getStoredSession()?.user || null);
  const [loginNotice, setLoginNotice] = useState('');
  const [activeMenu, setActiveMenu] = useState(() =>
    getInitialMenuFromHashOrRole(getStoredSession()?.user)
  );
  const [isCompact, setIsCompact] = useState(() => checkIsCompactViewport());
  const [sidebarOpen, setSidebarOpen] = useState(
    () => !checkIsCompactViewport()
  );

  // ข้อมูลหลักจาก Google Sheets
  const [products, setProducts] = useState([]);
  const [pendingStockIn, setPendingStockIn] = useState([]);
  const [recentStockIn, setRecentStockIn] = useState([]);
  const [totalStockInCount, setTotalStockInCount] = useState(0);
  const [recentStockOut, setRecentStockOut] = useState([]);
  const [totalStockOutCount, setTotalStockOutCount] = useState(0);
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

  const inFlightMutationsRef = useRef(0);
  // ข้ามการดึงข้อมูลซ้ำหลังล็อกอิน เมื่อ Server แนบข้อมูลหน้าหลักมากับผลล็อกอินแล้ว
  const skipNextInitFetchRef = useRef(false);

  // Refs สำหรับจัดการปุ่มย้อนกลับ (Back Button) ของมือถือและเบราว์เซอร์ให้อยู่ในแอปเสมอ
  const userRef = useRef(user);
  const activeMenuRef = useRef(activeMenu);
  const sidebarOpenRef = useRef(sidebarOpen);
  const isCompactRef = useRef(isCompact);
  const modalCloseHandlerRef = useRef(null);

  useEffect(() => {
    userRef.current = user;
  }, [user]);

  useEffect(() => {
    activeMenuRef.current = activeMenu;
  }, [activeMenu]);

  useEffect(() => {
    sidebarOpenRef.current = sidebarOpen;
  }, [sidebarOpen]);

  useEffect(() => {
    isCompactRef.current = isCompact;
  }, [isCompact]);

  // ตรวจจับการปรับขนาดจอและการหมุนโทรศัพท์เป็นแนวนอน เพื่อพับเก็บ Sidebar อัตโนมัติ
  useEffect(() => {
    const handleViewportChange = () => {
      const nextCompact = checkIsCompactViewport();
      const prevCompact = isCompactRef.current;
      setIsCompact(nextCompact);

      if (nextCompact && !prevCompact) {
        setSidebarOpen(false);
      } else if (!nextCompact && prevCompact) {
        setSidebarOpen(true);
      }
    };

    const handleOrientationChange = () => {
      // เมื่อหมุนหน้าจอโทรศัพท์ (แนวตั้ง <-> แนวนอน) ให้พับเก็บเมนูอัตโนมัติไม่ให้บังพื้นที่ทำงาน
      setTimeout(() => {
        const nextCompact = checkIsCompactViewport();
        setIsCompact(nextCompact);
        if (nextCompact) {
          setSidebarOpen(false);
        }
      }, 60);
    };

    window.addEventListener('resize', handleViewportChange);
    window.addEventListener('orientationchange', handleOrientationChange);
    return () => {
      window.removeEventListener('resize', handleViewportChange);
      window.removeEventListener('orientationchange', handleOrientationChange);
    };
  }, []);

  const registerModalClose = useCallback((fn) => {
    modalCloseHandlerRef.current = fn;
  }, []);

  // ระบบแจ้งเตือน Toast มุมขวาล่าง
  const [toast, setToast] = useState(null);

  const showToast = useCallback((message, type = 'success') => {
    setToast({ message, type, id: Date.now() });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 3500);
    return () => clearTimeout(timer);
  }, [toast]);

  useEffect(() => {
    setUnauthorizedHandler((msg) => {
      setUser(null);
      setLoginNotice(msg || 'เซสชันหมดอายุ กรุณาเข้าสู่ระบบใหม่อีกครั้ง');
    });
  }, []);

  // ตั้งค่า History Guard และดักจับปุ่มย้อนกลับ (popstate) ไม่ให้หลุดออกจากแอป
  useEffect(() => {
    const currentUser = userRef.current;
    if (!currentUser) {
      window.history.replaceState({ sgLoginFloor: true }, '', '#login');
      window.history.pushState({ sgLoginActive: true }, '', '#login');
    } else {
      const startMenu = canAccessMenu(currentUser.role, activeMenuRef.current)
        ? activeMenuRef.current
        : getDefaultMenuForRole(currentUser.role);
      window.history.replaceState(
        { sgFloor: true, menu: startMenu },
        '',
        '#' + startMenu
      );
      window.history.pushState(
        { sgActive: true, menu: startMenu },
        '',
        '#' + startMenu
      );
    }

    const handlePopState = (event) => {
      const curUser = userRef.current;

      // กรณีอยู่หน้า Login: กันกดย้อนกลับหลุดออกจากเว็บ
      if (!curUser) {
        window.history.pushState({ sgLoginActive: true }, '', '#login');
        return;
      }

      const curMenu = activeMenuRef.current;

      // 1. หากเปิดหน้าต่าง Modal อยู่ ให้ปิด Modal ก่อนโดยไม่เปลี่ยนหน้า
      if (typeof modalCloseHandlerRef.current === 'function') {
        const closeFn = modalCloseHandlerRef.current;
        modalCloseHandlerRef.current = null;
        closeFn();
        window.history.pushState(
          { sgActive: true, menu: curMenu },
          '',
          '#' + curMenu
        );
        return;
      }

      // 2. หากเปิดแถบเมนูแบบ Drawer (มือถือแนวตั้ง/แนวนอน) อยู่ ให้พับเก็บเมนู
      if (isCompactRef.current && sidebarOpenRef.current) {
        setSidebarOpen(false);
        window.history.pushState(
          { sgActive: true, menu: curMenu },
          '',
          '#' + curMenu
        );
        return;
      }

      const st = event.state;

      // 3. หากมีประวัติเมนูในแอปก่อนหน้า ให้ย้อนกลับไปเมนูนั้น
      if (st && st.sgActive && st.menu && canAccessMenu(curUser.role, st.menu)) {
        setActiveMenu(st.menu);
        return;
      }

      // 4. หากถอยมาถึงหน้าแรกสุดของแอปแล้ว (sgFloor หรือไม่มี state) ให้ตรึงไว้ในแอป ไม่ให้เด้งออกนอกเว็บ
      const fallbackMenu =
        st && st.menu && canAccessMenu(curUser.role, st.menu)
          ? st.menu
          : getDefaultMenuForRole(curUser.role);

      setActiveMenu(fallbackMenu);
      window.history.replaceState(
        { sgFloor: true, menu: fallbackMenu },
        '',
        '#' + fallbackMenu
      );
      window.history.pushState(
        { sgActive: true, menu: fallbackMenu },
        '',
        '#' + fallbackMenu
      );
    };

    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, [user]);

  useEffect(() => {
    if (user && !canAccessMenu(user.role, activeMenu)) {
      const defMenu = getDefaultMenuForRole(user.role);
      setActiveMenu(defMenu);
      window.history.replaceState(
        { sgActive: true, menu: defMenu },
        '',
        '#' + defMenu
      );
    }
  }, [user, activeMenu]);

  const handleNavigate = useCallback(
    (menuId) => {
      if (!user || !canAccessMenu(user.role, menuId)) return;
      if (menuId === activeMenuRef.current) return;

      setActiveMenu(menuId);
      window.history.pushState(
        { sgActive: true, menu: menuId },
        '',
        '#' + menuId
      );
    },
    [user]
  );

  const applyInitPayload = useCallback((res) => {
    if (!res || !res.success) return;
    setProducts(Array.isArray(res.products) ? res.products : []);
    setPendingStockIn(
      Array.isArray(res.pendingStockIn) ? res.pendingStockIn : []
    );
    setRecentStockIn(
      Array.isArray(res.recentStockIn) ? res.recentStockIn : []
    );
    setTotalStockInCount(
      Number(res.totalStockInCount) ||
        (Array.isArray(res.recentStockIn) ? res.recentStockIn.length : 0)
    );
    setRecentStockOut(
      Array.isArray(res.recentStockOut) ? res.recentStockOut : []
    );
    setTotalStockOutCount(
      Number(res.totalStockOutCount) ||
        (Array.isArray(res.recentStockOut) ? res.recentStockOut.length : 0)
    );
    setTodaySales(Array.isArray(res.todaySales) ? res.todaySales : []);
    if (res.summary) {
      setSummary(res.summary);
    }
  }, []);

  const fetchInitData = useCallback(
    async (silent = false, forceSchemaCheck = false) => {
      if (!silent) setLoadingInit(true);
      setInitError('');
      try {
        const res = await api.getInitData(forceSchemaCheck);
        if (res && res.success) {
          applyInitPayload(res);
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
    },
    [applyInitPayload]
  );

  const syncAfterMutation = useCallback(
    async (piggybackedInitData) => {
      if (inFlightMutationsRef.current > 0) {
        return;
      }
      if (piggybackedInitData && piggybackedInitData.success) {
        applyInitPayload(piggybackedInitData);
      } else {
        await fetchInitData(true, false);
      }
    },
    [applyInitPayload, fetchInitData]
  );

  const beginMutation = useCallback(() => {
    inFlightMutationsRef.current += 1;
  }, []);

  const endMutation = useCallback(() => {
    inFlightMutationsRef.current = Math.max(
      0,
      inFlightMutationsRef.current - 1
    );
  }, []);

  useEffect(() => {
    if (user) {
      if (skipNextInitFetchRef.current) {
        skipNextInitFetchRef.current = false;
        return;
      }
      fetchInitData(false, false);
    }
  }, [user, fetchInitData]);

  const handleLoginSuccess = (loggedInUser, preloadedInitData) => {
    const startMenu = getDefaultMenuForRole(loggedInUser.role);
    setLoginNotice('');
    if (preloadedInitData && preloadedInitData.success) {
      applyInitPayload(preloadedInitData);
      skipNextInitFetchRef.current = true;
    }
    activeMenuRef.current = startMenu;
    setActiveMenu(startMenu);
    setUser(loggedInUser);
  };

  const handleLogout = () => {
    clearStoredSession();
    modalCloseHandlerRef.current = null;
    setUser(null);
    setProducts([]);
    setPendingStockIn([]);
    setRecentStockIn([]);
    setRecentStockOut([]);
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

  const userRole = normalizeRole(user.role);
  const safeMenuId = canAccessMenu(userRole, activeMenu)
    ? activeMenu
    : getDefaultMenuForRole(userRole);

  const currentMenuObj =
    MENU_ITEMS.find((m) => m.id === safeMenuId) || MENU_ITEMS[0];

  const lowStockCount = products.filter(
    (p) => p.status === 'active' && Number(p.stock) < 5
  ).length;

  return (
    <div className="min-h-screen flex bg-slate-50 text-slate-800">
      <Sidebar
        userRole={userRole}
        activeMenu={safeMenuId}
        onSelectMenu={handleNavigate}
        isOpen={sidebarOpen}
        isCompact={isCompact}
        onClose={() => setSidebarOpen(false)}
        lowStockCount={lowStockCount}
        pendingVerifyCount={pendingStockIn.length}
      />

      <div className="flex-1 flex flex-col min-w-0">
        <TopHeader
          title={currentMenuObj.label}
          user={user}
          onToggleSidebar={() => setSidebarOpen((prev) => !prev)}
          onLogout={handleLogout}
          onRefresh={() => fetchInitData(false, true)}
          isRefreshing={loadingInit}
        />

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

        {initError && (
          <div className="mx-4 sm:mx-6 mt-4 p-4 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-sm flex flex-wrap items-center justify-between gap-3">
            <span>⚠️ {initError}</span>
            <button
              type="button"
              onClick={() => fetchInitData(false, true)}
              className="px-3 py-1.5 rounded-lg bg-amber-600 text-white text-xs font-semibold hover:bg-amber-700 transition"
            >
              ลองเชื่อมต่อใหม่
            </button>
          </div>
        )}

        <main className="flex-1 p-4 sm:p-6 max-w-7xl w-full mx-auto">
          {safeMenuId === 'home' && (
            <DashboardPage
              products={products}
              pendingStockIn={pendingStockIn}
              todaySales={todaySales}
              summary={summary}
              loading={loadingInit}
              onNavigate={handleNavigate}
              onRefreshInitData={syncAfterMutation}
              registerModalClose={registerModalClose}
              showToast={showToast}
            />
          )}

          {safeMenuId === 'products' && (
            <ProductsPage
              products={products}
              setProducts={setProducts}
              beginMutation={beginMutation}
              endMutation={endMutation}
              registerModalClose={registerModalClose}
              loading={loadingInit}
              onRefresh={syncAfterMutation}
              showToast={showToast}
            />
          )}

          {safeMenuId === 'stock-in' && (
            <StockInPage
              products={products}
              recentStockIn={recentStockIn}
              totalStockInCount={totalStockInCount}
              loading={loadingInit}
              onRefresh={syncAfterMutation}
              onNavigate={
                canAccessMenu(userRole, 'verify-stock') ? handleNavigate : null
              }
              showToast={showToast}
            />
          )}

          {safeMenuId === 'verify-stock' && (
            <VerifyStockPage
              pendingStockIn={pendingStockIn}
              setPendingStockIn={setPendingStockIn}
              setProducts={setProducts}
              beginMutation={beginMutation}
              endMutation={endMutation}
              registerModalClose={registerModalClose}
              recentStockIn={recentStockIn}
              loading={loadingInit}
              onRefresh={syncAfterMutation}
              showToast={showToast}
            />
          )}

          {safeMenuId === 'pos' && (
            <PosPage
              products={products}
              loading={loadingInit}
              onRefresh={syncAfterMutation}
              showToast={showToast}
            />
          )}

          {safeMenuId === 'sales-bills' && (
            <SalesBillsPage
              isAdmin={userRole === 'admin'}
              products={products}
              onRefreshInitData={syncAfterMutation}
              registerModalClose={registerModalClose}
              showToast={showToast}
            />
          )}

          {safeMenuId === 'stock-balance' && (
            <StockBalancePage
              products={products}
              loading={loadingInit}
              canStockIn={canAccessMenu(userRole, 'stock-in')}
              canVerifyStock={canAccessMenu(userRole, 'verify-stock')}
              onNavigate={handleNavigate}
            />
          )}

          {safeMenuId === 'stock-out' && (
            <StockOutPage
              products={products}
              recentStockOut={recentStockOut}
              totalStockOutCount={totalStockOutCount}
              loading={loadingInit}
              onRefresh={syncAfterMutation}
              showToast={showToast}
            />
          )}

          {safeMenuId === 'sales-report' && (
            <SalesReportPage
              isAdmin={userRole === 'admin'}
              products={products}
              onRefreshInitData={syncAfterMutation}
              registerModalClose={registerModalClose}
              showToast={showToast}
            />
          )}
        </main>
      </div>
    </div>
  );
}
