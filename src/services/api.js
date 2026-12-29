const DEFAULT_APPS_SCRIPT_URL =
  'https://script.google.com/macros/s/AKfycbzMcNUjkFIxGe39oSBM80lW23-frIod7I8HiRcvZwM6azPMNlGyfztWxl7HB1pV7BL3IQ/exec';

export const APPS_SCRIPT_URL =
  (import.meta.env.VITE_APPS_SCRIPT_URL || '').trim() || DEFAULT_APPS_SCRIPT_URL;

const AUTH_TOKEN_KEY = 'auth_token';
const USER_INFO_KEY = 'user_info';
const ALLOWED_BRANCHES_KEY = 'allowed_branches';
const ACTIVE_BRANCH_KEY = 'active_branch';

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
    const branches = JSON.parse(
      sessionStorage.getItem(ALLOWED_BRANCHES_KEY) || '[]'
    );
    const activeBranch = JSON.parse(
      sessionStorage.getItem(ACTIVE_BRANCH_KEY) || 'null'
    );
    return {
      token,
      user,
      branches: Array.isArray(branches) ? branches : [],
      activeBranch: activeBranch || null,
    };
  } catch {
    clearStoredSession();
    return null;
  }
}

export function saveStoredSession(token, user, branches = [], activeBranch = null) {
  sessionStorage.setItem(AUTH_TOKEN_KEY, token);
  sessionStorage.setItem(USER_INFO_KEY, JSON.stringify(user));
  sessionStorage.setItem(ALLOWED_BRANCHES_KEY, JSON.stringify(branches || []));
  if (activeBranch) {
    sessionStorage.setItem(ACTIVE_BRANCH_KEY, JSON.stringify(activeBranch));
  } else {
    sessionStorage.removeItem(ACTIVE_BRANCH_KEY);
  }
}

export function saveStoredBranches(branches = []) {
  sessionStorage.setItem(ALLOWED_BRANCHES_KEY, JSON.stringify(branches || []));
}

export function saveStoredActiveBranch(branch) {
  if (branch) {
    sessionStorage.setItem(ACTIVE_BRANCH_KEY, JSON.stringify(branch));
  } else {
    sessionStorage.removeItem(ACTIVE_BRANCH_KEY);
  }
}

export function getStoredActiveBranch() {
  try {
    return JSON.parse(sessionStorage.getItem(ACTIVE_BRANCH_KEY) || 'null');
  } catch {
    return null;
  }
}

export function clearStoredSession() {
  sessionStorage.removeItem(AUTH_TOKEN_KEY);
  sessionStorage.removeItem(USER_INFO_KEY);
  sessionStorage.removeItem(ALLOWED_BRANCHES_KEY);
  sessionStorage.removeItem(ACTIVE_BRANCH_KEY);
}

/**
 * ส่งคำสั่งแบบ POST ไปยัง Google Apps Script
 * - แนบ token และ branch_id ของสาขาที่กำลังเลือกทำงานอัตโนมัติทุกคำสั่ง
 */
export async function callApi(action, payload = {}) {
  const token = sessionStorage.getItem(AUTH_TOKEN_KEY) || '';
  const activeBranch = getStoredActiveBranch();
  const branch_id =
    payload.branch_id !== undefined
      ? payload.branch_id
      : activeBranch?.branch_id || '';

  const response = await fetch(APPS_SCRIPT_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'text/plain;charset=utf-8',
    },
    body: JSON.stringify({
      branch_id,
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
      unauthorizedHandler(
        result.message || 'เซสชันหมดอายุ กรุณาเข้าสู่ระบบใหม่'
      );
    }
    const err = new Error(
      result.message || 'เซสชันหมดอายุ กรุณาเข้าสู่ระบบใหม่'
    );
    err.code = 'UNAUTHORIZED';
    throw err;
  }

  return result;
}

export const api = {
  login: (username, password) => callApi('login', { username, password }),
  getMyBranches: () => callApi('get_my_branches'),
  getBranchManagement: () => callApi('get_branch_management'),
  saveBranch: (data) => callApi('save_branch', data),
  saveUserAccount: (data) => callApi('save_user_account', data),
  getInitData: (forceSchemaCheck = false, branch_id) =>
    callApi('get_init_data', {
      forceSchemaCheck,
      ...(branch_id ? { branch_id } : {}),
    }),
  saveProduct: (product) => callApi('save_product', product),
  copyBranchProducts: (source_branch_id) =>
    callApi('copy_branch_products', { source_branch_id }),
  addStockIn: (data) => callApi('add_stock_in', data),
  verifyStockIn: (data) => callApi('verify_stock_in', data),
  deleteStockIn: (record_id) => callApi('delete_stock_in', { record_id }),
  addStockOut: (data) => callApi('add_stock_out', data),
  getStockHistory: (params) => callApi('get_stock_history', params),
  saveSale: (items, date) =>
    callApi('save_sale', { items, ...(date ? { date } : {}) }),
  getSalesBills: (params) => callApi('get_sales_bills', params),
  getBillDetail: (bill_id) => callApi('get_bill_detail', { bill_id }),
  updateSaleBill: (bill_id, items) =>
    callApi('update_sale_bill', { bill_id, items }),
  cancelSaleBill: (bill_id) => callApi('cancel_sale_bill', { bill_id }),
  getSalesReport: (startDate, endDate, options = {}) =>
    callApi('get_sales_report', { startDate, endDate, ...options }),
};
