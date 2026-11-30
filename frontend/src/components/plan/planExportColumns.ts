import dayjs from 'dayjs';
import type { TFunction } from 'i18next';
import type { Department, MonthlyPlanItem, PlanItemStatus, WeeklyPlanItem } from '../../types';
import type { ReportColumn, ReportSpec } from '../../utils/reportExcel';
import { BRAND_COLORS } from '../../styles/brandIdentity';
import { DATE_FORMAT } from './planConstants';
import { statusLabel } from './planColumns';

/**
 * Định nghĩa cột export dùng chung cho nút xuất từng bảng (DepartmentPlan,
 * MonthlyPlanSection) và nút xuất cả tháng (ExportMonthButton).
 * Để mỗi chỗ tự dựng cột riêng là cách cũ đã sinh ra file Excel lệch nhau.
 */

/** Màu chữ cột Trạng thái — cùng ý nghĩa với Tag trên bảng */
const STATUS_TEXT_COLOR: Record<PlanItemStatus, string> = {
    TODO: BRAND_COLORS.textSecondary,
    IN_PROGRESS: BRAND_COLORS.info,
    DONE: BRAND_COLORS.success,
    CARRIED_OVER: BRAND_COLORS.warning,
};
const statusColor = (item: { status: string }) => STATUS_TEXT_COLOR[item.status as PlanItemStatus];

export const weeklyExportColumns = (t: TFunction): ReportColumn<WeeklyPlanItem>[] => [
    { header: t('common.index'), type: 'index' },
    { header: t('plans.fields.what'), type: 'longText', value: item => item.title, width: 36 },
    { header: t('plans.fields.why'), type: 'longText', value: item => item.why || '', width: 28 },
    { header: t('plans.fields.who'), type: 'text', value: item => item.assigneeName || '', width: 18 },
    // Hai cột ngày THẬT thay vì một ô text "06/07 - 12/07": ô text thì Excel không lọc/sắp xếp theo ngày được.
    { header: t('plans.fields.whenStart'), type: 'date', value: item => item.startDate },
    { header: t('plans.fields.whenEnd'), type: 'date', value: item => item.endDate },
    { header: t('plans.fields.where'), type: 'text', value: item => item.location || '', width: 18 },
    { header: t('plans.fields.how'), type: 'longText', value: item => item.method || '', width: 28 },
    { header: t('plans.fields.status'), type: 'center', value: item => statusLabel(item.status, t), width: 15, color: statusColor },
    { header: t('plans.daily.progress'), type: 'percent', value: item => item.progressPct || 0 },
    { header: t('plans.fields.result'), type: 'longText', value: item => item.result || '', width: 28 },
];

export const monthlyExportColumns = (t: TFunction): ReportColumn<MonthlyPlanItem>[] => [
    { header: t('common.index'), type: 'index' },
    { header: t('plans.fields.what'), type: 'longText', value: item => item.title, width: 36 },
    { header: t('plans.monthly.target'), type: 'longText', value: item => item.target || '', width: 30 },
    { header: t('plans.fields.why'), type: 'longText', value: item => item.why || '', width: 28 },
    { header: t('plans.fields.who'), type: 'text', value: item => item.assigneeName || '', width: 18 },
    { header: t('plans.fields.how'), type: 'longText', value: item => item.method || '', width: 28 },
    { header: t('plans.fields.status'), type: 'center', value: item => statusLabel(item.status, t), width: 15, color: statusColor },
    { header: t('plans.fields.result'), type: 'longText', value: item => item.result || '', width: 28 },
];

interface InfoLinesArgs {
    t: TFunction;
    department: Department;
    /** Kỳ báo cáo đã format sẵn — "07/2026" hoặc "06/07/2026 - 12/07/2026" */
    period: string;
    items: { status: string; progressPct?: number }[];
}

/** Các dòng thông tin dưới tiêu đề báo cáo */
export const buildPlanInfoLines = ({ t, department, period, items }: InfoLinesArgs): [string, string][] => {
    const doneCount = items.filter(i => i.status === 'DONE').length;
    const hasProgress = items.some(i => i.progressPct !== undefined);
    const avgProgress = items.length
        ? Math.round(items.reduce((sum, i) => sum + (i.progressPct || 0), 0) / items.length)
        : 0;

    const lines: [string, string][] = [
        [t('plans.export.department'), t(`plans.departments.${department}`)],
        [t('plans.export.period'), period],
        [t('plans.export.totalItems'), String(items.length)],
        [t('plans.export.doneItems'), `${doneCount} / ${items.length}`],
    ];
    if (hasProgress) lines.push([t('plans.export.avgProgress'), `${avgProgress}%`]);
    lines.push([t('plans.export.exportedAt'), dayjs().format(`${DATE_FORMAT} HH:mm`)]);
    return lines;
};

/** Spec một sheet kế hoạch tháng */
export const monthlyPlanSheet = (
    t: TFunction, department: Department, period: string, items: MonthlyPlanItem[],
): ReportSpec<MonthlyPlanItem> => ({
    sheetName: t('plans.export.monthSheet'),
    companyName: t('report.companyName'),
    title: t('plans.export.monthTitle', { period }),
    infoLines: buildPlanInfoLines({ t, department, period, items }),
    columns: monthlyExportColumns(t),
    items,
});

/** Spec một sheet kế hoạch tuần */
export const weeklyPlanSheet = (
    t: TFunction, department: Department, weekStart: string, weekEnd: string, items: WeeklyPlanItem[],
): ReportSpec<WeeklyPlanItem> => {
    const period = `${dayjs(weekStart).format(DATE_FORMAT)} - ${dayjs(weekEnd).format(DATE_FORMAT)}`;
    return {
        sheetName: t('plans.export.weekSheet', { range: dayjs(weekStart).format('DD-MM') }),
        companyName: t('report.companyName'),
        title: t('plans.export.weekTitle', { period }),
        infoLines: buildPlanInfoLines({ t, department, period, items }),
        columns: weeklyExportColumns(t),
        items,
    };
};
