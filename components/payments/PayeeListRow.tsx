import { Colors, themed } from '@/constants/theme';
import { rawText, Text, tr } from '@/i18n/native';
import { moneyText, shortDate, type PayeeRow } from '@/utils/payments';
import { Ionicons } from '@expo/vector-icons';
import React from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

interface Props {
    payee: PayeeRow;
    onPress: () => void;
}

/** One vendor or contractor: who, how much is due and by when. Opens the account. */
const PayeeListRow: React.FC<Props> = ({ payee, onPress }) => {
    const { due, paid, advance, awaitingApproval } = payee.balance;
    const contractor = payee.type === 'contractor';
    const late = payee.overdue > 0;
    return (
        <Pressable
            style={({ pressed }) => [styles.row, pressed && styles.pressed]}
            onPress={onPress}
            accessibilityRole="button"
            accessibilityLabel={tr(`${payee.name}, due ${moneyText(due)}, open account`)}
        >
            <View style={styles.icon}>
                <Ionicons name={contractor ? 'person-outline' : 'cube-outline'} size={20} color={Colors.primaryText} />
            </View>
            <View style={styles.words}>
                <Text style={styles.name} numberOfLines={2}>{rawText(payee.name)}</Text>
                <Text style={styles.meta}>{contractor ? `Contractor · Paid ${moneyText(paid) || '₹0'}` : `Vendor · Paid ${moneyText(paid) || '₹0'}`}</Text>
                {late && payee.overdue < due && <Text style={[styles.meta, styles.late]}>Overdue {moneyText(payee.overdue)}</Text>}
                {due > 0 && !!payee.nextDue && <Text style={[styles.meta, late && styles.late]}>Pay by {shortDate(payee.nextDue)}</Text>}
                {advance > 0 && <Text style={styles.meta}>Advance {moneyText(advance)}</Text>}
                {awaitingApproval > 0 && <Text style={styles.meta}>Waiting for approval {moneyText(awaitingApproval)}</Text>}
            </View>
            <Text style={[styles.due, late && styles.lateAmount, due <= 0 && styles.settled]}>{due > 0 ? moneyText(due) : 'Settled'}</Text>
            <Ionicons name="chevron-forward" size={16} color={Colors.textTertiary} />
        </Pressable>
    );
};

const styles = themed(() => StyleSheet.create({
    row: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 68, padding: 14, marginBottom: 8, borderRadius: 14, borderWidth: 1, borderColor: Colors.border, backgroundColor: Colors.surface },
    pressed: { opacity: 0.6 },
    icon: { width: 40, height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: Colors.primaryLight },
    words: { flex: 1, gap: 2 },
    name: { fontSize: 16, fontWeight: '700', color: Colors.textPrimary },
    meta: { fontSize: 13, lineHeight: 18, color: Colors.textSecondary },
    late: { fontWeight: '700', color: Colors.errorText },
    due: { fontSize: 16, fontWeight: '800', color: Colors.textPrimary },
    lateAmount: { color: Colors.errorText },
    settled: { fontSize: 14, color: Colors.successText },
}));

export default PayeeListRow;
