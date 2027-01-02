import React from 'react';
import { Tabs } from 'antd';
import { ShopOutlined, HomeOutlined } from '@ant-design/icons';
import { useTranslation } from 'react-i18next';
import { usePermissions } from '../hooks/usePermissions';
import { VcmTabLabel } from '../components/VcmTabLabel';
import ProspectList from './ProspectList';
import './Business.css';

const Business: React.FC = () => {
    const { t } = useTranslation();
    const { permissions, isAdmin } = usePermissions();

    const hasAccess = isAdmin || permissions.business !== 'NO_ACCESS';

    if (!hasAccess) {
        return (
            <div style={{ padding: '20px', textAlign: 'center' }}>
                <h2>{t('business.noAccess')}</h2>
                <p>{t('business.noAccessDesc')}</p>
            </div>
        );
    }

    const tabItems = [
        {
            key: 'b2b',
            label: <VcmTabLabel icon={<ShopOutlined />} text={t('business.tabB2B')} />,
            children: <ProspectList prospectType="B2B" />,
        },
        {
            key: 'b2c',
            label: <VcmTabLabel icon={<HomeOutlined />} text={t('business.tabB2C')} />,
            children: <ProspectList prospectType="B2C" />,
        },
    ];

    return (
        <div className="vcm-page-container">
            <Tabs
                defaultActiveKey="b2b"
                items={tabItems}
                className="vcm-tabs"
            />
        </div>
    );
};

export default Business;
