import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { apiService } from '../services/api';
import type { Contract } from '../types';
import { DASHBOARD_KEYS } from './useDashboardStats';
import { INVOICE_KEYS } from './useInvoices';

export const CONTRACT_KEYS = {
    all: ['contracts'] as const,
    list: () => [...CONTRACT_KEYS.all, 'list'] as const,
    detail: (id: string) => [...CONTRACT_KEYS.all, 'detail', id] as const,
};

export const useContracts = (enabled: boolean = true) => {
    return useQuery({
        queryKey: CONTRACT_KEYS.list(),
        queryFn: async () => {
            const response = await apiService.getContracts();
            if (!response.success) {
                throw new Error(response.error || 'Failed to fetch contracts');
            }
            return response.data as Contract[];
        },
        enabled,
        networkMode: 'always', // xem OFFLINE_AWARE trong useInvoices.ts
        // Backend đã cache CONTRACTS_LIST (TTL.SHORT). Để thêm 5 phút ở client là
        // chồng hai tầng: thêm hoá đơn xong, tiến độ hợp đồng trễ tới 5 phút dù
        // cache server đã hết hạn. 30s đủ để gộp request mà không giữ dữ liệu cũ.
        staleTime: 30 * 1000,
    });
};

/** Chờ danh sách mới tối đa bấy lâu; mạng chậm hơn thì cứ đóng form, không bắt người dùng đợi. */
const REFRESH_WAIT_MS = 3000;

/**
 * Làm mới mọi nơi hiển thị số liệu hợp đồng/hoá đơn. Gọi sau khi ghi MỘT TRONG HAI:
 * hoá đơn đổi thì tiến độ hợp đồng đổi, hợp đồng đổi mã/bị xoá thì danh sách hoá đơn đổi.
 *
 * Phải `await` TRƯỚC khi đóng form: đóng sớm thì người dùng mở lại được bản cũ trong lúc
 * danh sách đang tải, và lần lưu sau bị báo nhầm là "người khác vừa sửa".
 */
export const useInvalidateContractData = () => {
    const queryClient = useQueryClient();
    return async () => {
        queryClient.invalidateQueries({ queryKey: DASHBOARD_KEYS.all });
        await Promise.race([
            Promise.all([
                queryClient.invalidateQueries({ queryKey: CONTRACT_KEYS.list() }),
                queryClient.invalidateQueries({ queryKey: INVOICE_KEYS.all }),
            ]),
            new Promise(resolve => setTimeout(resolve, REFRESH_WAIT_MS)),
        ]);
    };
};

/**
 * Tải lại hợp đồng/hoá đơn đã quá staleTime. Gọi khi chuyển tab: các tab không bị
 * huỷ lúc ẩn nên React Query không tự làm mới, và dữ liệu người khác vừa nhập sẽ
 * không hiện cho tới khi tải lại trang.
 */
export const useRefetchStaleContractData = () => {
    const queryClient = useQueryClient();
    return () => {
        queryClient.refetchQueries({ queryKey: CONTRACT_KEYS.list(), type: 'active', stale: true });
        queryClient.refetchQueries({ queryKey: INVOICE_KEYS.list(), type: 'active', stale: true });
    };
};

export const useContractMutations = () => {
    const invalidateRelated = useInvalidateContractData();

    const createContract = useMutation({
        mutationFn: (data: any) => apiService.createContract(data),
        networkMode: 'always',
        onSuccess: invalidateRelated,
    });

    const updateContract = useMutation({
        mutationFn: ({ id, data }: { id: string; data: any }) => apiService.updateContract(id, data),
        networkMode: 'always',
        onSuccess: invalidateRelated,
    });

    const deleteContract = useMutation({
        mutationFn: (id: string) => apiService.deleteContract(id),
        networkMode: 'always',
        onSuccess: invalidateRelated,
    });

    return {
        createContract,
        updateContract,
        deleteContract,
    };
};
