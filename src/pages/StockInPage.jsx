import React, { useState, useMemo } from 'react';
import {
  PackagePlus,
  History,
  Loader2,
  Search,
  ClipboardCheck,
} from 'lucide-react';
import { api } from '../services/api';

export default function StockInPage({
  products,
  recentStockIn,
  loading,
  onRefresh,
  onNavigate,
  showToast,
}) {
  const [productFilter, setProductFilter] = useState('');
  const [selectedProductId, setSelectedProductId] = useState('');
  const [qty, setQty] = useState('');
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

  const handleSubmit = async (e) => {
    e.preventDefault();
    const numQty = Number(qty);

    if (!selectedProductId) {
      showToast('กรุณาเลือกสินค้าที่ต้องการรับเข้าสต็อค', 'error');
      return;
    }
    if (!Number.isInteger(numQty) || numQty <= 0) {
      showToast('กรุณากรอกจำนวนรับเข้าเป็นจำนวนเต็มมากกว่า 0', 'error');
      return;
    }

    setSubmitting(true);
    try {
      const res = await api.addStockIn({
        product_id: selectedProductId,
        qty: numQty,
        note: note.trim(),
      });

      if (res && res.success) {
        showToast(res.message || 'บันทึกรับเข้าสต็อคสำเร็จ');
        setQty('');
        setNote('');
        await onRefresh(res.initData);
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
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
      {/* ฟอร์มรับสินค้าเข้าสต็อค */}
      <div className="lg:col-span-5">
        <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs p-5 sm:p-6">
          <div className="flex items-center gap-2.5 mb-5">
            <div className="w-10 h-10 rounded-xl bg-emerald-100 text-emerald-700 flex items-center justify-center">
              <PackagePlus className="w-5 h-5" />
            </div>
            <div>
              <h2 className="font-bold text-slate-800">บันทึกรับสินค้าเข้าสต็อค</h2>
              <p className="text-xs text-slate-500">
                เพิ่มจำนวนสินค้าเข้าคลังพร้อมบันทึกผู้ทำรายการอัตโนมัติ
              </p>
            </div>
          </div>

          <div className="mb-4 rounded-xl bg-amber-50 border border-amber-200 px-3.5 py-2.5 text-xs text-amber-900 flex items-start justify-between gap-2">
            <span>
              รายการที่รับเข้าจะมีสถานะ <strong>"รอตรวจสอบ"</strong>{' '}
              และจะบวกเข้าสต็อกพร้อมขายเมื่อผู้ขายกดยืนยันในเมนู{' '}
              <strong>4. ตรวจสอบรับสต็อค</strong>
            </span>
            {onNavigate && (
              <button
                type="button"
                onClick={() => onNavigate('verify-stock')}
                className="shrink-0 inline-flex items-center gap-1 font-semibold text-amber-800 underline hover:text-amber-950"
              >
                <ClipboardCheck className="w-3.5 h-3.5" />
                <span>ไปหน้าตรวจรับ</span>
              </button>
            )}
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
                <option value="">-- กรุณาเลือกสินค้า ({filteredProducts.length} รายการ) --</option>
                {filteredProducts.map((p) => (
                  <option key={p.product_id} value={p.product_id}>
                    [{p.product_id}] {p.name} (คงเหลือ {p.stock} ชิ้น)
                  </option>
                ))}
              </select>
            </div>

            {selectedProduct && (
              <div className="rounded-xl bg-emerald-50/80 border border-emerald-200 px-4 py-3 text-xs text-emerald-900 flex items-center justify-between">
                <div>
                  <div className="font-semibold">{selectedProduct.name}</div>
                  <div className="text-emerald-700 mt-0.5">
                    หมวดหมู่: {selectedProduct.category} • ราคาขาย ฿
                    {Number(selectedProduct.price).toLocaleString('th-TH')}
                  </div>
                </div>
                <div className="text-right">
                  <div className="text-emerald-700">สต็อกพร้อมขายปัจจุบัน</div>
                  <div className="text-base font-bold text-emerald-800">
                    {selectedProduct.stock} ชิ้น
                  </div>
                  {Number(qty) > 0 && (
                    <div className="text-[11px] text-amber-700 font-medium">
                      (+{Number(qty)} รอผู้ขายตรวจรับ)
                    </div>
                  )}
                </div>
              </div>
            )}

            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">
                จำนวนที่รับเข้า (ชิ้น) <span className="text-red-500">*</span>
              </label>
              <input
                type="number"
                min="1"
                step="1"
                required
                value={qty}
                onChange={(e) => setQty(e.target.value)}
                placeholder="กรอกจำนวนเต็ม เช่น 10, 50"
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
            </div>

            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">
                หมายเหตุ (ถ้ามี)
              </label>
              <textarea
                rows={2}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="เช่น รับของล็อตใหม่จากสวน, เติมสต็อคประจำสัปดาห์"
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
            </div>

            <button
              type="submit"
              disabled={submitting || products.length === 0}
              className="w-full flex items-center justify-center gap-2 py-3 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold shadow-sm shadow-emerald-600/20 transition disabled:opacity-60"
            >
              {submitting ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>กำลังบันทึกรับเข้าสต็อค...</span>
                </>
              ) : (
                <>
                  <PackagePlus className="w-4 h-4" />
                  <span>ยืนยันรับเข้าสต็อค</span>
                </>
              )}
            </button>
          </form>
        </div>
      </div>

      {/* ตารางประวัติการรับเข้าล่าสุด */}
      <div className="lg:col-span-7">
        <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <History className="w-5 h-5 text-emerald-600" />
              <h2 className="font-semibold text-slate-800">
                ประวัติการรับเข้าสต็อคล่าสุด
              </h2>
            </div>
            <span className="text-xs text-slate-500 bg-slate-100 px-2.5 py-1 rounded-full">
              {recentStockIn.length} รายการล่าสุด
            </span>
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
                {loading && recentStockIn.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-10 text-center text-slate-400">
                      กำลังโหลดประวัติรับเข้า...
                    </td>
                  </tr>
                ) : recentStockIn.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-10 text-center text-slate-400">
                      ยังไม่มีประวัติการรับสินค้าเข้าสต็อค
                    </td>
                  </tr>
                ) : (
                  recentStockIn.map((row, idx) => {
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
                            className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-bold ${
                              isPending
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
                        <td className="px-4 py-3 text-slate-600 max-w-[180px] truncate">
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
        </div>
      </div>
    </div>
  );
}
