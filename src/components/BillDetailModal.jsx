import React, { useState, useEffect, useMemo } from 'react';
import {
  X,
  Receipt,
  Edit3,
  Ban,
  Plus,
  Minus,
  Trash2,
  Loader2,
  CheckCircle2,
  UserCheck,
  Clock,
  AlertTriangle,
} from 'lucide-react';
import { api } from '../services/api';

export default function BillDetailModal({
  bill: initialBill,
  billId,
  isAdmin = false,
  products = [],
  onClose,
  onBillUpdated,
  registerModalClose,
  showToast,
}) {
  const [bill, setBill] = useState(initialBill || null);
  const [loading, setLoading] = useState(!initialBill && Boolean(billId));
  const [isEditing, setIsEditing] = useState(false);
  const [editItems, setEditItems] = useState([]);
  const [addProductId, setAddProductId] = useState('');
  const [saving, setSaving] = useState(false);
  const [confirmCancel, setConfirmCancel] = useState(false);

  useEffect(() => {
    if (!registerModalClose) return;
    registerModalClose(() => onClose());
    return () => registerModalClose(null);
  }, [onClose, registerModalClose]);

  useEffect(() => {
    if (initialBill) {
      setBill(initialBill);
      setLoading(false);
      return;
    }
    if (!billId) return;

    let cancelled = false;
    setLoading(true);
    api
      .getBillDetail(billId)
      .then((res) => {
        if (cancelled) return;
        if (res && res.success && res.bill) {
          setBill(res.bill);
        } else {
          showToast?.(res?.message || 'ไม่พบรายละเอียดบิล', 'error');
          onClose();
        }
      })
      .catch((err) => {
        if (!cancelled && err?.code !== 'UNAUTHORIZED') {
          showToast?.(err?.message || 'ดึงข้อมูลบิลไม่สำเร็จ', 'error');
          onClose();
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [initialBill, billId, onClose, showToast]);

  const productMap = useMemo(() => {
    const map = {};
    products.forEach((p) => {
      map[p.product_id] = p;
    });
    return map;
  }, [products]);

  // จำนวนเดิมของแต่ละสินค้าในบิลนี้ (ใช้คำนวณโควตาสต็อกสูงสุดที่แก้ไขได้)
  const originalQtyMap = useMemo(() => {
    const map = {};
    if (bill && Array.isArray(bill.items)) {
      bill.items.forEach((it) => {
        map[it.product_id] = (map[it.product_id] || 0) + (Number(it.qty) || 0);
      });
    }
    return map;
  }, [bill]);

  const getMaxAllowedStock = (pid) => {
    const currentAvail = Number(productMap[pid]?.stock) || 0;
    const oldInBill = Number(originalQtyMap[pid]) || 0;
    return currentAvail + oldInBill;
  };

  const startEditing = () => {
    if (!bill) return;
    setEditItems(
      bill.items.map((it) => ({
        product_id: it.product_id,
        product_name: it.product_name,
        unit_price: Number(it.unit_price) || 0,
        qty: Number(it.qty) || 1,
        discount: Number(it.discount) || 0,
      }))
    );
    setConfirmCancel(false);
    setIsEditing(true);
  };

  const updateEditQty = (pid, nextQty) => {
    const maxAllowed = getMaxAllowedStock(pid);
    if (nextQty <= 0) {
      setEditItems((prev) => prev.filter((it) => it.product_id !== pid));
      return;
    }
    const clamped = Math.min(Math.floor(nextQty), Math.max(1, maxAllowed));
    setEditItems((prev) =>
      prev.map((it) => {
        if (it.product_id !== pid) return it;
        const maxGross = clamped * it.unit_price;
        return {
          ...it,
          qty: clamped,
          discount: Math.min(Number(it.discount) || 0, maxGross),
        };
      })
    );
  };

  const updateEditDiscount = (pid, rawVal) => {
    setEditItems((prev) =>
      prev.map((it) => {
        if (it.product_id !== pid) return it;
        const maxGross = it.qty * it.unit_price;
        if (rawVal === '') return { ...it, discount: '' };
        const num = Number(rawVal);
        if (isNaN(num) || num < 0) return it;
        return { ...it, discount: Math.min(num, maxGross) };
      })
    );
  };

  const removeEditItem = (pid) => {
    setEditItems((prev) => prev.filter((it) => it.product_id !== pid));
  };

  const handleAddNewItemToBill = () => {
    if (!addProductId) return;
    const prod = productMap[addProductId];
    if (!prod) return;

    const maxAllowed = getMaxAllowedStock(addProductId);
    if (maxAllowed <= 0) {
      showToast?.(`สินค้า "${prod.name}" สต็อกหมด ไม่สามารถเพิ่มได้`, 'error');
      return;
    }

    setEditItems((prev) => {
      const existing = prev.find((it) => it.product_id === addProductId);
      if (existing) {
        if (existing.qty >= maxAllowed) {
          showToast?.(`เลือก "${prod.name}" ครบตามสต็อกที่มีแล้ว`, 'error');
          return prev;
        }
        return prev.map((it) =>
          it.product_id === addProductId ? { ...it, qty: it.qty + 1 } : it
        );
      }
      return [
        ...prev,
        {
          product_id: prod.product_id,
          product_name: prod.name,
          unit_price: Number(prod.price) || 0,
          qty: 1,
          discount: 0,
        },
      ];
    });
    setAddProductId('');
  };

  const editTotals = useMemo(() => {
    let totalQty = 0;
    let gross = 0;
    let disc = 0;
    editItems.forEach((it) => {
      const q = Number(it.qty) || 0;
      const g = q * (Number(it.unit_price) || 0);
      const d = Math.min(Math.max(0, Number(it.discount) || 0), g);
      totalQty += q;
      gross += g;
      disc += d;
    });
    return {
      totalQty,
      gross,
      disc,
      net: Math.max(0, gross - disc),
    };
  }, [editItems]);

  const handleSaveBillEdit = async () => {
    if (!bill) return;
    if (editItems.length === 0) {
      showToast?.(
        'ต้องมีสินค้าอย่างน้อย 1 รายการในบิล (หากต้องการยกเลิกทั้งบิล ให้ใช้ปุ่มยกเลิกบิล)',
        'error'
      );
      return;
    }

    setSaving(true);
    try {
      const payloadItems = editItems.map((it) => ({
        product_id: it.product_id,
        qty: Number(it.qty),
        discount: Number(it.discount) || 0,
      }));

      const res = await api.updateSaleBill(bill.bill_id, payloadItems);
      if (res && res.success) {
        showToast?.(res.message || 'บันทึกการแก้ไขบิลเรียบร้อยแล้ว');
        if (res.bill) setBill(res.bill);
        setIsEditing(false);
        await onBillUpdated?.(res.initData, res.bill);
      } else {
        showToast?.(res?.message || 'ไม่สามารถแก้ไขบิลได้', 'error');
      }
    } catch (err) {
      if (err?.code !== 'UNAUTHORIZED') {
        showToast?.(err?.message || 'เกิดข้อผิดพลาดในการเชื่อมต่อ', 'error');
      }
    } finally {
      setSaving(false);
    }
  };

  const handleCancelBill = async () => {
    if (!bill) return;
    setSaving(true);
    try {
      const res = await api.cancelSaleBill(bill.bill_id);
      if (res && res.success) {
        showToast?.(res.message || 'ยกเลิกบิลและคืนสต็อกเรียบร้อยแล้ว');
        if (res.bill) setBill(res.bill);
        setConfirmCancel(false);
        setIsEditing(false);
        await onBillUpdated?.(res.initData, res.bill);
      } else {
        showToast?.(res?.message || 'ไม่สามารถยกเลิกบิลได้', 'error');
      }
    } catch (err) {
      if (err?.code !== 'UNAUTHORIZED') {
        showToast?.(err?.message || 'เกิดข้อผิดพลาดในการเชื่อมต่อ', 'error');
      }
    } finally {
      setSaving(false);
    }
  };

  // ตัวเลือกสินค้าสำหรับเพิ่มเข้าบิลตอนแก้ไข
  const addableProducts = useMemo(() => {
    return products.filter(
      (p) => p.status === 'active' && getMaxAllowedStock(p.product_id) > 0
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [products, originalQtyMap]);

  const isCancelled = bill?.status === 'cancelled';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 backdrop-blur-xs p-3 sm:p-4">
      <div className="bg-white rounded-2xl shadow-2xl border border-slate-200 w-full max-w-2xl max-h-[92dvh] flex flex-col overflow-hidden">
        {/* ส่วนหัวหน้าต่างบิล */}
        <div className="px-5 sm:px-6 py-4 border-b border-slate-200 flex items-center justify-between bg-slate-50 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div
              className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                isCancelled
                  ? 'bg-red-100 text-red-600'
                  : 'bg-emerald-100 text-emerald-700'
              }`}
            >
              <Receipt className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="font-bold text-slate-800 text-base truncate">
                  {bill ? `รายละเอียดบิล ${bill.bill_id}` : 'กำลังโหลดบิล...'}
                </h3>
                {bill && (
                  <span
                    className={`px-2.5 py-0.5 rounded-full text-xs font-semibold ${
                      isCancelled
                        ? 'bg-red-100 text-red-700 border border-red-200'
                        : bill.edited_by
                        ? 'bg-amber-100 text-amber-900 border border-amber-200'
                        : 'bg-emerald-100 text-emerald-800 border border-emerald-200'
                    }`}
                  >
                    {isCancelled
                      ? 'ยกเลิกบิลแล้ว'
                      : bill.edited_by
                      ? 'บิลมีการแก้ไข'
                      : 'ขายสำเร็จ'}
                  </span>
                )}
              </div>
              {bill && (
                <div className="text-xs text-slate-500 flex flex-wrap items-center gap-x-3 gap-y-0.5 mt-0.5">
                  <span className="inline-flex items-center gap-1">
                    <Clock className="w-3.5 h-3.5" />
                    {bill.date} {bill.time}
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <UserCheck className="w-3.5 h-3.5" />
                    ผู้ขาย: <strong>{bill.seller}</strong>
                  </span>
                </div>
              )}
            </div>
          </div>

          <button
            type="button"
            disabled={saving}
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-200/70 hover:text-slate-700 transition"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* เนื้อหาในบิล */}
        <div className="flex-1 overflow-y-auto p-5 sm:p-6 space-y-4">
          {loading || !bill ? (
            <div className="py-16 flex flex-col items-center justify-center gap-2 text-slate-400">
              <Loader2 className="w-7 h-7 animate-spin text-emerald-600" />
              <span className="text-sm">กำลังดึงรายละเอียดบิล...</span>
            </div>
          ) : (
            <>
              {/* แถบแสดงชื่อผู้แก้ไข / ผู้ยกเลิกบิล (Audit Trail) */}
              {bill.edited_by && (
                <div
                  className={`rounded-xl px-4 py-3 text-xs border flex items-start gap-2.5 ${
                    isCancelled
                      ? 'bg-red-50 border-red-200 text-red-900'
                      : 'bg-amber-50 border-amber-200 text-amber-950'
                  }`}
                >
                  {isCancelled ? (
                    <Ban className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                  ) : (
                    <Edit3 className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                  )}
                  <div>
                    <div className="font-semibold">
                      {isCancelled
                        ? `ยกเลิกบิลและคืนสต็อกโดย: ${bill.edited_by}`
                        : `แก้ไขบิลล่าสุดโดย: ${bill.edited_by}`}
                    </div>
                    {bill.edited_at && (
                      <div className="opacity-80 mt-0.5">
                        เมื่อเวลา: {bill.edited_at}
                      </div>
                    )}
                  </div>
                </div>
              )}

              {/* กล่องยืนยันการยกเลิกบิล */}
              {confirmCancel && !isCancelled && (
                <div className="rounded-xl bg-red-50 border border-red-300 p-4 space-y-3">
                  <div className="flex items-start gap-2.5 text-red-900 text-xs sm:text-sm">
                    <AlertTriangle className="w-5 h-5 text-red-600 shrink-0 mt-0.5" />
                    <div>
                      <div className="font-bold">
                        ยืนยันการยกเลิกบิล {bill.bill_id} ใช่หรือไม่?
                      </div>
                      <div className="text-xs text-red-700 mt-0.5">
                        จำนวนสินค้าทุกตัวในบิลนี้จะถูกคืนกลับเข้าสต็อกพร้อมขายทันที
                        และบันทึกชื่อของคุณเป็นผู้ยกเลิกบิล
                      </div>
                    </div>
                  </div>
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => setConfirmCancel(false)}
                      className="px-3.5 py-1.5 rounded-lg border border-slate-300 bg-white text-slate-700 text-xs font-semibold hover:bg-slate-50"
                    >
                      ไม่ยกเลิก
                    </button>
                    <button
                      type="button"
                      disabled={saving}
                      onClick={handleCancelBill}
                      className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-semibold shadow-2xs"
                    >
                      {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                      <span>ยืนยันยกเลิกบิลและคืนสต็อก</span>
                    </button>
                  </div>
                </div>
              )}

              {/* โหมดปกติ: ตารางดูรายการสินค้าในบิล */}
              {!isEditing ? (
                <div className="border border-slate-200 rounded-xl overflow-hidden">
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm text-left">
                      <thead className="bg-slate-50 text-slate-600 text-xs uppercase border-b border-slate-200">
                        <tr>
                          <th className="px-4 py-2.5 font-semibold">สินค้า</th>
                          <th className="px-4 py-2.5 font-semibold text-right">
                            ราคา/หน่วย
                          </th>
                          <th className="px-4 py-2.5 font-semibold text-right">
                            จำนวน
                          </th>
                          <th className="px-4 py-2.5 font-semibold text-right">
                            ส่วนลด
                          </th>
                          <th className="px-4 py-2.5 font-semibold text-right">
                            ยอดสุทธิ
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {bill.items.map((it, idx) => (
                          <tr
                            key={`${it.product_id}-${idx}`}
                            className={isCancelled ? 'opacity-60 line-through' : ''}
                          >
                            <td className="px-4 py-3">
                              <div className="font-medium text-slate-800">
                                {it.product_name}
                              </div>
                              <div className="text-xs font-mono text-slate-400">
                                {it.product_id}
                              </div>
                            </td>
                            <td className="px-4 py-3 text-right text-slate-600 whitespace-nowrap">
                              ฿{Number(it.unit_price).toLocaleString('th-TH')}
                            </td>
                            <td className="px-4 py-3 text-right font-semibold text-slate-700 whitespace-nowrap">
                              {Number(it.qty).toLocaleString('th-TH')}
                            </td>
                            <td className="px-4 py-3 text-right whitespace-nowrap">
                              {Number(it.discount) > 0 ? (
                                <span className="text-xs font-semibold text-rose-600">
                                  -฿{Number(it.discount).toLocaleString('th-TH')}
                                </span>
                              ) : (
                                <span className="text-slate-300">-</span>
                              )}
                            </td>
                            <td className="px-4 py-3 text-right font-bold text-emerald-700 whitespace-nowrap">
                              ฿{Number(it.total_price).toLocaleString('th-TH')}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              ) : (
                /* โหมดแก้ไขบิลสำหรับ Admin */
                <div className="space-y-3">
                  <div className="text-xs text-emerald-900 bg-emerald-50 border border-emerald-200 rounded-xl px-3.5 py-2.5">
                    โหมดแก้ไขบิล (Admin): ระบบจะคำนวณคืนหรือตัดสต็อกตามส่วนต่างให้อัตโนมัติ
                    และบันทึกชื่อของคุณเป็นผู้แก้ไขบิล
                  </div>

                  {/* เพิ่มสินค้าตัวอื่นเข้าบิล */}
                  <div className="flex gap-2">
                    <select
                      value={addProductId}
                      disabled={saving}
                      onChange={(e) => setAddProductId(e.target.value)}
                      className="flex-1 px-3 py-2 rounded-xl border border-slate-300 text-xs sm:text-sm bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                    >
                      <option value="">+ เลือกสินค้าเพื่อเพิ่มเข้าบิลนี้...</option>
                      {addableProducts.map((p) => (
                        <option key={p.product_id} value={p.product_id}>
                          [{p.product_id}] {p.name} - ฿{p.price} (คงเหลือ {p.stock})
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      disabled={!addProductId || saving}
                      onClick={handleAddNewItemToBill}
                      className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold disabled:opacity-40 shrink-0"
                    >
                      เพิ่มลงบิล
                    </button>
                  </div>

                  <div className="border border-slate-200 rounded-xl divide-y divide-slate-100">
                    {editItems.length === 0 ? (
                      <div className="py-8 text-center text-xs text-slate-400">
                        ไม่มีสินค้าในบิล กรุณาเพิ่มสินค้าอย่างน้อย 1 รายการ
                      </div>
                    ) : (
                      editItems.map((it) => {
                        const maxAllowed = getMaxAllowedStock(it.product_id);
                        const lineGross = it.qty * it.unit_price;
                        const lineDisc = Math.min(
                          Math.max(0, Number(it.discount) || 0),
                          lineGross
                        );
                        const lineNet = Math.max(0, lineGross - lineDisc);

                        return (
                          <div
                            key={it.product_id}
                            className="p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                          >
                            <div className="min-w-0">
                              <div className="font-semibold text-sm text-slate-800 truncate">
                                {it.product_name}
                              </div>
                              <div className="text-xs text-slate-500">
                                ฿{it.unit_price.toLocaleString('th-TH')} / ชิ้น •
                                แก้ไขได้สูงสุด {maxAllowed} ชิ้น
                              </div>
                            </div>

                            <div className="flex flex-wrap items-center gap-3 justify-between sm:justify-end">
                              {/* ปุ่มปรับจำนวน */}
                              <div className="inline-flex items-center gap-1 bg-slate-100 rounded-xl p-1">
                                <button
                                  type="button"
                                  disabled={saving}
                                  onClick={() =>
                                    updateEditQty(it.product_id, it.qty - 1)
                                  }
                                  className="w-7 h-7 rounded-lg bg-white shadow-2xs flex items-center justify-center text-slate-700"
                                >
                                  <Minus className="w-3.5 h-3.5" />
                                </button>
                                <input
                                  type="number"
                                  min="1"
                                  max={maxAllowed}
                                  disabled={saving}
                                  value={it.qty}
                                  onChange={(e) => {
                                    const v = parseInt(e.target.value, 10);
                                    if (!isNaN(v)) updateEditQty(it.product_id, v);
                                  }}
                                  className="w-11 text-center text-xs font-bold bg-transparent focus:outline-none"
                                />
                                <button
                                  type="button"
                                  disabled={saving || it.qty >= maxAllowed}
                                  onClick={() =>
                                    updateEditQty(it.product_id, it.qty + 1)
                                  }
                                  className="w-7 h-7 rounded-lg bg-white shadow-2xs flex items-center justify-center text-slate-700 disabled:opacity-40"
                                >
                                  <Plus className="w-3.5 h-3.5" />
                                </button>
                              </div>

                              {/* ช่องส่วนลดบาท */}
                              <div className="inline-flex items-center gap-1 text-xs">
                                <span className="text-slate-500">ลด:</span>
                                <input
                                  type="number"
                                  min="0"
                                  max={lineGross}
                                  disabled={saving}
                                  value={it.discount}
                                  onChange={(e) =>
                                    updateEditDiscount(
                                      it.product_id,
                                      e.target.value
                                    )
                                  }
                                  placeholder="0"
                                  className="w-16 px-2 py-1 rounded-lg border border-slate-300 text-right font-semibold"
                                />
                                <span className="text-slate-400">฿</span>
                              </div>

                              <div className="text-right min-w-[65px]">
                                <div className="text-sm font-bold text-emerald-700">
                                  ฿{lineNet.toLocaleString('th-TH')}
                                </div>
                              </div>

                              <button
                                type="button"
                                disabled={saving}
                                onClick={() => removeEditItem(it.product_id)}
                                className="p-1.5 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </div>
                          </div>
                        );
                      })
                    )}
                  </div>
                </div>
              )}

              {/* สรุปยอดเงินท้ายบิล */}
              <div className="rounded-xl bg-slate-50 border border-slate-200/80 p-4 space-y-1.5 text-sm">
                <div className="flex justify-between text-slate-600 text-xs">
                  <span>จำนวนสินค้ารวม</span>
                  <span>
                    {isEditing ? editItems.length : bill.item_count} รายการ (
                    {isEditing ? editTotals.totalQty : bill.total_qty} ชิ้น)
                  </span>
                </div>

                {(isEditing ? editTotals.disc : bill.total_discount) > 0 && (
                  <>
                    <div className="flex justify-between text-slate-500 text-xs">
                      <span>ยอดรวมก่อนลด</span>
                      <span>
                        ฿
                        {(isEditing
                          ? editTotals.gross
                          : bill.gross_amount
                        ).toLocaleString('th-TH')}
                      </span>
                    </div>
                    <div className="flex justify-between text-rose-600 font-semibold text-xs">
                      <span>ส่วนลดรวม</span>
                      <span>
                        -฿
                        {(isEditing
                          ? editTotals.disc
                          : bill.total_discount
                        ).toLocaleString('th-TH')}
                      </span>
                    </div>
                  </>
                )}

                <div className="flex justify-between items-center pt-1.5 border-t border-slate-200 font-bold text-base">
                  <span className="text-slate-800">ยอดรวมสุทธิ</span>
                  <span
                    className={`text-xl ${
                      isCancelled
                        ? 'text-slate-400 line-through'
                        : 'text-emerald-700'
                    }`}
                  >
                    ฿
                    {(isEditing ? editTotals.net : bill.net_amount).toLocaleString(
                      'th-TH',
                      { minimumFractionDigits: 0, maximumFractionDigits: 2 }
                    )}
                  </span>
                </div>
              </div>
            </>
          )}
        </div>

        {/* แถบปุ่มด้านล่าง Modal */}
        {bill && !loading && (
          <div className="px-5 sm:px-6 py-3.5 bg-slate-50 border-t border-slate-200 flex flex-wrap items-center justify-between gap-2.5 shrink-0">
            {isAdmin && !isCancelled ? (
              !isEditing ? (
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={saving}
                    onClick={startEditing}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-amber-50 hover:bg-amber-100 text-amber-900 border border-amber-300 text-xs sm:text-sm font-semibold transition"
                  >
                    <Edit3 className="w-4 h-4 text-amber-700" />
                    <span>แก้ไขบิล</span>
                  </button>

                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => setConfirmCancel(true)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-red-50 hover:bg-red-100 text-red-600 border border-red-200 text-xs sm:text-sm font-semibold transition"
                  >
                    <Ban className="w-4 h-4" />
                    <span>ยกเลิกบิล (คืนสต็อก)</span>
                  </button>
                </div>
              ) : (
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => setIsEditing(false)}
                    className="px-4 py-2 rounded-xl border border-slate-300 bg-white text-slate-700 text-xs sm:text-sm font-semibold hover:bg-slate-50"
                  >
                    ยกเลิกการแก้
                  </button>
                  <button
                    type="button"
                    disabled={saving || editItems.length === 0}
                    onClick={handleSaveBillEdit}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs sm:text-sm font-semibold shadow-sm disabled:opacity-50"
                  >
                    {saving ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <CheckCircle2 className="w-4 h-4" />
                    )}
                    <span>บันทึกการแก้ไขบิล</span>
                  </button>
                </div>
              )
            ) : (
              <div />
            )}

            {!isEditing && (
              <button
                type="button"
                disabled={saving}
                onClick={onClose}
                className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-900 text-white text-xs sm:text-sm font-semibold transition ml-auto"
              >
                ปิดหน้าต่าง
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
