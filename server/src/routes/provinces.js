/**
 * Province Routes — GET /provinces (alias for branches, backward compat)
 */
const router = require('express').Router();
const { query } = require('../config/database');
const { BRANCH_ORDER_SQL } = require('./_branchOrder');

// GET /provinces
router.get('/', async (req, res) => {
  try {
    const result = await query(`SELECT id, name, code FROM branches ORDER BY ${BRANCH_ORDER_SQL}`);
    res.json({ success: true, data: result.rows });
  } catch (err) {
    res.json({ success: false, error: err.message });
  }
});

module.exports = router;
