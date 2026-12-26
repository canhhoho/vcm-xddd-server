import React from 'react';
import { getAttachmentName, isPreviewable, openAttachment, downloadAttachment } from '../utils/attachments';

/**
 * Tên file đính kèm bấm được: PDF/ảnh mở tab mới, còn lại tải về.
 *
 * Cố ý KHÔNG có `href`: server chỉ trả file qua link có vé (xem utils/attachments.ts),
 * nên link trần, kể cả mở bằng chuột giữa hay "mở trong tab mới", luôn ra lỗi 401.
 */
export const AttachmentLink: React.FC<{ url: string; index: number; style?: React.CSSProperties }> = ({ url, index, style }) => {
    const name = getAttachmentName(url, index);
    const open = () => { void (isPreviewable(url) ? openAttachment(url) : downloadAttachment(url, index)); };
    return (
        <a
            role="button"
            tabIndex={0}
            title={name}
            onClick={open}
            onKeyDown={(e) => { if (e.key === 'Enter') open(); }}
            style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', ...style }}
        >
            {name}
        </a>
    );
};

export default AttachmentLink;
