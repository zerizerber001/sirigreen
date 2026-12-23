/**
 * ============================================================================
 * Sirigreen POS & Stock Management System - Google Apps Script Backend
 * ============================================================================
 * โครงสร้างฐานข้อมูล Google Sheets (5 แท็บ):
 * 1. users     : username | password_hash | name | role (admin / sale / pack) | status
 * 2. products  : product_id | name | type | price | status | total_in | total_sold | stock | total_out
 * 3. stock_in  : date | time | product_id | qty | note | recorded_by | status | original_qty | verified_by | verified_at | verify_note | record_id
 * 4. sales     : date | time | product_id | qty | unit_price | total_price | seller | discount | bill_id | status | edited_by | edited_at
 * 5. stock_out : date | time | product_id | qty | reason | note | recorded_by
 */

const TIMEZONE = 'Asia/Bangkok';
const TOKEN_TTL_SECONDS = 21600; // 6 ชั่วโมง
const SCHEMA_CACHE_KEY = 'SIRIGREEN_SCHEMA_READY_V7';
const INIT_CACHE_KEY = 'SIRIGREEN_INIT_DATA_V1';
const INIT_CACHE_TTL_SECONDS = 300; // แคชข้อมูลหน้าหลัก 5 นาที (ถูกรีเฟรชอัตโนมัติทุกครั้งที่มีการบันทึก)
const DEFAULT_PAGE_SIZE = 10;

/**
 * Request-scoped memo: อ่านแต่ละชีตจาก Google Sheets เพียงครั้งเดียวต่อ 1 คำสั่ง
 * (ลดจำนวน RPC ที่ช้าที่สุดของ Apps Script ลงเหลือ 1/3 – 1/5)
 */
let REQ_SHEET_MEMO_ = {};

function readSheetValues_(sheet) {
  const name = sheet.getName();
  if (!REQ_SHEET_MEMO_[name]) {
    REQ_SHEET_MEMO_[name] = sheet.getDataRange().getValues();
  }
  return REQ_SHEET_MEMO_[name];
}

function invalidateSheetMemo_(names) {
  if (!names) {
    REQ_SHEET_MEMO_ = {};
    return;
  }
  names.forEach((n) => {
    delete REQ_SHEET_MEMO_[n];
  });
}

/**
 * Cross-request cache (CacheService + gzip + แบ่ง chunk) เก็บผลลัพธ์ initData ไว้ตอบทันทีโดยไม่ต้องอ่านชีต
 */
function putChunkedCache_(key, obj, ttlSeconds) {
  try {
    const cache = CacheService.getScriptCache();
    const json = JSON.stringify(obj);
    const gz = Utilities.gzip(Utilities.newBlob(json, 'application/json', 'd.json'));
    const b64 = Utilities.base64Encode(gz.getBytes());
    const size = 90000;
    const n = Math.ceil(b64.length / size);
    if (n > 25) return;
    const map = {};
    for (let i = 0; i < n; i++) {
      map[key + '_' + i] = b64.substr(i * size, size);
    }
    map[key + '_meta'] = String(n);
    cache.putAll(map, ttlSeconds);
  } catch (e) {
    // แคชล้มเหลวได้ ไม่กระทบการทำงานหลัก
  }
}

function getChunkedCache_(key) {
  try {
    const cache = CacheService.getScriptCache();
    const meta = cache.get(key + '_meta');
    if (!meta) return null;
    const n = parseInt(meta, 10);
    if (!n || n < 1) return null;
    const keys = [];
    for (let i = 0; i < n; i++) keys.push(key + '_' + i);
    const got = cache.getAll(keys);
    let b64 = '';
    for (let i = 0; i < n; i++) {
      const part = got[key + '_' + i];
      if (!part) return null;
      b64 += part;
    }
    const bytes = Utilities.base64Decode(b64);
    const json = Utilities.ungzip(
      Utilities.newBlob(bytes, 'application/x-gzip', 'd.gz')
    ).getDataAsString();
    return JSON.parse(json);
  } catch (e) {
    return null;
  }
}

const SHEETS = {
  USERS: 'users',
  PRODUCTS: 'products',
  STOCK_IN: 'stock_in',
  SALES: 'sales',
  STOCK_OUT: 'stock_out',
};

const STOCK_IN_HEADERS = [
  'date',
  'time',
  'product_id',
  'qty',
  'note',
  'recorded_by',
  'status',
  'original_qty',
  'verified_by',
  'verified_at',
  'verify_note',
  'record_id',
];

const SALES_HEADERS = [
  'date',
  'time',
  'product_id',
  'qty',
  'unit_price',
  'total_price',
  'seller',
  'discount',
  'bill_id',
  'status',
  'edited_by',
  'edited_at',
];

const STOCK_OUT_HEADERS = [
  'date',
  'time',
  'product_id',
  'qty',
  'reason',
  'note',
  'recorded_by',
];

const PRODUCT_HEADERS = [
  'product_id',
  'name',
  'type',
  'price',
  'status',
  'total_in',
  'total_sold',
  'stock',
  'total_out',
];

const VERIFIED_TOTAL_IN_FORMULA =
  '=MAP(A2:A, LAMBDA(id, IF(id="", "", SUMIFS(stock_in!D2:D, stock_in!C2:C, id, stock_in!G2:G, "verified"))))';
const COMPLETED_TOTAL_SOLD_FORMULA =
  '=MAP(A2:A, LAMBDA(id, IF(id="", "", SUMIFS(sales!D2:D, sales!C2:C, id, sales!J2:J, "completed"))))';
const TOTAL_OUT_FORMULA =
  '=ARRAYFORMULA(IF(A2:A="","",SUMIF(stock_out!C2:C, A2:A, stock_out!D2:D)))';
const STOCK_BALANCE_FORMULA =
  '=ARRAYFORMULA(IF(A2:A="","",F2:F-G2:G-I2:I))';

function doGet() {
  return jsonResponse_({
    success: true,
    service: 'Sirigreen POS & Stock API (Paginated & Bill Audit)',
    status: 'online',
    timestamp: Utilities.formatDate(new Date(), TIMEZONE, "yyyy-MM-dd'T'HH:mm:ssXXX"),
  });
}

function doPost(e) {
  REQ_SHEET_MEMO_ = {};
  try {
    if (!e || !e.postData || !e.postData.contents) {
      return jsonResponse_({ success: false, message: 'ไม่พบข้อมูลคำสั่ง (Empty payload)' });
    }

    const payload = JSON.parse(e.postData.contents);
    const action = String(payload.action || '').trim();

    if (!action) {
      return jsonResponse_({ success: false, message: 'กรุณาระบุ action' });
    }

    if (action === 'login') {
      const loginRes = handleLogin_(payload);
      // แนบข้อมูลหน้าหลักไปกับการล็อกอินเลย (ลดการรอ 1 รอบการเชื่อมต่อหลังเข้าสู่ระบบ)
      if (loginRes && loginRes.success) {
        try {
          loginRes.initData = handleGetInitData_(false);
        } catch (initErr) {
          // หากดึงข้อมูลไม่สำเร็จ ให้หน้าเว็บไปดึงเองต่อ
        }
      }
      return jsonResponse_(loginRes);
    }

    const authUser = verifyToken_(payload.token);
    if (!authUser) {
      return jsonResponse_({
        success: false,
        code: 'UNAUTHORIZED',
        message: 'เซสชันหมดอายุหรือไม่ถูกต้อง กรุณาเข้าสู่ระบบใหม่อีกครั้ง',
      });
    }

    const userRole = normalizeRole_(authUser.role);

    switch (action) {
      case 'get_init_data':
        return jsonResponse_(handleGetInitData_(Boolean(payload.forceSchemaCheck)));

      case 'save_product':
        if (!hasRole_(userRole, ['admin', 'pack'])) {
          return jsonResponse_(forbiddenResponse_(userRole));
        }
        return jsonResponse_(withScriptLock_(() => handleSaveProduct_(payload)));

      case 'add_stock_in':
        if (!hasRole_(userRole, ['admin', 'pack'])) {
          return jsonResponse_(forbiddenResponse_(userRole));
        }
        return jsonResponse_(withScriptLock_(() => handleAddStockIn_(payload, authUser)));

      case 'verify_stock_in':
        if (!hasRole_(userRole, ['admin', 'sale'])) {
          return jsonResponse_(forbiddenResponse_(userRole));
        }
        return jsonResponse_(withScriptLock_(() => handleVerifyStockIn_(payload, authUser)));

      case 'delete_stock_in':
        if (!hasRole_(userRole, ['admin', 'sale'])) {
          return jsonResponse_(forbiddenResponse_(userRole));
        }
        return jsonResponse_(withScriptLock_(() => handleDeleteStockIn_(payload)));

      case 'save_sale':
        if (!hasRole_(userRole, ['admin', 'sale'])) {
          return jsonResponse_(forbiddenResponse_(userRole));
        }
        return jsonResponse_(withScriptLock_(() => handleSaveSale_(payload, authUser)));

      case 'get_sales_bills':
        if (!hasRole_(userRole, ['admin', 'sale'])) {
          return jsonResponse_(forbiddenResponse_(userRole));
        }
        return jsonResponse_(handleGetSalesBills_(payload));

      case 'get_bill_detail':
        if (!hasRole_(userRole, ['admin', 'sale'])) {
          return jsonResponse_(forbiddenResponse_(userRole));
        }
        return jsonResponse_(handleGetBillDetail_(payload));

      case 'update_sale_bill':
        if (!hasRole_(userRole, ['admin'])) {
          return jsonResponse_(forbiddenResponse_(userRole));
        }
        return jsonResponse_(withScriptLock_(() => handleUpdateSaleBill_(payload, authUser)));

      case 'cancel_sale_bill':
        if (!hasRole_(userRole, ['admin'])) {
          return jsonResponse_(forbiddenResponse_(userRole));
        }
        return jsonResponse_(withScriptLock_(() => handleCancelSaleBill_(payload, authUser)));

      case 'add_stock_out':
        if (!hasRole_(userRole, ['admin'])) {
          return jsonResponse_(forbiddenResponse_(userRole));
        }
        return jsonResponse_(withScriptLock_(() => handleAddStockOut_(payload, authUser)));

      case 'get_stock_history':
        if (payload.historyType === 'out' && !hasRole_(userRole, ['admin'])) {
          return jsonResponse_(forbiddenResponse_(userRole));
        }
        return jsonResponse_(handleGetStockHistory_(payload));

      case 'get_sales_report':
        if (!hasRole_(userRole, ['admin'])) {
          return jsonResponse_(forbiddenResponse_(userRole));
        }
        return jsonResponse_(handleGetSalesReport_(payload));

      default:
        return jsonResponse_({
          success: false,
          message: 'ไม่รู้จักคำสั่ง action: ' + action,
        });
    }
  } catch (err) {
    return jsonResponse_({
      success: false,
      message: err && err.message ? err.message : 'เกิดข้อผิดพลาดภายในเซิร์ฟเวอร์',
    });
  }
}

/* ============================================================================
 * Action Handlers
 * ========================================================================== */

function handleLogin_(payload) {
  const usernameInput = String(payload.username || '').trim();
  const passwordInput = String(payload.password || '');

  if (!usernameInput || !passwordInput) {
    return { success: false, message: 'กรุณากรอกชื่อผู้ใช้และรหัสผ่านให้ครบถ้วน' };
  }

  const sheet = getRequiredSheet_(SHEETS.USERS);
  const allValues = readSheetValues_(sheet);
  const inputHash = sha256Hex_(passwordInput);

  for (let i = 1; i < allValues.length; i++) {
    const [rawUsername, rawHash, rawName, rawRole, rawStatus] = allValues[i];
    const username = String(rawUsername || '').trim();
    if (!username) continue;

    if (username.toLowerCase() === usernameInput.toLowerCase()) {
      const storedHash = String(rawHash || '').trim().toLowerCase();
      const status = String(rawStatus || '').trim().toLowerCase();

      if (storedHash !== inputHash) {
        return { success: false, message: 'ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง' };
      }
      if (status !== 'active') {
        return { success: false, message: 'บัญชีผู้ใช้นี้ถูกระงับการใช้งาน (inactive)' };
      }

      const user = {
        username: username,
        name: String(rawName || username).trim(),
        role: normalizeRole_(rawRole),
      };

      const token = Utilities.getUuid();
      CacheService.getScriptCache().put(
        'AUTH_' + token,
        JSON.stringify(user),
        TOKEN_TTL_SECONDS
      );

      return { success: true, token: token, user: user };
    }
  }

  return { success: false, message: 'ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง' };
}

function handleGetInitData_(forceRefresh) {
  const todayStr = Utilities.formatDate(new Date(), TIMEZONE, 'yyyy-MM-dd');

  // Cache Hit: ตอบกลับทันทีโดยไม่ต้องอ่านชีตเลย (ปุ่มรีเฟรชบังคับดึงใหม่จากชีต)
  if (!forceRefresh) {
    const cached = getChunkedCache_(INIT_CACHE_KEY);
    if (cached && cached.success && cached.today === todayStr) {
      return cached;
    }
  }

  const ss = SpreadsheetApp.getActiveSpreadsheet();
  ensureSchemasFast_(ss, forceRefresh);
  return buildInitDataFromSheets_(ss);
}

function buildInitDataFromSheets_(ss, dirtySheets) {
  if (dirtySheets) invalidateSheetMemo_(dirtySheets);
  const result = computeInitDataFromSheets_(ss);
  putChunkedCache_(INIT_CACHE_KEY, result, INIT_CACHE_TTL_SECONDS);
  return result;
}

function computeInitDataFromSheets_(ss) {
  const productsSheet = getRequiredSheet_(SHEETS.PRODUCTS, ss);
  const stockInSheet = getRequiredSheet_(SHEETS.STOCK_IN, ss);
  const salesSheet = getRequiredSheet_(SHEETS.SALES, ss);
  const stockOutSheet = ss.getSheetByName(SHEETS.STOCK_OUT) || ensureStockOutSheet_(ss);

  let productAll = readSheetValues_(productsSheet);
  let stockInAll = readSheetValues_(stockInSheet);
  let salesAll = readSheetValues_(salesSheet);
  const stockOutAll = readSheetValues_(stockOutSheet);

  if (needsProductsMigrationInMemory_(productAll)) {
    ensureProductsSchema_(productsSheet);
    ensureProductFormulas_(productsSheet);
    productAll = readSheetValues_(productsSheet);
  }
  if (needsStockInMigrationInMemory_(stockInAll)) {
    ensureStockInSchema_(stockInSheet);
    stockInAll = readSheetValues_(stockInSheet);
  }
  if (needsSalesMigrationInMemory_(salesAll)) {
    ensureSalesSchema_(salesSheet);
    salesAll = readSheetValues_(salesSheet);
  }

  const productRows = productAll.length > 1 ? productAll.slice(1) : [];
  const stockInRows = stockInAll.length > 1 ? stockInAll.slice(1) : [];
  const salesRows = salesAll.length > 1 ? salesAll.slice(1) : [];
  const stockOutRows = stockOutAll.length > 1 ? stockOutAll.slice(1) : [];

  const verifiedInSumMap = {};
  const pendingInSumMap = {};

  for (let i = 0; i < stockInRows.length; i++) {
    const r = stockInRows[i];
    const pid = String(r[2] || '').trim();
    if (!pid) continue;
    const qty = Number(r[3]) || 0;
    const st = normalizeStockInStatus_(r[6]);
    if (st === 'verified') {
      verifiedInSumMap[pid] = (verifiedInSumMap[pid] || 0) + qty;
    } else {
      pendingInSumMap[pid] = (pendingInSumMap[pid] || 0) + qty;
    }
  }

  const salesSumMap = {};
  for (let i = 0; i < salesRows.length; i++) {
    const r = salesRows[i];
    const pid = String(r[2] || '').trim();
    if (!pid) continue;
    if (normalizeSaleStatus_(r[9]) === 'completed') {
      salesSumMap[pid] = (salesSumMap[pid] || 0) + (Number(r[3]) || 0);
    }
  }

  const stockOutSumMap = {};
  for (let i = 0; i < stockOutRows.length; i++) {
    const r = stockOutRows[i];
    const pid = String(r[2] || '').trim();
    if (pid) stockOutSumMap[pid] = (stockOutSumMap[pid] || 0) + (Number(r[3]) || 0);
  }

  const products = [];
  const productMap = {};

  for (let i = 0; i < productRows.length; i++) {
    const r = productRows[i];
    const productId = String(r[0] || '').trim();
    if (!productId) continue;

    const totalIn = verifiedInSumMap[productId] || 0;
    const pendingIn = pendingInSumMap[productId] || 0;
    const totalSold = salesSumMap[productId] || 0;
    const totalOut = stockOutSumMap[productId] || 0;
    const stock = totalIn - totalSold - totalOut;

    const item = {
      product_id: productId,
      name: String(r[1] || '').trim(),
      category: String(r[2] || 'ทั่วไป').trim() || 'ทั่วไป',
      price: Number(r[3]) || 0,
      status:
        String(r[4] || 'active').trim().toLowerCase() === 'inactive'
          ? 'inactive'
          : 'active',
      total_in: totalIn,
      pending_in: pendingIn,
      total_sold: totalSold,
      total_out: totalOut,
      stock: stock,
    };

    products.push(item);
    productMap[productId] = item;
  }

  const pendingStockIn = [];
  const recentStockIn = [];
  let totalStockInCount = 0;

  for (let i = stockInRows.length - 1; i >= 0; i--) {
    const r = stockInRows[i];
    const pid = String(r[2] || '').trim();
    if (!pid) continue;
    totalStockInCount++;

    const qty = Number(r[3]) || 0;
    const st = normalizeStockInStatus_(r[6]);
    const origQty =
      r[7] !== '' && r[7] !== null && r[7] !== undefined ? Number(r[7]) || qty : qty;
    const recId = String(r[11] || '').trim() || 'ROW_' + (i + 2);

    const recordObj = {
      record_id: recId,
      row_number: i + 2,
      date: formatSheetDate_(r[0]),
      time: formatSheetTime_(r[1]),
      product_id: pid,
      product_name: productMap[pid] ? productMap[pid].name : pid,
      category: productMap[pid] ? productMap[pid].category : '-',
      current_stock: productMap[pid] ? productMap[pid].stock : 0,
      qty: qty,
      original_qty: origQty,
      note: String(r[4] || ''),
      recorded_by: String(r[5] || '-'),
      status: st,
      verified_by: String(r[8] || ''),
      verified_at: formatSheetDateTime_(r[9]),
      verify_note: String(r[10] || ''),
    };

    if (st === 'pending') pendingStockIn.push(recordObj);
    if (recentStockIn.length < DEFAULT_PAGE_SIZE) recentStockIn.push(recordObj);
  }

  const recentStockOut = [];
  let totalStockOutCount = 0;
  for (let i = stockOutRows.length - 1; i >= 0; i--) {
    const r = stockOutRows[i];
    const pid = String(r[2] || '').trim();
    if (!pid) continue;
    totalStockOutCount++;

    if (recentStockOut.length < DEFAULT_PAGE_SIZE) {
      recentStockOut.push({
        date: formatSheetDate_(r[0]),
        time: formatSheetTime_(r[1]),
        product_id: pid,
        product_name: productMap[pid] ? productMap[pid].name : pid,
        category: productMap[pid] ? productMap[pid].category : '-',
        qty: Number(r[3]) || 0,
        reason: String(r[4] || '-'),
        note: String(r[5] || ''),
        recorded_by: String(r[6] || '-'),
      });
    }
  }

  const todayStr = Utilities.formatDate(new Date(), TIMEZONE, 'yyyy-MM-dd');
  const todaySales = [];
  let todaySalesAmount = 0;
  let todayDiscountAmount = 0;
  let todayItemsQty = 0;
  const billKeys = {};

  for (let i = salesRows.length - 1; i >= 0; i--) {
    const r = salesRows[i];
    const pid = String(r[2] || '').trim();
    if (!pid) continue;

    const rowDate = formatSheetDate_(r[0]);
    if (rowDate !== todayStr) continue;

    const rowTime = formatSheetTime_(r[1]);
    const qty = Number(r[3]) || 0;
    const unitPrice = Number(r[4]) || 0;
    const discount = Number(r[7]) || 0;
    const grossPrice = qty * unitPrice;
    const totalPrice =
      r[5] !== '' && r[5] !== null && r[5] !== undefined
        ? Number(r[5]) || 0
        : Math.max(0, grossPrice - discount);
    const seller = String(r[6] || '-');
    const billId = String(r[8] || '').trim() || buildFallbackBillId_(rowDate, rowTime, seller);
    const saleStatus = normalizeSaleStatus_(r[9]);
    const editedBy = String(r[10] || '').trim();
    const editedAt = formatSheetDateTime_(r[11]);

    if (saleStatus === 'completed') {
      todaySalesAmount += totalPrice;
      todayDiscountAmount += discount;
      todayItemsQty += qty;
      billKeys[billId] = true;
    }

    todaySales.push({
      bill_id: billId,
      status: saleStatus,
      edited_by: editedBy,
      edited_at: editedAt,
      date: rowDate,
      time: rowTime,
      product_id: pid,
      product_name: productMap[pid] ? productMap[pid].name : pid,
      category: productMap[pid] ? productMap[pid].category : '-',
      qty: qty,
      unit_price: unitPrice,
      gross_price: grossPrice,
      discount: discount,
      total_price: totalPrice,
      seller: seller,
    });
  }

  const lowStockCount = products.filter(
    (p) => p.status === 'active' && Number(p.stock) < 5
  ).length;

  return {
    success: true,
    today: todayStr,
    products: products,
    pendingStockIn: pendingStockIn,
    recentStockIn: recentStockIn,
    totalStockInCount: totalStockInCount,
    recentStockOut: recentStockOut,
    totalStockOutCount: totalStockOutCount,
    todaySales: todaySales,
    summary: {
      todaySalesAmount: todaySalesAmount,
      todayDiscountAmount: todayDiscountAmount,
      todayBillsCount: Object.keys(billKeys).length,
      todayRowsCount: todaySales.filter((s) => s.status === 'completed').length,
      todayItemsQty: todayItemsQty,
      totalProducts: products.length,
      lowStockCount: lowStockCount,
      pendingStockInCount: pendingStockIn.length,
    },
  };
}

/**
 * โหลดประวัติรับเข้าสต็อค (in) หรือตัดสต็อก (out) แบบแบ่งหน้าจาก Server (Server-side Pagination)
 * อ่านเฉพาะช่วงแถวของหน้านั้นเมื่อไม่มีคำค้นหา เพื่อรองรับข้อมูลหลายหมื่นแถวโดยไม่ช้า
 */
function handleGetStockHistory_(payload) {
  const historyType = String(payload.historyType || 'in').trim().toLowerCase();
  const page = Math.max(1, parseInt(payload.page, 10) || 1);
  const pageSize = Math.min(100, Math.max(5, parseInt(payload.pageSize, 10) || DEFAULT_PAGE_SIZE));
  const search = String(payload.search || '').trim().toLowerCase();

  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const productsSheet = getRequiredSheet_(SHEETS.PRODUCTS, ss);
  const prodAll = readSheetValues_(productsSheet);
  const productMap = {};

  for (let i = 1; i < prodAll.length; i++) {
    const pid = String(prodAll[i][0] || '').trim();
    if (pid) {
      productMap[pid] = {
        name: String(prodAll[i][1] || pid).trim(),
        category: String(prodAll[i][2] || 'ทั่วไป').trim() || 'ทั่วไป',
      };
    }
  }

  const targetSheet =
    historyType === 'out'
      ? ss.getSheetByName(SHEETS.STOCK_OUT) || ensureStockOutSheet_(ss)
      : getRequiredSheet_(SHEETS.STOCK_IN, ss);

  const lastRow = targetSheet.getLastRow();
  if (lastRow < 2) {
    return {
      success: true,
      items: [],
      page: 1,
      pageSize: pageSize,
      totalItems: 0,
      totalPages: 1,
    };
  }

  const numCols = historyType === 'out' ? 7 : 12;
  const totalDataRows = lastRow - 1;

  // Fast Slice Read: หากไม่ได้พิมพ์ค้นหา ให้อ่านเฉพาะช่วงแถวจากท้ายชีตตามหน้า (ไม่ดึงทั้งชีต!)
  if (!search) {
    const offsetFromEnd = (page - 1) * pageSize;
    const endRow = lastRow - offsetFromEnd;
    if (endRow < 2) {
      return {
        success: true,
        items: [],
        page: page,
        pageSize: pageSize,
        totalItems: totalDataRows,
        totalPages: Math.max(1, Math.ceil(totalDataRows / pageSize)),
      };
    }
    const startRow = Math.max(2, endRow - pageSize + 1);
    const sliceCount = endRow - startRow + 1;
    const sliceRows = targetSheet.getRange(startRow, 1, sliceCount, numCols).getValues();
    const items = [];

    for (let i = sliceRows.length - 1; i >= 0; i--) {
      const r = sliceRows[i];
      const pid = String(r[2] || '').trim();
      if (!pid) continue;
      items.push(formatStockHistoryRow_(r, historyType, productMap, startRow + i));
    }

    return {
      success: true,
      items: items,
      page: page,
      pageSize: pageSize,
      totalItems: totalDataRows,
      totalPages: Math.max(1, Math.ceil(totalDataRows / pageSize)),
    };
  }

  // กรณีมีคำค้นหา: กรองใน Memory แล้วแบ่งหน้าส่งกลับเฉพาะหน้านั้น
  const allRows = targetSheet.getRange(2, 1, totalDataRows, numCols).getValues();
  const matched = [];
  for (let i = allRows.length - 1; i >= 0; i--) {
    const r = allRows[i];
    const pid = String(r[2] || '').trim();
    if (!pid) continue;
    const item = formatStockHistoryRow_(r, historyType, productMap, i + 2);
    const haystack = [
      item.date,
      item.product_id,
      item.product_name,
      item.recorded_by,
      item.note,
      item.reason || '',
      item.verify_note || '',
    ]
      .join(' ')
      .toLowerCase();

    if (haystack.indexOf(search) !== -1) {
      matched.push(item);
    }
  }

  const totalItems = matched.length;
  const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
  const safePage = Math.min(page, totalPages);
  const startIdx = (safePage - 1) * pageSize;

  return {
    success: true,
    items: matched.slice(startIdx, startIdx + pageSize),
    page: safePage,
    pageSize: pageSize,
    totalItems: totalItems,
    totalPages: totalPages,
  };
}

function formatStockHistoryRow_(r, historyType, productMap, sheetRowNum) {
  const pid = String(r[2] || '').trim();
  const pInfo = productMap[pid] || { name: pid, category: '-' };

  if (historyType === 'out') {
    return {
      date: formatSheetDate_(r[0]),
      time: formatSheetTime_(r[1]),
      product_id: pid,
      product_name: pInfo.name,
      category: pInfo.category,
      qty: Number(r[3]) || 0,
      reason: String(r[4] || '-'),
      note: String(r[5] || ''),
      recorded_by: String(r[6] || '-'),
    };
  }

  const qty = Number(r[3]) || 0;
  const origQty =
    r[7] !== '' && r[7] !== null && r[7] !== undefined ? Number(r[7]) || qty : qty;

  return {
    record_id: String(r[11] || '').trim() || 'ROW_' + sheetRowNum,
    date: formatSheetDate_(r[0]),
    time: formatSheetTime_(r[1]),
    product_id: pid,
    product_name: pInfo.name,
    category: pInfo.category,
    qty: qty,
    original_qty: origQty,
    note: String(r[4] || ''),
    recorded_by: String(r[5] || '-'),
    status: normalizeStockInStatus_(r[6]),
    verified_by: String(r[8] || ''),
    verified_at: formatSheetDateTime_(r[9]),
    verify_note: String(r[10] || ''),
  };
}

function handleSaveProduct_(payload) {
  const productIdInput = String(payload.product_id || '').trim();
  const name = String(payload.name || '').trim();
  const category = String(payload.category || 'ทั่วไป').trim() || 'ทั่วไป';
  const price = Number(payload.price);
  const status =
    String(payload.status || 'active').trim().toLowerCase() === 'inactive'
      ? 'inactive'
      : 'active';

  if (!name) return { success: false, message: 'กรุณาระบุชื่อสินค้า' };
  if (isNaN(price) || price < 0) {
    return { success: false, message: 'ราคาสินค้าต้องเป็นตัวเลขตั้งแต่ 0 ขึ้นไป' };
  }

  const ss = SpreadsheetApp.getActiveSpreadsheet();
  ensureSchemasFast_(ss, false);
  const sheet = getRequiredSheet_(SHEETS.PRODUCTS, ss);
  const allRows = readSheetValues_(sheet);

  if (productIdInput) {
    for (let i = 1; i < allRows.length; i++) {
      if (String(allRows[i][0] || '').trim() === productIdInput) {
        sheet
          .getRange(i + 1, 1, 1, 5)
          .setValues([[productIdInput, name, category, price, status]]);
        return {
          success: true,
          message: 'อัปเดตข้อมูลสินค้า ' + productIdInput + ' เรียบร้อยแล้ว',
          product_id: productIdInput,
          initData: buildInitDataFromSheets_(ss, ['products']),
        };
      }
    }
    return { success: false, message: 'ไม่พบรหัสสินค้า ' + productIdInput + ' ในระบบ' };
  }

  let maxNum = 0;
  let insertRow = 2;
  for (let i = 1; i < allRows.length; i++) {
    const idStr = String(allRows[i][0] || '').trim();
    if (idStr) {
      insertRow = i + 2;
      const match = idStr.match(/^P(\d+)$/i);
      if (match) {
        const num = parseInt(match[1], 10);
        if (num > maxNum) maxNum = num;
      }
    }
  }

  const nextId = 'P' + Utilities.formatString('%03d', maxNum + 1);
  sheet.getRange(insertRow, 1, 1, 5).setValues([[nextId, name, category, price, status]]);

  return {
    success: true,
    message: 'เพิ่มสินค้าใหม่ ' + nextId + ' (' + name + ') เรียบร้อยแล้ว',
    product_id: nextId,
    initData: buildInitDataFromSheets_(ss, ['products']),
  };
}

function handleAddStockIn_(payload, authUser) {
  const note = String(payload.note || '').trim();
  const rawItems = Array.isArray(payload.items)
    ? payload.items
    : payload.product_id
    ? [{ product_id: payload.product_id, qty: payload.qty }]
    : [];

  if (rawItems.length === 0) {
    return {
      success: false,
      message: 'กรุณาเลือกสินค้าที่ต้องการรับเข้าสต็อคอย่างน้อย 1 รายการ',
    };
  }

  const ss = SpreadsheetApp.getActiveSpreadsheet();
  ensureSchemasFast_(ss, false);
  const productsSheet = getRequiredSheet_(SHEETS.PRODUCTS, ss);
  const prodAll = readSheetValues_(productsSheet);
  const productMap = {};

  for (let i = 1; i < prodAll.length; i++) {
    const pid = String(prodAll[i][0] || '').trim();
    if (pid) {
      productMap[pid] = String(prodAll[i][1] || pid).trim();
    }
  }

  const aggregatedQty = {};
  for (let i = 0; i < rawItems.length; i++) {
    const pid = String(rawItems[i].product_id || '').trim();
    const qty = Number(rawItems[i].qty);

    if (!pid || !productMap[pid]) {
      return { success: false, message: 'ไม่พบรหัสสินค้า ' + (pid || '(ว่าง)') + ' ในระบบ' };
    }
    if (!Number.isFinite(qty) || qty <= 0 || Math.floor(qty) !== qty) {
      return {
        success: false,
        message:
          'จำนวนรับเข้าของ "' + productMap[pid] + '" ต้องเป็นจำนวนเต็มบวก (มากกว่า 0)',
      };
    }
    aggregatedQty[pid] = (aggregatedQty[pid] || 0) + qty;
  }

  const stockInSheet = getRequiredSheet_(SHEETS.STOCK_IN, ss);
  const now = new Date();
  const dateStr = Utilities.formatDate(now, TIMEZONE, 'yyyy-MM-dd');
  const timeStr = Utilities.formatDate(now, TIMEZONE, 'HH:mm:ss');
  const recordedBy = authUser.name || authUser.username;

  const pids = Object.keys(aggregatedQty);
  const rowsToInsert = [];
  let totalUnits = 0;

  pids.forEach((pid) => {
    const q = aggregatedQty[pid];
    totalUnits += q;
    rowsToInsert.push([
      "'" + dateStr,
      "'" + timeStr,
      pid,
      q,
      note,
      recordedBy,
      'pending',
      q,
      '',
      '',
      '',
      Utilities.getUuid(),
    ]);
  });

  const startRow = stockInSheet.getLastRow() + 1;
  stockInSheet.getRange(startRow, 1, rowsToInsert.length, 12).setValues(rowsToInsert);

  return {
    success: true,
    message:
      'บันทึกรับเข้าสต็อค ' +
      rowsToInsert.length +
      ' รายการ (รวม ' +
      totalUnits.toLocaleString('th-TH') +
      ' ชิ้น) เรียบร้อยแล้ว รอผู้ขายตรวจสอบยืนยัน',
    initData: buildInitDataFromSheets_(ss, ['stock_in']),
  };
}

function handleVerifyStockIn_(payload, authUser) {
  const recordId = String(payload.record_id || '').trim();
  const newQty = Number(payload.qty);
  const verifyNote = String(payload.verify_note || '').trim();

  if (!recordId) return { success: false, message: 'ไม่พบรหัสรายการรับสต็อคที่ต้องการยืนยัน' };
  if (!Number.isFinite(newQty) || newQty <= 0 || Math.floor(newQty) !== newQty) {
    return { success: false, message: 'จำนวนที่ตรวจรับต้องเป็นจำนวนเต็มมากกว่า 0' };
  }

  const ss = SpreadsheetApp.getActiveSpreadsheet();
  ensureSchemasFast_(ss, false);
  const stockInSheet = getRequiredSheet_(SHEETS.STOCK_IN, ss);

  const found = findStockInRowById_(stockInSheet, recordId);
  if (!found) {
    return {
      success: false,
      message: 'ไม่พบรายการรับสต็อคนี้ (อาจถูกลบหรือดำเนินการไปแล้ว)',
    };
  }

  const { rowIndex, rowValues } = found;
  if (normalizeStockInStatus_(rowValues[6]) !== 'pending') {
    return { success: false, message: 'รายการนี้ได้รับการตรวจสอบยืนยันไปแล้ว' };
  }

  const originalQty =
    rowValues[7] !== '' && rowValues[7] !== null && rowValues[7] !== undefined
      ? Number(rowValues[7]) || Number(rowValues[3]) || 0
      : Number(rowValues[3]) || 0;

  if (newQty !== originalQty && !verifyNote) {
    return {
      success: false,
      message:
        'กรุณาระบุหมายเหตุการปรับจำนวน (ยอดเดิม ' +
        originalQty +
        ' ชิ้น ปรับเป็น ' +
        newQty +
        ' ชิ้น)',
    };
  }

  const verifiedBy = authUser.name || authUser.username;
  const verifiedAt = Utilities.formatDate(new Date(), TIMEZONE, 'yyyy-MM-dd HH:mm:ss');

  stockInSheet
    .getRange(rowIndex, 4, 1, 9)
    .setValues([
      [
        newQty,
        rowValues[4] || '',
        rowValues[5] || '',
        'verified',
        originalQty,
        verifiedBy,
        "'" + verifiedAt,
        verifyNote,
        recordId,
      ],
    ]);

  const adjustedMsg =
    newQty !== originalQty
      ? ' (ปรับจำนวนจาก ' + originalQty + ' เป็น ' + newQty + ' ชิ้น)'
      : ' จำนวน ' + newQty + ' ชิ้น';

  return {
    success: true,
    message: 'ยืนยันรับสินค้าเข้าสต็อคเรียบร้อยแล้ว' + adjustedMsg,
    initData: buildInitDataFromSheets_(ss, ['stock_in']),
  };
}

function handleDeleteStockIn_(payload) {
  const recordId = String(payload.record_id || '').trim();
  if (!recordId) return { success: false, message: 'ไม่พบรหัสรายการรับสต็อคที่ต้องการลบ' };

  const ss = SpreadsheetApp.getActiveSpreadsheet();
  ensureSchemasFast_(ss, false);
  const stockInSheet = getRequiredSheet_(SHEETS.STOCK_IN, ss);

  const found = findStockInRowById_(stockInSheet, recordId);
  if (!found) {
    return { success: false, message: 'ไม่พบรายการรับสต็อคนี้ (อาจถูกลบไปแล้ว)' };
  }

  if (normalizeStockInStatus_(found.rowValues[6]) !== 'pending') {
    return { success: false, message: 'ไม่สามารถลบรายการที่ยืนยันรับเข้าสต็อคไปแล้วได้' };
  }

  stockInSheet.deleteRow(found.rowIndex);

  return {
    success: true,
    message: 'ลบรายการรอตรวจรับสต็อคเรียบร้อยแล้ว',
    initData: buildInitDataFromSheets_(ss, ['stock_in']),
  };
}

function handleAddStockOut_(payload, authUser) {
  const reason = String(payload.reason || '').trim();
  const note = String(payload.note || '').trim();
  const rawItems = Array.isArray(payload.items)
    ? payload.items
    : payload.product_id
    ? [{ product_id: payload.product_id, qty: payload.qty }]
    : [];

  if (rawItems.length === 0) {
    return {
      success: false,
      message: 'กรุณาเลือกสินค้าที่ต้องการตัดสต็อกอย่างน้อย 1 รายการ',
    };
  }
  if (!reason) return { success: false, message: 'กรุณาเลือกสาเหตุการตัดสต็อก' };
  if (!note) return { success: false, message: 'กรุณาระบุรายละเอียด/หมายเหตุการตัดสต็อก' };

  const ss = SpreadsheetApp.getActiveSpreadsheet();
  ensureSchemasFast_(ss, false);
  const productsSheet = getRequiredSheet_(SHEETS.PRODUCTS, ss);
  const stockInSheet = getRequiredSheet_(SHEETS.STOCK_IN, ss);
  const salesSheet = getRequiredSheet_(SHEETS.SALES, ss);
  const stockOutSheet = ss.getSheetByName(SHEETS.STOCK_OUT) || ensureStockOutSheet_(ss);

  const prodAll = readSheetValues_(productsSheet);
  const productMap = {};
  for (let i = 1; i < prodAll.length; i++) {
    const pid = String(prodAll[i][0] || '').trim();
    if (pid) {
      productMap[pid] = String(prodAll[i][1] || pid).trim();
    }
  }

  const aggregatedQty = {};
  for (let i = 0; i < rawItems.length; i++) {
    const pid = String(rawItems[i].product_id || '').trim();
    const qty = Number(rawItems[i].qty);

    if (!pid || !productMap[pid]) {
      return { success: false, message: 'ไม่พบรหัสสินค้า ' + (pid || '(ว่าง)') + ' ในระบบ' };
    }
    if (!Number.isFinite(qty) || qty <= 0 || Math.floor(qty) !== qty) {
      return {
        success: false,
        message: 'จำนวนที่ตัดของ "' + productMap[pid] + '" ต้องเป็นจำนวนเต็มมากกว่า 0',
      };
    }
    aggregatedQty[pid] = (aggregatedQty[pid] || 0) + qty;
  }

  const stockMap = computeAvailableStockMap_(stockInSheet, salesSheet, stockOutSheet);
  const pids = Object.keys(aggregatedQty);

  for (let i = 0; i < pids.length; i++) {
    const pid = pids[i];
    const reqQty = aggregatedQty[pid];
    const availableStock = stockMap[pid] || 0;
    if (reqQty > availableStock) {
      return {
        success: false,
        message:
          'ไม่สามารถตัดสต็อกเกินจำนวนคงเหลือได้ ("' +
          productMap[pid] +
          '" คงเหลือ ' +
          availableStock +
          ' ชิ้น แต่เลือกตัด ' +
          reqQty +
          ' ชิ้น)',
      };
    }
  }

  const now = new Date();
  const dateStr = Utilities.formatDate(now, TIMEZONE, 'yyyy-MM-dd');
  const timeStr = Utilities.formatDate(now, TIMEZONE, 'HH:mm:ss');
  const recordedBy = authUser.name || authUser.username;

  const rowsToInsert = [];
  let totalUnits = 0;

  pids.forEach((pid) => {
    const q = aggregatedQty[pid];
    totalUnits += q;
    rowsToInsert.push(["'" + dateStr, "'" + timeStr, pid, q, reason, note, recordedBy]);
  });

  const startRow = stockOutSheet.getLastRow() + 1;
  stockOutSheet.getRange(startRow, 1, rowsToInsert.length, 7).setValues(rowsToInsert);

  return {
    success: true,
    message:
      'ตัดสต็อกสำเร็จ ' +
      rowsToInsert.length +
      ' รายการ (รวม ' +
      totalUnits.toLocaleString('th-TH') +
      ' ชิ้น)',
    initData: buildInitDataFromSheets_(ss, ['stock_out']),
  };
}

/**
 * บันทึกการขายสินค้าพร้อมสร้างเลขที่บิล (bill_id เช่น B20261223-001)
 */
function handleSaveSale_(payload, authUser) {
  const items = Array.isArray(payload.items) ? payload.items : [];
  if (items.length === 0) return { success: false, message: 'ไม่มีรายการสินค้าในตะกร้า' };

  const ss = SpreadsheetApp.getActiveSpreadsheet();
  ensureSchemasFast_(ss, false);
  const productsSheet = getRequiredSheet_(SHEETS.PRODUCTS, ss);
  const stockInSheet = getRequiredSheet_(SHEETS.STOCK_IN, ss);
  const salesSheet = getRequiredSheet_(SHEETS.SALES, ss);
  const stockOutSheet = ss.getSheetByName(SHEETS.STOCK_OUT) || ensureStockOutSheet_(ss);

  const salesAll = readSheetValues_(salesSheet);
  const stockMap = computeAvailableStockMapFromValues_(
    readSheetValues_(stockInSheet),
    salesAll,
    readSheetValues_(stockOutSheet)
  );

  const productInfoMap = {};
  const prodAll = readSheetValues_(productsSheet);
  for (let i = 1; i < prodAll.length; i++) {
    const r = prodAll[i];
    const pid = String(r[0] || '').trim();
    if (!pid) continue;
    productInfoMap[pid] = {
      product_id: pid,
      name: String(r[1] || '').trim(),
      price: Number(r[3]) || 0,
      status: String(r[4] || 'active').trim().toLowerCase(),
      availableStock: stockMap[pid] || 0,
    };
  }

  const aggregatedQty = {};
  const aggregatedDiscount = {};
  for (let i = 0; i < items.length; i++) {
    const pid = String(items[i].product_id || '').trim();
    const qty = Number(items[i].qty);
    const rawDiscount =
      items[i].discount !== undefined && items[i].discount !== ''
        ? Number(items[i].discount)
        : 0;

    if (!pid || !productInfoMap[pid]) {
      return { success: false, message: 'ไม่พบรหัสสินค้า ' + (pid || '(ว่าง)') + ' ในระบบ' };
    }
    if (!Number.isFinite(qty) || qty <= 0 || Math.floor(qty) !== qty) {
      return {
        success: false,
        message: 'จำนวนขายของ "' + productInfoMap[pid].name + '" ต้องเป็นจำนวนเต็มมากกว่า 0',
      };
    }
    if (!Number.isFinite(rawDiscount) || rawDiscount < 0) {
      return {
        success: false,
        message: 'ส่วนลดของ "' + productInfoMap[pid].name + '" ต้องเป็นตัวเลขตั้งแต่ 0 ขึ้นไป',
      };
    }
    if (productInfoMap[pid].status !== 'active') {
      return {
        success: false,
        message: 'สินค้า "' + productInfoMap[pid].name + '" ปิดการขายชั่วคราว (inactive)',
      };
    }
    aggregatedQty[pid] = (aggregatedQty[pid] || 0) + qty;
    aggregatedDiscount[pid] = (aggregatedDiscount[pid] || 0) + rawDiscount;
  }

  const pids = Object.keys(aggregatedQty);
  for (let i = 0; i < pids.length; i++) {
    const pid = pids[i];
    const reqQty = aggregatedQty[pid];
    const reqDisc = aggregatedDiscount[pid] || 0;
    const prod = productInfoMap[pid];
    if (reqQty > prod.availableStock) {
      return {
        success: false,
        message:
          'สต็อกพร้อมขายของ "' +
          prod.name +
          '" ไม่เพียงพอ (คงเหลือ ' +
          prod.availableStock +
          ' ชิ้น แต่ต้องการขาย ' +
          reqQty +
          ' ชิ้น)',
      };
    }
    const grossLine = reqQty * prod.price;
    if (reqDisc > grossLine) {
      return {
        success: false,
        message:
          'ส่วนลดของ "' +
          prod.name +
          '" (' +
          reqDisc +
          ' บาท) เกินราคารวมของสินค้า (' +
          grossLine +
          ' บาท)',
      };
    }
  }

  const now = new Date();
  const dateStr = Utilities.formatDate(now, TIMEZONE, 'yyyy-MM-dd');
  const timeStr = Utilities.formatDate(now, TIMEZONE, 'HH:mm:ss');
  const seller = authUser.name || authUser.username;
  const billId = generateNextBillId_(salesAll, dateStr);

  const rowsToInsert = [];
  let grandTotal = 0;
  let totalDiscount = 0;

  pids.forEach((pid) => {
    const qty = aggregatedQty[pid];
    const unitPrice = productInfoMap[pid].price;
    const discount = Math.round((aggregatedDiscount[pid] || 0) * 100) / 100;
    const totalPrice = Math.max(0, Math.round((qty * unitPrice - discount) * 100) / 100);
    grandTotal += totalPrice;
    totalDiscount += discount;
    rowsToInsert.push([
      "'" + dateStr,
      "'" + timeStr,
      pid,
      qty,
      unitPrice,
      totalPrice,
      seller,
      discount,
      billId,
      'completed',
      '',
      '',
    ]);
  });

  const startRow = salesSheet.getLastRow() + 1;
  salesSheet.getRange(startRow, 1, rowsToInsert.length, 12).setValues(rowsToInsert);

  const discNote =
    totalDiscount > 0 ? ' (หักส่วนลด ' + totalDiscount.toLocaleString('th-TH') + ' บาท)' : '';

  return {
    success: true,
    message:
      'บันทึกบิล ' +
      billId +
      ' สำเร็จ ยอดสุทธิ ' +
      grandTotal.toLocaleString('th-TH') +
      ' บาท' +
      discNote,
    saleSummary: {
      bill_id: billId,
      date: dateStr,
      time: timeStr,
      totalAmount: grandTotal,
      totalDiscount: totalDiscount,
      itemCount: rowsToInsert.length,
      seller: seller,
    },
    initData: buildInitDataFromSheets_(ss, ['sales']),
  };
}

/**
 * ดึงรายการบิลขายทั้งหมดแบบแบ่งหน้าจาก Server (Server-side Pagination)
 */
function handleGetSalesBills_(payload) {
  const startDate = String(payload.startDate || '').trim();
  const endDate = String(payload.endDate || '').trim();
  const search = String(payload.search || '').trim().toLowerCase();
  const statusFilter = String(payload.statusFilter || 'ALL').trim();
  const page = Math.max(1, parseInt(payload.page, 10) || 1);
  const pageSize = Math.min(100, Math.max(5, parseInt(payload.pageSize, 10) || DEFAULT_PAGE_SIZE));

  const ss = SpreadsheetApp.getActiveSpreadsheet();
  ensureSchemasFast_(ss, false);
  const productsSheet = getRequiredSheet_(SHEETS.PRODUCTS, ss);
  const salesSheet = getRequiredSheet_(SHEETS.SALES, ss);

  let salesAll = readSheetValues_(salesSheet);
  if (needsSalesMigrationInMemory_(salesAll)) {
    ensureSalesSchema_(salesSheet);
    salesAll = readSheetValues_(salesSheet);
  }

  const productMap = buildProductLookupMap_(productsSheet);
  const allBills = groupSalesIntoBills_(salesAll, productMap);

  const filteredBills = [];
  let completedCount = 0;
  let cancelledCount = 0;
  let totalRevenue = 0;
  let totalDiscount = 0;

  for (let i = 0; i < allBills.length; i++) {
    const b = allBills[i];
    if (startDate && b.date < startDate) continue;
    if (endDate && b.date > endDate) continue;

    if (statusFilter === 'completed' && b.status !== 'completed') continue;
    if (statusFilter === 'cancelled' && b.status !== 'cancelled') continue;
    if (statusFilter === 'edited' && (!b.edited_by || b.status === 'cancelled')) continue;

    if (search) {
      const itemNames = b.items.map((it) => it.product_name + ' ' + it.product_id).join(' ');
      const haystack = (
        b.bill_id +
        ' ' +
        b.seller +
        ' ' +
        b.edited_by +
        ' ' +
        b.date +
        ' ' +
        itemNames
      ).toLowerCase();
      if (haystack.indexOf(search) === -1) continue;
    }

    if (b.status === 'completed') {
      completedCount++;
      totalRevenue += b.net_amount;
      totalDiscount += b.total_discount;
    } else {
      cancelledCount++;
    }

    filteredBills.push(b);
  }

  const totalItems = filteredBills.length;
  const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
  const safePage = Math.min(page, totalPages);
  const startIdx = (safePage - 1) * pageSize;

  return {
    success: true,
    bills: filteredBills.slice(startIdx, startIdx + pageSize),
    page: safePage,
    pageSize: pageSize,
    totalItems: totalItems,
    totalPages: totalPages,
    summary: {
      totalBills: totalItems,
      completedBills: completedCount,
      cancelledBills: cancelledCount,
      totalRevenue: totalRevenue,
      totalDiscount: totalDiscount,
    },
  };
}

/**
 * ดึงรายละเอียดบิลรายใบตาม bill_id
 */
function handleGetBillDetail_(payload) {
  const billId = String(payload.bill_id || '').trim();
  if (!billId) {
    return { success: false, message: 'กรุณาระบุเลขที่บิล' };
  }

  const ss = SpreadsheetApp.getActiveSpreadsheet();
  ensureSchemasFast_(ss, false);
  const productsSheet = getRequiredSheet_(SHEETS.PRODUCTS, ss);
  const salesSheet = getRequiredSheet_(SHEETS.SALES, ss);

  let salesAll = readSheetValues_(salesSheet);
  if (needsSalesMigrationInMemory_(salesAll)) {
    ensureSalesSchema_(salesSheet);
    salesAll = readSheetValues_(salesSheet);
  }

  const productMap = buildProductLookupMap_(productsSheet);
  const allBills = groupSalesIntoBills_(salesAll, productMap);
  const found = allBills.find((b) => b.bill_id === billId);

  if (!found) {
    return { success: false, message: 'ไม่พบข้อมูลบิลเลขที่ ' + billId };
  }

  return {
    success: true,
    bill: found,
  };
}

/**
 * Admin แก้ไขรายการสินค้า/จำนวน/ส่วนลดในบิล พร้อมปรับคืน-ตัดสต็อกตามส่วนต่าง และบันทึกชื่อผู้แก้ไข
 */
function handleUpdateSaleBill_(payload, authUser) {
  const billId = String(payload.bill_id || '').trim();
  const newItems = Array.isArray(payload.items) ? payload.items : [];

  if (!billId) return { success: false, message: 'กรุณาระบุเลขที่บิลที่ต้องการแก้ไข' };
  if (newItems.length === 0) {
    return {
      success: false,
      message: 'บิลต้องมีสินค้าอย่างน้อย 1 รายการ (หากต้องการยกเลิกทั้งบิล ให้กดปุ่มยกเลิกบิล)',
    };
  }

  const ss = SpreadsheetApp.getActiveSpreadsheet();
  ensureSchemasFast_(ss, false);
  const productsSheet = getRequiredSheet_(SHEETS.PRODUCTS, ss);
  const stockInSheet = getRequiredSheet_(SHEETS.STOCK_IN, ss);
  const salesSheet = getRequiredSheet_(SHEETS.SALES, ss);
  const stockOutSheet = ss.getSheetByName(SHEETS.STOCK_OUT) || ensureStockOutSheet_(ss);

  let salesAll = readSheetValues_(salesSheet);
  if (needsSalesMigrationInMemory_(salesAll)) {
    ensureSalesSchema_(salesSheet);
    salesAll = readSheetValues_(salesSheet);
  }

  const billRowIndices = [];
  const oldQtyByPid = {};
  const oldUnitPriceByPid = {};
  let origDate = '';
  let origTime = '';
  let origSeller = '';
  let billStatus = 'completed';

  for (let i = 1; i < salesAll.length; i++) {
    const r = salesAll[i];
    const pid = String(r[2] || '').trim();
    if (!pid) continue;
    const rDate = formatSheetDate_(r[0]);
    const rTime = formatSheetTime_(r[1]);
    const rSeller = String(r[6] || '-');
    const rBillId = String(r[8] || '').trim() || buildFallbackBillId_(rDate, rTime, rSeller);

    if (rBillId === billId) {
      billRowIndices.push(i + 1); // 1-based sheet row
      origDate = rDate;
      origTime = rTime;
      origSeller = rSeller;
      billStatus = normalizeSaleStatus_(r[9]);
      oldQtyByPid[pid] = (oldQtyByPid[pid] || 0) + (Number(r[3]) || 0);
      oldUnitPriceByPid[pid] = Number(r[4]) || 0;
    }
  }

  if (billRowIndices.length === 0) {
    return { success: false, message: 'ไม่พบบิลเลขที่ ' + billId + ' ในระบบ' };
  }
  if (billStatus === 'cancelled') {
    return { success: false, message: 'ไม่สามารถแก้ไขบิลที่ถูกยกเลิกไปแล้วได้' };
  }

  const stockMap = computeAvailableStockMapFromValues_(
    readSheetValues_(stockInSheet),
    salesAll,
    readSheetValues_(stockOutSheet)
  );

  const productInfoMap = {};
  const prodAll = readSheetValues_(productsSheet);
  for (let i = 1; i < prodAll.length; i++) {
    const r = prodAll[i];
    const pid = String(r[0] || '').trim();
    if (!pid) continue;
    productInfoMap[pid] = {
      product_id: pid,
      name: String(r[1] || '').trim(),
      price: Number(r[3]) || 0,
      status: String(r[4] || 'active').trim().toLowerCase(),
      // สต็อกที่ใช้ได้สำหรับการแก้บิลนี้ = สต็อกคงเหลือปัจจุบัน + จำนวนเดิมที่บิลนี้เคยตัดไว้
      maxEditableStock: (stockMap[pid] || 0) + (oldQtyByPid[pid] || 0),
    };
  }

  const aggregatedQty = {};
  const aggregatedDiscount = {};

  for (let i = 0; i < newItems.length; i++) {
    const pid = String(newItems[i].product_id || '').trim();
    const qty = Number(newItems[i].qty);
    const rawDiscount =
      newItems[i].discount !== undefined && newItems[i].discount !== ''
        ? Number(newItems[i].discount)
        : 0;

    if (!pid || !productInfoMap[pid]) {
      return { success: false, message: 'ไม่พบรหัสสินค้า ' + (pid || '(ว่าง)') + ' ในระบบ' };
    }
    if (!Number.isFinite(qty) || qty <= 0 || Math.floor(qty) !== qty) {
      return {
        success: false,
        message: 'จำนวนของ "' + productInfoMap[pid].name + '" ต้องเป็นจำนวนเต็มมากกว่า 0',
      };
    }
    if (!Number.isFinite(rawDiscount) || rawDiscount < 0) {
      return {
        success: false,
        message: 'ส่วนลดของ "' + productInfoMap[pid].name + '" ต้องไม่ติดลบ',
      };
    }
    // หากเพิ่มสินค้าตัวใหม่ที่ไม่ได้อยู่ในบิลเดิม ต้องเป็นสินค้าที่ active
    if (!oldQtyByPid[pid] && productInfoMap[pid].status !== 'active') {
      return {
        success: false,
        message: 'สินค้า "' + productInfoMap[pid].name + '" ปิดการขายอยู่ ไม่สามารถเพิ่มเข้าบิลได้',
      };
    }

    aggregatedQty[pid] = (aggregatedQty[pid] || 0) + qty;
    aggregatedDiscount[pid] = (aggregatedDiscount[pid] || 0) + rawDiscount;
  }

  const pids = Object.keys(aggregatedQty);
  for (let i = 0; i < pids.length; i++) {
    const pid = pids[i];
    const reqQty = aggregatedQty[pid];
    const reqDisc = aggregatedDiscount[pid] || 0;
    const prod = productInfoMap[pid];

    if (reqQty > prod.maxEditableStock) {
      return {
        success: false,
        message:
          'สต็อกของ "' +
          prod.name +
          '" ไม่เพียงพอสำหรับการแก้ไข (แก้ไขได้สูงสุด ' +
          prod.maxEditableStock +
          ' ชิ้น)',
      };
    }

    // ใช้ราคาต่อหน่วยเดิมตอนที่ขายหากเป็นสินค้าเดิมในบิล หรือราคาปัจจุบันหากเพิ่งเพิ่มเข้าบิล
    const effectiveUnitPrice =
      oldUnitPriceByPid[pid] !== undefined ? oldUnitPriceByPid[pid] : prod.price;
    const grossLine = reqQty * effectiveUnitPrice;
    if (reqDisc > grossLine) {
      return {
        success: false,
        message:
          'ส่วนลดของ "' +
          prod.name +
          '" (' +
          reqDisc +
          ' บาท) เกินราคารวมของสินค้า (' +
          grossLine +
          ' บาท)',
      };
    }
  }

  const editedBy = authUser.name || authUser.username;
  const editedAt = Utilities.formatDate(new Date(), TIMEZONE, 'yyyy-MM-dd HH:mm:ss');

  const updatedRows = [];
  pids.forEach((pid) => {
    const qty = aggregatedQty[pid];
    const unitPrice =
      oldUnitPriceByPid[pid] !== undefined
        ? oldUnitPriceByPid[pid]
        : productInfoMap[pid].price;
    const discount = Math.round((aggregatedDiscount[pid] || 0) * 100) / 100;
    const totalPrice = Math.max(0, Math.round((qty * unitPrice - discount) * 100) / 100);

    updatedRows.push([
      "'" + origDate,
      "'" + origTime,
      pid,
      qty,
      unitPrice,
      totalPrice,
      origSeller,
      discount,
      billId,
      'completed',
      editedBy,
      "'" + editedAt,
    ]);
  });

  // เขียนทับแถวเดิมอย่างรวดเร็วโดยรักษาตำแหน่งลำดับเวลาของบิลในชีต
  const minRow = billRowIndices[0];
  const maxRow = billRowIndices[billRowIndices.length - 1];
  const isContiguous = maxRow - minRow + 1 === billRowIndices.length;

  if (isContiguous) {
    const oldCount = billRowIndices.length;
    const newCount = updatedRows.length;
    if (newCount > oldCount) {
      salesSheet.insertRowsAfter(maxRow, newCount - oldCount);
    } else if (newCount < oldCount) {
      salesSheet.deleteRows(minRow + newCount, oldCount - newCount);
    }
    salesSheet.getRange(minRow, 1, newCount, 12).setValues(updatedRows);
  } else {
    for (let i = billRowIndices.length - 1; i >= 0; i--) {
      salesSheet.deleteRow(billRowIndices[i]);
    }
    const appendStart = salesSheet.getLastRow() + 1;
    salesSheet.getRange(appendStart, 1, updatedRows.length, 12).setValues(updatedRows);
  }

  const freshSalesAll = salesSheet.getDataRange().getValues();
  const productLookup = buildProductLookupMap_(productsSheet);
  const updatedBill = groupSalesIntoBills_(freshSalesAll, productLookup).find(
    (b) => b.bill_id === billId
  );

  return {
    success: true,
    message: 'แก้ไขบิล ' + billId + ' เรียบร้อยแล้ว (บันทึกผู้แก้ไข: ' + editedBy + ')',
    bill: updatedBill || null,
    initData: buildInitDataFromSheets_(ss, ['sales']),
  };
}

/**
 * Admin ยกเลิกบิลขาย (คืนสต็อกอัตโนมัติ และบันทึกชื่อผู้ยกเลิกไว้เป็นหลักฐาน)
 */
function handleCancelSaleBill_(payload, authUser) {
  const billId = String(payload.bill_id || '').trim();
  if (!billId) return { success: false, message: 'กรุณาระบุเลขที่บิลที่ต้องการยกเลิก' };

  const ss = SpreadsheetApp.getActiveSpreadsheet();
  ensureSchemasFast_(ss, false);
  const productsSheet = getRequiredSheet_(SHEETS.PRODUCTS, ss);
  const salesSheet = getRequiredSheet_(SHEETS.SALES, ss);

  let salesAll = readSheetValues_(salesSheet);
  if (needsSalesMigrationInMemory_(salesAll)) {
    ensureSalesSchema_(salesSheet);
    salesAll = readSheetValues_(salesSheet);
  }

  const targetRows = [];
  let billStatus = 'completed';

  for (let i = 1; i < salesAll.length; i++) {
    const r = salesAll[i];
    const pid = String(r[2] || '').trim();
    if (!pid) continue;
    const rDate = formatSheetDate_(r[0]);
    const rTime = formatSheetTime_(r[1]);
    const rSeller = String(r[6] || '-');
    const rBillId = String(r[8] || '').trim() || buildFallbackBillId_(rDate, rTime, rSeller);

    if (rBillId === billId) {
      targetRows.push(i + 1);
      billStatus = normalizeSaleStatus_(r[9]);
    }
  }

  if (targetRows.length === 0) {
    return { success: false, message: 'ไม่พบบิลเลขที่ ' + billId };
  }
  if (billStatus === 'cancelled') {
    return { success: false, message: 'บิลนี้ถูกยกเลิกไปแล้ว' };
  }

  const editedBy = authUser.name || authUser.username;
  const editedAt = Utilities.formatDate(new Date(), TIMEZONE, 'yyyy-MM-dd HH:mm:ss');

  targetRows.forEach((rowNum) => {
    salesSheet
      .getRange(rowNum, 9, 1, 4)
      .setValues([[billId, 'cancelled', editedBy, "'" + editedAt]]);
  });

  const freshSalesAll = salesSheet.getDataRange().getValues();
  const productLookup = buildProductLookupMap_(productsSheet);
  const updatedBill = groupSalesIntoBills_(freshSalesAll, productLookup).find(
    (b) => b.bill_id === billId
  );

  return {
    success: true,
    message: 'ยกเลิกบิล ' + billId + ' และคืนสต็อกสินค้าเรียบร้อยแล้ว',
    bill: updatedBill || null,
    initData: buildInitDataFromSheets_(ss, ['sales']),
  };
}

/**
 * รายงานการขายตามช่วงวันที่ (รองรับทั้งโหลดทีละหน้า Server Pagination และดึงทั้งหมดเพื่อ Export CSV)
 */
function handleGetSalesReport_(payload) {
  const todayStr = Utilities.formatDate(new Date(), TIMEZONE, 'yyyy-MM-dd');
  const startDate = String(payload.startDate || todayStr).trim();
  const endDate = String(payload.endDate || todayStr).trim();
  const exportAll = Boolean(payload.exportAll);
  const page = Math.max(1, parseInt(payload.page, 10) || 1);
  const pageSize = Math.min(100, Math.max(5, parseInt(payload.pageSize, 10) || DEFAULT_PAGE_SIZE));

  const ss = SpreadsheetApp.getActiveSpreadsheet();
  ensureSchemasFast_(ss, false);
  const productsSheet = getRequiredSheet_(SHEETS.PRODUCTS, ss);
  const salesSheet = getRequiredSheet_(SHEETS.SALES, ss);

  let salesAll = readSheetValues_(salesSheet);
  if (needsSalesMigrationInMemory_(salesAll)) {
    ensureSalesSchema_(salesSheet);
    salesAll = readSheetValues_(salesSheet);
  }

  const productMap = buildProductLookupMap_(productsSheet);
  const records = [];
  let totalRevenue = 0;
  let totalDiscount = 0;
  let totalGross = 0;
  let totalQty = 0;
  const billKeys = {};

  for (let i = salesAll.length - 1; i >= 1; i--) {
    const r = salesAll[i];
    const pid = String(r[2] || '').trim();
    if (!pid) continue;

    const rowDate = formatSheetDate_(r[0]);
    if (!rowDate || rowDate < startDate || rowDate > endDate) continue;

    const rowTime = formatSheetTime_(r[1]);
    const qty = Number(r[3]) || 0;
    const unitPrice = Number(r[4]) || 0;
    const discount = Number(r[7]) || 0;
    const grossPrice = qty * unitPrice;
    const totalPrice =
      r[5] !== '' && r[5] !== null && r[5] !== undefined
        ? Number(r[5]) || 0
        : Math.max(0, grossPrice - discount);
    const seller = String(r[6] || '-');
    const billId = String(r[8] || '').trim() || buildFallbackBillId_(rowDate, rowTime, seller);
    const saleStatus = normalizeSaleStatus_(r[9]);
    const editedBy = String(r[10] || '').trim();
    const editedAt = formatSheetDateTime_(r[11]);

    if (saleStatus === 'completed') {
      totalRevenue += totalPrice;
      totalDiscount += discount;
      totalGross += grossPrice;
      totalQty += qty;
      billKeys[billId] = true;
    }

    records.push({
      bill_id: billId,
      status: saleStatus,
      edited_by: editedBy,
      edited_at: editedAt,
      date: rowDate,
      time: rowTime,
      product_id: pid,
      product_name: productMap[pid] ? productMap[pid].name : pid,
      category: productMap[pid] ? productMap[pid].category : '-',
      qty: qty,
      unit_price: unitPrice,
      gross_price: grossPrice,
      discount: discount,
      total_price: totalPrice,
      seller: seller,
    });
  }

  const totalItems = records.length;
  const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
  const safePage = Math.min(page, totalPages);
  const startIdx = (safePage - 1) * pageSize;

  return {
    success: true,
    startDate: startDate,
    endDate: endDate,
    sales: exportAll ? records : records.slice(startIdx, startIdx + pageSize),
    page: exportAll ? 1 : safePage,
    pageSize: exportAll ? totalItems : pageSize,
    totalItems: totalItems,
    totalPages: exportAll ? 1 : totalPages,
    summary: {
      totalRevenue: totalRevenue,
      totalDiscount: totalDiscount,
      totalGross: totalGross,
      totalQty: totalQty,
      totalBills: Object.keys(billKeys).length,
      totalRows: totalItems,
    },
  };
}

/* ============================================================================
 * Bill Grouping, Fast Schema Caching & Helpers
 * ========================================================================== */

function buildProductLookupMap_(productsSheet) {
  const productMap = {};
  const prodAll = readSheetValues_(productsSheet);
  for (let i = 1; i < prodAll.length; i++) {
    const r = prodAll[i];
    const pid = String(r[0] || '').trim();
    if (!pid) continue;
    productMap[pid] = {
      name: String(r[1] || '').trim(),
      category: String(r[2] || 'ทั่วไป').trim() || 'ทั่วไป',
      price: Number(r[3]) || 0,
    };
  }
  return productMap;
}

function groupSalesIntoBills_(salesAll, productMap) {
  const billMap = {};
  const billOrder = [];

  // วนจากล่างขึ้นบนเพื่อให้บิลล่าสุดขึ้นก่อน
  for (let i = salesAll.length - 1; i >= 1; i--) {
    const r = salesAll[i];
    const pid = String(r[2] || '').trim();
    if (!pid) continue;

    const rowDate = formatSheetDate_(r[0]);
    const rowTime = formatSheetTime_(r[1]);
    const qty = Number(r[3]) || 0;
    const unitPrice = Number(r[4]) || 0;
    const discount = Number(r[7]) || 0;
    const grossPrice = qty * unitPrice;
    const totalPrice =
      r[5] !== '' && r[5] !== null && r[5] !== undefined
        ? Number(r[5]) || 0
        : Math.max(0, grossPrice - discount);
    const seller = String(r[6] || '-');
    const billId = String(r[8] || '').trim() || buildFallbackBillId_(rowDate, rowTime, seller);
    const saleStatus = normalizeSaleStatus_(r[9]);
    const editedBy = String(r[10] || '').trim();
    const editedAt = formatSheetDateTime_(r[11]);

    if (!billMap[billId]) {
      billMap[billId] = {
        bill_id: billId,
        date: rowDate,
        time: rowTime,
        seller: seller,
        status: saleStatus,
        edited_by: editedBy,
        edited_at: editedAt,
        item_count: 0,
        total_qty: 0,
        gross_amount: 0,
        total_discount: 0,
        net_amount: 0,
        items: [],
      };
      billOrder.push(billId);
    }

    const bill = billMap[billId];
    if (editedBy && !bill.edited_by) {
      bill.edited_by = editedBy;
      bill.edited_at = editedAt;
    }

    bill.items.unshift({
      product_id: pid,
      product_name: productMap[pid] ? productMap[pid].name : pid,
      category: productMap[pid] ? productMap[pid].category : '-',
      qty: qty,
      unit_price: unitPrice,
      gross_price: grossPrice,
      discount: discount,
      total_price: totalPrice,
    });

    bill.item_count = bill.items.length;
    bill.total_qty += qty;
    bill.gross_amount += grossPrice;
    bill.total_discount += discount;
    bill.net_amount += totalPrice;
  }

  return billOrder.map((id) => billMap[id]);
}

function generateNextBillId_(salesAll, dateStr) {
  const compactDate = dateStr.replace(/-/g, '');
  const prefix = 'B' + compactDate + '-';
  let maxSeq = 0;

  for (let i = 1; i < salesAll.length; i++) {
    const bid = String(salesAll[i][8] || '').trim();
    if (bid.indexOf(prefix) === 0) {
      const num = parseInt(bid.slice(prefix.length), 10);
      if (!isNaN(num) && num > maxSeq) maxSeq = num;
    }
  }

  return prefix + Utilities.formatString('%03d', maxSeq + 1);
}

function buildFallbackBillId_(dateStr, timeStr, seller) {
  const d = String(dateStr || '').replace(/-/g, '');
  const t = String(timeStr || '').replace(/:/g, '');
  return 'B' + (d || '00000000') + '-' + (t || '000000');
}

function normalizeSaleStatus_(rawStatus) {
  const s = String(rawStatus || '').trim().toLowerCase();
  if (s === 'cancelled') return 'cancelled';
  return 'completed';
}

function ensureSchemasFast_(ss, forceCheck) {
  const cache = CacheService.getScriptCache();
  if (!forceCheck && cache.get(SCHEMA_CACHE_KEY) === '1') {
    return;
  }

  ensureStockOutSheet_(ss);
  const productsSheet = getRequiredSheet_(SHEETS.PRODUCTS, ss);
  const stockInSheet = getRequiredSheet_(SHEETS.STOCK_IN, ss);
  const salesSheet = getRequiredSheet_(SHEETS.SALES, ss);

  ensureProductsSchema_(productsSheet);
  ensureStockInSchema_(stockInSheet);
  ensureSalesSchema_(salesSheet);
  ensureProductFormulas_(productsSheet);

  cache.put(SCHEMA_CACHE_KEY, '1', TOKEN_TTL_SECONDS);
}

function needsProductsMigrationInMemory_(productAll) {
  if (!productAll || productAll.length === 0) return true;
  const h0 = String(productAll[0][0] || '').trim().toLowerCase();
  if (h0 === 'name' || h0 === 'id' || h0 === '') return true;
  for (let i = 1; i < productAll.length; i++) {
    const idStr = String(productAll[i][0] || '').trim();
    const nameStr = String(productAll[i][1] || '').trim();
    if (!idStr && nameStr) return true;
  }
  return false;
}

function needsStockInMigrationInMemory_(stockInAll) {
  if (!stockInAll || stockInAll.length === 0) return true;
  if ((stockInAll[0] || []).length < 12) return true;
  for (let i = 1; i < stockInAll.length; i++) {
    const pid = String(stockInAll[i][2] || '').trim();
    if (!pid) continue;
    if (!String(stockInAll[i][6] || '').trim() || !String(stockInAll[i][11] || '').trim()) {
      return true;
    }
  }
  return false;
}

function needsSalesMigrationInMemory_(salesAll) {
  if (!salesAll || salesAll.length === 0) return true;
  if ((salesAll[0] || []).length < 12 || String(salesAll[0][8] || '').trim() !== 'bill_id') {
    return true;
  }
  for (let i = 1; i < salesAll.length; i++) {
    const pid = String(salesAll[i][2] || '').trim();
    if (!pid) continue;
    if (!String(salesAll[i][8] || '').trim() || !String(salesAll[i][9] || '').trim()) {
      return true;
    }
  }
  return false;
}

function ensureSalesSchema_(salesSheet) {
  invalidateSheetMemo_(['sales']);
  const headerRange = salesSheet.getRange(1, 1, 1, SALES_HEADERS.length);
  const currentHeaders = headerRange.getValues()[0];
  let needHeaderUpdate = false;

  for (let i = 0; i < SALES_HEADERS.length; i++) {
    if (String(currentHeaders[i] || '').trim() !== SALES_HEADERS[i]) {
      needHeaderUpdate = true;
      break;
    }
  }
  if (needHeaderUpdate) {
    headerRange.setValues([SALES_HEADERS]).setFontWeight('bold');
  }

  const lastRow = salesSheet.getLastRow();
  if (lastRow < 2) return;

  const dataRange = salesSheet.getRange(2, 1, lastRow - 1, SALES_HEADERS.length);
  const rows = dataRange.getValues();
  let updatedLegacy = false;

  // จัดกลุ่มบิลเก่าที่ยังไม่มี bill_id โดยอิงจาก date + time + seller
  const legacyGroupBillMap = {};
  const seqPerDate = {};

  for (let i = 0; i < rows.length; i++) {
    const pid = String(rows[i][2] || '').trim();
    if (!pid) continue;

    const rDate = formatSheetDate_(rows[i][0]);
    const rTime = formatSheetTime_(rows[i][1]);
    const rSeller = String(rows[i][6] || '-');
    const compactDate = (rDate || '00000000').replace(/-/g, '');
    const existingBid = String(rows[i][8] || '').trim();

    if (existingBid) {
      const prefix = 'B' + compactDate + '-';
      if (existingBid.indexOf(prefix) === 0) {
        const n = parseInt(existingBid.slice(prefix.length), 10);
        if (!isNaN(n) && n > (seqPerDate[compactDate] || 0)) {
          seqPerDate[compactDate] = n;
        }
      }
    } else {
      const groupKey = rDate + '|' + rTime + '|' + rSeller;
      if (!legacyGroupBillMap[groupKey]) {
        seqPerDate[compactDate] = (seqPerDate[compactDate] || 0) + 1;
        legacyGroupBillMap[groupKey] =
          'B' + compactDate + '-' + Utilities.formatString('%03d', seqPerDate[compactDate]);
      }
      rows[i][8] = legacyGroupBillMap[groupKey];
      updatedLegacy = true;
    }

    if (rows[i][7] === '' || rows[i][7] === null) {
      rows[i][7] = 0;
      updatedLegacy = true;
    }
    if (!String(rows[i][9] || '').trim()) {
      rows[i][9] = 'completed';
      updatedLegacy = true;
    }
  }

  if (updatedLegacy) {
    dataRange.setValues(rows);
  }
}

function normalizeRole_(rawRole) {
  const r = String(rawRole || '').trim().toLowerCase();
  if (r === 'admin') return 'admin';
  if (r === 'pack') return 'pack';
  if (r === 'sale' || r === 'seller') return 'sale';
  return 'sale';
}

function hasRole_(userRole, allowedRoles) {
  return allowedRoles.indexOf(normalizeRole_(userRole)) !== -1;
}

function forbiddenResponse_(userRole) {
  return {
    success: false,
    code: 'FORBIDDEN',
    message: 'สิทธิ์ผู้ใช้งานของคุณ (' + userRole + ') ไม่ได้รับอนุญาตให้ทำรายการนี้',
  };
}

function computeAvailableStockMap_(stockInSheet, salesSheet, stockOutSheet) {
  return computeAvailableStockMapFromValues_(
    readSheetValues_(stockInSheet),
    readSheetValues_(salesSheet),
    stockOutSheet ? readSheetValues_(stockOutSheet) : []
  );
}

function computeAvailableStockMapFromValues_(stockInAll, salesAll, outAll) {
  const stockMap = {};

  for (let i = 1; i < stockInAll.length; i++) {
    const r = stockInAll[i];
    const pid = String(r[2] || '').trim();
    const q = Number(r[3]) || 0;
    const st = normalizeStockInStatus_(r[6]);
    if (pid && st === 'verified') {
      stockMap[pid] = (stockMap[pid] || 0) + q;
    }
  }

  for (let i = 1; i < salesAll.length; i++) {
    const r = salesAll[i];
    const pid = String(r[2] || '').trim();
    if (pid && normalizeSaleStatus_(r[9]) === 'completed') {
      stockMap[pid] = (stockMap[pid] || 0) - (Number(r[3]) || 0);
    }
  }

  if (outAll && outAll.length > 1) {
    for (let i = 1; i < outAll.length; i++) {
      const r = outAll[i];
      const pid = String(r[2] || '').trim();
      if (pid) stockMap[pid] = (stockMap[pid] || 0) - (Number(r[3]) || 0);
    }
  }

  return stockMap;
}

function normalizeStockInStatus_(rawStatus) {
  const s = String(rawStatus || '').trim().toLowerCase();
  if (s === 'pending') return 'pending';
  return 'verified';
}

function ensureStockOutSheet_(ss) {
  const spreadsheet = ss || SpreadsheetApp.getActiveSpreadsheet();
  let sheet = spreadsheet.getSheetByName(SHEETS.STOCK_OUT);
  if (!sheet) {
    sheet = spreadsheet.insertSheet(SHEETS.STOCK_OUT);
    sheet
      .getRange(1, 1, 1, STOCK_OUT_HEADERS.length)
      .setValues([STOCK_OUT_HEADERS])
      .setFontWeight('bold');
  } else if (sheet.getLastRow() < 1) {
    sheet
      .getRange(1, 1, 1, STOCK_OUT_HEADERS.length)
      .setValues([STOCK_OUT_HEADERS])
      .setFontWeight('bold');
  }
  return sheet;
}

function ensureStockInSchema_(stockInSheet) {
  invalidateSheetMemo_(['stock_in']);
  const headerRange = stockInSheet.getRange(1, 1, 1, STOCK_IN_HEADERS.length);
  const currentHeaders = headerRange.getValues()[0];
  let needHeaderUpdate = false;

  for (let i = 0; i < STOCK_IN_HEADERS.length; i++) {
    if (String(currentHeaders[i] || '').trim() !== STOCK_IN_HEADERS[i]) {
      needHeaderUpdate = true;
      break;
    }
  }
  if (needHeaderUpdate) {
    headerRange.setValues([STOCK_IN_HEADERS]).setFontWeight('bold');
  }

  const lastRow = stockInSheet.getLastRow();
  if (lastRow < 2) return;

  const dataRange = stockInSheet.getRange(2, 1, lastRow - 1, 12);
  const rows = dataRange.getValues();
  let updatedLegacy = false;

  for (let i = 0; i < rows.length; i++) {
    const pid = String(rows[i][2] || '').trim();
    if (!pid) continue;

    if (!String(rows[i][6] || '').trim()) {
      rows[i][6] = 'verified';
      updatedLegacy = true;
    }
    if (rows[i][7] === '' || rows[i][7] === null) {
      rows[i][7] = Number(rows[i][3]) || 0;
      updatedLegacy = true;
    }
    if (!String(rows[i][11] || '').trim()) {
      rows[i][11] = Utilities.getUuid();
      updatedLegacy = true;
    }
  }

  if (updatedLegacy) {
    dataRange.setValues(rows);
  }
}

function findStockInRowById_(stockInSheet, recordId) {
  const allRows = readSheetValues_(stockInSheet);
  for (let i = 1; i < allRows.length; i++) {
    const rowId = String(allRows[i][11] || '').trim() || 'ROW_' + (i + 1);
    if (rowId === recordId) {
      return {
        rowIndex: i + 1,
        rowValues: allRows[i],
      };
    }
  }
  return null;
}

function verifyToken_(token) {
  if (!token) return null;
  const cached = CacheService.getScriptCache().get('AUTH_' + String(token).trim());
  if (!cached) return null;
  try {
    return JSON.parse(cached);
  } catch (e) {
    return null;
  }
}

function sha256Hex_(text) {
  const digest = Utilities.computeDigest(
    Utilities.DigestAlgorithm.SHA_256,
    text,
    Utilities.Charset.UTF_8
  );
  return digest
    .map((byte) => {
      const v = byte < 0 ? byte + 256 : byte;
      return ('0' + v.toString(16)).slice(-2);
    })
    .join('');
}

function withScriptLock_(fn) {
  const lock = LockService.getScriptLock();
  lock.waitLock(15000);
  try {
    return fn();
  } finally {
    lock.releaseLock();
  }
}

function getRequiredSheet_(name, ss) {
  const spreadsheet = ss || SpreadsheetApp.getActiveSpreadsheet();
  const sheet = spreadsheet.getSheetByName(name);
  if (!sheet) {
    throw new Error(
      'ไม่พบแท็บชีตชื่อ "' + name + '" กรุณาสร้างแท็บให้ครบ หรือรันฟังก์ชัน setupSheets()'
    );
  }
  return sheet;
}

function ensureProductsSchema_(productsSheet) {
  invalidateSheetMemo_(['products']);
  const lastRow = productsSheet.getLastRow();
  if (lastRow < 1) {
    productsSheet
      .getRange(1, 1, 1, PRODUCT_HEADERS.length)
      .setValues([PRODUCT_HEADERS])
      .setFontWeight('bold');
    return;
  }

  const headerRow = productsSheet.getRange(1, 1, 1, 5).getValues()[0];
  const h0 = String(headerRow[0] || '').trim().toLowerCase();
  const h1 = String(headerRow[1] || '').trim().toLowerCase();

  if (h0 === 'name' && (h1 === 'type' || h1 === 'category')) {
    const convertedRows = [];
    if (lastRow >= 2) {
      const rawData = productsSheet.getRange(2, 1, lastRow - 1, 4).getValues();
      let seq = 1;
      for (let i = 0; i < rawData.length; i++) {
        const pName = String(rawData[i][0] || '').trim();
        if (!pName) {
          convertedRows.push(['', '', '', '', '']);
          continue;
        }
        const pType = String(rawData[i][1] || 'ทั่วไป').trim() || 'ทั่วไป';
        const pPrice = Number(rawData[i][2]) || 0;
        const pStatus =
          String(rawData[i][3] || 'active').trim().toLowerCase() === 'inactive'
            ? 'inactive'
            : 'active';
        const genId = 'P' + Utilities.formatString('%03d', seq++);
        convertedRows.push([genId, pName, pType, pPrice, pStatus]);
      }
    }

    productsSheet
      .getRange(1, 1, 1, PRODUCT_HEADERS.length)
      .setValues([PRODUCT_HEADERS])
      .setFontWeight('bold');

    if (convertedRows.length > 0) {
      productsSheet.getRange(2, 1, convertedRows.length, 5).setValues(convertedRows);
    }
    return;
  }

  if (h0 === 'id') {
    productsSheet.getRange(1, 1).setValue('product_id').setFontWeight('bold');
  }

  if (lastRow >= 2) {
    const dataRange = productsSheet.getRange(2, 1, lastRow - 1, 5);
    const rows = dataRange.getValues();
    let maxNum = 0;

    rows.forEach((r) => {
      const idStr = String(r[0] || '').trim();
      const match = idStr.match(/^P(\d+)$/i);
      if (match) {
        const num = parseInt(match[1], 10);
        if (num > maxNum) maxNum = num;
      }
    });

    let changed = false;
    for (let i = 0; i < rows.length; i++) {
      const idStr = String(rows[i][0] || '').trim();
      const nameStr = String(rows[i][1] || '').trim();
      if (!idStr && nameStr) {
        maxNum += 1;
        rows[i][0] = 'P' + Utilities.formatString('%03d', maxNum);
        if (!String(rows[i][4] || '').trim()) {
          rows[i][4] = 'active';
        }
        changed = true;
      }
    }

    if (changed) {
      dataRange.setValues(rows);
    }
  }
}

function ensureProductFormulas_(productsSheet) {
  const i1Header = String(productsSheet.getRange('I1').getValue() || '').trim();
  if (i1Header !== 'total_out') {
    productsSheet.getRange('I1').setValue('total_out').setFontWeight('bold');
  }

  const formulas = productsSheet.getRange('F2:I2').getFormulas()[0];
  const f2 = String(formulas[0] || '').trim();
  const g2 = String(formulas[1] || '').trim();
  const h2 = String(formulas[2] || '').trim();
  const i2 = String(formulas[3] || '').trim();

  if (!f2 || f2.indexOf('verified') === -1) {
    productsSheet.getRange('F2').setFormula(VERIFIED_TOTAL_IN_FORMULA);
  }
  if (!g2 || g2.indexOf('completed') === -1) {
    productsSheet.getRange('G2').setFormula(COMPLETED_TOTAL_SOLD_FORMULA);
  }
  if (!i2) {
    productsSheet.getRange('I2').setFormula(TOTAL_OUT_FORMULA);
  }
  if (!h2 || h2.indexOf('I2:I') === -1) {
    productsSheet.getRange('H2').setFormula(STOCK_BALANCE_FORMULA);
  }
}

function formatSheetDate_(val) {
  if (!val) return '';
  if (Object.prototype.toString.call(val) === '[object Date]' && !isNaN(val.getTime())) {
    return Utilities.formatDate(val, TIMEZONE, 'yyyy-MM-dd');
  }
  const str = String(val).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(str)) return str;
  const parsed = new Date(str);
  if (!isNaN(parsed.getTime())) {
    return Utilities.formatDate(parsed, TIMEZONE, 'yyyy-MM-dd');
  }
  return str;
}

function formatSheetTime_(val) {
  if (!val) return '';
  if (Object.prototype.toString.call(val) === '[object Date]' && !isNaN(val.getTime())) {
    return Utilities.formatDate(val, TIMEZONE, 'HH:mm:ss');
  }
  return String(val).trim();
}

function formatSheetDateTime_(val) {
  if (!val) return '';
  if (Object.prototype.toString.call(val) === '[object Date]' && !isNaN(val.getTime())) {
    return Utilities.formatDate(val, TIMEZONE, 'yyyy-MM-dd HH:mm:ss');
  }
  return String(val).trim();
}

function jsonResponse_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(
    ContentService.MimeType.JSON
  );
}

function setupSheets() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();

  const configs = [
    {
      name: SHEETS.USERS,
      headers: ['username', 'password_hash', 'name', 'role', 'status'],
    },
    {
      name: SHEETS.PRODUCTS,
      headers: PRODUCT_HEADERS,
    },
    {
      name: SHEETS.STOCK_IN,
      headers: STOCK_IN_HEADERS,
    },
    {
      name: SHEETS.SALES,
      headers: SALES_HEADERS,
    },
    {
      name: SHEETS.STOCK_OUT,
      headers: STOCK_OUT_HEADERS,
    },
  ];

  configs.forEach((cfg) => {
    let sheet = ss.getSheetByName(cfg.name);
    if (!sheet) {
      sheet = ss.insertSheet(cfg.name);
    }
    sheet.getRange(1, 1, 1, cfg.headers.length).setValues([cfg.headers]).setFontWeight('bold');
  });

  ensureSchemasFast_(ss, true);

  const usersSheet = ss.getSheetByName(SHEETS.USERS);
  if (usersSheet.getLastRow() < 2) {
    usersSheet
      .getRange(2, 1, 3, 5)
      .setValues([
        ['admin', sha256Hex_('123456'), 'ผู้ดูแลระบบ Sirigreen', 'admin', 'active'],
        ['sale01', sha256Hex_('123456'), 'พนักงานขาย', 'sale', 'active'],
        ['pack01', sha256Hex_('123456'), 'ฝ่ายแพ็ค/คลังสินค้า', 'pack', 'active'],
      ]);
  }
}
