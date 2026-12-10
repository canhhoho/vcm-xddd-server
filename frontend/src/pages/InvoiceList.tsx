import React, { useEffect, useState } from 'react';
import { Table, Button, Space, Modal, Form, Input, InputNumber, DatePicker, message, Tooltip, Upload, List, AutoComplete, Popconfirm } from 'antd';
import {
    PlusOutlined,
    EditOutlined,
    DeleteOutlined,
    EyeOutlined,
    CrownOutlined,
    SafetyCertificateOutlined,
    TeamOutlined,
    UsergroupAddOutlined,
    SolutionOutlined,
    UserOutlined,
    PaperClipOutlined,
    FilePdfOutlined,
    DownloadOutlined
} from '@ant-design/icons';
import dayjs from 'dayjs';
import type { ColumnsType } from 'antd/es/table';
import { apiService } from '../services/api';
import type { Invoice } from '../types';
import { usePermissions } from '../hooks/usePermissions';
import { useTranslation } from 'react-i18next';
import { VcmActionGroup } from '../components/VcmActionGroup';
import { BRAND_COLORS } from '../styles/brandIdentity';
import { getAttachmentName, isPreviewable, openAttachment, downloadAttachment } from '../utils/attachments';
import { compareInvoicesNewestFirst } from '../utils/invoiceSort';

interface InvoiceListProps {
    contractId: string;
    onStatsChange?: (stats: { totalInvoiced: number; totalPaid: number }) => void;
    /**
     * Chỉ gọi sau thao tác GHI (tạo/sửa/xoá hoá đơn), không gọi sau mỗi lần đọc.
     * Trước đây component cha invalidate cache dựa vào onStatsChange — vốn chạy
     * cả khi chỉ load danh sách — nên sinh vòng refetch thừa.
     */
    onInvoiceMutated?: () => void;
    appConfig?: any;
}

const InvoiceList: React.FC<InvoiceListProps> = ({ contractId, onStatsChange, onInvoiceMutated, appConfig }) => {
    const { t } = useTranslation();
    const [invoices, setInvoices] = useState<Invoice[]>([]);
    const [loading, setLoading] = useState(false);
    const [modalVisible, setModalVisible] = useState(false);
    const [editingInvoice, setEditingInvoice] = useState<Invoice | null>(null);
    const [fileList, setFileList] = useState<any[]>([]);
    const [uploading, setUploading] = useState(false);
    const [existingFiles, setExistingFiles] = useState<string[]>([]);

    const [form] = Form.useForm();

    // Permissions
    const { permissions, isAdmin } = usePermissions();
    const canEdit = isAdmin || permissions.contracts === 'EDIT';

    // Icon mapping
    const ICON_MAP: Record<string, React.ReactNode> = {
        'CrownOutlined': <CrownOutlined />,
        'SafetyCertificateOutlined': <SafetyCertificateOutlined />,
        'TeamOutlined': <TeamOutlined />,
        'UsergroupAddOutlined': <UsergroupAddOutlined />,
        'SolutionOutlined': <SolutionOutlined />,
        'UserOutlined': <UserOutlined />,
        'EyeOutlined': <EyeOutlined />,
        'EditOutlined': <EditOutlined />,
        'DeleteOutlined': <DeleteOutlined />,
    };

    useEffect(() => {
        if (contractId) {
            loadInvoices();
        }
    }, [contractId]);

    const loadInvoices = async () => {
        setLoading(true);
        try {
            const response = await apiService.getInvoices(contractId);
            if (response.success) {
                // API trả cũ trước; hiển thị mới nhất lên đầu.
                const loadedInvoices = [...(response.data ?? [])].sort(compareInvoicesNewestFirst);
                setInvoices(loadedInvoices);

                // Calculate stats
                const totalInvoiced = loadedInvoices.reduce((sum: number, inv: Invoice) => sum + (inv.value || 0), 0);
                const totalPaid = loadedInvoices.reduce((sum: number, inv: Invoice) => sum + (inv.paidAmount ?? 0), 0);

                if (onStatsChange) {
                    onStatsChange({ totalInvoiced, totalPaid });
                }
            }
        } catch (error) {
            message.error(t('invoices.loadError'));
        } finally {
            setLoading(false);
        }
    };

    // Helper: parse file URLs from string (handles \n, \r\n, comma separators)
    const parseFileUrls = (files: string | undefined | null): string[] => {
        if (!files) return [];
        return files.split(/[\r\n,]+/).map(f => f.trim()).filter(f => f.length > 0);
    };

    const [pendingValues, setPendingValues] = useState<any>(null);

    const handleCreate = () => {
        setEditingInvoice(null);
        setFileList([]);
        setPendingValues(null);
        form.resetFields();
        setModalVisible(true);
    };

    const handleEdit = (record: Invoice) => {
        setEditingInvoice(record);
        setFileList([]);
        // Parse existing files from the record
        const existing = parseFileUrls(record.files);
        setExistingFiles(existing);
        // Modal dùng destroyOnHidden nên Form CHƯA mount lúc modal còn đóng: gọi
        // form.setFieldsValue() ở đây mất sạch giá trị và antd cảnh báo "Instance
        // created by useForm is not connected to any Form element". Giữ trong state
        // rồi set ở afterOpenChange.
        setPendingValues({
            ...record,
            // Ô nhập là số TRƯỚC thuế; số sau thuế là dẫn xuất, server tự tính lại.
            taxRate: record.taxRate ?? 5,
            paidAmount: record.paidAmount ?? 0,
            issuedDate: dayjs(record.issuedDate),
        });
        setModalVisible(true);
    };

    const handleDelete = async (id: string) => {
        try {
            const response = await apiService.deleteInvoice(id);
            if (response.success) {
                message.success(t('invoices.deleteSuccess'));
                loadInvoices();
                onInvoiceMutated?.();
            } else {
                message.error(response.error || t('invoices.deleteFailed'));
            }
        } catch (error) {
            message.error(t('invoices.deleteError'));
        }
    };

    const getFileBase64 = (file: File): Promise<string> => {
        return new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.readAsDataURL(file);
            reader.onload = () => {
                const result = reader.result as string;
                // Remove prefix: data:application/pdf;base64,
                const base64 = result.split(',')[1];
                resolve(base64);
            };
            reader.onerror = error => reject(error);
        });
    };

    const handleSubmit = async (values: any) => {
        setUploading(true);
        try {
            // Upload new files via multipart endpoint
            let uploadedUrls = '';
            const newFiles = fileList.filter((file: any) => file.originFileObj || file instanceof File);
            if (newFiles.length > 0) {
                try {
                    const filesToUpload = newFiles.map((file: any) => file.originFileObj || file);
                    const uploadRes = await apiService.uploadContractFiles(filesToUpload);
                    if (uploadRes.success) {
                        uploadedUrls = uploadRes.data?.urls?.join('\n') || '';
                    } else {
                        message.error(t('invoices.submitError') + ': ' + uploadRes.error);
                        setUploading(false);
                        return;
                    }
                } catch (uploadError) {
                    console.error('Upload Error:', uploadError);
                    message.error(t('invoices.systemError'));
                    setUploading(false);
                    return;
                }
            }

            // Merge existing files (kept after deletions) + newly uploaded URLs
            const keptFilesStr = editingInvoice ? existingFiles.join('\n') : '';
            let finalFiles = '';
            if (uploadedUrls && keptFilesStr) {
                finalFiles = keptFilesStr + '\n' + uploadedUrls;
            } else {
                finalFiles = uploadedUrls || keptFilesStr;
            }

            // Không gửi `status`: bảng invoices không có cột này, backend bỏ qua.
            // Trạng thái thanh toán được UI suy ra từ paidAmount so với value.
            const data = {
                ...values,
                contractId,
                issuedDate: values.issuedDate ? values.issuedDate.format('YYYY-MM-DD') : null,
                files: finalFiles || undefined
            };

            let response;
            if (editingInvoice) {
                response = await apiService.updateInvoice({ id: editingInvoice.id, ...data });
            } else {
                response = await apiService.createInvoice(data);
            }

            if (response.success) {
                message.success(editingInvoice ? t('invoices.updateSuccess') : t('invoices.createSuccess'));
                setModalVisible(false);
                setFileList([]);
                setExistingFiles([]);
                loadInvoices();
                onInvoiceMutated?.();
            } else {
                message.error(response.error || t('invoices.submitError'));
            }
        } catch (error) {
            console.error('Submit Error:', error);
            message.error(t('invoices.systemError'));
        } finally {
            setUploading(false);
        }
    };

    const columns: ColumnsType<Invoice> = [
        {
            title: t('invoices.colInvoiceNumber'),
            dataIndex: 'invoiceNumber',
            key: 'invoiceNumber',
        },
        {
            title: t('invoices.colInstallment'),
            dataIndex: 'installment',
            key: 'installment',
        },
        {
            title: t('invoices.colValue'),
            dataIndex: 'value',
            key: 'value',
            render: (val) => val ? val.toLocaleString('vi-VN') : '0',
            className: 'font-bold',
        },
        {
            title: t('invoices.colPaidAmount'),
            dataIndex: 'paidAmount',
            key: 'paidAmount',
            className: 'font-bold',
            render: (val: number | null, record: Invoice) => {
                const paid = val ?? 0;
                if (paid <= 0) {
                    return <span style={{ color: '#ff4d4f' }}>{t('invoices.statusUnpaid')}</span>;
                }
                const diff = (record.value || 0) - paid;
                return (
                    <span>
                        <span style={{ color: '#52c41a' }}>{paid.toLocaleString('vi-VN')}</span>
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
            title: t('invoices.colIssuedDate'),
            dataIndex: 'issuedDate',
            key: 'issuedDate',
            render: (date) => dayjs(date).format('DD/MM/YYYY'),
        },
        {
            title: t('contracts.formAttachment'),
            dataIndex: 'files',
            key: 'files',
            render: (files) => {
                const fileUrls = parseFileUrls(files);
                if (fileUrls.length === 0) return null;
                return (
                    <Space size="small" wrap>
                        {fileUrls.map((url: string, index: number) => {
                            return (
                                <Tooltip title={getAttachmentName(url, index)} key={index}>
                                    <Button
                                        type="link"
                                        icon={<FilePdfOutlined style={{ color: BRAND_COLORS.dangerText }} />}
                                        onClick={() => isPreviewable(url) ? openAttachment(url) : downloadAttachment(url, index)}
                                        size="small"
                                    />
                                </Tooltip>
                            );
                        })}
                    </Space>
                );
            }
        },
        {
            title: t('invoices.colActions'),
            key: 'action',
            render: (_, record) => {
                const handleDownload = () => {
                    const fileUrls = parseFileUrls(record.files);
                    fileUrls.forEach((url: string, index: number) => downloadAttachment(url, index));
                };

                return (
                    <VcmActionGroup
                        onEdit={canEdit ? () => handleEdit(record) : undefined}
                        onDelete={canEdit ? () => handleDelete(record.id) : undefined}
                        canEdit={canEdit}
                        canDelete={canEdit}
                        deleteConfirmTitle={t('invoices.confirmDelete')}
                    >
                        {record.files && (
                            <Tooltip title={t('common.download')}>
                                <Button
                                    type="text"
                                    size="small"
                                    className="vcm-table-action-btn"
                                    icon={<DownloadOutlined />}
                                    onClick={(e) => {
                                        e.stopPropagation();
                                        handleDownload();
                                    }}
                                    style={{ color: '#52c41a' }}
                                />
                            </Tooltip>
                        )}
                    </VcmActionGroup>
                );
            },
        },
    ];

    return (
        <div className="mt-4">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
                <h3 style={{ fontSize: 16, fontWeight: 600, margin: 0 }}>{t('invoices.listTitle')}</h3>
                {canEdit && (
                    <Button type="primary" icon={<PlusOutlined />} onClick={handleCreate} className="vcm-btn-premium">
                        {t('invoices.createInvoice')}
                    </Button>
                )}
            </div>

            <Table
                columns={columns}
                dataSource={invoices}
                rowKey="id"
                loading={loading}
                pagination={false}
                size="middle"
                // Khung cuộn dọc riêng, dòng tiêu đề đứng yên khi cuộn. Bảng nằm trong
                // Modal chi tiết hợp đồng (phía trên còn thông tin hợp đồng) nên giới hạn
                // theo cả số px lẫn chiều cao màn hình.
                scroll={{ y: 'min(400px, 50vh)' }}
            />

            <Modal
                title={editingInvoice ? t('invoices.modalTitleEdit') : t('invoices.modalTitleAdd')}
                open={modalVisible}
                onCancel={() => !uploading && setModalVisible(false)}
                onOk={() => form.submit()}
                confirmLoading={uploading}
                okText={editingInvoice ? t('common.save') : t('common.add')}
                cancelText={t('common.cancel')}
                cancelButtonProps={{ disabled: uploading }}
                closable={!uploading}
                destroyOnHidden
                afterOpenChange={(open) => { if (open && pendingValues) form.setFieldsValue(pendingValues); }}
            >
                <Form
                    form={form}
                    layout="vertical"
                    onFinish={handleSubmit}
                >
                    <Form.Item
                        name="invoiceNumber"
                        label={t('invoices.formInvoiceNumber')}
                        rules={[
                            { required: true, message: t('invoices.formInvoiceNumberRequired') },
                            { max: 500, message: t('invoices.formInvoiceNumberMaxLength', 'Invoice number must not exceed 500 characters') }
                        ]}
                    >
                        <Input placeholder={t('invoices.formInvoiceNumberPlaceholder')} maxLength={500} showCount />
                    </Form.Item>
                    <Form.Item
                        name="installment"
                        label={t('invoices.formInstallment')}
                        rules={[{ required: true, message: t('invoices.formInstallmentRequired') }]}
                    >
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
                    <Form.Item
                        name="valueBeforeTax"
                        label={t('invoices.formValueBeforeTax')}
                        rules={[{ required: true, message: t('invoices.formValueBeforeTaxRequired') }]}
                    >
                        <InputNumber
                            style={{ width: '100%' }}
                            min={0}
                            formatter={value => `${value}`.replace(/\B(?=(\d{3})+(?!\d))/g, ',')}
                            parser={(value: any) => Number(value?.replace(/\$\s?|(,*)/g, '')) || 0}
                        />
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
                                    <InputNumber
                                        style={{ width: '100%' }}
                                        disabled
                                        value={after}
                                        formatter={value => `${value}`.replace(/\B(?=(\d{3})+(?!\d))/g, ',')}
                                    />
                                </Form.Item>
                            );
                        }}
                    </Form.Item>
                    <Form.Item
                        name="paidAmount"
                        label={t('invoices.formPaidAmount')}
                        tooltip={t('invoices.formPaidAmountTooltip')}
                        initialValue={0}
                    >
                        <InputNumber
                            style={{ width: '100%' }}
                            min={0}
                            formatter={value => `${value}`.replace(/\B(?=(\d{3})+(?!\d))/g, ',')}
                            parser={(value: any) => Number(value?.replace(/\$\s?|(,*)/g, '')) || 0}
                            placeholder={t('invoices.formPaidAmountPlaceholder')}
                        />
                    </Form.Item>
                    <Form.Item
                        name="issuedDate"
                        label={t('invoices.formIssuedDate')}
                        rules={[{ required: true, message: t('invoices.formIssuedDateRequired') }]}
                    >
                        <DatePicker style={{ width: '100%' }} format="DD/MM/YYYY" placeholder={t('common.selectDate')} />
                    </Form.Item>

                    <Form.Item label={t('contracts.formAttachment')}>
                        {/* Show existing files when editing */}
                        {editingInvoice && existingFiles.length > 0 && (
                            <div style={{ marginBottom: 12 }}>
                                <div style={{ fontSize: 13, color: BRAND_COLORS.textSecondary, marginBottom: 6 }}>
                                    {t('invoices.existingFiles')}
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
                                                <Space size="small" style={{ flex: 1, minWidth: 0 }}>
                                                    <FilePdfOutlined style={{ color: BRAND_COLORS.dangerText, fontSize: 16 }} />
                                                    <a
                                                        href={url}
                                                        target="_blank"
                                                        rel="noopener noreferrer"
                                                        style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: 280 }}
                                                        title={fileName}
                                                    >
                                                        {fileName}
                                                    </a>
                                                </Space>
                                                <Space size={0}>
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
                            fileList={fileList}
                            onChange={({ fileList }) => setFileList(fileList)}
                            beforeUpload={() => false}
                            multiple
                        >
                            <Button icon={<PaperClipOutlined />}>{t('contracts.formAttachmentButton')}</Button>
                        </Upload>
                    </Form.Item>
                </Form>
            </Modal>
        </div>
    );
};

export default InvoiceList;
