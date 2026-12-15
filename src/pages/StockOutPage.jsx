import React, { useState, useMemo } from 'react';
import {
  PackageMinus,
  History,
  Loader2,
  Search,
  AlertTriangle,
} from 'lucide-react';
import { api } from '../services/api';

const STOCK_OUT_REASONS = [
  'สินค้าเสีย / เน่าเสีย',
  'ชำรุดเสียหาย',
  'สินค้าหมดอายุ',
  'เบิกใช้งานในร้าน / ตัวอย่าง',
  'ปรับปรุงยอดสต็อกเกินจริง',
  'อื่นๆ',
];

export default function StockOutPage({
  products,
  recentStockOut = [],
  loading,
  onRefresh,
  showToast,
}) {
  const [productFilter, setProductFilter] = useState('');
  const [selectedProductId, setSelectedProductId] = useState('');
  const [qty, setQty] = useState('');
  const [reason, setReason] = useState(STOCK_OUT_REASONS[0]);
  const [note, setNote] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const filteredProducts = useMemo(() => {
    const q = productFilter.trim().toLowerCase();
    if (!q) return products;
    return products.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        p.product_id.toLowerCase().includes(q) ||
        (p.category || '').toLowerCase().includes(q)
    );
  }, [products, productFilter]);

  const selectedProduct = useMemo(
    () => products.find((p) => p.product_id === selectedProductId) || null,
    [products, selectedProductId]
  );

  const currentStock = Number(selectedProduct?.stock) || 0;
  const numericQty = Number(qty) || 0;
  const exceedsStock = selectedProduct && numericQty > currentStock;

  const handleSubmit = async (e) => {
    e.preventDefault();
    const numQty = Number(qty);
    const trimmedNote = note.trim();

    if (!selectedProductId || !selectedProduct) {
      showToast('กรุณาเลือกสินค้าที่ต้องการตัดสต็อก', 'error');
      return;
    }
    if (!Number.isInteger(numQty) || numQty <= 0) {
      showToast('กรุณากรอกจำนวนที่ตัดเป็นจำนวนเต็มมากกว่า 0', 'error');
      return;
    }
    if (numQty > currentStock) {
      showToast(
        `ไม่สามารถตัดสต็อกเกินจำนวนคงเหลือได้ (คงเหลือ ${currentStock} ชิ้น)`,
        'error'
      );
      return;
    }
    if (!reason) {
      showToast('กรุณาเลือกสาเหตุการตัดสต็อก', 'error');
      return;
    }
    if (!trimmedNote) {
      showToast('กรุณาระบุรายละเอียด/หมายเหตุการตัดสต็อก', 'error');
      return;
    }

    setSubmitting(true);
    try {
      const res = await api.addStockOut({
        product_id: selectedProductId,
        qty: numQty,
        reason,
        note: trimmedNote,
      });

      if (res && res.success) {
        showToast(res.message || 'บันทึกการตัดสต็อกเรียบร้อยแล้ว');
        setQty('');
        setNote('');
        await onRefresh(res.initData);
      } else {
        showToast(res?.message || 'ไม่สามารถตัดสต็อกได้', 'error');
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
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
      {/* ฟอร์มตัดสต็อกสินค้า */}
      <div className="lg:col-span-5">
        <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs p-5 sm:p-6">
          <div className="flex items-center gap-2.5 mb-4">
            <div className="w-10 h-10 rounded-xl bg-rose-100 text-rose-700 flex items-center justify-center">
              <PackageMinus className="w-5 h-5" />
            </div>
            <div>
              <h2 className="font-bold text-slate-800">บันทึกการตัดสต็อกสินค้า</h2>
              <p className="text-xs text-slate-500">
                หักยอดออกจากสต็อกคงเหลือโดยไม่คิดเป็นยอดขาย
              </p>
            </div>
          </div>

          <div className="mb-4 rounded-xl bg-rose-50/70 border border-rose-200 px-3.5 py-2.5 text-xs text-rose-900">
            ใช้สำหรับตัดสต็อกของเสีย ชำรุด หมดอายุ หรือปรับลดยอดสต็อกให้ตรงกับของจริง
            (บังคับระบุสาเหตุและหมายเหตุทุกครั้ง)
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">
                ค้นหาตัวเลือกสินค้า
              </label>
              <div className="relative mb-2">
                <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={productFilter}
                  onChange={(e) => setProductFilter(e.target.value)}
                  placeholder="พิมพ์ชื่อหรือรหัสเพื่อกรองรายการ..."
                  className="w-full pl-10 pr-3.5 py-2 rounded-xl border border-slate-200 bg-slate-50 text-sm focus:bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>

              <label className="block text-sm font-medium text-slate-700 mb-1">
                เลือกสินค้า <span className="text-red-500">*</span>
              </label>
              <select
                required
                value={selectedProductId}
                onChange={(e) => setSelectedProductId(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
              >
                <option value="">
                  -- กรุณาเลือกสินค้า ({filteredProducts.length} รายการ) --
                </option>
                {filteredProducts.map((p) => (
                  <option
                    key={p.product_id}
                    value={p.product_id}
                    disabled={Number(p.stock) <= 0}
                  >
                    [{p.product_id}] {p.name} (คงเหลือ {p.stock} ชิ้น)
                    {Number(p.stock) <= 0 ? ' - ไม่มีสต็อกให้ตัด' : ''}
                  </option>
                ))}
              </select>
            </div>

            {selectedProduct && (
              <div
                className={`rounded-xl border px-4 py-3 text-xs flex items-center justify-between ${
                  exceedsStock
                    ? 'bg-red-50 border-red-300 text-red-900'
                    : 'bg-slate-50 border-slate-200 text-slate-800'
                }`}
              >
                <div>
                  <div className="font-semibold">{selectedProduct.name}</div>
                  <div className="text-slate-500 mt-0.5">
                    หมวดหมู่: {selectedProduct.category}
                  </div>
                </div>
                <div className="text-right">
                  <div className="text-slate-500">สต็อกคงเหลือ</div>
                  <div className="text-base font-bold">
                    {currentStock}
                    {numericQty > 0 && (
                      <span
                        className={
                          exceedsStock ? 'text-red-600' : 'text-rose-600'
                        }
                      >
                        {' '}
                        → {currentStock - numericQty}
                      </span>
                    )}{' '}
                    ชิ้น
                  </div>
                </div>
              </div>
            )}

            {exceedsStock && (
              <div className="flex items-center gap-1.5 text-xs text-red-700 bg-red-50 border border-red-200 rounded-xl px-3 py-2">
                <AlertTriangle className="w-4 h-4 shrink-0" />
                <span>จำนวนที่ตัดเกินสต็อกคงเหลือที่มีอยู่ ({currentStock} ชิ้น)</span>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">
                  จำนวนที่ตัด (ชิ้น) <span className="text-red-500">*</span>
                </label>
                <input
                  type="number"
                  min="1"
                  max={selectedProduct ? Math.max(1, currentStock) : undefined}
                  step="1"
                  required
                  value={qty}
                  onChange={(e) => setQty(e.target.value)}
                  placeholder="เช่น 1, 5"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">
                  สาเหตุการตัดสต็อก <span className="text-red-500">*</span>
                </label>
                <select
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                >
                  {STOCK_OUT_REASONS.map((r) => (
                    <option key={r} value={r}>
                      {r}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">
                รายละเอียด / หมายเหตุ <span className="text-red-500">*</span>
              </label>
              <textarea
                rows={2}
                required
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="ระบุรายละเอียด เช่น ใบช้ำเสียหายจากการขนส่ง 2 ต้น"
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
            </div>

            <button
              type="submit"
              disabled={
                submitting ||
                products.length === 0 ||
                Boolean(exceedsStock) ||
                (selectedProduct && currentStock <= 0)
              }
              className="w-full flex items-center justify-center gap-2 py-3 px-4 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-sm font-semibold shadow-sm shadow-rose-600/20 transition disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {submitting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>กำลังบันทึกการตัดสต็อก...</span>
                </>
              ) : (
                <>
                  <PackageMinus className="w-4 h-4" />
                  <span>ยืนยันตัดสต็อกสินค้า</span>
                </>
              )}
            </button>
          </form>
        </div>
      </div>

      {/* ตารางประวัติการตัดสต็อกล่าสุด */}
      <div className="lg:col-span-7">
        <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <History className="w-5 h-5 text-rose-600" />
              <h2 className="font-semibold text-slate-800">
                ประวัติการตัดสต็อกล่าสุด
              </h2>
            </div>
            <span className="text-xs text-slate-500 bg-slate-100 px-2.5 py-1 rounded-full">
              {recentStockOut.length} รายการล่าสุด
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-50 text-slate-600 text-xs uppercase border-b border-slate-200/70">
                <tr>
                  <th className="px-4 py-3 font-semibold">วัน-เวลา</th>
                  <th className="px-4 py-3 font-semibold">สินค้า</th>
                  <th className="px-4 py-3 font-semibold text-right">จำนวนที่ตัด</th>
                  <th className="px-4 py-3 font-semibold">สาเหตุ / หมายเหตุ</th>
                  <th className="px-4 py-3 font-semibold">ผู้บันทึก</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {loading && recentStockOut.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-4 py-10 text-center text-slate-400">
                      กำลังโหลดประวัติการตัดสต็อก...
                    </td>
                  </tr>
                ) : recentStockOut.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-4 py-10 text-center text-slate-400">
                      ยังไม่มีประวัติการตัดสต็อกสินค้า
                    </td>
                  </tr>
                ) : (
                  recentStockOut.map((row, idx) => (
                    <tr
                      key={`${row.date}-${row.time}-${row.product_id}-${idx}`}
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
                        <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-bold bg-rose-100 text-rose-700">
                          -{Number(row.qty).toLocaleString('th-TH')}
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        <div className="text-xs font-semibold text-slate-700">
                          {row.reason}
                        </div>
                        <div className="text-xs text-slate-500 max-w-[200px] truncate">
                          {row.note || '-'}
                        </div>
                      </td>
                      <td className="px-4 py-3 text-slate-500 whitespace-nowrap text-xs">
                        {row.recorded_by}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}
