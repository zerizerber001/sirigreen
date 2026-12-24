import React, { useState, useMemo, useEffect } from 'react';
import {
  Plus,
  Search,
  Edit3,
  Power,
  X,
  Loader2,
  Tag,
  Package,
  CheckCircle2,
  EyeOff,
  Copy,
} from 'lucide-react';
import { api } from '../services/api';
import Pagination from '../components/Pagination';

const SUGGESTED_TYPES = ['พร้อมทาน', 'สลัด', 'ผัก/ผลไม้สด', 'เครื่องดื่ม'];

export default function ProductsPage({
  products,
  setProducts,
  isAdmin = false,
  branches = [],
  activeBranch = null,
  beginMutation,
  endMutation,
  registerModalClose,
  loading,
  onRefresh,
  showToast,
}) {
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('ALL');
  const [selectedStatus, setSelectedStatus] = useState('ALL');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  // สถานะ Modal เพิ่ม/แก้ไขสินค้า และคัดลอกสินค้าข้ามสาขา
  const [modalOpen, setModalOpen] = useState(false);
  const [copyModalOpen, setCopyModalOpen] = useState(false);
  const [copySourceBranchId, setCopySourceBranchId] = useState('');
  const [copyingProducts, setCopyingProducts] = useState(false);

  const otherBranches = useMemo(
    () =>
      branches.filter((b) => b.branch_id !== activeBranch?.branch_id),
    [branches, activeBranch?.branch_id]
  );

  useEffect(() => {
    if (!registerModalClose) return;
    if (modalOpen) {
      registerModalClose(() => setModalOpen(false));
    } else if (copyModalOpen) {
      registerModalClose(() => setCopyModalOpen(false));
    } else {
      registerModalClose(null);
    }
    return () => registerModalClose(null);
  }, [modalOpen, copyModalOpen, registerModalClose]);
  const [keepAdding, setKeepAdding] = useState(false);
  const [saving, setSaving] = useState(false);
  const [togglingId, setTogglingId] = useState(null);
  const [formData, setFormData] = useState({
    product_id: '',
    name: '',
    category: 'พร้อมทาน',
    price: '',
    status: 'active',
  });

  // รวมประเภทสินค้าที่มีในระบบ + ประเภทแนะนำ
  const categories = useMemo(() => {
    const set = new Set();
    products.forEach((p) => {
      if (p.category) set.add(p.category);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'th'));
  }, [products]);

  const quickTypeOptions = useMemo(() => {
    const set = new Set([...SUGGESTED_TYPES, ...categories]);
    return Array.from(set);
  }, [categories]);

  // คำนวณรหัสสินค้าถัดไปเพื่อแสดงตัวอย่างในฟอร์มเพิ่มสินค้าใหม่
  const previewNextId = useMemo(() => {
    let maxNum = 0;
    products.forEach((p) => {
      const match = String(p.product_id || '')
        .trim()
        .match(/^P(\d+)$/i);
      if (match) {
        const num = parseInt(match[1], 10);
        if (num > maxNum) maxNum = num;
      }
    });
    return `P${String(maxNum + 1).padStart(3, '0')}`;
  }, [products]);

  const counts = useMemo(() => {
    let active = 0;
    let inactive = 0;
    products.forEach((p) => {
      if (p.status === 'active') active += 1;
      else inactive += 1;
    });
    return { total: products.length, active, inactive };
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

  useEffect(() => {
    setPage(1);
  }, [searchTerm, selectedCategory, selectedStatus]);

  const totalPages = Math.max(1, Math.ceil(filteredProducts.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const pagedProducts = useMemo(
    () =>
      filteredProducts.slice((safePage - 1) * pageSize, safePage * pageSize),
    [filteredProducts, safePage, pageSize]
  );

  const openAddModal = () => {
    setFormData({
      product_id: '',
      name: '',
      category: categories[0] || 'พร้อมทาน',
      price: '',
      status: 'active',
    });
    setModalOpen(true);
  };

  const openEditModal = (product) => {
    setFormData({
      product_id: product.product_id,
      name: product.name,
      category: product.category || 'พร้อมทาน',
      price: String(product.price ?? 0),
      status: product.status || 'active',
    });
    setModalOpen(true);
  };

  const handleSave = async (e) => {
    e.preventDefault();
    const trimmedName = formData.name.trim();
    const trimmedCat = formData.category.trim() || 'พร้อมทาน';
    const numericPrice = Number(formData.price);

    if (!trimmedName) {
      showToast('กรุณากรอกชื่อสินค้า', 'error');
      return;
    }
    if (isNaN(numericPrice) || numericPrice < 0) {
      showToast('กรุณากรอกราคาสินค้าที่ถูกต้อง (ตั้งแต่ 0 ขึ้นไป)', 'error');
      return;
    }

    // ตรวจสอบชื่อสินค้าซ้ำกับรายการอื่น
    const duplicate = products.find(
      (p) =>
        p.name.trim().toLowerCase() === trimmedName.toLowerCase() &&
        p.product_id !== formData.product_id
    );
    if (duplicate) {
      showToast(
        `มีสินค้าชื่อ "${trimmedName}" อยู่ในระบบแล้ว (รหัส ${duplicate.product_id})`,
        'error'
      );
      return;
    }

    const isAddingNew = !formData.product_id;
    const optimisticId = isAddingNew ? previewNextId : formData.product_id;
    const prevSnapshot = products;

    // Optimistic UI: อัปเดตตารางบนหน้าจอทันทีโดยไม่ต้องรอรอบเน็ตเวิร์ก
    if (setProducts) {
      if (isAddingNew) {
        setProducts((prev) => [
          ...prev,
          {
            product_id: optimisticId,
            name: trimmedName,
            category: trimmedCat,
            price: numericPrice,
            status: formData.status,
            total_in: 0,
            pending_in: 0,
            total_sold: 0,
            total_out: 0,
            stock: 0,
          },
        ]);
      } else {
        setProducts((prev) =>
          prev.map((item) =>
            item.product_id === formData.product_id
              ? {
                  ...item,
                  name: trimmedName,
                  category: trimmedCat,
                  price: numericPrice,
                  status: formData.status,
                }
              : item
          )
        );
      }
    }

    if (isAddingNew && keepAdding) {
      setFormData((prev) => ({
        ...prev,
        product_id: '',
        name: '',
        price: '',
        status: 'active',
      }));
    } else {
      setModalOpen(false);
    }

    beginMutation?.();
    setSaving(true);
    try {
      const res = await api.saveProduct({
        product_id: formData.product_id,
        name: trimmedName,
        category: trimmedCat,
        price: numericPrice,
        status: formData.status,
      });

      endMutation?.();
      if (res && res.success) {
        showToast(res.message || 'บันทึกข้อมูลสินค้าเรียบร้อยแล้ว');
        await onRefresh(res.initData);
      } else {
        if (setProducts) setProducts(prevSnapshot);
        showToast(res?.message || 'ไม่สามารถบันทึกสินค้าได้', 'error');
      }
    } catch (err) {
      endMutation?.();
      if (setProducts) setProducts(prevSnapshot);
      if (err?.code !== 'UNAUTHORIZED') {
        showToast(err?.message || 'เกิดข้อผิดพลาดในการเชื่อมต่อ', 'error');
      }
    } finally {
      setSaving(false);
    }
  };

  const handleToggleStatus = async (product) => {
    const nextStatus = product.status === 'active' ? 'inactive' : 'active';
    const prevSnapshot = products;

    // Optimistic UI: สลับป้ายเปิด/ปิดบนหน้าจอทันที 0ms
    if (setProducts) {
      setProducts((prev) =>
        prev.map((item) =>
          item.product_id === product.product_id
            ? { ...item, status: nextStatus }
            : item
        )
      );
    }

    beginMutation?.();
    setTogglingId(product.product_id);
    try {
      const res = await api.saveProduct({
        product_id: product.product_id,
        name: product.name,
        category: product.category,
        price: product.price,
        status: nextStatus,
      });
      endMutation?.();
      if (res && res.success) {
        showToast(
          nextStatus === 'active'
            ? `เปิดใช้งาน "${product.name}" เรียบร้อยแล้ว`
            : `ปิดใช้งาน "${product.name}" เรียบร้อยแล้ว (ซ่อนจากหน้าขาย POS)`
        );
        await onRefresh(res.initData);
      } else {
        if (setProducts) setProducts(prevSnapshot);
        showToast(res?.message || 'เปลี่ยนสถานะไม่สำเร็จ', 'error');
      }
    } catch (err) {
      endMutation?.();
      if (setProducts) setProducts(prevSnapshot);
      if (err?.code !== 'UNAUTHORIZED') {
        showToast(err?.message || 'เกิดข้อผิดพลาดในการเชื่อมต่อ', 'error');
      }
    } finally {
      setTogglingId(null);
    }
  };

  return (
    <div className="space-y-5">
      {/* การ์ดสรุปและปุ่มกดกรองสถานะสินค้า */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <button
          type="button"
          onClick={() => setSelectedStatus('ALL')}
          className={`text-left p-4 rounded-2xl border transition flex items-center justify-between ${
            selectedStatus === 'ALL'
              ? 'bg-emerald-50 border-emerald-400 ring-2 ring-emerald-500/15'
              : 'bg-white border-slate-200/80 hover:border-emerald-200'
          }`}
        >
          <div>
            <div className="text-xs font-medium text-slate-500">
              รายการสินค้าทั้งหมด
            </div>
            <div className="text-2xl font-bold text-slate-800 mt-1">
              {counts.total.toLocaleString('th-TH')} รายการ
            </div>
          </div>
          <div className="w-10 h-10 rounded-xl bg-slate-100 text-slate-600 flex items-center justify-center">
            <Package className="w-5 h-5" />
          </div>
        </button>

        <button
          type="button"
          onClick={() =>
            setSelectedStatus((prev) => (prev === 'active' ? 'ALL' : 'active'))
          }
          className={`text-left p-4 rounded-2xl border transition flex items-center justify-between ${
            selectedStatus === 'active'
              ? 'bg-emerald-50 border-emerald-400 ring-2 ring-emerald-500/15'
              : 'bg-white border-slate-200/80 hover:border-emerald-200'
          }`}
        >
          <div>
            <div className="text-xs font-medium text-slate-500">
              เปิดใช้งาน (active)
            </div>
            <div className="text-2xl font-bold text-emerald-700 mt-1">
              {counts.active.toLocaleString('th-TH')} รายการ
            </div>
          </div>
          <div className="w-10 h-10 rounded-xl bg-emerald-100 text-emerald-700 flex items-center justify-center">
            <CheckCircle2 className="w-5 h-5" />
          </div>
        </button>

        <button
          type="button"
          onClick={() =>
            setSelectedStatus((prev) =>
              prev === 'inactive' ? 'ALL' : 'inactive'
            )
          }
          className={`text-left p-4 rounded-2xl border transition flex items-center justify-between ${
            selectedStatus === 'inactive'
              ? 'bg-slate-100 border-slate-400 ring-2 ring-slate-500/15'
              : 'bg-white border-slate-200/80 hover:border-slate-300'
          }`}
        >
          <div>
            <div className="text-xs font-medium text-slate-500">
              ปิดใช้งานชั่วคราว (inactive)
            </div>
            <div className="text-2xl font-bold text-slate-600 mt-1">
              {counts.inactive.toLocaleString('th-TH')} รายการ
            </div>
          </div>
          <div className="w-10 h-10 rounded-xl bg-slate-100 text-slate-500 flex items-center justify-center">
            <EyeOff className="w-5 h-5" />
          </div>
        </button>
      </div>

      {/* แถบค้นหา ตัวกรอง และปุ่มเพิ่มสินค้า */}
      <div className="bg-white rounded-2xl p-4 sm:p-5 border border-slate-200/80 shadow-xs flex flex-col lg:flex-row lg:items-center justify-between gap-3.5">
        <div className="flex flex-col sm:flex-row gap-3 flex-1">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="ค้นหารหัส (เช่น P001) หรือชื่อสินค้า (เช่น แซนวิส, ยำทูน่า)..."
              className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500 focus:border-emerald-500"
            />
          </div>

          <select
            value={selectedCategory}
            onChange={(e) => setSelectedCategory(e.target.value)}
            className="px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
          >
            <option value="ALL">ทุกประเภท (type)</option>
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
            <option value="active">เปิดใช้งาน (active)</option>
            <option value="inactive">ปิดใช้งาน (inactive)</option>
          </select>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {isAdmin && otherBranches.length > 0 && (
            <button
              type="button"
              onClick={() => {
                setCopySourceBranchId(otherBranches[0]?.branch_id || '');
                setCopyModalOpen(true);
              }}
              className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 rounded-xl border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 text-sm font-semibold transition"
            >
              <Copy className="w-4 h-4" />
              <span>คัดลอกจากสาขาอื่น</span>
            </button>
          )}

          <button
            type="button"
            onClick={openAddModal}
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold shadow-sm shadow-emerald-600/20 transition"
          >
            <Plus className="w-4 h-4" />
            <span>เพิ่มสินค้าใหม่</span>
          </button>
        </div>
      </div>

      {/* ตารางสินค้า */}
      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-slate-50 text-slate-600 text-xs uppercase border-b border-slate-200/70">
              <tr>
                <th className="px-5 py-3.5 font-semibold">รหัส (ID)</th>
                <th className="px-5 py-3.5 font-semibold">ชื่อสินค้า (name)</th>
                <th className="px-5 py-3.5 font-semibold">ประเภท (type)</th>
                <th className="px-5 py-3.5 font-semibold text-right">
                  ราคาขาย (price)
                </th>
                <th className="px-5 py-3.5 font-semibold text-right">
                  สต็อกคงเหลือ
                </th>
                <th className="px-5 py-3.5 font-semibold text-center">
                  สถานะ (status)
                </th>
                <th className="px-5 py-3.5 font-semibold text-right">จัดการ</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading ? (
                <tr>
                  <td colSpan={7} className="px-5 py-12 text-center text-slate-400">
                    กำลังโหลดรายการสินค้าของสาขา...
                  </td>
                </tr>
              ) : filteredProducts.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-5 py-12 text-center text-slate-400">
                    ไม่พบรายการสินค้าที่ค้นหา
                  </td>
                </tr>
              ) : (
                pagedProducts.map((p) => {
                  const isActive = p.status === 'active';
                  const isToggling = togglingId === p.product_id;

                  return (
                    <tr
                      key={p.product_id}
                      className={`transition ${
                        isActive
                          ? 'hover:bg-slate-50/80'
                          : 'bg-slate-50/70 text-slate-400 hover:bg-slate-100/70'
                      }`}
                    >
                      <td className="px-5 py-3.5 font-mono text-xs font-semibold text-slate-600 whitespace-nowrap">
                        {p.product_id}
                      </td>
                      <td
                        className={`px-5 py-3.5 font-medium ${
                          isActive ? 'text-slate-800' : 'text-slate-500 line-through'
                        }`}
                      >
                        {p.name}
                      </td>
                      <td className="px-5 py-3.5 whitespace-nowrap">
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-xs font-medium bg-slate-100 text-slate-700">
                          <Tag className="w-3 h-3 text-slate-400" />
                          {p.category}
                        </span>
                      </td>
                      <td
                        className={`px-5 py-3.5 text-right font-semibold whitespace-nowrap ${
                          isActive ? 'text-emerald-700' : 'text-slate-500'
                        }`}
                      >
                        ฿
                        {Number(p.price).toLocaleString('th-TH', {
                          minimumFractionDigits: 0,
                          maximumFractionDigits: 2,
                        })}
                      </td>
                      <td className="px-5 py-3.5 text-right font-semibold text-slate-700 whitespace-nowrap">
                        {Number(p.stock).toLocaleString('th-TH')} ชิ้น
                      </td>
                      <td className="px-5 py-3.5 text-center whitespace-nowrap">
                        <span
                          className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold ${
                            isActive
                              ? 'bg-emerald-100 text-emerald-800 border border-emerald-200'
                              : 'bg-slate-200 text-slate-600 border border-slate-300'
                          }`}
                        >
                          {isActive ? 'เปิดใช้งาน (active)' : 'ปิดใช้งาน (inactive)'}
                        </span>
                      </td>
                      <td className="px-5 py-3.5 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => openEditModal(p)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:border-emerald-300 hover:bg-emerald-50 text-slate-700 hover:text-emerald-700 text-xs font-medium transition"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                            <span>แก้ไข</span>
                          </button>

                          <button
                            type="button"
                            disabled={isToggling}
                            onClick={() => handleToggleStatus(p)}
                            className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold border transition disabled:opacity-50 ${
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
                            <span>{isActive ? 'ปิดใช้งาน' : 'เปิดใช้งาน'}</span>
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
          page={safePage}
          totalPages={totalPages}
          totalItems={filteredProducts.length}
          pageSize={pageSize}
          pageSizeOptions={[10, 15, 30, 50]}
          onPageChange={setPage}
          onPageSizeChange={(s) => {
            setPageSize(s);
            setPage(1);
          }}
        />
      </div>

      {/* Modal เพิ่ม / แก้ไขสินค้า */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4">
          <div className="bg-white rounded-2xl shadow-xl border border-slate-200 w-full max-w-md overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between">
              <h3 className="font-bold text-slate-800 text-base">
                {formData.product_id
                  ? `แก้ไขข้อมูลสินค้า (${formData.product_id})`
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
              {!formData.product_id ? (
                <div className="text-xs text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-xl px-3.5 py-2.5 flex items-center justify-between">
                  <span>รหัสสินค้าที่จะสร้างอัตโนมัติ:</span>
                  <span className="font-mono font-bold text-sm text-emerald-700">
                    {previewNextId}
                  </span>
                </div>
              ) : (
                <div className="text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-2.5 flex items-center justify-between">
                  <span>รหัสสินค้า (ใช้อ้างอิงสต็อคและยอดขาย):</span>
                  <span className="font-mono font-bold text-sm text-slate-800">
                    {formData.product_id}
                  </span>
                </div>
              )}

              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">
                  ชื่อสินค้า (name) <span className="text-red-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  autoFocus
                  value={formData.name}
                  onChange={(e) =>
                    setFormData((prev) => ({ ...prev, name: e.target.value }))
                  }
                  placeholder="เช่น แซนวิส เล็ก, สลัดแร็ป เล็ก, ยำทูน่า"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>

              <div>
                <label className="block text-sm font-medium text-slate-700 mb-1">
                  ประเภทสินค้า (type)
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
                  placeholder="เช่น พร้อมทาน, สลัด, ผัก/ผลไม้สด"
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
                <datalist id="product-category-list">
                  {quickTypeOptions.map((cat) => (
                    <option key={cat} value={cat} />
                  ))}
                </datalist>

                {/* ปุ่มลัดเลือกประเภทสินค้า */}
                <div className="flex flex-wrap gap-1.5 mt-2">
                  {quickTypeOptions.slice(0, 6).map((cat) => (
                    <button
                      key={cat}
                      type="button"
                      onClick={() =>
                        setFormData((prev) => ({ ...prev, category: cat }))
                      }
                      className={`px-2.5 py-1 rounded-full text-xs font-medium transition ${
                        formData.category === cat
                          ? 'bg-emerald-600 text-white'
                          : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                      }`}
                    >
                      {cat}
                    </button>
                  ))}
                </div>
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
                    placeholder="เช่น 35, 50, 65"
                    className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                </div>

                <div>
                  <label className="block text-sm font-medium text-slate-700 mb-1">
                    สถานะ (status)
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
                    <option value="active">เปิดใช้งาน (active)</option>
                    <option value="inactive">ปิดใช้งาน (inactive)</option>
                  </select>
                </div>
              </div>

              {!formData.product_id && (
                <label className="flex items-center gap-2 text-xs text-slate-600 pt-1 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={keepAdding}
                    onChange={(e) => setKeepAdding(e.target.checked)}
                    className="rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
                  />
                  <span>เปิดหน้าต่างนี้ค้างไว้เพื่อเพิ่มรายการถัดไปต่อ</span>
                </label>
              )}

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
      {/* Modal คัดลอกโครงรายการสินค้าจากสาขาอื่น */}
      {copyModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4">
          <div className="bg-white rounded-2xl shadow-xl border border-slate-200 w-full max-w-md overflow-hidden p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-bold text-slate-800 text-base">
                คัดลอกรายการสินค้าจากสาขาอื่น
              </h3>
              <button
                type="button"
                disabled={copyingProducts}
                onClick={() => setCopyModalOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <p className="text-xs text-slate-600 leading-relaxed">
              ระบบจะคัดลอกชื่อ ประเภท และราคาสินค้าจากสาขาต้นทาง มาสร้างเป็นรายการแยกอิสระใน{' '}
              <strong>{activeBranch?.name}</strong> (ข้ามชื่อที่มีอยู่แล้ว และหลังจากคัดลอกสามารถปรับราคาแยกตามสาขาได้อย่างอิสระ)
            </p>

            <div>
              <label className="block text-sm font-medium text-slate-700 mb-1">
                เลือกสาขาต้นทาง
              </label>
              <select
                value={copySourceBranchId}
                disabled={copyingProducts}
                onChange={(e) => setCopySourceBranchId(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
              >
                {otherBranches.map((b) => (
                  <option key={b.branch_id} value={b.branch_id}>
                    {b.name} ({b.branch_id})
                  </option>
                ))}
              </select>
            </div>

            <div className="flex justify-end gap-2.5 pt-2">
              <button
                type="button"
                disabled={copyingProducts}
                onClick={() => setCopyModalOpen(false)}
                className="px-4 py-2 rounded-xl border border-slate-300 text-slate-700 text-sm font-medium hover:bg-slate-50"
              >
                ยกเลิก
              </button>
              <button
                type="button"
                disabled={copyingProducts || !copySourceBranchId}
                onClick={async () => {
                  setCopyingProducts(true);
                  try {
                    const res = await api.copyBranchProducts(copySourceBranchId);
                    if (res && res.success) {
                      showToast(res.message || 'คัดลอกรายการสินค้าสำเร็จ');
                      setCopyModalOpen(false);
                      await onRefresh(res.initData);
                    } else {
                      showToast(res?.message || 'คัดลอกสินค้าไม่สำเร็จ', 'error');
                    }
                  } catch (err) {
                    if (err?.code !== 'UNAUTHORIZED') {
                      showToast(err?.message || 'เกิดข้อผิดพลาด', 'error');
                    }
                  } finally {
                    setCopyingProducts(false);
                  }
                }}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold shadow-sm disabled:opacity-60"
              >
                {copyingProducts && <Loader2 className="w-4 h-4 animate-spin" />}
                <span>ยืนยันคัดลอกสินค้า</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
