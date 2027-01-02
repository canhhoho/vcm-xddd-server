import type { TablePaginationConfig } from 'antd';

/** Phân trang chung cho các bảng danh sách: 20 dòng/trang, hiện "1–20 / 44". */
export const LIST_PAGINATION: TablePaginationConfig = {
    defaultPageSize: 20,
    showSizeChanger: true,
    showTotal: (total, range) => `${range[0]}–${range[1]} / ${total}`,
};
