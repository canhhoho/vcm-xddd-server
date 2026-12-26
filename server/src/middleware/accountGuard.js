/**
 * VCM XDDD — Chặn tài khoản đã khoá (role = NO_ACCESS) hoặc đã xoá
 *
 * Chạy ngay sau authMiddleware cho TOÀN BỘ /api. Trước đây `role=NO_ACCESS` chỉ được
 * App.tsx kiểm ở trình duyệt; moduleAccess/planAccess/projectMemberAccess chỉ hỏi role
 * có phải ADMIN không rồi xét tiếp cột module. Nên người bị khoá mà cột `contracts` còn
 * EDIT thì token cũ vẫn đọc và sửa được hợp đồng cho tới khi hết hạn. Đặt ở một chỗ để
 * cả các route mount trần (dashboard, notifications, presence...) cũng được che.
 *
 * Trả 401 chứ không 403: frontend gặp 401 thì xoá phiên và về trang đăng nhập.
 */
const { query } = require('../config/database');
const { isLockedRole } = require('../services/accessLevels');

async function accountGuard(req, res, next) {
  // Không có req.user = đường dẫn công khai mà authMiddleware đã cho qua.
  if (!req.user) return next();
  try {
    const { rows } = await query('SELECT role FROM users WHERE id = $1', [req.user.id]);
    if (rows.length === 0 || isLockedRole(rows[0].role)) {
      return res.status(401).json({ success: false, error: 'Unauthorized: Account is locked or no longer exists' });
    }
    return next();
  } catch (err) {
    return next(err);
  }
}

module.exports = accountGuard;
