/**
 * ============================================================================
 * Sirigreen POS & Stock Management System - Google Apps Script Backend
 * ============================================================================
 * โครงสร้างฐานข้อมูล Google Sheets (4 แท็บ):
 * 1. users    : username | password_hash | name | role | status
 * 2. products : product_id | name | category | price | status | total_in | total_sold | stock
 * 3. stock_in : date | time | product_id | qty | note | recorded_by | status | original_qty | verified_by | verified_at | verify_note | record_id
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

const VERIFIED_TOTAL_IN_FORMULA =
  '=MAP(A2:A, LAMBDA(id, IF(id="", "", SUMIFS(stock_in!D2:D, stock_in!C2:C, id, stock_in!G2:G, "verified"))))';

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

      case 'verify_stock_in':
        return jsonResponse_(withScriptLock_(() => handleVerifyStockIn_(payload, authUser)));

      case 'delete_stock_in':
        return jsonResponse_(withScriptLock_(() => handleDeleteStockIn_(payload)));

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
 * ดึงข้อมูลเริ่มต้นทั้งหมด:
 * - รายการสินค้า (นับสต็อกเฉพาะที่ verified แล้ว + แจ้งยอด pending_in)
 * - รายการรับสต็อคที่รอตรวจสอบทั้งหมด (pendingStockIn)
 * - ประวัติรับเข้าสต็อคล่าสุด (recentStockIn)
 * - ยอดขายและรายการขายวันนี้
 */
function handleGetInitData_() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const productsSheet = getRequiredSheet_(SHEETS.PRODUCTS, ss);
  const stockInSheet = getRequiredSheet_(SHEETS.STOCK_IN, ss);
  const salesSheet = getRequiredSheet_(SHEETS.SALES, ss);

  ensureStockInSchema_(stockInSheet);
  ensureProductFormulas_(productsSheet);

  const stockInRows = getDataRows_(stockInSheet, 12);
  const salesRows = getDataRows_(salesSheet, 7);

  // นับเข้าสต็อกพร้อมขายเฉพาะรายการที่ status === 'verified' เท่านั้น
  const verifiedInSumMap = {};
  const pendingInSumMap = {};

  stockInRows.forEach((r) => {
    const pid = String(r[2] || '').trim();
    const qty = Number(r[3]) || 0;
    if (!pid) return;

    const st = normalizeStockInStatus_(r[6]);
    if (st === 'verified') {
      verifiedInSumMap[pid] = (verifiedInSumMap[pid] || 0) + qty;
    } else if (st === 'pending') {
      pendingInSumMap[pid] = (pendingInSumMap[pid] || 0) + qty;
    }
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

    const totalIn = verifiedInSumMap[productId] || 0;
    const pendingIn = pendingInSumMap[productId] || 0;
    const totalSold = salesSumMap[productId] || 0;
    const stock = totalIn - totalSold;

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
      stock: stock,
    };

    products.push(item);
    productMap[productId] = item;
  });

  // 2. รายการรอตรวจสอบทั้งหมด (pendingStockIn) และประวัติรับเข้าล่าสุด (recentStockIn)
  const pendingStockIn = [];
  const recentStockIn = [];

  for (let i = stockInRows.length - 1; i >= 0; i--) {
    const r = stockInRows[i];
    const pid = String(r[2] || '').trim();
    if (!pid) continue;

    const qty = Number(r[3]) || 0;
    const st = normalizeStockInStatus_(r[6]);
    const origQty = r[7] !== '' && r[7] !== null ? Number(r[7]) || qty : qty;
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

    if (st === 'pending') {
      pendingStockIn.push(recordObj);
    }
    if (recentStockIn.length < 40) {
      recentStockIn.push(recordObj);
    }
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
    pendingStockIn: pendingStockIn,
    recentStockIn: recentStockIn,
    todaySales: todaySales,
    summary: {
      todaySalesAmount: todaySalesAmount,
      todayBillsCount: Object.keys(billKeys).length,
      todayRowsCount: todaySales.length,
      todayItemsQty: todayItemsQty,
      totalProducts: products.length,
      lowStockCount: lowStockCount,
      pendingStockInCount: pendingStockIn.length,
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
 * บันทึกรับสินค้าเข้าสต็อคลงแท็บ stock_in (สถานะเริ่มต้นเป็น pending รอผู้ขายกดยืนยัน)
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

  const stockInSheet = getRequiredSheet_(SHEETS.STOCK_IN);
  ensureStockInSchema_(stockInSheet);
  ensureProductFormulas_(productsSheet);

  const now = new Date();
  const dateStr = Utilities.formatDate(now, TIMEZONE, 'yyyy-MM-dd');
  const timeStr = Utilities.formatDate(now, TIMEZONE, 'HH:mm:ss');
  const recordedBy = authUser.name || authUser.username;
  const recordId = Utilities.getUuid();

  const nextRow = stockInSheet.getLastRow() + 1;
  stockInSheet.getRange(nextRow, 1, 1, 2).setNumberFormat('@');
  stockInSheet
    .getRange(nextRow, 1, 1, 12)
    .setValues([
      [
        dateStr,
        timeStr,
        productId,
        qty,
        note,
        recordedBy,
        'pending',
        qty,
        '',
        '',
        '',
        recordId,
      ],
    ]);

  SpreadsheetApp.flush();

  return {
    success: true,
    message:
      'บันทึกรับเข้า "' +
      String(foundProduct[1] || productId) +
      '" จำนวน ' +
      qty +
      ' ชิ้น (สถานะรอผู้ขายตรวจสอบยืนยัน)',
  };
}

/**
 * ผู้ขายตรวจสอบและยืนยันการรับสต็อค (สามารถปรับจำนวนได้ แต่ถ้าปรับต้องใส่หมายเหตุ)
 */
function handleVerifyStockIn_(payload, authUser) {
  const recordId = String(payload.record_id || '').trim();
  const newQty = Number(payload.qty);
  const verifyNote = String(payload.verify_note || '').trim();

  if (!recordId) {
    return { success: false, message: 'ไม่พบรหัสรายการรับสต็อคที่ต้องการยืนยัน' };
  }
  if (!Number.isFinite(newQty) || newQty <= 0 || Math.floor(newQty) !== newQty) {
    return { success: false, message: 'จำนวนที่ตรวจรับต้องเป็นจำนวนเต็มมากกว่า 0' };
  }

  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const stockInSheet = getRequiredSheet_(SHEETS.STOCK_IN, ss);
  const productsSheet = getRequiredSheet_(SHEETS.PRODUCTS, ss);
  ensureStockInSchema_(stockInSheet);

  const found = findStockInRowById_(stockInSheet, recordId);
  if (!found) {
    return {
      success: false,
      message: 'ไม่พบรายการรับสต็อคนี้ (อาจถูกลบหรือดำเนินการไปแล้ว)',
    };
  }

  const { rowIndex, rowValues } = found;
  const currentStatus = normalizeStockInStatus_(rowValues[6]);

  if (currentStatus !== 'pending') {
    return {
      success: false,
      message: 'รายการนี้ได้รับการตรวจสอบยืนยันไปแล้ว',
    };
  }

  const originalQty =
    rowValues[7] !== '' && rowValues[7] !== null
      ? Number(rowValues[7]) || Number(rowValues[3]) || 0
      : Number(rowValues[3]) || 0;

  // บังคับใส่หมายเหตุหากมีการปรับเปลี่ยนจำนวนจากยอดเดิม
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

  // อัปเดตคอลัมน์ D (qty) และคอลัมน์ G-L (status, original_qty, verified_by, verified_at, verify_note, record_id)
  stockInSheet.getRange(rowIndex, 4).setValue(newQty);
  stockInSheet.getRange(rowIndex, 10).setNumberFormat('@');
  stockInSheet
    .getRange(rowIndex, 7, 1, 6)
    .setValues([['verified', originalQty, verifiedBy, verifiedAt, verifyNote, recordId]]);

  ensureProductFormulas_(productsSheet);
  SpreadsheetApp.flush();

  const adjustedMsg =
    newQty !== originalQty
      ? ' (ปรับจำนวนจาก ' + originalQty + ' เป็น ' + newQty + ' ชิ้น)'
      : ' จำนวน ' + newQty + ' ชิ้น';

  return {
    success: true,
    message: 'ยืนยันรับสินค้าเข้าสต็อคเรียบร้อยแล้ว' + adjustedMsg,
  };
}

/**
 * ผู้ขายลบรายการรับสต็อคที่ยังรอตรวจสอบ (pending)
 */
function handleDeleteStockIn_(payload) {
  const recordId = String(payload.record_id || '').trim();
  if (!recordId) {
    return { success: false, message: 'ไม่พบรหัสรายการรับสต็อคที่ต้องการลบ' };
  }

  const stockInSheet = getRequiredSheet_(SHEETS.STOCK_IN);
  ensureStockInSchema_(stockInSheet);

  const found = findStockInRowById_(stockInSheet, recordId);
  if (!found) {
    return {
      success: false,
      message: 'ไม่พบรายการรับสต็อคนี้ (อาจถูกลบไปแล้ว)',
    };
  }

  const currentStatus = normalizeStockInStatus_(found.rowValues[6]);
  if (currentStatus !== 'pending') {
    return {
      success: false,
      message: 'ไม่สามารถลบรายการที่ยืนยันรับเข้าสต็อคไปแล้วได้',
    };
  }

  stockInSheet.deleteRow(found.rowIndex);
  SpreadsheetApp.flush();

  return {
    success: true,
    message: 'ลบรายการรอตรวจรับสต็อคเรียบร้อยแล้ว',
  };
}

/**
 * บันทึกการขายสินค้าลงแท็บ sales (รองรับหลายรายการใน 1 บิล)
 * - ตรวจสอบสต็อกคงเหลือจริง (นับเฉพาะ stock_in ที่ verified แล้วเท่านั้น)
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

  ensureStockInSchema_(stockInSheet);

  // คำนวณสต็อกคงเหลือจริงจาก stock_in (เฉพาะ verified) หักลบ sales
  const stockMap = {};
  getDataRows_(stockInSheet, 7).forEach((r) => {
    const pid = String(r[2] || '').trim();
    const q = Number(r[3]) || 0;
    const st = normalizeStockInStatus_(r[6]);
    if (pid && st === 'verified') {
      stockMap[pid] = (stockMap[pid] || 0) + q;
    }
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

  const pids = Object.keys(aggregatedQty);
  for (let i = 0; i < pids.length; i++) {
    const pid = pids[i];
    const reqQty = aggregatedQty[pid];
    const prod = productInfoMap[pid];
    if (reqQty > prod.availableStock) {
      return {
        success: false,
        message:
          'สต็อกพร้อมขายของ "' +
          prod.name +
          '" ไม่เพียงพอ (คงเหลือที่ยืนยันแล้ว ' +
          prod.availableStock +
          ' ชิ้น แต่ต้องการขาย ' +
          reqQty +
          ' ชิ้น)',
      };
    }
  }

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

function normalizeStockInStatus_(rawStatus) {
  const s = String(rawStatus || '').trim().toLowerCase();
  if (s === 'pending') return 'pending';
  // กรณีข้อมูลเก่าก่อนเพิ่มฟีเจอร์ตรวจสอบ (ช่อง status ว่าง) ถือว่า verified แล้ว
  return 'verified';
}

/**
 * ตรวจสอบหัวตาราง stock_in ให้ครบ 12 คอลัมน์ และเติมค่าเริ่มต้นให้แถวข้อมูลเก่าที่ยังไม่มี status / record_id
 */
function ensureStockInSchema_(stockInSheet) {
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
  const lastRow = stockInSheet.getLastRow();
  if (lastRow < 2) return null;

  const rows = stockInSheet.getRange(2, 1, lastRow - 1, 12).getValues();
  for (let i = 0; i < rows.length; i++) {
    const rowId = String(rows[i][11] || '').trim() || 'ROW_' + (i + 2);
    if (rowId === recordId) {
      return {
        rowIndex: i + 2,
        rowValues: rows[i],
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
  const f2Formula = String(productsSheet.getRange('F2').getFormula() || '').trim();
  const g2Formula = String(productsSheet.getRange('G2').getFormula() || '').trim();
  const h2Formula = String(productsSheet.getRange('H2').getFormula() || '').trim();

  // อัปเกรดสูตร F2 ให้นับเฉพาะ stock_in ที่ status = "verified" อัตโนมัติ
  if (!f2Formula || f2Formula.indexOf('verified') === -1) {
    productsSheet.getRange('F2').setFormula(VERIFIED_TOTAL_IN_FORMULA);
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

/**
 * ฟังก์ชันช่วยตั้งค่าเริ่มต้นทั้ง 4 แท็บใน Google Sheets อัตโนมัติ (เลือกกดรันครั้งเดียวใน Apps Script ได้เลย)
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
      headers: STOCK_IN_HEADERS,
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

  const stockInSheet = ss.getSheetByName(SHEETS.STOCK_IN);
  ensureStockInSchema_(stockInSheet);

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
