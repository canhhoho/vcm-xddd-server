/**
 * reportExcel.ts
 * File Excel dạng BÁO CÁO có định dạng (trang Hợp đồng, Hoá đơn).
 *
 * Vì sao không dùng utils/excelExport.ts (SheetJS): bản community không ghi được
 * style — file ra là lưới trắng, header không đậm, số không có dấu phân cách
 * nghìn, không có dòng tổng. ExcelJS ghi được đủ: khối tiêu đề, header tô màu,
 * viền, định dạng số/ngày, dòng tổng bằng công thức SUM, freeze, filter và
 * thiết lập in A4 ngang.
 *
 * ExcelJS nặng (~800KB) nên chỉ import động trong exportReportExcel(). Phần dựng
 * workbook tách riêng (buildReportWorkbook) để kiểm thử được ngoài trình duyệt.
 */
import type { Workbook, Worksheet, Cell, Borders } from 'exceljs';
import { BRAND_COLORS } from '../styles/brandIdentity';

/**
 * Kiểu cột quyết định căn lề và number format:
 *  - index: số thứ tự, căn giữa
 *  - text / longText: căn trái (longText cho phép xuống dòng)
 *  - center: chữ ngắn căn giữa (mã chi nhánh, trạng thái)
 *  - money: số, định dạng #,##0, căn phải; cộng được ở dòng tổng
 *  - number: số đếm (số người, số lượng), #,##0, căn giữa; cộng được ở dòng tổng
 *  - percent: truyền 0-100, ghi ra 0%-100%
 *  - date: 'YYYY-MM-DD' → ô ngày thật dd/mm/yyyy
 *  - datetime: chuỗi ISO (TIMESTAMPTZ) → ô ngày giờ thật theo giờ máy người xuất
 */
export type ReportColumnType = 'index' | 'text' | 'longText' | 'center' | 'money' | 'number' | 'percent' | 'date' | 'datetime';

export type ReportValue = string | number | null | undefined;

export interface ReportColumn<T> {
    header: string;
    type: ReportColumnType;
    /** Độ rộng theo đơn vị ký tự của Excel */
    width?: number;
    /** Bỏ trống với cột 'index' — số thứ tự tự đánh */
    value?: (item: T, index: number) => ReportValue;
    /** Cộng dồn ở dòng tổng (chỉ có nghĩa với cột 'money' / 'number') */
    total?: boolean;
    /** Màu chữ theo từng dòng (mã hex, lấy từ BRAND_COLORS) — vd tô màu trạng thái */
    color?: (item: T) => string | undefined;
}

export interface ReportSpec<T> {
    sheetName: string;
    /** Dòng đơn vị phát hành ở góc trên */
    companyName: string;
    /** Tên báo cáo, in hoa, căn giữa */
    title: string;
    /** Các dòng thông tin dưới tiêu đề: [nhãn, giá trị] */
    infoLines: [string, string][];
    columns: ReportColumn<T>[];
    items: T[];
    /** Nhãn dòng tổng; bỏ trống thì không có dòng tổng */
    totalLabel?: string;
}

// ── Màu: lấy từ BRAND_COLORS, Excel cần dạng ARGB 'FFRRGGBB' ────────────────
const argb = (hex: string): string => `FF${hex.replace('#', '').toUpperCase()}`;
const C = {
    headerFill: argb(BRAND_COLORS.secondary),
    headerText: argb(BRAND_COLORS.white),
    brand: argb(BRAND_COLORS.primary),
    title: argb(BRAND_COLORS.textPrimary),
    muted: argb(BRAND_COLORS.textSecondary),
    zebra: argb(BRAND_COLORS.slate50),
    totalFill: argb(BRAND_COLORS.slate100),
    grid: argb(BRAND_COLORS.slate400),
};

const NUM_FMT: Partial<Record<ReportColumnType, string>> = {
    money: '#,##0',
    number: '#,##0',
    percent: '0%',
    date: 'dd/mm/yyyy',
    datetime: 'dd/mm/yyyy hh:mm',
};

const H_ALIGN: Record<ReportColumnType, 'left' | 'center' | 'right'> = {
    index: 'center', text: 'left', longText: 'left', center: 'center',
    money: 'right', number: 'center', percent: 'center', date: 'center', datetime: 'center',
};

const DEFAULT_WIDTH: Record<ReportColumnType, number> = {
    index: 6, text: 18, longText: 40, center: 12, money: 18, number: 10, percent: 10, date: 13, datetime: 17,
};

/**
 * Ngày lịch 'YYYY-MM-DD' → Date UTC nửa đêm. ExcelJS quy Date ra serial theo UTC,
 * nên dựng từ thành phần y/m/d thì không múi giờ nào làm lệch ngày.
 */
function toDate(value: ReportValue): Date | null {
    if (value === null || value === undefined || value === '') return null;
    const m = String(value).match(/^(\d{4})-(\d{2})-(\d{2})/);
    return m ? new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])) : null;
}

/** Mốc thời gian thật → hiển thị đúng giờ:phút theo máy người xuất */
function toDateTime(value: ReportValue): Date | null {
    if (value === null || value === undefined || value === '') return null;
    const d = new Date(String(value));
    if (Number.isNaN(d.getTime())) return null;
    return new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate(), d.getHours(), d.getMinutes(), d.getSeconds()));
}

function toNumber(value: ReportValue): number | null {
    if (value === null || value === undefined || value === '') return null;
    const n = Number(value);
    return Number.isFinite(n) ? n : null;
}

function cellValue(type: ReportColumnType, raw: ReportValue): string | number | Date | null {
    switch (type) {
        case 'money': return toNumber(raw) ?? 0;
        case 'number': return toNumber(raw);
        case 'percent': { const n = toNumber(raw); return n === null ? null : n / 100; }
        case 'date': return toDate(raw);
        case 'datetime': return toDateTime(raw);
        default: return raw === null || raw === undefined ? '' : String(raw);
    }
}

/** Tên sheet: Excel cấm : \\ / ? * [ ] và giới hạn 31 ký tự */
const safeSheetName = (name: string): string =>
    (name.replace(/[:\\/?*[\]]/g, '-').trim() || 'Sheet1').slice(0, 31);

/** Tên sheet trùng làm Excel báo lỗi khi mở → thêm hậu tố (2), (3)… */
function uniqueSheetName(name: string, used: Set<string>): string {
    const base = safeSheetName(name);
    if (!used.has(base)) return base;
    for (let i = 2; ; i += 1) {
        const suffix = ` (${i})`;
        const candidate = `${base.slice(0, 31 - suffix.length)}${suffix}`;
        if (!used.has(candidate)) return candidate;
    }
}

function colLetter(n: number): string {
    let s = '';
    while (n > 0) { const r = (n - 1) % 26; s = String.fromCharCode(65 + r) + s; n = Math.floor((n - 1) / 26); }
    return s;
}

function styleMergedLine(ws: Worksheet, rowNumber: number, lastCol: number, apply: (cell: Cell) => void): void {
    ws.mergeCells(rowNumber, 1, rowNumber, lastCol);
    apply(ws.getCell(rowNumber, 1));
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnySpec = ReportSpec<any>;

/**
 * Dựng workbook từ một hoặc nhiều spec (mỗi spec một sheet; spec không có dòng nào
 * bị bỏ qua). Nhận module ExcelJS từ ngoài để dùng được cả trong Node.
 */
export function buildReportWorkbook(ExcelJS: { Workbook: new () => Workbook }, specs: AnySpec | AnySpec[]): Workbook {
    const wb = new ExcelJS.Workbook();
    wb.creator = 'VCM XDDD';
    wb.created = new Date();
    const used = new Set<string>();
    (Array.isArray(specs) ? specs : [specs])
        .filter(spec => spec.items.length > 0)
        .forEach(spec => {
            const name = uniqueSheetName(spec.sheetName, used);
            used.add(name);
            addReportSheet(wb, spec, name);
        });
    return wb;
}

function addReportSheet<T>(wb: Workbook, spec: ReportSpec<T>, sheetName: string): void {
    const cols = spec.columns;
    const lastCol = cols.length;
    const ws = wb.addWorksheet(sheetName, {
        pageSetup: {
            paperSize: 9, orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0,
            margins: { left: 0.4, right: 0.4, top: 0.5, bottom: 0.6, header: 0.3, footer: 0.3 },
            horizontalCentered: true,
        },
        headerFooter: { oddFooter: '&L&8&F&R&8&P / &N' },
    });
    ws.columns = cols.map(c => ({ width: c.width ?? DEFAULT_WIDTH[c.type] }));

    // ── Khối tiêu đề ─────────────────────────────────────────────────────────
    const company = ws.addRow([spec.companyName]);
    styleMergedLine(ws, company.number, lastCol, cell => {
        cell.font = { bold: true, size: 11, color: { argb: C.brand } };
        cell.alignment = { horizontal: 'left', vertical: 'middle' };
    });

    const title = ws.addRow([spec.title]);
    title.height = 30;
    styleMergedLine(ws, title.number, lastCol, cell => {
        cell.font = { bold: true, size: 16, color: { argb: C.title } };
        cell.alignment = { horizontal: 'center', vertical: 'middle' };
    });

    spec.infoLines.forEach(([label, value]) => {
        const row = ws.addRow([`${label} ${value}`]);
        styleMergedLine(ws, row.number, lastCol, cell => {
            cell.value = { richText: [
                { text: `${label} `, font: { bold: true, size: 10, color: { argb: C.muted } } },
                { text: value, font: { size: 10, color: { argb: C.title } } },
            ] };
            cell.alignment = { horizontal: 'left', vertical: 'middle', wrapText: true };
        });
    });
    ws.addRow([]);

    // ── Header bảng ──────────────────────────────────────────────────────────
    const thin = { style: 'thin' as const, color: { argb: C.grid } };
    const grid: Partial<Borders> = { top: thin, left: thin, bottom: thin, right: thin };

    const header = ws.addRow(cols.map(c => c.header));
    header.height = 32;
    header.eachCell(cell => {
        cell.font = { bold: true, size: 10, color: { argb: C.headerText } };
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: C.headerFill } };
        cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
        cell.border = grid;
    });

    // ── Dữ liệu ──────────────────────────────────────────────────────────────
    const firstData = header.number + 1;
    spec.items.forEach((item, i) => {
        const row = ws.addRow(cols.map(c =>
            c.type === 'index' ? i + 1 : cellValue(c.type, c.value ? c.value(item, i) : null)));
        row.eachCell({ includeEmpty: true }, (cell, colNumber) => {
            const col = cols[colNumber - 1];
            if (!col) return;
            cell.border = grid;
            cell.font = { size: 10 };
            cell.alignment = { horizontal: H_ALIGN[col.type], vertical: 'middle', wrapText: col.type === 'longText' || col.type === 'text' };
            const fmt = NUM_FMT[col.type];
            if (fmt) cell.numFmt = fmt;
            if (i % 2 === 1) cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: C.zebra } };
            const color = col.color?.(item);
            if (color) cell.font = { size: 10, bold: true, color: { argb: argb(color) } };
        });
    });
    const lastData = header.number + spec.items.length;

    // ── Dòng tổng (công thức SUM, kèm kết quả tính sẵn để xem được cả khi chưa tính lại) ──
    const totalCols = cols.map((c, i) => (c.total && (c.type === 'money' || c.type === 'number') ? i + 1 : 0)).filter(Boolean);
    if (spec.totalLabel && totalCols.length > 0 && spec.items.length > 0) {
        const values: (string | number | null)[] = cols.map(() => null);
        values[0] = spec.totalLabel;
        const row = ws.addRow(values);
        row.height = 22;
        const labelEnd = Math.max(1, Math.min(...totalCols) - 1);
        if (labelEnd > 1) ws.mergeCells(row.number, 1, row.number, labelEnd);
        totalCols.forEach(colNumber => {
            const col = cols[colNumber - 1];
            const sum = spec.items.reduce((s, item, i) => s + (toNumber(col.value ? col.value(item, i) : 0) ?? 0), 0);
            const letter = colLetter(colNumber);
            row.getCell(colNumber).value = { formula: `SUM(${letter}${firstData}:${letter}${lastData})`, result: sum };
        });
        for (let c = 1; c <= lastCol; c += 1) {
            const cell = row.getCell(c);
            cell.font = { bold: true, size: 10 };
            cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: C.totalFill } };
            cell.border = { ...grid, top: { style: 'medium', color: { argb: C.title } } };
            cell.alignment = { horizontal: c <= labelEnd ? 'center' : H_ALIGN[cols[c - 1].type], vertical: 'middle' };
            const fmt = NUM_FMT[cols[c - 1].type];
            if (fmt && totalCols.includes(c)) cell.numFmt = fmt;
        }
    }

    // ── Cố định header, bộ lọc, lặp header khi in ────────────────────────────
    ws.views = [{ state: 'frozen', ySplit: header.number, showGridLines: false }];
    if (spec.items.length > 0) {
        ws.autoFilter = { from: { row: header.number, column: 1 }, to: { row: lastData, column: lastCol } };
    }
    ws.pageSetup.printTitlesRow = `${header.number}:${header.number}`;
}

/**
 * Xuất file (một hoặc nhiều sheet). Trả false khi không sheet nào có dòng —
 * caller tự cảnh báo, không ghi file rỗng.
 */
export async function exportReportExcel(specs: AnySpec | AnySpec[], fileName: string): Promise<boolean> {
    const list = Array.isArray(specs) ? specs : [specs];
    if (list.every(spec => spec.items.length === 0)) return false;
    const ExcelJS = await import('exceljs');
    const wb = buildReportWorkbook(ExcelJS, list);
    const buffer = await wb.xlsx.writeBuffer();
    const blob = new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    return true;
}
