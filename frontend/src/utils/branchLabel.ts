/**
 * Mã và tên chi nhánh để HIỂN THỊ theo ngôn ngữ đang chọn.
 *
 * "XDDD" là viết tắt tiếng Việt (Xây dựng dân dụng), sang tiếng Anh phải thành "CONS" /
 * "Construction Department". Mã các tỉnh (YGN, EBG…) giữ nguyên ở cả hai ngôn ngữ.
 *
 * Chỉ dùng lúc in ra màn hình / file Excel. So khớp, lọc và form sửa chi nhánh phải dùng
 * `code`, `name` gốc trong DB, nếu không sẽ ghi nhầm bản dịch xuống DB.
 */
import type { TFunction } from 'i18next';

/** Chi nhánh có bản dịch: `branches.unitCode.<mã>` và `branches.unitName.<mã>` trong locales */
const TRANSLATED_CODES = ['XDDD'];

export const branchCodeLabel = (t: TFunction, code?: string): string =>
    code && TRANSLATED_CODES.includes(code) ? t(`branches.unitCode.${code}`, { value: code }) : code || '';

export const branchNameLabel = (t: TFunction, branch?: { code?: string; name?: string }): string =>
    branch?.code && TRANSLATED_CODES.includes(branch.code)
        ? t(`branches.unitName.${branch.code}`, { value: branch.name || branch.code })
        : branch?.name || '';
