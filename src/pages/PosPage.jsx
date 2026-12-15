import React, { useState, useMemo } from 'react';
import {
  Search,
  ShoppingCart,
  Plus,
  Minus,
  Trash2,
  CheckCircle2,
  Loader2,
  PackageOpen,
} from 'lucide-react';
import { api } from '../services/api';

export default function PosPage({
  products,
  loading,
  onRefresh,
  showToast,
}) {
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('ALL');
  // cart เก็บเป็น { [product_id]: qty }
  const [cart, setCart] = useState({});
  const [submitting, setSubmitting] = useState(false);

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

  const filteredProducts = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return activeProducts.filter((p) => {
      const matchSearch =
        !q ||
        p.name.toLowerCase().includes(q) ||
        p.product_id.toLowerCase().includes(q);
      const matchCat =
        selectedCategory === 'ALL' || p.category === selectedCategory;
      return matchSearch && matchCat;
    });
  }, [activeProducts, searchTerm, selectedCategory]);

  const productMap = useMemo(() => {
    const map = {};
    activeProducts.forEach((p) => {
      map[p.product_id] = p;
    });
    return map;
  }, [activeProducts]);

  const cartItems = useMemo(() => {
    return Object.entries(cart)
      .map(([pid, qty]) => {
        const product = productMap[pid];
        if (!product || qty <= 0) return null;
        return {
          ...product,
          qty,
          subtotal: qty * Number(product.price),
        };
      })
      .filter(Boolean);
  }, [cart, productMap]);

  const totalQty = useMemo(
    () => cartItems.reduce((acc, item) => acc + item.qty, 0),
    [cartItems]
  );

  const totalAmount = useMemo(
    () => cartItems.reduce((acc, item) => acc + item.subtotal, 0),
    [cartItems]
  );

  const addToCart = (product) => {
    const maxStock = Number(product.stock) || 0;
    if (maxStock <= 0) return;

    setCart((prev) => {
      const currentQty = prev[product.product_id] || 0;
      if (currentQty >= maxStock) {
        showToast(
          `เลือก "${product.name}" ครบตามสต็อกที่มีแล้ว (${maxStock} ชิ้น)`,
          'error'
        );
        return prev;
      }
      return {
        ...prev,
        [product.product_id]: currentQty + 1,
      };
    });
  };

  const updateCartQty = (productId, nextQty) => {
    const product = productMap[productId];
    if (!product) return;
    const maxStock = Number(product.stock) || 0;

    if (nextQty <= 0) {
      setCart((prev) => {
        const copy = { ...prev };
        delete copy[productId];
        return copy;
      });
      return;
    }

    const clamped = Math.min(Math.floor(nextQty), maxStock);
    setCart((prev) => ({
      ...prev,
      [productId]: clamped,
    }));
  };

  const removeFromCart = (productId) => {
    setCart((prev) => {
      const copy = { ...prev };
      delete copy[productId];
      return copy;
    });
  };

  const clearCart = () => setCart({});

  const handleCheckout = async () => {
    if (cartItems.length === 0) return;

    // ตรวจสอบจำนวนเทียบสต็อกในหน้าจออีกครั้งก่อนส่ง
    for (const item of cartItems) {
      if (item.qty > Number(item.stock)) {
        showToast(
          `จำนวน "${item.name}" เกินสต็อกที่มีอยู่ (คงเหลือ ${item.stock} ชิ้น)`,
          'error'
        );
        return;
      }
    }

    setSubmitting(true);
    try {
      const payloadItems = cartItems.map((item) => ({
        product_id: item.product_id,
        qty: item.qty,
      }));

      const res = await api.saveSale(payloadItems);
      if (res && res.success) {
        showToast(res.message || 'บันทึกการขายและตัดสต็อกเรียบร้อยแล้ว');
        clearCart();
        await onRefresh(res.initData);
      } else {
        showToast(res?.message || 'ไม่สามารถบันทึกการขายได้', 'error');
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
      {/* ฝั่งซ้าย: รายการสินค้าที่เลือกขายได้ */}
      <div className="lg:col-span-7 xl:col-span-8 space-y-4">
        {/* แถบค้นหาและปุ่มเลือกหมวดหมู่ */}
        <div className="bg-white rounded-2xl p-4 border border-slate-200/80 shadow-xs space-y-3">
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
              className={`px-3.5 py-1.5 rounded-full text-xs font-semibold whitespace-nowrap transition ${
                selectedCategory === 'ALL'
                  ? 'bg-emerald-600 text-white shadow-xs'
                  : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
              }`}
            >
              ทั้งหมด ({activeProducts.length})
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

        {/* กริดการ์ดสินค้า */}
        {loading && activeProducts.length === 0 ? (
          <div className="bg-white rounded-2xl p-12 border border-slate-200/80 text-center text-slate-400">
            กำลังโหลดรายการสินค้า...
          </div>
        ) : filteredProducts.length === 0 ? (
          <div className="bg-white rounded-2xl p-12 border border-slate-200/80 text-center text-slate-400 flex flex-col items-center gap-2">
            <PackageOpen className="w-10 h-10 text-slate-300" />
            <span>ไม่พบสินค้าที่เปิดขายในหมวดหมู่นี้</span>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3.5">
            {filteredProducts.map((p) => {
              const stock = Number(p.stock) || 0;
              const inCartQty = cart[p.product_id] || 0;
              const outOfStock = stock <= 0;
              const reachedMax = inCartQty >= stock;

              return (
                <button
                  key={p.product_id}
                  type="button"
                  disabled={outOfStock}
                  onClick={() => addToCart(p)}
                  className={`relative text-left bg-white rounded-2xl p-4 border transition flex flex-col justify-between min-h-[132px] ${
                    outOfStock
                      ? 'border-slate-200 opacity-55 cursor-not-allowed bg-slate-50'
                      : inCartQty > 0
                      ? 'border-emerald-500 ring-2 ring-emerald-500/20 shadow-sm'
                      : 'border-slate-200/80 hover:border-emerald-400 hover:shadow-sm'
                  }`}
                >
                  {inCartQty > 0 && (
                    <span className="absolute -top-2 -right-2 w-6 h-6 rounded-full bg-emerald-600 text-white text-xs font-bold flex items-center justify-center shadow">
                      {inCartQty}
                    </span>
                  )}

                  <div>
                    <div className="flex items-center justify-between gap-2 text-xs text-slate-400">
                      <span className="font-mono">{p.product_id}</span>
                      <span className="px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 truncate max-w-[110px]">
                        {p.category}
                      </span>
                    </div>
                    <h3 className="font-semibold text-slate-800 mt-1.5 line-clamp-2">
                      {p.name}
                    </h3>
                  </div>

                  <div className="mt-3 pt-2.5 border-t border-slate-100 flex items-center justify-between">
                    <span className="text-base font-bold text-emerald-700">
                      ฿{Number(p.price).toLocaleString('th-TH')}
                    </span>

                    <span
                      className={`text-xs font-semibold px-2 py-0.5 rounded-full ${
                        outOfStock
                          ? 'bg-red-100 text-red-700'
                          : stock < 5
                          ? 'bg-amber-100 text-amber-800'
                          : 'bg-emerald-50 text-emerald-700'
                      }`}
                    >
                      {outOfStock
                        ? 'สินค้าหมด'
                        : reachedMax
                        ? `เลือกครบ ${stock} ชิ้น`
                        : `คงเหลือ ${stock}`}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* ฝั่งขวา: ตะกร้าสินค้าและสรุปยอดเงิน */}
      <div className="lg:col-span-5 xl:col-span-4 lg:sticky lg:top-20">
        <div className="bg-white rounded-2xl border border-slate-200/80 shadow-sm overflow-hidden flex flex-col">
          <div className="px-5 py-4 bg-emerald-950 text-white flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <ShoppingCart className="w-5 h-5 text-emerald-400" />
              <h2 className="font-bold">ตะกร้าขายสินค้า</h2>
            </div>
            {cartItems.length > 0 && (
              <button
                type="button"
                disabled={submitting}
                onClick={clearCart}
                className="text-xs text-emerald-200 hover:text-white underline"
              >
                ล้างตะกร้า
              </button>
            )}
          </div>

          {/* รายการในตะกร้า */}
          <div className="divide-y divide-slate-100 max-h-[420px] overflow-y-auto">
            {cartItems.length === 0 ? (
              <div className="px-5 py-14 text-center text-slate-400 text-sm">
                แตะเลือกสินค้าทางด้านซ้ายเพื่อเพิ่มลงตะกร้า
              </div>
            ) : (
              cartItems.map((item) => {
                const maxStock = Number(item.stock) || 0;
                return (
                  <div key={item.product_id} className="p-4 space-y-2.5">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="font-semibold text-slate-800 text-sm truncate">
                          {item.name}
                        </div>
                        <div className="text-xs text-slate-500">
                          ฿{Number(item.price).toLocaleString('th-TH')} / ชิ้น •
                          สต็อก {maxStock}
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

                    <div className="flex items-center justify-between">
                      <div className="inline-flex items-center gap-1.5 bg-slate-100 rounded-xl p-1">
                        <button
                          type="button"
                          disabled={submitting}
                          onClick={() =>
                            updateCartQty(item.product_id, item.qty - 1)
                          }
                          className="w-7 h-7 rounded-lg bg-white shadow-2xs flex items-center justify-center text-slate-700 hover:bg-slate-50"
                        >
                          <Minus className="w-3.5 h-3.5" />
                        </button>

                        <input
                          type="number"
                          min="1"
                          max={maxStock}
                          disabled={submitting}
                          value={item.qty}
                          onChange={(e) => {
                            const val = parseInt(e.target.value, 10);
                            if (!isNaN(val)) {
                              updateCartQty(item.product_id, val);
                            }
                          }}
                          className="w-12 text-center text-sm font-bold bg-transparent focus:outline-none"
                        />

                        <button
                          type="button"
                          disabled={submitting || item.qty >= maxStock}
                          onClick={() =>
                            updateCartQty(item.product_id, item.qty + 1)
                          }
                          className="w-7 h-7 rounded-lg bg-white shadow-2xs flex items-center justify-center text-slate-700 hover:bg-slate-50 disabled:opacity-40"
                        >
                          <Plus className="w-3.5 h-3.5" />
                        </button>
                      </div>

                      <div className="text-sm font-bold text-emerald-700">
                        ฿{item.subtotal.toLocaleString('th-TH')}
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {/* สรุปยอดรวมและปุ่มยืนยันบันทึกตัดสต็อก */}
          <div className="p-5 bg-slate-50 border-t border-slate-200/80 space-y-4">
            <div className="space-y-1.5 text-sm">
              <div className="flex items-center justify-between text-slate-600">
                <span>จำนวนรายการ</span>
                <span>
                  {cartItems.length} รายการ ({totalQty} ชิ้น)
                </span>
              </div>
              <div className="flex items-center justify-between text-lg font-bold text-slate-900 pt-1">
                <span>ยอดรวมสุทธิ</span>
                <span className="text-emerald-700 text-2xl">
                  ฿{totalAmount.toLocaleString('th-TH', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}
                </span>
              </div>
            </div>

            <button
              type="button"
              disabled={submitting || cartItems.length === 0}
              onClick={handleCheckout}
              className="w-full flex items-center justify-center gap-2 py-3.5 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 active:bg-emerald-800 text-white font-bold shadow-md shadow-emerald-600/20 transition disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {submitting ? (
                <>
                  <Loader2 className="w-5 h-5 animate-spin" />
                  <span>กำลังตรวจสอบและตัดสต็อก...</span>
                </>
              ) : (
                <>
                  <CheckCircle2 className="w-5 h-5" />
                  <span>ยืนยันการขาย / ตัดสต็อก</span>
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
