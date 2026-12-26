import React from 'react';
import { Alert, Button } from 'antd';
import { useTranslation } from 'react-i18next';

interface LoadErrorAlertProps {
    /** Tiêu đề, vd "Không thể tải danh sách hợp đồng" */
    title: string;
    error: unknown;
    onRetry: () => void;
    retrying?: boolean;
}

/**
 * Báo tải dữ liệu thất bại. Thiếu nó thì bảng chỉ hiện "Trống" — người dùng không
 * phân biệt được "chưa có dữ liệu" với "mất mạng / hết quyền / server lỗi".
 */
export const LoadErrorAlert: React.FC<LoadErrorAlertProps> = ({ title, error, onRetry, retrying }) => {
    const { t } = useTranslation();
    if (!error) return null;
    return (
        <Alert
            type="error"
            showIcon
            style={{ marginBottom: 12 }}
            title={title}
            description={error instanceof Error ? error.message : undefined}
            action={<Button size="small" onClick={onRetry} loading={retrying}>{t('common.retry')}</Button>}
        />
    );
};
