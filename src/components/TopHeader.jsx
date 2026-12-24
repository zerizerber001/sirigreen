import React from 'react';
import {
  Menu,
  LogOut,
  RefreshCw,
  ShieldCheck,
  UserCheck,
  Package,
  Store,
} from 'lucide-react';
import { normalizeRole } from './Sidebar';

export default function TopHeader({
  title,
  user,
  branches = [],
  activeBranch,
  onSwitchBranch,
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
    <header className="sticky top-0 z-30 h-16 bg-white/95 backdrop-blur border-b border-slate-200 px-3 sm:px-6 flex items-center justify-between gap-2 sm:gap-3">
      {/* ด้านซ้าย: ปุ่ม Hamburger (ทุกขนาดจอ) + ชื่อเมนูที่เปิดอยู่ */}
      <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
        <button
          type="button"
          onClick={onToggleSidebar}
          aria-label="เปิดหรือซ่อนแถบเมนู"
          title="เปิด/ซ่อนแถบเมนูด้านซ้าย"
          className="p-2 rounded-xl border border-slate-200 text-slate-600 hover:bg-emerald-50 hover:text-emerald-700 hover:border-emerald-200 active:scale-95 transition shrink-0"
        >
          <Menu className="w-5 h-5" />
        </button>

        <h1 className="text-sm sm:text-lg font-bold text-slate-800 truncate">
          {title}
        </h1>
      </div>

      {/* ด้านขวา: ตัวเลือกสาขาที่ทำงาน + ปุ่มรีเฟรช + ชื่อผู้ใช้/ตำแหน่ง + ออกจากระบบ */}
      <div className="flex items-center gap-2 sm:gap-3 shrink-0">
        {/* แสดงสาขาปัจจุบัน หรือ Dropdown สลับสาขาเมื่อมีสิทธิ์หลายสาขา */}
        {activeBranch && (
          <div className="flex items-center">
            {branches.length > 1 ? (
              <div className="relative flex items-center">
                <Store className="w-4 h-4 text-emerald-600 absolute left-2.5 pointer-events-none" />
                <select
                  value={activeBranch.branch_id}
                  disabled={isRefreshing}
                  onChange={(e) => {
                    const next = branches.find(
                      (b) => b.branch_id === e.target.value
                    );
                    if (next) onSwitchBranch?.(next);
                  }}
                  title="สลับสาขาที่ทำงาน"
                  className="pl-8 pr-7 py-1.5 rounded-xl bg-emerald-50 hover:bg-emerald-100/80 border border-emerald-300 text-emerald-900 text-xs sm:text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-emerald-500 max-w-[145px] sm:max-w-[210px] truncate cursor-pointer transition"
                >
                  {branches.map((br) => (
                    <option key={br.branch_id} value={br.branch_id}>
                      {br.name} ({br.branch_id})
                    </option>
                  ))}
                </select>
              </div>
            ) : (
              <div
                title={`กำลังทำงานที่ ${activeBranch.name} (${activeBranch.branch_id})`}
                className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-semibold max-w-[135px] sm:max-w-[200px]"
              >
                <Store className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                <span className="truncate">{activeBranch.name}</span>
              </div>
            )}
          </div>
        )}

        <button
          type="button"
          onClick={onRefresh}
          disabled={isRefreshing}
          title="ซิงค์ข้อมูลสาขานี้จาก Google Sheets"
          className="p-2 rounded-xl border border-slate-200 text-slate-600 hover:bg-emerald-50 hover:text-emerald-700 hover:border-emerald-200 transition disabled:opacity-50"
        >
          <RefreshCw
            className={`w-4 h-4 ${
              isRefreshing ? 'animate-spin text-emerald-600' : ''
            }`}
          />
        </button>

        <div className="hidden xs:flex sm:flex items-center gap-2 pl-0.5">
          <div className="text-right leading-tight">
            <div className="text-xs sm:text-sm font-semibold text-slate-800 max-w-[100px] sm:max-w-[170px] truncate">
              {user?.name || user?.username || 'ผู้ใช้งาน'}
            </div>
            <div className="mt-0.5 flex justify-end">
              <span
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] sm:text-[11px] font-semibold ${roleStyle.badge}`}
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
          title="ออกจากระบบ"
          className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-2 rounded-xl bg-red-50 hover:bg-red-100 text-red-600 border border-red-200/80 text-xs sm:text-sm font-semibold transition"
        >
          <LogOut className="w-4 h-4" />
          <span className="hidden lg:inline">ออกจากระบบ</span>
        </button>
      </div>
    </header>
  );
}
