import React, { useState, useMemo, useEffect } from 'react';
import {
  Search,
  AlertTriangle,
  CheckCircle2,
  XCircle,
  PackagePlus,
  ClipboardCheck,
} from 'lucide-react';
import Pagination from '../components/Pagination';

export default function StockBalancePage({
  products,
  loading,
  canStockIn = true,
  canVerifyStock = true,
  onNavigate,
}) {
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('ALL');
  // ALL | LOW (< 5) | OUT (<= 0)
  const [stockFilter, setStockFilter] = useState('ALL');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  const categories = useMemo(() => {
    const set = new Set();
    products.forEach((p) => {
      if (p.category) set.add(p.category);
    });
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'th'));
  }, [products]);

  const counts = useMemo(() => {
    let normal = 0;
    let low = 0;
    let out = 0;
    products.forEach((p) => {
      const s = Number(p.stock) || 0;
      if (s <= 0) out += 1;
      else if (s < 5) low += 1;
      else normal += 1;
    });
    return { normal, low, out };
  }, [products]);

  const filteredProducts = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return products.filter((p) => {
      const s = Number(p.stock) || 0;
      const matchSearch =
        !q ||
        p.name.toLowerCase().includes(q) ||
        p.product_id.toLowerCase().includes(q);
      const matchCat =
        selectedCategory === 'ALL' || p.category === selectedCategory;

      let matchStock = true;
      if (stockFilter === 'LOW') matchStock = s < 5;
      else if (stockFilter === 'OUT') matchStock = s <= 0;

      return matchSearch && matchCat && matchStock;
    });
  }, [products, searchTerm, selectedCategory, stockFilter]);

  useEffect(() => {
    setPage(1);
  }, [searchTerm, selectedCategory, stockFilter]);

  const totalPages = Math.max(1, Math.ceil(filteredProducts.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const pagedProducts = useMemo(
    () =>
      filteredProducts.slice((safePage - 1) * pageSize, safePage * pageSize),
    [filteredProducts, safePage, pageSize]
  );

  const renderStockBadge = (stockVal) => {
    const s = Number(stockVal) || 0;
    if (s <= 0) {
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-semibold bg-red-100 text-red-700 border border-red-200">
          <XCircle className="w-3.5 h-3.5" />
          หมด
        </span>
      );
    }
    if (s < 5) {
      return (
        <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-semibold bg-amber-100 text-amber-800 border border-amber-200">
          <AlertTriangle className="w-3.5 h-3.5" />
          ใกล้หมด
        </span>
      );
    }
    return (
      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-semibold bg-emerald-100 text-emerald-800 border border-emerald-200">
        <CheckCircle2 className="w-3.5 h-3.5" />
        ปกติ
      </span>
    );
  };

  return (
    <div className="space-y-5">
      {/* แถบสรุปสถานะสต็อค 3 กลุ่ม */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <button
          type="button"
          onClick={() => setStockFilter('ALL')}
          className={`text-left p-4 rounded-2xl border transition ${
            stockFilter === 'ALL'
              ? 'bg-emerald-50 border-emerald-400 ring-2 ring-emerald-500/15'
              : 'bg-white border-slate-200/80 hover:border-emerald-200'
          }`}
        >
          <div className="text-xs font-medium text-slate-500">
            สต็อคปกติ (ตั้งแต่ 5 ชิ้นขึ้นไป)
          </div>
          <div className="text-2xl font-bold text-emerald-700 mt-1">
            {counts.normal.toLocaleString('th-TH')} รายการ
          </div>
        </button>

        <button
          type="button"
          onClick={() =>
            setStockFilter((prev) => (prev === 'LOW' ? 'ALL' : 'LOW'))
          }
          className={`text-left p-4 rounded-2xl border transition ${
            stockFilter === 'LOW'
              ? 'bg-amber-50 border-amber-400 ring-2 ring-amber-500/15'
              : 'bg-white border-slate-200/80 hover:border-amber-300'
          }`}
        >
          <div className="text-xs font-medium text-slate-500">
            ใกล้หมด / ต้องเติม (&lt; 5 ชิ้น)
          </div>
          <div className="text-2xl font-bold text-amber-700 mt-1">
            {(counts.low + counts.out).toLocaleString('th-TH')} รายการ
          </div>
        </button>

        <button
          type="button"
          onClick={() =>
            setStockFilter((prev) => (prev === 'OUT' ? 'ALL' : 'OUT'))
          }
          className={`text-left p-4 rounded-2xl border transition ${
            stockFilter === 'OUT'
              ? 'bg-red-50 border-red-400 ring-2 ring-red-500/15'
              : 'bg-white border-slate-200/80 hover:border-red-300'
          }`}
        >
          <div className="text-xs font-medium text-slate-500">
            สินค้าหมดสต็อค (0 ชิ้น)
          </div>
          <div className="text-2xl font-bold text-red-600 mt-1">
            {counts.out.toLocaleString('th-TH')} รายการ
          </div>
        </button>
      </div>

      {/* ตัวกรองและช่องค้นหา */}
      <div className="bg-white rounded-2xl p-4 sm:p-5 border border-slate-200/80 shadow-xs flex flex-col lg:flex-row lg:items-center justify-between gap-3.5">
        <div className="flex flex-col sm:flex-row gap-3 flex-1">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="ค้นหารหัส หรือชื่อสินค้า..."
              className="w-full pl-10 pr-4 py-2.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500"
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
            value={stockFilter}
            onChange={(e) => setStockFilter(e.target.value)}
            className="px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
          >
            <option value="ALL">แสดงทุกระดับสต็อค</option>
            <option value="LOW">เฉพาะสินค้าใกล้หมด / หมด (&lt; 5 ชิ้น)</option>
            <option value="OUT">เฉพาะสินค้าหมดสต็อค (0 ชิ้น)</option>
          </select>
        </div>

        {canStockIn ? (
          <button
            type="button"
            onClick={() => onNavigate('stock-in')}
            className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold shadow-sm transition shrink-0"
          >
            <PackagePlus className="w-4 h-4" />
            <span>ไปหน้ารับเข้าสต็อค</span>
          </button>
        ) : (
          canVerifyStock && (
            <button
              type="button"
              onClick={() => onNavigate('verify-stock')}
              className="inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold shadow-sm transition shrink-0"
            >
              <ClipboardCheck className="w-4 h-4" />
              <span>ไปหน้าตรวจสอบรับสต็อค</span>
            </button>
          )
        )}
      </div>

      {/* ตารางสรุปสต็อคคงเหลือ */}
      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-slate-50 text-slate-600 text-xs uppercase border-b border-slate-200/70">
              <tr>
                <th className="px-5 py-3.5 font-semibold">รหัส</th>
                <th className="px-5 py-3.5 font-semibold">ชื่อสินค้า</th>
                <th className="px-5 py-3.5 font-semibold">หมวดหมู่</th>
                <th className="px-5 py-3.5 font-semibold text-right">รับเข้าสะสม</th>
                <th className="px-5 py-3.5 font-semibold text-right">ขายออกสะสม</th>
                <th className="px-5 py-3.5 font-semibold text-right">ตัดสต็อกสะสม</th>
                <th className="px-5 py-3.5 font-semibold text-right">คงเหลือ</th>
                <th className="px-5 py-3.5 font-semibold text-center">สถานะสต็อค</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading && products.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-5 py-12 text-center text-slate-400">
                    กำลังโหลดข้อมูลสต็อค...
                  </td>
                </tr>
              ) : filteredProducts.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-5 py-12 text-center text-slate-400">
                    ไม่พบรายการสินค้าตามเงื่อนไขที่กรอง
                  </td>
                </tr>
              ) : (
                pagedProducts.map((p) => {
                  const stock = Number(p.stock) || 0;
                  const totalOut = Number(p.total_out) || 0;
                  return (
                    <tr key={p.product_id} className="hover:bg-slate-50/80">
                      <td className="px-5 py-3.5 font-mono text-xs font-semibold text-slate-600 whitespace-nowrap">
                        {p.product_id}
                      </td>
                      <td className="px-5 py-3.5 font-medium text-slate-800">
                        <div>{p.name}</div>
                        {p.status === 'inactive' && (
                          <span className="text-[11px] text-slate-400">
                            (ปิดการขายชั่วคราว)
                          </span>
                        )}
                      </td>
                      <td className="px-5 py-3.5 text-slate-600">{p.category}</td>
                      <td className="px-5 py-3.5 text-right text-slate-600 whitespace-nowrap">
                        <div>{Number(p.total_in).toLocaleString('th-TH')}</div>
                        {Number(p.pending_in) > 0 &&
                          (canVerifyStock ? (
                            <button
                              type="button"
                              onClick={() => onNavigate('verify-stock')}
                              className="text-[11px] font-semibold text-amber-700 hover:underline"
                            >
                              (+{Number(p.pending_in).toLocaleString('th-TH')} รอตรวจ)
                            </button>
                          ) : (
                            <div className="text-[11px] font-medium text-amber-700">
                              (+{Number(p.pending_in).toLocaleString('th-TH')} รอตรวจ)
                            </div>
                          ))}
                      </td>
                      <td className="px-5 py-3.5 text-right text-slate-600 whitespace-nowrap">
                        {Number(p.total_sold).toLocaleString('th-TH')}
                      </td>
                      <td className="px-5 py-3.5 text-right text-rose-600 whitespace-nowrap">
                        {totalOut > 0 ? `-${totalOut.toLocaleString('th-TH')}` : '0'}
                      </td>
                      <td
                        className={`px-5 py-3.5 text-right font-bold whitespace-nowrap ${
                          stock <= 0
                            ? 'text-red-600'
                            : stock < 5
                            ? 'text-amber-700'
                            : 'text-emerald-700'
                        }`}
                      >
                        {stock.toLocaleString('th-TH')}
                      </td>
                      <td className="px-5 py-3.5 text-center whitespace-nowrap">
                        {renderStockBadge(stock)}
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
    </div>
  );
}
