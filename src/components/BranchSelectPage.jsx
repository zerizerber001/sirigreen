import React from 'react';
import { Store, ArrowRight, LogOut, Leaf, MapPin } from 'lucide-react';

export default function BranchSelectPage({
  user,
  branches = [],
  onSelectBranch,
  onLogout,
}) {
  return (
    <div className="min-h-screen flex items-center justify-center bg-gradient-to-br from-emerald-50 via-slate-50 to-teal-100 px-4 py-10">
      <div className="w-full max-w-lg bg-white rounded-2xl shadow-xl border border-emerald-100 overflow-hidden">
        <div className="bg-gradient-to-r from-emerald-600 to-teal-600 px-8 py-6 text-white flex items-center justify-between">
          <div className="flex items-center gap-3.5">
            <div className="w-12 h-12 rounded-2xl bg-white/20 backdrop-blur-xs flex items-center justify-center">
              <Leaf className="w-7 h-7 text-white" />
            </div>
            <div>
              <h1 className="text-xl font-bold tracking-tight">เลือกสาขาที่เข้าทำงาน</h1>
              <p className="text-emerald-100 text-xs mt-0.5">
                สวัสดีคุณ {user?.name || user?.username} ({user?.role})
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onLogout}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/15 hover:bg-white/25 text-white text-xs font-semibold transition"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>ออกจากระบบ</span>
          </button>
        </div>

        <div className="p-6 sm:p-8 space-y-4">
          <p className="text-sm text-slate-600">
            บัญชีของคุณได้รับสิทธิ์ให้ทำงานได้{' '}
            <strong className="text-emerald-700">{branches.length} สาขา</strong>{' '}
            กรุณาเลือกสาขาที่ต้องการเข้าจัดการในขณะนี้ (สามารถสลับสาขาได้ที่แถบด้านบนตลอดเวลา)
          </p>

          {branches.length === 0 ? (
            <div className="rounded-xl bg-amber-50 border border-amber-200 p-5 text-center text-sm text-amber-900">
              ยังไม่มีสาขาที่ผูกกับบัญชีของคุณ กรุณาติดต่อผู้ดูแลระบบ (Admin)
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3 max-h-[380px] overflow-y-auto pr-1">
              {branches.map((br) => (
                <button
                  key={br.branch_id}
                  type="button"
                  onClick={() => onSelectBranch(br)}
                  className="group w-full text-left p-4 rounded-2xl border border-slate-200 hover:border-emerald-500 hover:bg-emerald-50/50 hover:shadow-sm transition flex items-center justify-between gap-4"
                >
                  <div className="flex items-center gap-3.5 min-w-0">
                    <div className="w-11 h-11 rounded-xl bg-emerald-100 text-emerald-700 group-hover:bg-emerald-600 group-hover:text-white transition flex items-center justify-center shrink-0">
                      <Store className="w-5 h-5" />
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-xs font-bold px-2 py-0.5 rounded-md bg-slate-100 text-slate-600">
                          {br.branch_id}
                        </span>
                        <span className="font-bold text-slate-800 truncate">
                          {br.name}
                        </span>
                      </div>
                      {br.note && (
                        <div className="text-xs text-slate-500 mt-1 flex items-center gap-1 truncate">
                          <MapPin className="w-3 h-3 shrink-0 text-slate-400" />
                          <span className="truncate">{br.note}</span>
                        </div>
                      )}
                    </div>
                  </div>

                  <ArrowRight className="w-5 h-5 text-slate-400 group-hover:text-emerald-600 group-hover:translate-x-0.5 transition shrink-0" />
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
