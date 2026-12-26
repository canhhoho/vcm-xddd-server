import { useQuery } from '@tanstack/react-query';
import { apiService } from '../services/api';
import { unwrap } from '../services/unwrap';

export const INVOICE_KEYS = {
    all: ['invoices'] as const,
    list: () => [...INVOICE_KEYS.all, 'list'] as const,
    byContract: (contractId: string) => [...INVOICE_KEYS.all, 'contract', contractId] as const,
};

// Sau khi ghi hoá đơn, gọi useInvalidateContractData() trong useContracts.ts:
// hoá đơn, tiến độ hợp đồng và Dashboard phải làm mới cùng nhau.

/**
 * OFFLINE_AWARE: mặc định React Query tạm dừng khi mất mạng — không lỗi, không loading —
 * nên bảng hiện "Trống" còn nút Lưu quay mãi. 'always' để request chạy và báo lỗi thật.
 */
const OFFLINE_AWARE = { networkMode: 'always' } as const;

/** Mọi hoá đơn (tab "Danh sách Hoá đơn") */
export const useAllInvoices = (enabled = true) => useQuery({
    ...OFFLINE_AWARE,
    queryKey: INVOICE_KEYS.list(),
    queryFn: async () => (await unwrap(apiService.getAllInvoices(), 'Failed to fetch invoices')) ?? [],
    enabled,
    staleTime: 30 * 1000,
});

/** Hoá đơn của một hợp đồng (modal chi tiết). staleTime 0: mỗi lần mở modal đều tải lại. */
export const useContractInvoices = (contractId: string | undefined, enabled = true) => useQuery({
    ...OFFLINE_AWARE,
    queryKey: INVOICE_KEYS.byContract(contractId ?? ''),
    queryFn: async () => (await unwrap(apiService.getInvoices(contractId!), 'Failed to fetch invoices')) ?? [],
    enabled: enabled && !!contractId,
    staleTime: 0,
});
