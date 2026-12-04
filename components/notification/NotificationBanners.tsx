import { Ionicons } from '@expo/vector-icons';
import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Colors, themed } from '@/constants/theme';

interface NotificationBannersProps {
    hasNotifications: boolean;
    pendingApprovals: number;
}

const NotificationBanners: React.FC<NotificationBannersProps> = ({
    hasNotifications,
    pendingApprovals
}) => {
    return (
        <>
            {/* Instructions */}
            {hasNotifications && (
                <View style={styles.instructionBanner}>
                    <Ionicons name="information-circle-outline" size={16} color={Colors.textSecondary} />
                    <Text style={styles.instructionText}>
                        Tap to read • Swipe left to delete • Use action buttons for approvals
                    </Text>
                </View>
            )}

            {/* Pending Approvals Alert */}
            {pendingApprovals > 0 && (
                <View style={styles.approvalAlert}>
                    <Ionicons name="alert-circle" size={20} color={Colors.warningText} />
                    <Text style={styles.approvalAlertText}>
                        {pendingApprovals} request{pendingApprovals > 1 ? 's' : ''} pending your approval
                    </Text>
                </View>
            )}
        </>
    );
};

const styles = themed(() => (StyleSheet.create({
    instructionBanner: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: 16,
        paddingVertical: 8,
        backgroundColor: Colors.background,
        borderBottomWidth: 1,
        borderBottomColor: Colors.borderLight,
    },
    instructionText: {
        fontSize: 12,
        color: Colors.textSecondary,
        marginLeft: 6,
    },
    approvalAlert: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: 16,
        paddingVertical: 12,
        backgroundColor: Colors.warningBorder,
        borderBottomWidth: 1,
        borderBottomColor: Colors.warning,
    },
    approvalAlertText: {
        fontSize: 14,
        color: Colors.orangeText,
        marginLeft: 8,
        fontWeight: '500',
    },
})));

export default NotificationBanners;