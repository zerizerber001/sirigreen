/**
 * ============================================================================
 * Sirigreen POS & Stock Management System - Google Apps Script Backend
 * ============================================================================
 * โครงสร้างฐานข้อมูล Google Sheets (4 แท็บ):
 * 1. users    : username | password_hash | name | role | status
 * 2. products : product_id | name | category | price | status | total_in | total_sold | stock
 * 3. stock_in : date | time | product_id | qty | note | recorded_by
 * 4. sales    : date | time | product_id | qty | unit_price | total_price | seller
 */

const TIMEZONE = 'Asia/Bangkok';
const TOKEN_TTL_SECONDS = 21600; // 6 ชั่วโมง (6 * 60 * 60)
const SHEETS = {
  USERS: 'users',
  PRODUCTS: 'products',
  STOCK_IN: 'stock_in',
  SALES: 'sales',
};

/**
 * รองรับ GET เพื่อทดสอบว่า Web App ทำงานปกติ
 */
function doGet() {
  return jsonResponse_({
    success: true,
    service: 'Sirigreen POS & Stock API',
    status: 'online',
    timestamp: Utilities.formatDate(new Date(), TIMEZONE, "yyyy-MM-dd'T'HH:mm:ssXXX"),
  });
}

/**
 * จุดรับคำสั่งหลักแบบ POST (Content-Type: text/plain;charset=utf-8)
 */
function doPost(e) {
  try {
    if (!e || !e.postData || !e.postData.contents) {
      return jsonResponse_({ success: false, message: 'ไม่พบข้อมูลคำสั่ง (Empty payload)' });
    }

    const payload = JSON.parse(e.postData.contents);
    const action = String(payload.action || '').trim();

    if (!action) {
      return jsonResponse_({ success: false, message: 'กรุณาระบุ action' });
    }

    // 1. คำสั่ง Login ไม่ต้องใช้ Token
    if (action === 'login') {
      return jsonResponse_(handleLogin_(payload));
    }

    // 2. คำสั่งอื่นๆ ทั้งหมดต้องตรวจสอบ Token ใน CacheService ก่อนทำงานเสมอ
    const authUser = verifyToken_(payload.token);
    if (!authUser) {
      return jsonResponse_({
        success: false,
        code: 'UNAUTHORIZED',
        message: 'เซสชันหมดอายุหรือไม่ถูกต้อง กรุณาเข้าสู่ระบบใหม่อีกครั้ง',
      });
    }

    switch (action) {
      case 'get_init_data':
        return jsonResponse_(handleGetInitData_());

      case 'save_product':
        return jsonResponse_(withScriptLock_(() => handleSaveProduct_(payload)));

      case 'add_stock_in':
        return jsonResponse_(withScriptLock_(() => handleAddStockIn_(payload, authUser)));

      case 'save_sale':
        return jsonResponse_(withScriptLock_(() => handleSaveSale_(payload, authUser)));

      case 'get_sales_report':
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

/**
 * ตรวจสอบชื่อผู้ใช้และรหัสผ่าน (SHA-256)
 */
function handleLogin_(payload) {
  const usernameInput = String(payload.username || '').trim();
  const passwordInput = String(payload.password || '');

  if (!usernameInput || !passwordInput) {
    return { success: false, message: 'กรุณากรอกชื่อผู้ใช้และรหัสผ่านให้ครบถ้วน' };
  }

  const sheet = getRequiredSheet_(SHEETS.USERS);
  const rows = getDataRows_(sheet, 5);
  const inputHash = sha256Hex_(passwordInput);

  for (let i = 0; i < rows.length; i++) {
    const [rawUsername, rawHash, rawName, rawRole, rawStatus] = rows[i];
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
        role: String(rawRole || 'seller').trim().toLowerCase(),
      };

      const token = Utilities.getUuid();
      CacheService.getScriptCache().put(
        'AUTH_' + token,
        JSON.stringify(user),
        TOKEN_TTL_SECONDS
      );

      return {
        success: true,
        token: token,
        user: user,
      };
    }
  }

  return { success: false, message: 'ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง' };
}

/**
 * ดึงข้อมูลเริ่มต้นทั้งหมด: รายการสินค้า, ประวัติรับเข้าล่าสุด, ยอดขายและรายการขายวันนี้
 */
function handleGetInitData_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const productsSheet = getRequiredSheet_(SHEETS.PRODUCTS, ss);
  const stockInSheet = getRequiredSheet_(SHEETS.STOCK_IN, ss);
  const salesSheet = getRequiredSheet_(SHEETS.SALES, ss);

  // อ่านข้อมูลรับเข้าและขายออกเพื่อคำนวณสำรองกรณีชีตยังไม่มีสูตร และใช้แสดงประวัติ
  const stockInRows = getDataRows_(stockInSheet, 6);
  const salesRows = getDataRows_(salesSheet, 7);

  const stockInSumMap = {};
  stockInRows.forEach((r) => {
    const pid = String(r[2] || '').trim();
    const qty = Number(r[3]) || 0;
    if (pid) stockInSumMap[pid] = (stockInSumMap[pid] || 0) + qty;
  });

  const salesSumMap = {};
  salesRows.forEach((r) => {
    const pid = String(r[2] || '').trim();
    const qty = Number(r[3]) || 0;
    if (pid) salesSumMap[pid] = (salesSumMap[pid] || 0) + qty;
  });

  // 1. รายการสินค้าทั้งหมด
  const productRows = getDataRows_(productsSheet, 8);
  const products = [];
  const productMap = {};

  productRows.forEach((r) => {
    const productId = String(r[0] || '').trim();
    if (!productId) return;

    const hasSheetCalc = r[5] !== '' && r[5] !== null && r[7] !== '' && r[7] !== null;
    const totalIn = hasSheetCalc ? Number(r[5]) || 0 : stockInSumMap[productId] || 0;
    const totalSold = hasSheetCalc ? Number(r[6]) || 0 : salesSumMap[productId] || 0;
    const stock = hasSheetCalc ? Number(r[7]) || 0 : totalIn - totalSold;

    const item = {
      product_id: productId,
      name: String(r[1] || '').trim(),
      category: String(r[2] || 'ทั่วไป').trim() || 'ทั่วไป',
      price: Number(r[3]) || 0,
      status: String(r[4] || 'active').trim().toLowerCase() === 'inactive' ? 'inactive' : 'active',
      total_in: totalIn,
      total_sold: totalSold,
      stock: stock,
    };

    products.push(item);
    productMap[productId] = item;
  });

  // 2. ประวัติรับเข้าสต็อคล่าสุด (30 รายการล่าสุด เรียงใหม่ไปเก่า)
  const recentStockIn = [];
  for (let i = stockInRows.length - 1; i >= 0 && recentStockIn.length < 30; i--) {
    const r = stockInRows[i];
    const pid = String(r[2] || '').trim();
    if (!pid) continue;

    recentStockIn.push({
      date: formatSheetDate_(r[0]),
      time: formatSheetTime_(r[1]),
      product_id: pid,
      product_name: productMap[pid] ? productMap[pid].name : pid,
      category: productMap[pid] ? productMap[pid].category : '-',
      qty: Number(r[3]) || 0,
      note: String(r[4] || ''),
      recorded_by: String(r[5] || '-'),
    });
  }

  // 3. สรุปยอดขายวันนี้และรายการขายของวันนี้
  const todayStr = Utilities.formatDate(new Date(), TIMEZONE, 'yyyy-MM-dd');
  const todaySales = [];
  let todaySalesAmount = 0;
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
    const totalPrice = Number(r[5]) || qty * unitPrice;
    const seller = String(r[6] || '-');

    todaySalesAmount += totalPrice;
    todayItemsQty += qty;
    billKeys[rowDate + '|' + rowTime + '|' + seller] = true;

    todaySales.push({
      date: rowDate,
      time: rowTime,
      product_id: pid,
      product_name: productMap[pid] ? productMap[pid].name : pid,
      category: productMap[pid] ? productMap[pid].category : '-',
      qty: qty,
      unit_price: unitPrice,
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
    recentStockIn: recentStockIn,
    todaySales: todaySales,
    summary: {
      todaySalesAmount: todaySalesAmount,
      todayBillsCount: Object.keys(billKeys).length,
      todayRowsCount: todaySales.length,
      todayItemsQty: todayItemsQty,
      totalProducts: products.length,
      lowStockCount: lowStockCount,
    },
  };
}

/**
 * เพิ่มสินค้าใหม่ (สร้างรหัสอัตโนมัติ P001, P002, ...) หรือแก้ไขสินค้าเดิม
 */
function handleSaveProduct_(payload) {
  const productIdInput = String(payload.product_id || '').trim();
  const name = String(payload.name || '').trim();
  const category = String(payload.category || 'ทั่วไป').trim() || 'ทั่วไป';
  const price = Number(payload.price);
  const status =
    String(payload.status || 'active').trim().toLowerCase() === 'inactive'
      ? 'inactive'
      : 'active';

  if (!name) {
    return { success: false, message: 'กรุณาระบุชื่อสินค้า' };
  }
  if (isNaN(price) || price < 0) {
    return { success: false, message: 'ราคาสินค้าต้องเป็นตัวเลขตั้งแต่ 0 ขึ้นไป' };
  }

  const sheet = getRequiredSheet_(SHEETS.PRODUCTS);
  const lastRow = sheet.getLastRow();

  // กรณีแก้ไขสินค้าเดิม
  if (productIdInput) {
    if (lastRow >= 2) {
      const ids = sheet.getRange(2, 1, lastRow - 1, 1).getValues();
      for (let i = 0; i < ids.length; i++) {
        if (String(ids[i][0] || '').trim() === productIdInput) {
          const targetRow = i + 2;
          // อัปเดตเฉพาะคอลัมน์ A-E เพื่อไม่ให้ทับสูตร ARRAYFORMULA ในคอลัมน์ F-H
          sheet
            .getRange(targetRow, 1, 1, 5)
            .setValues([[productIdInput, name, category, price, status]]);
          ensureProductFormulas_(sheet);
          SpreadsheetApp.flush();

          return {
            success: true,
            message: 'อัปเดตข้อมูลสินค้า ' + productIdInput + ' เรียบร้อยแล้ว',
            product_id: productIdInput,
          };
        }
      }
    }
    return { success: false, message: 'ไม่พบรหัสสินค้า ' + productIdInput + ' ในระบบ' };
  }

  // กรณีเพิ่มสินค้าใหม่: หารหัสลำดับถัดไป เช่น P001, P002
  let maxNum = 0;
  let insertRow = 2;

  if (lastRow >= 2) {
    const ids = sheet.getRange(2, 1, lastRow - 1, 1).getValues();
    for (let i = 0; i < ids.length; i++) {
      const idStr = String(ids[i][0] || '').trim();
      if (idStr) {
        insertRow = i + 3;
        const match = idStr.match(/^P(\d+)$/i);
        if (match) {
          const num = parseInt(match[1], 10);
          if (num > maxNum) maxNum = num;
        }
      }
    }
  }

  const nextId = 'P' + Utilities.formatString('%03d', maxNum + 1);
  sheet.getRange(insertRow, 1, 1, 5).setValues([[nextId, name, category, price, status]]);
  ensureProductFormulas_(sheet);
  SpreadsheetApp.flush();

  return {
    success: true,
    message: 'เพิ่มสินค้าใหม่ ' + nextId + ' (' + name + ') เรียบร้อยแล้ว',
    product_id: nextId,
  };
}

/**
 * บันทึกรับสินค้าเข้าสต็อคลงแท็บ stock_in
 */
function handleAddStockIn_(payload, authUser) {
  const productId = String(payload.product_id || '').trim();
  const qty = Number(payload.qty);
  const note = String(payload.note || '').trim();

  if (!productId) {
    return { success: false, message: 'กรุณาเลือกสินค้าที่ต้องการรับเข้าสต็อค' };
  }
  if (!Number.isFinite(qty) || qty <= 0 || Math.floor(qty) !== qty) {
    return { success: false, message: 'จำนวนรับเข้าต้องเป็นจำนวนเต็มบวก (มากกว่า 0)' };
  }

  const productsSheet = getRequiredSheet_(SHEETS.PRODUCTS);
  const productRows = getDataRows_(productsSheet, 5);
  const foundProduct = productRows.find(
    (r) => String(r[0] || '').trim() === productId
  );

  if (!foundProduct) {
    return { success: false, message: 'ไม่พบรหัสสินค้า ' + productId + ' ในระบบ' };
  }

  const now = new Date();
  const dateStr = Utilities.formatDate(now, TIMEZONE, 'yyyy-MM-dd');
  const timeStr = Utilities.formatDate(now, TIMEZONE, 'HH:mm:ss');
  const recordedBy = authUser.name || authUser.username;

  const stockInSheet = getRequiredSheet_(SHEETS.STOCK_IN);
  const nextRow = stockInSheet.getLastRow() + 1;
  stockInSheet.getRange(nextRow, 1, 1, 2).setNumberFormat('@');
  stockInSheet
    .getRange(nextRow, 1, 1, 6)
    .setValues([[dateStr, timeStr, productId, qty, note, recordedBy]]);

  SpreadsheetApp.flush();

  return {
    success: true,
    message:
      'บันทึกรับเข้า "' +
      String(foundProduct[1] || productId) +
      '" จำนวน ' +
      qty +
      ' ชิ้น เรียบร้อยแล้ว',
  };
}

/**
 * บันทึกการขายสินค้าลงแท็บ sales (รองรับหลายรายการใน 1 บิล)
 * - ตรวจสอบสต็อกคงเหลือจริงล่าสุดก่อนบันทึกเสมอ (ห้ามขายเกินสต็อก)
 * - ดึงราคาจริงจากแท็บ products มาคำนวณ total_price เอง
 */
function handleSaveSale_(payload, authUser) {
  const items = Array.isArray(payload.items) ? payload.items : [];
  if (items.length === 0) {
    return { success: false, message: 'ไม่มีรายการสินค้าในตะกร้า' };
  }

  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const productsSheet = getRequiredSheet_(SHEETS.PRODUCTS, ss);
  const stockInSheet = getRequiredSheet_(SHEETS.STOCK_IN, ss);
  const salesSheet = getRequiredSheet_(SHEETS.SALES, ss);

  // คำนวณสต็อกคงเหลือจริงจาก stock_in หักลบ sales โดยตรงเพื่อความแม่นยำ 100%
  const stockMap = {};
  getDataRows_(stockInSheet, 4).forEach((r) => {
    const pid = String(r[2] || '').trim();
    const q = Number(r[3]) || 0;
    if (pid) stockMap[pid] = (stockMap[pid] || 0) + q;
  });
  getDataRows_(salesSheet, 4).forEach((r) => {
    const pid = String(r[2] || '').trim();
    const q = Number(r[3]) || 0;
    if (pid) stockMap[pid] = (stockMap[pid] || 0) - q;
  });

  // ดึงราคาจริงและสถานะสินค้าจากแท็บ products
  const productInfoMap = {};
  getDataRows_(productsSheet, 5).forEach((r) => {
    const pid = String(r[0] || '').trim();
    if (!pid) return;
    productInfoMap[pid] = {
      product_id: pid,
      name: String(r[1] || '').trim(),
      price: Number(r[3]) || 0,
      status: String(r[4] || 'active').trim().toLowerCase(),
      availableStock: stockMap[pid] || 0,
    };
  });

  // รวมจำนวนต่อรหัสสินค้าเผื่อส่งซ้ำในบิลเดียวกัน และตรวจสอบความถูกต้องทั้งหมดก่อนเขียนชีต
  const aggregatedQty = {};
  for (let i = 0; i < items.length; i++) {
    const pid = String(items[i].product_id || '').trim();
    const qty = Number(items[i].qty);

    if (!pid || !productInfoMap[pid]) {
      return { success: false, message: 'ไม่พบรหัสสินค้า ' + (pid || '(ว่าง)') + ' ในระบบ' };
    }
    if (!Number.isFinite(qty) || qty <= 0 || Math.floor(qty) !== qty) {
      return {
        success: false,
        message: 'จำนวนขายของ "' + productInfoMap[pid].name + '" ต้องเป็นจำนวนเต็มมากกว่า 0',
      };
    }
    if (productInfoMap[pid].status !== 'active') {
      return {
        success: false,
        message: 'สินค้า "' + productInfoMap[pid].name + '" ปิดการขายชั่วคราว (inactive)',
      };
    }

    aggregatedQty[pid] = (aggregatedQty[pid] || 0) + qty;
  }

  // ตรวจสอบว่าไม่เกินสต็อกคงเหลือจริงทุกรายการ
  const pids = Object.keys(aggregatedQty);
  for (let i = 0; i < pids.length; i++) {
    const pid = pids[i];
    const reqQty = aggregatedQty[pid];
    const prod = productInfoMap[pid];
    if (reqQty > prod.availableStock) {
      return {
        success: false,
        message:
          'สต็อกสินค้า "' +
          prod.name +
          '" ไม่เพียงพอ (คงเหลือจริง ' +
          prod.availableStock +
          ' ชิ้น แต่ต้องการขาย ' +
          reqQty +
          ' ชิ้น)',
      };
    }
  }

  // สร้างแถวบันทึกการขายโดยใช้ราคาจริงจาก products
  const now = new Date();
  const dateStr = Utilities.formatDate(now, TIMEZONE, 'yyyy-MM-dd');
  const timeStr = Utilities.formatDate(now, TIMEZONE, 'HH:mm:ss');
  const seller = authUser.name || authUser.username;

  const rowsToInsert = [];
  let grandTotal = 0;

  pids.forEach((pid) => {
    const qty = aggregatedQty[pid];
    const unitPrice = productInfoMap[pid].price;
    const totalPrice = qty * unitPrice;
    grandTotal += totalPrice;
    rowsToInsert.push([dateStr, timeStr, pid, qty, unitPrice, totalPrice, seller]);
  });

  const startRow = salesSheet.getLastRow() + 1;
  salesSheet.getRange(startRow, 1, rowsToInsert.length, 2).setNumberFormat('@');
  salesSheet.getRange(startRow, 1, rowsToInsert.length, 7).setValues(rowsToInsert);

  SpreadsheetApp.flush();

  return {
    success: true,
    message: 'บันทึกการขายสำเร็จ ยอดรวม ' + grandTotal.toLocaleString('th-TH') + ' บาท',
    saleSummary: {
      date: dateStr,
      time: timeStr,
      totalAmount: grandTotal,
      itemCount: rowsToInsert.length,
      seller: seller,
    },
  };
}

/**
 * ดึงรายงานประวัติการขายตามช่วงวันที่ startDate ถึง endDate (YYYY-MM-DD)
 */
function handleGetSalesReport_(payload) {
  const todayStr = Utilities.formatDate(new Date(), TIMEZONE, 'yyyy-MM-dd');
  const startDate = String(payload.startDate || todayStr).trim();
  const endDate = String(payload.endDate || todayStr).trim();

  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const productsSheet = getRequiredSheet_(SHEETS.PRODUCTS, ss);
  const salesSheet = getRequiredSheet_(SHEETS.SALES, ss);

  const productMap = {};
  getDataRows_(productsSheet, 5).forEach((r) => {
    const pid = String(r[0] || '').trim();
    if (!pid) return;
    productMap[pid] = {
      name: String(r[1] || '').trim(),
      category: String(r[2] || 'ทั่วไป').trim() || 'ทั่วไป',
    };
  });

  const salesRows = getDataRows_(salesSheet, 7);
  const records = [];
  let totalRevenue = 0;
  let totalQty = 0;
  const billKeys = {};

  for (let i = salesRows.length - 1; i >= 0; i--) {
    const r = salesRows[i];
    const pid = String(r[2] || '').trim();
    if (!pid) continue;

    const rowDate = formatSheetDate_(r[0]);
    if (!rowDate || rowDate < startDate || rowDate > endDate) continue;

    const rowTime = formatSheetTime_(r[1]);
    const qty = Number(r[3]) || 0;
    const unitPrice = Number(r[4]) || 0;
    const totalPrice = Number(r[5]) || qty * unitPrice;
    const seller = String(r[6] || '-');

    totalRevenue += totalPrice;
    totalQty += qty;
    billKeys[rowDate + '|' + rowTime + '|' + seller] = true;

    records.push({
      date: rowDate,
      time: rowTime,
      product_id: pid,
      product_name: productMap[pid] ? productMap[pid].name : pid,
      category: productMap[pid] ? productMap[pid].category : '-',
      qty: qty,
      unit_price: unitPrice,
      total_price: totalPrice,
      seller: seller,
    });
  }

  return {
    success: true,
    startDate: startDate,
    endDate: endDate,
    sales: records,
    summary: {
      totalRevenue: totalRevenue,
      totalQty: totalQty,
      totalBills: Object.keys(billKeys).length,
      totalRows: records.length,
    },
  };
}

/* ============================================================================
 * Helper Utilities & Setup Script
 * ========================================================================== */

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
      'ไม่พบแท็บชีตชื่อ "' +
        name +
        '" กรุณาสร้างแท็บให้ครบทั้ง 4 แท็บ (users, products, stock_in, sales) หรือรันฟังก์ชัน setupSheets()'
    );
  }
  return sheet;
}

function getDataRows_(sheet, numCols) {
  const lastRow = sheet.getLastRow();
  if (lastRow < 2) return [];
  return sheet.getRange(2, 1, lastRow - 1, numCols).getValues();
}

function ensureProductFormulas_(productsSheet) {
  const f2Formula = productsSheet.getRange('F2').getFormula();
  const g2Formula = productsSheet.getRange('G2').getFormula();
  const h2Formula = productsSheet.getRange('H2').getFormula();

  if (!f2Formula) {
    productsSheet
      .getRange('F2')
      .setFormula('=ARRAYFORMULA(IF(A2:A="","",SUMIF(stock_in!C2:C, A2:A, stock_in!D2:D)))');
  }
  if (!g2Formula) {
    productsSheet
      .getRange('G2')
      .setFormula('=ARRAYFORMULA(IF(A2:A="","",SUMIF(sales!C2:C, A2:A, sales!D2:D)))');
  }
  if (!h2Formula) {
    productsSheet
      .getRange('H2')
      .setFormula('=ARRAYFORMULA(IF(A2:A="","",F2:F-G2:G))');
  }
}

function formatSheetDate_(val) {
  if (!val) return '';
  if (Object.prototype.toString.call(val) === '[object Date]' && !isNaN(val.getTime())) {
    return Utilities.formatDate(val, TIMEZONE, 'yyyy-MM-dd');
  }
  const str = String(val).trim();
  // รองรับกรณี YYYY-MM-DD อยู่แล้ว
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

function jsonResponse_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(
    ContentService.MimeType.JSON
  );
}

/**
 * ฟังก์ชันช่วยตั้งค่าเริ่มต้นทั้ง 4 แท็บใน Google Sheets อัตโนมัติ (เลือกกดรันครั้งเดียวใน Apps Script ได้เลย)
 * - สร้างแท็บ users, products, stock_in, sales พร้อมหัวตาราง
 * - ใส่สูตร ARRAYFORMULA ในชีต products (F2:H2)
 * - สร้างบัญชีเริ่มต้น admin / 123456 หากแท็บ users ยังว่างอยู่
 */
function setupSheets() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();

  const configs = [
    {
      name: SHEETS.USERS,
      headers: ['username', 'password_hash', 'name', 'role', 'status'],
    },
    {
      name: SHEETS.PRODUCTS,
      headers: [
        'product_id',
        'name',
        'category',
        'price',
        'status',
        'total_in',
        'total_sold',
        'stock',
      ],
    },
    {
      name: SHEETS.STOCK_IN,
      headers: ['date', 'time', 'product_id', 'qty', 'note', 'recorded_by'],
    },
    {
      name: SHEETS.SALES,
      headers: ['date', 'time', 'product_id', 'qty', 'unit_price', 'total_price', 'seller'],
    },
  ];

  configs.forEach((cfg) => {
    let sheet = ss.getSheetByName(cfg.name);
    if (!sheet) {
      sheet = ss.insertSheet(cfg.name);
    }
    sheet.getRange(1, 1, 1, cfg.headers.length).setValues([cfg.headers]).setFontWeight('bold');
  });

  const productsSheet = ss.getSheetByName(SHEETS.PRODUCTS);
  ensureProductFormulas_(productsSheet);

  const usersSheet = ss.getSheetByName(SHEETS.USERS);
  if (usersSheet.getLastRow() < 2) {
    usersSheet
      .getRange(2, 1, 1, 5)
      .setValues([['admin', sha256Hex_('123456'), 'ผู้ดูแลระบบ Sirigreen', 'admin', 'active']]);
  }

  SpreadsheetApp.flush();
}
