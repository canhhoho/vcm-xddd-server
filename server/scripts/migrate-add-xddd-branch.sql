-- ============================================================
-- VCM XDDD — Thêm "Phòng XDDD" vào danh mục chi nhánh để giao chỉ tiêu cho phòng
--   Mã XDDD, luôn đứng đầu danh sách: xem server/src/routes/_branchOrder.js.
--
--   node server/scripts/run-migration.js migrate-add-xddd-branch.sql
--
-- Đây là DỮ LIỆU danh mục, không phải schema: cài mới lấy từ seed-data.sql. Cố ý KHÔNG
-- mirror vào init-db.sql, vì file đó chạy mỗi lần server boot và sẽ tự thêm lại dòng này
-- sau khi người dùng đã xoá nó ở trang Chi nhánh.
--
-- An toàn khi chạy lại nhiều lần. ON CONFLICT DO NOTHING không chỉ định cột: nếu
-- đã có chi nhánh khác dùng mã XDDD (branches.code UNIQUE) thì bỏ qua, không lỗi.
-- ============================================================

INSERT INTO branches (id, name, code) VALUES ('xddd', 'Phòng XDDD', 'XDDD') ON CONFLICT DO NOTHING;

-- Kiểm tra:
--   SELECT id, code, name FROM branches WHERE code = 'XDDD';
