const DEFAULT_APPS_SCRIPT_URL =
  'https://script.google.com/macros/s/AKfycbzMcNUjkFIxGe39oSBM80lW23-frIod7I8HiRcvZwM6azPMNlGyfztWxl7HB1pV7BL3IQ/exec';

export const APPS_SCRIPT_URL =
  (import.meta.env.VITE_APPS_SCRIPT_URL || '').trim() || DEFAULT_APPS_SCRIPT_URL;

const AUTH_TOKEN_KEY = 'auth_token';
const USER_INFO_KEY = 'user_info';

let unauthorizedHandler = null;

export function setUnauthorizedHandler(fn) {
  unauthorizedHandler = fn;
}

export function getStoredSession() {
  const token = sessionStorage.getItem(AUTH_TOKEN_KEY);
  const rawUser = sessionStorage.getItem(USER_INFO_KEY);
  if (!token || !rawUser) return null;
  try {
    const user = JSON.parse(rawUser);
    return { token, user };
  } catch {
    clearStoredSession();
    return null;
  }
}

export function saveStoredSession(token, user) {
  sessionStorage.setItem(AUTH_TOKEN_KEY, token);
  sessionStorage.setItem(USER_INFO_KEY, JSON.stringify(user));
}

export function clearStoredSession() {
  sessionStorage.removeItem(AUTH_TOKEN_KEY);
  sessionStorage.removeItem(USER_INFO_KEY);
}

/**
 * ส่งคำสั่งแบบ POST ไปยัง Google Apps Script
 * - ใช้ Content-Type: text/plain;charset=utf-8 เพื่อป้องกัน CORS Preflight
 * - แนบ token จาก sessionStorage อัตโนมัติทุกคำสั่ง
 * - หากได้รับ code === "UNAUTHORIZED" จะล้าง session และเด้งกลับหน้า Login ทันที
 */
export async function callApi(action, payload = {}) {
  const token = sessionStorage.getItem(AUTH_TOKEN_KEY) || '';

  const response = await fetch(APPS_SCRIPT_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'text/plain;charset=utf-8',
    },
    body: JSON.stringify({
      ...payload,
      action,
      token,
    }),
  });

  if (!response.ok) {
    throw new Error(`เซิร์ฟเวอร์ตอบกลับด้วยสถานะ ${response.status}`);
  }

  const result = await response.json();

  if (result && result.code === 'UNAUTHORIZED') {
    clearStoredSession();
    if (typeof unauthorizedHandler === 'function') {
      unauthorizedHandler(result.message || 'เซสชันหมดอายุ กรุณาเข้าสู่ระบบใหม่');
    }
    const err = new Error(result.message || 'เซสชันหมดอายุ กรุณาเข้าสู่ระบบใหม่');
    err.code = 'UNAUTHORIZED';
    throw err;
  }

  return result;
}

export const api = {
  login: (username, password) => callApi('login', { username, password }),
  getInitData: (forceSchemaCheck = false) =>
    callApi('get_init_data', { forceSchemaCheck }),
  saveProduct: (product) => callApi('save_product', product),
  addStockIn: (data) => callApi('add_stock_in', data),
  verifyStockIn: (data) => callApi('verify_stock_in', data),
  deleteStockIn: (record_id) => callApi('delete_stock_in', { record_id }),
  addStockOut: (data) => callApi('add_stock_out', data),
  getStockHistory: (params) => callApi('get_stock_history', params),
  saveSale: (items) => callApi('save_sale', { items }),
  getSalesBills: (params) => callApi('get_sales_bills', params),
  getBillDetail: (bill_id) => callApi('get_bill_detail', { bill_id }),
  updateSaleBill: (bill_id, items) =>
    callApi('update_sale_bill', { bill_id, items }),
  cancelSaleBill: (bill_id) => callApi('cancel_sale_bill', { bill_id }),
  getSalesReport: (startDate, endDate, options = {}) =>
    callApi('get_sales_report', { startDate, endDate, ...options }),
};
