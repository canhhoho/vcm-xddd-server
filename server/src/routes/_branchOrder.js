/**
 * VCM XDDD — Thứ tự danh sách chi nhánh, dùng chung cho meta / branches / provinces
 *
 * "Phòng XDDD" nằm trong bảng branches để được giao chỉ tiêu như chi nhánh, và luôn đứng
 * đầu danh sách; sau đó là các tỉnh theo tên. Dòng này do migrate-add-xddd-branch.sql thêm.
 * IS TRUE: chi nhánh có code NULL không được nhảy lên đầu (DESC xếp NULL trước).
 */
const BRANCH_ORDER_SQL = "(code = 'XDDD') IS TRUE DESC, name";

module.exports = { BRANCH_ORDER_SQL };
