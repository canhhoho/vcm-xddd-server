/**
 * File Routes — POST /files/link
 *
 * Đổi URL lưu trong DB ("/uploads/contracts/<tên>") lấy link mở được trong vài phút.
 * Quyền theo thư mục: contracts và invoices -> cột `contracts`, projects -> `projects`.
 */
const router = require('express').Router();
const fs = require('fs');
const path = require('path');
const { query } = require('../config/database');
const { badRequest, forbidden } = require('./_planValidators');
const { loadModulePermissions } = require('../middleware/moduleAccess');
const { canRead } = require('../services/accessLevels');
const SecurityService = require('../services/securityService');

const UPLOAD_ROOT = path.join(__dirname, '..', '..', 'uploads');
const MODULE_OF_DIR = { contracts: 'contracts', invoices: 'contracts', projects: 'projects' };

/** Tên file đã giải mã, từ một URL bất kỳ. */
function fileNameOf(url) {
  const name = url.trim().split('?')[0].split('/').pop();
  try { return decodeURIComponent(name); } catch { return name; /* tên cũ chưa encode, có dấu % */ }
}

/** "/uploads/<thư mục>/<tên>" -> { dir, name }. Đúng hai cấp, không cho đi ngược thư mục. */
function parseUploadUrl(url) {
  const m = /^\/uploads\/(contracts|invoices|projects)\/([^/?#]+)$/.exec(String(url || ''));
  if (!m) throw badRequest('Invalid file url');
  const name = fileNameOf(m[2]);
  if (/[/\\\0]/.test(name) || name === '.' || name === '..') throw badRequest('Invalid file url');
  return { dir: m[1], name };
}

/**
 * Trước 9/2026 trang Dự án tải file qua /contracts/upload, nên file của dự án cũ nằm
 * trong uploads/contracts. Người chỉ có quyền Dự án vẫn phải mở được các file đó, trừ
 * khi chính file ấy cũng gắn với hợp đồng/hoá đơn: nếu không, ai sửa được dự án chỉ cần
 * dán link hợp đồng vào dự án của mình là đọc được.
 */
async function belongsOnlyToProject(name) {
  // So theo tên file ĐÃ GIẢI MÃ, không so chuỗi URL: cùng một file viết được thành nhiều
  // URL (%e1/%E1, %31/1...), so chuỗi thì chỉ cần đổi cách viết là qua được.
  const { rows } = await query(`
    SELECT file_urls AS urls, TRUE AS is_project FROM projects WHERE file_urls <> ''
    UNION ALL SELECT file_urls, FALSE FROM contracts WHERE file_urls <> ''
    UNION ALL SELECT files, FALSE FROM invoices WHERE files <> ''
  `);
  const holders = rows.filter(r => r.urls.split(/[\r\n,]+/).some(u => fileNameOf(u) === name));
  return holders.length > 0 && holders.every(r => r.is_project);
}

router.post('/link', async (req, res, next) => {
  try {
    const { dir, name } = parseUploadUrl(req.body?.url);
    const { isAdmin, byModule } = await loadModulePermissions(req);

    const allowed = isAdmin
      || canRead(byModule[MODULE_OF_DIR[dir]])
      || (dir === 'contracts' && canRead(byModule.projects) && await belongsOnlyToProject(name));
    if (!allowed) throw forbidden('Forbidden: no access to this file');

    if (!fs.existsSync(path.join(UPLOAD_ROOT, dir, name))) {
      const err = new Error('File not found');
      err.statusCode = 404;
      throw err;
    }

    const ticket = SecurityService.generateFileTicket(`${dir}/${name}`);
    res.json({ success: true, data: { url: `/uploads/${dir}/${encodeURIComponent(name)}?ticket=${ticket}` } });
  } catch (err) {
    next(err);
  }
});

module.exports = router;
