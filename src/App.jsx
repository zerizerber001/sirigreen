import React, { useState, useEffect, useCallback, useRef } from 'react';
import { CheckCircle2, AlertTriangle, X, Loader2 } from 'lucide-react';
import {
  api,
  getStoredSession,
  saveStoredBranches,
  saveStoredActiveBranch,
  clearStoredSession,
  setUnauthorizedHandler,
} from './services/api';
import LoginPage from './components/LoginPage';
import BranchSelectPage from './components/BranchSelectPage';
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
import StockCountSalePage from './pages/StockCountSalePage';
import SalesBillsPage from './pages/SalesBillsPage';
import StockBalancePage from './pages/StockBalancePage';
import StockOutPage from './pages/StockOutPage';
import SalesReportPage from './pages/SalesReportPage';
import BranchManagementPage from './pages/BranchManagementPage';

function getInitialMenuFromHashOrRole(userObj) {
  if (!userObj) return 'home';
  const hashMenu = (window.location.hash || '').replace(/^#/, '').trim();
  if (hashMenu && canAccessMenu(userObj.role, hashMenu)) {
    return hashMenu;
  }
  return getDefaultMenuForRole(userObj.role);
}

function checkIsCompactViewport() {
  if (typeof window === 'undefined') return false;
  const isPhoneLandscape =
    window.innerHeight < 560 && window.innerWidth > window.innerHeight;
  return window.innerWidth < 1024 || isPhoneLandscape;
}

const EMPTY_SUMMARY = {
  todaySalesAmount: 0,
  todayDiscountAmount: 0,
  todayBillsCount: 0,
  todayRowsCount: 0,
  todayItemsQty: 0,
  totalProducts: 0,
  lowStockCount: 0,
  pendingStockInCount: 0,
};

export default function App() {
  const initialSession = getStoredSession();

  const [user, setUser] = useState(() => initialSession?.user || null);
  const [branches, setBranches] = useState(
    () => initialSession?.branches || []
  );
  const [activeBranch, setActiveBranch] = useState(
    () => initialSession?.activeBranch || null
  );
  const [loadingBranches, setLoadingBranches] = useState(false);

  const [loginNotice, setLoginNotice] = useState('');
  const [activeMenu, setActiveMenu] = useState(() =>
    getInitialMenuFromHashOrRole(initialSession?.user)
  );
  const [isCompact, setIsCompact] = useState(() => checkIsCompactViewport());
  const [sidebarOpen, setSidebarOpen] = useState(
    () => !checkIsCompactViewport()
  );

  // ข้อมูลหลักของสาขาที่กำลังทำงาน
  const [products, setProducts] = useState([]);
  const [pendingStockIn, setPendingStockIn] = useState([]);
  const [recentStockIn, setRecentStockIn] = useState([]);
  const [totalStockInCount, setTotalStockInCount] = useState(0);
  const [recentStockOut, setRecentStockOut] = useState([]);
  const [totalStockOutCount, setTotalStockOutCount] = useState(0);
  const [todaySales, setTodaySales] = useState([]);
  const [summary, setSummary] = useState(EMPTY_SUMMARY);
  const [loadingInit, setLoadingInit] = useState(false);
  const [initError, setInitError] = useState('');

  const inFlightMutationsRef = useRef(0);
  const skipNextInitFetchRef = useRef(false);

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

  const [toast, setToast] = useState(null);

  const showToast = useCallback((message, type = 'success') => {
    setToast({ message, type, id: Date.now() });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 3500);
    return () => clearTimeout(timer);
  }, [toast]);

  const resetBranchDataState = useCallback(() => {
    setProducts([]);
    setPendingStockIn([]);
    setRecentStockIn([]);
    setTotalStockInCount(0);
    setRecentStockOut([]);
    setTotalStockOutCount(0);
    setTodaySales([]);
    setSummary(EMPTY_SUMMARY);
    setInitError('');
  }, []);

  useEffect(() => {
    setUnauthorizedHandler((msg) => {
      setUser(null);
      setBranches([]);
      setActiveBranch(null);
      resetBranchDataState();
      setLoginNotice(msg || 'เซสชันหมดอายุ กรุณาเข้าสู่ระบบใหม่อีกครั้ง');
    });
  }, [resetBranchDataState]);

  // History Guard ป้องกันกดปุ่มย้อนกลับบนมือถือแล้วหลุดออกจากแอป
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
      if (!curUser) {
        window.history.pushState({ sgLoginActive: true }, '', '#login');
        return;
      }

      const curMenu = activeMenuRef.current;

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
      if (st && st.sgActive && st.menu && canAccessMenu(curUser.role, st.menu)) {
        setActiveMenu(st.menu);
        return;
      }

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

  const handleBranchesChanged = useCallback(
    (nextAllowedBranches) => {
      if (!Array.isArray(nextAllowedBranches)) return;
      setBranches(nextAllowedBranches);
      saveStoredBranches(nextAllowedBranches);

      setActiveBranch((prev) => {
        if (!prev) {
          if (nextAllowedBranches.length === 1) {
            saveStoredActiveBranch(nextAllowedBranches[0]);
            return nextAllowedBranches[0];
          }
          return null;
        }
        const updatedMatch = nextAllowedBranches.find(
          (b) => b.branch_id === prev.branch_id
        );
        if (updatedMatch) {
          saveStoredActiveBranch(updatedMatch);
          return updatedMatch;
        }
        const fallback = nextAllowedBranches[0] || null;
        saveStoredActiveBranch(fallback);
        return fallback;
      });
    },
    []
  );

  // กรณีรีเฟรชหน้าแล้วไม่มีรายการสาขาใน sessionStorage ให้ดึงรายการสาขาที่ได้รับอนุญาตใหม่
  useEffect(() => {
    if (!user || branches.length > 0) return;
    let cancelled = false;
    setLoadingBranches(true);
    api
      .getMyBranches()
      .then((res) => {
        if (cancelled) return;
        if (res && res.success && Array.isArray(res.branches)) {
          handleBranchesChanged(res.branches);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setLoadingBranches(false);
      });
    return () => {
      cancelled = true;
    };
  }, [user, branches.length, handleBranchesChanged]);

  const applyInitPayload = useCallback(
    (res) => {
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
      if (Array.isArray(res.branches) && res.branches.length > 0) {
        handleBranchesChanged(res.branches);
      }
    },
    [handleBranchesChanged]
  );

  const fetchInitData = useCallback(
    async (silent = false, forceSchemaCheck = false, targetBranchId) => {
      const bid = targetBranchId || activeBranch?.branch_id;
      if (!bid) return;

      if (!silent) setLoadingInit(true);
      setInitError('');
      try {
        const res = await api.getInitData(forceSchemaCheck, bid);
        if (res && res.success) {
          applyInitPayload(res);
        } else {
          setInitError(res?.message || 'ไม่สามารถดึงข้อมูลสาขาได้');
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
    [activeBranch?.branch_id, applyInitPayload]
  );

  const syncAfterMutation = useCallback(
    async (piggybackedInitData) => {
      if (inFlightMutationsRef.current > 0) return;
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
    if (user && activeBranch?.branch_id) {
      if (skipNextInitFetchRef.current) {
        skipNextInitFetchRef.current = false;
        return;
      }
      fetchInitData(false, false, activeBranch.branch_id);
    }
  }, [user, activeBranch?.branch_id, fetchInitData]);

  const handleLoginSuccess = (
    loggedInUser,
    allowedBranches = [],
    autoBranch = null,
    preloadedInitData = null
  ) => {
    const startMenu = getDefaultMenuForRole(loggedInUser.role);
    setLoginNotice('');
    setBranches(allowedBranches);

    if (autoBranch && preloadedInitData && preloadedInitData.success) {
      applyInitPayload(preloadedInitData);
      skipNextInitFetchRef.current = true;
    } else {
      resetBranchDataState();
    }

    setActiveBranch(autoBranch);
    activeMenuRef.current = startMenu;
    setActiveMenu(startMenu);
    setUser(loggedInUser);
  };

  const handleSelectOrSwitchBranch = (nextBranch) => {
    if (!nextBranch) return;
    if (activeBranch?.branch_id === nextBranch.branch_id) return;

    resetBranchDataState();
    saveStoredActiveBranch(nextBranch);
    setActiveBranch(nextBranch);
    showToast(`เข้าทำงานที่ "${nextBranch.name}" (${nextBranch.branch_id})`);
  };

  const handleLogout = () => {
    clearStoredSession();
    modalCloseHandlerRef.current = null;
    setUser(null);
    setBranches([]);
    setActiveBranch(null);
    resetBranchDataState();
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

  if (loadingBranches && !activeBranch) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center bg-slate-50 text-slate-500 gap-3">
        <Loader2 className="w-8 h-8 animate-spin text-emerald-600" />
        <span className="text-sm font-medium">กำลังตรวจสอบสิทธิ์สาขา...</span>
      </div>
    );
  }

  // หากผู้ใช้มีหลายสาขาและยังไม่ได้เลือกสาขา ให้แสดงหน้าเลือกสาขาก่อนเข้าทำงาน
  if (!activeBranch) {
    return (
      <BranchSelectPage
        user={user}
        branches={branches}
        onSelectBranch={handleSelectOrSwitchBranch}
        onLogout={handleLogout}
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
          branches={branches}
          activeBranch={activeBranch}
          onSwitchBranch={handleSelectOrSwitchBranch}
          onToggleSidebar={() => setSidebarOpen((prev) => !prev)}
          onLogout={handleLogout}
          onRefresh={() => fetchInitData(false, true, activeBranch.branch_id)}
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
              onClick={() => fetchInitData(false, true, activeBranch.branch_id)}
              className="px-3 py-1.5 rounded-lg bg-amber-600 text-white text-xs font-semibold hover:bg-amber-700 transition"
            >
              ลองเชื่อมต่อใหม่
            </button>
          </div>
        )}

        {/* key={activeBranch.branch_id} รีเซ็ตตะกร้าและข้อมูลหน้าย่อยทันทีเมื่อสลับสาขา */}
        <main
          key={activeBranch.branch_id}
          className="flex-1 p-4 sm:p-6 max-w-7xl w-full mx-auto"
        >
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
              isAdmin={userRole === 'admin'}
              branches={branches}
              activeBranch={activeBranch}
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

          {safeMenuId === 'stock-count-sale' && (
            <StockCountSalePage
              products={products}
              loading={loadingInit}
              onRefresh={syncAfterMutation}
              registerModalClose={registerModalClose}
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

          {safeMenuId === 'branch-management' && (
            <BranchManagementPage
              currentUser={user}
              onBranchesChanged={handleBranchesChanged}
              registerModalClose={registerModalClose}
              showToast={showToast}
            />
          )}
        </main>
      </div>
    </div>
  );
}
