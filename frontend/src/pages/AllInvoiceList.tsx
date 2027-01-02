import React, { useEffect, useState, useMemo, useCallback } from 'react';
import {
    Card,
    Table,
    Select,
    DatePicker,
    Col,
    Input,
    Tooltip,
    Button,
    Progress,
    Modal,
    Form,
    InputNumber,
    AutoComplete,
    message,
} from 'antd';
import { SearchOutlined, EyeOutlined, DownloadOutlined } from '@ant-design/icons';
import type { ColumnsType } from 'antd/es/table';
import dayjs from 'dayjs';
import { apiService } from '../services/api';
import type { Invoice, Contract, Province } from '../types';
import { useTranslation } from 'react-i18next';
import { VcmFilterBar } from '../components/VcmFilterBar';
import { FilterChips } from '../components/FilterChips';
import { VcmActionGroup } from '../components/VcmActionGroup';
import { branchCodeLabel } from '../utils/branchLabel';
import { useFilterSync, useFilterSyncDate } from '../hooks/useFilterSync';
import { useContracts, useInvalidateContractData } from '../hooks/useContracts';
import { useAllInvoices } from '../hooks/useInvoices';
import { useAppConfig } from '../hooks/useAppConfig';
import { usePermissions } from '../hooks/usePermissions';
import ContractDetailModal from './ContractDetailModal';
import { isPreviewable, openAttachment, downloadAttachment } from '../utils/attachments';
import { compareInvoicesNewestFirst } from '../utils/invoiceSort';
import { saveErrorText } from '../utils/saveError';
import { loadedVersion } from '../utils/loadedVersion';
import { MoneyInput } from '../components/MoneyInput';
import { LoadErrorAlert } from '../components/LoadErrorAlert';

const { Option } = Select;

// Helper: parse file URLs from string
const parseFileUrls = (files: string | undefined | null): string[] => {
    if (!files) return [];
    return files.split(/[\r\n,]+/).map(f => f.trim()).filter(f => f.length > 0);
};

const AllInvoiceList: React.FC = () => {
    const { t } = useTranslation();
    const { permissions, isAdmin } = usePermissions();
    const canView = isAdmin || permissions.contracts === 'VIEW' || permissions.contracts === 'EDIT';

    const invalidateContractData = useInvalidateContractData();
    const { data: contracts = [] } = useContracts(canView);
    const { data: appConfig } = useAppConfig(canView);

    // Tab này vẫn mount khi người dùng sang tab Hợp đồng, nên phải dùng query để
    // hoá đơn tạo ở modal chi tiết tự hiện ra đây.
    const { data: invoices = [], isLoading, error, refetch, isFetching } = useAllInvoices(canView);
    const [saving, setSaving] = useState(false);
    const [branches, setBranches] = useState<Province[]>([]);

    // Contract Detail Modal
    const [detailVisible, setDetailVisible] = useState(false);
    const [detailContract, setDetailContract] = useState<Contract | null>(null);

    const handleContractDetail = useCallback((contractId: string) => {
        const contract = contracts.find(c => String(c.id) === String(contractId));
        if (contract) {
            setDetailContract(contract);
            setDetailVisible(true);
        }
    }, [contracts]);
    const [editModalVisible, setEditModalVisible] = useState(false);
    const [editingInvoice, setEditingInvoice] = useState<Invoice | null>(null);
    const [form] = Form.useForm();
    const canEdit = isAdmin || permissions.contracts === 'EDIT';

    // Filters (synced with URL)
    const [searchText, setSearchText] = useFilterSync('iq', '');
    const [selectedContract, setSelectedContract] = useFilterSync<string | undefined>('contract', undefined);
    const [selectedBranch, setSelectedBranch] = useFilterSync<string | undefined>('ibranch', undefined);
    const [selectedMonth, setSelectedMonth] = useFilterSyncDate('imonth', null);
    const [selectedInstallment, setSelectedInstallment] = useFilterSync<string | undefined>('installment', undefined);
    const [selectedProgress, setSelectedProgress] = useFilterSync<string | undefined>('progress', undefined);

    useEffect(() => {
        if (appConfig?.BRANCHES) {
            setBranches(appConfig.BRANCHES);
        }
    }, [appConfig]);

    // Modal dùng destroyOnHidden nên Form CHƯA mount lúc modal còn đóng: gọi
    // form.setFieldsValue() ở đây sẽ mất sạch giá trị và antd cảnh báo "Instance
    // created by useForm is not connected to any Form element" — form sửa mở lên
    // trống trơn. Giữ giá trị trong state rồi set ở afterOpenChange.
    const [pendingValues, setPendingValues] = useState<any>(null);

    const handleEdit = (record: Invoice) => {
        setEditingInvoice(record);
        setPendingValues({
            id: record.id,
            version: record.version,
            invoiceNumber: record.invoiceNumber,
            installment: record.installment,
            // Ô nhập là số TRƯỚC thuế; số sau thuế là dẫn xuất, server tự tính lại.
            valueBeforeTax: record.valueBeforeTax,
            taxRate: record.taxRate ?? 5,
            paidAmount: record.paidAmount ?? 0,
            issuedDate: record.issuedDate ? dayjs(record.issuedDate) : null,
        });
        setEditModalVisible(true);
    };

    const handleEditSubmit = async (values: any) => {
        if (!editingInvoice) return;
        setSaving(true);
        try {
            const payload = {
                id: editingInvoice.id,
                version: loadedVersion(form, editingInvoice.id),
                ...values,
                issuedDate: values.issuedDate?.format('YYYY-MM-DD'),
            };
            const res = await apiService.updateInvoice(payload);
            if (res.success) {
                await invalidateContractData();
                message.success(t('invoices.updateSuccess'));
                setEditModalVisible(false);
                setEditingInvoice(null);
                form.resetFields();
            } else {
                message.error(saveErrorText(res, t, t('invoices.submitError')));
                // Bản đang sửa có thể đã cũ hoặc đã bị xoá → tải lại cho lần mở form sau.
                await invalidateContractData();
            }
        } catch {
            message.error(t('invoices.submitError'));
        } finally {
            setSaving(false);
        }
    };

    const activeFilters = useMemo(() => {
        return [
            { key: 'iq', label: t('common.search'), value: searchText, onRemove: () => setSearchText('') },
            {
                key: 'ibranch',
                label: t('invoices.filterBranch'),
                value: selectedBranch,
                displayValue: branchCodeLabel(t, branches.find(b => b.id === selectedBranch)?.code),
                onRemove: () => setSelectedBranch(undefined),
            },
            {
                key: 'imonth',
                label: t('invoices.filterTime'),
                value: selectedMonth,
                displayValue: selectedMonth?.format('MM/YYYY'),
                onRemove: () => setSelectedMonth(null),
            },
            {
                key: 'installment',
                label: t('invoices.colInstallment'),
                value: selectedInstallment,
                onRemove: () => setSelectedInstallment(undefined),
            },
            {
                key: 'progress',
                label: t('contracts.colProgress'),
                value: selectedProgress,
                displayValue: selectedProgress === 'unpaid' ? '0%' : selectedProgress === 'partial' ? '1-99%' : selectedProgress === 'paid' ? '100%' : undefined,
                onRemove: () => setSelectedProgress(undefined),
            },
        ];
    }, [searchText, selectedBranch, selectedMonth, selectedInstallment, selectedProgress, branches, t, setSearchText, setSelectedBranch, setSelectedMonth, setSelectedInstallment, setSelectedProgress]);

    const clearAllFilters = useCallback(() => {
        setSearchText('');
        setSelectedBranch(undefined);
        setSelectedMonth(null);
        setSelectedInstallment(undefined);
        setSelectedProgress(undefined);
    }, [setSearchText, setSelectedBranch, setSelectedMonth, setSelectedInstallment, setSelectedProgress]);

    // Filtered & sorted invoices
    const filteredInvoices = useMemo(() => {
        return invoices
            .filter((inv: Invoice) => {
                // Text search on contract code, contract name, invoice number
                const matchSearch =
                    !searchText ||
                    (inv.contractCode || '').toLowerCase().includes(searchText.toLowerCase()) ||
                    (inv.contractName || '').toLowerCase().includes(searchText.toLowerCase()) ||
                    (inv.invoiceNumber || '').toLowerCase().includes(searchText.toLowerCase());

                // Contract filter
                const matchContract = !selectedContract || selectedContract === 'ALL' || inv.contractId === selectedContract;

                // Branch filter
                let matchBranch = true;
                if (selectedBranch && selectedBranch !== 'ALL') {
                    // Find the branch code for the selected branch id
                    const branchObj = branches.find(b => b.id === selectedBranch);
                    matchBranch = inv.branchCode === branchObj?.code || inv.branchCode === selectedBranch;
                }

                // Time filter (month/year of issuedDate)
                let matchMonth = true;
                if (selectedMonth) {
                    const invoiceDate = dayjs(inv.issuedDate);
                    matchMonth = invoiceDate.isSame(selectedMonth, 'month') && invoiceDate.isSame(selectedMonth, 'year');
                }

                // Installment filter
                const matchInstallment = !selectedInstallment || selectedInstallment === 'ALL' ||
                    (inv.installment || '').toLowerCase() === selectedInstallment.toLowerCase();

                // Progress filter
                let matchProgress = true;
                if (selectedProgress && selectedProgress !== 'ALL') {
                    const paid = inv.paidAmount ?? 0;
                    const value = inv.value || 0;
                    const pct = value > 0 ? Math.round((paid / value) * 100) : 0;
                    if (selectedProgress === 'unpaid') matchProgress = pct === 0;
                    else if (selectedProgress === 'partial') matchProgress = pct > 0 && pct < 100;
                    else if (selectedProgress === 'paid') matchProgress = pct >= 100;
                }

                return matchSearch && matchContract && matchBranch && matchMonth && matchInstallment && matchProgress;
            })
            .sort(compareInvoicesNewestFirst);
    }, [invoices, searchText, selectedContract, selectedBranch, selectedMonth, selectedInstallment, selectedProgress, branches]);

    const columns: ColumnsType<Invoice> = useMemo(() => [
        {
            title: '#',
            key: 'index',
            width: 50,
            align: 'center' as const,
            fixed: 'left' as const,
            render: (_: any, __: any, index: number) => (
                <span style={{ color: '#8c8c8c', fontSize: 13 }}>{index + 1}</span>
            ),
        },
        {
            title: t('invoices.colContractCode'),
            dataIndex: 'contractCode',
            key: 'contractCode',
            width: 180,
            fixed: 'left' as const,
            render: (text: string, record: Invoice) => (
                <a
                    onClick={() => handleContractDetail(record.contractId)}
                    className="font-semibold text-blue-600 hover:underline"
                    style={{ fontWeight: 600, color: '#1a1a2e', whiteSpace: 'normal', wordBreak: 'break-word', cursor: 'pointer' }}
                >
                    {text}
                </a>
            ),
        },
        {
            title: t('invoices.colContractName'),
            dataIndex: 'contractName',
            key: 'contractName',
            width: 280,
            render: (text: string, record: Invoice) => (
                <a
                    onClick={() => handleContractDetail(record.contractId)}
                    className="text-gray-900 hover:text-blue-600"
                    style={{ color: '#374151', whiteSpace: 'normal', wordBreak: 'break-word', cursor: 'pointer' }}
                >
                    {text}
                </a>
            ),
        },
        {
            title: t('invoices.colBranch'),
            dataIndex: 'branchCode',
            key: 'branchCode',
            width: 90,
            align: 'center' as const,
            render: (text: string) => (
                <span style={{ fontWeight: 500 }}>{branchCodeLabel(t, text)}</span>
            ),
        },
        {
            title: t('invoices.colInvoiceNumber'),
            dataIndex: 'invoiceNumber',
            key: 'invoiceNumber',
            width: 180,
            ellipsis: true,
            render: (text: string, record: Invoice) => (
                <a
                    onClick={() => handleContractDetail(record.contractId)}
                    style={{ color: '#1890ff', fontWeight: 500, cursor: 'pointer' }}
                >
                    {text}
                </a>
            ),
        },
        {
            title: t('invoices.colInstallment'),
            dataIndex: 'installment',
            key: 'installment',
            width: 120,
            align: 'center' as const,
        },
        {
            // Trước thuế = số đi vào chỉ tiêu Doanh thu, nên để nổi bật hơn cột sau thuế
            title: t('invoices.colValueBeforeTax'),
            dataIndex: 'valueBeforeTax',
            key: 'valueBeforeTax',
            width: 150,
            align: 'right' as const,
            render: (val: number) => (
                <span style={{ fontWeight: 600, color: '#1a1a2e' }}>
                    {val ? val.toLocaleString('vi-VN') : '0'}
                </span>
            ),
        },
        {
            title: t('invoices.colValue'),
            dataIndex: 'value',
            key: 'value',
            width: 150,
            align: 'right' as const,
            render: (val: number, record: Invoice) => (
                <span style={{ color: '#6b7280' }}>
                    {val ? val.toLocaleString('vi-VN') : '0'}
                    <div style={{ fontSize: 11, marginTop: 2 }}>VAT {record.taxRate ?? 5}%</div>
                </span>
            ),
        },
        {
            title: t('invoices.colIssuedDate'),
            dataIndex: 'issuedDate',
            key: 'issuedDate',
            width: 120,
            align: 'center' as const,
            render: (date: string) => (
                <span style={{ color: '#6b7280' }}>
                    {date ? dayjs(date).format('DD/MM/YYYY') : ''}
                </span>
            ),
        },
        {
            title: t('invoices.colPaidAmount'),
            dataIndex: 'paidAmount',
            key: 'paidAmount',
            width: 160,
            align: 'right' as const,
            render: (val: number | null, record: Invoice) => {
                const paid = val ?? 0;
                if (paid <= 0) {
                    return (
                        <span style={{ color: '#ff4d4f', fontStyle: 'italic', fontSize: 13 }}>
                            {t('invoices.statusUnpaid')}
                        </span>
                    );
                }
                const diff = (record.value || 0) - paid;
                return (
                    <span>
                        <span style={{ color: '#52c41a', fontWeight: 600 }}>
                            {paid.toLocaleString('vi-VN')}
                        </span>
                        {diff > 0 && (
                            <div style={{ fontSize: 11, color: '#fa8c16', marginTop: 2, fontWeight: 'normal' }}>
                                ({t('invoices.retention')}: {diff.toLocaleString('vi-VN')})
                            </div>
                        )}
                    </span>
                );
            },
        },
        {
            title: t('contracts.colProgress'),
            key: 'progress',
            width: 110,
            align: 'center' as const,
            render: (_: any, record: Invoice) => {
                const paid = record.paidAmount ?? 0;
                const value = record.value || 0;
                const pct = value > 0 ? Math.round((paid / value) * 100) : 0;
                return <Progress percent={pct} size="small" status={pct >= 100 ? 'success' : 'active'} />;
            },
        },
        {
            title: t('invoices.colActions'),
            key: 'action',
            width: 130,
            align: 'center' as const,
            fixed: 'right' as const,
            render: (_: any, record: Invoice) => {
                const fileUrls = parseFileUrls(record.files);

                const handleView = () => {
                    // Word/Excel không xem được trong trình duyệt → tải về thay vì mở tab trống.
                    fileUrls.forEach((url: string, index: number) =>
                        isPreviewable(url) ? openAttachment(url) : downloadAttachment(url, index));
                };

                const handleDownload = () => {
                    fileUrls.forEach((url: string, index: number) => downloadAttachment(url, index));
                };

                return (
                    <VcmActionGroup
                        onEdit={canEdit ? () => handleEdit(record) : undefined}
                        canEdit={canEdit}
                    >
                        {fileUrls.length > 0 && (
                            <>
                                <Tooltip title={t('common.view')}>
                                    <Button
                                        type="text"
                                        size="small"
                                        className="vcm-table-action-btn vcm-table-action-view"
                                        icon={<EyeOutlined />}
                                        onClick={(e) => { e.stopPropagation(); handleView(); }}
                                    />
                                </Tooltip>
                                <Tooltip title={t('common.download')}>
                                    <Button
                                        type="text"
                                        size="small"
                                        className="vcm-table-action-btn vcm-table-action-view"
                                        icon={<DownloadOutlined />}
                                        onClick={(e) => { e.stopPropagation(); handleDownload(); }}
                                    />
                                </Tooltip>
                            </>
                        )}
                    </VcmActionGroup>
                );
            },
        },
    ], [t, handleContractDetail]);

    return (
        <Card className="contracts-card">
            <VcmFilterBar>
                <Col xs={24} sm={12} md={6}>
                    <Input
                        placeholder={t('invoices.searchPlaceholder')}
                        prefix={<SearchOutlined />}
                        value={searchText}
                        onChange={(e) => setSearchText(e.target.value)}
                        allowClear
                    />
                </Col>
                <Col xs={24} sm={12} md={4}>
                    <Select
                        placeholder={t('invoices.filterBranch')}
                        value={selectedBranch === 'ALL' ? undefined : selectedBranch}
                        onChange={setSelectedBranch}
                        allowClear
                        style={{ width: '100%' }}
                    >
                        <Option value="ALL">{t('common.all')}</Option>
                        {branches.map((b) => (
                            <Option key={b.id} value={b.id}>
                                {branchCodeLabel(t, b.code)}
                            </Option>
                        ))}
                    </Select>
                </Col>
                <Col xs={24} sm={12} md={4}>
                    <DatePicker
                        picker="month"
                        placeholder={t('invoices.filterTime')}
                        value={selectedMonth}
                        onChange={setSelectedMonth}
                        style={{ width: '100%' }}
                        format="MM/YYYY"
                        allowClear={true}
                    />
                </Col>
                <Col xs={24} sm={12} md={5}>
                    <Select
                        placeholder={t('invoices.colInstallment')}
                        value={selectedInstallment === 'ALL' ? undefined : selectedInstallment}
                        onChange={setSelectedInstallment}
                        allowClear
                        style={{ width: '100%' }}
                    >
                        <Option value="ALL">{t('common.all')}</Option>
                        <Option value="Adv">Adv</Option>
                        <Option value="1st">1st</Option>
                        <Option value="2nd">2nd</Option>
                        <Option value="3rd">3rd</Option>
                        <Option value="4th">4th</Option>
                        <Option value="5th">5th</Option>
                        <Option value="Final">Final</Option>
                    </Select>
                </Col>
                <Col xs={24} sm={12} md={5}>
                    <Select
                        placeholder={t('contracts.colProgress')}
                        value={selectedProgress === 'ALL' ? undefined : selectedProgress}
                        onChange={setSelectedProgress}
                        allowClear
                        style={{ width: '100%' }}
                    >
                        <Option value="ALL">{t('common.all')}</Option>
                        <Option value="unpaid">{t('invoices.statusUnpaid')} (0%)</Option>
                        <Option value="partial">1% - 99%</Option>
                        <Option value="paid">{t('invoices.statusPaid')} (100%)</Option>
                    </Select>
                </Col>
            </VcmFilterBar>

            <div style={{ padding: '0 16px' }}>
                <FilterChips filters={activeFilters} onClearAll={clearAllFilters} />
            </div>

            <LoadErrorAlert title={t('invoices.loadError')} error={error} onRetry={refetch} retrying={isFetching} />

            <Table
                columns={columns}
                dataSource={filteredInvoices}
                locale={error ? { emptyText: '—' } : undefined} // tải lỗi thì không được nói "Trống"
                rowKey="id"
                loading={isLoading}
                // y: khung cuộn dọc riêng cho bảng, dòng tiêu đề đứng yên khi cuộn
                scroll={{ x: 1400, y: 'max(360px, calc(100vh - 380px))' }}
                pagination={{
                    pageSize: 10,
                    showSizeChanger: true,
                    showTotal: (total) => t('invoices.totalInvoices', { total }),
                }}
            />

            <Modal
                title={t('invoices.modalTitleEdit')}
                open={editModalVisible}
                onCancel={() => { setEditModalVisible(false); setEditingInvoice(null); form.resetFields(); }}
                onOk={() => form.submit()}
                confirmLoading={saving}
                okText={t('common.save')}
                cancelText={t('common.cancel')}
                destroyOnHidden
                afterOpenChange={(open) => { if (open && pendingValues) form.setFieldsValue(pendingValues); }}
            >
                <Form form={form} layout="vertical" onFinish={handleEditSubmit}>
                    <Form.Item name="invoiceNumber" label={t('invoices.formInvoiceNumber')} rules={[{ required: true, message: t('invoices.formInvoiceNumberRequired') }, { max: 500, message: t('invoices.formInvoiceNumberMaxLength') }]}>
                        <Input placeholder={t('invoices.formInvoiceNumberPlaceholder')} />
                    </Form.Item>
                    <Form.Item name="installment" label={t('invoices.formInstallment')} rules={[{ required: true, message: t('invoices.formInstallmentRequired') }, { max: 100, message: t('invoices.formInstallmentMaxLength') }]}>
                        <AutoComplete
                            placeholder={t('invoices.formInstallmentPlaceholder')}
                            options={[
                                { value: 'Adv', label: 'Adv' },
                                { value: '1st', label: '1st' },
                                { value: '2nd', label: '2nd' },
                                { value: '3rd', label: '3rd' },
                                { value: '4th', label: '4th' },
                                { value: '5th', label: '5th' },
                                { value: 'Final', label: 'Final' },
                            ]}
                            filterOption={(inputValue, option) =>
                                (option?.value as string).toLowerCase().includes(inputValue.toLowerCase()) ||
                                (option?.label as string).toLowerCase().includes(inputValue.toLowerCase())
                            }
                        />
                    </Form.Item>
                    {/* Ô nhập là số TRƯỚC thuế — đây là số đi vào chỉ tiêu Doanh thu.
                        Ô sau thuế chỉ hiển thị: nó KHÔNG có prop `name` nên không nằm
                        trong form values và không được gửi lên; server tự tính lại từ
                        valueBeforeTax × (1 + taxRate/100). Xem routes/_taxAmounts.js. */}
                    <Form.Item name="valueBeforeTax" label={t('invoices.formValueBeforeTax')} rules={[{ required: true, message: t('invoices.formValueBeforeTaxRequired') }]}>
                        <MoneyInput />
                    </Form.Item>
                    <Form.Item name="taxRate" label={t('invoices.formTaxRate')} initialValue={5}>
                        <InputNumber style={{ width: '100%' }} min={0} max={100} addonAfter="%" />
                    </Form.Item>
                    <Form.Item noStyle shouldUpdate={(prev, curr) => prev.valueBeforeTax !== curr.valueBeforeTax || prev.taxRate !== curr.taxRate}>
                        {({ getFieldValue }) => {
                            const before = Number(getFieldValue('valueBeforeTax')) || 0;
                            const rate = Number(getFieldValue('taxRate') ?? 5);
                            const after = Math.round(before * (1 + rate / 100) * 100) / 100;
                            return (
                                <Form.Item label={t('invoices.formValueAfterTax')} tooltip={t('invoices.formValueAfterTaxTooltip')}>
                                    <MoneyInput disabled value={after} />
                                </Form.Item>
                            );
                        }}
                    </Form.Item>
                    <Form.Item name="paidAmount" label={t('invoices.formPaidAmount')} tooltip={t('invoices.formPaidAmountTooltip')} initialValue={0} rules={[{ required: true, message: t('invoices.formPaidAmountRequired') }]}>
                        <MoneyInput />
                    </Form.Item>
                    <Form.Item name="issuedDate" label={t('invoices.formIssuedDate')} rules={[{ required: true, message: t('invoices.formIssuedDateRequired') }]}>
                        <DatePicker style={{ width: '100%' }} format="DD/MM/YYYY" placeholder={t('common.selectDate')} />
                    </Form.Item>
                </Form>
            </Modal>

            <ContractDetailModal
                contract={detailContract}
                visible={detailVisible}
                onCancel={() => setDetailVisible(false)}
                provinces={branches}
                appConfig={appConfig}
            />
        </Card>
    );
};

export default AllInvoiceList;
