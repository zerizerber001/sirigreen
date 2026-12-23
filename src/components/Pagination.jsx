import React from 'react';
import { ChevronLeft, ChevronRight, Loader2 } from 'lucide-react';

export default function Pagination({
  page = 1,
  totalPages = 1,
  totalItems = 0,
  pageSize = 10,
  pageSizeOptions = [10, 20, 50, 100],
  onPageChange,
  onPageSizeChange,
  loading = false,
}) {
  if (totalItems <= 0) return null;

  const safeTotalPages = Math.max(1, totalPages);
  const safePage = Math.min(Math.max(1, page), safeTotalPages);
  const startItem = (safePage - 1) * pageSize + 1;
  const endItem = Math.min(totalItems, safePage * pageSize);

  // สร้างปุ่มเลขหน้าแบบย่อ (เช่น 1 ... 4 5 6 ... 12)
  const buildPageNumbers = () => {
    const pages = [];
    if (safeTotalPages <= 7) {
      for (let i = 1; i <= safeTotalPages; i++) pages.push(i);
      return pages;
    }
    pages.push(1);
    if (safePage > 3) pages.push('...');
    const start = Math.max(2, safePage - 1);
    const end = Math.min(safeTotalPages - 1, safePage + 1);
    for (let i = start; i <= end; i++) pages.push(i);
    if (safePage < safeTotalPages - 2) pages.push('...');
    pages.push(safeTotalPages);
    return pages;
  };

  const pageNumbers = buildPageNumbers();

  return (
    <div className="px-4 sm:px-5 py-3.5 bg-slate-50/70 border-t border-slate-200/80 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-slate-600">
      <div className="flex flex-wrap items-center gap-3">
        <span>
          แสดง <strong className="text-slate-800">{startItem.toLocaleString('th-TH')}</strong>–
          <strong className="text-slate-800">{endItem.toLocaleString('th-TH')}</strong> จากทั้งหมด{' '}
          <strong className="text-slate-800">{totalItems.toLocaleString('th-TH')}</strong> รายการ
        </span>

        {onPageSizeChange && (
          <div className="inline-flex items-center gap-1.5">
            <span className="text-slate-500">ต่อหน้า:</span>
            <select
              value={pageSize}
              disabled={loading}
              onChange={(e) => onPageSizeChange(Number(e.target.value))}
              className="px-2 py-1 rounded-lg border border-slate-300 bg-white text-slate-700 font-medium focus:outline-none focus:ring-2 focus:ring-emerald-500"
            >
              {pageSizeOptions.map((opt) => (
                <option key={opt} value={opt}>
                  {opt}
                </option>
              ))}
            </select>
          </div>
        )}

        {loading && (
          <span className="inline-flex items-center gap-1 text-emerald-700 font-medium">
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
            กำลังโหลดหน้า...
          </span>
        )}
      </div>

      {safeTotalPages > 1 && (
        <div className="inline-flex items-center gap-1">
          <button
            type="button"
            disabled={safePage <= 1 || loading}
            onClick={() => onPageChange(safePage - 1)}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-slate-700 hover:bg-slate-100 disabled:opacity-40 disabled:cursor-not-allowed transition"
          >
            <ChevronLeft className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">ก่อนหน้า</span>
          </button>

          {pageNumbers.map((num, idx) =>
            num === '...' ? (
              <span key={`dots-${idx}`} className="px-1.5 text-slate-400">
                ...
              </span>
            ) : (
              <button
                key={num}
                type="button"
                disabled={loading}
                onClick={() => onPageChange(num)}
                className={`min-w-[30px] h-7 px-2 rounded-lg font-semibold transition ${
                  num === safePage
                    ? 'bg-emerald-600 text-white shadow-2xs'
                    : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-100'
                }`}
              >
                {num}
              </button>
            )
          )}

          <button
            type="button"
            disabled={safePage >= safeTotalPages || loading}
            onClick={() => onPageChange(safePage + 1)}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-slate-700 hover:bg-slate-100 disabled:opacity-40 disabled:cursor-not-allowed transition"
          >
            <span className="hidden sm:inline">ถัดไป</span>
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
        </div>
      )}
    </div>
  );
}
