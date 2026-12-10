import React from 'react';
import {
    FilePdfOutlined,
    FileWordOutlined,
    FileExcelOutlined,
    FileImageOutlined,
    FileTextOutlined,
    FileOutlined,
} from '@ant-design/icons';
import { BRAND_COLORS } from '../styles/brandIdentity';

/** Đuôi file (chữ thường, không dấu chấm) từ URL đính kèm, bỏ query string. */
const getExt = (url: string): string => {
    const path = url.split('?')[0];
    const dot = path.lastIndexOf('.');
    return dot >= 0 ? path.slice(dot + 1).toLowerCase() : '';
};

/**
 * Icon file đính kèm theo loại file. Trước đây mọi chỗ đều dùng FilePdfOutlined
 * màu đỏ nên PDF, Word, Excel trông giống hệt nhau.
 */
export const AttachmentIcon: React.FC<{ url: string; fontSize?: number }> = ({ url, fontSize }) => {
    const ext = getExt(url);
    const style = (color: string): React.CSSProperties => ({ color, ...(fontSize ? { fontSize } : {}) });

    if (ext === 'pdf') return <FilePdfOutlined style={style(BRAND_COLORS.filePdf)} />;
    if (ext === 'doc' || ext === 'docx') return <FileWordOutlined style={style(BRAND_COLORS.fileWord)} />;
    if (ext === 'xls' || ext === 'xlsx' || ext === 'csv') return <FileExcelOutlined style={style(BRAND_COLORS.fileExcel)} />;
    if (['jpg', 'jpeg', 'png', 'webp', 'gif'].includes(ext)) return <FileImageOutlined style={style(BRAND_COLORS.fileImage)} />;
    if (ext === 'txt') return <FileTextOutlined style={style(BRAND_COLORS.fileOther)} />;
    return <FileOutlined style={style(BRAND_COLORS.fileOther)} />;
};

export default AttachmentIcon;
