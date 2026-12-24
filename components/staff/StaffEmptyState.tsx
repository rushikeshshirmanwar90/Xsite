// components/StaffEmptyState.tsx
import { Colors, themed } from '@/constants/theme';
import { Ionicons } from '@expo/vector-icons';
import React from 'react';
import { Text } from '@/i18n/native';
import { StyleSheet, TouchableOpacity, View } from 'react-native';


interface StaffEmptyStateProps {
    hasSearchQuery: boolean;
    onAddPress?: () => void;
}

const StaffEmptyState: React.FC<StaffEmptyStateProps> = ({ hasSearchQuery, onAddPress }) => {
    return (
        <View style={styles.emptyState}>
            <View style={styles.iconBadge}>
                <Ionicons name={hasSearchQuery ? 'search' : 'people-outline'} size={30} color={Colors.primaryText} />
            </View>
            <Text style={styles.title}>
                {hasSearchQuery ? 'Not on your team' : 'No staff yet'}
            </Text>
            <Text style={styles.body}>
                {hasSearchQuery
                    ? 'Search all registered staff to find and add them.'
                    : 'Add the people who work on your sites so you can assign them to projects.'}
            </Text>
            {onAddPress && (
                <TouchableOpacity
                    style={styles.button}
                    onPress={onAddPress}
                    activeOpacity={0.8}
                    accessibilityRole="button"
                >
                    <Ionicons name="person-add-outline" size={18} color={Colors.onPrimary} />
                    <Text style={styles.buttonText}>{hasSearchQuery ? 'Search all staff' : 'Add staff'}</Text>
                </TouchableOpacity>
            )}
        </View>
    );
};

const styles = themed(() => (StyleSheet.create({
    emptyState: {
        alignItems: 'center',
        paddingTop: 42,
        paddingBottom: 26,
        paddingHorizontal: 26,
    },
    iconBadge: {
        width: 64,
        height: 64,
        borderRadius: 20,
        backgroundColor: Colors.primaryLight,
        alignItems: 'center',
        justifyContent: 'center',
        marginBottom: 16,
    },
    title: {
        fontSize: 19,
        fontWeight: '700',
        color: Colors.textPrimary,
        letterSpacing: -0.2,
        textAlign: 'center',
    },
    body: {
        fontSize: 15,
        lineHeight: 21,
        color: Colors.textSecondary,
        textAlign: 'center',
        marginTop: 6,
        maxWidth: 300,
    },
    button: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
        marginTop: 20,
        backgroundColor: Colors.primary,
        paddingHorizontal: 22,
        minHeight: 48,
        borderRadius: 24,
    },
    buttonText: {
        color: Colors.onPrimary,
        fontWeight: '700',
        fontSize: 15,
    },
})));

export default StaffEmptyState;
