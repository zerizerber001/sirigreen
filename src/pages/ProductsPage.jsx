import React, { useState, useMemo } from 'react';
import {
  Plus,
  Search,
  Edit3,
  Power,
  X,
  Loader2,
  Tag,
} from 'lucide-react';
import { api } from '../services/api';

export default function ProductsPage({
  products,
  loading,
  onRefresh,
  showToast,
}) {
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('ALL');
  const [selectedStatus, setSelectedStatus] = useState('ALL');

  // สถานะ Modal เพิ่ม/แก้ไขสินค้า
  const [modalOpen, setModalOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [togglingId, setTogglingId] = useState(null);
  const [formData, setFormData] = useState({
    product_id: '',
    name: '',
    category: '',
    price: '',
    status: 'active',
  });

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
        p.product_id.toLowerCase().includes(q) ||
        (p.category || '').toLowerCase().includes(q);
      const matchCat =
        selectedCategory === 'ALL' || p.category === selectedCategory;
      const matchStatus =
        selectedStatus === 'ALL' || p.status === selectedStatus;
      return matchSearch && matchCat && matchStatus;
    });
  }, [products, searchTerm, selectedCategory, selectedStatus]);

  const openAddModal = () => {
    setFormData({
      product_id: '',
      name: '',
      category: '',
      price: '',
      status: 'active',
    });
    setModalOpen(true);
  };

  const openEditModal = (product) => {
    setFormData({
      product_id: product.product_id,
      name: product.name,
      category: product.category || '',
      price: String(product.price ?? 0),
      status: product.status || 'active',
    });
    setModalOpen(true);
  };

  const handleSave = async (e) => {
    e.preventDefault();
    const trimmedName = formData.name.trim();
    const trimmedCat = formData.category.trim() || 'ทั่วไป';
    const numericPrice = Number(formData.price);

    if (!trimmedName) {
      showToast('กรุณากรอกชื่อสินค้า', 'error');
      return;
    }
    if (isNaN(numericPrice) || numericPrice < 0) {
      showToast('กรุณากรอกราคาสินค้าที่ถูกต้อง (ตั้งแต่ 0 ขึ้นไป)', 'error');
      return;
    }

    setSaving(true);
    try {
      const res = await api.saveProduct({
        product_id: formData.product_id,
        name: trimmedName,
        category: trimmedCat,
        price: numericPrice,
        status: formData.status,
      });

      if (res && res.success) {
        showToast(res.message || 'บันทึกข้อมูลสินค้าเรียบร้อยแล้ว');
        setModalOpen(false);
        await onRefresh();
      } else {
        showToast(res?.message || 'ไม่สามารถบันทึกสินค้าได้', 'error');
      }
    } catch (err) {
      if (err?.code !== 'UNAUTHORIZED') {
        showToast(err?.message || 'เกิดข้อผิดพลาดในการเชื่อมต่อ', 'error');
      }
    } finally {
      setSaving(false);
    }
  };

  const handleToggleStatus = async (product) => {
    const nextStatus = product.status === 'active' ? 'inactive' : 'active';
    setTogglingId(product.product_id);
    try {
      const res = await api.saveProduct({
        product_id: product.product_id,
        name: product.name,
        category: product.category,
        price: product.price,
        status: nextStatus,
      });
      if (res && res.success) {
        showToast(
          `เปลี่ยนสถานะ "${product.name}" เป็น ${nextStatus} เรียบร้อยแล้ว`
        );
        await onRefresh();
      } else {
        showToast(res?.message || 'เปลี่ยนสถานะไม่สำเร็จ', 'error');
      }
    } catch (err) {
      if (err?.code !== 'UNAUTHORIZED') {
        showToast(err?.message || 'เกิดข้อผิดพลาดในการเชื่อมต่อ', 'error');
      }
    } finally {
      setTogglingId(null);
    }
  };

  return (
    <div className="space-y-5">
      {/* แถบค้นหา ตัวกรอง และปุ่มเพิ่มสินค้า */}
      <div className="bg-white rounded-2xl p-4 sm:p-5 border border-slate-200/80 shadow-xs flex flex-col lg:flex-row lg:items-center justify-between gap-3.5">
        <div className="flex flex-col sm:flex-row gap-3 flex-1">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="ค้นหารหัสสินค้า หรือชื่อสินค้า..."
              className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:border-emerald-500"
            />
          </div>

          <select
            value={selectedCategory}
            onChange={(e) => setSelectedCategory(e.target.value)}
            className="px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
          >
            <option value="ALL">ทุกหมวดหมู่</option>
            {categories.map((cat) => (
              <option key={cat} value={cat}>
                {cat}
              </option>
            ))}
          </select>

          <select
            value={selectedStatus}
            onChange={(e) => setSelectedStatus(e.target.value)}
            className="px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
          >
            <option value="ALL">ทุกสถานะ</option>
            <option value="active">เปิดขาย (active)</option>
            <option value="inactive">ปิดการขาย (inactive)</option>
          </select>
        </div>

        <button
          type="button"
          onClick={openAddModal}
          className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold shadow-sm shadow-emerald-600/20 transition shrink-0"
        >
          <Plus className="w-4 h-4" />
          <span>เพิ่มสินค้าใหม่</span>
        </button>
      </div>

      {/* ตารางสินค้า */}
      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-slate-50 text-slate-600 text-xs uppercase border-b border-slate-200/70">
              <tr>
                <th className="px-5 py-3.5 font-semibold">รหัสสินค้า</th>
                <th className="px-5 py-3.5 font-semibold">ชื่อสินค้า</th>
                <th className="px-5 py-3.5 font-semibold">หมวดหมู่</th>
                <th className="px-5 py-3.5 font-semibold text-right">ราคาขาย</th>
                <th className="px-5 py-3.5 font-semibold text-right">สต็อกคงเหลือ</th>
                <th className="px-5 py-3.5 font-semibold text-center">สถานะ</th>
                <th className="px-5 py-3.5 font-semibold text-right">จัดการ</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading && products.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-5 py-12 text-center text-slate-400">
                    กำลังโหลดรายการสินค้า...
                  </td>
                </tr>
              ) : filteredProducts.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-5 py-12 text-center text-slate-400">
                    ไม่พบรายการสินค้าที่ค้นหา
                  </td>
                </tr>
              ) : (
                filteredProducts.map((p) => {
                  const isActive = p.status === 'active';
                  const isToggling = togglingId === p.product_id;

                  return (
                    <tr key={p.product_id} className="hover:bg-slate-50/80">
                      <td className="px-5 py-3.5 font-mono text-xs font-semibold text-slate-600 whitespace-nowrap">
                        {p.product_id}
                      </td>
                      <td className="px-5 py-3.5 font-medium text-slate-800">
                        {p.name}
                      </td>
                      <td className="px-5 py-3.5">
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-medium bg-slate-100 text-slate-700">
                          <Tag className="w-3 h-3 text-slate-400" />
                          {p.category}
                        </span>
                      </td>
                      <td className="px-5 py-3.5 text-right font-semibold text-emerald-700 whitespace-nowrap">
                        ฿{Number(p.price).toLocaleString('th-TH', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}
                      </td>
                      <td className="px-5 py-3.5 text-right font-semibold text-slate-700 whitespace-nowrap">
                        {Number(p.stock).toLocaleString('th-TH')} ชิ้น
                      </td>
                      <td className="px-5 py-3.5 text-center whitespace-nowrap">
                        <span
                          className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold ${
                            isActive
                              ? 'bg-emerald-100 text-emerald-800'
                              : 'bg-slate-200 text-slate-600'
                          }`}
                        >
                          {isActive ? 'active' : 'inactive'}
                        </span>
                      </td>
                      <td className="px-5 py-3.5 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => openEditModal(p)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 hover:border-emerald-300 hover:bg-emerald-50 text-slate-700 hover:text-emerald-700 text-xs font-medium transition"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                            <span>แก้ไข</span>
                          </button>

                          <button
                            type="button"
                            disabled={isToggling}
                            onClick={() => handleToggleStatus(p)}
                            className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium border transition disabled:opacity-50 ${
                              isActive
                                ? 'border-amber-200 bg-amber-50 text-amber-800 hover:bg-amber-100'
                                : 'border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                            }`}
                          >
                            {isToggling ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <Power className="w-3.5 h-3.5" />
                            )}
                            <span>{isActive ? 'ปิดขาย' : 'เปิดขาย'}</span>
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
      </div>

      {/* Modal เพิ่ม / แก้ไขสินค้า */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4">
          <div className="bg-white rounded-2xl shadow-xl border border-slate-200 w-full max-w-md overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between">
              <h3 className="font-bold text-slate-800 text-base">
                {formData.product_id
                  ? `แก้ไขสินค้า (${formData.product_id})`
                  : 'เพิ่มรายการสินค้าใหม่'}
              </h3>
              <button
                type="button"
                onClick={() => !saving && setModalOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-600"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSave} className="p-6 space-y-4">
              {!formData.product_id && (
                <div className="text-xs text-emerald-700 bg-emerald-50 border border-emerald-200 rounded-xl px-3.5 py-2.5">
                  ระบบจะสร้างรหัสสินค้าอัตโนมัติ (เช่น P001, P002) เมื่อกดบันทึก
                </div>
              )}

              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">
                  ชื่อสินค้า <span className="text-red-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={formData.name}
                  onChange={(e) =>
                    setFormData((prev) => ({ ...prev, name: e.target.value }))
                  }
                  placeholder="เช่น ต้นมอนสเตอร่า, ปุ๋ยอินทรีย์อัดเม็ด"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">
                  หมวดหมู่
                </label>
                <input
                  type="text"
                  list="product-category-list"
                  value={formData.category}
                  onChange={(e) =>
                    setFormData((prev) => ({
                      ...prev,
                      category: e.target.value,
                    }))
                  }
                  placeholder="เลือกหรือพิมพ์หมวดหมู่ใหม่ (เช่น ไม้ประดับ, อุปกรณ์สวน)"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
                <datalist id="product-category-list">
                  {categories.map((cat) => (
                    <option key={cat} value={cat} />
                  ))}
                </datalist>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">
                    ราคาขาย (บาท) <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    required
                    value={formData.price}
                    onChange={(e) =>
                      setFormData((prev) => ({ ...prev, price: e.target.value }))
                    }
                    placeholder="0"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                </div>

                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">
                    สถานะสินค้า
                  </label>
                  <select
                    value={formData.status}
                    onChange={(e) =>
                      setFormData((prev) => ({
                        ...prev,
                        status: e.target.value,
                      }))
                    }
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  >
                    <option value="active">เปิดขาย (active)</option>
                    <option value="inactive">ปิดขาย (inactive)</option>
                  </select>
                </div>
              </div>

              <div className="pt-2 flex items-center justify-end gap-2.5">
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => setModalOpen(false)}
                  className="px-4 py-2.5 rounded-xl border border-slate-300 text-slate-700 text-sm font-medium hover:bg-slate-50 transition"
                >
                  ยกเลิก
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold shadow-sm transition disabled:opacity-60"
                >
                  {saving && <Loader2 className="w-4 h-4 animate-spin" />}
                  <span>{saving ? 'กำลังบันทึก...' : 'บันทึกสินค้า'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
