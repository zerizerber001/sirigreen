import React, { useState, useMemo, useEffect } from 'react';
import {
  Search,
  ClipboardList,
  Plus,
  Minus,
  Trash2,
  CheckCircle2,
  Loader2,
  PackageOpen,
  Tag,
  X,
  ArrowRight,
  AlertTriangle,
  Calendar,
} from 'lucide-react';
import { api } from '../services/api';

function formatLocalDate(dateObj) {
  const y = dateObj.getFullYear();
  const m = String(dateObj.getMonth() + 1).padStart(2, '0');
  const d = String(dateObj.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export default function StockCountSalePage({
  products,
  loading,
  onRefresh,
  registerModalClose,
  showToast,
}) {
  const todayStr = formatLocalDate(new Date());
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('ALL');
  // ALL | IN_STOCK | COUNTED
  const [listFilter, setListFilter] = useState('IN_STOCK');
  // remainingCounts เก็บจำนวนคงเหลือจริงเป็น string { [product_id]: '0' | '5' | ... }
  // หากไม่มี key หรือเป็น '' แปลว่ายังไม่ได้กรอกนับสต็อค
  const [remainingCounts, setRemainingCounts] = useState({});
  // discounts เก็บส่วนลดเป็นบาทต่อรายการ { [product_id]: string | number }
  const [discounts, setDiscounts] = useState({});
  const [saleDate, setSaleDate] = useState(todayStr);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!registerModalClose) return;
    if (confirmOpen) {
      registerModalClose(() => {
        if (!submitting) setConfirmOpen(false);
      });
    } else {
      registerModalClose(null);
    }
    return () => registerModalClose(null);
  }, [confirmOpen, submitting, registerModalClose]);

  // เฉพาะสินค้าที่เปิดขาย (active)
  const activeProducts = useMemo(
    () => products.filter((p) => p.status === 'active'),
    [products]
  );

  const categories = useMemo(() => {
    const set = new Set();
    activeProducts.forEach((p) => {
      if (p.category) set.add(p.category);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'th'));
  }, [activeProducts]);

  const productMap = useMemo(() => {
    const map = {};
    activeProducts.forEach((p) => {
      map[p.product_id] = p;
    });
    return map;
  }, [activeProducts]);

  // รายการที่มีส่วนต่าง (ขายออก = สต็อกเดิม - คงเหลือจริง > 0) เพื่อนำไปสร้างบิลขาย
  const billItems = useMemo(() => {
    return Object.entries(remainingCounts)
      .map(([pid, rawRem]) => {
        const product = productMap[pid];
        if (!product || rawRem === '' || rawRem === undefined) return null;

        const originalStock = Number(product.stock) || 0;
        const parsedRem = Math.floor(Number(rawRem));
        if (isNaN(parsedRem)) return null;

        const clampedRem = Math.min(Math.max(0, parsedRem), originalStock);
        const soldQty = originalStock - clampedRem;
        if (soldQty <= 0) return null;

        const grossSubtotal = soldQty * Number(product.price);
        const rawDisc = discounts[pid];
        const numericDisc =
          rawDisc === '' || rawDisc === undefined
            ? 0
            : Math.min(Math.max(0, Number(rawDisc) || 0), grossSubtotal);
        const netSubtotal = Math.max(0, grossSubtotal - numericDisc);

        return {
          ...product,
          originalStock,
          remainingStock: clampedRem,
          soldQty,
          grossSubtotal,
          rawDiscount: rawDisc ?? '',
          discount: numericDisc,
          subtotal: netSubtotal,
        };
      })
      .filter(Boolean);
  }, [remainingCounts, discounts, productMap]);

  const countedIds = useMemo(() => {
    const set = new Set();
    Object.entries(remainingCounts).forEach(([pid, val]) => {
      if (val !== '' && val !== undefined) set.add(pid);
    });
    return set;
  }, [remainingCounts]);

  const inStockCount = useMemo(
    () => activeProducts.filter((p) => (Number(p.stock) || 0) > 0).length,
    [activeProducts]
  );

  const filteredProducts = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return activeProducts.filter((p) => {
      const stock = Number(p.stock) || 0;
      const matchSearch =
        !q ||
        p.name.toLowerCase().includes(q) ||
        p.product_id.toLowerCase().includes(q);
      const matchCat =
        selectedCategory === 'ALL' || p.category === selectedCategory;

      let matchList = true;
      if (listFilter === 'IN_STOCK') matchList = stock > 0;
      else if (listFilter === 'COUNTED') matchList = countedIds.has(p.product_id);

      return matchSearch && matchCat && matchList;
    });
  }, [activeProducts, searchTerm, selectedCategory, listFilter, countedIds]);

  const totalSoldQty = useMemo(
    () => billItems.reduce((acc, item) => acc + item.soldQty, 0),
    [billItems]
  );

  const totalGross = useMemo(
    () => billItems.reduce((acc, item) => acc + item.grossSubtotal, 0),
    [billItems]
  );

  const totalDiscount = useMemo(
    () => billItems.reduce((acc, item) => acc + item.discount, 0),
    [billItems]
  );

  const totalAmount = useMemo(
    () => billItems.reduce((acc, item) => acc + item.subtotal, 0),
    [billItems]
  );

  const clearItem = (productId) => {
    setRemainingCounts((prev) => {
      const copy = { ...prev };
      delete copy[productId];
      return copy;
    });
    setDiscounts((prev) => {
      const copy = { ...prev };
      delete copy[productId];
      return copy;
    });
  };

  const clearAll = () => {
    setRemainingCounts({});
    setDiscounts({});
  };

  const setRemainingValue = (product, rawVal) => {
    const originalStock = Number(product.stock) || 0;
    if (originalStock <= 0) return;

    if (rawVal === '' || rawVal === null || rawVal === undefined) {
      clearItem(product.product_id);
      return;
    }

    const parsed = Math.floor(Number(rawVal));
    if (isNaN(parsed)) return;

    let clamped = parsed;
    if (parsed < 0) {
      clamped = 0;
    } else if (parsed > originalStock) {
      clamped = originalStock;
      showToast(
        `จำนวนคงเหลือของ "${product.name}" ต้องไม่เกินสต็อกเดิม (${originalStock} ชิ้น)`,
        'error'
      );
    }

    setRemainingCounts((prev) => ({
      ...prev,
      [product.product_id]: String(clamped),
    }));

    // ปรับเพดานส่วนลดอัตโนมัติไม่ให้เกินราคารวมของส่วนต่างที่จะขาย
    const soldQty = originalStock - clamped;
    if (soldQty <= 0) {
      setDiscounts((prev) => {
        if (!(product.product_id in prev)) return prev;
        const copy = { ...prev };
        delete copy[product.product_id];
        return copy;
      });
    } else {
      const maxLinePrice = soldQty * Number(product.price);
      setDiscounts((prev) => {
        const cur = prev[product.product_id];
        if (cur === '' || cur === undefined) return prev;
        const num = Number(cur) || 0;
        if (num > maxLinePrice) {
          return { ...prev, [product.product_id]: maxLinePrice };
        }
        return prev;
      });
    }
  };

  const stepRemaining = (product, delta) => {
    const originalStock = Number(product.stock) || 0;
    if (originalStock <= 0) return;

    const rawCur = remainingCounts[product.product_id];
    const current =
      rawCur === '' || rawCur === undefined ? originalStock : Number(rawCur);
    const next = Math.min(Math.max(0, current + delta), originalStock);
    setRemainingValue(product, String(next));
  };

  const updateItemDiscount = (productId, rawVal, maxGross) => {
    if (rawVal === '') {
      setDiscounts((prev) => ({ ...prev, [productId]: '' }));
      return;
    }
    const num = Number(rawVal);
    if (isNaN(num) || num < 0) return;
    const clamped = Math.min(num, maxGross);
    setDiscounts((prev) => ({
      ...prev,
      [productId]: num <= maxGross ? rawVal : clamped,
    }));
  };

  const handleOpenConfirm = () => {
    if (billItems.length === 0) return;

    for (const item of billItems) {
      if (item.soldQty > item.originalStock) {
        showToast(
          `จำนวนขายของ "${item.name}" เกินสต็อกที่มีอยู่ (คงเหลือ ${item.originalStock} ชิ้น)`,
          'error'
        );
        return;
      }
      if (item.discount < 0 || item.discount > item.grossSubtotal) {
        showToast(
          `ส่วนลดของ "${item.name}" ต้องไม่เกิน ฿${item.grossSubtotal}`,
          'error'
        );
        return;
      }
    }

    setConfirmOpen(true);
  };

  const handleConfirmCreateBill = async () => {
    if (billItems.length === 0) return;

    setSubmitting(true);
    try {
      const payloadItems = billItems.map((item) => ({
        product_id: item.product_id,
        qty: item.soldQty,
        discount: item.discount,
      }));

      const res = await api.saveSale(payloadItems, saleDate || todayStr);
      if (res && res.success) {
        showToast(
          res.message || 'สร้างบิลขายจากส่วนต่างสต็อคเรียบร้อยแล้ว'
        );
        setConfirmOpen(false);
        clearAll();
        await onRefresh(res.initData);
      } else {
        showToast(res?.message || 'ไม่สามารถบันทึกบิลขายได้', 'error');
        setConfirmOpen(false);
        await onRefresh(res?.initData);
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
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      {/* ฝั่งซ้าย: รายการสินค้าและช่องกรอกจำนวนสต็อคคงเหลือจริง */}
      <div className="lg:col-span-7 xl:col-span-8 space-y-4">
        <div className="bg-white rounded-2xl p-4 border border-slate-200/80 shadow-xs space-y-3">
          <div className="text-xs text-emerald-900 bg-emerald-50/80 border border-emerald-200 rounded-xl px-3.5 py-2.5 leading-relaxed">
            กรอกจำนวนสินค้าที่ <span className="font-bold">คงเหลือจริง</span>{' '}
            หน้าร้าน ระบบจะคำนวณส่วนต่าง (
            <span className="font-semibold">สต็อกเดิม − คงเหลือจริง</span>)
            และนำไปสร้างเป็นบิลขายให้อัตโนมัติ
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

          <div className="flex flex-wrap items-center justify-between gap-2">
            {/* ตัวกรองสถานะการนับ */}
            <div className="flex items-center gap-1.5">
              {[
                { id: 'IN_STOCK', label: `มีสต็อค (${inStockCount})` },
                { id: 'COUNTED', label: `กรอกแล้ว (${countedIds.size})` },
                { id: 'ALL', label: `ทั้งหมด (${activeProducts.length})` },
              ].map((btn) => (
                <button
                  key={btn.id}
                  type="button"
                  onClick={() => setListFilter(btn.id)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition ${
                    listFilter === btn.id
                      ? 'bg-slate-800 text-white shadow-xs'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  {btn.label}
                </button>
              ))}
            </div>
          </div>

          {/* ตัวกรองหมวดหมู่ */}
          <div className="flex items-center gap-2 overflow-x-auto pb-1">
            <button
              type="button"
              onClick={() => setSelectedCategory('ALL')}
              className={`px-3.5 py-1.5 rounded-full text-xs font-semibold whitespace-nowrap transition ${
                selectedCategory === 'ALL'
                  ? 'bg-emerald-600 text-white shadow-xs'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              ทุกหมวดหมู่
            </button>
            {categories.map((cat) => (
              <button
                key={cat}
                type="button"
                onClick={() => setSelectedCategory(cat)}
                className={`px-3.5 py-1.5 rounded-full text-xs font-semibold whitespace-nowrap transition ${
                  selectedCategory === cat
                    ? 'bg-emerald-600 text-white shadow-xs'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                {cat}
              </button>
            ))}
          </div>
        </div>

        {/* รายการสินค้าสำหรับกรอกสต็อคคงเหลือ */}
        {loading && activeProducts.length === 0 ? (
          <div className="bg-white rounded-2xl p-12 border border-slate-200/80 text-center text-slate-400">
            กำลังโหลดรายการสินค้า...
          </div>
        ) : filteredProducts.length === 0 ? (
          <div className="bg-white rounded-2xl p-12 border border-slate-200/80 text-center text-slate-400 flex flex-col items-center gap-2">
            <PackageOpen className="w-10 h-10 text-slate-300" />
            <span>
              {listFilter === 'COUNTED'
                ? 'ยังไม่มีสินค้าที่กรอกจำนวนคงเหลือ'
                : 'ไม่พบสินค้าที่ตรงตามเงื่อนไข'}
            </span>
          </div>
        ) : (
          <div className="space-y-3">
            {filteredProducts.map((p) => {
              const originalStock = Number(p.stock) || 0;
              const outOfStock = originalStock <= 0;
              const rawRem = remainingCounts[p.product_id];
              const isCounted = rawRem !== '' && rawRem !== undefined;
              const remNum = isCounted
                ? Math.min(Math.max(0, Math.floor(Number(rawRem) || 0)), originalStock)
                : null;
              const soldDiff = isCounted ? originalStock - remNum : 0;
              const hasSale = soldDiff > 0;
              const lineGross = soldDiff * Number(p.price);

              return (
                <div
                  key={p.product_id}
                  className={`bg-white rounded-2xl p-4 border transition flex flex-col sm:flex-row sm:items-center justify-between gap-4 ${
                    outOfStock
                      ? 'border-slate-200 opacity-60 bg-slate-50'
                      : hasSale
                      ? 'border-emerald-500 ring-2 ring-emerald-500/15 shadow-xs'
                      : isCounted
                      ? 'border-slate-300 bg-slate-50/50'
                      : 'border-slate-200/80 hover:border-emerald-300'
                  }`}
                >
                  {/* ข้อมูลสินค้า */}
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400">
                      <span className="font-mono">{p.product_id}</span>
                      <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-600">
                        {p.category}
                      </span>
                      <span className="font-semibold text-emerald-700">
                        ฿{Number(p.price).toLocaleString('th-TH')} / ชิ้น
                      </span>
                    </div>

                    <h3 className="font-semibold text-slate-800 text-sm sm:text-base leading-snug">
                      {p.name}
                    </h3>

                    <div className="flex flex-wrap items-center gap-2 pt-0.5 text-xs">
                      <span
                        className={`px-2 py-0.5 rounded-full font-semibold ${
                          outOfStock
                            ? 'bg-red-100 text-red-700'
                            : originalStock < 5
                            ? 'bg-amber-100 text-amber-800'
                            : 'bg-slate-100 text-slate-700'
                        }`}
                      >
                        สต็อกเดิม: {originalStock.toLocaleString('th-TH')} ชิ้น
                      </span>

                      {hasSale && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 font-bold">
                          <span>ขายออก {soldDiff.toLocaleString('th-TH')} ชิ้น</span>
                          <span className="text-emerald-600 font-semibold">
                            (฿{lineGross.toLocaleString('th-TH')})
                          </span>
                        </span>
                      )}

                      {isCounted && !hasSale && (
                        <span className="px-2 py-0.5 rounded-full bg-slate-200 text-slate-600 font-medium">
                          สต็อกเท่าเดิม (ไม่ขาย)
                        </span>
                      )}
                    </div>
                  </div>

                  {/* ส่วนกรอกจำนวนคงเหลือจริง */}
                  {outOfStock ? (
                    <span className="text-xs font-semibold text-red-600 px-3 py-1.5 rounded-xl bg-red-50 border border-red-100 self-start sm:self-center">
                      ไม่มีสต็อก
                    </span>
                  ) : (
                    <div className="flex flex-col sm:items-end gap-1.5 shrink-0">
                      <div className="text-[11px] font-medium text-slate-500">
                        สต็อกคงเหลือจริง (0–{originalStock})
                      </div>

                      <div className="flex items-center gap-2">
                        <div className="inline-flex items-center gap-1 bg-slate-100 rounded-xl p-1">
                          <button
                            type="button"
                            disabled={submitting || (isCounted && remNum <= 0)}
                            onClick={() => stepRemaining(p, -1)}
                            aria-label="ลดจำนวนคงเหลือ"
                            className="w-8 h-8 rounded-lg bg-white shadow-2xs flex items-center justify-center text-slate-700 hover:bg-slate-50 disabled:opacity-40"
                          >
                            <Minus className="w-4 h-4" />
                          </button>

                          <input
                            type="number"
                            inputMode="numeric"
                            min="0"
                            max={originalStock}
                            disabled={submitting}
                            value={isCounted ? rawRem : ''}
                            onChange={(e) => setRemainingValue(p, e.target.value)}
                            placeholder="เหลือ"
                            className={`w-16 text-center text-sm font-bold rounded-lg py-1.5 border focus:outline-none focus:ring-2 ${
                              hasSale
                                ? 'bg-emerald-50 border-emerald-400 text-emerald-900 focus:ring-emerald-500'
                                : 'bg-white border-slate-200 text-slate-800 focus:ring-emerald-500'
                            }`}
                          />

                          <button
                            type="button"
                            disabled={
                              submitting || (isCounted && remNum >= originalStock)
                            }
                            onClick={() => stepRemaining(p, 1)}
                            aria-label="เพิ่มจำนวนคงเหลือ"
                            className="w-8 h-8 rounded-lg bg-white shadow-2xs flex items-center justify-center text-slate-700 hover:bg-slate-50 disabled:opacity-40"
                          >
                            <Plus className="w-4 h-4" />
                          </button>
                        </div>

                        <button
                          type="button"
                          disabled={submitting}
                          onClick={() => setRemainingValue(p, '0')}
                          title="ขายหมด (เหลือ 0 ชิ้น)"
                          className={`px-2.5 py-2 rounded-xl text-xs font-semibold border transition whitespace-nowrap ${
                            isCounted && remNum === 0
                              ? 'bg-emerald-600 text-white border-emerald-600'
                              : 'bg-white text-slate-600 border-slate-200 hover:border-emerald-400 hover:text-emerald-700'
                          }`}
                        >
                          หมด (0)
                        </button>

                        {isCounted && (
                          <button
                            type="button"
                            disabled={submitting}
                            onClick={() => clearItem(p.product_id)}
                            title="ล้างค่าที่กรอก"
                            className="p-2 rounded-xl text-slate-400 hover:text-red-600 hover:bg-red-50 transition"
                          >
                            <X className="w-4 h-4" />
                          </button>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* ฝั่งขวา: สรุปส่วนต่างที่จะนำไปสร้างบิลขาย */}
      <div className="lg:col-span-5 xl:col-span-4 lg:sticky lg:top-20">
        <div className="bg-white rounded-2xl border border-slate-200/80 shadow-sm overflow-hidden flex flex-col">
          <div className="px-5 py-4 bg-emerald-950 text-white flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <ClipboardList className="w-5 h-5 text-emerald-400" />
              <h2 className="font-bold">สรุปบิลขายจากส่วนต่าง</h2>
            </div>
            {countedIds.size > 0 && (
              <button
                type="button"
                disabled={submitting}
                onClick={clearAll}
                className="text-xs text-emerald-200 hover:text-white underline"
              >
                ล้างทั้งหมด
              </button>
            )}
          </div>

          <div className="divide-y divide-slate-100 max-h-[450px] overflow-y-auto">
            {billItems.length === 0 ? (
              <div className="px-5 py-14 text-center text-slate-400 text-sm">
                กรอกจำนวน <span className="font-semibold text-slate-500">สต็อกคงเหลือจริง</span>{' '}
                ทางด้านซ้าย
                <br />
                รายการที่มีส่วนต่างจะแสดงที่นี่
              </div>
            ) : (
              billItems.map((item) => {
                const hasDiscount = item.discount > 0;
                return (
                  <div key={item.product_id} className="p-4 space-y-2.5">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="font-semibold text-slate-800 text-sm truncate">
                          {item.name}
                        </div>
                        <div className="text-xs text-slate-500 mt-0.5 flex flex-wrap items-center gap-1">
                          <span>สต็อก {item.originalStock}</span>
                          <ArrowRight className="w-3 h-3 text-slate-400" />
                          <span>เหลือ {item.remainingStock}</span>
                          <span className="text-slate-300">•</span>
                          <span>
                            ฿{Number(item.price).toLocaleString('th-TH')} / ชิ้น
                          </span>
                        </div>
                      </div>

                      <button
                        type="button"
                        disabled={submitting}
                        onClick={() => clearItem(item.product_id)}
                        aria-label="ลบรายการ"
                        className="p-1.5 text-slate-400 hover:text-red-600 rounded-lg hover:bg-red-50 transition"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>

                    <div className="flex items-center justify-between">
                      <span className="inline-flex items-center px-2.5 py-1 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-800 text-xs font-bold">
                        ขายออก {item.soldQty.toLocaleString('th-TH')} ชิ้น
                      </span>

                      <div className="text-right">
                        {hasDiscount && (
                          <div className="text-xs text-slate-400 line-through">
                            ฿{item.grossSubtotal.toLocaleString('th-TH')}
                          </div>
                        )}
                        <div className="text-sm font-bold text-emerald-700">
                          ฿
                          {item.subtotal.toLocaleString('th-TH', {
                            minimumFractionDigits: 0,
                            maximumFractionDigits: 2,
                          })}
                        </div>
                      </div>
                    </div>

                    {/* ช่องใส่ส่วนลดรายการนี้ (บาท) */}
                    <div className="flex items-center justify-between gap-2 pt-0.5">
                      <label className="inline-flex items-center gap-1.5 text-xs text-slate-500">
                        <Tag
                          className={`w-3.5 h-3.5 ${
                            hasDiscount ? 'text-rose-500' : 'text-slate-400'
                          }`}
                        />
                        <span>ส่วนลดรายการนี้ (บาท)</span>
                      </label>

                      <div className="relative flex items-center">
                        <input
                          type="number"
                          min="0"
                          max={item.grossSubtotal}
                          step="1"
                          disabled={submitting}
                          value={item.rawDiscount}
                          onChange={(e) =>
                            updateItemDiscount(
                              item.product_id,
                              e.target.value,
                              item.grossSubtotal
                            )
                          }
                          placeholder="0"
                          className={`w-24 pl-2.5 pr-6 py-1 rounded-lg border text-right text-xs font-semibold focus:outline-none focus:ring-2 ${
                            hasDiscount
                              ? 'border-rose-300 bg-rose-50/60 text-rose-700 focus:ring-rose-400'
                              : 'border-slate-200 bg-slate-50 text-slate-700 focus:bg-white focus:ring-emerald-500'
                          }`}
                        />
                        {hasDiscount ? (
                          <button
                            type="button"
                            disabled={submitting}
                            onClick={() =>
                              updateItemDiscount(
                                item.product_id,
                                '',
                                item.grossSubtotal
                              )
                            }
                            title="ล้างส่วนลด"
                            className="absolute right-1.5 text-rose-400 hover:text-rose-600"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        ) : (
                          <span className="absolute right-2 text-[11px] text-slate-400 pointer-events-none">
                            ฿
                          </span>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          <div className="p-5 bg-slate-50 border-t border-slate-200/80 space-y-4">
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="text-xs font-medium text-slate-600">
                  วันที่ขาย
                </label>
                {saleDate !== todayStr && (
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => setSaleDate(todayStr)}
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
                  value={saleDate}
                  onChange={(e) => setSaleDate(e.target.value || todayStr)}
                  className={`w-full pl-9 pr-3 py-2 rounded-xl border text-sm bg-white focus:outline-none focus:ring-2 ${
                    saleDate !== todayStr
                      ? 'border-amber-400 bg-amber-50/40 text-amber-900 focus:ring-amber-400'
                      : 'border-slate-300 focus:ring-emerald-500'
                  }`}
                />
              </div>
            </div>

            <div className="space-y-1.5 text-sm">
              <div className="flex items-center justify-between text-slate-600">
                <span>รายการที่จะสร้างบิล</span>
                <span>
                  {billItems.length} รายการ ({totalSoldQty.toLocaleString('th-TH')}{' '}
                  ชิ้น)
                </span>
              </div>

              {totalDiscount > 0 && (
                <>
                  <div className="flex items-center justify-between text-slate-500 text-xs">
                    <span>ยอดรวมก่อนลด</span>
                    <span>
                      ฿
                      {totalGross.toLocaleString('th-TH', {
                        minimumFractionDigits: 0,
                        maximumFractionDigits: 2,
                      })}
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-rose-600 font-semibold text-xs">
                    <span>ส่วนลดรวม</span>
                    <span>
                      -฿
                      {totalDiscount.toLocaleString('th-TH', {
                        minimumFractionDigits: 0,
                        maximumFractionDigits: 2,
                      })}
                    </span>
                  </div>
                </>
              )}

              <div className="flex items-center justify-between text-lg font-bold text-slate-900 pt-1">
                <span>ยอดรวมสุทธิ</span>
                <span className="text-emerald-700 text-2xl">
                  ฿
                  {totalAmount.toLocaleString('th-TH', {
                    minimumFractionDigits: 0,
                    maximumFractionDigits: 2,
                  })}
                </span>
              </div>
            </div>

            <button
              type="button"
              disabled={submitting || billItems.length === 0}
              onClick={handleOpenConfirm}
              className="w-full flex items-center justify-center gap-2 py-3.5 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 active:bg-emerald-800 text-white font-bold shadow-md shadow-emerald-600/20 transition disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <CheckCircle2 className="w-5 h-5" />
              <span>ตรวจสอบและสร้างบิลขาย</span>
            </button>
          </div>
        </div>
      </div>

      {/* Modal ยืนยันก่อนสร้างบิลขายและตัดสต็อค */}
      {confirmOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4">
          <div className="bg-white rounded-2xl shadow-xl border border-slate-200 w-full max-w-lg overflow-hidden flex flex-col max-h-[90vh]">
            <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-amber-100 text-amber-700 flex items-center justify-center shrink-0">
                  <AlertTriangle className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-bold text-slate-800 text-base">
                    ยืนยันการสร้างบิลขายจากส่วนต่างสต็อค
                  </h3>
                  <p className="text-xs text-slate-500">
                    กรุณาตรวจสอบยอดคงเหลือและจำนวนที่ขายออกก่อนกดยืนยัน
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={submitting}
                onClick={() => setConfirmOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-600"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto flex-1 space-y-2">
              <div className="flex items-center gap-2 text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2">
                <Calendar className="w-4 h-4 text-emerald-600 shrink-0" />
                <span>
                  วันที่บันทึกบิลขาย:{' '}
                  <strong className="text-slate-800">{saleDate}</strong>
                  {saleDate !== todayStr && (
                    <span className="ml-1.5 px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 text-[10px] font-semibold">
                      กำหนดเอง
                    </span>
                  )}
                </span>
              </div>

              <div className="rounded-xl border border-slate-200 overflow-hidden">
                <table className="w-full text-xs sm:text-sm text-left">
                  <thead className="bg-slate-50 text-slate-600 text-xs border-b border-slate-200">
                    <tr>
                      <th className="px-3 py-2.5 font-semibold">สินค้า</th>
                      <th className="px-3 py-2.5 font-semibold text-center">
                        เดิม → เหลือ
                      </th>
                      <th className="px-3 py-2.5 font-semibold text-right">
                        ขายออก
                      </th>
                      <th className="px-3 py-2.5 font-semibold text-right">
                        ยอดสุทธิ
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {billItems.map((item) => (
                      <tr key={item.product_id}>
                        <td className="px-3 py-2.5 font-medium text-slate-800">
                          {item.name}
                          {item.discount > 0 && (
                            <div className="text-[11px] text-rose-600 font-normal">
                              ส่วนลด -฿{item.discount.toLocaleString('th-TH')}
                            </div>
                          )}
                        </td>
                        <td className="px-3 py-2.5 text-center text-slate-500 whitespace-nowrap">
                          {item.originalStock} → {item.remainingStock}
                        </td>
                        <td className="px-3 py-2.5 text-right font-bold text-emerald-700 whitespace-nowrap">
                          {item.soldQty} ชิ้น
                        </td>
                        <td className="px-3 py-2.5 text-right font-semibold text-slate-800 whitespace-nowrap">
                          ฿
                          {item.subtotal.toLocaleString('th-TH', {
                            minimumFractionDigits: 0,
                            maximumFractionDigits: 2,
                          })}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="pt-2 flex items-center justify-between text-sm font-bold text-slate-900">
                <span>
                  รวมทั้งหมด {billItems.length} รายการ (
                  {totalSoldQty.toLocaleString('th-TH')} ชิ้น)
                </span>
                <span className="text-xl text-emerald-700">
                  ฿
                  {totalAmount.toLocaleString('th-TH', {
                    minimumFractionDigits: 0,
                    maximumFractionDigits: 2,
                  })}
                </span>
              </div>
            </div>

            <div className="px-6 py-4 bg-slate-50 border-t border-slate-100 flex items-center justify-end gap-2.5">
              <button
                type="button"
                disabled={submitting}
                onClick={() => setConfirmOpen(false)}
                className="px-4 py-2.5 rounded-xl border border-slate-300 text-slate-700 text-sm font-medium hover:bg-white transition"
              >
                กลับไปแก้ไข
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={handleConfirmCreateBill}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-bold shadow-sm transition disabled:opacity-60"
              >
                {submitting ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>กำลังสร้างบิลขาย...</span>
                  </>
                ) : (
                  <>
                    <CheckCircle2 className="w-4 h-4" />
                    <span>ยืนยันสร้างบิลขาย</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
