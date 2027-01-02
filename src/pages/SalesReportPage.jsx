import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
  Calendar,
  Download,
  Search,
  Banknote,
  Receipt,
  ShoppingBag,
  Edit3,
  Loader2,
  Trophy,
  TrendingUp,
  AlertTriangle,
  BarChart3,
  PieChart,
  PackageMinus,
  Clock,
  ChevronDown,
  ChevronUp,
  Layers,
  FileText,
  FileSpreadsheet,
} from 'lucide-react';
import { api } from '../services/api';
import Pagination from '../components/Pagination';
import BillDetailModal from '../components/BillDetailModal';
import { downloadXlsx, XLS_STYLE } from '../utils/exportExcel';

function formatLocalDate(dateObj) {
  const y = dateObj.getFullYear();
  const m = String(dateObj.getMonth() + 1).padStart(2, '0');
  const d = String(dateObj.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function formatShortThaiDate(dateStr) {
  const m = String(dateStr || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return dateStr || '-';
  const months = [
    'ม.ค.',
    'ก.พ.',
    'มี.ค.',
    'เม.ย.',
    'พ.ค.',
    'มิ.ย.',
    'ก.ค.',
    'ส.ค.',
    'ก.ย.',
    'ต.ค.',
    'พ.ย.',
    'ธ.ค.',
  ];
  const monthIdx = parseInt(m[2], 10) - 1;
  const day = parseInt(m[3], 10);
  return `${day} ${months[monthIdx] || m[2]}`;
}

function formatThaiFullDate(dateStr) {
  const m = String(dateStr || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return dateStr || '-';
  const beYear = parseInt(m[1], 10) + 543;
  return `${formatShortThaiDate(dateStr)} ${beYear}`;
}

function formatMoney(val, maxDecimals = 2) {
  return Number(val || 0).toLocaleString('th-TH', {
    minimumFractionDigits: 0,
    maximumFractionDigits: maxDecimals,
  });
}

function isWasteStockOutReason(reason, note) {
  const r = String(reason || '').trim();
  if (!r) return false;
  if (/เบิกใช้งาน|ตัวอย่าง|ปรับปรุงยอด/.test(r)) return false;
  if (/เสีย|เน่า|ชำรุด|หมดอายุ|บูด|รา|ทิ้ง/.test(r)) return true;
  if (r === 'อื่นๆ' && /เสีย|เน่า|ชำรุด|หมดอายุ|บูด|รา|ทิ้ง/.test(String(note || ''))) {
    return true;
  }
  return false;
}

function enumerateDateStrings(startDate, endDate, maxDays = 62) {
  const sMatch = String(startDate || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  const eMatch = String(endDate || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!sMatch || !eMatch) return { daysInRange: 1, dates: [] };

  const startDt = new Date(
    parseInt(sMatch[1], 10),
    parseInt(sMatch[2], 10) - 1,
    parseInt(sMatch[3], 10)
  );
  const endDt = new Date(
    parseInt(eMatch[1], 10),
    parseInt(eMatch[2], 10) - 1,
    parseInt(eMatch[3], 10)
  );
  if (isNaN(startDt.getTime()) || isNaN(endDt.getTime()) || startDt > endDt) {
    return { daysInRange: 1, dates: [] };
  }

  const daysInRange = Math.max(
    1,
    Math.round((endDt.getTime() - startDt.getTime()) / 86400000) + 1
  );
  if (daysInRange > maxDays) {
    return { daysInRange, dates: [] };
  }

  const dates = [];
  const cur = new Date(startDt.getTime());
  while (cur <= endDt) {
    dates.push(formatLocalDate(cur));
    cur.setDate(cur.getDate() + 1);
  }
  return { daysInRange, dates };
}

/**
 * คำนวณ Analytics ฝั่ง Client กรณีที่ Google Apps Script เดิมยังไม่ได้ถูก Deploy เวอร์ชันใหม่
 * ให้ผลลัพธ์โครงสร้างเดียวกับ buildSalesReportAnalytics_ ใน Code.gs ทุกประการ
 */
function buildClientSalesAnalytics(
  startDate,
  endDate,
  productsList,
  salesRecords,
  stockOutRecords
) {
  const productMap = {};
  (productsList || []).forEach((p) => {
    if (p?.product_id) {
      productMap[p.product_id] = p;
    }
  });

  const rangeInfo = enumerateDateStrings(startDate, endDate, 62);
  const daysInRange = rangeInfo.daysInRange;

  const prodAgg = {};
  const catAgg = {};
  const dailyAgg = {};
  const hourlyAgg = {};
  const reasonAgg = {};

  rangeInfo.dates.forEach((d) => {
    dailyAgg[d] = {
      date: d,
      revenue: 0,
      gross: 0,
      discount: 0,
      qty: 0,
      billSet: new Set(),
      wasteQty: 0,
      wasteValue: 0,
      allOutQty: 0,
      allOutValue: 0,
    };
  });

  const ensureProd = (pid, fallbackName, fallbackCat, fallbackPrice) => {
    if (!prodAgg[pid]) {
      const p = productMap[pid];
      prodAgg[pid] = {
        product_id: pid,
        product_name: p ? p.name : fallbackName || pid,
        category: p ? p.category : fallbackCat || 'ทั่วไป',
        unit_price: p ? Number(p.price) || 0 : Number(fallbackPrice) || 0,
        status: p ? p.status : 'active',
        soldQty: 0,
        grossSales: 0,
        discount: 0,
        revenue: 0,
        billSet: new Set(),
        wasteQty: 0,
        wasteIncidents: 0,
        wasteValue: 0,
        wasteReasonMap: {},
        lastWasteDate: '',
        allOutQty: 0,
        allOutIncidents: 0,
        allOutValue: 0,
        allOutReasonMap: {},
        lastOutDate: '',
      };
    } else if (!prodAgg[pid].unit_price && fallbackPrice) {
      prodAgg[pid].unit_price = Number(fallbackPrice) || 0;
    }
    return prodAgg[pid];
  };

  const ensureCat = (catName) => {
    const key = catName && catName !== '-' ? catName : 'ทั่วไป';
    if (!catAgg[key]) {
      catAgg[key] = {
        category: key,
        soldQty: 0,
        revenue: 0,
        discount: 0,
        wasteQty: 0,
        wasteValue: 0,
        allOutQty: 0,
        allOutValue: 0,
      };
    }
    return catAgg[key];
  };

  const ensureDay = (d) => {
    if (!dailyAgg[d]) {
      dailyAgg[d] = {
        date: d,
        revenue: 0,
        gross: 0,
        discount: 0,
        qty: 0,
        billSet: new Set(),
        wasteQty: 0,
        wasteValue: 0,
        allOutQty: 0,
        allOutValue: 0,
      };
    }
    return dailyAgg[d];
  };

  let totalRevenue = 0;
  let totalGross = 0;
  let totalDiscount = 0;
  let totalQty = 0;
  const completedBills = new Set();
  const cancelledBills = new Set();
  const activeSaleDateSet = new Set();

  (salesRecords || []).forEach((s) => {
    if (s.status === 'cancelled') {
      if (s.bill_id) cancelledBills.add(s.bill_id);
      return;
    }

    const qty = Number(s.qty) || 0;
    const gross = Number(s.gross_price) || qty * (Number(s.unit_price) || 0);
    const disc = Number(s.discount) || 0;
    const rev = Number(s.total_price) || 0;

    totalRevenue += rev;
    totalGross += gross;
    totalDiscount += disc;
    totalQty += qty;
    if (s.bill_id) completedBills.add(s.bill_id);
    if (s.date) activeSaleDateSet.add(s.date);

    const pStat = ensureProd(
      s.product_id,
      s.product_name,
      s.category,
      s.unit_price
    );
    pStat.soldQty += qty;
    pStat.grossSales += gross;
    pStat.discount += disc;
    pStat.revenue += rev;
    if (s.bill_id) pStat.billSet.add(s.bill_id);

    const cStat = ensureCat(pStat.category);
    cStat.soldQty += qty;
    cStat.revenue += rev;
    cStat.discount += disc;

    if (s.date) {
      const dStat = ensureDay(s.date);
      dStat.revenue += rev;
      dStat.gross += gross;
      dStat.discount += disc;
      dStat.qty += qty;
      if (s.bill_id) dStat.billSet.add(s.bill_id);
    }

    const hourMatch = String(s.time || '').match(/^(\d{1,2}):/);
    if (hourMatch) {
      const hh = String(parseInt(hourMatch[1], 10)).padStart(2, '0') + ':00';
      if (!hourlyAgg[hh]) {
        hourlyAgg[hh] = { hour: hh, revenue: 0, qty: 0, billSet: new Set() };
      }
      hourlyAgg[hh].revenue += rev;
      hourlyAgg[hh].qty += qty;
      if (s.bill_id) hourlyAgg[hh].billSet.add(s.bill_id);
    }
  });

  let totalWasteQty = 0;
  let totalWasteValue = 0;
  let totalWasteIncidents = 0;
  let totalStockOutQty = 0;
  let totalStockOutValue = 0;
  let totalStockOutIncidents = 0;

  (stockOutRecords || []).forEach((o) => {
    const qty = Number(o.qty) || 0;
    if (qty <= 0) return;

    const pStat = ensureProd(o.product_id, o.product_name, o.category, 0);
    const unitPrice = Number(pStat.unit_price) || 0;
    const estVal = Math.round(qty * unitPrice * 100) / 100;
    const reasonLabel = String(o.reason || 'ไม่ระบุสาเหตุ').trim() || 'ไม่ระบุสาเหตุ';
    const isWaste = isWasteStockOutReason(reasonLabel, o.note);

    totalStockOutQty += qty;
    totalStockOutValue += estVal;
    totalStockOutIncidents += 1;

    pStat.allOutQty += qty;
    pStat.allOutIncidents += 1;
    pStat.allOutValue += estVal;
    if (!pStat.allOutReasonMap[reasonLabel]) {
      pStat.allOutReasonMap[reasonLabel] = { reason: reasonLabel, qty: 0, count: 0 };
    }
    pStat.allOutReasonMap[reasonLabel].qty += qty;
    pStat.allOutReasonMap[reasonLabel].count += 1;
    if (o.date && (!pStat.lastOutDate || o.date > pStat.lastOutDate)) {
      pStat.lastOutDate = o.date;
    }

    const cStat = ensureCat(pStat.category);
    cStat.allOutQty += qty;
    cStat.allOutValue += estVal;

    if (o.date) {
      const dStat = ensureDay(o.date);
      dStat.allOutQty += qty;
      dStat.allOutValue += estVal;
      if (isWaste) {
        dStat.wasteQty += qty;
        dStat.wasteValue += estVal;
      }
    }

    if (!reasonAgg[reasonLabel]) {
      reasonAgg[reasonLabel] = {
        reason: reasonLabel,
        isWaste,
        qty: 0,
        incidents: 0,
        value: 0,
      };
    }
    reasonAgg[reasonLabel].qty += qty;
    reasonAgg[reasonLabel].incidents += 1;
    reasonAgg[reasonLabel].value += estVal;

    if (isWaste) {
      totalWasteQty += qty;
      totalWasteValue += estVal;
      totalWasteIncidents += 1;

      pStat.wasteQty += qty;
      pStat.wasteIncidents += 1;
      pStat.wasteValue += estVal;
      if (!pStat.wasteReasonMap[reasonLabel]) {
        pStat.wasteReasonMap[reasonLabel] = { reason: reasonLabel, qty: 0, count: 0 };
      }
      pStat.wasteReasonMap[reasonLabel].qty += qty;
      pStat.wasteReasonMap[reasonLabel].count += 1;
      if (o.date && (!pStat.lastWasteDate || o.date > pStat.lastWasteDate)) {
        pStat.lastWasteDate = o.date;
      }

      cStat.wasteQty += qty;
      cStat.wasteValue += estVal;
    }
  });

  let uniqueProductsSold = 0;
  let uniqueProductsWasted = 0;

  const productStats = Object.values(prodAgg).map((p) => {
    if (p.soldQty > 0) uniqueProductsSold += 1;
    if (p.wasteQty > 0) uniqueProductsWasted += 1;

    const wasteReasons = Object.values(p.wasteReasonMap).sort(
      (a, b) => b.qty - a.qty
    );
    const allOutReasons = Object.values(p.allOutReasonMap).sort(
      (a, b) => b.qty - a.qty
    );

    return {
      product_id: p.product_id,
      product_name: p.product_name,
      category: p.category,
      unit_price: p.unit_price,
      status: p.status,
      soldQty: p.soldQty,
      grossSales: Math.round(p.grossSales * 100) / 100,
      discount: Math.round(p.discount * 100) / 100,
      revenue: Math.round(p.revenue * 100) / 100,
      billCount: p.billSet.size,
      wasteQty: p.wasteQty,
      wasteIncidents: p.wasteIncidents,
      wasteValue: Math.round(p.wasteValue * 100) / 100,
      wasteReasons,
      lastWasteDate: p.lastWasteDate,
      allOutQty: p.allOutQty,
      allOutIncidents: p.allOutIncidents,
      allOutValue: Math.round(p.allOutValue * 100) / 100,
      allOutReasons,
      lastOutDate: p.lastOutDate,
      wasteRate:
        p.soldQty + p.wasteQty > 0
          ? Math.round((p.wasteQty / (p.soldQty + p.wasteQty)) * 1000) / 10
          : 0,
      allOutRate:
        p.soldQty + p.allOutQty > 0
          ? Math.round((p.allOutQty / (p.soldQty + p.allOutQty)) * 1000) / 10
          : 0,
      qtyShare:
        totalQty > 0 ? Math.round((p.soldQty / totalQty) * 1000) / 10 : 0,
      revenueShare:
        totalRevenue > 0
          ? Math.round((p.revenue / totalRevenue) * 1000) / 10
          : 0,
    };
  });

  const categoryStats = Object.values(catAgg)
    .map((c) => ({
      category: c.category,
      soldQty: c.soldQty,
      revenue: Math.round(c.revenue * 100) / 100,
      discount: Math.round(c.discount * 100) / 100,
      wasteQty: c.wasteQty,
      wasteValue: Math.round(c.wasteValue * 100) / 100,
      allOutQty: c.allOutQty,
      allOutValue: Math.round(c.allOutValue * 100) / 100,
      revenueShare:
        totalRevenue > 0
          ? Math.round((c.revenue / totalRevenue) * 1000) / 10
          : 0,
      qtyShare:
        totalQty > 0 ? Math.round((c.soldQty / totalQty) * 1000) / 10 : 0,
    }))
    .sort((a, b) => b.revenue - a.revenue || b.soldQty - a.soldQty);

  const dailyTrend = Object.keys(dailyAgg)
    .sort()
    .map((d) => {
      const row = dailyAgg[d];
      return {
        date: row.date,
        revenue: Math.round(row.revenue * 100) / 100,
        gross: Math.round(row.gross * 100) / 100,
        discount: Math.round(row.discount * 100) / 100,
        qty: row.qty,
        bills: row.billSet.size,
        wasteQty: row.wasteQty,
        wasteValue: Math.round(row.wasteValue * 100) / 100,
        allOutQty: row.allOutQty,
        allOutValue: Math.round(row.allOutValue * 100) / 100,
      };
    });

  const hourlyBreakdown = Object.keys(hourlyAgg)
    .sort()
    .map((hh) => ({
      hour: hh,
      revenue: Math.round(hourlyAgg[hh].revenue * 100) / 100,
      qty: hourlyAgg[hh].qty,
      bills: hourlyAgg[hh].billSet.size,
    }));

  const reasonBreakdown = Object.values(reasonAgg)
    .map((r) => ({
      ...r,
      value: Math.round(r.value * 100) / 100,
    }))
    .sort((a, b) => b.qty - a.qty);

  const totalBillsCount = completedBills.size;

  return {
    overview: {
      totalRevenue: Math.round(totalRevenue * 100) / 100,
      totalGross: Math.round(totalGross * 100) / 100,
      totalDiscount: Math.round(totalDiscount * 100) / 100,
      totalQty,
      totalBills: totalBillsCount,
      cancelledBills: cancelledBills.size,
      avgBillValue:
        totalBillsCount > 0
          ? Math.round((totalRevenue / totalBillsCount) * 100) / 100
          : 0,
      avgItemsPerBill:
        totalBillsCount > 0
          ? Math.round((totalQty / totalBillsCount) * 10) / 10
          : 0,
      daysInRange,
      activeSaleDays: activeSaleDateSet.size,
      avgDailyRevenue:
        daysInRange > 0
          ? Math.round((totalRevenue / daysInRange) * 100) / 100
          : 0,
      uniqueProductsSold,
      totalWasteQty,
      totalWasteValue: Math.round(totalWasteValue * 100) / 100,
      totalWasteIncidents,
      uniqueProductsWasted,
      totalStockOutQty,
      totalStockOutValue: Math.round(totalStockOutValue * 100) / 100,
      totalStockOutIncidents,
      wasteQtyRate:
        totalQty + totalWasteQty > 0
          ? Math.round((totalWasteQty / (totalQty + totalWasteQty)) * 1000) / 10
          : 0,
      wasteToRevenueRate:
        totalRevenue + totalWasteValue > 0
          ? Math.round(
              (totalWasteValue / (totalRevenue + totalWasteValue)) * 1000
            ) / 10
          : 0,
    },
    productStats,
    categoryStats,
    dailyTrend,
    hourlyBreakdown,
    reasonBreakdown,
  };
}

async function fetchAllStockOutInRange(startDate, endDate) {
  const firstRes = await api.getStockHistory({
    historyType: 'out',
    page: 1,
    pageSize: 100,
    startDate,
    endDate,
  });
  if (!firstRes || !firstRes.success) return [];

  const allItems = Array.isArray(firstRes.items) ? [...firstRes.items] : [];
  const totalPages = Math.min(10, Number(firstRes.totalPages) || 1);

  if (totalPages > 1) {
    const restPromises = [];
    for (let p = 2; p <= totalPages; p++) {
      restPromises.push(
        api.getStockHistory({
          historyType: 'out',
          page: p,
          pageSize: 100,
          startDate,
          endDate,
        })
      );
    }
    const restResults = await Promise.all(restPromises);
    restResults.forEach((r) => {
      if (r && r.success && Array.isArray(r.items)) {
        allItems.push(...r.items);
      }
    });
  }
  return allItems;
}

function RankBadge({ rank, tone = 'emerald' }) {
  if (rank === 1) {
    return (
      <span className="w-7 h-7 rounded-lg bg-amber-400 text-amber-950 font-extrabold text-xs flex items-center justify-center shrink-0 shadow-2xs">
        1
      </span>
    );
  }
  if (rank === 2) {
    return (
      <span className="w-7 h-7 rounded-lg bg-slate-200 text-slate-800 font-extrabold text-xs flex items-center justify-center shrink-0">
        2
      </span>
    );
  }
  if (rank === 3) {
    return (
      <span className="w-7 h-7 rounded-lg bg-amber-100 text-amber-900 border border-amber-300 font-extrabold text-xs flex items-center justify-center shrink-0">
        3
      </span>
    );
  }
  const subtleClass =
    tone === 'rose'
      ? 'bg-rose-50 text-rose-700'
      : tone === 'sky'
        ? 'bg-sky-50 text-sky-700'
        : 'bg-slate-100 text-slate-600';
  return (
    <span
      className={`w-7 h-7 rounded-lg font-bold text-xs flex items-center justify-center shrink-0 ${subtleClass}`}
    >
      {rank}
    </span>
  );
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

  // รายการขายรายบิล (Server-side pagination)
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

  // ข้อมูลวิเคราะห์ภาพรวม (สินค้าขายดี / สินค้าทำเงิน / สินค้าเสียบ่อย / กราฟ)
  const [analytics, setAnalytics] = useState(null);
  const [analyticsLoading, setAnalyticsLoading] = useState(false);

  const [loading, setLoading] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [exportingExcel, setExportingExcel] = useState(false);
  const [selectedBillId, setSelectedBillId] = useState(null);

  // ตัวเลือกการแสดงผลของการ์ดและตารางวิเคราะห์
  const [wasteScope, setWasteScope] = useState('WASTE_ONLY'); // WASTE_ONLY | ALL_OUT
  const [wasteSortBy, setWasteSortBy] = useState('QTY'); // QTY | INCIDENTS | VALUE
  const [rankingLimit, setRankingLimit] = useState(5); // 5 | 10
  const [chartMode, setChartMode] = useState('AUTO'); // AUTO | DAILY | HOURLY

  // แท็บตารางด้านล่าง: PRODUCTS (สรุปรายสินค้า) | BILL_ITEMS (ประวัติการขายรายบิล)
  const [detailTab, setDetailTab] = useState('PRODUCTS');
  const [prodSearch, setProdSearch] = useState('');
  const [prodCatFilter, setProdCatFilter] = useState('ALL');
  const [prodSortBy, setProdSortBy] = useState('REVENUE'); // REVENUE | QTY | WASTE_QTY | WASTE_RATE
  const [includeZeroProducts, setIncludeZeroProducts] = useState(false);
  const [prodPage, setProdPage] = useState(1);
  const [prodPageSize, setProdPageSize] = useState(10);

  const productsRef = useRef(products);
  useEffect(() => {
    productsRef.current = products;
  }, [products]);

  const reqSeqRef = useRef(0);

  const fetchReport = useCallback(
    async (
      start,
      end,
      targetPage = 1,
      targetPageSize = pageSize,
      refreshAnalytics = true
    ) => {
      if (!start || !end) {
        showToast('กรุณาเลือกวันที่เริ่มต้นและวันที่สิ้นสุด', 'error');
        return;
      }
      if (start > end) {
        showToast('วันที่เริ่มต้นต้องไม่มากกว่าวันที่สิ้นสุด', 'error');
        return;
      }

      const seq = ++reqSeqRef.current;
      setLoading(true);
      if (refreshAnalytics) {
        setAnalyticsLoading(true);
      }

      try {
        const res = await api.getSalesReport(start, end, {
          page: targetPage,
          pageSize: targetPageSize,
          includeAnalytics: refreshAnalytics,
        });

        if (seq !== reqSeqRef.current) return;

        if (res && res.success) {
          const pageSales = Array.isArray(res.sales) ? res.sales : [];
          const totalRows = res.totalItems ?? pageSales.length;

          setSales(pageSales);
          setPage(res.page || 1);
          setTotalItems(totalRows);
          setTotalPages(res.totalPages || 1);
          if (res.summary) setSummary(res.summary);

          if (refreshAnalytics) {
            if (res.analytics) {
              setAnalytics(res.analytics);
              setAnalyticsLoading(false);
            } else {
              // Fallback อัตโนมัติกรณี Backend ยังเป็นเวอร์ชันเดิมที่ยังไม่ส่ง res.analytics
              try {
                const needAllSales = totalRows > pageSales.length;
                const [allSalesRes, stockOutItems] = await Promise.all([
                  needAllSales
                    ? api.getSalesReport(start, end, { exportAll: true })
                    : Promise.resolve({ success: true, sales: pageSales }),
                  fetchAllStockOutInRange(start, end).catch(() => []),
                ]);

                if (seq !== reqSeqRef.current) return;

                const fullSales = Array.isArray(allSalesRes?.sales)
                  ? allSalesRes.sales
                  : pageSales;
                const computed = buildClientSalesAnalytics(
                  start,
                  end,
                  productsRef.current,
                  fullSales,
                  stockOutItems
                );
                setAnalytics(computed);
              } finally {
                if (seq === reqSeqRef.current) {
                  setAnalyticsLoading(false);
                }
              }
            }
          }
        } else {
          showToast(res?.message || 'ไม่สามารถดึงรายงานการขายได้', 'error');
          if (refreshAnalytics) setAnalyticsLoading(false);
        }
      } catch (err) {
        if (seq !== reqSeqRef.current) return;
        if (refreshAnalytics) setAnalyticsLoading(false);
        if (err?.code !== 'UNAUTHORIZED') {
          showToast(err?.message || 'เกิดข้อผิดพลาดในการเชื่อมต่อ', 'error');
        }
      } finally {
        if (seq === reqSeqRef.current) {
          setLoading(false);
        }
      }
    },
    [pageSize, showToast]
  );

  useEffect(() => {
    fetchReport(todayStr, todayStr, 1, 10, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const applyPreset = (preset) => {
    const now = new Date();
    let end = formatLocalDate(now);
    let start = end;

    if (preset === 'YESTERDAY') {
      const y = new Date(now);
      y.setDate(y.getDate() - 1);
      start = formatLocalDate(y);
      end = start;
    } else if (preset === '7DAYS') {
      const d = new Date(now);
      d.setDate(d.getDate() - 6);
      start = formatLocalDate(d);
    } else if (preset === '30DAYS') {
      const d = new Date(now);
      d.setDate(d.getDate() - 29);
      start = formatLocalDate(d);
    } else if (preset === 'MONTH') {
      const firstOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);
      start = formatLocalDate(firstOfMonth);
    }

    setActivePreset(preset);
    setStartDate(start);
    setEndDate(end);
    setPage(1);
    setProdPage(1);
    fetchReport(start, end, 1, pageSize, true);
  };

  const handleManualSearch = (e) => {
    e.preventDefault();
    setActivePreset('CUSTOM');
    setPage(1);
    setProdPage(1);
    fetchReport(startDate, endDate, 1, pageSize, true);
  };

  const handlePageChange = (nextPage) => {
    setPage(nextPage);
    fetchReport(startDate, endDate, nextPage, pageSize, false);
  };

  const handlePageSizeChange = (nextSize) => {
    setPageSize(nextSize);
    setPage(1);
    fetchReport(startDate, endDate, 1, nextSize, false);
  };

  // ข้อมูลภาพรวมจาก analytics (fallback เป็น summary ระหว่างรอ)
  const overview = useMemo(() => {
    if (analytics?.overview) return analytics.overview;
    const rev = Number(summary.totalRevenue || 0);
    const bills = Number(summary.totalBills || 0);
    const qty = Number(summary.totalQty || 0);
    const rangeInfo = enumerateDateStrings(startDate, endDate, 62);
    return {
      totalRevenue: rev,
      totalGross: Number(summary.totalGross || 0),
      totalDiscount: Number(summary.totalDiscount || 0),
      totalQty: qty,
      totalBills: bills,
      cancelledBills: 0,
      avgBillValue: bills > 0 ? rev / bills : 0,
      avgItemsPerBill: bills > 0 ? Math.round((qty / bills) * 10) / 10 : 0,
      daysInRange: rangeInfo.daysInRange,
      activeSaleDays: bills > 0 ? 1 : 0,
      avgDailyRevenue:
        rangeInfo.daysInRange > 0 ? rev / rangeInfo.daysInRange : 0,
      uniqueProductsSold: 0,
      totalWasteQty: 0,
      totalWasteValue: 0,
      totalWasteIncidents: 0,
      uniqueProductsWasted: 0,
      totalStockOutQty: 0,
      totalStockOutValue: 0,
      totalStockOutIncidents: 0,
      wasteQtyRate: 0,
      wasteToRevenueRate: 0,
    };
  }, [analytics, summary, startDate, endDate]);

  const productStats = useMemo(
    () => (Array.isArray(analytics?.productStats) ? analytics.productStats : []),
    [analytics]
  );

  const categoryStats = useMemo(
    () => (Array.isArray(analytics?.categoryStats) ? analytics.categoryStats : []),
    [analytics]
  );

  const dailyTrend = useMemo(
    () => (Array.isArray(analytics?.dailyTrend) ? analytics.dailyTrend : []),
    [analytics]
  );

  const hourlyBreakdown = useMemo(
    () =>
      Array.isArray(analytics?.hourlyBreakdown)
        ? analytics.hourlyBreakdown
        : [],
    [analytics]
  );

  const reasonBreakdown = useMemo(
    () =>
      Array.isArray(analytics?.reasonBreakdown)
        ? analytics.reasonBreakdown
        : [],
    [analytics]
  );

  // 1. สินค้าขายดี (เรียงตามจำนวนชิ้นที่ขายได้มากที่สุด)
  const bestSellingProducts = useMemo(() => {
    return productStats
      .filter((p) => p.soldQty > 0)
      .sort(
        (a, b) =>
          b.soldQty - a.soldQty ||
          b.revenue - a.revenue ||
          a.product_name.localeCompare(b.product_name, 'th')
      );
  }, [productStats]);

  // 2. สินค้าทำเงิน (เรียงตามยอดขายสุทธิสูงสุด)
  const topRevenueProducts = useMemo(() => {
    return productStats
      .filter((p) => p.revenue > 0 || p.soldQty > 0)
      .sort(
        (a, b) =>
          b.revenue - a.revenue ||
          b.soldQty - a.soldQty ||
          a.product_name.localeCompare(b.product_name, 'th')
      );
  }, [productStats]);

  // 3. สินค้าเสียบ่อย (เลือกได้ระหว่าง ของเสีย/หมดอายุ หรือ ตัดสต็อกทั้งหมด)
  const frequentWasteProducts = useMemo(() => {
    const isWasteOnly = wasteScope === 'WASTE_ONLY';
    return productStats
      .map((p) => {
        const outQty = isWasteOnly ? p.wasteQty : p.allOutQty;
        const outIncidents = isWasteOnly ? p.wasteIncidents : p.allOutIncidents;
        const outValue = isWasteOnly ? p.wasteValue : p.allOutValue;
        const outRate = isWasteOnly ? p.wasteRate : p.allOutRate;
        const outReasons = isWasteOnly ? p.wasteReasons : p.allOutReasons;
        return {
          ...p,
          displayOutQty: outQty,
          displayOutIncidents: outIncidents,
          displayOutValue: outValue,
          displayOutRate: outRate,
          displayReasons: Array.isArray(outReasons) ? outReasons : [],
        };
      })
      .filter((p) => p.displayOutQty > 0)
      .sort((a, b) => {
        if (wasteSortBy === 'INCIDENTS') {
          return (
            b.displayOutIncidents - a.displayOutIncidents ||
            b.displayOutQty - a.displayOutQty ||
            b.displayOutValue - a.displayOutValue
          );
        }
        if (wasteSortBy === 'VALUE') {
          return (
            b.displayOutValue - a.displayOutValue ||
            b.displayOutQty - a.displayOutQty
          );
        }
        return (
          b.displayOutQty - a.displayOutQty ||
          b.displayOutIncidents - a.displayOutIncidents ||
          b.displayOutValue - a.displayOutValue
        );
      });
  }, [productStats, wasteScope, wasteSortBy]);

  // ไฮไลต์สรุปด่วนสำหรับผู้บริหาร
  const peakHighlight = useMemo(() => {
    if (startDate === endDate) {
      if (hourlyBreakdown.length === 0) return null;
      const bestHour = [...hourlyBreakdown].sort(
        (a, b) => b.revenue - a.revenue || b.qty - a.qty
      )[0];
      return bestHour
        ? {
            label: 'ช่วงเวลาขายดีสุด',
            title: `${bestHour.hour} น.`,
            sub: `฿${formatMoney(bestHour.revenue)} (${bestHour.bills} บิล)`,
          }
        : null;
    }
    const activeDays = dailyTrend.filter((d) => d.revenue > 0 || d.qty > 0);
    if (activeDays.length === 0) return null;
    const bestDay = [...activeDays].sort(
      (a, b) => b.revenue - a.revenue || b.qty - a.qty
    )[0];
    return bestDay
      ? {
          label: 'วันที่ขายดีที่สุด',
          title: formatShortThaiDate(bestDay.date),
          sub: `฿${formatMoney(bestDay.revenue)} (${bestDay.qty.toLocaleString('th-TH')} ชิ้น)`,
        }
      : null;
  }, [startDate, endDate, hourlyBreakdown, dailyTrend]);

  // โหมดกราฟ (วันเดียวแสดงรายชั่วโมงอัตโนมัติ หลายวันแสดงรายวัน)
  const effectiveChartMode = useMemo(() => {
    if (chartMode !== 'AUTO') return chartMode;
    return startDate === endDate ? 'HOURLY' : 'DAILY';
  }, [chartMode, startDate, endDate]);

  // รวมรายการสินค้าสำหรับตารางสรุปรายสินค้า (รองรับแสดงสินค้าที่ขายได้ 0 ชิ้น)
  const mergedProductRows = useMemo(() => {
    const isWasteOnly = wasteScope === 'WASTE_ONLY';
    const map = {};
    productStats.forEach((p) => {
      map[p.product_id] = {
        ...p,
        displayOutQty: isWasteOnly ? p.wasteQty : p.allOutQty,
        displayOutIncidents: isWasteOnly ? p.wasteIncidents : p.allOutIncidents,
        displayOutValue: isWasteOnly ? p.wasteValue : p.allOutValue,
        displayOutRate: isWasteOnly ? p.wasteRate : p.allOutRate,
        displayReasons: isWasteOnly
          ? p.wasteReasons || []
          : p.allOutReasons || [],
      };
    });

    if (includeZeroProducts) {
      products.forEach((prod) => {
        if (!map[prod.product_id]) {
          map[prod.product_id] = {
            product_id: prod.product_id,
            product_name: prod.name,
            category: prod.category || 'ทั่วไป',
            unit_price: Number(prod.price) || 0,
            status: prod.status || 'active',
            soldQty: 0,
            grossSales: 0,
            discount: 0,
            revenue: 0,
            billCount: 0,
            wasteQty: 0,
            wasteIncidents: 0,
            wasteValue: 0,
            allOutQty: 0,
            allOutIncidents: 0,
            allOutValue: 0,
            qtyShare: 0,
            revenueShare: 0,
            displayOutQty: 0,
            displayOutIncidents: 0,
            displayOutValue: 0,
            displayOutRate: 0,
            displayReasons: [],
          };
        }
      });
    }

    const q = prodSearch.trim().toLowerCase();
    const filtered = Object.values(map).filter((item) => {
      const matchSearch =
        !q ||
        item.product_name.toLowerCase().includes(q) ||
        item.product_id.toLowerCase().includes(q) ||
        (item.category || '').toLowerCase().includes(q);
      const matchCat =
        prodCatFilter === 'ALL' || item.category === prodCatFilter;
      return matchSearch && matchCat;
    });

    filtered.sort((a, b) => {
      if (prodSortBy === 'QTY') {
        return (
          b.soldQty - a.soldQty ||
          b.revenue - a.revenue ||
          a.product_name.localeCompare(b.product_name, 'th')
        );
      }
      if (prodSortBy === 'WASTE_QTY') {
        return (
          b.displayOutQty - a.displayOutQty ||
          b.displayOutValue - a.displayOutValue ||
          b.soldQty - a.soldQty
        );
      }
      if (prodSortBy === 'WASTE_RATE') {
        return (
          b.displayOutRate - a.displayOutRate ||
          b.displayOutQty - a.displayOutQty ||
          b.soldQty - a.soldQty
        );
      }
      if (prodSortBy === 'ZERO_FIRST') {
        return (
          a.soldQty - b.soldQty ||
          b.displayOutQty - a.displayOutQty ||
          a.product_name.localeCompare(b.product_name, 'th')
        );
      }
      // default: REVENUE (ทำเงินสูงสุด)
      return (
        b.revenue - a.revenue ||
        b.soldQty - a.soldQty ||
        a.product_name.localeCompare(b.product_name, 'th')
      );
    });

    return filtered;
  }, [
    productStats,
    products,
    includeZeroProducts,
    wasteScope,
    prodSearch,
    prodCatFilter,
    prodSortBy,
  ]);

  const availableCategories = useMemo(() => {
    const set = new Set();
    products.forEach((p) => {
      if (p.category) set.add(p.category);
    });
    productStats.forEach((p) => {
      if (p.category && p.category !== '-') set.add(p.category);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'th'));
  }, [products, productStats]);

  useEffect(() => {
    setProdPage(1);
  }, [prodSearch, prodCatFilter, prodSortBy, includeZeroProducts, wasteScope]);

  const prodTotalPages = Math.max(
    1,
    Math.ceil(mergedProductRows.length / prodPageSize)
  );
  const safeProdPage = Math.min(prodPage, prodTotalPages);
  const pagedProductRows = useMemo(
    () =>
      mergedProductRows.slice(
        (safeProdPage - 1) * prodPageSize,
        safeProdPage * prodPageSize
      ),
    [mergedProductRows, safeProdPage, prodPageSize]
  );

  // ส่งออก CSV สรุปผลงานรายสินค้า (ขายดี / ทำเงิน / ของเสีย)
  const handleExportProductSummaryCsv = () => {
    if (mergedProductRows.length === 0) {
      showToast('ไม่มีข้อมูลสรุปรายสินค้าสำหรับส่งออก', 'error');
      return;
    }

    const escapeCsv = (val) => {
      const str = String(val ?? '');
      if (/[",\n]/.test(str)) {
        return `"${str.replace(/"/g, '""')}"`;
      }
      return str;
    };

    const headers = [
      'รหัสสินค้า (product_id)',
      'ชื่อสินค้า (product_name)',
      'หมวดหมู่ (category)',
      'ราคาต่อหน่วย (unit_price)',
      'จำนวนที่ขาย (sold_qty)',
      'สัดส่วนจำนวนขาย (%)',
      'ยอดขายก่อนลด (gross_sales)',
      'ส่วนลดรวม (discount)',
      'ยอดขายสุทธิ/ทำเงิน (net_revenue)',
      'สัดส่วนรายได้ (%)',
      'จำนวนบิลที่ซื้อ (bills)',
      'ของเสีย/หมดอายุ (waste_qty)',
      'จำนวนครั้งที่ตัดเสีย (waste_incidents)',
      'มูลค่าสูญเสียของเสีย (waste_value)',
      'อัตราของเสีย (%)',
      'สาเหตุของเสียหลัก',
      'ตัดสต็อกรวมทุกสาเหตุ (all_stock_out_qty)',
    ];

    const csvLines = [
      headers.map(escapeCsv).join(','),
      ...mergedProductRows.map((p) =>
        [
          p.product_id,
          p.product_name,
          p.category,
          p.unit_price,
          p.soldQty,
          p.qtyShare,
          p.grossSales,
          p.discount,
          p.revenue,
          p.revenueShare,
          p.billCount,
          p.wasteQty,
          p.wasteIncidents,
          p.wasteValue,
          p.wasteRate ?? 0,
          (p.wasteReasons || [])
            .map((r) => `${r.reason} (${r.qty})`)
            .join('; '),
          p.allOutQty,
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
    link.download = `sirigreen-product-summary-${startDate}_to_${endDate}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);

    showToast(
      `ดาวน์โหลดสรุปรายสินค้า CSV (${mergedProductRows.length} รายการ) เรียบร้อยแล้ว`
    );
  };

  // ดึงข้อมูลบิลขายครบทุกหน้าในช่วงวันที่เพื่อส่งออกเป็นไฟล์ CSV
  const handleExportBillsCsv = async () => {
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

  // ส่งออกไฟล์ Excel (.xlsx) สรุปยอดขายรายวันทีละแถว (เช่น วันที่ 1-31) + รายสินค้า + หมวดหมู่ + รายบิล
  const handleExportExcel = async () => {
    if (!startDate || !endDate) {
      showToast('กรุณาเลือกวันที่เริ่มต้นและวันที่สิ้นสุด', 'error');
      return;
    }
    if (startDate > endDate) {
      showToast('วันที่เริ่มต้นต้องไม่มากกว่าวันที่สิ้นสุด', 'error');
      return;
    }

    setExportingExcel(true);
    try {
      const [allSalesRes, stockOutItems] = await Promise.all([
        totalItems > sales.length
          ? api.getSalesReport(startDate, endDate, { exportAll: true })
          : Promise.resolve({ success: true, sales }),
        fetchAllStockOutInRange(startDate, endDate).catch(() => []),
      ]);

      const allSales = Array.isArray(allSalesRes?.sales)
        ? allSalesRes.sales
        : sales;

      const fullAnalytics = buildClientSalesAnalytics(
        startDate,
        endDate,
        productsRef.current,
        allSales,
        stockOutItems
      );

      // สร้างแถวรายวันให้ครบทุกวันตั้งแต่ startDate ถึง endDate (รองรับสูงสุด 366 วัน)
      const rangeAll = enumerateDateStrings(startDate, endDate, 366);
      const dayMap = {};
      (fullAnalytics.dailyTrend || []).forEach((d) => {
        dayMap[d.date] = d;
      });

      const orderedDates =
        rangeAll.dates.length > 0
          ? rangeAll.dates
          : (fullAnalytics.dailyTrend || []).map((d) => d.date).sort();

      const dailyData = orderedDates.map((dStr) => {
        const found = dayMap[dStr];
        if (found) return found;
        return {
          date: dStr,
          revenue: 0,
          gross: 0,
          discount: 0,
          qty: 0,
          bills: 0,
          wasteQty: 0,
          wasteValue: 0,
          allOutQty: 0,
          allOutValue: 0,
        };
      });

      const nowStr = new Date().toLocaleString('th-TH', {
        dateStyle: 'medium',
        timeStyle: 'short',
      });

      // ---------------- Sheet 1: สรุปรายวัน ----------------
      const dailyStartRow = 5;
      const dailyEndRow = dailyStartRow + Math.max(0, dailyData.length - 1);

      let sumBills = 0;
      let sumQty = 0;
      let sumGross = 0;
      let sumDiscount = 0;
      let sumRevenue = 0;
      let sumWasteQty = 0;
      let sumWasteVal = 0;
      let sumAllOutQty = 0;

      const dailyRows = [
        [
          {
            v: `รายงานสรุปยอดขายรายวัน (Sirigreen)`,
            s: XLS_STYLE.TITLE,
          },
        ],
        [
          {
            v: `ช่วงวันที่: ${formatThaiFullDate(startDate)} ถึง ${formatThaiFullDate(endDate)} (${dailyData.length} วัน) | สร้างเมื่อ: ${nowStr}`,
            s: XLS_STYLE.SUBTITLE,
          },
        ],
        [],
        [
          { v: 'วันที่', s: XLS_STYLE.HEADER },
          { v: 'วัน / เดือน / ปี', s: XLS_STYLE.HEADER },
          { v: 'สถานะ', s: XLS_STYLE.HEADER },
          { v: 'จำนวนบิล', s: XLS_STYLE.HEADER },
          { v: 'จำนวนชิ้นที่ขาย', s: XLS_STYLE.HEADER },
          { v: 'ยอดขายก่อนลด (บาท)', s: XLS_STYLE.HEADER },
          { v: 'ส่วนลดรวม (บาท)', s: XLS_STYLE.HEADER },
          { v: 'ยอดขายสุทธิ (บาท)', s: XLS_STYLE.HEADER },
          { v: 'เฉลี่ยต่อบิล (บาท)', s: XLS_STYLE.HEADER },
          { v: 'ของเสีย/หมดอายุ (ชิ้น)', s: XLS_STYLE.HEADER },
          { v: 'มูลค่าของเสียประมาณการ (บาท)', s: XLS_STYLE.HEADER },
          { v: 'ตัดสต็อกรวม (ชิ้น)', s: XLS_STYLE.HEADER },
        ],
        ...dailyData.map((d) => {
          const bills = Number(d.bills) || 0;
          const qty = Number(d.qty) || 0;
          const gross = Number(d.gross) || 0;
          const disc = Number(d.discount) || 0;
          const rev = Number(d.revenue) || 0;
          const avgBill = bills > 0 ? Math.round((rev / bills) * 100) / 100 : 0;
          const wasteQty = Number(d.wasteQty) || 0;
          const wasteVal = Number(d.wasteValue) || 0;
          const allOutQty = Number(d.allOutQty) || 0;
          const hasSale = bills > 0 || qty > 0 || rev > 0;

          sumBills += bills;
          sumQty += qty;
          sumGross += gross;
          sumDiscount += disc;
          sumRevenue += rev;
          sumWasteQty += wasteQty;
          sumWasteVal += wasteVal;
          sumAllOutQty += allOutQty;

          return [
            { v: d.date, s: XLS_STYLE.CENTER },
            { v: formatThaiFullDate(d.date), s: XLS_STYLE.TEXT },
            {
              v: hasSale ? 'มียอดขาย' : 'ไม่มียอดขาย',
              s: XLS_STYLE.CENTER,
            },
            { v: bills, t: 'n', s: XLS_STYLE.INT },
            { v: qty, t: 'n', s: XLS_STYLE.INT },
            { v: gross, t: 'n', s: XLS_STYLE.MONEY },
            { v: disc, t: 'n', s: XLS_STYLE.MONEY },
            { v: rev, t: 'n', s: XLS_STYLE.MONEY },
            { v: avgBill, t: 'n', s: XLS_STYLE.MONEY },
            { v: wasteQty, t: 'n', s: XLS_STYLE.INT },
            { v: wasteVal, t: 'n', s: XLS_STYLE.MONEY },
            { v: allOutQty, t: 'n', s: XLS_STYLE.INT },
          ];
        }),
      ];

      if (dailyData.length > 0) {
        const totalAvgBill =
          sumBills > 0 ? Math.round((sumRevenue / sumBills) * 100) / 100 : 0;
        dailyRows.push([
          { v: 'รวมทั้งหมด', s: XLS_STYLE.TOTAL_LABEL },
          { v: `${dailyData.length} วัน`, s: XLS_STYLE.TOTAL_LABEL },
          { v: '', s: XLS_STYLE.TOTAL_LABEL },
          {
            f: `SUM(D${dailyStartRow}:D${dailyEndRow})`,
            v: sumBills,
            s: XLS_STYLE.TOTAL_INT,
          },
          {
            f: `SUM(E${dailyStartRow}:E${dailyEndRow})`,
            v: sumQty,
            s: XLS_STYLE.TOTAL_INT,
          },
          {
            f: `SUM(F${dailyStartRow}:F${dailyEndRow})`,
            v: Math.round(sumGross * 100) / 100,
            s: XLS_STYLE.TOTAL_MONEY,
          },
          {
            f: `SUM(G${dailyStartRow}:G${dailyEndRow})`,
            v: Math.round(sumDiscount * 100) / 100,
            s: XLS_STYLE.TOTAL_MONEY,
          },
          {
            f: `SUM(H${dailyStartRow}:H${dailyEndRow})`,
            v: Math.round(sumRevenue * 100) / 100,
            s: XLS_STYLE.TOTAL_MONEY,
          },
          { v: totalAvgBill, t: 'n', s: XLS_STYLE.TOTAL_MONEY },
          {
            f: `SUM(J${dailyStartRow}:J${dailyEndRow})`,
            v: sumWasteQty,
            s: XLS_STYLE.TOTAL_INT,
          },
          {
            f: `SUM(K${dailyStartRow}:K${dailyEndRow})`,
            v: Math.round(sumWasteVal * 100) / 100,
            s: XLS_STYLE.TOTAL_MONEY,
          },
          {
            f: `SUM(L${dailyStartRow}:L${dailyEndRow})`,
            v: sumAllOutQty,
            s: XLS_STYLE.TOTAL_INT,
          },
        ]);
      }

      // ---------------- Sheet 2: สรุปรายสินค้า ----------------
      const prodSorted = [...(fullAnalytics.productStats || [])].sort(
        (a, b) =>
          b.revenue - a.revenue ||
          b.soldQty - a.soldQty ||
          a.product_name.localeCompare(b.product_name, 'th')
      );

      const prodStartRow = 5;
      const prodEndRow = prodStartRow + Math.max(0, prodSorted.length - 1);
      const prodRows = [
        [
          {
            v: 'สรุปผลงานรายสินค้า (ขายดี / ทำเงิน / ของเสีย)',
            s: XLS_STYLE.TITLE,
          },
        ],
        [
          {
            v: `ช่วงวันที่: ${formatThaiFullDate(startDate)} ถึง ${formatThaiFullDate(endDate)}`,
            s: XLS_STYLE.SUBTITLE,
          },
        ],
        [],
        [
          { v: 'อันดับ', s: XLS_STYLE.HEADER },
          { v: 'รหัสสินค้า', s: XLS_STYLE.HEADER },
          { v: 'ชื่อสินค้า', s: XLS_STYLE.HEADER },
          { v: 'หมวดหมู่', s: XLS_STYLE.HEADER },
          { v: 'ราคา/หน่วย (บาท)', s: XLS_STYLE.HEADER },
          { v: 'จำนวนขาย (ชิ้น)', s: XLS_STYLE.HEADER },
          { v: 'สัดส่วนขาย (%)', s: XLS_STYLE.HEADER },
          { v: 'ส่วนลดรวม (บาท)', s: XLS_STYLE.HEADER },
          { v: 'ยอดทำเงินสุทธิ (บาท)', s: XLS_STYLE.HEADER },
          { v: 'สัดส่วนรายได้ (%)', s: XLS_STYLE.HEADER },
          { v: 'จำนวนบิล', s: XLS_STYLE.HEADER },
          { v: 'ของเสีย (ชิ้น)', s: XLS_STYLE.HEADER },
          { v: 'ครั้งที่ตัดเสีย', s: XLS_STYLE.HEADER },
          { v: 'มูลค่าของเสีย (บาท)', s: XLS_STYLE.HEADER },
          { v: 'อัตราของเสีย (%)', s: XLS_STYLE.HEADER },
          { v: 'สาเหตุของเสียหลัก', s: XLS_STYLE.HEADER },
        ],
        ...prodSorted.map((p, idx) => [
          { v: idx + 1, t: 'n', s: XLS_STYLE.CENTER },
          { v: p.product_id, s: XLS_STYLE.CENTER },
          { v: p.product_name, s: XLS_STYLE.TEXT },
          { v: p.category, s: XLS_STYLE.TEXT },
          { v: Number(p.unit_price) || 0, t: 'n', s: XLS_STYLE.MONEY },
          { v: Number(p.soldQty) || 0, t: 'n', s: XLS_STYLE.INT },
          { v: Number(p.qtyShare) || 0, t: 'n', s: XLS_STYLE.PERCENT },
          { v: Number(p.discount) || 0, t: 'n', s: XLS_STYLE.MONEY },
          { v: Number(p.revenue) || 0, t: 'n', s: XLS_STYLE.MONEY },
          { v: Number(p.revenueShare) || 0, t: 'n', s: XLS_STYLE.PERCENT },
          { v: Number(p.billCount) || 0, t: 'n', s: XLS_STYLE.INT },
          { v: Number(p.wasteQty) || 0, t: 'n', s: XLS_STYLE.INT },
          { v: Number(p.wasteIncidents) || 0, t: 'n', s: XLS_STYLE.INT },
          { v: Number(p.wasteValue) || 0, t: 'n', s: XLS_STYLE.MONEY },
          { v: Number(p.wasteRate) || 0, t: 'n', s: XLS_STYLE.PERCENT },
          {
            v: (p.wasteReasons || [])
              .map((r) => `${r.reason} (${r.qty})`)
              .join(', '),
            s: XLS_STYLE.TEXT,
          },
        ]),
      ];

      if (prodSorted.length > 0) {
        const pTotalQty = prodSorted.reduce((a, p) => a + (p.soldQty || 0), 0);
        const pTotalDisc = prodSorted.reduce(
          (a, p) => a + (p.discount || 0),
          0
        );
        const pTotalRev = prodSorted.reduce((a, p) => a + (p.revenue || 0), 0);
        const pTotalWaste = prodSorted.reduce(
          (a, p) => a + (p.wasteQty || 0),
          0
        );
        const pTotalWasteVal = prodSorted.reduce(
          (a, p) => a + (p.wasteValue || 0),
          0
        );
        prodRows.push([
          { v: 'รวมทั้งหมด', s: XLS_STYLE.TOTAL_LABEL },
          { v: '', s: XLS_STYLE.TOTAL_LABEL },
          { v: `${prodSorted.length} รายการ`, s: XLS_STYLE.TOTAL_LABEL },
          { v: '', s: XLS_STYLE.TOTAL_LABEL },
          { v: '', s: XLS_STYLE.TOTAL_LABEL },
          {
            f: `SUM(F${prodStartRow}:F${prodEndRow})`,
            v: pTotalQty,
            s: XLS_STYLE.TOTAL_INT,
          },
          { v: pTotalQty > 0 ? 100 : 0, t: 'n', s: XLS_STYLE.TOTAL_PERCENT },
          {
            f: `SUM(H${prodStartRow}:H${prodEndRow})`,
            v: Math.round(pTotalDisc * 100) / 100,
            s: XLS_STYLE.TOTAL_MONEY,
          },
          {
            f: `SUM(I${prodStartRow}:I${prodEndRow})`,
            v: Math.round(pTotalRev * 100) / 100,
            s: XLS_STYLE.TOTAL_MONEY,
          },
          { v: pTotalRev > 0 ? 100 : 0, t: 'n', s: XLS_STYLE.TOTAL_PERCENT },
          { v: '', s: XLS_STYLE.TOTAL_LABEL },
          {
            f: `SUM(L${prodStartRow}:L${prodEndRow})`,
            v: pTotalWaste,
            s: XLS_STYLE.TOTAL_INT,
          },
          { v: '', s: XLS_STYLE.TOTAL_LABEL },
          {
            f: `SUM(N${prodStartRow}:N${prodEndRow})`,
            v: Math.round(pTotalWasteVal * 100) / 100,
            s: XLS_STYLE.TOTAL_MONEY,
          },
          { v: '', s: XLS_STYLE.TOTAL_LABEL },
          { v: '', s: XLS_STYLE.TOTAL_LABEL },
        ]);
      }

      // ---------------- Sheet 3: สรุปหมวดหมู่ ----------------
      const catList = fullAnalytics.categoryStats || [];
      const catRows = [
        [{ v: 'สรุปยอดขายแยกตามหมวดหมู่สินค้า', s: XLS_STYLE.TITLE }],
        [
          {
            v: `ช่วงวันที่: ${formatThaiFullDate(startDate)} ถึง ${formatThaiFullDate(endDate)}`,
            s: XLS_STYLE.SUBTITLE,
          },
        ],
        [],
        [
          { v: 'หมวดหมู่สินค้า', s: XLS_STYLE.HEADER },
          { v: 'จำนวนขาย (ชิ้น)', s: XLS_STYLE.HEADER },
          { v: 'สัดส่วนขาย (%)', s: XLS_STYLE.HEADER },
          { v: 'ยอดขายสุทธิ (บาท)', s: XLS_STYLE.HEADER },
          { v: 'สัดส่วนรายได้ (%)', s: XLS_STYLE.HEADER },
          { v: 'ส่วนลดรวม (บาท)', s: XLS_STYLE.HEADER },
          { v: 'ของเสีย (ชิ้น)', s: XLS_STYLE.HEADER },
          { v: 'มูลค่าของเสีย (บาท)', s: XLS_STYLE.HEADER },
        ],
        ...catList.map((c) => [
          { v: c.category, s: XLS_STYLE.TEXT },
          { v: Number(c.soldQty) || 0, t: 'n', s: XLS_STYLE.INT },
          { v: Number(c.qtyShare) || 0, t: 'n', s: XLS_STYLE.PERCENT },
          { v: Number(c.revenue) || 0, t: 'n', s: XLS_STYLE.MONEY },
          { v: Number(c.revenueShare) || 0, t: 'n', s: XLS_STYLE.PERCENT },
          { v: Number(c.discount) || 0, t: 'n', s: XLS_STYLE.MONEY },
          { v: Number(c.wasteQty) || 0, t: 'n', s: XLS_STYLE.INT },
          { v: Number(c.wasteValue) || 0, t: 'n', s: XLS_STYLE.MONEY },
        ]),
      ];

      // ---------------- Sheet 4: รายการขายรายบิล ----------------
      const billRows = [
        [{ v: 'ประวัติรายการขายรายบิล (รายละเอียดครบทุกรายการ)', s: XLS_STYLE.TITLE }],
        [
          {
            v: `ช่วงวันที่: ${formatThaiFullDate(startDate)} ถึง ${formatThaiFullDate(endDate)} (${allSales.length} รายการ)`,
            s: XLS_STYLE.SUBTITLE,
          },
        ],
        [],
        [
          { v: 'เลขที่บิล', s: XLS_STYLE.HEADER },
          { v: 'วันที่', s: XLS_STYLE.HEADER },
          { v: 'เวลา', s: XLS_STYLE.HEADER },
          { v: 'รหัสสินค้า', s: XLS_STYLE.HEADER },
          { v: 'ชื่อสินค้า', s: XLS_STYLE.HEADER },
          { v: 'หมวดหมู่', s: XLS_STYLE.HEADER },
          { v: 'จำนวน', s: XLS_STYLE.HEADER },
          { v: 'ราคา/หน่วย (บาท)', s: XLS_STYLE.HEADER },
          { v: 'ส่วนลด (บาท)', s: XLS_STYLE.HEADER },
          { v: 'ยอดสุทธิ (บาท)', s: XLS_STYLE.HEADER },
          { v: 'ผู้ขาย', s: XLS_STYLE.HEADER },
          { v: 'สถานะบิล', s: XLS_STYLE.HEADER },
          { v: 'ผู้แก้ไขล่าสุด', s: XLS_STYLE.HEADER },
        ],
        ...allSales.map((r) => [
          { v: r.bill_id || '-', s: XLS_STYLE.CENTER },
          { v: r.date || '', s: XLS_STYLE.CENTER },
          { v: r.time || '', s: XLS_STYLE.CENTER },
          { v: r.product_id || '', s: XLS_STYLE.CENTER },
          { v: r.product_name || '', s: XLS_STYLE.TEXT },
          { v: r.category || '', s: XLS_STYLE.TEXT },
          { v: Number(r.qty) || 0, t: 'n', s: XLS_STYLE.INT },
          { v: Number(r.unit_price) || 0, t: 'n', s: XLS_STYLE.MONEY },
          { v: Number(r.discount) || 0, t: 'n', s: XLS_STYLE.MONEY },
          { v: Number(r.total_price) || 0, t: 'n', s: XLS_STYLE.MONEY },
          { v: r.seller || '', s: XLS_STYLE.TEXT },
          {
            v: r.status === 'cancelled' ? 'ยกเลิกแล้ว' : 'สำเร็จ',
            s: XLS_STYLE.CENTER,
          },
          { v: r.edited_by || '', s: XLS_STYLE.TEXT },
        ]),
      ];

      downloadXlsx(`sirigreen-sales-report-${startDate}_to_${endDate}.xlsx`, [
        {
          name: 'สรุปรายวัน',
          rows: dailyRows,
          colWidths: [14, 18, 14, 12, 16, 19, 16, 19, 17, 19, 24, 16],
          merges: ['A1:L1', 'A2:L2'],
          freezeRow: 4,
          rowHeights: { 1: 26, 2: 20, 4: 30 },
        },
        {
          name: 'สรุปรายสินค้า',
          rows: prodRows,
          colWidths: [8, 12, 28, 16, 16, 15, 14, 16, 19, 16, 11, 13, 13, 18, 15, 28],
          merges: ['A1:P1', 'A2:P2'],
          freezeRow: 4,
          rowHeights: { 1: 26, 2: 20, 4: 30 },
        },
        {
          name: 'สรุปหมวดหมู่',
          rows: catRows,
          colWidths: [22, 16, 15, 19, 17, 16, 14, 18],
          merges: ['A1:H1', 'A2:H2'],
          freezeRow: 4,
          rowHeights: { 1: 26, 2: 20, 4: 30 },
        },
        {
          name: 'รายการขายรายบิล',
          rows: billRows,
          colWidths: [20, 13, 11, 12, 28, 16, 10, 16, 14, 16, 16, 13, 16],
          merges: ['A1:M1', 'A2:M2'],
          freezeRow: 4,
          rowHeights: { 1: 26, 2: 20, 4: 30 },
        },
      ]);

      showToast(
        `ดาวน์โหลดไฟล์ Excel สรุปรายวัน (${dailyData.length} วัน) เรียบร้อยแล้ว`
      );
    } catch (err) {
      if (err?.code !== 'UNAUTHORIZED') {
        showToast(err?.message || 'ส่งออกไฟล์ Excel ไม่สำเร็จ', 'error');
      }
    } finally {
      setExportingExcel(false);
    }
  };

  const totalDiscountVal = Number(overview.totalDiscount || 0);
  const totalGrossVal = Number(overview.totalGross || 0);
  const displayWasteQty =
    wasteScope === 'WASTE_ONLY'
      ? Number(overview.totalWasteQty || 0)
      : Number(overview.totalStockOutQty || 0);
  const displayWasteValue =
    wasteScope === 'WASTE_ONLY'
      ? Number(overview.totalWasteValue || 0)
      : Number(overview.totalStockOutValue || 0);
  const displayWasteIncidents =
    wasteScope === 'WASTE_ONLY'
      ? Number(overview.totalWasteIncidents || 0)
      : Number(overview.totalStockOutIncidents || 0);
  const displayWasteRate =
    overview.totalQty + displayWasteQty > 0
      ? Math.round(
          (displayWasteQty / (overview.totalQty + displayWasteQty)) * 1000
        ) / 10
      : 0;

  const topBestSeller = bestSellingProducts[0] || null;
  const topMoneyMaker = topRevenueProducts[0] || null;
  const topWastedItem = frequentWasteProducts[0] || null;

  const hasMoreRankings =
    bestSellingProducts.length > 5 ||
    topRevenueProducts.length > 5 ||
    frequentWasteProducts.length > 5;

  // คำนวณเพดานกราฟเพื่อให้สัดส่วนความสูงแท่งกราฟสวยงาม
  const maxDailyChartVal = useMemo(() => {
    let maxVal = 0;
    dailyTrend.forEach((d) => {
      const wVal = wasteScope === 'WASTE_ONLY' ? d.wasteValue : d.allOutValue;
      maxVal = Math.max(maxVal, d.revenue, wVal);
    });
    return maxVal > 0 ? maxVal : 1;
  }, [dailyTrend, wasteScope]);

  const maxHourlyRevenue = useMemo(() => {
    let maxVal = 0;
    hourlyBreakdown.forEach((h) => {
      maxVal = Math.max(maxVal, h.revenue);
    });
    return maxVal > 0 ? maxVal : 1;
  }, [hourlyBreakdown]);

  return (
    <div className="space-y-6">
      {/* แถบเลือกช่วงวันที่ + ปุ่มลัด + ปุ่ม Export CSV */}
      <div className="bg-white rounded-2xl p-4 sm:p-5 border border-slate-200/80 shadow-xs space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-semibold text-slate-500 mr-1">
              ช่วงเวลาด่วน:
            </span>
            {[
              { id: 'TODAY', label: 'วันนี้' },
              { id: 'YESTERDAY', label: 'เมื่อวาน' },
              { id: '7DAYS', label: '7 วันล่าสุด' },
              { id: '30DAYS', label: '30 วันล่าสุด' },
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

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={loading || analyticsLoading || exportingExcel}
              onClick={handleExportExcel}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs sm:text-sm font-semibold shadow-sm transition disabled:opacity-40"
            >
              {exportingExcel ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <FileSpreadsheet className="w-4 h-4" />
              )}
              <span>
                {exportingExcel
                  ? 'กำลังสร้าง Excel...'
                  : 'Export Excel (รายวัน)'}
              </span>
            </button>

            <button
              type="button"
              disabled={
                mergedProductRows.length === 0 || loading || analyticsLoading
              }
              onClick={handleExportProductSummaryCsv}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 text-xs sm:text-sm font-semibold transition disabled:opacity-40"
            >
              <Download className="w-4 h-4" />
              <span>Export สรุปสินค้า CSV</span>
            </button>

            <button
              type="button"
              disabled={totalItems === 0 || loading || exporting}
              onClick={handleExportBillsCsv}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-900 text-white text-xs sm:text-sm font-semibold transition disabled:opacity-40"
            >
              {exporting ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Download className="w-4 h-4" />
              )}
              <span>
                {exporting ? 'กำลังเตรียมไฟล์...' : 'Export รายการบิล CSV'}
              </span>
            </button>
          </div>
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
            disabled={loading || analyticsLoading}
            className="inline-flex items-center justify-center gap-2 py-2.5 px-5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold shadow-sm transition disabled:opacity-60"
          >
            {loading || analyticsLoading ? (
              <Loader2 className="w-4 h-4 animate-spin" />
            ) : (
              <Search className="w-4 h-4" />
            )}
            <span>ดูรายงานภาพรวม</span>
          </button>
        </form>
      </div>

      {/* ====================================================================
          ส่วนที่ 1: การ์ดสรุปภาพรวมหลัก 4 มิติ + แถบไฮไลต์ผู้บริหาร
      ==================================================================== */}
      <div className="space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
          {/* การ์ด 1: ยอดขายสุทธิ */}
          <div className="bg-white rounded-2xl p-5 border border-slate-200/80 shadow-xs flex items-start justify-between">
            <div className="min-w-0">
              <p className="text-xs font-medium text-slate-500">
                ยอดขายสุทธิ (รับจริง)
              </p>
              <p className="text-2xl font-bold text-emerald-700 mt-1">
                ฿{formatMoney(overview.totalRevenue)}
              </p>
              <div className="text-[11px] text-slate-500 mt-1.5 space-y-0.5">
                {overview.daysInRange > 1 && (
                  <div>
                    เฉลี่ยวันละ{' '}
                    <span className="font-semibold text-slate-700">
                      ฿{formatMoney(overview.avgDailyRevenue, 0)}
                    </span>{' '}
                    ({overview.daysInRange} วัน)
                  </div>
                )}
                {totalDiscountVal > 0 ? (
                  <div>
                    จากยอดเต็ม ฿{formatMoney(totalGrossVal)} •{' '}
                    <span className="text-rose-600 font-semibold">
                      ลด -฿{formatMoney(totalDiscountVal)}
                    </span>
                  </div>
                ) : (
                  <div className="text-slate-400">ไม่มีส่วนลดในช่วงเวลานี้</div>
                )}
              </div>
            </div>
            <div className="w-11 h-11 rounded-xl bg-emerald-100 text-emerald-700 flex items-center justify-center shrink-0">
              <Banknote className="w-6 h-6" />
            </div>
          </div>

          {/* การ์ด 2: จำนวนบิล & ยอดเฉลี่ยต่อบิล */}
          <div className="bg-white rounded-2xl p-5 border border-slate-200/80 shadow-xs flex items-start justify-between">
            <div className="min-w-0">
              <p className="text-xs font-medium text-slate-500">
                จำนวนบิลขายสำเร็จ
              </p>
              <p className="text-2xl font-bold text-slate-800 mt-1">
                {Number(overview.totalBills || 0).toLocaleString('th-TH')} บิล
              </p>
              <div className="text-[11px] text-slate-500 mt-1.5 space-y-0.5">
                <div>
                  เฉลี่ยต่อบิล{' '}
                  <span className="font-semibold text-sky-700">
                    ฿{formatMoney(overview.avgBillValue, 1)}
                  </span>{' '}
                  ({overview.avgItemsPerBill} ชิ้น/บิล)
                </div>
                {overview.cancelledBills > 0 && (
                  <div className="text-amber-700">
                    ยกเลิก {overview.cancelledBills} บิล (ไม่นับรวมยอด)
                  </div>
                )}
              </div>
            </div>
            <div className="w-11 h-11 rounded-xl bg-sky-100 text-sky-700 flex items-center justify-center shrink-0">
              <Receipt className="w-6 h-6" />
            </div>
          </div>

          {/* การ์ด 3: จำนวนชิ้นที่ขายออก */}
          <div className="bg-white rounded-2xl p-5 border border-slate-200/80 shadow-xs flex items-start justify-between">
            <div className="min-w-0">
              <p className="text-xs font-medium text-slate-500">
                จำนวนชิ้นที่ขายออก
              </p>
              <p className="text-2xl font-bold text-slate-800 mt-1">
                {Number(overview.totalQty || 0).toLocaleString('th-TH')} ชิ้น
              </p>
              <div className="text-[11px] text-slate-500 mt-1.5 space-y-0.5">
                <div>
                  ขายได้{' '}
                  <span className="font-semibold text-teal-700">
                    {Number(overview.uniqueProductsSold || 0).toLocaleString(
                      'th-TH'
                    )}{' '}
                    รายการสินค้า
                  </span>
                </div>
                {products.length > 0 && (
                  <div className="text-slate-400">
                    จากสินค้าในสาขา {products.length} รายการ
                  </div>
                )}
              </div>
            </div>
            <div className="w-11 h-11 rounded-xl bg-teal-100 text-teal-700 flex items-center justify-center shrink-0">
              <ShoppingBag className="w-6 h-6" />
            </div>
          </div>

          {/* การ์ด 4: สินค้าเสีย / ตัดสต็อกสูญเสีย */}
          <div
            className={`rounded-2xl p-5 border shadow-xs flex items-start justify-between ${
              displayWasteQty > 0
                ? 'bg-rose-50/40 border-rose-200'
                : 'bg-white border-slate-200/80'
            }`}
          >
            <div className="min-w-0">
              <p className="text-xs font-medium text-slate-500">
                {wasteScope === 'WASTE_ONLY'
                  ? 'ของเสีย / ชำรุด / หมดอายุ'
                  : 'ตัดสต็อกออกทั้งหมด'}
              </p>
              <p
                className={`text-2xl font-bold mt-1 ${
                  displayWasteQty > 0 ? 'text-rose-600' : 'text-slate-800'
                }`}
              >
                {displayWasteQty.toLocaleString('th-TH')} ชิ้น
              </p>
              <div className="text-[11px] text-slate-500 mt-1.5 space-y-0.5">
                {displayWasteQty > 0 ? (
                  <>
                    <div>
                      สูญเสียมูลค่าขาย{' '}
                      <span className="font-semibold text-rose-700">
                        ~฿{formatMoney(displayWasteValue)}
                      </span>
                    </div>
                    <div>
                      ตัดออก {displayWasteIncidents} ครั้ง • คิดเป็น{' '}
                      <span className="font-semibold text-rose-700">
                        {displayWasteRate}%
                      </span>{' '}
                      ของสินค้าออก
                    </div>
                  </>
                ) : (
                  <div className="text-emerald-700 font-medium">
                    ไม่มีรายการของเสียในช่วงเวลานี้
                  </div>
                )}
              </div>
            </div>
            <div
              className={`w-11 h-11 rounded-xl flex items-center justify-center shrink-0 ${
                displayWasteQty > 0
                  ? 'bg-rose-100 text-rose-600'
                  : 'bg-slate-100 text-slate-500'
              }`}
            >
              <PackageMinus className="w-6 h-6" />
            </div>
          </div>
        </div>

        {/* แถบสรุปไฮไลต์ภาพรวม (Executive Quick Insights) */}
        <div className="bg-gradient-to-r from-emerald-950 via-emerald-900 to-teal-900 text-white rounded-2xl p-4 sm:px-5 shadow-sm">
          <div className="flex items-center justify-between gap-2 mb-3">
            <div className="flex items-center gap-2">
              <TrendingUp className="w-4 h-4 text-emerald-300" />
              <h2 className="text-xs sm:text-sm font-bold tracking-wide text-emerald-100 uppercase">
                สรุปไฮไลต์ภาพรวม ({formatShortThaiDate(startDate)}
                {startDate !== endDate
                  ? ` – ${formatShortThaiDate(endDate)}`
                  : ''}
                )
              </h2>
            </div>
            {analyticsLoading && (
              <span className="inline-flex items-center gap-1.5 text-xs text-emerald-200">
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                กำลังวิเคราะห์ข้อมูล...
              </span>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="bg-white/10 backdrop-blur-sm rounded-xl p-3 border border-white/10">
              <div className="text-[11px] text-emerald-200 font-medium flex items-center gap-1.5">
                <Trophy className="w-3.5 h-3.5 text-amber-300" />
                <span>ขายดีอันดับ 1 (จำนวนชิ้น)</span>
              </div>
              {topBestSeller ? (
                <>
                  <div className="font-bold text-sm mt-1 truncate">
                    {topBestSeller.product_name}
                  </div>
                  <div className="text-xs text-emerald-200 mt-0.5">
                    {topBestSeller.soldQty.toLocaleString('th-TH')} ชิ้น (
                    {topBestSeller.qtyShare}% ของชิ้นที่ขาย)
                  </div>
                </>
              ) : (
                <div className="text-xs text-emerald-300/70 mt-1.5">
                  ยังไม่มียอดขาย
                </div>
              )}
            </div>

            <div className="bg-white/10 backdrop-blur-sm rounded-xl p-3 border border-white/10">
              <div className="text-[11px] text-emerald-200 font-medium flex items-center gap-1.5">
                <Banknote className="w-3.5 h-3.5 text-emerald-300" />
                <span>ทำเงินอันดับ 1 (ยอดสุทธิ)</span>
              </div>
              {topMoneyMaker ? (
                <>
                  <div className="font-bold text-sm mt-1 truncate">
                    {topMoneyMaker.product_name}
                  </div>
                  <div className="text-xs text-emerald-200 mt-0.5">
                    ฿{formatMoney(topMoneyMaker.revenue)} (
                    {topMoneyMaker.revenueShare}% ของรายได้)
                  </div>
                </>
              ) : (
                <div className="text-xs text-emerald-300/70 mt-1.5">
                  ยังไม่มียอดขาย
                </div>
              )}
            </div>

            <div className="bg-white/10 backdrop-blur-sm rounded-xl p-3 border border-white/10">
              <div className="text-[11px] text-emerald-200 font-medium flex items-center gap-1.5">
                <AlertTriangle className="w-3.5 h-3.5 text-rose-300" />
                <span>
                  {wasteScope === 'WASTE_ONLY'
                    ? 'สินค้าเสียสูงสุด'
                    : 'ตัดสต็อกออกสูงสุด'}
                </span>
              </div>
              {topWastedItem ? (
                <>
                  <div className="font-bold text-sm mt-1 truncate text-rose-100">
                    {topWastedItem.product_name}
                  </div>
                  <div className="text-xs text-rose-200 mt-0.5">
                    เสีย {topWastedItem.displayOutQty.toLocaleString('th-TH')}{' '}
                    ชิ้น ({topWastedItem.displayOutIncidents} ครั้ง • ~฿
                    {formatMoney(topWastedItem.displayOutValue)})
                  </div>
                </>
              ) : (
                <div className="text-xs text-emerald-200 mt-1.5">
                  ไม่พบของเสียในช่วงเวลานี้
                </div>
              )}
            </div>

            <div className="bg-white/10 backdrop-blur-sm rounded-xl p-3 border border-white/10">
              <div className="text-[11px] text-emerald-200 font-medium flex items-center gap-1.5">
                <Clock className="w-3.5 h-3.5 text-sky-300" />
                <span>{peakHighlight?.label || 'ช่วงเวลาขายดี'}</span>
              </div>
              {peakHighlight ? (
                <>
                  <div className="font-bold text-sm mt-1 truncate">
                    {peakHighlight.title}
                  </div>
                  <div className="text-xs text-emerald-200 mt-0.5">
                    {peakHighlight.sub}
                  </div>
                </>
              ) : (
                <div className="text-xs text-emerald-300/70 mt-1.5">
                  ยังไม่มีข้อมูลเปรียบเทียบ
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* ====================================================================
          ส่วนที่ 2: จัดอันดับ 3 แกนหลัก (สินค้าขายดี | สินค้าทำเงิน | สินค้าเสียบ่อย)
      ==================================================================== */}
      <div className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-bold text-slate-800 text-base flex items-center gap-2">
            <Trophy className="w-5 h-5 text-amber-500" />
            <span>วิเคราะห์อันดับสินค้าเด่นและจุดรั่วไหล</span>
          </h2>

          {hasMoreRankings && (
            <button
              type="button"
              onClick={() =>
                setRankingLimit((prev) => (prev === 5 ? 10 : 5))
              }
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-white border border-slate-200 hover:border-emerald-300 text-xs font-semibold text-slate-700 transition"
            >
              {rankingLimit === 5 ? (
                <>
                  <ChevronDown className="w-3.5 h-3.5" />
                  <span>ขยายดู Top 10</span>
                </>
              ) : (
                <>
                  <ChevronUp className="w-3.5 h-3.5" />
                  <span>ย่อเหลือ Top 5</span>
                </>
              )}
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 xl:grid-cols-3 gap-5 items-stretch">
          {/* 1) การ์ดสินค้าขายดี (จำนวนชิ้น) */}
          <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs flex flex-col overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-100 bg-sky-50/50 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-sky-100 text-sky-700 flex items-center justify-center shrink-0">
                  <ShoppingBag className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-bold text-slate-800 text-sm">
                    สินค้าขายดี (จำนวนชิ้น)
                  </h3>
                  <p className="text-[11px] text-slate-500">
                    จัดอันดับจากยอดขายออกเป็นชิ้นสูงสุด
                  </p>
                </div>
              </div>
              <span className="text-[11px] font-bold px-2.5 py-1 rounded-full bg-sky-100 text-sky-800">
                Top {rankingLimit}
              </span>
            </div>

            <div className="p-4 flex-1 divide-y divide-slate-100">
              {analyticsLoading && bestSellingProducts.length === 0 ? (
                <div className="py-10 text-center text-xs text-slate-400">
                  กำลังคำนวณอันดับสินค้าขายดี...
                </div>
              ) : bestSellingProducts.length === 0 ? (
                <div className="py-10 text-center text-xs text-slate-400">
                  ยังไม่มีรายการขายในช่วงเวลานี้
                </div>
              ) : (
                bestSellingProducts.slice(0, rankingLimit).map((item, idx) => {
                  const maxQty = bestSellingProducts[0]?.soldQty || 1;
                  const barWidth = Math.max(
                    6,
                    Math.round((item.soldQty / maxQty) * 100)
                  );
                  return (
                    <div
                      key={item.product_id}
                      className="py-3 first:pt-1 last:pb-1 space-y-1.5"
                    >
                      <div className="flex items-start justify-between gap-2.5">
                        <div className="flex items-start gap-2.5 min-w-0">
                          <RankBadge rank={idx + 1} tone="sky" />
                          <div className="min-w-0">
                            <div className="font-semibold text-sm text-slate-800 truncate">
                              {item.product_name}
                            </div>
                            <div className="text-[11px] text-slate-400 truncate">
                              <span className="font-mono">
                                {item.product_id}
                              </span>{' '}
                              • {item.category} • {item.billCount} บิล
                            </div>
                          </div>
                        </div>

                        <div className="text-right shrink-0">
                          <div className="text-sm font-bold text-sky-700">
                            {item.soldQty.toLocaleString('th-TH')} ชิ้น
                          </div>
                          <div className="text-[11px] text-slate-500">
                            {item.qtyShare}% • ฿{formatMoney(item.revenue)}
                          </div>
                        </div>
                      </div>

                      <div className="h-1.5 w-full bg-slate-100 rounded-full overflow-hidden">
                        <div
                          className="h-full bg-sky-500 rounded-full transition-all"
                          style={{ width: `${barWidth}%` }}
                        />
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>

          {/* 2) การ์ดสินค้าทำเงิน (ยอดขายสุทธิ) */}
          <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs flex flex-col overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-100 bg-emerald-50/60 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-emerald-100 text-emerald-700 flex items-center justify-center shrink-0">
                  <Banknote className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-bold text-slate-800 text-sm">
                    สินค้าทำเงิน (ยอดขายสุทธิ)
                  </h3>
                  <p className="text-[11px] text-slate-500">
                    จัดอันดับจากรายได้รับจริงหลังหักส่วนลด
                  </p>
                </div>
              </div>
              <span className="text-[11px] font-bold px-2.5 py-1 rounded-full bg-emerald-100 text-emerald-800">
                Top {rankingLimit}
              </span>
            </div>

            <div className="p-4 flex-1 divide-y divide-slate-100">
              {analyticsLoading && topRevenueProducts.length === 0 ? (
                <div className="py-10 text-center text-xs text-slate-400">
                  กำลังคำนวณอันดับสินค้าทำเงิน...
                </div>
              ) : topRevenueProducts.length === 0 ? (
                <div className="py-10 text-center text-xs text-slate-400">
                  ยังไม่มีรายได้จากการขายในช่วงเวลานี้
                </div>
              ) : (
                topRevenueProducts.slice(0, rankingLimit).map((item, idx) => {
                  const maxRev = topRevenueProducts[0]?.revenue || 1;
                  const barWidth = Math.max(
                    6,
                    Math.round((item.revenue / maxRev) * 100)
                  );
                  return (
                    <div
                      key={item.product_id}
                      className="py-3 first:pt-1 last:pb-1 space-y-1.5"
                    >
                      <div className="flex items-start justify-between gap-2.5">
                        <div className="flex items-start gap-2.5 min-w-0">
                          <RankBadge rank={idx + 1} tone="emerald" />
                          <div className="min-w-0">
                            <div className="font-semibold text-sm text-slate-800 truncate">
                              {item.product_name}
                            </div>
                            <div className="text-[11px] text-slate-400 truncate">
                              ขาย {item.soldQty.toLocaleString('th-TH')} ชิ้น •{' '}
                              {item.category}
                              {item.discount > 0 && (
                                <span className="text-rose-500">
                                  {' '}
                                  (ลด -฿{formatMoney(item.discount)})
                                </span>
                              )}
                            </div>
                          </div>
                        </div>

                        <div className="text-right shrink-0">
                          <div className="text-sm font-bold text-emerald-700">
                            ฿{formatMoney(item.revenue)}
                          </div>
                          <div className="text-[11px] text-slate-500">
                            {item.revenueShare}% ของยอดขายรวม
                          </div>
                        </div>
                      </div>

                      <div className="h-1.5 w-full bg-slate-100 rounded-full overflow-hidden">
                        <div
                          className="h-full bg-emerald-500 rounded-full transition-all"
                          style={{ width: `${barWidth}%` }}
                        />
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>

          {/* 3) การ์ดสินค้าเสียบ่อย (ตัดสต็อกของเสีย / หมดอายุ) */}
          <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs flex flex-col overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-100 bg-rose-50/60 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-xl bg-rose-100 text-rose-600 flex items-center justify-center shrink-0">
                    <AlertTriangle className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="font-bold text-slate-800 text-sm">
                      สินค้าเสียบ่อย / ตัดทิ้ง
                    </h3>
                    <p className="text-[11px] text-slate-500">
                      เทียบยอดเสียกับยอดขายเพื่อคุมปริมาณผลิต
                    </p>
                  </div>
                </div>

                {/* สลับขอบเขต: เฉพาะของเสีย vs ตัดสต็อกทั้งหมด */}
                <div className="inline-flex rounded-lg bg-white p-0.5 border border-rose-200 text-[11px] font-semibold shrink-0">
                  <button
                    type="button"
                    onClick={() => setWasteScope('WASTE_ONLY')}
                    className={`px-2 py-1 rounded-md transition ${
                      wasteScope === 'WASTE_ONLY'
                        ? 'bg-rose-600 text-white'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    ของเสีย
                  </button>
                  <button
                    type="button"
                    onClick={() => setWasteScope('ALL_OUT')}
                    className={`px-2 py-1 rounded-md transition ${
                      wasteScope === 'ALL_OUT'
                        ? 'bg-rose-600 text-white'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    ตัดทั้งหมด
                  </button>
                </div>
              </div>

              <div className="flex items-center gap-1.5 text-[11px]">
                <span className="text-slate-500">เรียงตาม:</span>
                {[
                  { id: 'QTY', label: 'จำนวนชิ้นเสีย' },
                  { id: 'INCIDENTS', label: 'ความถี่ (ครั้ง)' },
                  { id: 'VALUE', label: 'มูลค่าสูญเสีย' },
                ].map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setWasteSortBy(opt.id)}
                    className={`px-2 py-0.5 rounded-full font-semibold transition ${
                      wasteSortBy === opt.id
                        ? 'bg-rose-100 text-rose-800 border border-rose-300'
                        : 'bg-white/80 text-slate-600 hover:bg-white border border-slate-200'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="p-4 flex-1 divide-y divide-slate-100">
              {analyticsLoading && frequentWasteProducts.length === 0 ? (
                <div className="py-10 text-center text-xs text-slate-400">
                  กำลังตรวจสอบประวัติการตัดสต็อก...
                </div>
              ) : frequentWasteProducts.length === 0 ? (
                <div className="py-10 text-center space-y-1.5">
                  <div className="text-sm font-semibold text-emerald-700">
                    ไม่พบรายการของเสียในช่วงเวลานี้
                  </div>
                  <div className="text-xs text-slate-400">
                    {wasteScope === 'WASTE_ONLY' &&
                    overview.totalStockOutQty > 0
                      ? `มีการตัดสต็อกสาเหตุอื่น ${overview.totalStockOutQty} ชิ้น (กดปุ่ม "ตัดทั้งหมด" เพื่อดู)`
                      : 'บริหารสต็อกได้ดีมาก ไม่มีสินค้าต้องตัดทิ้ง'}
                  </div>
                </div>
              ) : (
                frequentWasteProducts
                  .slice(0, rankingLimit)
                  .map((item, idx) => {
                    const topReason = item.displayReasons[0]?.reason || '';
                    const highWaste = item.displayOutRate >= 25;
                    const soldPlusWaste = item.soldQty + item.displayOutQty;
                    const wastePctBar =
                      soldPlusWaste > 0
                        ? Math.max(
                            6,
                            Math.round(
                              (item.displayOutQty / soldPlusWaste) * 100
                            )
                          )
                        : 100;

                    return (
                      <div
                        key={item.product_id}
                        className="py-3 first:pt-1 last:pb-1 space-y-1.5"
                      >
                        <div className="flex items-start justify-between gap-2.5">
                          <div className="flex items-start gap-2.5 min-w-0">
                            <RankBadge rank={idx + 1} tone="rose" />
                            <div className="min-w-0">
                              <div className="font-semibold text-sm text-slate-800 truncate">
                                {item.product_name}
                              </div>
                              <div className="flex flex-wrap items-center gap-1.5 mt-0.5 text-[11px] text-slate-500">
                                <span>
                                  ขายได้{' '}
                                  <strong className="text-slate-700">
                                    {item.soldQty}
                                  </strong>{' '}
                                  ชิ้น
                                </span>
                                <span>•</span>
                                <span
                                  className={
                                    highWaste
                                      ? 'text-rose-700 font-bold'
                                      : 'text-slate-500'
                                  }
                                >
                                  อัตราเสีย {item.displayOutRate}%
                                </span>
                                {topReason && (
                                  <span className="px-1.5 py-0.5 rounded bg-rose-50 text-rose-700 border border-rose-200 truncate max-w-[140px]">
                                    {topReason}
                                  </span>
                                )}
                              </div>
                            </div>
                          </div>

                          <div className="text-right shrink-0">
                            <div className="text-sm font-bold text-rose-600">
                              เสีย {item.displayOutQty.toLocaleString('th-TH')}{' '}
                              ชิ้น
                            </div>
                            <div className="text-[11px] text-slate-500">
                              {item.displayOutIncidents} ครั้ง • ~฿
                              {formatMoney(item.displayOutValue)}
                            </div>
                          </div>
                        </div>

                        {/* แถบเปรียบเทียบสัดส่วน ขายได้ (เขียว) vs ของเสีย (แดง) */}
                        <div
                          className="h-1.5 w-full bg-emerald-100 rounded-full overflow-hidden flex justify-end"
                          title={`ขายได้ ${item.soldQty} ชิ้น / เสีย ${item.displayOutQty} ชิ้น`}
                        >
                          <div
                            className="h-full bg-rose-500 rounded-full transition-all"
                            style={{ width: `${wastePctBar}%` }}
                          />
                        </div>
                      </div>
                    );
                  })
              )}
            </div>
          </div>
        </div>
      </div>

      {/* ====================================================================
          ส่วนที่ 3: กราฟภาพรวมแนวโน้มยอดขาย & สัดส่วนตามหมวดหมู่สินค้า
      ==================================================================== */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* กราฟแนวโน้มรายวัน หรือ รายชั่วโมง */}
        <div className="lg:col-span-7 bg-white rounded-2xl border border-slate-200/80 shadow-xs p-5 flex flex-col justify-between">
          <div>
            <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
              <div className="flex items-center gap-2">
                <BarChart3 className="w-5 h-5 text-emerald-600" />
                <div>
                  <h3 className="font-bold text-slate-800 text-sm sm:text-base">
                    {effectiveChartMode === 'HOURLY'
                      ? 'ช่วงเวลาการขายรายชั่วโมง'
                      : 'แนวโน้มยอดขายและของเสียรายวัน'}
                  </h3>
                  <p className="text-xs text-slate-500">
                    {effectiveChartMode === 'HOURLY'
                      ? 'ช่วยให้เห็นช่วงเวลาพีคที่ควรเติมสินค้าหน้าร้านให้พร้อม'
                      : 'เปรียบเทียบยอดขายสุทธิ (สีเขียว) กับมูลค่าสูญเสีย (สีแดง)'}
                  </p>
                </div>
              </div>

              <div className="inline-flex rounded-xl bg-slate-100 p-0.5 text-xs font-semibold">
                <button
                  type="button"
                  onClick={() => setChartMode('DAILY')}
                  className={`px-2.5 py-1 rounded-lg transition ${
                    effectiveChartMode === 'DAILY'
                      ? 'bg-white text-slate-800 shadow-2xs'
                      : 'text-slate-500 hover:text-slate-800'
                  }`}
                >
                  รายวัน
                </button>
                <button
                  type="button"
                  onClick={() => setChartMode('HOURLY')}
                  className={`px-2.5 py-1 rounded-lg transition ${
                    effectiveChartMode === 'HOURLY'
                      ? 'bg-white text-slate-800 shadow-2xs'
                      : 'text-slate-500 hover:text-slate-800'
                  }`}
                >
                  รายชั่วโมง
                </button>
              </div>
            </div>

            {effectiveChartMode === 'HOURLY' ? (
              hourlyBreakdown.length === 0 ? (
                <div className="py-12 text-center text-xs text-slate-400">
                  ยังไม่มีข้อมูลเวลาขายในช่วงวันที่เลือก
                </div>
              ) : (
                <div className="space-y-2.5 max-h-[300px] overflow-y-auto pr-1">
                  {hourlyBreakdown.map((h) => {
                    const widthPct = Math.max(
                      4,
                      Math.round((h.revenue / maxHourlyRevenue) * 100)
                    );
                    return (
                      <div key={h.hour} className="space-y-1">
                        <div className="flex items-center justify-between text-xs">
                          <span className="font-mono font-semibold text-slate-700">
                            {h.hour} - {h.hour.slice(0, 2)}:59
                          </span>
                          <span className="text-slate-600">
                            <strong className="text-emerald-700">
                              ฿{formatMoney(h.revenue)}
                            </strong>{' '}
                            • {h.qty.toLocaleString('th-TH')} ชิ้น ({h.bills}{' '}
                            บิล)
                          </span>
                        </div>
                        <div className="h-2.5 bg-slate-100 rounded-full overflow-hidden">
                          <div
                            className="h-full bg-emerald-500 rounded-full transition-all"
                            style={{ width: `${widthPct}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              )
            ) : dailyTrend.length === 0 ? (
              <div className="py-12 text-center text-xs text-slate-400">
                ยังไม่มีข้อมูลรายวันในช่วงวันที่เลือก
              </div>
            ) : dailyTrend.length <= 14 ? (
              /* กราฟแท่งแนวตั้งสำหรับช่วงไม่เกิน 14 วัน ดูง่ายชัดเจน */
              <div className="pt-3">
                <div className="h-48 flex items-end gap-1.5 sm:gap-2.5 border-b border-slate-200 pb-2 px-1">
                  {dailyTrend.map((d) => {
                    const wVal =
                      wasteScope === 'WASTE_ONLY'
                        ? d.wasteValue
                        : d.allOutValue;
                    const wQty =
                      wasteScope === 'WASTE_ONLY' ? d.wasteQty : d.allOutQty;
                    const revH =
                      d.revenue > 0
                        ? Math.max(
                            6,
                            Math.round((d.revenue / maxDailyChartVal) * 100)
                          )
                        : 0;
                    const wasteH =
                      wVal > 0
                        ? Math.max(
                            6,
                            Math.round((wVal / maxDailyChartVal) * 100)
                          )
                        : 0;

                    return (
                      <div
                        key={d.date}
                        className="flex-1 min-w-0 h-full flex flex-col justify-end items-center group relative"
                        title={`${d.date}: ยอดขาย ฿${formatMoney(d.revenue)} (${d.qty} ชิ้น) | สูญเสีย ~฿${formatMoney(wVal)} (${wQty} ชิ้น)`}
                      >
                        {d.revenue > 0 && (
                          <span className="text-[10px] font-semibold text-emerald-700 mb-1 truncate max-w-full">
                            ฿{formatMoney(d.revenue, 0)}
                          </span>
                        )}
                        <div className="w-full flex items-end justify-center gap-0.5 h-36">
                          <div
                            className={`w-full max-w-[22px] rounded-t-md transition-all ${
                              d.revenue > 0
                                ? 'bg-emerald-500 group-hover:bg-emerald-600'
                                : 'bg-slate-100 h-1'
                            }`}
                            style={
                              d.revenue > 0 ? { height: `${revH}%` } : undefined
                            }
                          />
                          {wVal > 0 && (
                            <div
                              className="w-2 sm:w-2.5 bg-rose-400 group-hover:bg-rose-500 rounded-t-md transition-all shrink-0"
                              style={{ height: `${wasteH}%` }}
                            />
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
                <div className="flex items-center gap-1.5 sm:gap-2.5 pt-2 px-1">
                  {dailyTrend.map((d) => (
                    <div
                      key={d.date}
                      className="flex-1 min-w-0 text-center text-[10px] sm:text-[11px] text-slate-500 truncate"
                    >
                      {formatShortThaiDate(d.date)}
                    </div>
                  ))}
                </div>
              </div>
            ) : (
              /* รายการแท่งแนวนอนเลื่อนดูได้เมื่อเลือกช่วงหลายวัน เช่น 30 วัน / ทั้งเดือน */
              <div className="space-y-2 max-h-[300px] overflow-y-auto pr-1">
                {[...dailyTrend].reverse().map((d) => {
                  const wVal =
                    wasteScope === 'WASTE_ONLY' ? d.wasteValue : d.allOutValue;
                  const wQty =
                    wasteScope === 'WASTE_ONLY' ? d.wasteQty : d.allOutQty;
                  const revPct =
                    d.revenue > 0
                      ? Math.max(
                          3,
                          Math.round((d.revenue / maxDailyChartVal) * 100)
                        )
                      : 0;
                  return (
                    <div key={d.date} className="space-y-1">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-medium text-slate-700">
                          {formatShortThaiDate(d.date)}{' '}
                          <span className="text-slate-400 font-mono text-[11px]">
                            ({d.date})
                          </span>
                        </span>
                        <div className="flex items-center gap-2">
                          <span className="font-semibold text-emerald-700">
                            ฿{formatMoney(d.revenue)}
                          </span>
                          <span className="text-slate-400 text-[11px]">
                            ({d.qty} ชิ้น)
                          </span>
                          {wQty > 0 && (
                            <span className="text-[11px] text-rose-600 font-semibold">
                              • เสีย {wQty} ชิ้น
                            </span>
                          )}
                        </div>
                      </div>
                      <div className="h-2 bg-slate-100 rounded-full overflow-hidden">
                        <div
                          className="h-full bg-emerald-500 rounded-full"
                          style={{ width: `${revPct}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          <div className="pt-4 mt-4 border-t border-slate-100 flex flex-wrap items-center gap-4 text-xs text-slate-500">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-3 h-3 rounded-sm bg-emerald-500 inline-block" />
              ยอดขายสุทธิ (บาท)
            </span>
            {effectiveChartMode === 'DAILY' && (
              <span className="inline-flex items-center gap-1.5">
                <span className="w-3 h-3 rounded-sm bg-rose-400 inline-block" />
                มูลค่าสูญเสียประมาณการ (บาท)
              </span>
            )}
            {overview.activeSaleDays > 0 && overview.daysInRange > 1 && (
              <span className="ml-auto text-slate-400">
                มียอดขาย {overview.activeSaleDays} จาก {overview.daysInRange}{' '}
                วัน
              </span>
            )}
          </div>
        </div>

        {/* สัดส่วนตามหมวดหมู่สินค้า & สรุปสาเหตุการตัดสต็อก */}
        <div className="lg:col-span-5 bg-white rounded-2xl border border-slate-200/80 shadow-xs p-5 flex flex-col justify-between space-y-5">
          <div>
            <div className="flex items-center gap-2 mb-4">
              <PieChart className="w-5 h-5 text-teal-600" />
              <div>
                <h3 className="font-bold text-slate-800 text-sm sm:text-base">
                  สรุปยอดตามหมวดหมู่สินค้า
                </h3>
                <p className="text-xs text-slate-500">
                  สัดส่วนรายได้ จำนวนชิ้นที่ขาย และของเสียในแต่ละหมวด
                </p>
              </div>
            </div>

            {categoryStats.length === 0 ? (
              <div className="py-10 text-center text-xs text-slate-400">
                ยังไม่มีข้อมูลหมวดหมู่ในช่วงวันที่เลือก
              </div>
            ) : (
              <div className="space-y-3.5">
                {categoryStats.map((cat) => {
                  const catOutQty =
                    wasteScope === 'WASTE_ONLY' ? cat.wasteQty : cat.allOutQty;
                  const barPct = Math.max(
                    cat.revenue > 0 ? 4 : 0,
                    Math.round(cat.revenueShare)
                  );
                  return (
                    <div key={cat.category} className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="font-semibold text-slate-800 truncate">
                            {cat.category}
                          </span>
                          <span className="text-slate-400 shrink-0">
                            {cat.soldQty.toLocaleString('th-TH')} ชิ้น
                          </span>
                          {catOutQty > 0 && (
                            <span className="px-1.5 py-0.5 rounded-full bg-rose-50 text-rose-600 border border-rose-200 text-[10px] font-semibold shrink-0">
                              เสีย {catOutQty}
                            </span>
                          )}
                        </div>
                        <div className="text-right shrink-0">
                          <span className="font-bold text-emerald-700">
                            ฿{formatMoney(cat.revenue)}
                          </span>{' '}
                          <span className="text-slate-400">
                            ({cat.revenueShare}%)
                          </span>
                        </div>
                      </div>
                      <div className="h-2 bg-slate-100 rounded-full overflow-hidden">
                        <div
                          className="h-full bg-teal-500 rounded-full transition-all"
                          style={{ width: `${barPct}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* สรุปสาเหตุการตัดสต็อก (แสดงเมื่อมีการตัดสต็อกในช่วงเวลานี้) */}
          {reasonBreakdown.length > 0 && (
            <div className="pt-4 border-t border-slate-100 space-y-2">
              <div className="text-xs font-bold text-slate-700 flex items-center justify-between">
                <span>แยกตามสาเหตุการตัดสต็อก</span>
                <span className="text-[11px] font-normal text-slate-400">
                  รวม {overview.totalStockOutQty.toLocaleString('th-TH')} ชิ้น
                </span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {reasonBreakdown.map((r) => (
                  <span
                    key={r.reason}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs border ${
                      r.isWaste
                        ? 'bg-rose-50/80 border-rose-200 text-rose-800'
                        : 'bg-slate-50 border-slate-200 text-slate-700'
                    }`}
                  >
                    <span className="font-medium">{r.reason}</span>
                    <span className="font-bold">
                      {r.qty.toLocaleString('th-TH')} ชิ้น
                    </span>
                  </span>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* ====================================================================
          ส่วนที่ 4: ตารางข้อมูลละเอียด (สลับดู สรุปรายสินค้า vs ประวัติการขายรายบิล)
      ==================================================================== */}
      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-hidden">
        {/* แถบสลับแท็บตาราง */}
        <div className="px-5 pt-4 pb-3 border-b border-slate-100 flex flex-wrap items-center justify-between gap-3">
          <div className="inline-flex rounded-xl bg-slate-100 p-1 gap-1">
            <button
              type="button"
              onClick={() => setDetailTab('PRODUCTS')}
              className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs sm:text-sm font-semibold transition ${
                detailTab === 'PRODUCTS'
                  ? 'bg-white text-emerald-800 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Layers className="w-4 h-4" />
              <span>สรุปผลงานรายสินค้า ({mergedProductRows.length})</span>
            </button>

            <button
              type="button"
              onClick={() => setDetailTab('BILL_ITEMS')}
              className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs sm:text-sm font-semibold transition ${
                detailTab === 'BILL_ITEMS'
                  ? 'bg-white text-emerald-800 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <FileText className="w-4 h-4" />
              <span>
                ประวัติการขายรายบิล ({totalItems.toLocaleString('th-TH')})
              </span>
            </button>
          </div>

          {detailTab === 'BILL_ITEMS' && (
            <span className="text-xs text-slate-500">
              คลิกที่เลขที่บิลเพื่อเปิดดูรายละเอียดหรือแก้ไขบิล
            </span>
          )}
        </div>

        {detailTab === 'PRODUCTS' ? (
          <>
            {/* ตัวกรองและการจัดเรียงของตารางสรุปรายสินค้า */}
            <div className="px-5 py-3.5 bg-slate-50/70 border-b border-slate-100 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
              <div className="flex flex-col sm:flex-row gap-2.5 flex-1">
                <div className="relative flex-1 max-w-md">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={prodSearch}
                    onChange={(e) => setProdSearch(e.target.value)}
                    placeholder="ค้นหาชื่อสินค้า หรือรหัสสินค้า..."
                    className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-300 bg-white text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                </div>

                <select
                  value={prodCatFilter}
                  onChange={(e) => setProdCatFilter(e.target.value)}
                  className="px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
                >
                  <option value="ALL">ทุกหมวดหมู่</option>
                  {availableCategories.map((cat) => (
                    <option key={cat} value={cat}>
                      {cat}
                    </option>
                  ))}
                </select>

                <select
                  value={prodSortBy}
                  onChange={(e) => setProdSortBy(e.target.value)}
                  className="px-3 py-2 rounded-xl border border-slate-300 bg-white text-xs sm:text-sm font-medium focus:outline-none focus:ring-2 focus:ring-emerald-500"
                >
                  <option value="REVENUE">เรียงตาม: สินค้าทำเงินสูงสุด (฿)</option>
                  <option value="QTY">เรียงตาม: สินค้าขายดีสูงสุด (ชิ้น)</option>
                  <option value="WASTE_QTY">เรียงตาม: ของเสียมากที่สุด (ชิ้น)</option>
                  <option value="WASTE_RATE">
                    เรียงตาม: อัตราของเสียสูงสุด (%)
                  </option>
                  <option value="ZERO_FIRST">
                    เรียงตาม: ขายได้น้อยสุด / ไม่เคลื่อนไหว
                  </option>
                </select>
              </div>

              <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-600 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={includeZeroProducts}
                  onChange={(e) => setIncludeZeroProducts(e.target.checked)}
                  className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
                />
                <span>รวมสินค้าที่ขายได้ 0 ชิ้น</span>
              </label>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead className="bg-slate-50 text-slate-600 text-xs uppercase border-b border-slate-200/70">
                  <tr>
                    <th className="px-4 py-3 font-semibold w-14 text-center">
                      อันดับ
                    </th>
                    <th className="px-4 py-3 font-semibold">สินค้า</th>
                    <th className="px-4 py-3 font-semibold text-right">
                      ขายได้ (ชิ้น)
                    </th>
                    <th className="px-4 py-3 font-semibold text-right">
                      ยอดทำเงินสุทธิ
                    </th>
                    <th className="px-4 py-3 font-semibold text-right">
                      ส่วนลดรวม
                    </th>
                    <th className="px-4 py-3 font-semibold text-right">
                      {wasteScope === 'WASTE_ONLY'
                        ? 'ของเสีย (ชิ้น)'
                        : 'ตัดสต็อก (ชิ้น)'}
                    </th>
                    <th className="px-4 py-3 font-semibold text-right">
                      มูลค่าสูญเสีย
                    </th>
                    <th className="px-4 py-3 font-semibold text-right">
                      อัตราเสีย
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {analyticsLoading && mergedProductRows.length === 0 ? (
                    <tr>
                      <td
                        colSpan={8}
                        className="px-4 py-12 text-center text-slate-400"
                      >
                        <span className="inline-flex items-center gap-2">
                          <Loader2 className="w-4 h-4 animate-spin text-emerald-600" />
                          กำลังสรุปข้อมูลรายสินค้า...
                        </span>
                      </td>
                    </tr>
                  ) : pagedProductRows.length === 0 ? (
                    <tr>
                      <td
                        colSpan={8}
                        className="px-4 py-12 text-center text-slate-400"
                      >
                        ไม่พบข้อมูลสินค้าในช่วงวันที่หรือเงื่อนไขที่เลือก
                      </td>
                    </tr>
                  ) : (
                    pagedProductRows.map((p, idx) => {
                      const rankNum = (safeProdPage - 1) * prodPageSize + idx + 1;
                      const highWaste = p.displayOutRate >= 25;

                      return (
                        <tr
                          key={p.product_id}
                          className="hover:bg-slate-50/80 transition"
                        >
                          <td className="px-4 py-3 text-center">
                            <span className="inline-flex justify-center">
                              <RankBadge rank={rankNum} />
                            </span>
                          </td>
                          <td className="px-4 py-3">
                            <div className="font-semibold text-slate-800">
                              {p.product_name}
                            </div>
                            <div className="text-xs text-slate-400">
                              <span className="font-mono">{p.product_id}</span> •{' '}
                              {p.category} • ฿{formatMoney(p.unit_price)}/ชิ้น
                            </div>
                          </td>
                          <td className="px-4 py-3 text-right whitespace-nowrap">
                            <div className="font-bold text-sky-700">
                              {p.soldQty.toLocaleString('th-TH')}
                            </div>
                            {p.qtyShare > 0 && (
                              <div className="text-[11px] text-slate-400">
                                {p.qtyShare}% • {p.billCount} บิล
                              </div>
                            )}
                          </td>
                          <td className="px-4 py-3 text-right whitespace-nowrap">
                            <div className="font-bold text-emerald-700">
                              ฿{formatMoney(p.revenue)}
                            </div>
                            {p.revenueShare > 0 && (
                              <div className="text-[11px] text-slate-400">
                                {p.revenueShare}% ของรายได้
                              </div>
                            )}
                          </td>
                          <td className="px-4 py-3 text-right whitespace-nowrap">
                            {p.discount > 0 ? (
                              <span className="text-xs font-semibold text-rose-600">
                                -฿{formatMoney(p.discount)}
                              </span>
                            ) : (
                              <span className="text-slate-300">-</span>
                            )}
                          </td>
                          <td className="px-4 py-3 text-right whitespace-nowrap">
                            {p.displayOutQty > 0 ? (
                              <div>
                                <span className="font-bold text-rose-600">
                                  {p.displayOutQty.toLocaleString('th-TH')}
                                </span>
                                <div className="text-[11px] text-slate-400">
                                  {p.displayOutIncidents} ครั้ง
                                </div>
                              </div>
                            ) : (
                              <span className="text-slate-300">0</span>
                            )}
                          </td>
                          <td className="px-4 py-3 text-right whitespace-nowrap">
                            {p.displayOutValue > 0 ? (
                              <span className="font-semibold text-rose-600">
                                ~฿{formatMoney(p.displayOutValue)}
                              </span>
                            ) : (
                              <span className="text-slate-300">-</span>
                            )}
                          </td>
                          <td className="px-4 py-3 text-right whitespace-nowrap">
                            {p.displayOutQty > 0 ? (
                              <span
                                className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-bold ${
                                  highWaste
                                    ? 'bg-rose-100 text-rose-700 border border-rose-200'
                                    : 'bg-amber-50 text-amber-800 border border-amber-200'
                                }`}
                              >
                                {p.displayOutRate}%
                              </span>
                            ) : (
                              <span className="text-xs text-emerald-600 font-medium">
                                0%
                              </span>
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
              page={safeProdPage}
              totalPages={prodTotalPages}
              totalItems={mergedProductRows.length}
              pageSize={prodPageSize}
              pageSizeOptions={[10, 20, 50, 100]}
              onPageChange={setProdPage}
              onPageSizeChange={(s) => {
                setProdPageSize(s);
                setProdPage(1);
              }}
              loading={analyticsLoading}
            />
          </>
        ) : (
          /* แท็บประวัติการขายรายบิล (เหมือนตารางเดิม 100% คลิกเลขบิลแก้ไขได้) */
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-sm text-left">
                <thead className="bg-slate-50 text-slate-600 text-xs uppercase border-b border-slate-200/70">
                  <tr>
                    <th className="px-4 py-3 font-semibold">เลขที่บิล</th>
                    <th className="px-4 py-3 font-semibold">วัน-เวลา</th>
                    <th className="px-4 py-3 font-semibold">สินค้า</th>
                    <th className="px-4 py-3 font-semibold text-right">
                      จำนวน
                    </th>
                    <th className="px-4 py-3 font-semibold text-right">
                      ราคา/หน่วย
                    </th>
                    <th className="px-4 py-3 font-semibold text-right">
                      ส่วนลด
                    </th>
                    <th className="px-4 py-3 font-semibold text-right">
                      ยอดสุทธิ
                    </th>
                    <th className="px-4 py-3 font-semibold">ผู้ขาย / ผู้แก้</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {loading ? (
                    <tr>
                      <td
                        colSpan={8}
                        className="px-4 py-12 text-center text-slate-400"
                      >
                        <span className="inline-flex items-center gap-2">
                          <Loader2 className="w-4 h-4 animate-spin text-emerald-600" />
                          กำลังดึงข้อมูลรายงานการขาย...
                        </span>
                      </td>
                    </tr>
                  ) : sales.length === 0 ? (
                    <tr>
                      <td
                        colSpan={8}
                        className="px-4 py-12 text-center text-slate-400"
                      >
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
                          className={`hover:bg-slate-50/80 ${
                            isCancelled ? 'bg-red-50/30 text-slate-400' : ''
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
                            <div className="text-slate-700 font-medium">
                              {r.date}
                            </div>
                            <div className="text-xs text-slate-400">
                              {r.time}
                            </div>
                          </td>
                          <td className="px-4 py-3">
                            <div
                              className={`font-medium ${
                                isCancelled
                                  ? 'text-slate-400 line-through'
                                  : 'text-slate-800'
                              }`}
                            >
                              {r.product_name}
                            </div>
                            <div className="text-xs text-slate-400">
                              <span className="font-mono">{r.product_id}</span>{' '}
                              • {r.category}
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
                            className={`px-4 py-3 text-right font-bold whitespace-nowrap ${
                              isCancelled
                                ? 'text-slate-400 line-through'
                                : 'text-emerald-700'
                            }`}
                          >
                            ฿{Number(r.total_price).toLocaleString('th-TH')}
                          </td>
                          <td className="px-4 py-3 whitespace-nowrap">
                            <div className="text-xs text-slate-600">
                              {r.seller}
                            </div>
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
          </>
        )}
      </div>

      {selectedBillId && (
        <BillDetailModal
          billId={selectedBillId}
          isAdmin={isAdmin}
          products={products}
          onClose={() => setSelectedBillId(null)}
          onBillUpdated={async (piggybackedInitData) => {
            await onRefreshInitData?.(piggybackedInitData);
            await fetchReport(startDate, endDate, page, pageSize, true);
          }}
          registerModalClose={registerModalClose}
          showToast={showToast}
        />
      )}
    </div>
  );
}
