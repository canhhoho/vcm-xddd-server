import type { TFunction } from 'i18next';
import type { ApiResponse } from '../services/api.interface';

/** Server từ chối (409) vì bản ghi đã bị người khác sửa sau khi mình nạp nó. */
const STALE_RECORD = 'STALE_RECORD';

/** Thông báo cho một lần lưu thất bại: ưu tiên bản dịch theo mã lỗi, rồi tới lời của server. */
export const saveErrorText = (res: ApiResponse, t: TFunction, fallback: string): string =>
    res.code === STALE_RECORD ? t('common.staleRecord') : res.error || fallback;
