import React, { useState, useMemo, useEffect, useCallback } from 'react';
import {
  PackagePlus,
  History,
  Loader2,
  Search,
  ClipboardCheck,
  Plus,
  Minus,
  Trash2,
  PackageOpen,
  CheckCircle2,
  Calendar,
} from 'lucide-react';
import { api } from '../services/api';
import Pagination from '../components/Pagination';

function formatLocalDate(dateObj) {
  const y = dateObj.getFullYear();
  const m = String(dateObj.getMonth() + 1).padStart(2, '0');
  const d = String(dateObj.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export default function StockInPage({
  products,
  recentStockIn,
  totalStockInCount = 0,
  loading,
  onRefresh,
  onNavigate,
  showToast,
}) {
  const todayStr = formatLocalDate(new Date());
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('ALL');
  // cart เก็บเป็น { [product_id]: number | '' }
  const [cart, setCart] = useState({});
  const [entryDate, setEntryDate] = useState(todayStr);
  const [note, setNote] = useState('');
  const [submitting, setSubmitting] = useState(false);

  // Server-side Pagination และตัวกรองวันที่สำหรับตารางประวัติการรับเข้า
  const [histStartDate, setHistStartDate] = useState('');
  const [histEndDate, setHistEndDate] = useState('');
  const [histPreset, setHistPreset] = useState('ALL');
  const [histPage, setHistPage] = useState(1);
  const [histPageSize, setHistPageSize] = useState(10);
  const [histItems, setHistItems] = useState(recentStockIn || []);
  const [histTotalItems, setHistTotalItems] = useState(
    totalStockInCount || (recentStockIn?.length ?? 0)
  );
  const [histTotalPages, setHistTotalPages] = useState(1);
  const [histLoading, setHistLoading] = useState(false);

  const hasDateFilter = Boolean(histStartDate || histEndDate);

  useEffect(() => {
    if (!hasDateFilter && histPage === 1 && histPageSize === 10) {
      setHistItems(recentStockIn || []);
      const total = totalStockInCount || (recentStockIn?.length ?? 0);
      setHistTotalItems(total);
      setHistTotalPages(Math.max(1, Math.ceil(total / 10)));
    }
  }, [recentStockIn, totalStockInCount, histPage, histPageSize, hasDateFilter]);

  const loadHistoryPage = useCallback(
    async (
      targetPage,
      targetSize = histPageSize,
      start = histStartDate,
      end = histEndDate
    ) => {
      if (start && end && start > end) {
        showToast('วันที่เริ่มต้นต้องไม่มากกว่าวันที่สิ้นสุด', 'error');
        return;
      }
      setHistLoading(true);
      try {
        const res = await api.getStockHistory({
          historyType: 'in',
          page: targetPage,
          pageSize: targetSize,
          startDate: start,
          endDate: end,
        });
        if (res && res.success) {
          setHistItems(Array.isArray(res.items) ? res.items : []);
          setHistPage(res.page || targetPage);
          setHistTotalItems(res.totalItems || 0);
          setHistTotalPages(res.totalPages || 1);
        }
      } catch (err) {
        if (err?.code !== 'UNAUTHORIZED') {
          showToast(err?.message || 'โหลดหน้าประวัติรับเข้าไม่สำเร็จ', 'error');
        }
      } finally {
        setHistLoading(false);
      }
    },
    [histPageSize, histStartDate, histEndDate, showToast]
  );

  const applyHistPreset = (preset) => {
    const now = new Date();
    let start = '';
    let end = '';

    if (preset === 'TODAY') {
      start = formatLocalDate(now);
      end = start;
    } else if (preset === '7DAYS') {
      end = formatLocalDate(now);
      const d = new Date(now);
      d.setDate(d.getDate() - 6);
      start = formatLocalDate(d);
    } else if (preset === 'MONTH') {
      end = formatLocalDate(now);
      start = formatLocalDate(new Date(now.getFullYear(), now.getMonth(), 1));
    }

    setHistPreset(preset);
    setHistStartDate(start);
    setHistEndDate(end);
    setHistPage(1);
    loadHistoryPage(1, histPageSize, start, end);
  };

  const handleHistFilterSubmit = (e) => {
    e.preventDefault();
    setHistPreset(histStartDate || histEndDate ? 'CUSTOM' : 'ALL');
    setHistPage(1);
    loadHistoryPage(1, histPageSize, histStartDate, histEndDate);
  };

  const categories = useMemo(() => {
    const set = new Set();
    products.forEach((p) => {
      if (p.category) set.add(p.category);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'th'));
  }, [products]);

  const filteredProducts = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return products.filter((p) => {
      const matchSearch =
        !q ||
        p.name.toLowerCase().includes(q) ||
        p.product_id.toLowerCase().includes(q);
      const matchCat =
        selectedCategory === 'ALL' || p.category === selectedCategory;
      return matchSearch && matchCat;
    });
  }, [products, searchTerm, selectedCategory]);

  const productMap = useMemo(() => {
    const map = {};
    products.forEach((p) => {
      map[p.product_id] = p;
    });
    return map;
  }, [products]);

  const cartItems = useMemo(() => {
    return Object.entries(cart)
      .map(([pid, rawQty]) => {
        const product = productMap[pid];
        if (!product) return null;
        const numQty = rawQty === '' ? '' : Number(rawQty) || 0;
        return {
          ...product,
          rawQty,
          qty: typeof numQty === 'number' ? numQty : 0,
        };
      })
      .filter(Boolean);
  }, [cart, productMap]);

  const totalUnits = useMemo(
    () => cartItems.reduce((acc, item) => acc + (Number(item.qty) || 0), 0),
    [cartItems]
  );

  const addToCart = (product, step = 1) => {
    setCart((prev) => {
      const cur = Number(prev[product.product_id]) || 0;
      return {
        ...prev,
        [product.product_id]: cur + step,
      };
    });
  };

  const updateCartQty = (productId, nextVal) => {
    if (nextVal === '') {
      setCart((prev) => ({ ...prev, [productId]: '' }));
      return;
    }
    const parsed = Math.floor(Number(nextVal));
    if (isNaN(parsed)) return;
    if (parsed <= 0) {
      setCart((prev) => {
        const copy = { ...prev };
        delete copy[productId];
        return copy;
      });
      return;
    }
    setCart((prev) => ({ ...prev, [productId]: parsed }));
  };

  const normalizeEmptyQty = (productId) => {
    setCart((prev) => {
      if (prev[productId] === '' || Number(prev[productId]) <= 0) {
        return { ...prev, [productId]: 1 };
      }
      return prev;
    });
  };

  const removeFromCart = (productId) => {
    setCart((prev) => {
      const copy = { ...prev };
      delete copy[productId];
      return copy;
    });
  };

  const clearCart = () => setCart({});

  const handleSubmitBatch = async () => {
    if (cartItems.length === 0) return;

    const payloadItems = [];
    for (const item of cartItems) {
      const q = Number(item.qty);
      if (!Number.isInteger(q) || q <= 0) {
        showToast(`กรุณาระบุจำนวนรับเข้าของ "${item.name}" ให้มากกว่า 0`, 'error');
        return;
      }
      payloadItems.push({
        product_id: item.product_id,
        qty: q,
      });
    }

    setSubmitting(true);
    try {
      const res = await api.addStockIn({
        items: payloadItems,
        date: entryDate || todayStr,
        note: note.trim(),
      });

      if (res && res.success) {
        showToast(res.message || 'บันทึกรับเข้าสต็อคเรียบร้อยแล้ว');
        clearCart();
        setNote('');
        setHistPage(1);
        await onRefresh(res.initData);
        if (hasDateFilter || histPageSize !== 10) {
          await loadHistoryPage(1, histPageSize, histStartDate, histEndDate);
        }
      } else {
        showToast(res?.message || 'บันทึกรับเข้าสต็อคไม่สำเร็จ', 'error');
      }
    } catch (err) {
      if (err?.code !== 'UNAUTHORIZED') {
        showToast(err?.message || 'เกิดข้อผิดพลาดในการเชื่อมต่อ', 'error');
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* ส่วนบน: เลือกการ์ดสินค้าฝั่งซ้าย + ตะกร้ารับเข้าสต็อคฝั่งขวา (เหมือนหน้าขาย POS) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* ฝั่งซ้าย: กริดเลือกสินค้า */}
        <div className="lg:col-span-7 xl:col-span-8 space-y-4">
          <div className="bg-white rounded-2xl p-4 border border-slate-200/80 shadow-xs space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-amber-900 bg-amber-50 border border-amber-200 rounded-xl px-3.5 py-2">
              <span>
                แตะเลือกสินค้าหลายรายการพร้อมกันได้ทันที • รายการที่บันทึกจะรอผู้ขายกดยืนยันในเมนู{' '}
                <strong>4. ตรวจสอบรับสต็อค</strong>
              </span>
              {onNavigate && (
                <button
                  type="button"
                  onClick={() => onNavigate('verify-stock')}
                  className="inline-flex items-center gap-1 font-semibold text-amber-800 underline hover:text-amber-950 shrink-0"
                >
                  <ClipboardCheck className="w-3.5 h-3.5" />
                  <span>ไปหน้าตรวจรับ</span>
                </button>
              )}
            </div>

            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="ค้นหาชื่อสินค้า หรือรหัสสินค้า..."
                className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
            </div>

            <div className="flex items-center gap-2 overflow-x-auto pb-1">
              <button
                type="button"
                onClick={() => setSelectedCategory('ALL')}
                className={`px-3.5 py-1.5 rounded-full text-xs font-semibold whitespace-nowrap transition ${selectedCategory === 'ALL'
                  ? 'bg-emerald-600 text-white shadow-xs'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
              >
                ทั้งหมด ({products.length})
              </button>
              {categories.map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setSelectedCategory(cat)}
                  className={`px-3.5 py-1.5 rounded-full text-xs font-semibold whitespace-nowrap transition ${selectedCategory === cat
                    ? 'bg-emerald-600 text-white shadow-xs'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                    }`}
                >
                  {cat}
                </button>
              ))}
            </div>
          </div>

          {/* กริดการ์ดสินค้า */}
          {loading && products.length === 0 ? (
            <div className="bg-white rounded-2xl p-12 border border-slate-200/80 text-center text-slate-400">
              กำลังโหลดรายการสินค้า...
            </div>
          ) : filteredProducts.length === 0 ? (
            <div className="bg-white rounded-2xl p-12 border border-slate-200/80 text-center text-slate-400 flex flex-col items-center gap-2">
              <PackageOpen className="w-10 h-10 text-slate-300" />
              <span>ไม่พบรายการสินค้าที่ค้นหา</span>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3.5">
              {filteredProducts.map((p) => {
                const stock = Number(p.stock) || 0;
                const pendingIn = Number(p.pending_in) || 0;
                const inCartQty = Number(cart[p.product_id]) || 0;
                const isSelected = p.product_id in cart;

                return (
                  <button
                    key={p.product_id}
                    type="button"
                    onClick={() => addToCart(p, 1)}
                    className={`relative text-left bg-white rounded-2xl p-4 border transition flex flex-col justify-between min-h-[128px] ${isSelected
                      ? 'border-emerald-500 ring-2 ring-emerald-500/20 shadow-sm'
                      : 'border-slate-200/80 hover:border-emerald-400 hover:shadow-sm'
                      }`}
                  >
                    {isSelected && (
                      <span className="absolute -top-2 -right-2 px-2 h-6 rounded-full bg-emerald-600 text-white text-xs font-bold flex items-center justify-center shadow">
                        +{inCartQty}
                      </span>
                    )}

                    <div>
                      <div className="flex items-center justify-between gap-2 text-xs text-slate-400">
                        <span className="font-mono">{p.product_id}</span>
                        <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 truncate max-w-[115px]">
                          {p.category}
                        </span>
                      </div>
                      <h3 className="font-semibold text-slate-800 mt-1.5 line-clamp-2">
                        {p.name}
                      </h3>
                      {p.status === 'inactive' && (
                        <span className="text-[11px] text-slate-400">
                          (ปิดขายชั่วคราว)
                        </span>
                      )}
                    </div>

                    <div className="mt-3 pt-2.5 border-t border-slate-100 flex items-center justify-between gap-2">
                      <span className="text-xs text-slate-500">
                        พร้อมขาย{' '}
                        <strong className="text-slate-700">{stock}</strong> ชิ้น
                      </span>

                      {pendingIn > 0 ? (
                        <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-amber-100 text-amber-800">
                          +{pendingIn} รอตรวจ
                        </span>
                      ) : (
                        <span className="text-xs font-semibold text-emerald-600">
                          + แตะเพื่อเพิ่ม
                        </span>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* ฝั่งขวา: ตะกร้ารับเข้าสต็อคหลายรายการ */}
        <div className="lg:col-span-5 xl:col-span-4 lg:sticky lg:top-20">
          <div className="bg-white rounded-2xl border border-slate-200/80 shadow-sm overflow-hidden flex flex-col">
            <div className="px-5 py-4 bg-emerald-950 text-white flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <PackagePlus className="w-5 h-5 text-emerald-400" />
                <h2 className="font-bold">รายการที่จะรับเข้าสต็อค</h2>
              </div>
              {cartItems.length > 0 && (
                <button
                  type="button"
                  disabled={submitting}
                  onClick={clearCart}
                  className="text-xs text-emerald-200 hover:text-white underline"
                >
                  ล้างรายการ
                </button>
              )}
            </div>

            <div className="divide-y divide-slate-100 max-h-[380px] overflow-y-auto">
              {cartItems.length === 0 ? (
                <div className="px-5 py-14 text-center text-slate-400 text-sm">
                  แตะเลือกสินค้าทางด้านซ้ายเพื่อเพิ่มรายการรับเข้าสต็อค
                </div>
              ) : (
                cartItems.map((item) => {
                  const curStock = Number(item.stock) || 0;
                  return (
                    <div key={item.product_id} className="p-4 space-y-2.5">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="font-semibold text-slate-800 text-sm truncate">
                            {item.name}
                          </div>
                          <div className="text-xs text-slate-500">
                            สต็อกเดิม {curStock} ชิ้น
                            {item.qty > 0 && (
                              <span className="text-emerald-700 font-medium">
                                {' '}
                                → หลังตรวจรับ {curStock + item.qty} ชิ้น
                              </span>
                            )}
                          </div>
                        </div>
                        <button
                          type="button"
                          disabled={submitting}
                          onClick={() => removeFromCart(item.product_id)}
                          aria-label="ลบรายการ"
                          className="p-1.5 text-slate-400 hover:text-red-600 rounded-lg hover:bg-red-50 transition"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>

                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <div className="inline-flex items-center gap-1.5 bg-slate-100 rounded-xl p-1">
                          <button
                            type="button"
                            disabled={submitting}
                            onClick={() =>
                              updateCartQty(
                                item.product_id,
                                (Number(item.qty) || 1) - 1
                              )
                            }
                            className="w-7 h-7 rounded-lg bg-white shadow-2xs flex items-center justify-center text-slate-700 hover:bg-slate-50"
                          >
                            <Minus className="w-3.5 h-3.5" />
                          </button>

                          <input
                            type="number"
                            min="1"
                            disabled={submitting}
                            value={item.rawQty}
                            onChange={(e) =>
                              updateCartQty(item.product_id, e.target.value)
                            }
                            onBlur={() => normalizeEmptyQty(item.product_id)}
                            className="w-14 text-center text-sm font-bold bg-white rounded-md py-0.5 border border-slate-200 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                          />

                          <button
                            type="button"
                            disabled={submitting}
                            onClick={() =>
                              updateCartQty(
                                item.product_id,
                                (Number(item.qty) || 0) + 1
                              )
                            }
                            className="w-7 h-7 rounded-lg bg-white shadow-2xs flex items-center justify-center text-slate-700 hover:bg-slate-50"
                          >
                            <Plus className="w-3.5 h-3.5" />
                          </button>
                        </div>

                        {/* ปุ่มบวกด่วน +5 / +10 */}
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            disabled={submitting}
                            onClick={() => addToCart(item, 5)}
                            className="px-2 py-1 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-700 text-xs font-semibold border border-emerald-200 transition"
                          >
                            +5
                          </button>
                          <button
                            type="button"
                            disabled={submitting}
                            onClick={() => addToCart(item, 10)}
                            className="px-2 py-1 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-700 text-xs font-semibold border border-emerald-200 transition"
                          >
                            +10
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            {/* วันที่รับเข้า หมายเหตุ และปุ่มยืนยันบันทึกรวดเดียว */}
            <div className="p-5 bg-slate-50 border-t border-slate-200/80 space-y-3.5">
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-xs font-medium text-slate-600">
                    วันที่รับเข้าสต็อค
                  </label>
                  {entryDate !== todayStr && (
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={() => setEntryDate(todayStr)}
                      className="text-[11px] font-semibold text-amber-700 hover:underline"
                    >
                      กลับเป็นวันนี้
                    </button>
                  )}
                </div>
                <div className="relative">
                  <Calendar className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="date"
                    disabled={submitting}
                    value={entryDate}
                    onChange={(e) => setEntryDate(e.target.value || todayStr)}
                    className={`w-full pl-9 pr-3 py-2 rounded-xl border text-sm bg-white focus:outline-none focus:ring-2 ${
                      entryDate !== todayStr
                        ? 'border-amber-400 bg-amber-50/40 text-amber-900 focus:ring-amber-400'
                        : 'border-slate-300 focus:ring-emerald-500'
                    }`}
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 mb-1">
                  หมายเหตุล็อตนี้ (ถ้ามี)
                </label>
                <input
                  type="text"
                  disabled={submitting}
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="เช่น รับของเข้ารอบเช้า, เติมสต็อคหน้าร้าน"
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 bg-white text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>

              <div className="flex items-center justify-between text-sm pt-1">
                <span className="text-slate-600">รวมรายการรับเข้า</span>
                <span className="font-bold text-emerald-700 text-base">
                  {cartItems.length} รายการ (+{totalUnits.toLocaleString('th-TH')} ชิ้น)
                </span>
              </div>

              <button
                type="button"
                disabled={submitting || cartItems.length === 0}
                onClick={handleSubmitBatch}
                className="w-full flex items-center justify-center gap-2 py-3.5 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 active:bg-emerald-800 text-white font-bold shadow-md shadow-emerald-600/20 transition disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {submitting ? (
                  <>
                    <Loader2 className="w-5 h-5 animate-spin" />
                    <span>กำลังบันทึกรับเข้าสต็อค...</span>
                  </>
                ) : (
                  <>
                    <CheckCircle2 className="w-5 h-5" />
                    <span>ยืนยันรับเข้าสต็อคทั้งหมด</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* ส่วนล่าง: ตารางประวัติการรับเข้า (โหลดทีละหน้าจาก Server พร้อมตัวกรองวันที่) */}
      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-100 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <History className="w-5 h-5 text-emerald-600" />
              <h2 className="font-semibold text-slate-800">
                ประวัติการรับเข้าสต็อค
              </h2>
            </div>
            <span className="text-xs text-slate-500 bg-slate-100 px-2.5 py-1 rounded-full">
              ทั้งหมด {histTotalItems.toLocaleString('th-TH')} รายการ
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {[
              { id: 'ALL', label: 'ทั้งหมด' },
              { id: 'TODAY', label: 'วันนี้' },
              { id: '7DAYS', label: '7 วันล่าสุด' },
              { id: 'MONTH', label: 'เดือนนี้' },
            ].map((btn) => (
              <button
                key={btn.id}
                type="button"
                onClick={() => applyHistPreset(btn.id)}
                className={`px-3 py-1 rounded-full text-xs font-semibold transition ${
                  histPreset === btn.id
                    ? 'bg-emerald-600 text-white shadow-xs'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                {btn.label}
              </button>
            ))}
          </div>

          <form
            onSubmit={handleHistFilterSubmit}
            className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end"
          >
            <div className="sm:col-span-4">
              <label className="block text-[11px] font-medium text-slate-500 mb-1">
                ตั้งแต่วันที่
              </label>
              <div className="relative">
                <Calendar className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="date"
                  value={histStartDate}
                  onChange={(e) => {
                    setHistStartDate(e.target.value);
                    setHistPreset('CUSTOM');
                  }}
                  className="w-full pl-8 pr-2.5 py-1.5 rounded-xl border border-slate-300 text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>
            </div>

            <div className="sm:col-span-4">
              <label className="block text-[11px] font-medium text-slate-500 mb-1">
                ถึงวันที่
              </label>
              <div className="relative">
                <Calendar className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="date"
                  value={histEndDate}
                  onChange={(e) => {
                    setHistEndDate(e.target.value);
                    setHistPreset('CUSTOM');
                  }}
                  className="w-full pl-8 pr-2.5 py-1.5 rounded-xl border border-slate-300 text-xs sm:text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>
            </div>

            <div className="sm:col-span-4 flex items-center gap-2">
              <button
                type="submit"
                disabled={histLoading}
                className="flex-1 inline-flex items-center justify-center gap-1.5 py-1.5 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs sm:text-sm font-semibold transition disabled:opacity-60"
              >
                <Search className="w-3.5 h-3.5" />
                <span>กรอง</span>
              </button>
              {hasDateFilter && (
                <button
                  type="button"
                  disabled={histLoading}
                  onClick={() => applyHistPreset('ALL')}
                  className="py-1.5 px-3 rounded-xl border border-slate-300 text-slate-600 hover:bg-slate-50 text-xs sm:text-sm font-medium transition"
                >
                  ล้าง
                </button>
              )}
            </div>
          </form>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-slate-50 text-slate-600 text-xs uppercase border-b border-slate-200/70">
              <tr>
                <th className="px-4 py-3 font-semibold">วัน-เวลา</th>
                <th className="px-4 py-3 font-semibold">สินค้า</th>
                <th className="px-4 py-3 font-semibold text-right">จำนวน</th>
                <th className="px-4 py-3 font-semibold text-center">สถานะ</th>
                <th className="px-4 py-3 font-semibold">หมายเหตุ</th>
                <th className="px-4 py-3 font-semibold">ผู้บันทึก</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading || histLoading ? (
                <tr>
                  <td colSpan={6} className="px-4 py-10 text-center text-slate-400">
                    <span className="inline-flex items-center gap-2">
                      <Loader2 className="w-4 h-4 animate-spin text-emerald-600" />
                      กำลังโหลดประวัติรับเข้า...
                    </span>
                  </td>
                </tr>
              ) : histItems.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-10 text-center text-slate-400">
                    ยังไม่มีประวัติการรับสินค้าเข้าสต็อค
                  </td>
                </tr>
              ) : (
                histItems.map((row, idx) => {
                  const isPending = row.status === 'pending';
                  return (
                    <tr
                      key={`${row.record_id || idx}`}
                      className="hover:bg-slate-50/80"
                    >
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
                        <span
                          className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-bold ${isPending
                            ? 'bg-amber-100 text-amber-800'
                            : 'bg-emerald-100 text-emerald-800'
                            }`}
                        >
                          +{Number(row.qty).toLocaleString('th-TH')}
                        </span>
                      </td>
                      <td className="px-4 py-3 text-center whitespace-nowrap">
                        {isPending ? (
                          <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold bg-amber-100 text-amber-800">
                            รอตรวจสอบ
                          </span>
                        ) : (
                          <span className="inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-100 text-emerald-800">
                            ยืนยันแล้ว
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-slate-600 max-w-[200px] truncate">
                        {row.verify_note || row.note || '-'}
                      </td>
                      <td className="px-4 py-3 text-slate-500 whitespace-nowrap">
                        {row.recorded_by}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        <Pagination
          page={histPage}
          totalPages={histTotalPages}
          totalItems={histTotalItems}
          pageSize={histPageSize}
          pageSizeOptions={[10, 15, 30, 50]}
          onPageChange={(nextP) => {
            setHistPage(nextP);
            loadHistoryPage(nextP, histPageSize, histStartDate, histEndDate);
          }}
          onPageSizeChange={(nextSize) => {
            setHistPageSize(nextSize);
            setHistPage(1);
            loadHistoryPage(1, nextSize, histStartDate, histEndDate);
          }}
          loading={histLoading}
        />
      </div>
    </div>
  );
}
