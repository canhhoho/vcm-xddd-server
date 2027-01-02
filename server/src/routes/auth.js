/**
 * Auth Routes — POST /auth/login, PUT /auth/change-password
 * Port of handleLogin() and changePassword() from Code.gs
 */
const router = require('express').Router();
const { query } = require('../config/database');
const { v4: uuidv4 } = require('uuid');
const SecurityService = require('../services/securityService');
const { isLockedRole } = require('../services/accessLevels');

async function logActivity(email, action, description) {
  try {
    await query('INSERT INTO activities (id, email, action, description) VALUES ($1, $2, $3, $4)',
      [uuidv4(), email, action, description]);
  } catch (e) { console.error('logActivity:', e.message); }
}
router.post('/login', async (req, res) => {
  try {
    const { email, password } = req.body;
    if (!email || !password) {
      return res.json({ success: false, error: 'Email và mật khẩu không được để trống', code: 'LOGIN_REQUIRED_FIELDS' });
    }

    // Find user by email
    const result = await query('SELECT * FROM users WHERE LOWER(email) = LOWER($1)', [email.trim()]);

    if (result.rows.length === 0) {
      return res.json({ success: false, error: 'Email hoặc mật khẩu không đúng', code: 'LOGIN_INVALID' });
    }

    const user = result.rows[0];
    const hashedInput = SecurityService.hashPassword(password);

    // Check password: try hash first, then plain text (GAS compatibility)
    let isValid = false;
    let needsMigration = false;

    if (hashedInput === user.password) {
      isValid = true;
    } else if (password === user.password) {
      // Plain text fallback (for data migrated from Google Sheets)
      isValid = true;
      needsMigration = true;
    }

    if (!isValid) {
      return res.json({ success: false, error: 'Email hoặc mật khẩu không đúng', code: 'LOGIN_INVALID' });
    }

    // Sau khi kiểm mật khẩu, để người ngoài không dò được tài khoản nào đang bị khoá.
    if (isLockedRole(user.role)) {
      return res.json({ success: false, error: 'Tài khoản đã bị khoá. Vui lòng liên hệ quản trị viên.', code: 'ACCOUNT_LOCKED' });
    }

    // Auto-migrate plain text password to hash
    if (needsMigration) {
      await query('UPDATE users SET password = $1 WHERE id = $2', [hashedInput, user.id]);
      console.log(`🔒 Auto-migrated password for user ${user.email}`);
    }

    // Generate JWT token
    const token = SecurityService.generateToken(user);

    // Log login activity
    await logActivity(user.email, 'LOGIN', `User logged in`);

    // Đánh dấu online ngay, không phải chờ nhịp heartbeat đầu tiên (60s sau).
    await query('UPDATE users SET last_seen_at = NOW() WHERE id = $1', [user.id]);

    // Response (never return password)
    const { password: _, ...safeUser } = user;

    res.json({
      success: true,
      user: {
        id: safeUser.id,
        email: safeUser.email,
        name: safeUser.name,
        role: safeUser.role,
        positionCode: safeUser.position_code,
        positionName: safeUser.position_name,
        category: safeUser.category,
        branches: safeUser.branches,
        contracts: safeUser.contracts,
        projects: safeUser.projects,
        targets: safeUser.targets,
        business: safeUser.business,
        plans_bd: safeUser.plans_bd,
        plans_mkt: safeUser.plans_mkt,
        plans_qs: safeUser.plans_qs,
        plans_des: safeUser.plans_des,
        plans_pm: safeUser.plans_pm,
      },
      token
    });
  } catch (err) {
    console.error('Login error:', err);
    res.json({ success: false, error: 'Lỗi đăng nhập: ' + err.message, code: 'LOGIN_FAILED' });
  }
});

// PUT /auth/change-password
router.put('/change-password', async (req, res) => {
  try {
    const { oldPassword, newPassword } = req.body;
    const userId = req.user.id;

    if (!oldPassword || !newPassword) {
      return res.json({ success: false, error: 'Cần nhập mật khẩu cũ và mới', code: 'PASSWORD_FIELDS_REQUIRED' });
    }

    const result = await query('SELECT password FROM users WHERE id = $1', [userId]);
    if (result.rows.length === 0) {
      return res.json({ success: false, error: 'Không tìm thấy user', code: 'USER_NOT_FOUND' });
    }

    const currentHash = result.rows[0].password;
    if (SecurityService.hashPassword(oldPassword) !== currentHash) {
      return res.json({ success: false, error: 'Mật khẩu cũ không đúng', code: 'OLD_PASSWORD_INCORRECT' });
    }

    const newHash = SecurityService.hashPassword(newPassword);
    await query('UPDATE users SET password = $1 WHERE id = $2', [newHash, userId]);

    res.json({ success: true, message: 'Đổi mật khẩu thành công' });
  } catch (err) {
    console.error('Change password error:', err);
    res.json({ success: false, error: err.message });
  }
});

module.exports = router;
