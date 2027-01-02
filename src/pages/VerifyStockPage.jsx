import React, { useState, useMemo, useEffect, useCallback, useRef } from 'react';
import {
  ClipboardCheck,
  CheckCircle2,
  Edit3,
  Trash2,
  Search,
  AlertCircle,
  Loader2,
  X,
  History,
  ArrowRight,
} from 'lucide-react';
import { api } from '../services/api';
import Pagination from '../components/Pagination';
import DateInput from '../components/DateInput';

function formatLocalDate(dateObj) {
  const y = dateObj.getFullYear();
  const m = String(dateObj.getMonth() + 1).padStart(2, '0');
  const d = String(dateObj.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export default function VerifyStockPage({
  pendingStockIn,
  setPendingStockIn,
  setProducts,
  beginMutation,
  endMutation,
  registerModalClose,
  recentStockIn,
  loading,
  onRefresh,
  showToast,
}) {
  const todayStr = formatLocalDate(new Date());
  const [searchTerm, setSearchTerm] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [processingId, setProcessingId] = useState(null);
  const [pendingPage, setPendingPage] = useState(1);
  const [pendingPageSize, setPendingPageSize] = useState(10);
  const [historyPage, setHistoryPage] = useState(1);
  const [historyPageSize, setHistoryPageSize] = useState(10);

  // Server-side Pagination สำหรับตารางประวัติการตรวจสอบรับสต็อค (ไม่จำกัดแค่ 10 รายการจาก initData)
  const [histItems, setHistItems] = useState(() =>
    (recentStockIn || []).filter((r) => r.status === 'verified')
  );
  const [histTotalItems, setHistTotalItems] = useState(0);
  const [histTotalPages, setHistTotalPages] = useState(1);
  const [histLoading, setHistLoading] = useState(false);
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const histReqSeqRef = useRef(0);

  // Modal สำหรับปรับจำนวน + ใส่หมายเหตุ
  const [adjustItem, setAdjustItem] = useState(null);
  const [adjustQty, setAdjustQty] = useState('');
  const [verifyNote, setVerifyNote] = useState('');
  const [savingAdjust, setSavingAdjust] = useState(false);

  // Modal ยืนยันการลบรายการ
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    if (!registerModalClose) return;
    if (adjustItem) {
      registerModalClose(() => setAdjustItem(null));
    } else if (deleteTarget) {
      registerModalClose(() => setDeleteTarget(null));
    } else {
      registerModalClose(null);
    }
    return () => registerModalClose(null);
  }, [adjustItem, deleteTarget, registerModalClose]);

  const filteredPending = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return pendingStockIn.filter((r) => {
      if (startDate && (!r.date || r.date < startDate)) return false;
      if (endDate && (!r.date || r.date > endDate)) return false;
      if (!q) return true;
      return (
        (r.product_name || '').toLowerCase().includes(q) ||
        (r.product_id || '').toLowerCase().includes(q) ||
        (r.recorded_by || '').toLowerCase().includes(q) ||
        (r.note || '').toLowerCase().includes(q)
      );
    });
  }, [pendingStockIn, searchTerm, startDate, endDate]);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchTerm.trim());
    }, 300);
    return () => clearTimeout(timer);
  }, [searchTerm]);

  const loadVerifiedHistory = useCallback(
    async (
      targetPage = 1,
      targetPageSize = historyPageSize,
      start = startDate,
      end = endDate,
      search = debouncedSearch
    ) => {
      if (start && end && start > end) {
        return;
      }

      const seq = ++histReqSeqRef.current;
      setHistLoading(true);
      try {
        const res = await api.getStockHistory({
          historyType: 'in',
          status: 'verified',
          page: targetPage,
          pageSize: targetPageSize,
          startDate: start,
          endDate: end,
          search,
        });

        if (seq !== histReqSeqRef.current) return;

        if (res && res.success) {
          const items = Array.isArray(res.items) ? res.items : [];
          // ตรวจสอบกรณี Backend เวอร์ชันเดิมยังไม่รองรับ filter status='verified'
          const hasUnfilteredStatus = items.some(
            (r) => r.status && r.status !== 'verified'
          );

          if (hasUnfilteredStatus) {
            const firstBatch = await api.getStockHistory({
              historyType: 'in',
              page: 1,
              pageSize: 100,
              startDate: start,
              endDate: end,
              search,
            });
            if (seq !== histReqSeqRef.current) return;

            const collected = Array.isArray(firstBatch?.items)
              ? [...firstBatch.items]
              : [];
            const maxPages = Math.min(10, Number(firstBatch?.totalPages) || 1);
            if (maxPages > 1) {
              const restPromises = [];
              for (let p = 2; p <= maxPages; p++) {
                restPromises.push(
                  api.getStockHistory({
                    historyType: 'in',
                    page: p,
                    pageSize: 100,
                    startDate: start,
                    endDate: end,
                    search,
                  })
                );
              }
              const restResults = await Promise.all(restPromises);
              if (seq !== histReqSeqRef.current) return;
              restResults.forEach((rr) => {
                if (rr && rr.success && Array.isArray(rr.items)) {
                  collected.push(...rr.items);
                }
              });
            }

            const verifiedOnly = collected.filter((r) => r.status === 'verified');
            const total = verifiedOnly.length;
            const totalPages = Math.max(1, Math.ceil(total / targetPageSize));
            const safePage = Math.min(targetPage, totalPages);
            const startIdx = (safePage - 1) * targetPageSize;

            setHistItems(verifiedOnly.slice(startIdx, startIdx + targetPageSize));
            setHistoryPage(safePage);
            setHistTotalItems(total);
            setHistTotalPages(totalPages);
          } else {
            setHistItems(items);
            setHistoryPage(res.page || targetPage);
            setHistTotalItems(Number(res.totalItems) || 0);
            setHistTotalPages(Number(res.totalPages) || 1);
          }
        }
      } catch (err) {
        if (seq !== histReqSeqRef.current) return;
        if (err?.code !== 'UNAUTHORIZED') {
          showToast(
            err?.message || 'โหลดประวัติการตรวจสอบรับสต็อคไม่สำเร็จ',
            'error'
          );
        }
      } finally {
        if (seq === histReqSeqRef.current) {
          setHistLoading(false);
        }
      }
    },
    [historyPageSize, startDate, endDate, debouncedSearch, showToast]
  );

  useEffect(() => {
    loadVerifiedHistory(
      1,
      historyPageSize,
      startDate,
      endDate,
      debouncedSearch
    );
  }, [historyPageSize, startDate, endDate, debouncedSearch, loadVerifiedHistory]);

  useEffect(() => {
    setPendingPage(1);
    setHistoryPage(1);
  }, [searchTerm, startDate, endDate]);

  const pendingTotalPages = Math.max(
    1,
    Math.ceil(filteredPending.length / pendingPageSize)
  );
  const safePendingPage = Math.min(pendingPage, pendingTotalPages);
  const pagedPending = filteredPending.slice(
    (safePendingPage - 1) * pendingPageSize,
    safePendingPage * pendingPageSize
  );

  const safeHistoryPage = Math.min(historyPage, Math.max(1, histTotalPages));

  const totalPendingUnits = useMemo(
    () => pendingStockIn.reduce((sum, item) => sum + (Number(item.qty) || 0), 0),
    [pendingStockIn]
  );

  // กดยืนยันรับครบตามจำนวนเดิมทันที (Optimistic UI)
  const handleQuickVerify = async (item) => {
    const prevPending = pendingStockIn;
    if (setPendingStockIn) {
      setPendingStockIn((prev) =>
        prev.filter((r) => r.record_id !== item.record_id)
      );
    }
    if (setProducts) {
      const addQty = Number(item.qty) || 0;
      setProducts((prev) =>
        prev.map((p) =>
          p.product_id === item.product_id
            ? {
                ...p,
                total_in: (Number(p.total_in) || 0) + addQty,
                pending_in: Math.max(0, (Number(p.pending_in) || 0) - addQty),
                stock: (Number(p.stock) || 0) + addQty,
              }
            : p
        )
      );
    }

    beginMutation?.();
    setProcessingId(item.record_id);
    try {
      const res = await api.verifyStockIn({
        record_id: item.record_id,
        qty: Number(item.qty),
        verify_note: '',
      });

      endMutation?.();
      if (res && res.success) {
        showToast(res.message || 'ยืนยันรับสต็อคเรียบร้อยแล้ว');
        await onRefresh(res.initData);
        await loadVerifiedHistory(1, historyPageSize, startDate, endDate, debouncedSearch);
      } else {
        if (setPendingStockIn) setPendingStockIn(prevPending);
        showToast(res?.message || 'ไม่สามารถยืนยันรายการได้', 'error');
        await onRefresh();
      }
    } catch (err) {
      endMutation?.();
      if (setPendingStockIn) setPendingStockIn(prevPending);
      if (err?.code !== 'UNAUTHORIZED') {
        showToast(err?.message || 'เกิดข้อผิดพลาดในการเชื่อมต่อ', 'error');
      }
    } finally {
      setProcessingId(null);
    }
  };

  // เปิดหน้าต่างปรับจำนวน
  const openAdjustModal = (item) => {
    setAdjustItem(item);
    setAdjustQty(String(item.qty ?? ''));
    setVerifyNote('');
  };

  const handleConfirmAdjust = async (e) => {
    e.preventDefault();
    if (!adjustItem) return;

    const numQty = Number(adjustQty);
    const origQty = Number(adjustItem.original_qty ?? adjustItem.qty);
    const trimmedNote = verifyNote.trim();

    if (!Number.isInteger(numQty) || numQty <= 0) {
      showToast('กรุณากรอกจำนวนที่ตรวจรับเป็นจำนวนเต็มมากกว่า 0', 'error');
      return;
    }

    if (numQty !== origQty && !trimmedNote) {
      showToast('กรุณาระบุหมายเหตุเมื่อมีการปรับเปลี่ยนจำนวนรับเข้า', 'error');
      return;
    }

    setSavingAdjust(true);
    try {
      const res = await api.verifyStockIn({
        record_id: adjustItem.record_id,
        qty: numQty,
        verify_note: trimmedNote,
      });

      if (res && res.success) {
        showToast(res.message || 'บันทึกการตรวจรับสต็อคเรียบร้อยแล้ว');
        setAdjustItem(null);
        await onRefresh(res.initData);
        await loadVerifiedHistory(1, historyPageSize, startDate, endDate, debouncedSearch);
      } else {
        showToast(res?.message || 'ไม่สามารถบันทึกการตรวจรับได้', 'error');
      }
    } catch (err) {
      if (err?.code !== 'UNAUTHORIZED') {
        showToast(err?.message || 'เกิดข้อผิดพลาดในการเชื่อมต่อ', 'error');
      }
    } finally {
      setSavingAdjust(false);
    }
  };

  // ยืนยันการลบรายการรอตรวจ (Optimistic UI)
  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    const target = deleteTarget;
    const prevPending = pendingStockIn;

    setDeleteTarget(null);
    if (setPendingStockIn) {
      setPendingStockIn((prev) =>
        prev.filter((r) => r.record_id !== target.record_id)
      );
    }

    beginMutation?.();
    setDeleting(true);
    try {
      const res = await api.deleteStockIn(target.record_id);
      endMutation?.();
      if (res && res.success) {
        showToast(res.message || 'ลบรายการรับสต็อคเรียบร้อยแล้ว');
        await onRefresh(res.initData);
      } else {
        if (setPendingStockIn) setPendingStockIn(prevPending);
        showToast(res?.message || 'ไม่สามารถลบรายการได้', 'error');
        await onRefresh();
      }
    } catch (err) {
      endMutation?.();
      if (setPendingStockIn) setPendingStockIn(prevPending);
      if (err?.code !== 'UNAUTHORIZED') {
        showToast(err?.message || 'เกิดข้อผิดพลาดในการเชื่อมต่อ', 'error');
      }
    } finally {
      setDeleting(false);
    }
  };

  const isQtyChanged =
    adjustItem &&
    Number(adjustQty) !== Number(adjustItem.original_qty ?? adjustItem.qty);

  return (
    <div className="space-y-6">
      {/* แถบสรุป ค้นหา และกรองวันที่ */}
      <div className="bg-white rounded-2xl p-4 sm:p-5 border border-slate-200/80 shadow-xs space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex items-center gap-3.5">
            <div
              className={`w-12 h-12 rounded-2xl flex items-center justify-center shrink-0 ${
                pendingStockIn.length > 0
                  ? 'bg-amber-100 text-amber-700'
                  : 'bg-emerald-100 text-emerald-700'
              }`}
            >
              <ClipboardCheck className="w-6 h-6" />
            </div>
            <div>
              <h2 className="font-bold text-slate-800 text-base">
                รายการรับสต็อครอผู้ขายตรวจสอบ
              </h2>
              <p className="text-xs sm:text-sm text-slate-500">
                {pendingStockIn.length > 0 ? (
                  <>
                    ค้างตรวจสอบ{' '}
                    <span className="font-bold text-amber-700">
                      {pendingStockIn.length} รายการ
                    </span>{' '}
                    (รวม {totalPendingUnits.toLocaleString('th-TH')} ชิ้น) •
                    ยอดจะบวกเข้าสต็อกพร้อมขายเมื่อกดยืนยันแล้วเท่านั้น
                  </>
                ) : (
                  'ตรวจสอบครบทุกรายการแล้ว ไม่มีสต็อคค้างรอยืนยัน'
                )}
              </p>
            </div>
          </div>

          <div className="relative w-full md:w-72">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="ค้นหาชื่อสินค้า รหัส หรือผู้บันทึก..."
              className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
            />
          </div>
        </div>

        {/* ตัวกรองวันที่สำหรับทั้งตารางรอตรวจสอบและตารางประวัติ */}
        <div className="pt-3 border-t border-slate-100 flex flex-col sm:flex-row sm:items-end justify-between gap-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 flex-1">
            <div>
              <label className="block text-[11px] font-medium text-slate-500 mb-1">
                ตั้งแต่วันที่
              </label>
              <DateInput
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                iconClassName="w-3.5 h-3.5 text-slate-400"
                className="pl-8 pr-2.5 py-2 rounded-xl border border-slate-300 bg-white text-xs sm:text-sm text-slate-800"
              />
            </div>

            <div>
              <label className="block text-[11px] font-medium text-slate-500 mb-1">
                ถึงวันที่
              </label>
              <DateInput
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                iconClassName="w-3.5 h-3.5 text-slate-400"
                className="pl-8 pr-2.5 py-2 rounded-xl border border-slate-300 bg-white text-xs sm:text-sm text-slate-800"
              />
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                setStartDate(todayStr);
                setEndDate(todayStr);
              }}
              className={`px-3 py-2 rounded-xl text-xs font-semibold transition ${
                startDate === todayStr && endDate === todayStr
                  ? 'bg-emerald-600 text-white'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              วันนี้
            </button>
            {(startDate || endDate) && (
              <button
                type="button"
                onClick={() => {
                  setStartDate('');
                  setEndDate('');
                }}
                className="px-3 py-2 rounded-xl border border-slate-300 text-slate-600 hover:bg-slate-50 text-xs font-medium transition"
              >
                ล้างวันที่
              </button>
            )}
          </div>
        </div>
      </div>

      {/* ตารางรายการรอตรวจสอบ (Pending) */}
      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between bg-amber-50/40">
          <div className="flex items-center gap-2">
            <span className="w-2.5 h-2.5 rounded-full bg-amber-500" />
            <h3 className="font-semibold text-slate-800">
              รายการรอตรวจสอบยืนยัน ({filteredPending.length})
            </h3>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-slate-50 text-slate-600 text-xs uppercase border-b border-slate-200/70">
              <tr>
                <th className="px-4 py-3.5 font-semibold">วัน-เวลาที่บันทึก</th>
                <th className="px-4 py-3.5 font-semibold">สินค้า</th>
                <th className="px-4 py-3.5 font-semibold text-right">
                  สต็อกพร้อมขายเดิม
                </th>
                <th className="px-4 py-3.5 font-semibold text-right">
                  จำนวนที่แจ้งรับ
                </th>
                <th className="px-4 py-3.5 font-semibold">ผู้บันทึก / หมายเหตุ</th>
                <th className="px-4 py-3.5 font-semibold text-right">
                  การตรวจสอบของผู้ขาย
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan={6} className="px-4 py-12 text-center text-slate-400">
                    กำลังโหลดรายการรอตรวจสอบ...
                  </td>
                </tr>
              ) : filteredPending.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-12 text-center text-slate-400">
                    ไม่มีรายการรับสต็อคที่รอตรวจสอบในขณะนี้
                  </td>
                </tr>
              ) : (
                pagedPending.map((item) => {
                  const isBusy = processingId === item.record_id;
                  return (
                    <tr key={item.record_id} className="hover:bg-amber-50/20">
                      <td className="px-4 py-3.5 whitespace-nowrap">
                        <div className="font-medium text-slate-700">{item.date}</div>
                        <div className="text-xs text-slate-400">{item.time}</div>
                      </td>
                      <td className="px-4 py-3.5">
                        <div className="font-semibold text-slate-800">
                          {item.product_name}
                        </div>
                        <div className="text-xs text-slate-400">
                          <span className="font-mono">{item.product_id}</span> •{' '}
                          {item.category}
                        </div>
                      </td>
                      <td className="px-4 py-3.5 text-right text-slate-600 whitespace-nowrap">
                        {Number(item.current_stock).toLocaleString('th-TH')} ชิ้น
                      </td>
                      <td className="px-4 py-3.5 text-right whitespace-nowrap">
                        <span className="inline-flex items-center px-3 py-1 rounded-full text-xs font-bold bg-amber-100 text-amber-900 border border-amber-200">
                          +{Number(item.qty).toLocaleString('th-TH')} ชิ้น
                        </span>
                      </td>
                      <td className="px-4 py-3.5">
                        <div className="text-slate-700 font-medium text-xs">
                          โดย: {item.recorded_by}
                        </div>
                        {item.note ? (
                          <div className="text-xs text-slate-500 mt-0.5 max-w-[200px] truncate">
                            หมายเหตุ: {item.note}
                          </div>
                        ) : (
                          <div className="text-xs text-slate-400 mt-0.5">-</div>
                        )}
                      </td>
                      <td className="px-4 py-3.5 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-2">
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleQuickVerify(item)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold shadow-2xs transition disabled:opacity-50"
                          >
                            {isBusy ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <CheckCircle2 className="w-3.5 h-3.5" />
                            )}
                            <span>ยืนยันรับครบ</span>
                          </button>

                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => openAdjustModal(item)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl border border-slate-300 hover:border-amber-400 hover:bg-amber-50 text-slate-700 hover:text-amber-900 text-xs font-medium transition disabled:opacity-50"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                            <span>ปรับจำนวน</span>
                          </button>

                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => setDeleteTarget(item)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl border border-red-200 bg-red-50 hover:bg-red-100 text-red-600 text-xs font-medium transition disabled:opacity-50"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                            <span>ลบ</span>
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        <Pagination
          page={safePendingPage}
          totalPages={pendingTotalPages}
          totalItems={filteredPending.length}
          pageSize={pendingPageSize}
          pageSizeOptions={[10, 20, 50]}
          onPageChange={setPendingPage}
          onPageSizeChange={(s) => {
            setPendingPageSize(s);
            setPendingPage(1);
          }}
        />
      </div>

      {/* ประวัติรายการที่ตรวจสอบยืนยันแล้วทั้งหมด (Server-side Pagination) */}
      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <History className="w-5 h-5 text-emerald-600" />
            <h3 className="font-semibold text-slate-800">
              ประวัติการตรวจสอบรับสต็อค
            </h3>
          </div>
          <span className="text-xs text-slate-500 bg-slate-100 px-2.5 py-1 rounded-full">
            ทั้งหมด {histTotalItems.toLocaleString('th-TH')} รายการ
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-slate-50 text-slate-600 text-xs uppercase border-b border-slate-200/70">
              <tr>
                <th className="px-4 py-3 font-semibold">วัน-เวลารับเข้า</th>
                <th className="px-4 py-3 font-semibold">สินค้า</th>
                <th className="px-4 py-3 font-semibold text-right">จำนวนที่รับจริง</th>
                <th className="px-4 py-3 font-semibold">ผู้บันทึก</th>
                <th className="px-4 py-3 font-semibold">ผู้ตรวจสอบ / เวลาตรวจ</th>
                <th className="px-4 py-3 font-semibold">หมายเหตุการตรวจ</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {histLoading ? (
                <tr>
                  <td colSpan={6} className="px-4 py-10 text-center text-slate-400">
                    <span className="inline-flex items-center gap-2">
                      <Loader2 className="w-4 h-4 animate-spin text-emerald-600" />
                      กำลังโหลดประวัติการตรวจสอบรับสต็อค...
                    </span>
                  </td>
                </tr>
              ) : histItems.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-10 text-center text-slate-400">
                    ยังไม่มีประวัติการตรวจสอบยืนยันสต็อค
                  </td>
                </tr>
              ) : (
                histItems.map((row) => {
                  const wasAdjusted =
                    Number(row.original_qty) > 0 &&
                    Number(row.qty) !== Number(row.original_qty);

                  return (
                    <tr key={row.record_id} className="hover:bg-slate-50/80">
                      <td className="px-4 py-3 whitespace-nowrap">
                        <div className="text-slate-700 font-medium">{row.date}</div>
                        <div className="text-xs text-slate-400">{row.time}</div>
                      </td>
                      <td className="px-4 py-3">
                        <div className="font-medium text-slate-800">
                          {row.product_name}
                        </div>
                        <div className="text-xs font-mono text-slate-400">
                          {row.product_id}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-right whitespace-nowrap">
                        <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-bold bg-emerald-100 text-emerald-800">
                          +{Number(row.qty).toLocaleString('th-TH')}
                        </span>
                        {wasAdjusted && (
                          <div className="text-[11px] text-amber-700 font-medium mt-0.5">
                            (ปรับจากเดิม {row.original_qty} ชิ้น)
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3 text-slate-600 text-xs whitespace-nowrap">
                        {row.recorded_by}
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <div className="text-xs font-semibold text-emerald-800">
                          {row.verified_by || 'ยืนยันแล้ว'}
                        </div>
                        {row.verified_at && (
                          <div className="text-[11px] text-slate-400">
                            {row.verified_at}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-600 max-w-[220px]">
                        {row.verify_note || row.note || '-'}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        <Pagination
          page={safeHistoryPage}
          totalPages={histTotalPages}
          totalItems={histTotalItems}
          pageSize={historyPageSize}
          pageSizeOptions={[10, 20, 50, 100]}
          onPageChange={(nextPage) => {
            setHistoryPage(nextPage);
            loadVerifiedHistory(
              nextPage,
              historyPageSize,
              startDate,
              endDate,
              debouncedSearch
            );
          }}
          onPageSizeChange={(s) => {
            setHistoryPageSize(s);
            setHistoryPage(1);
          }}
          loading={histLoading}
        />
      </div>

      {/* Modal ปรับจำนวนและยืนยันรับสต็อค */}
      {adjustItem && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4">
          <div className="bg-white rounded-2xl shadow-xl border border-slate-200 w-full max-w-md overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between">
              <h3 className="font-bold text-slate-800 text-base">
                ตรวจสอบ / ปรับจำนวนรับสต็อค
              </h3>
              <button
                type="button"
                onClick={() => !savingAdjust && setAdjustItem(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-600"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleConfirmAdjust} className="p-6 space-y-4">
              <div className="rounded-xl bg-slate-50 border border-slate-200 p-3.5 text-sm space-y-1">
                <div className="font-semibold text-slate-800">
                  [{adjustItem.product_id}] {adjustItem.product_name}
                </div>
                <div className="text-xs text-slate-500">
                  บันทึกโดย: {adjustItem.recorded_by} ({adjustItem.date}{' '}
                  {adjustItem.time})
                </div>
                {adjustItem.note && (
                  <div className="text-xs text-slate-600">
                    หมายเหตุต้นทาง: {adjustItem.note}
                  </div>
                )}
                <div className="text-xs font-semibold text-emerald-700 pt-1 flex items-center gap-1.5">
                  <span>จำนวนที่แจ้งรับเดิม: {adjustItem.qty} ชิ้น</span>
                  {Number(adjustQty) > 0 && (
                    <>
                      <ArrowRight className="w-3.5 h-3.5" />
                      <span>
                        สต็อกหลังยืนยัน:{' '}
                        {Number(adjustItem.current_stock) + Number(adjustQty)} ชิ้น
                      </span>
                    </>
                  )}
                </div>
              </div>

              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">
                  จำนวนที่ตรวจนับรับจริง (ชิ้น){' '}
                  <span className="text-red-500">*</span>
                </label>
                <input
                  type="number"
                  min="1"
                  step="1"
                  required
                  value={adjustQty}
                  onChange={(e) => setAdjustQty(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">
                  หมายเหตุการตรวจสอบ{' '}
                  {isQtyChanged ? (
                    <span className="text-red-600 font-semibold">
                      * (จำเป็นต้องระบุเมื่อปรับจำนวน)
                    </span>
                  ) : (
                    <span className="text-slate-400 font-normal">(ถ้ามี)</span>
                  )}
                </label>

                {isQtyChanged && (
                  <div className="mb-2 flex items-center gap-1.5 text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
                    <AlertCircle className="w-4 h-4 text-amber-600 shrink-0" />
                    <span>
                      มีการปรับจำนวนจาก {adjustItem.qty} เป็น {adjustQty || 0} ชิ้น
                      กรุณาระบุสาเหตุ
                    </span>
                  </div>
                )}

                <textarea
                  rows={2}
                  required={Boolean(isQtyChanged)}
                  value={verifyNote}
                  onChange={(e) => setVerifyNote(e.target.value)}
                  placeholder={
                    isQtyChanged
                      ? 'เช่น ของส่งมาขาด 2 ชิ้น, สินค้าชำรุด 1 ชิ้น'
                      : 'หมายเหตุเพิ่มเติม (ไม่บังคับ)'
                  }
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>

              <div className="pt-2 flex items-center justify-end gap-2.5">
                <button
                  type="button"
                  disabled={savingAdjust}
                  onClick={() => setAdjustItem(null)}
                  className="px-4 py-2.5 rounded-xl border border-slate-300 text-slate-700 text-sm font-medium hover:bg-slate-50"
                >
                  ยกเลิก
                </button>
                <button
                  type="submit"
                  disabled={savingAdjust}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold shadow-sm transition disabled:opacity-60"
                >
                  {savingAdjust && <Loader2 className="w-4 h-4 animate-spin" />}
                  <span>
                    {savingAdjust ? 'กำลังบันทึก...' : 'ยืนยันจำนวนที่ตรวจรับ'}
                  </span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal ยืนยันการลบรายการรอตรวจ */}
      {deleteTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4">
          <div className="bg-white rounded-2xl shadow-xl border border-slate-200 w-full max-w-sm overflow-hidden p-6 space-y-4">
            <div className="flex items-start gap-3">
              <div className="w-10 h-10 rounded-xl bg-red-100 text-red-600 flex items-center justify-center shrink-0">
                <Trash2 className="w-5 h-5" />
              </div>
              <div>
                <h3 className="font-bold text-slate-800 text-base">
                  ยืนยันการลบรายการรับสต็อค
                </h3>
                <p className="text-xs text-slate-500 mt-1 leading-relaxed">
                  ต้องการลบรายการรับเข้า{' '}
                  <span className="font-semibold text-slate-800">
                    "{deleteTarget.product_name}"
                  </span>{' '}
                  จำนวน{' '}
                  <span className="font-semibold text-red-600">
                    {deleteTarget.qty} ชิ้น
                  </span>{' '}
                  ใช่หรือไม่? (รายการนี้จะไม่ถูกบวกเข้าสต็อก)
                </p>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-2">
              <button
                type="button"
                disabled={deleting}
                onClick={() => setDeleteTarget(null)}
                className="px-4 py-2 rounded-xl border border-slate-300 text-slate-700 text-sm font-medium hover:bg-slate-50"
              >
                ยกเลิก
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={handleConfirmDelete}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-red-600 hover:bg-red-700 text-white text-sm font-semibold shadow-sm transition disabled:opacity-60"
              >
                {deleting && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>{deleting ? 'กำลังลบ...' : 'ยืนยันลบรายการ'}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
