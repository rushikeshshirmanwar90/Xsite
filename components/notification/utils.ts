import { Colors } from '@/constants/theme';
// Utility functions for notifications
export const getTimeAgo = (timestamp: string): string => {
    const now = new Date();
    const notificationTime = new Date(timestamp);
    const diffInHours = Math.floor((now.getTime() - notificationTime.getTime()) / (1000 * 3600));

    if (diffInHours < 1) return 'Just now';
    if (diffInHours < 24) return `${diffInHours}h ago`;

    const diffInDays = Math.floor(diffInHours / 24);
    if (diffInDays < 7) return `${diffInDays}d ago`;

    return notificationTime.toLocaleDateString('en-IN');
};

export const formatCurrency = (amount: number): string => {
    return `₹${amount.toLocaleString('en-IN')}`;
};

export const getNotificationIcon = (type: string, approvalStatus?: string) => {
    if (type === 'permission_request' || type === 'material_request') {
        switch (approvalStatus) {
            case 'approved': return { icon: 'checkmark-circle', color: Colors.successText };
            case 'rejected': return { icon: 'close-circle', color: Colors.errorText };
            case 'imported': return { icon: 'cube', color: Colors.primaryText };
            default: return { icon: 'time-outline', color: Colors.warningText };
        }
    }

    switch (type) {
        case 'work_update': return { icon: 'checkmark-circle', color: Colors.successText };
        case 'work_remaining': return { icon: 'time', color: Colors.warningText };
        case 'site_engineer': return { icon: 'person', color: Colors.primaryText };
        case 'material_alert': return { icon: 'cube', color: Colors.primaryText };
        case 'material_request': return { icon: 'cube-outline', color: Colors.warningText };
        case 'safety_alert': return { icon: 'shield-checkmark', color: Colors.errorText };
        case 'delay_warning': return { icon: 'warning', color: Colors.errorText };
        default: return { icon: 'information-circle', color: Colors.textSecondary };
    }
};