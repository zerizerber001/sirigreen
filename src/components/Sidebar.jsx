import React from 'react';
import {
  Home,
  Package,
  PackagePlus,
  ClipboardCheck,
  ShoppingCart,
  Boxes,
  FileSpreadsheet,
  Leaf,
  X,
} from 'lucide-react';

export const MENU_ITEMS = [
  { id: 'home', label: '1. หน้าแรก', icon: Home },
  { id: 'products', label: '2. จัดการสินค้า', icon: Package },
  { id: 'stock-in', label: '3. รับเข้าสต็อค', icon: PackagePlus },
  { id: 'verify-stock', label: '4. ตรวจสอบรับสต็อค', icon: ClipboardCheck },
  { id: 'pos', label: '5. ขายสินค้า', icon: ShoppingCart },
  { id: 'stock-balance', label: '6. จำนวนสต็อคคงเหลือ', icon: Boxes },
  { id: 'sales-report', label: '7. รายงานการขาย', icon: FileSpreadsheet },
];

export default function Sidebar({
  activeMenu,
  onSelectMenu,
  isOpen,
  onClose,
  lowStockCount = 0,
  pendingVerifyCount = 0,
}) {
  return (
    <>
      {/* ฉากหลังมืดเมื่อเปิด Sidebar บนมือถือ */}
      {isOpen && (
        <div
          onClick={onClose}
          className="fixed inset-0 bg-slate-900/50 backdrop-blur-xs z-40 md:hidden transition-opacity"
        />
      )}

      <aside
        className={`fixed md:sticky top-0 left-0 z-50 h-screen w-64 bg-emerald-950 text-emerald-50 flex flex-col shrink-0 transition-transform duration-200 ease-in-out ${
          isOpen ? 'translate-x-0' : '-translate-x-full md:translate-x-0'
        }`}
      >
        {/* โลโก้ร้านด้านบน */}
        <div className="h-16 px-5 flex items-center justify-between border-b border-emerald-800/70">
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

          <button
            type="button"
            onClick={onClose}
            aria-label="ปิดเมนู"
            className="md:hidden p-1.5 rounded-lg text-emerald-200 hover:bg-emerald-800/60 hover:text-white"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* รายการเมนูทั้ง 7 หน้า */}
        <nav className="flex-1 px-3 py-4 space-y-1.5 overflow-y-auto">
          {MENU_ITEMS.map((item) => {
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
                  onClose();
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
        <div className="p-4 border-t border-emerald-900/80 text-xs text-emerald-300/70 text-center">
          © {new Date().getFullYear()} Sirigreen Shop
        </div>
      </aside>
    </>
  );
}
