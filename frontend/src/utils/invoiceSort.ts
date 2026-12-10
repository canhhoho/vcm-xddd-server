import type { Invoice } from '../types';

/** Mốc thời gian (ms) của một chuỗi ngày; thiếu/sai định dạng → -Infinity để xếp cuối. */
const toMs = (value?: string | null): number => {
    if (!value) return -Infinity;
    const ms = new Date(value).getTime();
    return Number.isNaN(ms) ? -Infinity : ms;
};

/**
 * Hoá đơn mới nhất lên đầu: theo ngày xuất hoá đơn giảm dần, cùng ngày thì
 * hoá đơn nhập sau đứng trước (createdAt giảm dần).
 *
 * Dùng chung cho tab "Tất cả hoá đơn" và danh sách hoá đơn trong chi tiết hợp
 * đồng — API /contracts/:id/invoices trả theo created_at tăng dần (cũ trước).
 * Trước đây so sánh bằng dayjs(issuedDate): issuedDate trống cho ra NaN, làm
 * Array.sort mất ổn định và xáo trộn cả những dòng có ngày hợp lệ.
 */
export const compareInvoicesNewestFirst = (a: Invoice, b: Invoice): number => {
    const byIssued = toMs(b.issuedDate) - toMs(a.issuedDate);
    if (byIssued !== 0 && !Number.isNaN(byIssued)) return byIssued;
    const byCreated = toMs(b.createdAt) - toMs(a.createdAt);
    return Number.isNaN(byCreated) ? 0 : byCreated;
};
