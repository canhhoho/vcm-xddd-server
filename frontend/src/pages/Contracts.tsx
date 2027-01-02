import React, { useEffect, useState, useMemo, useCallback } from 'react';
import {
    Card,
    Table,
    Tabs,
    Button,
    Input,
    Select,
    DatePicker,
    Tag,
    Space,
    Modal,
    Form,

    InputNumber,
    message,
    Row,
    Col,
    Upload,
    Tooltip,
    Progress,
    Dropdown,
    List,
    Typography,
    Popconfirm,
    Grid,
} from 'antd';
import type { MenuProps } from 'antd';
import {
    PlusOutlined,
    SearchOutlined,
    UploadOutlined,
    DownloadOutlined,
    DownOutlined,
    EyeOutlined,
    DeleteOutlined,
} from '@ant-design/icons';
import type { ColumnsType } from 'antd/es/table';
import dayjs from 'dayjs';
import { apiService } from '../services/api';
import type { Contract, Invoice, Province } from '../types';
import './Contracts.css';


import ContractDetailModal from './ContractDetailModal';
import AllInvoiceList from './AllInvoiceList';
import { useFilterSync, useFilterSyncDate } from '../hooks/useFilterSync';
import { usePermissions } from '../hooks/usePermissions';
import { useContracts, useContractMutations, useRefetchStaleContractData } from '../hooks/useContracts';
import { useAppConfig } from '../hooks/useAppConfig';

import { FilterChips } from '../components/FilterChips';
import { useTranslation } from 'react-i18next';
import { VcmFilterBar } from '../components/VcmFilterBar';
import { VcmActionGroup } from '../components/VcmActionGroup';
import { VcmTabLabel } from '../components/VcmTabLabel';
import { MoneyInput } from '../components/MoneyInput';
import { LoadErrorAlert } from '../components/LoadErrorAlert';
import { normalizeId } from '../utils/common';
import { LIST_PAGINATION } from '../utils/tablePagination';
import { saveErrorText } from '../utils/saveError';
import { branchCodeLabel, branchNameLabel } from '../utils/branchLabel';
import { loadedVersion } from '../utils/loadedVersion';
import { exportReportExcel } from '../utils/reportExcel';
import type { ReportColumn } from '../utils/reportExcel';
import { BRAND_COLORS } from '../styles/brandIdentity';
import { AttachmentLink } from '../components/AttachmentLink';
import { getAttachmentName, isPreviewable, openAttachment, downloadAttachment } from '../utils/attachments';

const { Option } = Select;
const { Text } = Typography;

const DATE_FORMAT = 'DD/MM/YYYY';

/** Ngày trong DB cho phép NULL -> tránh in ra "Invalid Date". */
const formatDate = (date?: string | null): string =>
    date && dayjs(date).isValid() ? dayjs(date).format(DATE_FORMAT) : '—';

/** Khoá sắp xếp theo ngày; thiếu ngày thì coi như cũ nhất. */
const dateOrder = (date?: string | null): number =>
    date && dayjs(date).isValid() ? dayjs(date).valueOf() : 0;

const formatMoney = (value?: number | null): string =>
    (Number(value) || 0).toLocaleString('vi-VN', { maximumFractionDigits: 0 });

const Contracts: React.FC = () => {
    const { t } = useTranslation();
    const { permissions, isAdmin } = usePermissions();
    const canEdit = isAdmin || permissions.contracts === 'EDIT';
    const screens = Grid.useBreakpoint();
    const canView = isAdmin || permissions.contracts === 'VIEW' || permissions.contracts === 'EDIT';

    // Tab state synced with URL
    const [activeTab, setActiveTab] = useFilterSync('tab', 'contracts');

    // React Query Hooks
    const {
        data: contracts = [], isLoading: isLoadingContracts,
        error: contractsError, refetch: refetchContracts, isFetching: isFetchingContracts,
    } = useContracts(canView);
    const { data: appConfig } = useAppConfig(canView);
    const { createContract, updateContract, deleteContract } = useContractMutations();
    const refetchStaleData = useRefetchStaleContractData();

    // Derived State
    const [branches, setBranches] = useState<Province[]>([]);

    // Create/Edit Modal
    const [modalVisible, setModalVisible] = useState(false);
    const [editingContract, setEditingContract] = useState<Contract | null>(null);
    const [fileList, setFileList] = useState<any[]>([]);
    const [existingFiles, setExistingFiles] = useState<string[]>([]);

    // Detail Modal
    const [detailVisible, setDetailVisible] = useState(false);
    const [detailContract, setDetailContract] = useState<Contract | null>(null);

    const [form] = Form.useForm();
    const [submitting, setSubmitting] = useState(false);
    const loading = isLoadingContracts || submitting;

    // Giá trị chờ nạp vào Form. Modal dùng destroyOnHidden nên Form chưa mount
    // lúc bấm "Sửa" -> phải set trong afterOpenChange, không set trước khi mở.
    const [pendingValues, setPendingValues] = useState<Record<string, unknown> | null>(null);

    const isBlocked = permissions.contracts === 'NO_ACCESS' && !isAdmin;

    // LƯU Ý: không đặt early return ở đây. Mọi hook phải được gọi ở mọi lần render,
    // nếu không React ném "Rendered fewer hooks than expected". Nhánh chặn truy cập
    // nằm ngay trước phần return JSX ở cuối component.

    // Filters
    // Filters (Synced with URL)
    const [searchText, setSearchText] = useFilterSync('q', '');
    const [selectedProvince, setSelectedProvince] = useFilterSync<string | undefined>('branch', undefined);
    const [selectedField, setSelectedField] = useFilterSync<string | undefined>('field', undefined);
    const [selectedMonth, setSelectedMonth] = useFilterSyncDate('month', null);

    // Active Filters List for Chips
    const activeFilters = useMemo(() => [
        { key: 'q', label: t('contracts.filterSearch'), value: searchText, onRemove: () => setSearchText('') },
        {
            key: 'branch',
            label: t('contracts.filterBranch'),
            value: selectedProvince,
            // Phải qua normalizeId như mọi chỗ khác, nếu không chip hiện trống
            // khi chi nhánh lưu bằng code hoặc id có số 0 đứng đầu.
            displayValue: branchCodeLabel(t, branches.find(b => normalizeId(b.id) === normalizeId(selectedProvince))?.code),
            onRemove: () => setSelectedProvince(undefined)
        },
        { key: 'field', label: t('contracts.filterField'), value: selectedField, onRemove: () => setSelectedField(undefined) },
        {
            key: 'month',
            label: t('contracts.filterMonth'),
            value: selectedMonth,
            displayValue: selectedMonth?.format('MM/YYYY'),
            onRemove: () => setSelectedMonth(null)
        }
    ], [searchText, selectedProvince, selectedField, selectedMonth, branches, t, setSearchText, setSelectedProvince, setSelectedField, setSelectedMonth]);

    const clearAllFilters = useCallback(() => {
        setSearchText('');
        setSelectedProvince(undefined);
        setSelectedField(undefined);
        setSelectedMonth(null);
    }, [setSearchText, setSelectedProvince, setSelectedField, setSelectedMonth]);

    useEffect(() => {
        if (appConfig?.BRANCHES) {
            setBranches(appConfig.BRANCHES);
        }
    }, [appConfig]);



    const handleCreate = useCallback(() => {
        setEditingContract(null);
        form.resetFields();
        setPendingValues(null);
        setFileList([]);
        setExistingFiles([]);
        setModalVisible(true);
    }, [form]);

    const handleEdit = useCallback((record: Contract) => {
        setEditingContract(record);
        // Không gọi form.setFieldsValue ở đây: Modal dùng destroyOnHidden nên Form
        // chưa mount, giá trị sẽ mất và antd cảnh báo "useForm is not connected".
        setPendingValues({
            ...record,
            // Ô nhập là số TRƯỚC thuế; số sau thuế là dẫn xuất, server tự tính lại.
            taxRate: record.taxRate ?? 5,
            startDate: record.startDate && dayjs(record.startDate).isValid() ? dayjs(record.startDate) : null,
            endDate: record.endDate && dayjs(record.endDate).isValid() ? dayjs(record.endDate) : null,
        });
        setFileList([]);
        // Parse existing files from the record
        const existing = record.fileUrl ? record.fileUrl.split('\n').filter((f: string) => f.trim()) : [];
        setExistingFiles(existing);
        setModalVisible(true);
    }, []);

    const handleDetail = useCallback((record: Contract) => {
        setDetailContract(record);
        setDetailVisible(true);
    }, []);

    const handleDelete = useCallback((id: string) => {
        deleteContract.mutate(id, {
            onSuccess: (res) => {
                if (res.success) {
                    message.success(t('contracts.deleteSuccess'));
                } else {
                    message.error(t('contracts.deleteError'));
                }
            },
            onError: () => {
                message.error(t('contracts.deleteError'));
            }
        });
    }, [deleteContract, t]);

    const handleSubmit = async (values: any) => {
        try {
            setSubmitting(true);
            let uploadedUrls = '';

            // Handle file upload - upload files mới
            const newFiles = fileList.filter(file => file.originFileObj || file instanceof File);
            if (newFiles.length > 0) {
                try {
                    const filesToUpload = newFiles.map(file => file.originFileObj || file);
                    const uploadRes = await apiService.uploadContractFiles(filesToUpload);
                    if (uploadRes.success) {
                        uploadedUrls = uploadRes.data?.urls?.join('\n') || '';
                    } else {
                        message.error(t('contracts.uploadError') + uploadRes.error);
                        setSubmitting(false);
                        return;
                    }
                } catch (uploadError) {
                    console.error(uploadError);
                    message.error(t('contracts.uploadProcessError'));
                    setSubmitting(false);
                    return;
                }
            }

            // Combine kept existing files + newly uploaded URLs
            const existingUrlsStr = existingFiles.join('\n');
            let finalFileUrls = '';
            if (uploadedUrls && existingUrlsStr) {
                finalFileUrls = existingUrlsStr + '\n' + uploadedUrls;
            } else {
                finalFileUrls = uploadedUrls || existingUrlsStr;
            }

            const data = {
                ...values,
                startDate: values.startDate ? values.startDate.format('YYYY-MM-DD') : null,
                endDate: values.endDate ? values.endDate.format('YYYY-MM-DD') : null,
                fileUrls: finalFileUrls,
                // Form gửi lại MỌI trường từ bản đã nạp → server phải biết đó là bản nào,
                // nếu không sẽ ghi đè số liệu và xoá file người khác vừa thêm.
                ...(editingContract ? { version: loadedVersion(form, editingContract.id) } : {}),
            };

            const onSuccess = (res: any) => {
                if (res.success) {
                    message.success(editingContract ? t('contracts.updateSuccess') : t('contracts.createSuccess'));
                    setModalVisible(false);
                } else {
                    message.error(saveErrorText(res, t, t('contracts.submitError')));
                }
                setSubmitting(false);
            };

            const onError = () => {
                message.error(t('contracts.submitError'));
                setSubmitting(false);
            };

            if (editingContract) {
                updateContract.mutate({ id: editingContract.id, data }, { onSuccess, onError });
            } else {
                createContract.mutate(data, { onSuccess, onError });
            }
        } catch (error) {
            message.error(t('contracts.submitError'));
            setSubmitting(false);
        }
    };

    const columns: ColumnsType<Contract> = useMemo(() => [
        {
            title: t('contracts.colCode'),
            dataIndex: 'code',
            key: 'code',
            width: screens.md ? 190 : 130,
            fixed: screens.md ? 'left' as const : undefined,
            sorter: (a: Contract, b: Contract) => a.code.localeCompare(b.code),
            render: (text: string, record: Contract) => (
                <button
                    type="button"
                    className="ct-code"
                    onClick={(e) => { e.stopPropagation(); handleDetail(record); }}
                >
                    {text}
                </button>
            ),
        },
        {
            title: t('contracts.colNameInvestor'),
            dataIndex: 'name',
            key: 'name',
            render: (text: string, record: Contract) => (
                <div className="ct-name-cell">
                    <div className="ct-name" title={text}>{text}</div>
                    <div className="ct-sub">
                        {record.businessField && (
                            <span className={`ct-seg ct-seg-${record.businessField.toLowerCase()}`}>{record.businessField}</span>
                        )}
                        <span className="ct-sub-investor" title={record.investor || undefined}>
                            {record.investor || t('contracts.noInvestor')}
                        </span>
                    </div>
                </div>
            ),
        },
        {
            title: t('contracts.colBranch'),
            dataIndex: 'provinceId',
            key: 'provinceId',
            width: 95,
            render: (provinceId: string) => {
                const normalizedSearch = normalizeId(provinceId);
                const branch = branches.find(
                    (p) => normalizeId(p.id) === normalizedSearch ||
                        normalizeId(p.code) === normalizedSearch
                );
                return <span className="ct-branch">{branchCodeLabel(t, branch?.code) || provinceId}</span>;
            },
        },
        {
            // Dòng chính là số TRƯỚC thuế = số đi vào chỉ tiêu Nguồn việc
            title: t('contracts.colValueMain'),
            dataIndex: 'valueBeforeTax',
            key: 'valueBeforeTax',
            width: 175,
            align: 'right' as const,
            sorter: (a: Contract, b: Contract) => (a.valueBeforeTax || 0) - (b.valueBeforeTax || 0),
            render: (value: number, record: Contract) => (
                <div className="ct-money">
                    <div className="ct-money-main">{formatMoney(value)}</div>
                    <div className="ct-money-sub" title={`VAT ${record.taxRate ?? 5}%`}>
                        {t('contracts.afterTax', { value: formatMoney(record.value) })}
                    </div>
                </div>
            ),
        },
        {
            title: t('contracts.colProgress'),
            dataIndex: 'progress',
            key: 'progress',
            width: 125,
            sorter: (a: Contract, b: Contract) => (a.progress || 0) - (b.progress || 0),
            render: (progress: number) => <Progress percent={progress} size="small" className="ct-progress" />,
        },
        {
            title: t('contracts.colTerm'),
            dataIndex: 'startDate',
            key: 'startDate',
            width: 120,
            sorter: (a: Contract, b: Contract) => dateOrder(a.startDate) - dateOrder(b.startDate),
            render: (_: string, record: Contract) => (
                <div className="ct-term">
                    <div>{formatDate(record.startDate)}</div>
                    <div className="ct-term-end">→ {formatDate(record.endDate)}</div>
                </div>
            ),
        },
        {
            title: t('contracts.colStatus'),
            dataIndex: 'status',
            key: 'status',
            width: 125,
            render: (status: string) => {
                let color = 'default';
                let text = status;

                if (status === 'TODO') {
                    color = 'orange';
                    text = t('contracts.statusTodo');
                } else if (status === 'INPROCESS' || status === 'IN_PROGRESS') {
                    color = 'blue';
                    text = t('contracts.statusInProgress');
                } else if (status === 'DONE') {
                    color = 'green';
                    text = t('contracts.statusDone');
                } else if (appConfig?.STATUS && appConfig.STATUS[status]) {
                    text = appConfig.STATUS[status];
                }

                return <Tag color={color} className="vcm-tag">{text}</Tag>;
            },
        },
        ...(canEdit ? [{
            title: t('contracts.colActions'),
            key: 'action',
            width: 90,
            fixed: 'right' as const,
            align: 'center' as const,
            // Hộp xác nhận xoá nằm trong ô này theo cây React: không chặn ở đây thì bấm
            // vào nó cũng tính là bấm vào dòng và mở chi tiết hợp đồng.
            onCell: () => ({ onClick: (e: React.MouseEvent) => e.stopPropagation() }),
            render: (_: unknown, record: Contract) => (
                <VcmActionGroup
                    onEdit={() => handleEdit(record)}
                    onDelete={() => handleDelete(record.id)}
                    deleteConfirmTitle={t('contracts.confirmDelete')}
                />
            ),
        }] : []),
    ], [t, branches, appConfig, canEdit, screens.md, handleDetail, handleEdit, handleDelete]);

    const filteredContracts = useMemo(() => contracts.filter((contract: Contract) => {
        const matchSearch =
            !searchText ||
            contract.code.toLowerCase().includes(searchText.toLowerCase()) ||
            contract.name.toLowerCase().includes(searchText.toLowerCase());

        const contractProvinceId = normalizeId(contract.provinceId);
        const filterProvinceId = normalizeId(selectedProvince);

        // Resolve contract branch object to handle both ID and Code storage
        const contractBranch = branches.find((b: Province) =>
            normalizeId(b.id) === contractProvinceId ||
            normalizeId(b.code) === contractProvinceId
        );

        const matchProvince = !selectedProvince || selectedProvince === 'ALL' ||
            contractProvinceId === filterProvinceId ||
            (contractBranch && normalizeId(contractBranch.id) === filterProvinceId);

        const matchField = !selectedField || selectedField === 'ALL' || contract.businessField === selectedField;


        let matchMonth = true;
        if (selectedMonth) {
            const contractDate = dayjs(contract.startDate);
            matchMonth = contractDate.isSame(selectedMonth, 'month') && contractDate.isSame(selectedMonth, 'year');
        }

        return matchSearch && matchProvince && matchField && matchMonth;
    }).sort((a: Contract, b: Contract) => {
        // Default sort: most recent startDate first (closest to today)
        return dayjs(b.startDate).valueOf() - dayjs(a.startDate).valueOf();
    }), [contracts, searchText, selectedProvince, branches, selectedField, selectedMonth]);

    /** Dòng Tổng của bảng: cộng mọi hợp đồng đang lọc, không chỉ trang đang xem */
    const totals = useMemo(() => filteredContracts.reduce(
        (sum, c) => ({
            beforeTax: sum.beforeTax + (Number(c.valueBeforeTax) || 0),
            afterTax: sum.afterTax + (Number(c.value) || 0),
        }),
        { beforeTax: 0, afterTax: 0 },
    ), [filteredContracts]);

    const branchCodeOf = (c: Contract): string => {
        const contractProvId = normalizeId(c.provinceId);
        const branch = branches.find((p: Province) =>
            normalizeId(p.id) === contractProvId ||
            normalizeId(p.code) === contractProvId
        );
        return branchCodeLabel(t, branch?.code) || contractProvId;
    };

    /** Cùng nhãn với cột Trạng thái của bảng; appConfig.STATUS luôn là tiếng Việt nên không dùng ở đây */
    const statusTextOf = (c: Contract): string => {
        switch (c.status as string) {
            case 'TODO': return t('contracts.statusTodo');
            case 'INPROCESS':
            case 'IN_PROGRESS': return t('contracts.statusInProgress');
            case 'DONE': return t('contracts.statusDone');
            default: return c.status;
        }
    };

    /** Bộ lọc đang áp dụng, in vào file để người nhận biết đây là danh sách đầy đủ hay một phần */
    const exportFilterSummary = (): string => {
        const parts: string[] = [];
        if (selectedProvince && selectedProvince !== 'ALL') {
            const b = branches.find((p: Province) => normalizeId(p.id) === normalizeId(selectedProvince));
            parts.push(`${t('contracts.filterBranch')}: ${b ? [branchCodeLabel(t, b.code), branchNameLabel(t, b)].filter(Boolean).join(' - ') : selectedProvince}`);
        }
        if (selectedField && selectedField !== 'ALL') parts.push(`${t('contracts.filterField')}: ${selectedField}`);
        if (selectedMonth) parts.push(`${t('contracts.filterMonth')}: ${dayjs(selectedMonth).format('MM/YYYY')}`);
        if (searchText) parts.push(`${t('contracts.filterSearch')}: "${searchText}"`);
        return parts.length > 0 ? parts.join('  ·  ') : t('report.noFilter');
    };

    const exportInfoLines = (count: number): [string, string][] => [
        [t('report.filters'), exportFilterSummary()],
        [t('report.recordCount'), String(count)],
        [t('report.exportedAt'), dayjs().format('DD/MM/YYYY HH:mm')],
    ];

    const handleExport = async () => {
        const columns: ReportColumn<Contract>[] = [
            { header: t('common.index'), type: 'index' },
            { header: t('contracts.colCode'), type: 'text', value: c => c.code, width: 16 },
            { header: t('contracts.colName'), type: 'longText', value: c => c.name, width: 42 },
            { header: t('contracts.colInvestor'), type: 'text', value: c => c.investor || '', width: 24 },
            { header: t('contracts.colBranch'), type: 'center', value: c => branchCodeOf(c), width: 11 },
            { header: t('contracts.colField'), type: 'center', value: c => c.businessField, width: 10 },
            { header: t('contracts.colValueBeforeTax'), type: 'money', value: c => c.valueBeforeTax, total: true },
            { header: t('contracts.colValue'), type: 'money', value: c => c.value, total: true },
            { header: t('contracts.colProgress'), type: 'percent', value: c => c.progress || 0 },
            { header: t('contracts.colStartDate'), type: 'date', value: c => c.startDate },
            { header: t('contracts.colEndDate'), type: 'date', value: c => c.endDate },
            { header: t('contracts.colStatus'), type: 'center', value: c => statusTextOf(c), width: 16 },
        ];

        try {
            setSubmitting(true);
            const ok = await exportReportExcel({
                sheetName: t('contracts.exportSheetName'),
                companyName: t('report.companyName'),
                title: t('contracts.exportTitle'),
                infoLines: exportInfoLines(filteredContracts.length),
                columns,
                items: filteredContracts,
                totalLabel: t('report.total'),
            }, `DS_HopDong_${dayjs().format('DDMMYYYY')}.xlsx`);
            if (!ok) message.warning(t('common.noData'));
        } catch (error) {
            console.error(error);
            message.error(t('report.exportError'));
        } finally {
            setSubmitting(false);
        }
    };

    const handleExportInvoices = async () => {
        try {
            setSubmitting(true);
            const response = await apiService.getAllInvoices();
            if (!response.success) {
                message.error(t('contracts.loadError'));
                return;
            }
            const allInvoices = response.data ?? [];
            // Chỉ hoá đơn thuộc các hợp đồng đang hiển thị (cùng bộ lọc)
            const filteredContractIds = new Set(filteredContracts.map(c => String(c.id)));
            const contractMap = new Map(filteredContracts.map(c => [String(c.id), c]));
            const filteredInvoices = allInvoices
                .filter(inv => filteredContractIds.has(String(inv.contractId)))
                .sort((a, b) =>
                    String(contractMap.get(String(a.contractId))?.code || '').localeCompare(String(contractMap.get(String(b.contractId))?.code || ''))
                    || dayjs(a.issuedDate).valueOf() - dayjs(b.issuedDate).valueOf());

            // paidAmount trống = chưa thu (cùng quy ước với InvoiceList/AllInvoiceList: `?? 0`)
            const paidOf = (inv: Invoice) => Number(inv.paidAmount ?? 0) || 0;
            const columns: ReportColumn<Invoice>[] = [
                { header: t('common.index'), type: 'index' },
                { header: t('invoices.exportInvoiceNumber'), type: 'text', value: inv => inv.invoiceNumber, width: 16 },
                { header: t('invoices.exportContractCode'), type: 'text', value: inv => contractMap.get(String(inv.contractId))?.code || '', width: 16 },
                { header: t('invoices.exportContractName'), type: 'longText', value: inv => contractMap.get(String(inv.contractId))?.name || '', width: 38 },
                { header: t('invoices.exportInstallment'), type: 'center', value: inv => inv.installment, width: 12 },
                { header: t('invoices.exportIssuedDate'), type: 'date', value: inv => inv.issuedDate },
                { header: t('invoices.exportValueBeforeTax'), type: 'money', value: inv => Number(inv.valueBeforeTax) || 0, total: true },
                { header: t('invoices.exportInvoiceValue'), type: 'money', value: inv => Number(inv.value) || 0, total: true },
                { header: t('invoices.exportPaymentValue'), type: 'money', value: paidOf, total: true },
                { header: t('invoices.exportRemaining'), type: 'money', value: inv => (Number(inv.value) || 0) - paidOf(inv), total: true },
                // createdAt là TIMESTAMPTZ thật — giữ cả giờ:phút
                { header: t('invoices.exportCreatedDate'), type: 'datetime', value: inv => inv.createdAt },
            ];

            const ok = await exportReportExcel({
                sheetName: t('invoices.exportSheetName'),
                companyName: t('report.companyName'),
                title: t('invoices.exportTitle'),
                infoLines: exportInfoLines(filteredInvoices.length),
                columns,
                items: filteredInvoices,
                totalLabel: t('report.total'),
            }, `DS_HoaDon_${dayjs().format('DDMMYYYY')}.xlsx`);
            if (!ok) message.warning(t('common.noData'));
        } catch (error) {
            console.error(error);
            message.error(t('report.exportError'));
        } finally {
            setSubmitting(false);
        }
    };

    const exportItems: MenuProps['items'] = [
        {
            key: 'contracts',
            label: t('contracts.exportContracts'),
            onClick: handleExport,
        },
        {
            key: 'invoices',
            label: t('contracts.exportInvoices'),
            onClick: handleExportInvoices,
        },
    ];

    // Chặn truy cập: đặt SAU toàn bộ hook để số hook không đổi giữa các lần render.
    if (isBlocked) {
        return (
            <div style={{ padding: '20px', textAlign: 'center' }}>
                <h2>{t('contracts.noAccess')}</h2>
                <p>{t('contracts.noAccessDesc')}</p>
            </div>
        );
    }

    return (
        <div className="vcm-page-container">
            <Tabs
                className="vcm-tabs"
                activeKey={activeTab}
                onChange={(key) => { setActiveTab(key); refetchStaleData(); }}
                tabBarExtraContent={
                    <div className="vcm-actions">
                        <Dropdown menu={{ items: exportItems }} trigger={['click']}>
                            <Button icon={<DownloadOutlined />} className="vcm-btn-secondary">
                                {t('contracts.exportExcel')} <DownOutlined />
                            </Button>
                        </Dropdown>
                        {canEdit && (
                            <Button type="primary" icon={<PlusOutlined />} onClick={handleCreate} className="vcm-btn-premium">
                                {t('contracts.createContract')}
                            </Button>
                        )}
                    </div>
                }
                items={[
                    {
                        key: 'contracts',
                        label: <VcmTabLabel text={t('contracts.tabContracts')} count={contracts.length || undefined} />,
                        children: (
                            <Card className="contracts-card vcm-panel">
                                <VcmFilterBar>
                                    <Input
                                        className="vcm-toolbar-search"
                                        placeholder={t('contracts.searchPlaceholder')}
                                        prefix={<SearchOutlined />}
                                        value={searchText}
                                        onChange={(e) => setSearchText(e.target.value)}
                                        allowClear
                                    />
                                    <Select
                                        placeholder={t('contracts.filterBranch')}
                                        value={selectedProvince === 'ALL' ? undefined : selectedProvince}
                                        onChange={setSelectedProvince}
                                        allowClear
                                        style={{ width: 140 }}
                                    >
                                        <Option value="ALL">{t('common.all')}</Option>
                                        {branches.map((p) => (
                                            <Option key={p.id} value={p.id}>
                                                {branchCodeLabel(t, p.code)}
                                            </Option>
                                        ))}
                                    </Select>
                                    <Select
                                        placeholder={t('contracts.filterField')}
                                        value={selectedField === 'ALL' ? undefined : selectedField}
                                        onChange={setSelectedField}
                                        allowClear
                                        style={{ width: 120 }}
                                    >
                                        <Option value="ALL">{t('common.all')}</Option>
                                        <Option value="B2B">B2B</Option>
                                        <Option value="B2C">B2C</Option>
                                    </Select>
                                    <DatePicker
                                        picker="month"
                                        placeholder={t('contracts.filterMonth')}
                                        value={selectedMonth}
                                        onChange={setSelectedMonth}
                                        style={{ width: 140 }}
                                        format="MM/YYYY"
                                        allowClear={true}
                                    />
                                </VcmFilterBar>

                                <FilterChips filters={activeFilters} onClearAll={clearAllFilters} />

                                <LoadErrorAlert
                                    title={t('contracts.loadError')}
                                    error={contractsError}
                                    onRetry={refetchContracts}
                                    retrying={isFetchingContracts}
                                />

                                <Table
                                    className="vcm-table is-clickable"
                                    columns={columns}
                                    dataSource={filteredContracts}
                                    locale={contractsError ? { emptyText: '—' } : undefined} // tải lỗi thì không được nói "Trống"
                                    rowKey="id"
                                    loading={loading}
                                    onRow={(record) => ({ onClick: () => handleDetail(record) })}
                                    // y: khung cuộn dọc riêng cho bảng, dòng tiêu đề đứng yên khi cuộn
                                    scroll={{ x: 1120, y: 'max(360px, calc(100vh - 352px))' }}
                                    pagination={LIST_PAGINATION}
                                    summary={() => filteredContracts.length > 0 && (
                                        <Table.Summary fixed>
                                            <Table.Summary.Row className="vcm-summary">
                                                <Table.Summary.Cell index={0}>{t('common.total')}</Table.Summary.Cell>
                                                <Table.Summary.Cell index={1}>
                                                    {t('contracts.summaryCount', { total: filteredContracts.length })}
                                                </Table.Summary.Cell>
                                                <Table.Summary.Cell index={2} />
                                                <Table.Summary.Cell index={3} align="right">
                                                    <div className="ct-money">
                                                        <div className="ct-money-main">{formatMoney(totals.beforeTax)}</div>
                                                        <div className="ct-money-sub">
                                                            {t('contracts.afterTax', { value: formatMoney(totals.afterTax) })}
                                                        </div>
                                                    </div>
                                                </Table.Summary.Cell>
                                                <Table.Summary.Cell index={4} />
                                                <Table.Summary.Cell index={5} />
                                                <Table.Summary.Cell index={6} />
                                                {canEdit && <Table.Summary.Cell index={7} />}
                                            </Table.Summary.Row>
                                        </Table.Summary>
                                    )}
                                />
                            </Card>
                        ),
                    },
                    {
                        key: 'invoices',
                        label: <VcmTabLabel text={t('contracts.tabInvoices')} />,
                        children: <AllInvoiceList />,
                    },
                ]}
            />

            <Modal
                title={editingContract ? t('contracts.modalTitleEdit') : t('contracts.modalTitleAdd')}
                open={modalVisible}
                onCancel={() => setModalVisible(false)}
                onOk={() => form.submit()}
                width="min(800px, 94vw)"
                okText={editingContract ? t('contracts.update') : t('contracts.create')}
                cancelText={t('common.cancel')}
                confirmLoading={submitting}
                destroyOnHidden
                afterOpenChange={(open) => {
                    if (open && pendingValues) form.setFieldsValue(pendingValues);
                }}
            >
                <Form form={form} layout="vertical" onFinish={handleSubmit}>
                    <Row gutter={16}>
                        <Col span={12}>
                            <Form.Item
                                name="code"
                                label={t('contracts.formCode')}
                                rules={[{ required: true, message: t('contracts.formCodeRequired') }]}
                            >
                                <Input placeholder={t('contracts.formCodePlaceholder')} />
                            </Form.Item>
                        </Col>
                        <Col span={12}>
                            <Form.Item
                                name="name"
                                label={t('contracts.formName')}
                                rules={[{ required: true, message: t('contracts.formNameRequired') }]}
                            >
                                <Input placeholder={t('contracts.formNamePlaceholder')} />
                            </Form.Item>
                        </Col>
                    </Row>

                    <Row gutter={16}>
                        <Col span={12}>
                            <Form.Item
                                name="provinceId"
                                label={t('contracts.formBranch')}
                                rules={[{ required: true, message: t('contracts.formBranchRequired') }]}
                            >
                                <Select placeholder={t('contracts.formBranchPlaceholder')}>
                                    {branches.map((p) => (
                                        <Option key={p.id} value={p.id}>
                                            {branchCodeLabel(t, p.code)}
                                        </Option>
                                    ))}
                                </Select>
                            </Form.Item>
                        </Col>
                        <Col span={12}>
                            <Form.Item
                                name="businessField"
                                label={t('contracts.formField')}
                                rules={[{ required: true, message: t('contracts.formFieldRequired') }]}
                            >
                                <Select placeholder={t('contracts.formFieldPlaceholder')}>
                                    <Option value="ALL">ALL</Option>
                                    {(appConfig?.BUSINESS_TYPES || ['B2B', 'B2C']).map((type: string) => (
                                        <Option key={type} value={type}>{type}</Option>
                                    ))}
                                </Select>
                            </Form.Item>
                        </Col>
                    </Row>

                    {/* Ô nhập là số TRƯỚC thuế — đây là số đi vào chỉ tiêu Nguồn việc.
                        Ô sau thuế chỉ hiển thị: nó KHÔNG có prop `name` nên không nằm
                        trong form values và không được gửi lên; server tự tính lại từ
                        valueBeforeTax × (1 + taxRate/100). Xem routes/_taxAmounts.js. */}
                    <Row gutter={16}>
                        <Col span={12}>
                            <Form.Item
                                name="valueBeforeTax"
                                label={t('contracts.formValueBeforeTax')}
                                rules={[{ required: true, message: t('contracts.formValueBeforeTaxRequired') }]}
                            >
                                <MoneyInput placeholder="1,000,000" />
                            </Form.Item>
                        </Col>
                        <Col span={6}>
                            <Form.Item name="taxRate" label={t('contracts.formTaxRate')} initialValue={5}>
                                <InputNumber style={{ width: '100%' }} min={0} max={100} addonAfter="%" />
                            </Form.Item>
                        </Col>
                        <Col span={6}>
                            <Form.Item noStyle shouldUpdate={(prev, curr) => prev.valueBeforeTax !== curr.valueBeforeTax || prev.taxRate !== curr.taxRate}>
                                {({ getFieldValue }) => {
                                    const before = Number(getFieldValue('valueBeforeTax')) || 0;
                                    const rate = Number(getFieldValue('taxRate') ?? 5);
                                    const after = Math.round(before * (1 + rate / 100) * 100) / 100;
                                    return (
                                        <Form.Item label={t('contracts.formValueAfterTax')} tooltip={t('contracts.formValueAfterTaxTooltip')}>
                                            <MoneyInput disabled value={after} />
                                        </Form.Item>
                                    );
                                }}
                            </Form.Item>
                        </Col>
                    </Row>

                    <Row gutter={16}>
                        <Col span={12}>
                            <Form.Item
                                name="status"
                                label={t('contracts.formStatus')}
                                rules={[{ required: true, message: t('contracts.formStatusRequired') }]}
                            >
                                <Select placeholder={t('contracts.formStatusPlaceholder')}>
                                    <Option value="TODO">{t('contracts.statusTodo')}</Option>
                                    <Option value="IN_PROGRESS">{t('contracts.statusInProgress')}</Option>
                                    <Option value="DONE">{t('contracts.statusDone')}</Option>
                                </Select>
                            </Form.Item>
                        </Col>
                        <Col span={12}>
                            {/* Không bắt buộc: không đặt `rules` ở đây. */}
                            <Form.Item name="investor" label={t('contracts.formInvestor')}>
                                <Input placeholder={t('contracts.formInvestorPlaceholder')} />
                            </Form.Item>
                        </Col>
                    </Row>

                    <Row gutter={16}>
                        <Col span={12}>
                            <Form.Item
                                name="startDate"
                                label={t('contracts.formStartDate')}
                                rules={[{ required: true, message: t('contracts.formStartDateRequired') }]}
                            >
                                <DatePicker style={{ width: '100%' }} format="DD/MM/YYYY" placeholder={t('common.selectDate')} />
                            </Form.Item>
                        </Col>
                        <Col span={12}>
                            <Form.Item
                                name="endDate"
                                label={t('contracts.formEndDate')}
                                rules={[
                                    { required: true, message: t('contracts.formEndDateRequired') },
                                    ({ getFieldValue }) => ({
                                        validator(_, value) {
                                            if (!value || !getFieldValue('startDate') || value.isAfter(getFieldValue('startDate'))) {
                                                return Promise.resolve();
                                            }
                                            return Promise.reject(new Error(t('contracts.formEndDateAfterStart')));
                                        },
                                    }),
                                ]}
                            >
                                <DatePicker style={{ width: '100%' }} format="DD/MM/YYYY" placeholder={t('common.selectDate')} />
                            </Form.Item>
                        </Col>
                    </Row>

                    <Form.Item label={t('contracts.formAttachment')}>
                        {/* Show existing files when editing */}
                        {editingContract && existingFiles.length > 0 && (
                            <div style={{ marginBottom: 12 }}>
                                <div style={{ fontSize: 13, color: BRAND_COLORS.textSecondary, marginBottom: 6 }}>
                                    {t('contracts.existingFiles')}
                                </div>
                                <List
                                    size="small"
                                    bordered
                                    dataSource={existingFiles}
                                    renderItem={(url: string, index: number) => {
                                        const fileName = getAttachmentName(url, index);
                                        return (
                                            <List.Item
                                                style={{ padding: '6px 12px', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}
                                            >
                                                <AttachmentLink url={url} index={index} />
                                                <Space size={0} style={{ flexShrink: 0 }}>
                                                    <Tooltip title={isPreviewable(url) ? t('contracts.viewFile') : t('common.download')}>
                                                        <Button
                                                            type="text"
                                                            size="small"
                                                            icon={isPreviewable(url) ? <EyeOutlined /> : <DownloadOutlined />}
                                                            style={{ color: BRAND_COLORS.actionView }}
                                                            onClick={() => isPreviewable(url) ? openAttachment(url) : downloadAttachment(url, index)}
                                                        />
                                                    </Tooltip>
                                                    <Popconfirm
                                                        title={t('contracts.deleteFileConfirm', { name: fileName })}
                                                        description={t('contracts.deleteFileHint')}
                                                        onConfirm={() => setExistingFiles(prev => prev.filter((_, i) => i !== index))}
                                                        okText={t('common.delete')}
                                                        okButtonProps={{ danger: true }}
                                                        cancelText={t('common.cancel')}
                                                    >
                                                        <Tooltip title={t('common.delete')}>
                                                            <Button type="text" danger size="small" icon={<DeleteOutlined />} />
                                                        </Tooltip>
                                                    </Popconfirm>
                                                </Space>
                                            </List.Item>
                                        );
                                    }}
                                />
                            </div>
                        )}
                        <Upload
                            multiple
                            beforeUpload={(file) => {
                                // Cập nhật dạng hàm: chọn nhiều file một lần thì beforeUpload
                                // chạy liên tiếp trong cùng tick; dùng `fileList` từ closure sẽ
                                // chỉ giữ lại file cuối.
                                setFileList(prev => [...prev, file]);
                                return false; // Prevent auto upload
                            }}
                            onRemove={(file) => {
                                setFileList(prev => prev.filter(f => f.uid !== file.uid));
                            }}
                            fileList={fileList}
                            showUploadList={{ showRemoveIcon: true }}
                        >
                            <Button icon={<UploadOutlined />}>{t('contracts.formAttachmentButton')}</Button>
                        </Upload>
                        {/* Hidden input to store value if needed, but handled in handleSubmit */}
                    </Form.Item>

                    <Form.Item name="note" label={t('contracts.formNote')}>
                        <Input.TextArea rows={3} placeholder={t('contracts.formNotePlaceholder')} />
                    </Form.Item>
                </Form>
            </Modal>

            <ContractDetailModal
                contract={detailContract}
                visible={detailVisible}
                onCancel={() => setDetailVisible(false)}
                provinces={branches}
                appConfig={appConfig}
                canEdit={canEdit}
            />
        </div>
    );
};

export default Contracts;
