import React, { useState, useEffect, useCallback } from 'react';
import {
  Calendar,
  Download,
  Search,
  Banknote,
  Receipt,
  ShoppingBag,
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

export default function SalesReportPage({
  isAdmin = true,
  products = [],
  onRefreshInitData,
  registerModalClose,
  showToast,
}) {
  const todayStr = formatLocalDate(new Date());

  const [startDate, setStartDate] = useState(todayStr);
  const [endDate, setEndDate] = useState(todayStr);
  const [activePreset, setActivePreset] = useState('TODAY');
  const [sales, setSales] = useState([]);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [totalItems, setTotalItems] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [summary, setSummary] = useState({
    totalRevenue: 0,
    totalDiscount: 0,
    totalGross: 0,
    totalQty: 0,
    totalBills: 0,
    totalRows: 0,
  });
  const [loading, setLoading] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [selectedBillId, setSelectedBillId] = useState(null);

  const fetchReport = useCallback(
    async (start, end, targetPage = 1, targetPageSize = pageSize) => {
      if (!start || !end) {
        showToast('กรุณาเลือกวันที่เริ่มต้นและวันที่สิ้นสุด', 'error');
        return;
      }
      if (start > end) {
        showToast('วันที่เริ่มต้นต้องไม่มากกว่าวันที่สิ้นสุด', 'error');
        return;
      }

      setLoading(true);
      try {
        const res = await api.getSalesReport(start, end, {
          page: targetPage,
          pageSize: targetPageSize,
        });
        if (res && res.success) {
          setSales(Array.isArray(res.sales) ? res.sales : []);
          setPage(res.page || 1);
          setTotalItems(res.totalItems ?? (res.sales?.length || 0));
          setTotalPages(res.totalPages || 1);
          if (res.summary) setSummary(res.summary);
        } else {
          showToast(res?.message || 'ไม่สามารถดึงรายงานการขายได้', 'error');
        }
      } catch (err) {
        if (err?.code !== 'UNAUTHORIZED') {
          showToast(err?.message || 'เกิดข้อผิดพลาดในการเชื่อมต่อ', 'error');
        }
      } finally {
        setLoading(false);
      }
    },
    [pageSize, showToast]
  );

  useEffect(() => {
    fetchReport(todayStr, todayStr, 1, 10);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const applyPreset = (preset) => {
    const now = new Date();
    const end = formatLocalDate(now);
    let start = end;

    if (preset === '7DAYS') {
      const d = new Date(now);
      d.setDate(d.getDate() - 6);
      start = formatLocalDate(d);
    } else if (preset === 'MONTH') {
      const firstOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);
      start = formatLocalDate(firstOfMonth);
    }

    setActivePreset(preset);
    setStartDate(start);
    setEndDate(end);
    setPage(1);
    fetchReport(start, end, 1, pageSize);
  };

  const handleManualSearch = (e) => {
    e.preventDefault();
    setActivePreset('CUSTOM');
    setPage(1);
    fetchReport(startDate, endDate, 1, pageSize);
  };

  const handlePageChange = (nextPage) => {
    setPage(nextPage);
    fetchReport(startDate, endDate, nextPage, pageSize);
  };

  const handlePageSizeChange = (nextSize) => {
    setPageSize(nextSize);
    setPage(1);
    fetchReport(startDate, endDate, 1, nextSize);
  };

  // ดึงข้อมูลครบทุกหน้าในช่วงวันที่เพื่อส่งออกเป็นไฟล์ CSV
  const handleExportCsv = async () => {
    if (totalItems === 0) {
      showToast('ไม่มีข้อมูลรายการขายสำหรับ Export', 'error');
      return;
    }

    setExporting(true);
    try {
      const res = await api.getSalesReport(startDate, endDate, {
        exportAll: true,
      });
      const allRows = Array.isArray(res?.sales) ? res.sales : sales;
      if (allRows.length === 0) {
        showToast('ไม่มีข้อมูลรายการขายสำหรับ Export', 'error');
        return;
      }

      const headers = [
        'เลขที่บิล (bill_id)',
        'วันที่ (date)',
        'เวลา (time)',
        'รหัสสินค้า (product_id)',
        'ชื่อสินค้า (product_name)',
        'ประเภท (type)',
        'จำนวน (qty)',
        'ราคาต่อหน่วย (unit_price)',
        'ส่วนลด (discount)',
        'ยอดสุทธิ (total_price)',
        'ผู้ขาย (seller)',
        'สถานะบิล (status)',
        'ผู้แก้ไขล่าสุด (edited_by)',
      ];

      const escapeCsv = (val) => {
        const str = String(val ?? '');
        if (/[",\n]/.test(str)) {
          return `"${str.replace(/"/g, '""')}"`;
        }
        return str;
      };

      const csvLines = [
        headers.map(escapeCsv).join(','),
        ...allRows.map((r) =>
          [
            r.bill_id || '-',
            r.date,
            r.time,
            r.product_id,
            r.product_name,
            r.category,
            r.qty,
            r.unit_price,
            Number(r.discount) || 0,
            r.total_price,
            r.seller,
            r.status || 'completed',
            r.edited_by || '',
          ]
            .map(escapeCsv)
            .join(',')
        ),
      ];

      const blob = new Blob(['\uFEFF' + csvLines.join('\r\n')], {
        type: 'text/csv;charset=utf-8;',
      });

      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `sirigreen-sales-${startDate}_to_${endDate}.csv`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);

      showToast(`ดาวน์โหลดไฟล์ CSV (${allRows.length} รายการ) เรียบร้อยแล้ว`);
    } catch (err) {
      if (err?.code !== 'UNAUTHORIZED') {
        showToast(err?.message || 'ส่งออกไฟล์ CSV ไม่สำเร็จ', 'error');
      }
    } finally {
      setExporting(false);
    }
  };

  const totalDiscountVal = Number(summary.totalDiscount || 0);
  const totalGrossVal = Number(summary.totalGross || 0);

  return (
    <div className="space-y-5">
      {/* แถบเลือกช่วงวันที่ + ปุ่มลัด + ปุ่ม Export CSV */}
      <div className="bg-white rounded-2xl p-4 sm:p-5 border border-slate-200/80 shadow-xs space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-semibold text-slate-500 mr-1">
              ช่วงเวลาด่วน:
            </span>
            {[
              { id: 'TODAY', label: 'วันนี้' },
              { id: '7DAYS', label: '7 วันล่าสุด' },
              { id: 'MONTH', label: 'เดือนนี้' },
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

          <button
            type="button"
            disabled={totalItems === 0 || loading || exporting}
            onClick={handleExportCsv}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-900 text-white text-xs sm:text-sm font-semibold transition disabled:opacity-40"
          >
            {exporting ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Download className="w-4 h-4" />
            )}
            <span>{exporting ? 'กำลังเตรียมไฟล์...' : 'Export CSV ทั้งหมด'}</span>
          </button>
        </div>

        <form
          onSubmit={handleManualSearch}
          className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end pt-2 border-t border-slate-100"
        >
          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">
              วันที่เริ่มต้น
            </label>
            <div className="relative">
              <Calendar className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="date"
                required
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="w-full pl-10 pr-3.5 py-2.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 mb-1">
              วันที่สิ้นสุด
            </label>
            <div className="relative">
              <Calendar className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="date"
                required
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                className="w-full pl-10 pr-3.5 py-2.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={loading}
            className="inline-flex items-center justify-center gap-2 py-2.5 px-5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold shadow-sm transition disabled:opacity-60"
          >
            {loading ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Search className="w-4 h-4" />
            )}
            <span>ดูรายงาน</span>
          </button>
        </form>
      </div>

      {/* การ์ดสรุปยอดรวมในช่วงเวลา */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="bg-white rounded-2xl p-5 border border-slate-200/80 shadow-xs flex items-center justify-between">
          <div>
            <p className="text-xs font-medium text-slate-500">
              ยอดขายสุทธิ (รับจริง)
            </p>
            <p className="text-2xl font-bold text-emerald-700 mt-1">
              ฿
              {Number(summary.totalRevenue || 0).toLocaleString('th-TH', {
                minimumFractionDigits: 0,
                maximumFractionDigits: 2,
              })}
            </p>
            {totalDiscountVal > 0 && (
              <p className="text-[11px] text-slate-400 mt-0.5">
                จากยอดเต็ม ฿{totalGrossVal.toLocaleString('th-TH')}
              </p>
            )}
          </div>
          <div className="w-11 h-11 rounded-xl bg-emerald-100 text-emerald-700 flex items-center justify-center shrink-0">
            <Banknote className="w-6 h-6" />
          </div>
        </div>

        <div className="bg-white rounded-2xl p-5 border border-slate-200/80 shadow-xs flex items-center justify-between">
          <div>
            <p className="text-xs font-medium text-slate-500">ส่วนลดรวมทั้งหมด</p>
            <p
              className={`text-2xl font-bold mt-1 ${totalDiscountVal > 0 ? 'text-rose-600' : 'text-slate-800'
                }`}
            >
              {totalDiscountVal > 0 ? '-' : ''}฿
              {totalDiscountVal.toLocaleString('th-TH', {
                minimumFractionDigits: 0,
                maximumFractionDigits: 2,
              })}
            </p>
          </div>
          <div className="w-11 h-11 rounded-xl bg-rose-100 text-rose-600 flex items-center justify-center shrink-0">
            <Tag className="w-6 h-6" />
          </div>
        </div>

        <div className="bg-white rounded-2xl p-5 border border-slate-200/80 shadow-xs flex items-center justify-between">
          <div>
            <p className="text-xs font-medium text-slate-500">จำนวนบิลขายสำเร็จ</p>
            <p className="text-2xl font-bold text-slate-800 mt-1">
              {Number(summary.totalBills || 0).toLocaleString('th-TH')} บิล
            </p>
          </div>
          <div className="w-11 h-11 rounded-xl bg-sky-100 text-sky-700 flex items-center justify-center shrink-0">
            <Receipt className="w-6 h-6" />
          </div>
        </div>

        <div className="bg-white rounded-2xl p-5 border border-slate-200/80 shadow-xs flex items-center justify-between">
          <div>
            <p className="text-xs font-medium text-slate-500">
              จำนวนชิ้นที่ขายออก
            </p>
            <p className="text-2xl font-bold text-slate-800 mt-1">
              {Number(summary.totalQty || 0).toLocaleString('th-TH')} ชิ้น
            </p>
          </div>
          <div className="w-11 h-11 rounded-xl bg-teal-100 text-teal-700 flex items-center justify-center shrink-0">
            <ShoppingBag className="w-6 h-6" />
          </div>
        </div>
      </div>

      {/* ตารางรายการขาย (โหลดทีละหน้าจาก Server + คลิกเลขบิลเพื่อดู/แก้ไขบิลได้) */}
      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-semibold text-slate-800 text-sm sm:text-base">
            ประวัติการขาย ({startDate} ถึง {endDate})
          </h2>
          <span className="text-xs text-slate-500">
            คลิกที่เลขที่บิลเพื่อเปิดดูรายละเอียดหรือแก้ไขบิล
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-slate-50 text-slate-600 text-xs uppercase border-b border-slate-200/70">
              <tr>
                <th className="px-4 py-3 font-semibold">เลขที่บิล</th>
                <th className="px-4 py-3 font-semibold">วัน-เวลา</th>
                <th className="px-4 py-3 font-semibold">สินค้า</th>
                <th className="px-4 py-3 font-semibold text-right">จำนวน</th>
                <th className="px-4 py-3 font-semibold text-right">ราคา/หน่วย</th>
                <th className="px-4 py-3 font-semibold text-right">ส่วนลด</th>
                <th className="px-4 py-3 font-semibold text-right">ยอดสุทธิ</th>
                <th className="px-4 py-3 font-semibold">ผู้ขาย / ผู้แก้</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan={8} className="px-4 py-12 text-center text-slate-400">
                    <span className="inline-flex items-center gap-2">
                      <Loader2 className="w-4 h-4 animate-spin text-emerald-600" />
                      กำลังดึงข้อมูลรายงานการขาย...
                    </span>
                  </td>
                </tr>
              ) : sales.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-4 py-12 text-center text-slate-400">
                    ไม่พบประวัติการขายในช่วงวันที่ที่เลือก
                  </td>
                </tr>
              ) : (
                sales.map((r, idx) => {
                  const disc = Number(r.discount) || 0;
                  const isCancelled = r.status === 'cancelled';

                  return (
                    <tr
                      key={`${r.bill_id}-${r.product_id}-${idx}`}
                      className={`hover:bg-slate-50/80 ${isCancelled ? 'bg-red-50/30 text-slate-400' : ''
                        }`}
                    >
                      <td className="px-4 py-3 whitespace-nowrap">
                        {r.bill_id ? (
                          <button
                            type="button"
                            onClick={() => setSelectedBillId(r.bill_id)}
                            className="font-mono text-xs font-bold text-emerald-700 hover:text-emerald-900 underline"
                          >
                            {r.bill_id}
                          </button>
                        ) : (
                          '-'
                        )}
                        {isCancelled && (
                          <div className="text-[10px] font-semibold text-red-600">
                            ยกเลิกแล้ว
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <div className="text-slate-700 font-medium">{r.date}</div>
                        <div className="text-xs text-slate-400">{r.time}</div>
                      </td>
                      <td className="px-4 py-3">
                        <div
                          className={`font-medium ${isCancelled
                            ? 'text-slate-400 line-through'
                            : 'text-slate-800'
                            }`}
                        >
                          {r.product_name}
                        </div>
                        <div className="text-xs text-slate-400">
                          <span className="font-mono">{r.product_id}</span> •{' '}
                          {r.category}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-right font-semibold text-slate-700">
                        {Number(r.qty).toLocaleString('th-TH')}
                      </td>
                      <td className="px-4 py-3 text-right text-slate-600 whitespace-nowrap">
                        ฿{Number(r.unit_price).toLocaleString('th-TH')}
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        {disc > 0 ? (
                          <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-semibold bg-rose-50 text-rose-600 border border-rose-200">
                            -฿{disc.toLocaleString('th-TH')}
                          </span>
                        ) : (
                          <span className="text-slate-300">-</span>
                        )}
                      </td>
                      <td
                        className={`px-4 py-3 text-right font-bold whitespace-nowrap ${isCancelled
                          ? 'text-slate-400 line-through'
                          : 'text-emerald-700'
                          }`}
                      >
                        ฿{Number(r.total_price).toLocaleString('th-TH')}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <div className="text-xs text-slate-600">{r.seller}</div>
                        {r.edited_by && (
                          <div className="text-[11px] text-amber-700 inline-flex items-center gap-1">
                            <Edit3 className="w-3 h-3" />
                            {r.edited_by}
                          </div>
                        )}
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
          pageSizeOptions={[10, 20, 50, 100]}
          onPageChange={handlePageChange}
          onPageSizeChange={handlePageSizeChange}
          loading={loading}
        />
      </div>

      {selectedBillId && (
        <BillDetailModal
          billId={selectedBillId}
          isAdmin={isAdmin}
          products={products}
          onClose={() => setSelectedBillId(null)}
          onBillUpdated={async (piggybackedInitData) => {
            await onRefreshInitData?.(piggybackedInitData);
            await fetchReport(startDate, endDate, page, pageSize);
          }}
          registerModalClose={registerModalClose}
          showToast={showToast}
        />
      )}
    </div>
  );
}
