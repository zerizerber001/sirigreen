import React from 'react';
import {
  Menu,
  LogOut,
  RefreshCw,
  ShieldCheck,
  UserCheck,
  Package,
} from 'lucide-react';
import { normalizeRole } from './Sidebar';

export default function TopHeader({
  title,
  user,
  onToggleSidebar,
  onLogout,
  onRefresh,
  isRefreshing,
}) {
  const role = normalizeRole(user?.role);

  const roleStyle =
    role === 'admin'
      ? {
          badge: 'bg-emerald-100 text-emerald-800 border border-emerald-200',
          icon: ShieldCheck,
        }
      : role === 'pack'
      ? {
          badge: 'bg-amber-100 text-amber-900 border border-amber-200',
          icon: Package,
        }
      : {
          badge: 'bg-sky-100 text-sky-800 border border-sky-200',
          icon: UserCheck,
        };

  const RoleIcon = roleStyle.icon;

  return (
    <header className="sticky top-0 z-30 h-16 bg-white/95 backdrop-blur border-b border-slate-200 px-4 sm:px-6 flex items-center justify-between gap-3">
      {/* ด้านซ้าย: ปุ่ม Hamburger (แสดงทุกขนาดหน้าจอ) + ชื่อเมนูที่เปิดอยู่ */}
      <div className="flex items-center gap-3 min-w-0">
        <button
          type="button"
          onClick={onToggleSidebar}
          aria-label="เปิดหรือซ่อนแถบเมนู"
          title="เปิด/ซ่อนแถบเมนูด้านซ้าย"
          className="p-2 rounded-xl border border-slate-200 text-slate-600 hover:bg-emerald-50 hover:text-emerald-700 hover:border-emerald-200 active:scale-95 transition"
        >
          <Menu className="w-5 h-5" />
        </button>

        <h1 className="text-base sm:text-lg font-bold text-slate-800 truncate">
          {title}
        </h1>
      </div>

      {/* ด้านขวา: ปุ่มรีเฟรช + ชื่อผู้ใช้ (name) + ป้ายตำแหน่ง (role) + ปุ่มออกจากระบบ */}
      <div className="flex items-center gap-2.5 sm:gap-3.5 shrink-0">
        <button
          type="button"
          onClick={onRefresh}
          disabled={isRefreshing}
          title="ซิงค์ข้อมูลล่าสุดจาก Google Sheets"
          className="p-2 rounded-xl border border-slate-200 text-slate-600 hover:bg-emerald-50 hover:text-emerald-700 hover:border-emerald-200 transition disabled:opacity-50"
        >
          <RefreshCw
            className={`w-4 h-4 ${
              isRefreshing ? 'animate-spin text-emerald-600' : ''
            }`}
          />
        </button>

        <div className="flex items-center gap-2.5 pl-1">
          <div className="text-right leading-tight">
            <div className="text-sm font-semibold text-slate-800 max-w-[130px] sm:max-w-[200px] truncate">
              {user?.name || user?.username || 'ผู้ใช้งาน'}
            </div>
            <div className="mt-0.5 flex justify-end">
              <span
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold ${roleStyle.badge}`}
              >
                <RoleIcon className="w-3 h-3" />
                {role}
              </span>
            </div>
          </div>
        </div>

        <button
          type="button"
          onClick={onLogout}
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-red-50 hover:bg-red-100 text-red-600 border border-red-200/80 text-xs sm:text-sm font-semibold transition"
        >
          <LogOut className="w-4 h-4" />
          <span className="hidden sm:inline">ออกจากระบบ</span>
        </button>
      </div>
    </header>
  );
}
