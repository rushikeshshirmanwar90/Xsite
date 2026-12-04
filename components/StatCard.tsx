import { Ionicons } from '@expo/vector-icons';
import React from 'react';
import { StyleProp, StyleSheet, Text, View, ViewStyle } from 'react-native';
import { Colors, themed } from '@/constants/theme';

interface StatCardProps {
    icon: React.ComponentProps<typeof Ionicons>['name'];
    color: string;
    value: number | string;
    label: string;
    style?: StyleProp<ViewStyle>;
}

const StatCard: React.FC<StatCardProps> = ({ icon, color, value, label, style }) => {
    return (
        <View style={[styles.card, style]}>
            <View style={[styles.iconCircle, { backgroundColor: `${color}1A` }]}>
                <Ionicons name={icon} size={16} color={color} />
            </View>
            <View style={styles.textBlock}>
                <Text style={styles.value} numberOfLines={1}>{value}</Text>
                <Text style={styles.label} numberOfLines={1}>{label}</Text>
            </View>
        </View>
    );
};

export default StatCard;

const styles = themed(() => (StyleSheet.create({
    card: {
        flexDirection: 'row',
        alignItems: 'center',
        backgroundColor: Colors.surface,
        borderRadius: 16,
        paddingVertical: 10,
        paddingHorizontal: 12,
        gap: 10,
        minWidth: 140,
        shadowColor: '#1E293B',
        shadowOffset: { width: 0, height: 6 },
        shadowOpacity: 0.12,
        shadowRadius: 14,
        elevation: 6,
        borderWidth: 1,
        borderColor: Colors.borderLight,
    },
    iconCircle: {
        width: 32,
        height: 32,
        borderRadius: 10,
        alignItems: 'center',
        justifyContent: 'center',
    },
    textBlock: {
        flexShrink: 1,
    },
    value: {
        fontSize: 16,
        fontWeight: '700',
        color: Colors.textPrimary,
        letterSpacing: -0.3,
    },
    label: {
        fontSize: 11,
        fontWeight: '600',
        color: Colors.textTertiary,
        textTransform: 'uppercase',
        letterSpacing: 0.3,
    },
})));
