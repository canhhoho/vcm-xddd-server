/**
 * VCM XDDD — Cổng cho file tĩnh /uploads
 *
 * Trình duyệt mở file bằng link thường nên không gửi kèm được header Authorization.
 * Thay vào đó frontend xin POST /api/files/link (kiểm đăng nhập + quyền module, xem
 * routes/files.js) và nhận link kèm vé ký sẵn, chỉ dùng cho ĐÚNG một file, hết hạn sau
 * vài phút. Không có vé hợp lệ thì không trả file.
 */
const SecurityService = require('../services/securityService');

function uploadTicket(req, res, next) {
  let filePath = '';
  try { filePath = decodeURIComponent(req.path); } catch { /* %xx hỏng -> không khớp vé nào */ }

  // So BẰNG với đường dẫn trong vé, không suy ra thư mục từ URL: express.static tự rút
  // gọn "projects/..%2fcontracts/x" thành "contracts/x" nên suy ra là bị đi vòng.
  const allowed = SecurityService.verifyFileTicket(req.query.ticket);
  if (!allowed || filePath !== `/${allowed}`) {
    return res.status(401).json({
      success: false,
      // Trình duyệt hiện thẳng JSON này, không qua lớp dịch của frontend -> ghi cả hai ngôn ngữ.
      error: 'Liên kết file không hợp lệ hoặc đã hết hạn. Hãy đăng nhập và mở lại file từ phần mềm. / '
        + 'This file link is invalid or has expired. Please sign in and open the file from the app again.',
    });
  }
  return next();
}

module.exports = uploadTicket;
