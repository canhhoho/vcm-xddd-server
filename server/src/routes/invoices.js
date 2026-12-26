/**
 * Invoice Routes — CRUD /invoices
 * Port of getAllInvoices, getInvoices, createInvoice, updateInvoice, deleteInvoice from Code.gs
 *
 * Phân quyền: mount kèm moduleAccess('contracts') trong app.js (hoá đơn không có
 * cột quyền riêng, dùng chung quyền hợp đồng).
 */
const router = require('express').Router();
const { query } = require('../config/database');
const { v4: uuidv4 } = require('uuid');
const CacheService = require('../services/cacheService');
const { badRequest, staleRecord, assertRequiredDate, assertNonNegative } = require('./_planValidators');
const { resolveAmounts, DEFAULT_TAX_RATE } = require('./_taxAmounts');
const { removeUploadedFiles, removeDroppedFiles } = require('../middleware/fileUpload');

// File hoá đơn được tải lên qua POST /contracts/upload nên nằm chung uploads/contracts/.
const UPLOAD_SUBDIR = 'contracts';

async function logActivity(email, action, description) {
  try {
    await query('INSERT INTO activities (id, email, action, description) VALUES ($1, $2, $3, $4)',
      [uuidv4(), email, action, description]);
  } catch (e) { console.error('logActivity:', e.message); }
}

// Helper: transform DB row → camelCase
// Export để contracts.js dùng lại, tránh hai bản mapping lệch nhau.
function toInvoice(r) {
  return {
    id: r.id,
    contractId: r.contract_id,
    invoiceNumber: r.invoice_number,
    installment: r.installment || '',
    // `value` là số ĐÃ GỒM THUẾ (trên hoá đơn); `valueBeforeTax` là số doanh thu
    // thực mà Dashboard và trang Chỉ tiêu đọc. Xem _taxAmounts.js.
    value: parseFloat(r.value) || 0,
    valueBeforeTax: parseFloat(r.value_before_tax) || 0,
    taxRate: r.tax_rate !== null && r.tax_rate !== undefined
      ? parseFloat(r.tax_rate)
      : DEFAULT_TAX_RATE,
    issuedDate: r.issued_date,
    paidAmount: r.payment !== null && r.payment !== undefined ? parseFloat(r.payment) : null,
    createdAt: r.created_at,
    files: r.files || '',
    // Phiên bản dòng; PUT phải gửi lại đúng giá trị này. Xem staleRecord().
    version: r.version,
    // joined fields
    contractCode: r.contract_code || '',
    contractName: r.contract_name || '',
    branchCode: r.branch_code || '',
  };
}

// GET /invoices — all invoices
router.get('/', async (req, res, next) => {
  try {
    const result = await query(`
      SELECT i.*, i.xmin::text as version, c.code as contract_code, c.name as contract_name,
             b.code as branch_code
      FROM invoices i
      LEFT JOIN contracts c ON i.contract_id = c.id
      LEFT JOIN branches b ON c.branch_id = b.id
      ORDER BY i.created_at DESC
    `);
    res.json({ success: true, data: result.rows.map(toInvoice) });
  } catch (err) {
    next(err);
  }
});

// POST /invoices
router.post('/', async (req, res, next) => {
  try {
    const d = req.body.data || req.body;

    if (!d.contractId) throw badRequest('contractId is required');

    const exists = await query('SELECT 1 FROM contracts WHERE id = $1', [d.contractId]);
    if (exists.rowCount === 0) throw badRequest('Contract not found');

    // Ba cột tiền luôn được tính cùng nhau: client gửi số TRƯỚC thuế, `value`
    // (số trên hoá đơn) là dẫn xuất. Xem _taxAmounts.js.
    const { valueBeforeTax, taxRate, value } = resolveAmounts(d);
    const paid = assertNonNegative(d.paidAmount !== undefined ? d.paidAmount : d.payment, 'paidAmount');

    // issued_date là mốc duy nhất để dashboard xếp hoá đơn vào kỳ nào. Bỏ trống thì
    // bản ghi rơi khỏi mọi thống kê theo năm/tháng nhưng vẫn cộng vào tổng all-time,
    // khiến hai con số không bao giờ khớp. Form đã bắt buộc trường này; chặn thêm ở
    // đây để đường ghi không qua UI cũng không tạo được bản ghi mồ côi.
    assertRequiredDate(d.issuedDate, 'issuedDate');

    const id = uuidv4();
    await query(`
      INSERT INTO invoices (id, contract_id, invoice_number, installment,
                            value, value_before_tax, tax_rate, issued_date, payment, files)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
    `, [
      id, d.contractId, d.invoiceNumber || '', d.installment || '',
      value, valueBeforeTax, taxRate, d.issuedDate, paid, d.files || ''
    ]);

    // Người thực hiện lấy từ JWT, không lấy d.userId do client gửi (giả mạo được).
    await logActivity(req.user?.email || '', 'INVOICE_CREATE', `Created invoice ${d.invoiceNumber || id}`);
    CacheService.clear(['CONTRACTS_LIST']); CacheService.invalidateDashboard();

    res.json({ success: true, data: { id } });
  } catch (err) {
    next(err);
  }
});

// PUT /invoices/:id — body bắt buộc có `version` lấy từ các route GET hoá đơn
router.put('/:id', async (req, res, next) => {
  try {
    const { id } = req.params;
    const d = req.body.data || req.body;

    // Mỗi cột chỉ nhận MỘT khoá đầu vào. Trước đây map cả `paidAmount` lẫn
    // `payment` về cột `payment`; gửi cả hai sinh "SET payment=$1, payment=$2"
    // → PostgreSQL 42701 multiple assignments to same column.
    //
    // `value` CỐ Ý không có trong bảng này: nó là số dẫn xuất từ value_before_tax
    // và tax_rate, phải tính lại cả cụm ba cột bên dưới. Map thẳng vào đây sẽ cho
    // phép client ghi `value` lệch khỏi `value_before_tax`, và cũng sinh đúng lỗi
    // 42701 nói trên khi client gửi kèm `valueBeforeTax`.
    const mapping = {
      contractId: 'contract_id', invoiceNumber: 'invoice_number',
      installment: 'installment',
      issuedDate: 'issued_date', paidAmount: 'payment',
      files: 'files'
    };

    if (d.paidAmount !== undefined) assertNonNegative(d.paidAmount, 'paidAmount');

    const cur = await query(
      `SELECT value, value_before_tax, tax_rate, files, xmin::text AS version
       FROM invoices WHERE id = $1`, [id]
    );
    if (cur.rowCount === 0) {
      const err = new Error('Invoice not found');
      err.statusCode = 404;
      throw err;
    }
    const current = cur.rows[0];
    // Thiếu `version` cũng bị từ chối, cùng lý do như PUT /contracts/:id.
    if (d.version !== current.version) throw staleRecord();

    const fields = [];
    const values = [];
    let idx = 1;

    for (const [jsKey, dbCol] of Object.entries(mapping)) {
      if (d[jsKey] !== undefined) {
        fields.push(`${dbCol} = $${idx}`);
        values.push(d[jsKey]);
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

    // So lại `xmin` ngay trong UPDATE, cùng lý do như PUT /contracts/:id.
    values.push(id, current.version);
    const result = await query(
      `UPDATE invoices SET ${fields.join(', ')}
       WHERE id = $${idx} AND xmin::text = $${idx + 1}
       RETURNING xmin::text AS version`, values
    );
    if (result.rowCount === 0) throw staleRecord();

    // Dọn file người dùng đã gỡ khỏi hoá đơn (tải nhầm).
    if (d.files !== undefined) removeDroppedFiles(current.files, d.files, UPLOAD_SUBDIR);

    await logActivity(req.user?.email || '', 'INVOICE_UPDATE', `Updated invoice ${id}`);
    CacheService.clear(['CONTRACTS_LIST']); CacheService.invalidateDashboard();

    res.json({ success: true, data: { version: result.rows[0].version } });
  } catch (err) {
    next(err);
  }
});

// DELETE /invoices/:id
router.delete('/:id', async (req, res, next) => {
  try {
    const result = await query('DELETE FROM invoices WHERE id = $1 RETURNING invoice_number, files', [req.params.id]);
    if (result.rowCount === 0) {
      const err = new Error('Invoice not found');
      err.statusCode = 404;
      throw err;
    }

    // Trước đây xoá hoá đơn để lại file đính kèm mồ côi trên đĩa.
    removeUploadedFiles(result.rows[0].files, UPLOAD_SUBDIR);

    await logActivity(req.user?.email || '', 'INVOICE_DELETE', `Deleted invoice ${result.rows[0].invoice_number}`);
    CacheService.clear(['CONTRACTS_LIST']); CacheService.invalidateDashboard();

    res.json({ success: true });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
module.exports.toInvoice = toInvoice;
