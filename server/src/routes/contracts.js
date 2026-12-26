/**
 * Contract Routes — CRUD /contracts
 * Port of getContracts, createContract, updateContract, deleteContract from Code.gs
 *
 * Phân quyền: mount kèm moduleAccess('contracts') trong app.js.
 */
const router = require('express').Router();
const { query } = require('../config/database');
const { v4: uuidv4 } = require('uuid');
const CacheService = require('../services/cacheService');
const {
  badRequest, conflict, staleRecord, assertDateRange, assertRequiredDate, assertRequiredText,
} = require('./_planValidators');
const { createUploader, removeUploadedFiles: removeFiles, removeDroppedFiles, toPublicUrls } = require('../middleware/fileUpload');
const { toInvoice } = require('./invoices');
const { resolveAmounts, DEFAULT_TAX_RATE } = require('./_taxAmounts');

// Cấu hình multer (allowlist đuôi + MIME) nằm ở middleware/fileUpload.js để
// mỗi module có endpoint upload riêng đi qua đúng middleware phân quyền của nó.
const UPLOAD_SUBDIR = 'contracts';
const upload = createUploader(UPLOAD_SUBDIR);

// Helper: log activity
async function logActivity(email, action, description) {
  try {
    await query(
      'INSERT INTO activities (id, email, action, description) VALUES ($1, $2, $3, $4)',
      [uuidv4(), email, action, description]
    );
  } catch (err) {
    console.error('logActivity error:', err.message);
  }
}

/** Xoá file đính kèm của hợp đồng khỏi đĩa. Bỏ qua file không tồn tại. */
function removeUploadedFiles(raw) {
  removeFiles(raw, UPLOAD_SUBDIR);
}

// IN_PROGRESS là giá trị chuẩn (khớp APP_CONFIG.STATUS). INPROCESS là biến thể cũ
// do form sinh ra trước đây — nhận vào rồi chuẩn hoá thay vì để hai giá trị cùng tồn tại.
const CONTRACT_STATUSES = ['TODO', 'IN_PROGRESS', 'DONE'];

function normalizeStatus(status) {
  if (status === undefined || status === null || status === '') return 'TODO';
  const s = String(status).toUpperCase();
  const canonical = s === 'INPROCESS' ? 'IN_PROGRESS' : s;
  if (!CONTRACT_STATUSES.includes(canonical)) {
    throw badRequest(`Invalid status. Must be one of: ${CONTRACT_STATUSES.join(', ')}`);
  }
  return canonical;
}

// GET /contracts
router.get('/', async (req, res, next) => {
  try {
    const data = await CacheService.getOrSet('CONTRACTS_LIST', async () => {
      const result = await query(`
        SELECT c.*, c.xmin::text as version, b.name as branch_name, b.code as branch_code,
               COALESCE(inv.total_invoiced, 0) as total_invoiced
        FROM contracts c
        LEFT JOIN branches b ON c.branch_id = b.id
        LEFT JOIN (
          SELECT contract_id, SUM(value) as total_invoiced
          FROM invoices
          GROUP BY contract_id
        ) inv ON inv.contract_id = c.id
        ORDER BY c.created_at DESC
      `);

      const contracts = result.rows.map(r => {
        const value = parseFloat(r.value) || 0;
        const totalInvoiced = parseFloat(r.total_invoiced) || 0;
        // Tiến độ = phần giá trị hợp đồng ĐÃ XUẤT HOÁ ĐƠN, không phải phần đã thu
        // tiền. Cùng công thức với percentInvoiced trong ContractDetailModal.tsx,
        // nên số ngoài danh sách khớp thanh xanh dương trong modal chi tiết.
        // Luôn tính lại từ hoá đơn; cột contracts.progress không được đọc.
        const progress = value > 0 ? Math.round((totalInvoiced / value) * 100) : 0;

        return {
          id: r.id,
          code: r.code,
          name: r.name,
          provinceId: r.branch_id,
          branchName: r.branch_name || '',
          branchCode: r.branch_code || '',
          businessField: r.business_field,
          // `value` là số ĐÃ GỒM THUẾ (trên hợp đồng); `valueBeforeTax` là số mà
          // chỉ tiêu Nguồn việc đọc. Xem _taxAmounts.js.
          value,
          valueBeforeTax: parseFloat(r.value_before_tax) || 0,
          taxRate: r.tax_rate !== null && r.tax_rate !== undefined
            ? parseFloat(r.tax_rate)
            : DEFAULT_TAX_RATE,
          startDate: r.start_date,
          endDate: r.end_date,
          status: r.status,
          fileUrl: r.file_urls || '',
          note: r.note || '',
          investor: r.investor || '',
          progress,
          createdAt: r.created_at,
          createdBy: r.created_by || '',
          // Phiên bản dòng; PUT phải gửi lại đúng giá trị này. Xem staleRecord().
          version: r.version,
        };
      });

      return { success: true, data: contracts };
    }, CacheService.TTL.SHORT);

    res.json(data);
  } catch (err) {
    next(err);
  }
});

// POST /contracts
router.post('/', async (req, res, next) => {
  try {
    const d = req.body;
    const code = assertRequiredText(d.code, 'code', 100);
    const name = assertRequiredText(d.name, 'name', 1000);
    // Ba cột tiền luôn được tính cùng nhau: client gửi số TRƯỚC thuế, `value`
    // (số trên hợp đồng) là dẫn xuất. Xem _taxAmounts.js.
    const { valueBeforeTax, taxRate, value } = resolveAmounts(d);
    assertDateRange(d.startDate, d.endDate, 'startDate', 'endDate');
    // Cùng lý do như issued_date của hoá đơn: thiếu start_date thì hợp đồng rơi khỏi
    // mọi thống kê theo năm/tháng nhưng vẫn cộng vào tổng all-time.
    assertRequiredDate(d.startDate, 'startDate');

    const dup = await query('SELECT 1 FROM contracts WHERE code = $1', [code]);
    if (dup.rowCount > 0) throw conflict(`Contract code already exists: ${code}`);

    const id = uuidv4();
    const userId = req.user?.id || '';

    // Không ghi cột `progress` nữa — nó là cột chết, GET luôn tính lại từ invoices.
    await query(`
      INSERT INTO contracts (id, code, name, branch_id, business_field,
                             value, value_before_tax, tax_rate,
                             start_date, end_date, status, file_urls, note, investor, created_by)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)
    `, [
      id, code, name, d.provinceId || d.branchId || '',
      d.businessField || '', value, valueBeforeTax, taxRate,
      d.startDate || null, d.endDate || null,
      normalizeStatus(d.status), d.fileUrls || d.fileUrl || '', d.note || '',
      d.investor || '', userId
    ]);

    await logActivity(req.user?.email || userId, 'CONTRACT_CREATE', `Created contract ${code}`);
    CacheService.clear(['CONTRACTS_LIST']); CacheService.invalidateDashboard();

    res.json({ success: true, data: { id } });
  } catch (err) {
    next(err);
  }
});

// PUT /contracts/:id — body bắt buộc có `version` lấy từ GET /contracts
router.put('/:id', async (req, res, next) => {
  try {
    const { id } = req.params;
    const d = req.body;

    if (d.code !== undefined) assertRequiredText(d.code, 'code', 100);
    if (d.name !== undefined) assertRequiredText(d.name, 'name', 1000);
    if (d.startDate !== undefined && d.endDate !== undefined) {
      assertDateRange(d.startDate, d.endDate, 'startDate', 'endDate');
    }

    const cur = await query(
      `SELECT value, value_before_tax, tax_rate, file_urls, xmin::text AS version
       FROM contracts WHERE id = $1`, [id]
    );
    if (cur.rowCount === 0) {
      const err = new Error('Contract not found');
      err.statusCode = 404;
      throw err;
    }
    const current = cur.rows[0];
    // Thiếu `version` cũng bị từ chối: tab trình duyệt mở từ trước khi nâng cấp
    // không gửi trường này và chính nó là nơi giữ dữ liệu cũ lâu nhất.
    if (d.version !== current.version) {
      // Danh sách trong cache có thể chính là bản cũ → xoá để lần tải lại ra bản mới.
      CacheService.clear(['CONTRACTS_LIST']);
      throw staleRecord();
    }

    if (d.code !== undefined) {
      const dup = await query('SELECT 1 FROM contracts WHERE code = $1 AND id <> $2', [d.code, id]);
      if (dup.rowCount > 0) throw conflict(`Contract code already exists: ${d.code}`);
    }

    // Mỗi cột chỉ nhận MỘT khoá đầu vào. Trước đây map cả `branchId` lẫn
    // `provinceId` về `branch_id`; gửi cả hai sinh "SET branch_id=$1, branch_id=$2"
    // → PostgreSQL 42701 multiple assignments to same column.
    // `value` CỐ Ý không có trong bảng này: nó là số dẫn xuất từ value_before_tax
    // và tax_rate, phải tính lại cả cụm ba cột bên dưới. Map thẳng vào đây sẽ cho
    // phép client ghi `value` lệch khỏi `value_before_tax`.
    const mapping = {
      code: 'code', name: 'name', provinceId: 'branch_id',
      businessField: 'business_field',
      startDate: 'start_date', endDate: 'end_date', status: 'status',
      fileUrls: 'file_urls', note: 'note', investor: 'investor'
    };

    const fields = [];
    const values = [];
    let idx = 1;

    for (const [jsKey, dbCol] of Object.entries(mapping)) {
      if (d[jsKey] !== undefined) {
        fields.push(`${dbCol} = $${idx}`);
        values.push(jsKey === 'status' ? normalizeStatus(d[jsKey]) : d[jsKey]);
        idx++;
      }
    }

    // Ba cột tiền đi chung một cụm, tính từ bản ghi hiện tại: sửa riêng thuế suất
    // thì value_before_tax giữ nguyên còn `value` phải tính lại theo suất mới.
    if (d.valueBeforeTax !== undefined || d.taxRate !== undefined || d.value !== undefined) {
      const amounts = resolveAmounts(d, current);
      fields.push(`value = $${idx}`);            values.push(amounts.value);          idx++;
      fields.push(`value_before_tax = $${idx}`); values.push(amounts.valueBeforeTax); idx++;
      fields.push(`tax_rate = $${idx}`);         values.push(amounts.taxRate);        idx++;
    }

    if (fields.length === 0) throw badRequest('No fields to update');

    // So lại `xmin` ngay trong UPDATE: hai request cùng qua được bước kiểm ở trên
    // thì chỉ một request ghi được, request kia khớp 0 dòng.
    values.push(id, current.version);
    const result = await query(
      `UPDATE contracts SET ${fields.join(', ')}
       WHERE id = $${idx} AND xmin::text = $${idx + 1}
       RETURNING xmin::text AS version`, values
    );
    if (result.rowCount === 0) {
      CacheService.clear(['CONTRACTS_LIST']);
      throw staleRecord();
    }

    // Dọn những file người dùng đã gỡ khỏi hợp đồng (bấm xoá vì tải nhầm). Không
    // dọn thì file mồ côi nằm trên đĩa mãi mãi.
    if (d.fileUrls !== undefined) removeDroppedFiles(current.file_urls, d.fileUrls, UPLOAD_SUBDIR);

    await logActivity(req.user?.email || '', 'CONTRACT_UPDATE', `Updated contract ${id}`);
    CacheService.clear(['CONTRACTS_LIST']); CacheService.invalidateDashboard();

    res.json({ success: true, data: { version: result.rows[0].version } });
  } catch (err) {
    next(err);
  }
});

// DELETE /contracts/:id
router.delete('/:id', async (req, res, next) => {
  try {
    const { id } = req.params;

    // Lấy đường dẫn file trước khi xoá: invoices bị cascade nên sau DELETE
    // không còn cách nào biết file nào cần dọn.
    const files = await query(
      `SELECT c.file_urls,
              COALESCE(string_agg(i.files, chr(10)) FILTER (WHERE i.files <> ''), '') AS invoice_files
       FROM contracts c
       LEFT JOIN invoices i ON i.contract_id = c.id
       WHERE c.id = $1
       GROUP BY c.file_urls`,
      [id]
    );

    const result = await query('DELETE FROM contracts WHERE id = $1 RETURNING code', [id]);
    if (result.rowCount === 0) {
      const err = new Error('Contract not found');
      err.statusCode = 404;
      throw err;
    }

    if (files.rowCount > 0) {
      removeUploadedFiles(files.rows[0].file_urls);
      removeUploadedFiles(files.rows[0].invoice_files);
    }

    await logActivity(req.user?.email || '', 'CONTRACT_DELETE', `Deleted contract ${result.rows[0].code}`);
    CacheService.clear(['CONTRACTS_LIST']); CacheService.invalidateDashboard();

    res.json({ success: true });
  } catch (err) {
    next(err);
  }
});

// POST /contracts/upload — file upload
router.post('/upload', upload.array('files', 20), async (req, res, next) => {
  try {
    if (!req.files || req.files.length === 0) {
      throw badRequest('No files uploaded');
    }

    const urls = toPublicUrls(req.files, UPLOAD_SUBDIR);

    res.json({
      success: true,
      data: { urls },
      message: `Uploaded ${req.files.length} file(s)`
    });
  } catch (err) {
    next(err);
  }
});

// GET /contracts/:contractId/invoices — invoices for a specific contract
router.get('/:contractId/invoices', async (req, res, next) => {
  try {
    const { contractId } = req.params;
    const result = await query(
      'SELECT *, xmin::text AS version FROM invoices WHERE contract_id = $1 ORDER BY created_at ASC',
      [contractId]
    );
    // Dùng chung mapper của invoices.js để hai đường không lệch nhau.
    res.json({ success: true, data: result.rows.map(toInvoice) });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
