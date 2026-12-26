/**
 * Tiện ích cho file đính kèm (hợp đồng, hoá đơn, dự án).
 *
 * Server lưu file dưới tên "<timestamp>-<random>-<tên gốc>" (xem
 * server/src/middleware/fileUpload.js). File tải lên trước 2026-11 có dạng cũ
 * "<timestamp>-<random>.ext", không còn giữ tên gốc — hiển thị nguyên tên đó.
 */
import { message } from 'antd';
import i18n from '../i18n/config';
import { apiService } from '../services/api';

const STORED_NAME_RE = /^\d{13}-[a-z0-9]{4,16}-(.+)$/;
const PREVIEW_EXT = /\.(pdf|jpe?g|png|webp|gif)$/i;

/** Tách chuỗi file_urls (xuống dòng hoặc dấu phẩy) thành mảng URL. */
export const splitFileUrls = (raw?: string | null): string[] =>
    raw ? raw.split(/[\r\n,]+/).map(s => s.trim()).filter(Boolean) : [];

/** Tên hiển thị (tên gốc người dùng đã tải lên) từ URL. */
export const getAttachmentName = (url: string, index = 0): string => {
    let name = url.split('?')[0].split('/').pop() || '';
    try { name = decodeURIComponent(name); } catch { /* URL cũ chưa encode */ }
    if (!name) return `file_${index + 1}`;
    const m = STORED_NAME_RE.exec(name);
    return m ? m[1] : name;
};

/** Trình duyệt mở xem trực tiếp được (PDF, ảnh). Word/Excel phải tải về. */
export const isPreviewable = (url: string): boolean => PREVIEW_EXT.test(url.split('?')[0]);

/** File do server này giữ, phải xin link có hạn mới mở được. Link ngoài (Drive...) mở thẳng. */
const isServerFile = (url: string): boolean => url.startsWith('/uploads/');

/** Link mở được ngay, hoặc null (đã báo lỗi cho người dùng). */
const resolveLink = async (url: string): Promise<string | null> => {
    if (!isServerFile(url)) return url;
    const res = await apiService.getFileLink(url);
    if (res.success && res.data) return res.data.url;
    message.error(i18n.t('common.fileOpenError'));
    return null;
};

const clickDownload = (href: string, name: string): void => {
    const link = document.createElement('a');
    link.href = href;
    link.download = name;
    link.rel = 'noopener';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
};

/** Mở file ở tab mới để xem. */
export const openAttachment = async (url: string): Promise<void> => {
    if (!isServerFile(url)) {
        window.open(url, '_blank', 'noopener,noreferrer');
        return;
    }
    // Mở tab NGAY trong cú bấm rồi mới xin link: gọi window.open sau await là bị trình
    // duyệt chặn popup. Không dùng 'noopener' được vì khi đó window.open trả về null.
    const tab = window.open('', '_blank');
    if (tab) tab.opener = null;
    const link = await resolveLink(url);
    if (!link) tab?.close();
    else if (tab) tab.location.replace(link);
    else clickDownload(`${link}&download=1`, getAttachmentName(url)); // popup bị chặn
};

/** Tải file về với tên gốc. */
export const downloadAttachment = async (url: string, index = 0): Promise<void> => {
    const link = await resolveLink(url);
    if (link) clickDownload(isServerFile(url) ? `${link}&download=1` : link, getAttachmentName(url, index));
};
