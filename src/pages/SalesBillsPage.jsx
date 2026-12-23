import React, { useState, useEffect, useCallback } from 'react';
import {
  Receipt,
  Search,
  Calendar,
  Eye,
  Banknote,
  Tag,
  Edit3,
  Loader2,
} from 'lucide-react';
import { api } from '../services/api';
import Pagination from '../components/Pagination';
import BillDetailModal from '../components/BillDetailModal';

function formatLocalDate(dateObj) {
  const y = dateObj.getFullYear();
  const m = String(dateObj.getMonth() + 1).padStart(2, '0');
  const d = String(dateObj.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export default function SalesBillsPage({
  isAdmin = false,
  products = [],
  onRefreshInitData,
  registerModalClose,
  showToast,
}) {
  const todayStr = formatLocalDate(new Date());

  const [startDate, setStartDate] = useState(todayStr);
  const [endDate, setEndDate] = useState(todayStr);
  const [activePreset, setActivePreset] = useState('TODAY');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [searchInput, setSearchInput] = useState('');
  const [appliedSearch, setAppliedSearch] = useState('');

  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [bills, setBills] = useState([]);
  const [totalItems, setTotalItems] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [summary, setSummary] = useState({
    totalBills: 0,
    completedBills: 0,
    cancelledBills: 0,
    totalRevenue: 0,
    totalDiscount: 0,
  });
  const [loading, setLoading] = useState(false);

  // บิลที่เลือกเปิดดูรายละเอียด / แก้ไข
  const [selectedBill, setSelectedBill] = useState(null);

  const fetchBills = useCallback(
    async ({
      start = startDate,
      end = endDate,
      q = appliedSearch,
      st = statusFilter,
      p = page,
      ps = pageSize,
    } = {}) => {
      if (start && end && start > end) {
        showToast('วันที่เริ่มต้นต้องไม่มากกว่าวันที่สิ้นสุด', 'error');
        return;
      }

      setLoading(true);
      try {
        const res = await api.getSalesBills({
          startDate: start,
          endDate: end,
          search: q,
          statusFilter: st,
          page: p,
          pageSize: ps,
        });

        if (res && res.success) {
          setBills(Array.isArray(res.bills) ? res.bills : []);
          setPage(res.page || 1);
          setTotalItems(res.totalItems || 0);
          setTotalPages(res.totalPages || 1);
          if (res.summary) setSummary(res.summary);
        } else {
          showToast(res?.message || 'ไม่สามารถดึงรายการบิลขายได้', 'error');
        }
      } catch (err) {
        if (err?.code !== 'UNAUTHORIZED') {
          showToast(err?.message || 'เกิดข้อผิดพลาดในการเชื่อมต่อ', 'error');
        }
      } finally {
        setLoading(false);
      }
    },
    [startDate, endDate, appliedSearch, statusFilter, page, pageSize, showToast]
  );

  useEffect(() => {
    fetchBills({
      start: todayStr,
      end: todayStr,
      q: '',
      st: 'ALL',
      p: 1,
      ps: 10,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const applyPreset = (preset) => {
    const now = new Date();
    let end = formatLocalDate(now);
    let start = end;

    if (preset === '7DAYS') {
      const d = new Date(now);
      d.setDate(d.getDate() - 6);
      start = formatLocalDate(d);
    } else if (preset === 'MONTH') {
      start = formatLocalDate(new Date(now.getFullYear(), now.getMonth(), 1));
    } else if (preset === 'ALL') {
      start = '';
      end = '';
    }

    setActivePreset(preset);
    setStartDate(start);
    setEndDate(end);
    setPage(1);
    fetchBills({ start, end, p: 1 });
  };

  const handleSearchSubmit = (e) => {
    e.preventDefault();
    const q = searchInput.trim();
    setAppliedSearch(q);
    setPage(1);
    fetchBills({ start: startDate, end: endDate, q, st: statusFilter, p: 1 });
  };

  const handleStatusChange = (nextStatus) => {
    setStatusFilter(nextStatus);
    setPage(1);
    fetchBills({ st: nextStatus, p: 1 });
  };

  const handlePageChange = (nextPage) => {
    setPage(nextPage);
    fetchBills({ p: nextPage });
  };

  const handlePageSizeChange = (nextSize) => {
    setPageSize(nextSize);
    setPage(1);
    fetchBills({ p: 1, ps: nextSize });
  };

  const handleBillUpdated = async (piggybackedInitData) => {
    await onRefreshInitData?.(piggybackedInitData);
    await fetchBills({ p: page });
  };

  return (
    <div className="space-y-5">
      {/* การ์ดสรุปบิลตามช่วงที่เลือก */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white rounded-2xl p-5 border border-slate-200/80 shadow-xs flex items-center justify-between">
          <div>
            <p className="text-xs font-medium text-slate-500">จำนวนบิลขายสำเร็จ</p>
            <p className="text-2xl font-bold text-slate-800 mt-1">
              {Number(summary.completedBills || 0).toLocaleString('th-TH')} บิล
            </p>
            {summary.cancelledBills > 0 && (
              <p className="text-xs text-red-500 mt-0.5">
                ยกเลิก {summary.cancelledBills} บิล
              </p>
            )}
          </div>
          <div className="w-11 h-11 rounded-xl bg-sky-100 text-sky-700 flex items-center justify-center">
            <Receipt className="w-6 h-6" />
          </div>
        </div>

        <div className="bg-white rounded-2xl p-5 border border-slate-200/80 shadow-xs flex items-center justify-between">
          <div>
            <p className="text-xs font-medium text-slate-500">ยอดขายสุทธิรวม</p>
            <p className="text-2xl font-bold text-emerald-700 mt-1">
              ฿
              {Number(summary.totalRevenue || 0).toLocaleString('th-TH', {
                minimumFractionDigits: 0,
                maximumFractionDigits: 2,
              })}
            </p>
          </div>
          <div className="w-11 h-11 rounded-xl bg-emerald-100 text-emerald-700 flex items-center justify-center">
            <Banknote className="w-6 h-6" />
          </div>
        </div>

        <div className="bg-white rounded-2xl p-5 border border-slate-200/80 shadow-xs flex items-center justify-between">
          <div>
            <p className="text-xs font-medium text-slate-500">ส่วนลดรวมในบิล</p>
            <p
              className={`text-2xl font-bold mt-1 ${Number(summary.totalDiscount) > 0
                ? 'text-rose-600'
                : 'text-slate-800'
                }`}
            >
              {Number(summary.totalDiscount) > 0 ? '-' : ''}฿
              {Number(summary.totalDiscount || 0).toLocaleString('th-TH', {
                minimumFractionDigits: 0,
                maximumFractionDigits: 2,
              })}
            </p>
          </div>
          <div className="w-11 h-11 rounded-xl bg-rose-100 text-rose-600 flex items-center justify-center">
            <Tag className="w-6 h-6" />
          </div>
        </div>
      </div>

      {/* ตัวกรองช่วงเวลา สถานะบิล และค้นหา */}
      <div className="bg-white rounded-2xl p-4 sm:p-5 border border-slate-200/80 shadow-xs space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-semibold text-slate-500 mr-1">
              ช่วงเวลา:
            </span>
            {[
              { id: 'TODAY', label: 'วันนี้' },
              { id: '7DAYS', label: '7 วันล่าสุด' },
              { id: 'MONTH', label: 'เดือนนี้' },
              { id: 'ALL', label: 'ทั้งหมด' },
            ].map((btn) => (
              <button
                key={btn.id}
                type="button"
                onClick={() => applyPreset(btn.id)}
                className={`px-3.5 py-1.5 rounded-full text-xs font-semibold transition ${activePreset === btn.id
                  ? 'bg-emerald-600 text-white shadow-xs'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                  }`}
              >
                {btn.label}
              </button>
            ))}
          </div>

          <select
            value={statusFilter}
            onChange={(e) => handleStatusChange(e.target.value)}
            className="px-3 py-1.5 rounded-xl border border-slate-300 text-xs sm:text-sm bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
          >
            <option value="ALL">ทุกสถานะบิล</option>
            <option value="completed">เฉพาะบิลขายสำเร็จ</option>
            <option value="edited">เฉพาะบิลที่เคยแก้ไข</option>
            <option value="cancelled">เฉพาะบิลที่ยกเลิกแล้ว</option>
          </select>
        </div>

        <form
          onSubmit={handleSearchSubmit}
          className="grid grid-cols-1 sm:grid-cols-12 gap-3 items-end pt-2 border-t border-slate-100"
        >
          <div className="sm:col-span-3">
            <label className="block text-xs font-medium text-slate-600 mb-1">
              วันที่เริ่มต้น
            </label>
            <div className="relative">
              <Calendar className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="date"
                value={startDate}
                onChange={(e) => {
                  setStartDate(e.target.value);
                  setActivePreset('CUSTOM');
                }}
                className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
            </div>
          </div>

          <div className="sm:col-span-3">
            <label className="block text-xs font-medium text-slate-600 mb-1">
              วันที่สิ้นสุด
            </label>
            <div className="relative">
              <Calendar className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="date"
                value={endDate}
                onChange={(e) => {
                  setEndDate(e.target.value);
                  setActivePreset('CUSTOM');
                }}
                className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
            </div>
          </div>

          <div className="sm:col-span-4">
            <label className="block text-xs font-medium text-slate-600 mb-1">
              ค้นหาเลขบิล / สินค้า / ผู้ขาย
            </label>
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder="เช่น B2026..., แซนวิส, ชื่อผู้ขาย"
                className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
            </div>
          </div>

          <div className="sm:col-span-2">
            <button
              type="submit"
              disabled={loading}
              className="w-full inline-flex items-center justify-center gap-1.5 py-2 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold shadow-sm transition disabled:opacity-60"
            >
              {loading ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Search className="w-4 h-4" />
              )}
              <span>ค้นหา</span>
            </button>
          </div>
        </form>
      </div>

      {/* ตารางรายการบิล (โหลดทีละหน้าจาก Server) */}
      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-slate-50 text-slate-600 text-xs uppercase border-b border-slate-200/70">
              <tr>
                <th className="px-4 py-3.5 font-semibold">เลขที่บิล</th>
                <th className="px-4 py-3.5 font-semibold">วัน-เวลา</th>
                <th className="px-4 py-3.5 font-semibold">รายการสินค้าในบิล</th>
                <th className="px-4 py-3.5 font-semibold text-right">ส่วนลด</th>
                <th className="px-4 py-3.5 font-semibold text-right">ยอดสุทธิ</th>
                <th className="px-4 py-3.5 font-semibold">ผู้ขาย / ผู้แก้ไข</th>
                <th className="px-4 py-3.5 font-semibold text-center">สถานะ</th>
                <th className="px-4 py-3.5 font-semibold text-right">รายละเอียด</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan={8} className="px-4 py-12 text-center text-slate-400">
                    <span className="inline-flex items-center gap-2">
                      <Loader2 className="w-4 h-4 animate-spin text-emerald-600" />
                      กำลังดึงรายการบิลขาย...
                    </span>
                  </td>
                </tr>
              ) : bills.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-4 py-12 text-center text-slate-400">
                    ไม่พบรายการบิลขายตามเงื่อนไขที่เลือก
                  </td>
                </tr>
              ) : (
                bills.map((b) => {
                  const isCancelled = b.status === 'cancelled';
                  const previewItems = b.items
                    .map((it) => `${it.product_name} x${it.qty}`)
                    .join(', ');

                  return (
                    <tr
                      key={b.bill_id}
                      onClick={() => setSelectedBill(b)}
                      className={`cursor-pointer transition ${isCancelled
                        ? 'bg-red-50/30 text-slate-400 hover:bg-red-50/60'
                        : 'hover:bg-emerald-50/40'
                        }`}
                    >
                      <td className="px-4 py-3.5 font-mono text-xs font-bold text-emerald-800 whitespace-nowrap">
                        {b.bill_id}
                      </td>
                      <td className="px-4 py-3.5 whitespace-nowrap">
                        <div className="font-medium text-slate-700">{b.date}</div>
                        <div className="text-xs text-slate-400">{b.time}</div>
                      </td>
                      <td className="px-4 py-3.5 max-w-[260px]">
                        <div className="text-slate-800 font-medium truncate">
                          {previewItems}
                        </div>
                        <div className="text-xs text-slate-400">
                          {b.item_count} รายการ ({b.total_qty} ชิ้น)
                        </div>
                      </td>
                      <td className="px-4 py-3.5 text-right whitespace-nowrap">
                        {b.total_discount > 0 ? (
                          <span className="text-xs font-semibold text-rose-600">
                            -฿{Number(b.total_discount).toLocaleString('th-TH')}
                          </span>
                        ) : (
                          <span className="text-slate-300">-</span>
                        )}
                      </td>
                      <td
                        className={`px-4 py-3.5 text-right font-bold whitespace-nowrap ${isCancelled
                          ? 'text-slate-400 line-through'
                          : 'text-emerald-700'
                          }`}
                      >
                        ฿{Number(b.net_amount).toLocaleString('th-TH')}
                      </td>
                      <td className="px-4 py-3.5 whitespace-nowrap">
                        <div className="text-xs font-medium text-slate-700">
                          {b.seller}
                        </div>
                        {b.edited_by && (
                          <div className="text-[11px] text-amber-700 inline-flex items-center gap-1 mt-0.5">
                            <Edit3 className="w-3 h-3" />
                            แก้โดย: {b.edited_by}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3.5 text-center whitespace-nowrap">
                        <span
                          className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold ${isCancelled
                            ? 'bg-red-100 text-red-700'
                            : b.edited_by
                              ? 'bg-amber-100 text-amber-900'
                              : 'bg-emerald-100 text-emerald-800'
                            }`}
                        >
                          {isCancelled
                            ? 'ยกเลิกแล้ว'
                            : b.edited_by
                              ? 'แก้ไขแล้ว'
                              : 'ปกติ'}
                        </span>
                      </td>
                      <td
                        className="px-4 py-3.5 text-right whitespace-nowrap"
                        onClick={(e) => {
                          e.stopPropagation();
                          setSelectedBill(b);
                        }}
                      >
                        <button
                          type="button"
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl border border-slate-200 bg-white hover:border-emerald-400 hover:bg-emerald-50 text-slate-700 hover:text-emerald-800 text-xs font-semibold transition"
                        >
                          <Eye className="w-3.5 h-3.5" />
                          <span>{isAdmin && !isCancelled ? 'ดู / แก้ไข' : 'ดูบิล'}</span>
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        <Pagination
          page={page}
          totalPages={totalPages}
          totalItems={totalItems}
          pageSize={pageSize}
          onPageChange={handlePageChange}
          onPageSizeChange={handlePageSizeChange}
          loading={loading}
        />
      </div>

      {/* หน้าต่างแสดงรายละเอียดบิล / แก้ไขบิลโดย Admin */}
      {selectedBill && (
        <BillDetailModal
          bill={selectedBill}
          isAdmin={isAdmin}
          products={products}
          onClose={() => setSelectedBill(null)}
          onBillUpdated={handleBillUpdated}
          registerModalClose={registerModalClose}
          showToast={showToast}
        />
      )}
    </div>
  );
}
