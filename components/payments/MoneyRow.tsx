import { Colors, themed } from '@/constants/theme';
import { rawText, Text } from '@/i18n/native';
import React from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

interface Props {
    title: React.ReactNode;
    /** Plain English: a nested element would not be translated */
    meta: string;
    /** A site's name, shown after the detail as it was typed */
    place?: string;
    amount: string;
    /** late: the date has passed; quiet: nothing to pay, or a payment that was reversed */
    tone?: 'late' | 'quiet';
    struck?: boolean;
    onPress?: () => void;
    /** A small link under the row */
    action?: { label: string; onPress: () => void };
    accessibilityLabel: string;
    /** Where the row stands in its list: the ends are rounded, a line runs between rows */
    first: boolean;
    last: boolean;
}

/** One line of the Payments lists: who or what, one detail, and the amount */
const MoneyRow: React.FC<Props> = ({ title, meta, place, amount, tone, struck, onPress, action, accessibilityLabel, first, last }) => (
    <View style={[styles.cell, first && styles.first, last && styles.last]}>
        <Pressable
            style={({ pressed }) => [styles.row, !first && styles.line, !!action && styles.withAction, pressed && styles.pressed]}
            onPress={onPress}
            disabled={!onPress}
            accessibilityRole={onPress ? 'button' : undefined}
            accessibilityLabel={accessibilityLabel}
        >
            <View style={styles.words}>
                <Text style={styles.title} numberOfLines={2}>{title}</Text>
                <Text style={[styles.meta, tone === 'late' && styles.late]} numberOfLines={2}><Text>{meta}</Text>{!!place && ' · '}{!!place && rawText(place)}</Text>
            </View>
            <Text style={[styles.amount, tone === 'quiet' && styles.quiet, struck && styles.struck]}>{amount}</Text>
        </Pressable>
        {action && (
            <Pressable style={({ pressed }) => [styles.action, pressed && styles.pressed]} onPress={action.onPress} accessibilityRole="button">
                <Text style={styles.actionText}>{action.label}</Text>
            </Pressable>
        )}
    </View>
);

const styles = themed(() => StyleSheet.create({
    cell: { paddingHorizontal: 16, backgroundColor: Colors.surface },
    first: { borderTopLeftRadius: 16, borderTopRightRadius: 16 },
    last: { borderBottomLeftRadius: 16, borderBottomRightRadius: 16 },
    row: { flexDirection: 'row', alignItems: 'center', gap: 16, minHeight: 68, paddingVertical: 14 },
    line: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: Colors.border },
    withAction: { paddingBottom: 0 },
    pressed: { opacity: 0.5 },
    words: { flex: 1, gap: 3 },
    title: { fontSize: 16, fontWeight: '600', color: Colors.textPrimary },
    meta: { fontSize: 14, lineHeight: 19, color: Colors.textSecondary },
    late: { color: Colors.errorText },
    amount: { fontSize: 16, fontWeight: '700', color: Colors.textPrimary },
    quiet: { fontWeight: '500', color: Colors.textSecondary },
    struck: { textDecorationLine: 'line-through' },
    action: { alignSelf: 'flex-start', minHeight: 44, justifyContent: 'center', paddingRight: 16 },
    actionText: { fontSize: 14, fontWeight: '600', color: Colors.primaryText },
}));

export default MoneyRow;
