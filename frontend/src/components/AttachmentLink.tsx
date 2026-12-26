import React from 'react';
import { AttachmentIcon } from './AttachmentIcon';
import { getAttachmentName, isPreviewable, openAttachment, downloadAttachment } from '../utils/attachments';

/**
 * Icon + tên file đính kèm bấm được: PDF/ảnh mở tab mới, còn lại tải về.
 * Chiếm phần còn trống của hàng; tên dài bị cắt bằng "…" (rê chuột xem đủ), không đè nút bên phải.
 *
 * Cố ý KHÔNG có `href`: server chỉ trả file qua link có vé (xem utils/attachments.ts),
 * nên link trần, kể cả mở bằng chuột giữa hay "mở trong tab mới", luôn ra lỗi 401.
 */
export const AttachmentLink: React.FC<{ url: string; index: number; fontSize?: number }> = ({ url, index, fontSize }) => {
    const name = getAttachmentName(url, index);
    const open = () => { void (isPreviewable(url) ? openAttachment(url) : downloadAttachment(url, index)); };
    return (
        // Flex thật, không dùng <Space>: Space bọc mỗi phần tử trong một div không co lại được
        // nên overflow/ellipsis của tên file không có tác dụng.
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flex: 1, minWidth: 0, marginRight: 8 }}>
            <AttachmentIcon url={url} fontSize={16} />
            <a
                role="button"
                tabIndex={0}
                title={name}
                onClick={open}
                onKeyDown={(e) => { if (e.key === 'Enter') open(); }}
                style={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontSize }}
            >
                {name}
            </a>
        </div>
    );
};

export default AttachmentLink;
