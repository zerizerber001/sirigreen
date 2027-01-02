/**
 * ============================================================================
 * Sirigreen Multi-Branch POS & Stock Management - Google Apps Script Backend
 * ============================================================================
 * โครงสร้างฐานข้อมูล Google Sheets (6 แท็บ - แยกสินค้า สต็อค และการขายตามสาขา):
 * 1. branches  : branch_id | name | note | status
 * 2. users     : username | password_hash | name | role (admin / sale / pack) | status | branch_ids
 * 3. products  : product_id | branch_id | name | type | price | status | total_in | total_sold | stock | total_out
 * 4. stock_in  : date | time | branch_id | product_id | qty | note | recorded_by | status | original_qty | verified_by | verified_at | verify_note | record_id
 * 5. sales     : date | time | branch_id | product_id | qty | unit_price | total_price | seller | discount | bill_id | status | edited_by | edited_at
 * 6. stock_out : date | time | branch_id | product_id | qty | reason | note | recorded_by
 */

const TIMEZONE = 'Asia/Bangkok';
const TOKEN_TTL_SECONDS = 21600; // 6 ชั่วโมง
const SCHEMA_CACHE_KEY = 'SIRIGREEN_MB_SCHEMA_V1';
const INIT_CACHE_PREFIX = 'SIRIGREEN_MB_INIT_V1_';
const INIT_CACHE_TTL_SECONDS = 300; // 5 นาที (แยกแคชรายสาขา)
const DEFAULT_PAGE_SIZE = 10;

const SHEETS = {
  BRANCHES: 'branches',
  USERS: 'users',
  PRODUCTS: 'products',
  STOCK_IN: 'stock_in',
  SALES: 'sales',
  STOCK_OUT: 'stock_out',
};

const BRANCH_HEADERS = ['branch_id', 'name', 'note', 'status'];

const USER_HEADERS = [
  'username',
  'password_hash',
  'name',
  'role',
  'status',
  'branch_ids',
];

const PRODUCT_HEADERS = [
  'product_id',
  'branch_id',
  'name',
  'type',
  'price',
  'status',
  'total_in',
  'total_sold',
  'stock',
  'total_out',
];

const STOCK_IN_HEADERS = [
  'date',
  'time',
  'branch_id',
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
  'branch_id',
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
  'branch_id',
  'product_id',
  'qty',
  'reason',
  'note',
  'recorded_by',
];

// สูตรคำนวณสต็อกในชีต products (คอลัมน์ G, H, I, J) แยกตามรหัสสินค้าและสาขา
const FORMULA_TOTAL_IN =
  '=MAP(A2:A, B2:B, LAMBDA(id, br, IF(id="", "", SUMIFS(stock_in!E2:E, stock_in!D2:D, id, stock_in!C2:C, br, stock_in!H2:H, "verified"))))';
const FORMULA_TOTAL_SOLD =
  '=MAP(A2:A, B2:B, LAMBDA(id, br, IF(id="", "", SUMIFS(sales!E2:E, sales!D2:D, id, sales!C2:C, br, sales!K2:K, "completed"))))';
const FORMULA_STOCK_BAL = '=ARRAYFORMULA(IF(A2:A="","",G2:G-H2:H-J2:J))';
const FORMULA_TOTAL_OUT =
  '=MAP(A2:A, B2:B, LAMBDA(id, br, IF(id="", "", SUMIFS(stock_out!E2:E, stock_out!D2:D, id, stock_out!C2:C, br))))';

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

function putChunkedCache_(key, obj, ttlSeconds) {
  try {
    const cache = CacheService.getScriptCache();
    const json = JSON.stringify(obj);
    const gz = Utilities.gzip(
      Utilities.newBlob(json, 'application/json', 'd.json')
    );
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
    // ignore cache error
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

function clearBranchInitCache_(branchId) {
  try {
    if (!branchId) return;
    CacheService.getScriptCache().remove(INIT_CACHE_PREFIX + branchId + '_meta');
  } catch (e) {
    // ignore
  }
}

function doGet() {
  return jsonResponse_({
    success: true,
    service: 'Sirigreen Multi-Branch POS & Stock API',
    status: 'online',
    timestamp: Utilities.formatDate(
      new Date(),
      TIMEZONE,
      "yyyy-MM-dd'T'HH:mm:ssXXX"
    ),
  });
}

function doPost(e) {
  REQ_SHEET_MEMO_ = {};
  try {
    if (!e || !e.postData || !e.postData.contents) {
      return jsonResponse_({
        success: false,
        message: 'ไม่พบข้อมูลคำสั่ง (Empty payload)',
      });
    }

    const payload = JSON.parse(e.postData.contents);
    const action = String(payload.action || '').trim();

    if (!action) {
      return jsonResponse_({ success: false, message: 'กรุณาระบุ action' });
    }

    if (action === 'login') {
      return jsonResponse_(handleLogin_(payload));
    }

    const authUser = verifyToken_(payload.token);
    if (!authUser) {
      return jsonResponse_({
        success: false,
        code: 'UNAUTHORIZED',
        message: 'เซสชันหมดอายุหรือไม่ถูกต้อง กรุณาเข้าสู่ระบบใหม่อีกครั้ง',
      });
    }

    const ss = SpreadsheetApp.getActiveSpreadsheet();
    ensureSchemasFast_(ss, Boolean(payload.forceSchemaCheck));
    const userContext = getLiveUserContext_(ss, authUser.username);
    if (!userContext || userContext.status !== 'active') {
      return jsonResponse_({
        success: false,
        code: 'UNAUTHORIZED',
        message: 'บัญชีผู้ใช้นี้ถูกปิดการใช้งานหรือไม่พบในระบบ',
      });
    }

    const userRole = userContext.role;

    // กลุ่มคำสั่งจัดการสาขาและผูกผู้ใช้ (เฉพาะ Admin)
    if (action === 'get_branch_management') {
      if (!hasRole_(userRole, ['admin'])) {
        return jsonResponse_(forbiddenResponse_(userRole));
      }
      return jsonResponse_(handleGetBranchManagement_(ss));
    }

    if (action === 'save_branch') {
      if (!hasRole_(userRole, ['admin'])) {
        return jsonResponse_(forbiddenResponse_(userRole));
      }
      return jsonResponse_(
        withScriptLock_(() => handleSaveBranch_(ss, payload))
      );
    }

    if (action === 'save_user_account') {
      if (!hasRole_(userRole, ['admin'])) {
        return jsonResponse_(forbiddenResponse_(userRole));
      }
      return jsonResponse_(
        withScriptLock_(() => handleSaveUserAccount_(ss, payload, userContext))
      );
    }

    if (action === 'get_my_branches') {
      return jsonResponse_({
        success: true,
        branches: userContext.allowedBranches,
      });
    }

    // คำสั่งปฏิบัติงานหน้าร้านทั้งหมด ต้องระบุ branch_id และตรวจสอบสิทธิ์สาขาของผู้ใช้เสมอ
    const branchId = String(payload.branch_id || '').trim();
    const branchCheck = verifyUserBranchAccess_(userContext, branchId);
    if (!branchCheck.allowed) {
      return jsonResponse_({
        success: false,
        code: 'FORBIDDEN_BRANCH',
        message: branchCheck.message,
      });
    }

    switch (action) {
      case 'get_init_data':
        return jsonResponse_(
          handleGetInitData_(
            ss,
            branchId,
            userContext.allowedBranches,
            Boolean(payload.forceSchemaCheck)
          )
        );

      case 'save_product':
        if (!hasRole_(userRole, ['admin', 'pack'])) {
          return jsonResponse_(forbiddenResponse_(userRole));
        }
        return jsonResponse_(
          withScriptLock_(() => handleSaveProduct_(ss, branchId, payload))
        );

      case 'copy_branch_products':
        if (!hasRole_(userRole, ['admin'])) {
          return jsonResponse_(forbiddenResponse_(userRole));
        }
        return jsonResponse_(
          withScriptLock_(() => handleCopyBranchProducts_(ss, branchId, payload))
        );

      case 'add_stock_in':
        if (!hasRole_(userRole, ['admin', 'pack'])) {
          return jsonResponse_(forbiddenResponse_(userRole));
        }
        return jsonResponse_(
          withScriptLock_(() =>
            handleAddStockIn_(ss, branchId, payload, userContext)
          )
        );

      case 'verify_stock_in':
        if (!hasRole_(userRole, ['admin', 'sale'])) {
          return jsonResponse_(forbiddenResponse_(userRole));
        }
        return jsonResponse_(
          withScriptLock_(() =>
            handleVerifyStockIn_(ss, branchId, payload, userContext)
          )
        );

      case 'delete_stock_in':
        if (!hasRole_(userRole, ['admin', 'sale'])) {
          return jsonResponse_(forbiddenResponse_(userRole));
        }
        return jsonResponse_(
          withScriptLock_(() => handleDeleteStockIn_(ss, branchId, payload))
        );

      case 'save_sale':
        if (!hasRole_(userRole, ['admin', 'sale'])) {
          return jsonResponse_(forbiddenResponse_(userRole));
        }
        return jsonResponse_(
          withScriptLock_(() =>
            handleSaveSale_(ss, branchId, payload, userContext)
          )
        );

      case 'get_sales_bills':
        if (!hasRole_(userRole, ['admin', 'sale'])) {
          return jsonResponse_(forbiddenResponse_(userRole));
        }
        return jsonResponse_(handleGetSalesBills_(ss, branchId, payload));

      case 'get_bill_detail':
        if (!hasRole_(userRole, ['admin', 'sale'])) {
          return jsonResponse_(forbiddenResponse_(userRole));
        }
        return jsonResponse_(handleGetBillDetail_(ss, branchId, payload));

      case 'update_sale_bill':
        if (!hasRole_(userRole, ['admin'])) {
          return jsonResponse_(forbiddenResponse_(userRole));
        }
        return jsonResponse_(
          withScriptLock_(() =>
            handleUpdateSaleBill_(ss, branchId, payload, userContext)
          )
        );

      case 'cancel_sale_bill':
        if (!hasRole_(userRole, ['admin'])) {
          return jsonResponse_(forbiddenResponse_(userRole));
        }
        return jsonResponse_(
          withScriptLock_(() =>
            handleCancelSaleBill_(ss, branchId, payload, userContext)
          )
        );

      case 'add_stock_out':
        if (!hasRole_(userRole, ['admin'])) {
          return jsonResponse_(forbiddenResponse_(userRole));
        }
        return jsonResponse_(
          withScriptLock_(() =>
            handleAddStockOut_(ss, branchId, payload, userContext)
          )
        );

      case 'get_stock_history':
        if (payload.historyType === 'out' && !hasRole_(userRole, ['admin'])) {
          return jsonResponse_(forbiddenResponse_(userRole));
        }
        return jsonResponse_(handleGetStockHistory_(ss, branchId, payload));

      case 'get_sales_report':
        if (!hasRole_(userRole, ['admin'])) {
          return jsonResponse_(forbiddenResponse_(userRole));
        }
        return jsonResponse_(handleGetSalesReport_(ss, branchId, payload));

      default:
        return jsonResponse_({
          success: false,
          message: 'ไม่รู้จักคำสั่ง action: ' + action,
        });
    }
  } catch (err) {
    return jsonResponse_({
      success: false,
      message:
        err && err.message ? err.message : 'เกิดข้อผิดพลาดภายในเซิร์ฟเวอร์',
    });
  }
}

/* ============================================================================
 * Authentication & User-Branch Access Control
 * ========================================================================== */

function handleLogin_(payload) {
  const usernameInput = String(payload.username || '').trim();
  const passwordInput = String(payload.password || '');

  if (!usernameInput || !passwordInput) {
    return {
      success: false,
      message: 'กรุณากรอกชื่อผู้ใช้และรหัสผ่านให้ครบถ้วน',
    };
  }

  const ss = SpreadsheetApp.getActiveSpreadsheet();
  ensureSchemasFast_(ss, false);

  const usersSheet = getRequiredSheet_(SHEETS.USERS, ss);
  const allValues = readSheetValues_(usersSheet);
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
        return {
          success: false,
          message: 'บัญชีผู้ใช้นี้ถูกระงับการใช้งาน (inactive)',
        };
      }

      const userContext = getLiveUserContext_(ss, username);
      if (
        userContext.role !== 'admin' &&
        userContext.allowedBranches.length === 0
      ) {
        return {
          success: false,
          message:
            'บัญชีนี้ยังไม่ได้ผูกกับสาขาที่เปิดใช้งาน กรุณาให้ผู้ดูแลระบบ (Admin) ผูกสาขาให้ก่อน',
        };
      }

      const userObj = {
        username: userContext.username,
        name: userContext.name,
        role: userContext.role,
        branch_ids: userContext.branchIds,
      };

      const token = Utilities.getUuid();
      CacheService.getScriptCache().put(
        'AUTH_' + token,
        JSON.stringify({
          username: userObj.username,
          name: userObj.name,
          role: userObj.role,
        }),
        TOKEN_TTL_SECONDS
      );

      const response = {
        success: true,
        token: token,
        user: userObj,
        branches: userContext.allowedBranches,
      };

      // หากผู้ใช้มีแค่ 1 สาขา แนบ initData ของสาขานั้นไปพร้อม Login ทันที (ไม่ต้องรอโหลดซ้ำ)
      if (userContext.allowedBranches.length === 1) {
        try {
          const singleBranchId = userContext.allowedBranches[0].branch_id;
          response.autoBranch = userContext.allowedBranches[0];
          response.initData = handleGetInitData_(
            ss,
            singleBranchId,
            userContext.allowedBranches,
            false
          );
        } catch (e) {
          // fallback ให้หน้าเว็บดึงต่อเองได้
        }
      }

      return response;
    }
  }

  return { success: false, message: 'ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง' };
}

function getAllBranchesList_(ss) {
  const branchesSheet = ensureBranchesSheet_(ss);
  const rows = readSheetValues_(branchesSheet);
  const list = [];

  for (let i = 1; i < rows.length; i++) {
    const bid = String(rows[i][0] || '').trim();
    if (!bid) continue;
    list.push({
      branch_id: bid,
      name: String(rows[i][1] || bid).trim(),
      note: String(rows[i][2] || '').trim(),
      status:
        String(rows[i][3] || 'active').trim().toLowerCase() === 'inactive'
          ? 'inactive'
          : 'active',
    });
  }
  return list;
}

function parseBranchIds_(rawStr) {
  return String(rawStr || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}

function getLiveUserContext_(ss, usernameTarget) {
  const usersSheet = getRequiredSheet_(SHEETS.USERS, ss);
  const allUsers = readSheetValues_(usersSheet);
  const allBranches = getAllBranchesList_(ss);
  const activeBranches = allBranches.filter((b) => b.status === 'active');

  for (let i = 1; i < allUsers.length; i++) {
    const r = allUsers[i];
    const uname = String(r[0] || '').trim();
    if (!uname) continue;

    if (uname.toLowerCase() === String(usernameTarget || '').trim().toLowerCase()) {
      const role = normalizeRole_(r[3]);
      const status =
        String(r[4] || 'active').trim().toLowerCase() === 'inactive'
          ? 'inactive'
          : 'active';
      const assignedIds = parseBranchIds_(r[5]);

      // Admin เข้าทำงานได้ทุกสาขาที่เปิดใช้งาน ส่วน role อื่นเห็นเฉพาะสาขาที่ผูกไว้และ active
      const allowedBranches =
        role === 'admin'
          ? activeBranches
          : activeBranches.filter((b) => assignedIds.indexOf(b.branch_id) !== -1);

      return {
        username: uname,
        name: String(r[2] || uname).trim(),
        role: role,
        status: status,
        branchIds: assignedIds,
        allowedBranches: allowedBranches,
      };
    }
  }
  return null;
}

function verifyUserBranchAccess_(userContext, branchId) {
  if (!branchId) {
    return { allowed: false, message: 'กรุณาเลือกสาขาที่ต้องการทำงานก่อน' };
  }
  const found = userContext.allowedBranches.find(
    (b) => b.branch_id === branchId
  );
  if (!found) {
    return {
      allowed: false,
      message: 'คุณไม่มีสิทธิ์เข้าถึงสาขา ' + branchId + ' หรือสาขานี้ถูกปิดใช้งาน',
    };
  }
  return { allowed: true, branch: found };
}

/* ============================================================================
 * Branch Management & User-Branch Assignment (Admin Only)
 * ========================================================================== */

function handleGetBranchManagement_(ss) {
  const branches = getAllBranchesList_(ss);
  const usersSheet = getRequiredSheet_(SHEETS.USERS, ss);
  const userRows = readSheetValues_(usersSheet);
  const users = [];

  for (let i = 1; i < userRows.length; i++) {
    const r = userRows[i];
    const username = String(r[0] || '').trim();
    if (!username) continue;
    users.push({
      username: username,
      name: String(r[2] || username).trim(),
      role: normalizeRole_(r[3]),
      status:
        String(r[4] || 'active').trim().toLowerCase() === 'inactive'
          ? 'inactive'
          : 'active',
      branch_ids: parseBranchIds_(r[5]),
    });
  }

  return {
    success: true,
    branches: branches,
    users: users,
  };
}

function handleSaveBranch_(ss, payload) {
  const branchIdInput = String(payload.branch_id || '').trim();
  const name = String(payload.name || '').trim();
  const note = String(payload.note || '').trim();
  const status =
    String(payload.status || 'active').trim().toLowerCase() === 'inactive'
      ? 'inactive'
      : 'active';

  if (!name) {
    return { success: false, message: 'กรุณาระบุชื่อสาขา' };
  }

  const sheet = ensureBranchesSheet_(ss);
  const allRows = readSheetValues_(sheet);

  // ป้องกันการปิดสาขาที่เปิดใช้งานอยู่เป็นสาขาสุดท้าย
  if (branchIdInput && status === 'inactive') {
    const activeOthers = allRows.slice(1).filter((r) => {
      const bid = String(r[0] || '').trim();
      const st = String(r[3] || 'active').trim().toLowerCase();
      return bid && bid !== branchIdInput && st !== 'inactive';
    });
    if (activeOthers.length === 0) {
      return {
        success: false,
        message: 'ต้องมีสาขาที่เปิดใช้งาน (active) อย่างน้อย 1 สาขาในระบบ',
      };
    }
  }

  if (branchIdInput) {
    for (let i = 1; i < allRows.length; i++) {
      if (String(allRows[i][0] || '').trim() === branchIdInput) {
        sheet
          .getRange(i + 1, 1, 1, 4)
          .setValues([[branchIdInput, name, note, status]]);
        invalidateSheetMemo_([SHEETS.BRANCHES]);
        clearBranchInitCache_(branchIdInput);
        return {
          success: true,
          message: 'อัปเดตข้อมูลสาขา ' + branchIdInput + ' เรียบร้อยแล้ว',
          managementData: handleGetBranchManagement_(ss),
        };
      }
    }
    return { success: false, message: 'ไม่พบรหัสสาขา ' + branchIdInput };
  }

  let maxNum = 0;
  let insertRow = 2;
  for (let i = 1; i < allRows.length; i++) {
    const bid = String(allRows[i][0] || '').trim();
    if (bid) {
      insertRow = i + 2;
      const match = bid.match(/^BR(\d+)$/i);
      if (match) {
        const n = parseInt(match[1], 10);
        if (n > maxNum) maxNum = n;
      }
    }
  }

  const nextId = 'BR' + Utilities.formatString('%02d', maxNum + 1);
  sheet.getRange(insertRow, 1, 1, 4).setValues([[nextId, name, note, status]]);
  invalidateSheetMemo_([SHEETS.BRANCHES]);

  return {
    success: true,
    message: 'เพิ่มสาขาใหม่ ' + nextId + ' (' + name + ') เรียบร้อยแล้ว',
    branch_id: nextId,
    managementData: handleGetBranchManagement_(ss),
  };
}

function handleSaveUserAccount_(ss, payload, currentAdmin) {
  const isNew = Boolean(payload.is_new);
  const username = String(payload.username || '').trim();
  const password = String(payload.password || '');
  const name = String(payload.name || '').trim();
  const role = normalizeRole_(payload.role);
  const status =
    String(payload.status || 'active').trim().toLowerCase() === 'inactive'
      ? 'inactive'
      : 'active';
  const branchIdsArr = Array.isArray(payload.branch_ids)
    ? payload.branch_ids.map((s) => String(s || '').trim()).filter(Boolean)
    : parseBranchIds_(payload.branch_ids);

  if (!username) return { success: false, message: 'กรุณาระบุชื่อผู้ใช้ (username)' };
  if (!name) return { success: false, message: 'กรุณาระบุชื่อ-นามสกุลผู้ใช้งาน' };
  if (role !== 'admin' && branchIdsArr.length === 0) {
    return {
      success: false,
      message: 'กรุณาเลือกผูกสาขาอย่างน้อย 1 สาขาสำหรับพนักงานตำแหน่ง ' + role,
    };
  }

  // ป้องกัน Admin เผลอระงับบัญชีตัวเองหรือลดสิทธิ์ตัวเองจนล็อกระบบ
  if (
    !isNew &&
    username.toLowerCase() === currentAdmin.username.toLowerCase() &&
    (status !== 'active' || role !== 'admin')
  ) {
    return {
      success: false,
      message: 'ไม่สามารถปิดการใช้งานหรือลดสิทธิ์บัญชี Admin ที่คุณกำลังล็อกอินอยู่ได้',
    };
  }

  const usersSheet = getRequiredSheet_(SHEETS.USERS, ss);
  const allRows = readSheetValues_(usersSheet);
  const branchIdsStr = role === 'admin' ? '' : branchIdsArr.join(',');

  let foundRowIdx = -1;
  let existingHash = '';
  for (let i = 1; i < allRows.length; i++) {
    const u = String(allRows[i][0] || '').trim();
    if (u && u.toLowerCase() === username.toLowerCase()) {
      foundRowIdx = i + 1;
      existingHash = String(allRows[i][1] || '').trim();
      break;
    }
  }

  if (isNew) {
    if (foundRowIdx !== -1) {
      return {
        success: false,
        message: 'มีชื่อผู้ใช้ "' + username + '" อยู่ในระบบแล้ว',
      };
    }
    if (!password || password.length < 4) {
      return {
        success: false,
        message: 'กรุณาตั้งรหัสผ่านสำหรับผู้ใช้ใหม่อย่างน้อย 4 ตัวอักษร',
      };
    }
    const newRow = usersSheet.getLastRow() + 1;
    usersSheet
      .getRange(newRow, 1, 1, 6)
      .setValues([
        [username, sha256Hex_(password), name, role, status, branchIdsStr],
      ]);
    invalidateSheetMemo_([SHEETS.USERS]);

    return {
      success: true,
      message: 'เพิ่มผู้ใช้งาน "' + name + '" เรียบร้อยแล้ว',
      managementData: handleGetBranchManagement_(ss),
    };
  }

  if (foundRowIdx === -1) {
    return { success: false, message: 'ไม่พบบัญชีผู้ใช้ "' + username + '"' };
  }

  const finalHash = password ? sha256Hex_(password) : existingHash;
  usersSheet
    .getRange(foundRowIdx, 1, 1, 6)
    .setValues([[username, finalHash, name, role, status, branchIdsStr]]);
  invalidateSheetMemo_([SHEETS.USERS]);

  return {
    success: true,
    message: 'บันทึกข้อมูลและสิทธิ์สาขาของ "' + name + '" เรียบร้อยแล้ว',
    managementData: handleGetBranchManagement_(ss),
  };
}

/* ============================================================================
 * Branch-Scoped Init Data & Store Operations
 * ========================================================================== */

function handleGetInitData_(ss, branchId, allowedBranches, forceRefresh) {
  const todayStr = Utilities.formatDate(new Date(), TIMEZONE, 'yyyy-MM-dd');
  const cacheKey = INIT_CACHE_PREFIX + branchId;

  if (!forceRefresh) {
    const cached = getChunkedCache_(cacheKey);
    if (cached && cached.success && cached.today === todayStr) {
      cached.branches = allowedBranches;
      return cached;
    }
  }

  const built = buildInitDataFromSheets_(ss, branchId);
  built.branches = allowedBranches;
  return built;
}

function buildInitDataFromSheets_(ss, branchId, dirtySheets) {
  if (dirtySheets) invalidateSheetMemo_(dirtySheets);
  const result = computeInitDataForBranch_(ss, branchId);
  putChunkedCache_(INIT_CACHE_PREFIX + branchId, result, INIT_CACHE_TTL_SECONDS);
  return result;
}

function computeInitDataForBranch_(ss, branchId) {
  const productsSheet = getRequiredSheet_(SHEETS.PRODUCTS, ss);
  const stockInSheet = getRequiredSheet_(SHEETS.STOCK_IN, ss);
  const salesSheet = getRequiredSheet_(SHEETS.SALES, ss);
  const stockOutSheet = getRequiredSheet_(SHEETS.STOCK_OUT, ss);

  const productAll = readSheetValues_(productsSheet);
  const stockInAll = readSheetValues_(stockInSheet);
  const salesAll = readSheetValues_(salesSheet);
  const stockOutAll = readSheetValues_(stockOutSheet);

  const verifiedInSumMap = {};
  const pendingInSumMap = {};

  for (let i = 1; i < stockInAll.length; i++) {
    const r = stockInAll[i];
    if (String(r[2] || '').trim() !== branchId) continue;
    const pid = String(r[3] || '').trim();
    if (!pid) continue;
    const qty = Number(r[4]) || 0;
    const st = normalizeStockInStatus_(r[7]);
    if (st === 'verified') {
      verifiedInSumMap[pid] = (verifiedInSumMap[pid] || 0) + qty;
    } else {
      pendingInSumMap[pid] = (pendingInSumMap[pid] || 0) + qty;
    }
  }

  const salesSumMap = {};
  for (let i = 1; i < salesAll.length; i++) {
    const r = salesAll[i];
    if (String(r[2] || '').trim() !== branchId) continue;
    const pid = String(r[3] || '').trim();
    if (!pid) continue;
    if (normalizeSaleStatus_(r[10]) === 'completed') {
      salesSumMap[pid] = (salesSumMap[pid] || 0) + (Number(r[4]) || 0);
    }
  }

  const stockOutSumMap = {};
  for (let i = 1; i < stockOutAll.length; i++) {
    const r = stockOutAll[i];
    if (String(r[2] || '').trim() !== branchId) continue;
    const pid = String(r[3] || '').trim();
    if (pid) {
      stockOutSumMap[pid] = (stockOutSumMap[pid] || 0) + (Number(r[4]) || 0);
    }
  }

  const products = [];
  const productMap = {};

  for (let i = 1; i < productAll.length; i++) {
    const r = productAll[i];
    const productId = String(r[0] || '').trim();
    const rowBranch = String(r[1] || '').trim();
    if (!productId || rowBranch !== branchId) continue;

    const totalIn = verifiedInSumMap[productId] || 0;
    const pendingIn = pendingInSumMap[productId] || 0;
    const totalSold = salesSumMap[productId] || 0;
    const totalOut = stockOutSumMap[productId] || 0;
    const stock = totalIn - totalSold - totalOut;

    const item = {
      product_id: productId,
      branch_id: branchId,
      name: String(r[2] || '').trim(),
      category: String(r[3] || 'ทั่วไป').trim() || 'ทั่วไป',
      price: Number(r[4]) || 0,
      status:
        String(r[5] || 'active').trim().toLowerCase() === 'inactive'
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

  for (let i = stockInAll.length - 1; i >= 1; i--) {
    const r = stockInAll[i];
    if (String(r[2] || '').trim() !== branchId) continue;
    const pid = String(r[3] || '').trim();
    if (!pid) continue;
    totalStockInCount++;

    const qty = Number(r[4]) || 0;
    const st = normalizeStockInStatus_(r[7]);
    const origQty =
      r[8] !== '' && r[8] !== null && r[8] !== undefined
        ? Number(r[8]) || qty
        : qty;
    const recId = String(r[12] || '').trim() || 'ROW_' + (i + 1);

    const recordObj = {
      record_id: recId,
      row_number: i + 1,
      branch_id: branchId,
      date: formatSheetDate_(r[0]),
      time: formatSheetTime_(r[1]),
      product_id: pid,
      product_name: productMap[pid] ? productMap[pid].name : pid,
      category: productMap[pid] ? productMap[pid].category : '-',
      current_stock: productMap[pid] ? productMap[pid].stock : 0,
      qty: qty,
      original_qty: origQty,
      note: String(r[5] || ''),
      recorded_by: String(r[6] || '-'),
      status: st,
      verified_by: String(r[9] || ''),
      verified_at: formatSheetDateTime_(r[10]),
      verify_note: String(r[11] || ''),
    };

    if (st === 'pending') pendingStockIn.push(recordObj);
    if (recentStockIn.length < DEFAULT_PAGE_SIZE) recentStockIn.push(recordObj);
  }

  const recentStockOut = [];
  let totalStockOutCount = 0;
  for (let i = stockOutAll.length - 1; i >= 1; i--) {
    const r = stockOutAll[i];
    if (String(r[2] || '').trim() !== branchId) continue;
    const pid = String(r[3] || '').trim();
    if (!pid) continue;
    totalStockOutCount++;

    if (recentStockOut.length < DEFAULT_PAGE_SIZE) {
      recentStockOut.push({
        branch_id: branchId,
        date: formatSheetDate_(r[0]),
        time: formatSheetTime_(r[1]),
        product_id: pid,
        product_name: productMap[pid] ? productMap[pid].name : pid,
        category: productMap[pid] ? productMap[pid].category : '-',
        qty: Number(r[4]) || 0,
        reason: String(r[5] || '-'),
        note: String(r[6] || ''),
        recorded_by: String(r[7] || '-'),
      });
    }
  }

  const todayStr = Utilities.formatDate(new Date(), TIMEZONE, 'yyyy-MM-dd');
  const todaySales = [];
  let todaySalesAmount = 0;
  let todayDiscountAmount = 0;
  let todayItemsQty = 0;
  const billKeys = {};

  for (let i = salesAll.length - 1; i >= 1; i--) {
    const r = salesAll[i];
    if (String(r[2] || '').trim() !== branchId) continue;
    const pid = String(r[3] || '').trim();
    if (!pid) continue;

    const rowDate = formatSheetDate_(r[0]);
    if (rowDate !== todayStr) continue;

    const rowTime = formatSheetTime_(r[1]);
    const qty = Number(r[4]) || 0;
    const unitPrice = Number(r[5]) || 0;
    const discount = Number(r[8]) || 0;
    const grossPrice = qty * unitPrice;
    const totalPrice =
      r[6] !== '' && r[6] !== null && r[6] !== undefined
        ? Number(r[6]) || 0
        : Math.max(0, grossPrice - discount);
    const seller = String(r[7] || '-');
    const billId =
      String(r[9] || '').trim() ||
      buildFallbackBillId_(branchId, rowDate, rowTime);
    const saleStatus = normalizeSaleStatus_(r[10]);
    const editedBy = String(r[11] || '').trim();
    const editedAt = formatSheetDateTime_(r[12]);

    if (saleStatus === 'completed') {
      todaySalesAmount += totalPrice;
      todayDiscountAmount += discount;
      todayItemsQty += qty;
      billKeys[billId] = true;
    }

    todaySales.push({
      bill_id: billId,
      branch_id: branchId,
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
    branch_id: branchId,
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

function handleSaveProduct_(ss, branchId, payload) {
  const productIdInput = String(payload.product_id || '').trim();
  const name = String(payload.name || '').trim();
  const category = String(payload.category || 'พร้อมทาน').trim() || 'พร้อมทาน';
  const price = Number(payload.price);
  const status =
    String(payload.status || 'active').trim().toLowerCase() === 'inactive'
      ? 'inactive'
      : 'active';

  if (!name) return { success: false, message: 'กรุณาระบุชื่อสินค้า' };
  if (isNaN(price) || price < 0) {
    return {
      success: false,
      message: 'ราคาสินค้าต้องเป็นตัวเลขตั้งแต่ 0 ขึ้นไป',
    };
  }

  const sheet = getRequiredSheet_(SHEETS.PRODUCTS, ss);
  const allRows = readSheetValues_(sheet);

  if (productIdInput) {
    for (let i = 1; i < allRows.length; i++) {
      const rowPid = String(allRows[i][0] || '').trim();
      const rowBid = String(allRows[i][1] || '').trim();
      if (rowPid === productIdInput && rowBid === branchId) {
        sheet
          .getRange(i + 1, 1, 1, 6)
          .setValues([[productIdInput, branchId, name, category, price, status]]);
        return {
          success: true,
          message: 'อัปเดตข้อมูลสินค้า ' + productIdInput + ' เรียบร้อยแล้ว',
          product_id: productIdInput,
          initData: buildInitDataFromSheets_(ss, branchId, [SHEETS.PRODUCTS]),
        };
      }
    }
    return {
      success: false,
      message: 'ไม่พบรหัสสินค้า ' + productIdInput + ' ในสาขานี้',
    };
  }

  let maxNum = 0;
  let insertRow = 2;
  for (let i = 1; i < allRows.length; i++) {
    const idStr = String(allRows[i][0] || '').trim();
    if (idStr) {
      insertRow = i + 2;
      const match = idStr.match(/P(\d+)$/i);
      if (match) {
        const num = parseInt(match[1], 10);
        if (num > maxNum) maxNum = num;
      }
    }
  }

  const nextId = 'P' + Utilities.formatString('%03d', maxNum + 1);
  sheet
    .getRange(insertRow, 1, 1, 6)
    .setValues([[nextId, branchId, name, category, price, status]]);

  return {
    success: true,
    message: 'เพิ่มสินค้าใหม่ ' + nextId + ' (' + name + ') เรียบร้อยแล้ว',
    product_id: nextId,
    initData: buildInitDataFromSheets_(ss, branchId, [SHEETS.PRODUCTS]),
  };
}

/**
 * คัดลอกโครงรายการสินค้าจากอีกสาขามายังสาขาปัจจุบัน (เฉพาะ Admin ช่วยเปิดสาขาใหม่ได้ไวขึ้น)
 */
function handleCopyBranchProducts_(ss, targetBranchId, payload) {
  const sourceBranchId = String(payload.source_branch_id || '').trim();
  if (!sourceBranchId || sourceBranchId === targetBranchId) {
    return { success: false, message: 'กรุณาเลือกสาขาต้นทางที่ต้องการคัดลอก' };
  }

  const sheet = getRequiredSheet_(SHEETS.PRODUCTS, ss);
  const allRows = readSheetValues_(sheet);

  const existingNames = {};
  const sourceItems = [];
  let maxNum = 0;

  for (let i = 1; i < allRows.length; i++) {
    const pid = String(allRows[i][0] || '').trim();
    const bid = String(allRows[i][1] || '').trim();
    const pName = String(allRows[i][2] || '').trim();
    if (!pid || !pName) continue;

    const match = pid.match(/P(\d+)$/i);
    if (match) {
      const n = parseInt(match[1], 10);
      if (n > maxNum) maxNum = n;
    }

    if (bid === targetBranchId) {
      existingNames[pName.toLowerCase()] = true;
    } else if (bid === sourceBranchId) {
      sourceItems.push({
        name: pName,
        type: String(allRows[i][3] || 'พร้อมทาน').trim(),
        price: Number(allRows[i][4]) || 0,
        status:
          String(allRows[i][5] || 'active').trim().toLowerCase() === 'inactive'
            ? 'inactive'
            : 'active',
      });
    }
  }

  if (sourceItems.length === 0) {
    return {
      success: false,
      message: 'สาขาต้นทางยังไม่มีรายการสินค้าให้คัดลอก',
    };
  }

  const rowsToInsert = [];
  sourceItems.forEach((it) => {
    if (!existingNames[it.name.toLowerCase()]) {
      maxNum += 1;
      const newPid = 'P' + Utilities.formatString('%03d', maxNum);
      rowsToInsert.push([
        newPid,
        targetBranchId,
        it.name,
        it.type,
        it.price,
        it.status,
      ]);
      existingNames[it.name.toLowerCase()] = true;
    }
  });

  if (rowsToInsert.length === 0) {
    return {
      success: false,
      message: 'สาขานี้มีรายการสินค้าครบเหมือนสาขาต้นทางอยู่แล้ว',
    };
  }

  const startRow = sheet.getLastRow() + 1;
  sheet.getRange(startRow, 1, rowsToInsert.length, 6).setValues(rowsToInsert);

  return {
    success: true,
    message:
      'คัดลอกสินค้ามาเพิ่มในสาขานี้ ' + rowsToInsert.length + ' รายการเรียบร้อยแล้ว',
    initData: buildInitDataFromSheets_(ss, targetBranchId, [SHEETS.PRODUCTS]),
  };
}

function handleAddStockIn_(ss, branchId, payload, userContext) {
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

  const productsSheet = getRequiredSheet_(SHEETS.PRODUCTS, ss);
  const productMap = buildBranchProductLookup_(productsSheet, branchId);

  const aggregatedQty = {};
  for (let i = 0; i < rawItems.length; i++) {
    const pid = String(rawItems[i].product_id || '').trim();
    const qty = Number(rawItems[i].qty);

    if (!pid || !productMap[pid]) {
      return {
        success: false,
        message: 'ไม่พบรหัสสินค้า ' + (pid || '(ว่าง)') + ' ในสาขานี้',
      };
    }
    if (!Number.isFinite(qty) || qty <= 0 || Math.floor(qty) !== qty) {
      return {
        success: false,
        message:
          'จำนวนรับเข้าของ "' +
          productMap[pid].name +
          '" ต้องเป็นจำนวนเต็มมากกว่า 0',
      };
    }
    aggregatedQty[pid] = (aggregatedQty[pid] || 0) + qty;
  }

  const stockInSheet = getRequiredSheet_(SHEETS.STOCK_IN, ss);
  const now = new Date();
  const todayStr = Utilities.formatDate(now, TIMEZONE, 'yyyy-MM-dd');
  const dateStr = resolveEntryDate_(payload.date, todayStr);
  const timeStr = Utilities.formatDate(now, TIMEZONE, 'HH:mm:ss');
  const recordedBy = userContext.name || userContext.username;

  const rowsToInsert = [];
  let totalUnits = 0;

  Object.keys(aggregatedQty).forEach((pid) => {
    const q = aggregatedQty[pid];
    totalUnits += q;
    rowsToInsert.push([
      "'" + dateStr,
      "'" + timeStr,
      branchId,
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
  stockInSheet
    .getRange(startRow, 1, rowsToInsert.length, 13)
    .setValues(rowsToInsert);

  return {
    success: true,
    message:
      'บันทึกรับเข้าสต็อค ' +
      rowsToInsert.length +
      ' รายการ (รวม ' +
      totalUnits.toLocaleString('th-TH') +
      ' ชิ้น) เรียบร้อยแล้ว รอผู้ขายตรวจสอบยืนยัน',
    initData: buildInitDataFromSheets_(ss, branchId, [SHEETS.STOCK_IN]),
  };
}

function handleVerifyStockIn_(ss, branchId, payload, userContext) {
  const recordId = String(payload.record_id || '').trim();
  const newQty = Number(payload.qty);
  const verifyNote = String(payload.verify_note || '').trim();

  if (!recordId) {
    return {
      success: false,
      message: 'ไม่พบรหัสรายการรับสต็อคที่ต้องการยืนยัน',
    };
  }
  if (!Number.isFinite(newQty) || newQty <= 0 || Math.floor(newQty) !== newQty) {
    return {
      success: false,
      message: 'จำนวนที่ตรวจรับต้องเป็นจำนวนเต็มมากกว่า 0',
    };
  }

  const stockInSheet = getRequiredSheet_(SHEETS.STOCK_IN, ss);
  const found = findStockInRowById_(stockInSheet, branchId, recordId);
  if (!found) {
    return {
      success: false,
      message: 'ไม่พบรายการรับสต็อคนี้ในสาขาปัจจุบัน',
    };
  }

  const { rowIndex, rowValues } = found;
  if (normalizeStockInStatus_(rowValues[7]) !== 'pending') {
    return {
      success: false,
      message: 'รายการนี้ได้รับการตรวจสอบยืนยันไปแล้ว',
    };
  }

  const originalQty =
    rowValues[8] !== '' && rowValues[8] !== null && rowValues[8] !== undefined
      ? Number(rowValues[8]) || Number(rowValues[4]) || 0
      : Number(rowValues[4]) || 0;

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

  const verifiedBy = userContext.name || userContext.username;
  const verifiedAt = Utilities.formatDate(
    new Date(),
    TIMEZONE,
    'yyyy-MM-dd HH:mm:ss'
  );

  // อัปเดตคอลัมน์ E ถึง M (qty, note, recorded_by, status, original_qty, verified_by, verified_at, verify_note, record_id)
  stockInSheet
    .getRange(rowIndex, 5, 1, 9)
    .setValues([
      [
        newQty,
        rowValues[5] || '',
        rowValues[6] || '',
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
    initData: buildInitDataFromSheets_(ss, branchId, [SHEETS.STOCK_IN]),
  };
}

function handleDeleteStockIn_(ss, branchId, payload) {
  const recordId = String(payload.record_id || '').trim();
  if (!recordId) {
    return { success: false, message: 'ไม่พบรหัสรายการรับสต็อคที่ต้องการลบ' };
  }

  const stockInSheet = getRequiredSheet_(SHEETS.STOCK_IN, ss);
  const found = findStockInRowById_(stockInSheet, branchId, recordId);
  if (!found) {
    return {
      success: false,
      message: 'ไม่พบรายการรับสต็อคนี้ (อาจถูกลบไปแล้ว)',
    };
  }

  if (normalizeStockInStatus_(found.rowValues[7]) !== 'pending') {
    return {
      success: false,
      message: 'ไม่สามารถลบรายการที่ยืนยันรับเข้าสต็อคไปแล้วได้',
    };
  }

  stockInSheet.deleteRow(found.rowIndex);

  return {
    success: true,
    message: 'ลบรายการรอตรวจรับสต็อคเรียบร้อยแล้ว',
    initData: buildInitDataFromSheets_(ss, branchId, [SHEETS.STOCK_IN]),
  };
}

function handleAddStockOut_(ss, branchId, payload, userContext) {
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
  if (!note) {
    return {
      success: false,
      message: 'กรุณาระบุรายละเอียด/หมายเหตุการตัดสต็อก',
    };
  }

  const productsSheet = getRequiredSheet_(SHEETS.PRODUCTS, ss);
  const stockInSheet = getRequiredSheet_(SHEETS.STOCK_IN, ss);
  const salesSheet = getRequiredSheet_(SHEETS.SALES, ss);
  const stockOutSheet = getRequiredSheet_(SHEETS.STOCK_OUT, ss);

  const productMap = buildBranchProductLookup_(productsSheet, branchId);
  const aggregatedQty = {};

  for (let i = 0; i < rawItems.length; i++) {
    const pid = String(rawItems[i].product_id || '').trim();
    const qty = Number(rawItems[i].qty);

    if (!pid || !productMap[pid]) {
      return {
        success: false,
        message: 'ไม่พบรหัสสินค้า ' + (pid || '(ว่าง)') + ' ในสาขานี้',
      };
    }
    if (!Number.isFinite(qty) || qty <= 0 || Math.floor(qty) !== qty) {
      return {
        success: false,
        message:
          'จำนวนที่ตัดของ "' +
          productMap[pid].name +
          '" ต้องเป็นจำนวนเต็มมากกว่า 0',
      };
    }
    aggregatedQty[pid] = (aggregatedQty[pid] || 0) + qty;
  }

  const stockMap = computeBranchAvailableStockMap_(
    branchId,
    readSheetValues_(stockInSheet),
    readSheetValues_(salesSheet),
    readSheetValues_(stockOutSheet)
  );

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
          productMap[pid].name +
          '" คงเหลือ ' +
          availableStock +
          ' ชิ้น แต่เลือกตัด ' +
          reqQty +
          ' ชิ้น)',
      };
    }
  }

  const now = new Date();
  const todayStr = Utilities.formatDate(now, TIMEZONE, 'yyyy-MM-dd');
  const dateStr = resolveEntryDate_(payload.date, todayStr);
  const timeStr = Utilities.formatDate(now, TIMEZONE, 'HH:mm:ss');
  const recordedBy = userContext.name || userContext.username;

  const rowsToInsert = [];
  let totalUnits = 0;

  pids.forEach((pid) => {
    const q = aggregatedQty[pid];
    totalUnits += q;
    rowsToInsert.push([
      "'" + dateStr,
      "'" + timeStr,
      branchId,
      pid,
      q,
      reason,
      note,
      recordedBy,
    ]);
  });

  const startRow = stockOutSheet.getLastRow() + 1;
  stockOutSheet
    .getRange(startRow, 1, rowsToInsert.length, 8)
    .setValues(rowsToInsert);

  return {
    success: true,
    message:
      'ตัดสต็อกสำเร็จ ' +
      rowsToInsert.length +
      ' รายการ (รวม ' +
      totalUnits.toLocaleString('th-TH') +
      ' ชิ้น)',
    initData: buildInitDataFromSheets_(ss, branchId, [SHEETS.STOCK_OUT]),
  };
}

function handleSaveSale_(ss, branchId, payload, userContext) {
  const items = Array.isArray(payload.items) ? payload.items : [];
  if (items.length === 0) {
    return { success: false, message: 'ไม่มีรายการสินค้าในตะกร้า' };
  }

  const productsSheet = getRequiredSheet_(SHEETS.PRODUCTS, ss);
  const stockInSheet = getRequiredSheet_(SHEETS.STOCK_IN, ss);
  const salesSheet = getRequiredSheet_(SHEETS.SALES, ss);
  const stockOutSheet = getRequiredSheet_(SHEETS.STOCK_OUT, ss);

  const salesAll = readSheetValues_(salesSheet);
  const stockMap = computeBranchAvailableStockMap_(
    branchId,
    readSheetValues_(stockInSheet),
    salesAll,
    readSheetValues_(stockOutSheet)
  );

  const productMap = buildBranchProductLookup_(productsSheet, branchId);
  const aggregatedQty = {};
  const aggregatedDiscount = {};

  for (let i = 0; i < items.length; i++) {
    const pid = String(items[i].product_id || '').trim();
    const qty = Number(items[i].qty);
    const rawDiscount =
      items[i].discount !== undefined && items[i].discount !== ''
        ? Number(items[i].discount)
        : 0;

    if (!pid || !productMap[pid]) {
      return {
        success: false,
        message: 'ไม่พบรหัสสินค้า ' + (pid || '(ว่าง)') + ' ในสาขานี้',
      };
    }
    if (!Number.isFinite(qty) || qty <= 0 || Math.floor(qty) !== qty) {
      return {
        success: false,
        message:
          'จำนวนขายของ "' +
          productMap[pid].name +
          '" ต้องเป็นจำนวนเต็มมากกว่า 0',
      };
    }
    if (!Number.isFinite(rawDiscount) || rawDiscount < 0) {
      return {
        success: false,
        message:
          'ส่วนลดของ "' +
          productMap[pid].name +
          '" ต้องเป็นตัวเลขตั้งแต่ 0 ขึ้นไป',
      };
    }
    if (productMap[pid].status !== 'active') {
      return {
        success: false,
        message:
          'สินค้า "' +
          productMap[pid].name +
          '" ปิดการขายชั่วคราว (inactive)',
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
    const prod = productMap[pid];
    const avail = stockMap[pid] || 0;

    if (reqQty > avail) {
      return {
        success: false,
        message:
          'สต็อกพร้อมขายของ "' +
          prod.name +
          '" ไม่เพียงพอ (คงเหลือ ' +
          avail +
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
  const todayStr = Utilities.formatDate(now, TIMEZONE, 'yyyy-MM-dd');
  const dateStr = resolveEntryDate_(payload.date, todayStr);
  const timeStr = Utilities.formatDate(now, TIMEZONE, 'HH:mm:ss');
  const seller = userContext.name || userContext.username;
  const billId = generateNextBillId_(salesAll, branchId, dateStr);

  const rowsToInsert = [];
  let grandTotal = 0;
  let totalDiscount = 0;

  pids.forEach((pid) => {
    const qty = aggregatedQty[pid];
    const unitPrice = productMap[pid].price;
    const discount = Math.round((aggregatedDiscount[pid] || 0) * 100) / 100;
    const totalPrice = Math.max(
      0,
      Math.round((qty * unitPrice - discount) * 100) / 100
    );
    grandTotal += totalPrice;
    totalDiscount += discount;
    rowsToInsert.push([
      "'" + dateStr,
      "'" + timeStr,
      branchId,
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
  salesSheet
    .getRange(startRow, 1, rowsToInsert.length, 13)
    .setValues(rowsToInsert);

  const discNote =
    totalDiscount > 0
      ? ' (หักส่วนลด ' + totalDiscount.toLocaleString('th-TH') + ' บาท)'
      : '';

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
      branch_id: branchId,
      date: dateStr,
      time: timeStr,
      totalAmount: grandTotal,
      totalDiscount: totalDiscount,
      itemCount: rowsToInsert.length,
      seller: seller,
    },
    initData: buildInitDataFromSheets_(ss, branchId, [SHEETS.SALES]),
  };
}

function handleGetSalesBills_(ss, branchId, payload) {
  const startDate = String(payload.startDate || '').trim();
  const endDate = String(payload.endDate || '').trim();
  const search = String(payload.search || '').trim().toLowerCase();
  const statusFilter = String(payload.statusFilter || 'ALL').trim();
  const page = Math.max(1, parseInt(payload.page, 10) || 1);
  const pageSize = Math.min(
    100,
    Math.max(5, parseInt(payload.pageSize, 10) || DEFAULT_PAGE_SIZE)
  );

  const productsSheet = getRequiredSheet_(SHEETS.PRODUCTS, ss);
  const salesSheet = getRequiredSheet_(SHEETS.SALES, ss);

  const salesAll = readSheetValues_(salesSheet);
  const productMap = buildBranchProductLookup_(productsSheet, branchId);
  const allBills = groupBranchSalesIntoBills_(salesAll, branchId, productMap);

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
    if (statusFilter === 'edited' && (!b.edited_by || b.status === 'cancelled')) {
      continue;
    }

    if (search) {
      const itemNames = b.items
        .map((it) => it.product_name + ' ' + it.product_id)
        .join(' ');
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

function handleGetBillDetail_(ss, branchId, payload) {
  const billId = String(payload.bill_id || '').trim();
  if (!billId) return { success: false, message: 'กรุณาระบุเลขที่บิล' };

  const productsSheet = getRequiredSheet_(SHEETS.PRODUCTS, ss);
  const salesSheet = getRequiredSheet_(SHEETS.SALES, ss);

  const salesAll = readSheetValues_(salesSheet);
  const productMap = buildBranchProductLookup_(productsSheet, branchId);
  const found = groupBranchSalesIntoBills_(salesAll, branchId, productMap).find(
    (b) => b.bill_id === billId
  );

  if (!found) {
    return {
      success: false,
      message: 'ไม่พบข้อมูลบิลเลขที่ ' + billId + ' ในสาขานี้',
    };
  }
  return { success: true, bill: found };
}

function handleUpdateSaleBill_(ss, branchId, payload, userContext) {
  const billId = String(payload.bill_id || '').trim();
  const newItems = Array.isArray(payload.items) ? payload.items : [];

  if (!billId) {
    return { success: false, message: 'กรุณาระบุเลขที่บิลที่ต้องการแก้ไข' };
  }
  if (newItems.length === 0) {
    return {
      success: false,
      message:
        'บิลต้องมีสินค้าอย่างน้อย 1 รายการ (หากต้องการยกเลิกทั้งบิล ให้กดปุ่มยกเลิกบิล)',
    };
  }

  const productsSheet = getRequiredSheet_(SHEETS.PRODUCTS, ss);
  const stockInSheet = getRequiredSheet_(SHEETS.STOCK_IN, ss);
  const salesSheet = getRequiredSheet_(SHEETS.SALES, ss);
  const stockOutSheet = getRequiredSheet_(SHEETS.STOCK_OUT, ss);

  const salesAll = readSheetValues_(salesSheet);
  const billRowIndices = [];
  const oldQtyByPid = {};
  const oldUnitPriceByPid = {};
  let origDate = '';
  let origTime = '';
  let origSeller = '';
  let billStatus = 'completed';

  for (let i = 1; i < salesAll.length; i++) {
    const r = salesAll[i];
    if (String(r[2] || '').trim() !== branchId) continue;
    const pid = String(r[3] || '').trim();
    if (!pid) continue;

    const rDate = formatSheetDate_(r[0]);
    const rTime = formatSheetTime_(r[1]);
    const rBillId =
      String(r[9] || '').trim() ||
      buildFallbackBillId_(branchId, rDate, rTime);

    if (rBillId === billId) {
      billRowIndices.push(i + 1);
      origDate = rDate;
      origTime = rTime;
      origSeller = String(r[7] || '-');
      billStatus = normalizeSaleStatus_(r[10]);
      oldQtyByPid[pid] = (oldQtyByPid[pid] || 0) + (Number(r[4]) || 0);
      oldUnitPriceByPid[pid] = Number(r[5]) || 0;
    }
  }

  if (billRowIndices.length === 0) {
    return {
      success: false,
      message: 'ไม่พบบิลเลขที่ ' + billId + ' ในสาขานี้',
    };
  }
  if (billStatus === 'cancelled') {
    return {
      success: false,
      message: 'ไม่สามารถแก้ไขบิลที่ถูกยกเลิกไปแล้วได้',
    };
  }

  const stockMap = computeBranchAvailableStockMap_(
    branchId,
    readSheetValues_(stockInSheet),
    salesAll,
    readSheetValues_(stockOutSheet)
  );
  const productMap = buildBranchProductLookup_(productsSheet, branchId);

  const aggregatedQty = {};
  const aggregatedDiscount = {};

  for (let i = 0; i < newItems.length; i++) {
    const pid = String(newItems[i].product_id || '').trim();
    const qty = Number(newItems[i].qty);
    const rawDiscount =
      newItems[i].discount !== undefined && newItems[i].discount !== ''
        ? Number(newItems[i].discount)
        : 0;

    if (!pid || !productMap[pid]) {
      return {
        success: false,
        message: 'ไม่พบรหัสสินค้า ' + (pid || '(ว่าง)') + ' ในสาขานี้',
      };
    }
    if (!Number.isFinite(qty) || qty <= 0 || Math.floor(qty) !== qty) {
      return {
        success: false,
        message:
          'จำนวนของ "' + productMap[pid].name + '" ต้องเป็นจำนวนเต็มมากกว่า 0',
      };
    }
    if (!Number.isFinite(rawDiscount) || rawDiscount < 0) {
      return {
        success: false,
        message: 'ส่วนลดของ "' + productMap[pid].name + '" ต้องไม่ติดลบ',
      };
    }
    if (!oldQtyByPid[pid] && productMap[pid].status !== 'active') {
      return {
        success: false,
        message:
          'สินค้า "' +
          productMap[pid].name +
          '" ปิดการขายอยู่ ไม่สามารถเพิ่มเข้าบิลได้',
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
    const prod = productMap[pid];
    const maxEditableStock = (stockMap[pid] || 0) + (oldQtyByPid[pid] || 0);

    if (reqQty > maxEditableStock) {
      return {
        success: false,
        message:
          'สต็อกของ "' +
          prod.name +
          '" ไม่เพียงพอสำหรับการแก้ไข (แก้ไขได้สูงสุด ' +
          maxEditableStock +
          ' ชิ้น)',
      };
    }

    const effectiveUnitPrice =
      oldUnitPriceByPid[pid] !== undefined
        ? oldUnitPriceByPid[pid]
        : prod.price;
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

  const editedBy = userContext.name || userContext.username;
  const editedAt = Utilities.formatDate(
    new Date(),
    TIMEZONE,
    'yyyy-MM-dd HH:mm:ss'
  );

  const updatedRows = [];
  pids.forEach((pid) => {
    const qty = aggregatedQty[pid];
    const unitPrice =
      oldUnitPriceByPid[pid] !== undefined
        ? oldUnitPriceByPid[pid]
        : productMap[pid].price;
    const discount = Math.round((aggregatedDiscount[pid] || 0) * 100) / 100;
    const totalPrice = Math.max(
      0,
      Math.round((qty * unitPrice - discount) * 100) / 100
    );

    updatedRows.push([
      "'" + origDate,
      "'" + origTime,
      branchId,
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
    salesSheet.getRange(minRow, 1, newCount, 13).setValues(updatedRows);
  } else {
    for (let i = billRowIndices.length - 1; i >= 0; i--) {
      salesSheet.deleteRow(billRowIndices[i]);
    }
    const appendStart = salesSheet.getLastRow() + 1;
    salesSheet
      .getRange(appendStart, 1, updatedRows.length, 13)
      .setValues(updatedRows);
  }

  invalidateSheetMemo_([SHEETS.SALES]);
  const freshSalesAll = readSheetValues_(salesSheet);
  const updatedBill = groupBranchSalesIntoBills_(
    freshSalesAll,
    branchId,
    productMap
  ).find((b) => b.bill_id === billId);

  return {
    success: true,
    message:
      'แก้ไขบิล ' +
      billId +
      ' เรียบร้อยแล้ว (บันทึกผู้แก้ไข: ' +
      editedBy +
      ')',
    bill: updatedBill || null,
    initData: buildInitDataFromSheets_(ss, branchId),
  };
}

function handleCancelSaleBill_(ss, branchId, payload, userContext) {
  const billId = String(payload.bill_id || '').trim();
  if (!billId) {
    return { success: false, message: 'กรุณาระบุเลขที่บิลที่ต้องการยกเลิก' };
  }

  const productsSheet = getRequiredSheet_(SHEETS.PRODUCTS, ss);
  const salesSheet = getRequiredSheet_(SHEETS.SALES, ss);
  const salesAll = readSheetValues_(salesSheet);

  const targetRows = [];
  let billStatus = 'completed';

  for (let i = 1; i < salesAll.length; i++) {
    const r = salesAll[i];
    if (String(r[2] || '').trim() !== branchId) continue;
    const pid = String(r[3] || '').trim();
    if (!pid) continue;

    const rDate = formatSheetDate_(r[0]);
    const rTime = formatSheetTime_(r[1]);
    const rBillId =
      String(r[9] || '').trim() ||
      buildFallbackBillId_(branchId, rDate, rTime);

    if (rBillId === billId) {
      targetRows.push(i + 1);
      billStatus = normalizeSaleStatus_(r[10]);
    }
  }

  if (targetRows.length === 0) {
    return { success: false, message: 'ไม่พบบิลเลขที่ ' + billId + ' ในสาขานี้' };
  }
  if (billStatus === 'cancelled') {
    return { success: false, message: 'บิลนี้ถูกยกเลิกไปแล้ว' };
  }

  const editedBy = userContext.name || userContext.username;
  const editedAt = Utilities.formatDate(
    new Date(),
    TIMEZONE,
    'yyyy-MM-dd HH:mm:ss'
  );

  targetRows.forEach((rowNum) => {
    salesSheet
      .getRange(rowNum, 10, 1, 4)
      .setValues([[billId, 'cancelled', editedBy, "'" + editedAt]]);
  });

  invalidateSheetMemo_([SHEETS.SALES]);
  const freshSalesAll = readSheetValues_(salesSheet);
  const productMap = buildBranchProductLookup_(productsSheet, branchId);
  const updatedBill = groupBranchSalesIntoBills_(
    freshSalesAll,
    branchId,
    productMap
  ).find((b) => b.bill_id === billId);

  return {
    success: true,
    message: 'ยกเลิกบิล ' + billId + ' และคืนสต็อกสินค้าเรียบร้อยแล้ว',
    bill: updatedBill || null,
    initData: buildInitDataFromSheets_(ss, branchId),
  };
}

function handleGetStockHistory_(ss, branchId, payload) {
  const historyType = String(payload.historyType || 'in').trim().toLowerCase();
  const startDate = String(payload.startDate || '').trim();
  const endDate = String(payload.endDate || '').trim();
  const page = Math.max(1, parseInt(payload.page, 10) || 1);
  const pageSize = Math.min(
    100,
    Math.max(5, parseInt(payload.pageSize, 10) || DEFAULT_PAGE_SIZE)
  );
  const search = String(payload.search || '').trim().toLowerCase();
  const statusFilter = String(payload.status || '').trim().toLowerCase();

  const productsSheet = getRequiredSheet_(SHEETS.PRODUCTS, ss);
  const productMap = buildBranchProductLookup_(productsSheet, branchId);

  const targetSheet =
    historyType === 'out'
      ? getRequiredSheet_(SHEETS.STOCK_OUT, ss)
      : getRequiredSheet_(SHEETS.STOCK_IN, ss);

  const allRows = readSheetValues_(targetSheet);
  const matched = [];

  for (let i = allRows.length - 1; i >= 1; i--) {
    const r = allRows[i];
    if (String(r[2] || '').trim() !== branchId) continue;
    const pid = String(r[3] || '').trim();
    if (!pid) continue;

    const item = formatBranchStockHistoryRow_(
      r,
      historyType,
      branchId,
      productMap,
      i + 1
    );

    if (
      historyType === 'in' &&
      (statusFilter === 'verified' || statusFilter === 'pending') &&
      item.status !== statusFilter
    ) {
      continue;
    }

    if (startDate && (!item.date || item.date < startDate)) continue;
    if (endDate && (!item.date || item.date > endDate)) continue;

    if (search) {
      const haystack = [
        item.date,
        item.product_id,
        item.product_name,
        item.recorded_by,
        item.verified_by || '',
        item.note,
        item.reason || '',
        item.verify_note || '',
      ]
        .join(' ')
        .toLowerCase();
      if (haystack.indexOf(search) === -1) continue;
    }
    matched.push(item);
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

function formatBranchStockHistoryRow_(
  r,
  historyType,
  branchId,
  productMap,
  sheetRowNum
) {
  const pid = String(r[3] || '').trim();
  const pInfo = productMap[pid] || { name: pid, category: '-' };

  if (historyType === 'out') {
    return {
      branch_id: branchId,
      date: formatSheetDate_(r[0]),
      time: formatSheetTime_(r[1]),
      product_id: pid,
      product_name: pInfo.name,
      category: pInfo.category,
      qty: Number(r[4]) || 0,
      reason: String(r[5] || '-'),
      note: String(r[6] || ''),
      recorded_by: String(r[7] || '-'),
    };
  }

  const qty = Number(r[4]) || 0;
  const origQty =
    r[8] !== '' && r[8] !== null && r[8] !== undefined
      ? Number(r[8]) || qty
      : qty;

  return {
    record_id: String(r[12] || '').trim() || 'ROW_' + sheetRowNum,
    branch_id: branchId,
    date: formatSheetDate_(r[0]),
    time: formatSheetTime_(r[1]),
    product_id: pid,
    product_name: pInfo.name,
    category: pInfo.category,
    qty: qty,
    original_qty: origQty,
    note: String(r[5] || ''),
    recorded_by: String(r[6] || '-'),
    status: normalizeStockInStatus_(r[7]),
    verified_by: String(r[9] || ''),
    verified_at: formatSheetDateTime_(r[10]),
    verify_note: String(r[11] || ''),
  };
}

function isWasteStockOutReason_(reason, note) {
  const r = String(reason || '').trim();
  if (!r) return false;
  if (/เบิกใช้งาน|ตัวอย่าง|ปรับปรุงยอด/.test(r)) return false;
  if (/เสีย|เน่า|ชำรุด|หมดอายุ|บูด|รา|ทิ้ง/.test(r)) return true;
  if (r === 'อื่นๆ' && /เสีย|เน่า|ชำรุด|หมดอายุ|บูด|รา|ทิ้ง/.test(String(note || ''))) {
    return true;
  }
  return false;
}

function enumerateDateStrings_(startDate, endDate, maxDays) {
  const sMatch = String(startDate || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  const eMatch = String(endDate || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!sMatch || !eMatch) return { daysInRange: 1, dates: [] };

  const startDt = new Date(
    parseInt(sMatch[1], 10),
    parseInt(sMatch[2], 10) - 1,
    parseInt(sMatch[3], 10)
  );
  const endDt = new Date(
    parseInt(eMatch[1], 10),
    parseInt(eMatch[2], 10) - 1,
    parseInt(eMatch[3], 10)
  );
  if (isNaN(startDt.getTime()) || isNaN(endDt.getTime()) || startDt > endDt) {
    return { daysInRange: 1, dates: [] };
  }

  const daysInRange = Math.max(
    1,
    Math.round((endDt.getTime() - startDt.getTime()) / 86400000) + 1
  );
  if (daysInRange > (maxDays || 62)) {
    return { daysInRange: daysInRange, dates: [] };
  }

  const dates = [];
  const cur = new Date(startDt.getTime());
  while (cur <= endDt) {
    const y = cur.getFullYear();
    const m = ('0' + (cur.getMonth() + 1)).slice(-2);
    const d = ('0' + cur.getDate()).slice(-2);
    dates.push(y + '-' + m + '-' + d);
    cur.setDate(cur.getDate() + 1);
  }
  return { daysInRange: daysInRange, dates: dates };
}

function buildSalesReportAnalytics_(
  startDate,
  endDate,
  productMap,
  salesRecords,
  stockOutRecords
) {
  const rangeInfo = enumerateDateStrings_(startDate, endDate, 62);
  const daysInRange = rangeInfo.daysInRange;

  const prodAgg = {};
  const catAgg = {};
  const dailyAgg = {};
  const hourlyAgg = {};
  const reasonAgg = {};

  rangeInfo.dates.forEach((d) => {
    dailyAgg[d] = {
      date: d,
      revenue: 0,
      gross: 0,
      discount: 0,
      qty: 0,
      billSet: {},
      wasteQty: 0,
      wasteValue: 0,
      allOutQty: 0,
      allOutValue: 0,
    };
  });

  const ensureProd = (pid, fallbackName, fallbackCat, fallbackPrice) => {
    if (!prodAgg[pid]) {
      const p = productMap[pid];
      prodAgg[pid] = {
        product_id: pid,
        product_name: p ? p.name : fallbackName || pid,
        category: p ? p.category : fallbackCat || 'ทั่วไป',
        unit_price: p ? Number(p.price) || 0 : Number(fallbackPrice) || 0,
        status: p ? p.status : 'active',
        soldQty: 0,
        grossSales: 0,
        discount: 0,
        revenue: 0,
        billSet: {},
        wasteQty: 0,
        wasteIncidents: 0,
        wasteValue: 0,
        wasteReasonMap: {},
        lastWasteDate: '',
        allOutQty: 0,
        allOutIncidents: 0,
        allOutValue: 0,
        allOutReasonMap: {},
        lastOutDate: '',
      };
    } else if (!prodAgg[pid].unit_price && fallbackPrice) {
      prodAgg[pid].unit_price = Number(fallbackPrice) || 0;
    }
    return prodAgg[pid];
  };

  const ensureCat = (catName) => {
    const key = catName || 'ทั่วไป';
    if (!catAgg[key]) {
      catAgg[key] = {
        category: key,
        soldQty: 0,
        revenue: 0,
        discount: 0,
        wasteQty: 0,
        wasteValue: 0,
        allOutQty: 0,
        allOutValue: 0,
      };
    }
    return catAgg[key];
  };

  const ensureDay = (d) => {
    if (!dailyAgg[d]) {
      dailyAgg[d] = {
        date: d,
        revenue: 0,
        gross: 0,
        discount: 0,
        qty: 0,
        billSet: {},
        wasteQty: 0,
        wasteValue: 0,
        allOutQty: 0,
        allOutValue: 0,
      };
    }
    return dailyAgg[d];
  };

  let totalRevenue = 0;
  let totalGross = 0;
  let totalDiscount = 0;
  let totalQty = 0;
  const completedBills = {};
  const cancelledBills = {};
  const activeSaleDateSet = {};

  for (let i = 0; i < salesRecords.length; i++) {
    const s = salesRecords[i];
    if (s.status === 'cancelled') {
      if (s.bill_id) cancelledBills[s.bill_id] = true;
      continue;
    }

    const qty = Number(s.qty) || 0;
    const gross = Number(s.gross_price) || qty * (Number(s.unit_price) || 0);
    const disc = Number(s.discount) || 0;
    const rev = Number(s.total_price) || 0;

    totalRevenue += rev;
    totalGross += gross;
    totalDiscount += disc;
    totalQty += qty;
    if (s.bill_id) completedBills[s.bill_id] = true;
    if (s.date) activeSaleDateSet[s.date] = true;

    const pStat = ensureProd(
      s.product_id,
      s.product_name,
      s.category,
      s.unit_price
    );
    pStat.soldQty += qty;
    pStat.grossSales += gross;
    pStat.discount += disc;
    pStat.revenue += rev;
    if (s.bill_id) pStat.billSet[s.bill_id] = true;

    const cStat = ensureCat(pStat.category);
    cStat.soldQty += qty;
    cStat.revenue += rev;
    cStat.discount += disc;

    if (s.date) {
      const dStat = ensureDay(s.date);
      dStat.revenue += rev;
      dStat.gross += gross;
      dStat.discount += disc;
      dStat.qty += qty;
      if (s.bill_id) dStat.billSet[s.bill_id] = true;
    }

    const hourMatch = String(s.time || '').match(/^(\d{1,2}):/);
    if (hourMatch) {
      const hh = ('0' + parseInt(hourMatch[1], 10)).slice(-2) + ':00';
      if (!hourlyAgg[hh]) {
        hourlyAgg[hh] = { hour: hh, revenue: 0, qty: 0, billSet: {} };
      }
      hourlyAgg[hh].revenue += rev;
      hourlyAgg[hh].qty += qty;
      if (s.bill_id) hourlyAgg[hh].billSet[s.bill_id] = true;
    }
  }

  let totalWasteQty = 0;
  let totalWasteValue = 0;
  let totalWasteIncidents = 0;
  let totalStockOutQty = 0;
  let totalStockOutValue = 0;
  let totalStockOutIncidents = 0;

  for (let i = 0; i < stockOutRecords.length; i++) {
    const o = stockOutRecords[i];
    const qty = Number(o.qty) || 0;
    if (qty <= 0) continue;

    const pStat = ensureProd(o.product_id, o.product_name, o.category, 0);
    const unitPrice = Number(pStat.unit_price) || 0;
    const estVal = Math.round(qty * unitPrice * 100) / 100;
    const reasonLabel = String(o.reason || 'ไม่ระบุสาเหตุ').trim() || 'ไม่ระบุสาเหตุ';
    const isWaste = isWasteStockOutReason_(reasonLabel, o.note);

    totalStockOutQty += qty;
    totalStockOutValue += estVal;
    totalStockOutIncidents += 1;

    pStat.allOutQty += qty;
    pStat.allOutIncidents += 1;
    pStat.allOutValue += estVal;
    if (!pStat.allOutReasonMap[reasonLabel]) {
      pStat.allOutReasonMap[reasonLabel] = { reason: reasonLabel, qty: 0, count: 0 };
    }
    pStat.allOutReasonMap[reasonLabel].qty += qty;
    pStat.allOutReasonMap[reasonLabel].count += 1;
    if (o.date && (!pStat.lastOutDate || o.date > pStat.lastOutDate)) {
      pStat.lastOutDate = o.date;
    }

    const cStat = ensureCat(pStat.category);
    cStat.allOutQty += qty;
    cStat.allOutValue += estVal;

    if (o.date) {
      const dStat = ensureDay(o.date);
      dStat.allOutQty += qty;
      dStat.allOutValue += estVal;
      if (isWaste) {
        dStat.wasteQty += qty;
        dStat.wasteValue += estVal;
      }
    }

    if (!reasonAgg[reasonLabel]) {
      reasonAgg[reasonLabel] = {
        reason: reasonLabel,
        isWaste: isWaste,
        qty: 0,
        incidents: 0,
        value: 0,
      };
    }
    reasonAgg[reasonLabel].qty += qty;
    reasonAgg[reasonLabel].incidents += 1;
    reasonAgg[reasonLabel].value += estVal;

    if (isWaste) {
      totalWasteQty += qty;
      totalWasteValue += estVal;
      totalWasteIncidents += 1;

      pStat.wasteQty += qty;
      pStat.wasteIncidents += 1;
      pStat.wasteValue += estVal;
      if (!pStat.wasteReasonMap[reasonLabel]) {
        pStat.wasteReasonMap[reasonLabel] = { reason: reasonLabel, qty: 0, count: 0 };
      }
      pStat.wasteReasonMap[reasonLabel].qty += qty;
      pStat.wasteReasonMap[reasonLabel].count += 1;
      if (o.date && (!pStat.lastWasteDate || o.date > pStat.lastWasteDate)) {
        pStat.lastWasteDate = o.date;
      }

      cStat.wasteQty += qty;
      cStat.wasteValue += estVal;
    }
  }

  let uniqueProductsSold = 0;
  let uniqueProductsWasted = 0;
  const productStats = Object.keys(prodAgg).map((pid) => {
    const p = prodAgg[pid];
    if (p.soldQty > 0) uniqueProductsSold += 1;
    if (p.wasteQty > 0) uniqueProductsWasted += 1;

    const wasteReasons = Object.keys(p.wasteReasonMap)
      .map((k) => p.wasteReasonMap[k])
      .sort((a, b) => b.qty - a.qty);
    const allOutReasons = Object.keys(p.allOutReasonMap)
      .map((k) => p.allOutReasonMap[k])
      .sort((a, b) => b.qty - a.qty);

    return {
      product_id: p.product_id,
      product_name: p.product_name,
      category: p.category,
      unit_price: p.unit_price,
      status: p.status,
      soldQty: p.soldQty,
      grossSales: Math.round(p.grossSales * 100) / 100,
      discount: Math.round(p.discount * 100) / 100,
      revenue: Math.round(p.revenue * 100) / 100,
      billCount: Object.keys(p.billSet).length,
      wasteQty: p.wasteQty,
      wasteIncidents: p.wasteIncidents,
      wasteValue: Math.round(p.wasteValue * 100) / 100,
      wasteReasons: wasteReasons,
      lastWasteDate: p.lastWasteDate,
      allOutQty: p.allOutQty,
      allOutIncidents: p.allOutIncidents,
      allOutValue: Math.round(p.allOutValue * 100) / 100,
      allOutReasons: allOutReasons,
      lastOutDate: p.lastOutDate,
      wasteRate:
        p.soldQty + p.wasteQty > 0
          ? Math.round((p.wasteQty / (p.soldQty + p.wasteQty)) * 1000) / 10
          : 0,
      allOutRate:
        p.soldQty + p.allOutQty > 0
          ? Math.round((p.allOutQty / (p.soldQty + p.allOutQty)) * 1000) / 10
          : 0,
      qtyShare:
        totalQty > 0 ? Math.round((p.soldQty / totalQty) * 1000) / 10 : 0,
      revenueShare:
        totalRevenue > 0
          ? Math.round((p.revenue / totalRevenue) * 1000) / 10
          : 0,
    };
  });

  const categoryStats = Object.keys(catAgg)
    .map((k) => {
      const c = catAgg[k];
      return {
        category: c.category,
        soldQty: c.soldQty,
        revenue: Math.round(c.revenue * 100) / 100,
        discount: Math.round(c.discount * 100) / 100,
        wasteQty: c.wasteQty,
        wasteValue: Math.round(c.wasteValue * 100) / 100,
        allOutQty: c.allOutQty,
        allOutValue: Math.round(c.allOutValue * 100) / 100,
        revenueShare:
          totalRevenue > 0
            ? Math.round((c.revenue / totalRevenue) * 1000) / 10
            : 0,
        qtyShare:
          totalQty > 0 ? Math.round((c.soldQty / totalQty) * 1000) / 10 : 0,
      };
    })
    .sort((a, b) => b.revenue - a.revenue || b.soldQty - a.soldQty);

  const dailyTrend = Object.keys(dailyAgg)
    .sort()
    .map((d) => {
      const row = dailyAgg[d];
      return {
        date: row.date,
        revenue: Math.round(row.revenue * 100) / 100,
        gross: Math.round(row.gross * 100) / 100,
        discount: Math.round(row.discount * 100) / 100,
        qty: row.qty,
        bills: Object.keys(row.billSet).length,
        wasteQty: row.wasteQty,
        wasteValue: Math.round(row.wasteValue * 100) / 100,
        allOutQty: row.allOutQty,
        allOutValue: Math.round(row.allOutValue * 100) / 100,
      };
    });

  const hourlyBreakdown = Object.keys(hourlyAgg)
    .sort()
    .map((hh) => ({
      hour: hh,
      revenue: Math.round(hourlyAgg[hh].revenue * 100) / 100,
      qty: hourlyAgg[hh].qty,
      bills: Object.keys(hourlyAgg[hh].billSet).length,
    }));

  const reasonBreakdown = Object.keys(reasonAgg)
    .map((k) => ({
      reason: reasonAgg[k].reason,
      isWaste: reasonAgg[k].isWaste,
      qty: reasonAgg[k].qty,
      incidents: reasonAgg[k].incidents,
      value: Math.round(reasonAgg[k].value * 100) / 100,
    }))
    .sort((a, b) => b.qty - a.qty);

  const totalBillsCount = Object.keys(completedBills).length;

  return {
    overview: {
      totalRevenue: Math.round(totalRevenue * 100) / 100,
      totalGross: Math.round(totalGross * 100) / 100,
      totalDiscount: Math.round(totalDiscount * 100) / 100,
      totalQty: totalQty,
      totalBills: totalBillsCount,
      cancelledBills: Object.keys(cancelledBills).length,
      avgBillValue:
        totalBillsCount > 0
          ? Math.round((totalRevenue / totalBillsCount) * 100) / 100
          : 0,
      avgItemsPerBill:
        totalBillsCount > 0
          ? Math.round((totalQty / totalBillsCount) * 10) / 10
          : 0,
      daysInRange: daysInRange,
      activeSaleDays: Object.keys(activeSaleDateSet).length,
      avgDailyRevenue:
        daysInRange > 0
          ? Math.round((totalRevenue / daysInRange) * 100) / 100
          : 0,
      uniqueProductsSold: uniqueProductsSold,
      totalWasteQty: totalWasteQty,
      totalWasteValue: Math.round(totalWasteValue * 100) / 100,
      totalWasteIncidents: totalWasteIncidents,
      uniqueProductsWasted: uniqueProductsWasted,
      totalStockOutQty: totalStockOutQty,
      totalStockOutValue: Math.round(totalStockOutValue * 100) / 100,
      totalStockOutIncidents: totalStockOutIncidents,
      wasteQtyRate:
        totalQty + totalWasteQty > 0
          ? Math.round((totalWasteQty / (totalQty + totalWasteQty)) * 1000) / 10
          : 0,
      wasteToRevenueRate:
        totalRevenue + totalWasteValue > 0
          ? Math.round(
              (totalWasteValue / (totalRevenue + totalWasteValue)) * 1000
            ) / 10
          : 0,
    },
    productStats: productStats,
    categoryStats: categoryStats,
    dailyTrend: dailyTrend,
    hourlyBreakdown: hourlyBreakdown,
    reasonBreakdown: reasonBreakdown,
  };
}

function handleGetSalesReport_(ss, branchId, payload) {
  const todayStr = Utilities.formatDate(new Date(), TIMEZONE, 'yyyy-MM-dd');
  const startDate = String(payload.startDate || todayStr).trim();
  const endDate = String(payload.endDate || todayStr).trim();
  const exportAll = Boolean(payload.exportAll);
  const includeAnalytics = payload.includeAnalytics !== false;
  const page = Math.max(1, parseInt(payload.page, 10) || 1);
  const pageSize = Math.min(
    100,
    Math.max(5, parseInt(payload.pageSize, 10) || DEFAULT_PAGE_SIZE)
  );

  const productsSheet = getRequiredSheet_(SHEETS.PRODUCTS, ss);
  const salesSheet = getRequiredSheet_(SHEETS.SALES, ss);

  const productMap = buildBranchProductLookup_(productsSheet, branchId);
  const salesAll = readSheetValues_(salesSheet);

  const records = [];
  let totalRevenue = 0;
  let totalDiscount = 0;
  let totalGross = 0;
  let totalQty = 0;
  const billKeys = {};

  for (let i = salesAll.length - 1; i >= 1; i--) {
    const r = salesAll[i];
    if (String(r[2] || '').trim() !== branchId) continue;
    const pid = String(r[3] || '').trim();
    if (!pid) continue;

    const rowDate = formatSheetDate_(r[0]);
    if (!rowDate || rowDate < startDate || rowDate > endDate) continue;

    const rowTime = formatSheetTime_(r[1]);
    const qty = Number(r[4]) || 0;
    const unitPrice = Number(r[5]) || 0;
    const discount = Number(r[8]) || 0;
    const grossPrice = qty * unitPrice;
    const totalPrice =
      r[6] !== '' && r[6] !== null && r[6] !== undefined
        ? Number(r[6]) || 0
        : Math.max(0, grossPrice - discount);
    const seller = String(r[7] || '-');
    const billId =
      String(r[9] || '').trim() ||
      buildFallbackBillId_(branchId, rowDate, rowTime);
    const saleStatus = normalizeSaleStatus_(r[10]);
    const editedBy = String(r[11] || '').trim();
    const editedAt = formatSheetDateTime_(r[12]);

    if (saleStatus === 'completed') {
      totalRevenue += totalPrice;
      totalDiscount += discount;
      totalGross += grossPrice;
      totalQty += qty;
      billKeys[billId] = true;
    }

    records.push({
      bill_id: billId,
      branch_id: branchId,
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

  let analytics = null;
  if (includeAnalytics && !exportAll) {
    const stockOutSheet = getRequiredSheet_(SHEETS.STOCK_OUT, ss);
    const stockOutAll = readSheetValues_(stockOutSheet);
    const stockOutRecords = [];

    for (let i = stockOutAll.length - 1; i >= 1; i--) {
      const r = stockOutAll[i];
      if (String(r[2] || '').trim() !== branchId) continue;
      const pid = String(r[3] || '').trim();
      if (!pid) continue;

      const rowDate = formatSheetDate_(r[0]);
      if (!rowDate || rowDate < startDate || rowDate > endDate) continue;

      stockOutRecords.push({
        date: rowDate,
        time: formatSheetTime_(r[1]),
        product_id: pid,
        product_name: productMap[pid] ? productMap[pid].name : pid,
        category: productMap[pid] ? productMap[pid].category : 'ทั่วไป',
        qty: Number(r[4]) || 0,
        reason: String(r[5] || '-'),
        note: String(r[6] || ''),
        recorded_by: String(r[7] || '-'),
      });
    }

    analytics = buildSalesReportAnalytics_(
      startDate,
      endDate,
      productMap,
      records,
      stockOutRecords
    );
  }

  const totalItems = records.length;
  const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
  const safePage = Math.min(page, totalPages);
  const startIdx = (safePage - 1) * pageSize;

  const responseObj = {
    success: true,
    branch_id: branchId,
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

  if (analytics) {
    responseObj.analytics = analytics;
  }

  return responseObj;
}

/* ============================================================================
 * Branch Helpers & Schema Setup
 * ========================================================================== */

function buildBranchProductLookup_(productsSheet, branchId) {
  const map = {};
  const prodAll = readSheetValues_(productsSheet);
  for (let i = 1; i < prodAll.length; i++) {
    const r = prodAll[i];
    const pid = String(r[0] || '').trim();
    const bid = String(r[1] || '').trim();
    if (!pid || bid !== branchId) continue;
    map[pid] = {
      product_id: pid,
      branch_id: bid,
      name: String(r[2] || '').trim(),
      category: String(r[3] || 'ทั่วไป').trim() || 'ทั่วไป',
      price: Number(r[4]) || 0,
      status:
        String(r[5] || 'active').trim().toLowerCase() === 'inactive'
          ? 'inactive'
          : 'active',
    };
  }
  return map;
}

function computeBranchAvailableStockMap_(branchId, stockInAll, salesAll, outAll) {
  const stockMap = {};

  for (let i = 1; i < stockInAll.length; i++) {
    const r = stockInAll[i];
    if (String(r[2] || '').trim() !== branchId) continue;
    const pid = String(r[3] || '').trim();
    if (pid && normalizeStockInStatus_(r[7]) === 'verified') {
      stockMap[pid] = (stockMap[pid] || 0) + (Number(r[4]) || 0);
    }
  }

  for (let i = 1; i < salesAll.length; i++) {
    const r = salesAll[i];
    if (String(r[2] || '').trim() !== branchId) continue;
    const pid = String(r[3] || '').trim();
    if (pid && normalizeSaleStatus_(r[10]) === 'completed') {
      stockMap[pid] = (stockMap[pid] || 0) - (Number(r[4]) || 0);
    }
  }

  for (let i = 1; i < outAll.length; i++) {
    const r = outAll[i];
    if (String(r[2] || '').trim() !== branchId) continue;
    const pid = String(r[3] || '').trim();
    if (pid) {
      stockMap[pid] = (stockMap[pid] || 0) - (Number(r[4]) || 0);
    }
  }

  return stockMap;
}

function groupBranchSalesIntoBills_(salesAll, branchId, productMap) {
  const billMap = {};
  const billOrder = [];

  for (let i = salesAll.length - 1; i >= 1; i--) {
    const r = salesAll[i];
    if (String(r[2] || '').trim() !== branchId) continue;
    const pid = String(r[3] || '').trim();
    if (!pid) continue;

    const rowDate = formatSheetDate_(r[0]);
    const rowTime = formatSheetTime_(r[1]);
    const qty = Number(r[4]) || 0;
    const unitPrice = Number(r[5]) || 0;
    const discount = Number(r[8]) || 0;
    const grossPrice = qty * unitPrice;
    const totalPrice =
      r[6] !== '' && r[6] !== null && r[6] !== undefined
        ? Number(r[6]) || 0
        : Math.max(0, grossPrice - discount);
    const seller = String(r[7] || '-');
    const billId =
      String(r[9] || '').trim() ||
      buildFallbackBillId_(branchId, rowDate, rowTime);
    const saleStatus = normalizeSaleStatus_(r[10]);
    const editedBy = String(r[11] || '').trim();
    const editedAt = formatSheetDateTime_(r[12]);

    if (!billMap[billId]) {
      billMap[billId] = {
        bill_id: billId,
        branch_id: branchId,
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

function generateNextBillId_(salesAll, branchId, dateStr) {
  const compactDate = dateStr.replace(/-/g, '');
  const prefix = branchId + '-B' + compactDate + '-';
  let maxSeq = 0;

  for (let i = 1; i < salesAll.length; i++) {
    const bid = String(salesAll[i][9] || '').trim();
    if (bid.indexOf(prefix) === 0) {
      const num = parseInt(bid.slice(prefix.length), 10);
      if (!isNaN(num) && num > maxSeq) maxSeq = num;
    }
  }
  return prefix + Utilities.formatString('%03d', maxSeq + 1);
}

function buildFallbackBillId_(branchId, dateStr, timeStr) {
  const d = String(dateStr || '').replace(/-/g, '');
  const t = String(timeStr || '').replace(/:/g, '');
  return branchId + '-B' + (d || '00000000') + '-' + (t || '000000');
}

function findStockInRowById_(stockInSheet, branchId, recordId) {
  const allRows = readSheetValues_(stockInSheet);
  for (let i = 1; i < allRows.length; i++) {
    if (String(allRows[i][2] || '').trim() !== branchId) continue;
    const rowId = String(allRows[i][12] || '').trim() || 'ROW_' + (i + 1);
    if (rowId === recordId) {
      return {
        rowIndex: i + 1,
        rowValues: allRows[i],
      };
    }
  }
  return null;
}

function ensureBranchesSheet_(ss) {
  let sheet = ss.getSheetByName(SHEETS.BRANCHES);
  if (!sheet) {
    sheet = ss.insertSheet(SHEETS.BRANCHES, 0);
    sheet
      .getRange(1, 1, 1, BRANCH_HEADERS.length)
      .setValues([BRANCH_HEADERS])
      .setFontWeight('bold');
    sheet
      .getRange(2, 1, 1, 4)
      .setValues([['BR01', 'สาขาหลัก', 'สาขาเริ่มต้นของระบบ', 'active']]);
    invalidateSheetMemo_([SHEETS.BRANCHES]);
  } else if (sheet.getLastRow() < 2) {
    sheet
      .getRange(1, 1, 1, BRANCH_HEADERS.length)
      .setValues([BRANCH_HEADERS])
      .setFontWeight('bold');
    sheet
      .getRange(2, 1, 1, 4)
      .setValues([['BR01', 'สาขาหลัก', 'สาขาเริ่มต้นของระบบ', 'active']]);
    invalidateSheetMemo_([SHEETS.BRANCHES]);
  }
  return sheet;
}

function ensureSheetHeadersOnly_(ss, sheetName, expectedHeaders) {
  let sheet = ss.getSheetByName(sheetName);
  if (!sheet) {
    sheet = ss.insertSheet(sheetName);
    sheet
      .getRange(1, 1, 1, expectedHeaders.length)
      .setValues([expectedHeaders])
      .setFontWeight('bold');
    invalidateSheetMemo_([sheetName]);
    return sheet;
  }

  const cur = sheet.getRange(1, 1, 1, expectedHeaders.length).getValues()[0];
  let mismatch = false;
  for (let i = 0; i < expectedHeaders.length; i++) {
    if (String(cur[i] || '').trim() !== expectedHeaders[i]) {
      mismatch = true;
      break;
    }
  }
  if (mismatch) {
    sheet
      .getRange(1, 1, 1, expectedHeaders.length)
      .setValues([expectedHeaders])
      .setFontWeight('bold');
    invalidateSheetMemo_([sheetName]);
  }
  return sheet;
}

function ensureProductFormulas_(productsSheet) {
  const formulas = productsSheet.getRange('G2:J2').getFormulas()[0];
  if (String(formulas[0] || '').indexOf('stock_in!E2:E') === -1) {
    productsSheet.getRange('G2').setFormula(FORMULA_TOTAL_IN);
  }
  if (String(formulas[1] || '').indexOf('sales!E2:E') === -1) {
    productsSheet.getRange('H2').setFormula(FORMULA_TOTAL_SOLD);
  }
  if (String(formulas[2] || '').indexOf('G2:G-H2:H-J2:J') === -1) {
    productsSheet.getRange('I2').setFormula(FORMULA_STOCK_BAL);
  }
  if (String(formulas[3] || '').indexOf('stock_out!E2:E') === -1) {
    productsSheet.getRange('J2').setFormula(FORMULA_TOTAL_OUT);
  }
}

function ensureSchemasFast_(ss, forceCheck) {
  const cache = CacheService.getScriptCache();
  if (!forceCheck && cache.get(SCHEMA_CACHE_KEY) === '1') {
    return;
  }

  ensureBranchesSheet_(ss);
  // รักษาข้อมูลใน users ไว้ทั้งหมด เพียงเติมหัวคอลัมน์ F1 = branch_ids
  ensureSheetHeadersOnly_(ss, SHEETS.USERS, USER_HEADERS);
  const productsSheet = ensureSheetHeadersOnly_(
    ss,
    SHEETS.PRODUCTS,
    PRODUCT_HEADERS
  );
  ensureSheetHeadersOnly_(ss, SHEETS.STOCK_IN, STOCK_IN_HEADERS);
  ensureSheetHeadersOnly_(ss, SHEETS.SALES, SALES_HEADERS);
  ensureSheetHeadersOnly_(ss, SHEETS.STOCK_OUT, STOCK_OUT_HEADERS);
  ensureProductFormulas_(productsSheet);

  cache.put(SCHEMA_CACHE_KEY, '1', TOKEN_TTL_SECONDS);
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
    message:
      'สิทธิ์ผู้ใช้งานของคุณ (' +
      userRole +
      ') ไม่ได้รับอนุญาตให้ทำรายการนี้',
  };
}

function normalizeStockInStatus_(rawStatus) {
  return String(rawStatus || '').trim().toLowerCase() === 'pending'
    ? 'pending'
    : 'verified';
}

function normalizeSaleStatus_(rawStatus) {
  return String(rawStatus || '').trim().toLowerCase() === 'cancelled'
    ? 'cancelled'
    : 'completed';
}

function verifyToken_(token) {
  if (!token) return null;
  const cached = CacheService.getScriptCache().get(
    'AUTH_' + String(token).trim()
  );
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
        '" กรุณาสร้างแท็บให้ครบ หรือรันฟังก์ชัน setupSheets()'
    );
  }
  return sheet;
}

function resolveEntryDate_(rawDate, fallbackDate) {
  const str = String(rawDate || '').trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(str)) {
    const parts = str.split('-');
    const y = parseInt(parts[0], 10);
    const m = parseInt(parts[1], 10);
    const d = parseInt(parts[2], 10);
    const dt = new Date(y, m - 1, d);
    if (
      !isNaN(dt.getTime()) &&
      dt.getFullYear() === y &&
      dt.getMonth() === m - 1 &&
      dt.getDate() === d
    ) {
      return str;
    }
  }
  return fallbackDate;
}

function formatSheetDate_(val) {
  if (!val) return '';
  if (
    Object.prototype.toString.call(val) === '[object Date]' &&
    !isNaN(val.getTime())
  ) {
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
  if (
    Object.prototype.toString.call(val) === '[object Date]' &&
    !isNaN(val.getTime())
  ) {
    return Utilities.formatDate(val, TIMEZONE, 'HH:mm:ss');
  }
  return String(val).trim();
}

function formatSheetDateTime_(val) {
  if (!val) return '';
  if (
    Object.prototype.toString.call(val) === '[object Date]' &&
    !isNaN(val.getTime())
  ) {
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
 * ฟังก์ชันตั้งค่าหัวตารางเริ่มต้นทั้ง 6 แท็บ (ไม่ลบข้อมูลในแท็บ users เดิม)
 */
function setupSheets() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  ensureSchemasFast_(ss, true);

  const usersSheet = ss.getSheetByName(SHEETS.USERS);
  if (usersSheet.getLastRow() < 2) {
    usersSheet
      .getRange(2, 1, 3, 6)
      .setValues([
        [
          'admin',
          sha256Hex_('123456'),
          'ผู้ดูแลระบบ Sirigreen',
          'admin',
          'active',
          '',
        ],
        [
          'sale01',
          sha256Hex_('123456'),
          'พนักงานขาย',
          'sale',
          'active',
          'BR01',
        ],
        [
          'pack01',
          sha256Hex_('123456'),
          'ฝ่ายแพ็ค/คลังสินค้า',
          'pack',
          'active',
          'BR01',
        ],
      ]);
  }
}
