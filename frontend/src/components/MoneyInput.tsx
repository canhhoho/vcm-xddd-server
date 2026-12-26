import React, { useState } from 'react';
import { InputNumber } from 'antd';
import type { InputNumberProps } from 'antd';
import { createMoneyFormat } from '../utils/money';

type MoneyInputProps = Omit<InputNumberProps<string | number>, 'formatter' | 'parser' | 'onPaste'>;

/**
 * Ô nhập tiền: nhận cả `1.500.000` lẫn `1,500,000`. Chữ không đọc được thành ô TRỐNG, nên
 * Form.Item bọc ngoài phải có luật `required`. Xem utils/money.ts.
 */
export const MoneyInput: React.FC<MoneyInputProps> = ({ style, ...props }) => {
    const [format] = useState(createMoneyFormat);
    return (
        <InputNumber<string | number>
            min={0}
            {...props}
            style={{ width: '100%', ...style }}
            {...format}
        />
    );
};
