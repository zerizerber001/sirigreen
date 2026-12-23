import React, { useState } from 'react';
import {
  Banknote,
  Receipt,
  Package,
  AlertTriangle,
  ShoppingCart,
  PackagePlus,
  ClipboardCheck,
  Boxes,
  Clock,
  ArrowRight,
} from 'lucide-react';
import Pagination from '../components/Pagination';
import BillDetailModal from '../components/BillDetailModal';

export default function DashboardPage({
  products,
  pendingStockIn = [],
  todaySales,
  summary,
  loading,
  onNavigate,
  onRefreshInitData,
  registerModalClose,
  showToast,
}) {
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [selectedBillId, setSelectedBillId] = useState(null);
  const lowStockItems = products.filter(
    (p) => p.status === 'active' && Number(p.stock) < 5
  );

  const todaySalesAmount = Number(summary?.todaySalesAmount) || 0;
  const todayDiscountAmount = Number(summary?.todayDiscountAmount) || 0;
  const todayBillsCount = Number(summary?.todayBillsCount) || 0;
  const totalProducts = products.length;
  const lowStockCount = lowStockItems.length;

  const totalSalesRows = todaySales.length;
  const totalPages = Math.max(1, Math.ceil(totalSalesRows / pageSize));
  const safePage = Math.min(page, totalPages);
  const pagedTodaySales = todaySales.slice(
    (safePage - 1) * pageSize,
    safePage * pageSize
  );

  return (
    <div className="space-y-6">
      {/* แจ้งเตือนเมื่อมีรายการรับสต็อครอผู้ขายตรวจสอบ */}
      {pendingStockIn.length > 0 && (
        <div className="bg-amber-50 border border-amber-300 rounded-2xl p-4 sm:px-5 flex flex-wrap items-center justify-between gap-3 shadow-2xs">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-amber-200/80 text-amber-800 flex items-center justify-center shrink-0">
              <ClipboardCheck className="w-5 h-5" />
            </div>
            <div>
              <div className="text-sm font-bold text-amber-950">
                มีรายการรับสต็อครอผู้ขายตรวจสอบ {pendingStockIn.length} รายการ
              </div>
              <div className="text-xs text-amber-800">
                กรุณาตรวจนับและกดยืนยันเพื่อนำสินค้าเข้าสู่สต็อกพร้อมขาย
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('verify-stock')}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs sm:text-sm font-semibold shadow-2xs transition"
          >
            <span>ไปหน้าตรวจสอบรับสต็อค</span>
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* การ์ดสรุป 4 รายการหลัก */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="bg-white rounded-2xl p-5 border border-slate-200/80 shadow-xs flex items-start justify-between">
          <div>
            <p className="text-sm text-slate-500 font-medium">ยอดขายวันนี้</p>
            <p className="text-2xl font-bold text-emerald-700 mt-1.5">
              ฿{todaySalesAmount.toLocaleString('th-TH', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}
            </p>
            <p className="text-xs text-slate-400 mt-1">
              รวม {Number(summary?.todayItemsQty) || 0} ชิ้น
              {todayDiscountAmount > 0 && (
                <span className="text-rose-500 font-medium">
                  {' '}
                  • ลด -฿{todayDiscountAmount.toLocaleString('th-TH')}
                </span>
              )}
            </p>
          </div>
          <div className="w-11 h-11 rounded-xl bg-emerald-100 text-emerald-700 flex items-center justify-center shrink-0">
            <Banknote className="w-6 h-6" />
          </div>
        </div>

        <div className="bg-white rounded-2xl p-5 border border-slate-200/80 shadow-xs flex items-start justify-between">
          <div>
            <p className="text-sm text-slate-500 font-medium">จำนวนบิลวันนี้</p>
            <p className="text-2xl font-bold text-slate-800 mt-1.5">
              {todayBillsCount.toLocaleString('th-TH')} บิล
            </p>
            <p className="text-xs text-slate-400 mt-1">
              {todaySales.length.toLocaleString('th-TH')} รายการสินค้า
            </p>
          </div>
          <div className="w-11 h-11 rounded-xl bg-sky-100 text-sky-700 flex items-center justify-center shrink-0">
            <Receipt className="w-6 h-6" />
          </div>
        </div>

        <div className="bg-white rounded-2xl p-5 border border-slate-200/80 shadow-xs flex items-start justify-between">
          <div>
            <p className="text-sm text-slate-500 font-medium">จำนวนสินค้าทั้งหมด</p>
            <p className="text-2xl font-bold text-slate-800 mt-1.5">
              {totalProducts.toLocaleString('th-TH')} รายการ
            </p>
            <p className="text-xs text-slate-400 mt-1">
              เปิดขาย {products.filter((p) => p.status === 'active').length} รายการ
            </p>
          </div>
          <div className="w-11 h-11 rounded-xl bg-teal-100 text-teal-700 flex items-center justify-center shrink-0">
            <Package className="w-6 h-6" />
          </div>
        </div>

        <button
          type="button"
          onClick={() => onNavigate('stock-balance')}
          className="text-left bg-white hover:bg-amber-50/40 rounded-2xl p-5 border border-slate-200/80 hover:border-amber-300 shadow-xs flex items-start justify-between transition group"
        >
          <div>
            <p className="text-sm text-slate-500 font-medium">
              สินค้าใกล้หมด (&lt; 5 ชิ้น)
            </p>
            <p
              className={`text-2xl font-bold mt-1.5 ${
                lowStockCount > 0 ? 'text-red-600' : 'text-slate-800'
              }`}
            >
              {lowStockCount.toLocaleString('th-TH')} รายการ
            </p>
            <p className="text-xs text-amber-600 font-medium mt-1 inline-flex items-center gap-1 group-hover:underline">
              กดตรวจสอบสต็อค <ArrowRight className="w-3 h-3" />
            </p>
          </div>
          <div
            className={`w-11 h-11 rounded-xl flex items-center justify-center shrink-0 ${
              lowStockCount > 0
                ? 'bg-red-100 text-red-600'
                : 'bg-slate-100 text-slate-500'
            }`}
          >
            <AlertTriangle className="w-6 h-6" />
          </div>
        </button>
      </div>

      {/* ปุ่มทางลัดด่วน */}
      <div className="bg-white rounded-2xl p-5 border border-slate-200/80 shadow-xs">
        <h2 className="text-sm font-semibold text-slate-700 mb-3.5">
          ทางลัดการใช้งานด่วน
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <button
            type="button"
            onClick={() => onNavigate('pos')}
            className="flex items-center justify-between p-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-semibold shadow-sm shadow-emerald-600/20 transition"
          >
            <span className="flex items-center gap-3">
              <ShoppingCart className="w-5 h-5" />
              <span>ไปหน้าขายสินค้า (POS)</span>
            </span>
            <ArrowRight className="w-4 h-4 opacity-80" />
          </button>

          <button
            type="button"
            onClick={() => onNavigate('stock-in')}
            className="flex items-center justify-between p-4 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 font-semibold transition"
          >
            <span className="flex items-center gap-3">
              <PackagePlus className="w-5 h-5 text-emerald-600" />
              <span>รับสินค้าเข้าสต็อค</span>
            </span>
            <ArrowRight className="w-4 h-4 text-emerald-600" />
          </button>

          <button
            type="button"
            onClick={() => onNavigate('stock-balance')}
            className="flex items-center justify-between p-4 rounded-xl bg-slate-50 hover:bg-slate-100 text-slate-700 border border-slate-200 font-semibold transition"
          >
            <span className="flex items-center gap-3">
              <Boxes className="w-5 h-5 text-slate-600" />
              <span>ดูจำนวนสต็อคคงเหลือ</span>
            </span>
            <ArrowRight className="w-4 h-4 text-slate-500" />
          </button>
        </div>
      </div>

      {/* ตารางรายการขายล่าสุดของวันนี้ */}
      <div className="bg-white rounded-2xl border border-slate-200/80 shadow-xs overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Clock className="w-5 h-5 text-emerald-600" />
            <h2 className="font-semibold text-slate-800">
              รายการขายล่าสุดของวันนี้
            </h2>
          </div>
          <span className="text-xs font-medium text-slate-500 bg-slate-100 px-2.5 py-1 rounded-full">
            {todaySales.length} รายการ
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-slate-50 text-slate-600 text-xs uppercase border-b border-slate-200/70">
              <tr>
                <th className="px-5 py-3 font-semibold">เลขที่บิล</th>
                <th className="px-5 py-3 font-semibold">เวลา</th>
                <th className="px-5 py-3 font-semibold">สินค้า</th>
                <th className="px-5 py-3 font-semibold text-right">จำนวน</th>
                <th className="px-5 py-3 font-semibold text-right">ราคา/หน่วย</th>
                <th className="px-5 py-3 font-semibold text-right">ส่วนลด</th>
                <th className="px-5 py-3 font-semibold text-right">ยอดสุทธิ</th>
                <th className="px-5 py-3 font-semibold">ผู้ขาย</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {loading && todaySales.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-5 py-10 text-center text-slate-400">
                    กำลังโหลดข้อมูล...
                  </td>
                </tr>
              ) : todaySales.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-5 py-10 text-center text-slate-400">
                    ยังไม่มีรายการขายในวันนี้
                  </td>
                </tr>
              ) : (
                pagedTodaySales.map((sale, idx) => {
                  const disc = Number(sale.discount) || 0;
                  const isCancelled = sale.status === 'cancelled';
                  return (
                    <tr
                      key={`${sale.bill_id || sale.time}-${sale.product_id}-${idx}`}
                      className={`hover:bg-slate-50/80 ${
                        isCancelled ? 'bg-red-50/30 text-slate-400' : ''
                      }`}
                    >
                      <td className="px-5 py-3 whitespace-nowrap">
                        {sale.bill_id ? (
                          <button
                            type="button"
                            onClick={() => setSelectedBillId(sale.bill_id)}
                            className="font-mono text-xs font-bold text-emerald-700 hover:underline"
                          >
                            {sale.bill_id}
                          </button>
                        ) : (
                          '-'
                        )}
                      </td>
                      <td className="px-5 py-3 text-slate-600 whitespace-nowrap">
                        {sale.time}
                      </td>
                      <td
                        className={`px-5 py-3 font-medium ${
                          isCancelled
                            ? 'text-slate-400 line-through'
                            : 'text-slate-800'
                        }`}
                      >
                        {sale.product_name}
                      </td>
                      <td className="px-5 py-3 text-right font-semibold text-slate-700">
                        {sale.qty}
                      </td>
                      <td className="px-5 py-3 text-right text-slate-600 whitespace-nowrap">
                        ฿{Number(sale.unit_price).toLocaleString('th-TH')}
                      </td>
                      <td className="px-5 py-3 text-right whitespace-nowrap">
                        {disc > 0 ? (
                          <span className="text-xs font-semibold text-rose-600">
                            -฿{disc.toLocaleString('th-TH')}
                          </span>
                        ) : (
                          <span className="text-slate-300">-</span>
                        )}
                      </td>
                      <td className="px-5 py-3 text-right font-semibold text-emerald-700 whitespace-nowrap">
                        ฿{Number(sale.total_price).toLocaleString('th-TH')}
                      </td>
                      <td className="px-5 py-3 text-slate-500 whitespace-nowrap">
                        {sale.seller}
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
          totalItems={totalSalesRows}
          pageSize={pageSize}
          pageSizeOptions={[10, 20, 50]}
          onPageChange={setPage}
          onPageSizeChange={(s) => {
            setPageSize(s);
            setPage(1);
          }}
        />
      </div>

      {selectedBillId && (
        <BillDetailModal
          billId={selectedBillId}
          isAdmin={true}
          products={products}
          onClose={() => setSelectedBillId(null)}
          onBillUpdated={onRefreshInitData}
          registerModalClose={registerModalClose}
          showToast={showToast}
        />
      )}
    </div>
  );
}
