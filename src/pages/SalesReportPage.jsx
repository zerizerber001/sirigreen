import React, { useState, useEffect, useCallback } from 'react';
import {
  Calendar,
  Download,
  Search,
  Banknote,
  Receipt,
  ShoppingBag,
  Tag,
  Loader2,
} from 'lucide-react';
import { api } from '../services/api';

function formatLocalDate(dateObj) {
  const y = dateObj.getFullYear();
  const m = String(dateObj.getMonth() + 1).padStart(2, '0');
  const d = String(dateObj.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export default function SalesReportPage({ showToast }) {
  const todayStr = formatLocalDate(new Date());

  const [startDate, setStartDate] = useState(todayStr);
  const [endDate, setEndDate] = useState(todayStr);
  const [activePreset, setActivePreset] = useState('TODAY');
  const [sales, setSales] = useState([]);
  const [summary, setSummary] = useState({
    totalRevenue: 0,
    totalDiscount: 0,
    totalGross: 0,
    totalQty: 0,
    totalBills: 0,
    totalRows: 0,
  });
  const [loading, setLoading] = useState(false);

  const fetchReport = useCallback(
    async (start, end) => {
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
        const res = await api.getSalesReport(start, end);
        if (res && res.success) {
          setSales(Array.isArray(res.sales) ? res.sales : []);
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
    [showToast]
  );

  useEffect(() => {
    fetchReport(todayStr, todayStr);
  }, [fetchReport, todayStr]);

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
    fetchReport(start, end);
  };

  const handleManualSearch = (e) => {
    e.preventDefault();
    setActivePreset('CUSTOM');
    fetchReport(startDate, endDate);
  };

  const handleExportCsv = () => {
    if (sales.length === 0) {
      showToast('ไม่มีข้อมูลรายการขายสำหรับ Export', 'error');
      return;
    }

    const headers = [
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
      ...sales.map((r) =>
        [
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

    showToast('ดาวน์โหลดไฟล์ CSV เรียบร้อยแล้ว');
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
                className={`px-3.5 py-1.5 rounded-full text-xs font-semibold transition ${
                  activePreset === btn.id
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
            disabled={sales.length === 0 || loading}
            onClick={handleExportCsv}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-900 text-white text-xs sm:text-sm font-semibold transition disabled:opacity-40"
          >
            <Download className="w-4 h-4" />
            <span>Export CSV</span>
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

      {/* การ์ดสรุปยอดรวมในช่วงเวลา (รวมส่วนลด) */}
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
              className={`text-2xl font-bold mt-1 ${
                totalDiscountVal > 0 ? 'text-rose-600' : 'text-slate-800'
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
            <p className="text-xs font-medium text-slate-500">จำนวนบิลที่ขาย</p>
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

      {/* ตารางรายการขาย */}
      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
          <h2 className="font-semibold text-slate-800 text-sm sm:text-base">
            ประวัติการขาย ({startDate} ถึง {endDate})
          </h2>
          <span className="text-xs text-slate-500 bg-slate-100 px-2.5 py-1 rounded-full">
            {sales.length} รายการ
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-slate-50 text-slate-600 text-xs uppercase border-b border-slate-200/70">
              <tr>
                <th className="px-4 py-3 font-semibold">วันที่</th>
                <th className="px-4 py-3 font-semibold">เวลา</th>
                <th className="px-4 py-3 font-semibold">รหัส</th>
                <th className="px-4 py-3 font-semibold">ชื่อสินค้า</th>
                <th className="px-4 py-3 font-semibold">ประเภท</th>
                <th className="px-4 py-3 font-semibold text-right">จำนวน</th>
                <th className="px-4 py-3 font-semibold text-right">ราคา/หน่วย</th>
                <th className="px-4 py-3 font-semibold text-right">ส่วนลด</th>
                <th className="px-4 py-3 font-semibold text-right">ยอดสุทธิ</th>
                <th className="px-4 py-3 font-semibold">ผู้ขาย</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan={10} className="px-4 py-12 text-center text-slate-400">
                    กำลังดึงข้อมูลรายงานการขาย...
                  </td>
                </tr>
              ) : sales.length === 0 ? (
                <tr>
                  <td colSpan={10} className="px-4 py-12 text-center text-slate-400">
                    ไม่พบประวัติการขายในช่วงวันที่ที่เลือก
                  </td>
                </tr>
              ) : (
                sales.map((r, idx) => {
                  const disc = Number(r.discount) || 0;
                  return (
                    <tr
                      key={`${r.date}-${r.time}-${r.product_id}-${idx}`}
                      className="hover:bg-slate-50/80"
                    >
                      <td className="px-4 py-3 text-slate-700 whitespace-nowrap">
                        {r.date}
                      </td>
                      <td className="px-4 py-3 text-slate-500 whitespace-nowrap">
                        {r.time}
                      </td>
                      <td className="px-4 py-3 font-mono text-xs text-slate-500 whitespace-nowrap">
                        {r.product_id}
                      </td>
                      <td className="px-4 py-3 font-medium text-slate-800">
                        {r.product_name}
                      </td>
                      <td className="px-4 py-3 text-slate-600">{r.category}</td>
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
                      <td className="px-4 py-3 text-right font-bold text-emerald-700 whitespace-nowrap">
                        ฿{Number(r.total_price).toLocaleString('th-TH')}
                      </td>
                      <td className="px-4 py-3 text-slate-500 whitespace-nowrap">
                        {r.seller}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
