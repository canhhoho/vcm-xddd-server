import type { FormInstance } from 'antd';

/**
 * `version` của bản ghi mà form ĐANG hiển thị (nạp cùng lúc với các ô nhập qua setFieldsValue).
 *
 * Không lấy version từ state của bản ghi đang sửa: antd giữ giá trị cũ trong form tới khi
 * modal mở xong (~0,3 giây), nên bấm Lưu ngay sẽ gửi chữ CŨ kèm version MỚI và ghi đè bản của
 * người khác. Form chưa nạp đúng bản ghi thì trả undefined, server sẽ từ chối (409).
 */
export const loadedVersion = (form: FormInstance, id: string): string | undefined =>
    form.getFieldValue('id') === id ? form.getFieldValue('version') : undefined;
