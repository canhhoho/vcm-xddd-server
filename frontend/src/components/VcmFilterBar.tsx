import React from 'react';

interface VcmFilterBarProps {
    /** Ô tìm kiếm (className="vcm-toolbar-search") và các bộ lọc, mỗi ô tự đặt bề rộng */
    children?: React.ReactNode;
    /** Nút thao tác, đẩy sang mép phải của thanh */
    extra?: React.ReactNode;
    className?: string;
}

/**
 * Thanh công cụ một hàng: bộ lọc bên trái, nút thao tác bên phải.
 * Kiểu dáng ở .vcm-toolbar (App.css); màn hình hẹp thì các ô tự chia hàng.
 */
export const VcmFilterBar: React.FC<VcmFilterBarProps> = ({ children, extra, className = '' }) => (
    <div className={`vcm-toolbar ${className}`.trim()}>
        {children}
        {extra && <div className="vcm-toolbar-extra">{extra}</div>}
    </div>
);
