import React from 'react';
import {
  Home,
  Package,
  PackagePlus,
  ClipboardCheck,
  ShoppingCart,
  ClipboardList,
  Receipt,
  Boxes,
  PackageMinus,
  FileSpreadsheet,
  Store,
  Leaf,
  X,
} from 'lucide-react';

export function normalizeRole(rawRole) {
  const r = String(rawRole || '').trim().toLowerCase();
  if (r === 'admin') return 'admin';
  if (r === 'pack') return 'pack';
  if (r === 'sale' || r === 'seller') return 'sale';
  return 'sale';
}

export const MENU_ITEMS = [
  {
    id: 'home',
    label: '1. หน้าแรก',
    icon: Home,
    roles: ['admin'],
  },
  {
    id: 'products',
    label: '2. จัดการสินค้า',
    icon: Package,
    roles: ['admin', 'pack'],
  },
  {
    id: 'stock-in',
    label: '3. รับเข้าสต็อค',
    icon: PackagePlus,
    roles: ['admin', 'pack'],
  },
  {
    id: 'verify-stock',
    label: '4. ตรวจสอบรับสต็อค',
    icon: ClipboardCheck,
    roles: ['admin', 'sale'],
  },
  {
    id: 'pos',
    label: '5. ขายสินค้า',
    icon: ShoppingCart,
    roles: ['admin', 'sale'],
  },
  {
    id: 'stock-count-sale',
    label: '6. ขายแบบตัดสต็อค',
    icon: ClipboardList,
    roles: ['admin', 'sale'],
  },
  {
    id: 'sales-bills',
    label: '7. ประวัติบิลขาย',
    icon: Receipt,
    roles: ['admin', 'sale'],
  },
  {
    id: 'stock-balance',
    label: '8. จำนวนสต็อคคงเหลือ',
    icon: Boxes,
    roles: ['admin', 'sale', 'pack'],
  },
  {
    id: 'stock-out',
    label: '9. ตัดสต็อก',
    icon: PackageMinus,
    roles: ['admin'],
  },
  {
    id: 'sales-report',
    label: '10. รายงานการขาย',
    icon: FileSpreadsheet,
    roles: ['admin'],
  },
  {
    id: 'branch-management',
    label: '11. จัดการสาขาและผู้ใช้',
    icon: Store,
    roles: ['admin'],
  },
];

export function getVisibleMenus(role) {
  const norm = normalizeRole(role);
  return MENU_ITEMS.filter((item) => item.roles.includes(norm));
}

export function canAccessMenu(role, menuId) {
  const norm = normalizeRole(role);
  const found = MENU_ITEMS.find((item) => item.id === menuId);
  return Boolean(found && found.roles.includes(norm));
}

export function getDefaultMenuForRole(role) {
  const visible = getVisibleMenus(role);
  return visible.length > 0 ? visible[0].id : 'stock-balance';
}

export default function Sidebar({
  userRole,
  activeMenu,
  onSelectMenu,
  isOpen,
  isCompact,
  onClose,
  lowStockCount = 0,
  pendingVerifyCount = 0,
}) {
  const visibleMenus = getVisibleMenus(userRole);

  return (
    <>
      {/* ฉากหลังมืดเมื่อเปิด Sidebar ในโหมดจอกะทัดรัด (มือถือแนวตั้ง / มือถือแนวนอน / แท็บเล็ตเล็ก) */}
      {isCompact && isOpen && (
        <div
          onClick={onClose}
          className="fixed inset-0 bg-slate-900/50 backdrop-blur-xs z-40 transition-opacity"
        />
      )}

      <aside
        className={
          isCompact
            ? `fixed top-0 left-0 z-50 h-[100dvh] w-64 bg-emerald-950 text-emerald-50 flex flex-col shrink-0 transition-transform duration-200 ease-in-out ${
                isOpen ? 'translate-x-0 shadow-2xl' : '-translate-x-full'
              }`
            : `sticky top-0 z-40 h-screen bg-emerald-950 text-emerald-50 flex flex-col shrink-0 transition-all duration-200 ease-in-out overflow-hidden ${
                isOpen ? 'w-64' : 'w-0'
              }`
        }
      >
        <div className="w-64 h-full flex flex-col">
          {/* โลโก้ร้านด้านบน */}
          <div className="h-16 px-5 flex items-center justify-between border-b border-emerald-800/70 shrink-0">
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-xl bg-emerald-500 flex items-center justify-center shadow-sm">
                <Leaf className="w-5 h-5 text-white" />
              </div>
              <div>
                <div className="font-bold text-lg leading-tight text-white tracking-wide">
                  Sirigreen
                </div>
                <div className="text-[11px] text-emerald-300/90">
                  Stock & POS System
                </div>
              </div>
            </div>

            {isCompact && (
              <button
                type="button"
                onClick={onClose}
                aria-label="ปิดเมนู"
                className="p-1.5 rounded-lg text-emerald-200 hover:bg-emerald-800/60 hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            )}
          </div>

          {/* รายการเมนูตามสิทธิ์ Role */}
          <nav className="flex-1 px-3 py-3 space-y-1 overflow-y-auto">
            {visibleMenus.map((item) => {
              const Icon = item.icon;
              const isActive = activeMenu === item.id;
              const showLowStockBadge =
                item.id === 'stock-balance' && lowStockCount > 0;
              const showPendingBadge =
                item.id === 'verify-stock' && pendingVerifyCount > 0;

              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    onSelectMenu(item.id);
                    if (isCompact) {
                      onClose();
                    }
                  }}
                  className={`w-full flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl text-sm transition ${
                    isActive
                      ? 'bg-emerald-600 text-white font-semibold shadow-md shadow-emerald-950/30'
                      : 'text-emerald-100/85 hover:bg-emerald-900/80 hover:text-white'
                  }`}
                >
                  <span className="flex items-center gap-3 truncate">
                    <Icon
                      className={`w-5 h-5 shrink-0 ${
                        isActive ? 'text-white' : 'text-emerald-300'
                      }`}
                    />
                    <span className="truncate">{item.label}</span>
                  </span>

                  {showPendingBadge && (
                    <span className="px-2 py-0.5 text-xs font-bold rounded-full bg-rose-500 text-white shadow-2xs">
                      {pendingVerifyCount}
                    </span>
                  )}

                  {showLowStockBadge && (
                    <span className="px-2 py-0.5 text-xs font-semibold rounded-full bg-amber-400 text-amber-950">
                      {lowStockCount}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>

          {/* ฟุตเตอร์ด้านล่าง Sidebar */}
          <div className="p-3.5 border-t border-emerald-900/80 text-xs text-emerald-300/70 text-center shrink-0">
            © {new Date().getFullYear()} Sirigreen Shop
          </div>
        </div>
      </aside>
    </>
  );
}
