import React from 'react';

interface VcmTabLabelProps {
    icon?: React.ReactNode;
    text: string;
    /** Số bản ghi, hiện thành chip sau tên tab. Bỏ trống thì không hiện. */
    count?: number;
}

/** Nhãn tab dùng chung: biểu tượng + tên + số bản ghi. Kiểu dáng ở .vcm-tab-count (App.css). */
export const VcmTabLabel: React.FC<VcmTabLabelProps> = ({ icon, text, count }) => (
    <span>
        {icon}{icon && ' '}{text}
        {count !== undefined && <span className="vcm-tab-count">{count}</span>}
    </span>
);
