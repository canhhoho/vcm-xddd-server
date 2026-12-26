/**
 * Đọc/hiển thị số tiền trong ô nhập.
 *
 * Bảng hiển thị kiểu Việt Nam (`1.500.000`) còn ô nhập hiển thị dấu phẩy
 * (`1,500,000`), nên người dùng gõ hoặc dán cả hai kiểu. Trước đây dấu chấm luôn bị
 * hiểu là dấu thập phân: `1.500.000` lặng lẽ thành 1.5 (hợp đồng) hoặc 0 (hoá đơn).
 *
 * Nguyên tắc: không chắc thì trả '' (ô TRỐNG), không đoán. Form.Item dùng ô này PHẢI có
 * luật `required`, và không được tự đổi trống thành 0 khi lưu.
 */

/** Dạng số chấp nhận được, kèm dấu ngăn nghìn và dấu thập phân của dạng đó. */
const SHAPES: { re: RegExp; group: string }[] = [
    { re: /^[1-9]\d{0,2}(\.\d{3})+(,\d{0,2})?$/, group: '.' },  // 1.500.000,55
    { re: /^[1-9]\d{0,2}(,\d{3})+(\.\d{0,2})?$/, group: ',' },  // 1,500,000.55
    { re: /^\d+([.,]\d{0,2})?$/, group: '' },                   // 1500000 · 952380,95
];

const readShape = (s: string): { value: string; group: string } => {
    const shape = SHAPES.find(({ re }) => re.test(s));
    if (!shape) return { value: '', group: '' };
    const plain = shape.group ? s.split(shape.group).join('') : s;
    return { value: plain.replace(',', '.').replace(/\.$/, ''), group: shape.group };
};

/** Chuỗi người dùng tự gõ/dán → chuỗi số chuẩn ("1500000.55"), '' nếu không đọc chắc được. */
export const parseMoney = (raw: string | undefined | null): string =>
    readShape(String(raw ?? '').replace(/[\s$]/g, '')).value;

/** 1500000.5 → "1,500,000.5" (chỉ chèn dấu phẩy ở phần nguyên) */
export const formatMoneyInput = (value: string | number | undefined | null): string => {
    const [int, dec] = String(value ?? '').split('.');
    const grouped = int.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
    return dec === undefined ? grouped : `${grouped}.${dec}`;
};

/**
 * Nguồn gốc từng ký tự trong ô: `group` = dấu ngăn nghìn (bỏ đi khi đọc), `decimal` = dấu
 * thập phân đã chắc chắn, `raw` = chữ số hoặc dấu người dùng gõ mà chưa biết nghĩa.
 */
type Origin = 'group' | 'decimal' | 'raw';
const originsOf = (formatted: string): Origin[] =>
    [...formatted].map(c => (c === ',' ? 'group' : c === '.' ? 'decimal' : 'raw'));

/** Vị trí đoạn bị thay khi `prev` thành `next`: giữ `head` ký tự đầu và `tail` ký tự cuối. */
const diff = (prev: string, next: string): { head: number; tail: number } => {
    const max = Math.min(prev.length, next.length);
    let head = 0;
    while (head < max && prev[head] === next[head]) head++;
    let tail = 0;
    while (tail < max - head && prev[prev.length - 1 - tail] === next[next.length - 1 - tail]) tail++;
    return { head, tail };
};

/**
 * Cặp parser/formatter cho MỘT ô InputNumber, có nhớ nguồn gốc từng dấu ngăn trong ô.
 *
 * Chỉ nhìn chuỗi thì không phân biệt được `150,00` (xoá một số 0 của `150,000` do ô tự
 * định dạng, tức 15000) với `150,00` người dùng gõ (150 phẩy không). Còn dấu do người
 * dùng gõ thì giữ nguyên chữ của họ, tới khi rời ô mới định dạng lại.
 */
export const createMoneyFormat = () => {
    let text = '';                  // chữ đang hiện trong ô
    let origins: Origin[] = [];     // cùng độ dài với `text`
    let parsed = '';                // giá trị đã đọc từ `text`
    let readGroup = '';             // dấu người dùng gõ vừa được đọc là ngăn nghìn
    let openDecimal = false;        // phần lẻ đang là "." hoặc tận cùng bằng 0
    let paste: { head: number; tail: number } | null = null;

    const typedSeparator = () => [...text].some((c, i) => origins[i] === 'raw' && !/\d/.test(c));

    return {
        parser: (raw: string | undefined): string => {
            const next = raw ?? '';
            // rc-input-number đọc lại cùng một chuỗi nhiều lần (khi rời ô, khi value đổi).
            if (next === text) { paste = null; return parsed; }

            const { head, tail } = paste ?? diff(text, next);
            paste = null;
            const inserted = Math.max(0, next.length - head - tail);
            // Đã đọc `150.000` là 150 nghìn thì xoá bớt một số vẫn là dấu ngăn nghìn, không
            // được đổi nghĩa thành 150 phẩy 00.
            if (inserted === 0 && readGroup) {
                origins = origins.map((o, i) =>
                    o === 'raw' && /[.,]/.test(text[i]) ? (text[i] === readGroup ? 'group' : 'decimal') : o);
            }
            origins = [
                ...origins.slice(0, head),
                ...Array<Origin>(inserted).fill('raw'),
                ...origins.slice(origins.length - tail),
            ].slice(0, next.length);
            text = next;

            const meaningful = [...text]
                .map((c, i) => (origins[i] === 'group' || /[\s$]/.test(c) ? '' : origins[i] === 'decimal' ? '.' : c))
                .join('');
            openDecimal = /\.(\d*0)?$/.test(meaningful);
            if (typedSeparator()) {
                const read = readShape(meaningful);
                parsed = read.value;
                readGroup = read.group;
            } else {
                parsed = /^\d+(\.\d{0,2})?$/.test(meaningful) ? meaningful.replace(/\.$/, '') : '';
                readGroup = '';
            }
            return parsed;
        },
        formatter: (value: string | number | undefined, info: { userTyping: boolean; input: string }): string => {
            // Đang gõ dở (có dấu tự gõ, chưa đọc được, hoặc phần lẻ đang là "." / ".0")
            // thì không đụng vào chữ của người dùng: định dạng lại sẽ nuốt mất ".0".
            if (info.userTyping && info.input === text && text
                && (typedSeparator() || parsed === '' || openDecimal)) return text;
            text = formatMoneyInput(value);
            origins = originsOf(text);
            parsed = String(value ?? '');
            readGroup = '';
            return text;
        },
        // Dán đè lên một đoạn giống nội dung cũ thì so chuỗi không biết đoạn nào mới → ghi
        // lại đúng vùng đang chọn.
        onPaste: (e: { currentTarget: { selectionStart: number | null; selectionEnd: number | null } }) => {
            const { selectionStart, selectionEnd } = e.currentTarget;
            if (selectionStart === null || selectionEnd === null) return;
            paste = { head: selectionStart, tail: Math.max(0, text.length - selectionEnd) };
        },
    };
};
