import { Ionicons } from '@expo/vector-icons';
import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { Colors, themed } from '@/constants/theme';

const EmptyState: React.FC = () => {
    return (
        <View style={styles.emptyState}>
            <Ionicons name="notifications-outline" size={48} color={Colors.textTertiary} />
            <Text style={styles.emptyTitle}>No notifications</Text>
            <Text style={styles.emptyMessage}>
                You&apos;re all caught up! Check back later for updates.
            </Text>
        </View>
    );
};

const styles = themed(() => (StyleSheet.create({
    emptyState: {
        alignItems: 'center',
        justifyContent: 'center',
        paddingVertical: 80,
        paddingHorizontal: 32,
        flex: 1,
    },
    emptyTitle: {
        fontSize: 19,
        fontWeight: '600',
        color: Colors.textPrimary,
        marginTop: 16,
        marginBottom: 8,
    },
    emptyMessage: {
        fontSize: 14,
        color: Colors.textSecondary,
        textAlign: 'center',
        lineHeight: 20,
    },
})));

export default EmptyState;