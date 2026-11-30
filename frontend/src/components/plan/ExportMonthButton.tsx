import React, { useMemo, useState } from 'react';
import { Button, message } from 'antd';
import { FileExcelOutlined } from '@ant-design/icons';
import { useTranslation } from 'react-i18next';
import dayjs from 'dayjs';
import type { Dayjs } from 'dayjs';
import type { Department, MonthlyPlanItem, WeeklyPlan } from '../../types';
import { useMonthlyPlans, useWeeklyPlans } from '../../hooks/usePlans';
import { exportReportExcel } from '../../utils/reportExcel';
import { monthlyPlanSheet, weeklyPlanSheet } from './planExportColumns';

interface Props {
    department: Department;
    selectedMonth: Dayjs;
}

/**
 * Xuất toàn bộ kế hoạch của một phòng ban trong tháng ra MỘT file nhiều sheet
 * (sheet kế hoạch tháng + mỗi tuần một sheet).
 *
 * Hai query dưới đây dùng đúng bộ tham số của MonthlyPlanSection và DepartmentPlan
 * nên trùng query key và lấy lại từ cache React Query, không phát sinh request mới.
 * Đổi tham số ở hai nơi kia mà quên đồng bộ ở đây sẽ làm trang gọi API hai lần.
 */
const ExportMonthButton: React.FC<Props> = ({ department, selectedMonth }) => {
    const { t } = useTranslation();
    const monthStart = selectedMonth.format('YYYY-MM-DD');
    const weekRange = useMemo(() => ({
        weekFrom: selectedMonth.startOf('month').format('YYYY-MM-DD'),
        weekTo: selectedMonth.endOf('month').format('YYYY-MM-DD'),
    }), [selectedMonth]);

    const { data: monthlyPlans = [] } = useMonthlyPlans({ department, monthStart });
    const { data: weeklyPlans = [] } = useWeeklyPlans({ department, ...weekRange });

    const monthlyItems: MonthlyPlanItem[] = monthlyPlans[0]?.items || [];
    const weekPlans = useMemo(
        () => [...weeklyPlans].sort((a, b) => dayjs(a.weekStart).diff(dayjs(b.weekStart))),
        [weeklyPlans]
    );

    const totalItems = monthlyItems.length
        + weekPlans.reduce((sum: number, p: WeeklyPlan) => sum + (p.items?.length || 0), 0);

    const [exporting, setExporting] = useState(false);

    const handleExport = async () => {
        const period = selectedMonth.format('MM/YYYY');
        // Sheet rỗng được exportReportExcel tự loại nên không cần kiểm ở đây
        const sheets = [
            monthlyPlanSheet(t, department, period, monthlyItems),
            ...weekPlans.map((plan: WeeklyPlan) =>
                weeklyPlanSheet(t, department, plan.weekStart, plan.weekEnd, plan.items || [])),
        ];
        try {
            setExporting(true);
            const ok = await exportReportExcel(sheets, `KeHoach_${department}_${selectedMonth.format('MM_YYYY')}.xlsx`);
            message[ok ? 'success' : 'warning'](ok ? t('common.exportSuccess') : t('plans.export.noData'));
        } catch (error) {
            console.error(error);
            message.error(t('report.exportError'));
        } finally {
            setExporting(false);
        }
    };

    return (
        <Button
            size="small"
            icon={<FileExcelOutlined />}
            disabled={totalItems === 0}
            loading={exporting}
            onClick={handleExport}
        >
            {t('plans.export.exportMonth')}
        </Button>
    );
};

export default ExportMonthButton;
