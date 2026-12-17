import { Colors, themed } from '@/constants/theme';
import { moneyText, shortDate, type PayeeRow } from '@/utils/payments';
import React from 'react';
import { StyleSheet, Text, View } from 'react-native';

interface Props {
    payee: PayeeRow;
}

/** One vendor or contractor: what is due, what is overdue, what was paid. Read only here; accounts and Pay come in group G. */
const PayeeListRow: React.FC<Props> = ({ payee }) => {
    const { due, paid, advance, awaitingApproval } = payee.balance;
    return (
        <View style={styles.row} accessible accessibilityLabel={`${payee.name}, due ${moneyText(due)}`}>
            <View style={styles.top}>
                <Text style={styles.name} numberOfLines={1}>{payee.name}</Text>
                <Text style={[styles.due, due === 0 && { color: Colors.successText }]}>{due > 0 ? moneyText(due) : 'Settled'}</Text>
            </View>
            <View style={styles.top}>
                <Text style={styles.meta} numberOfLines={1}>
                    {[`Paid ${moneyText(paid) || '₹0'}`, advance > 0 ? `Advance ${moneyText(advance)}` : '', awaitingApproval > 0 ? `Waiting for approval ${moneyText(awaitingApproval)}` : ''].filter(Boolean).join(' | ')}
                </Text>
            </View>
            {(payee.overdue > 0 || (due > 0 && payee.nextDue)) && (
                <Text style={[styles.meta, payee.overdue > 0 && { color: Colors.errorText, fontWeight: '700' }]}>
                    {payee.overdue > 0 ? `Overdue ${moneyText(payee.overdue)}` : ''}
                    {payee.overdue > 0 && payee.nextDue ? ' | ' : ''}
                    {payee.nextDue ? `Pay by ${shortDate(payee.nextDue)}` : ''}
                </Text>
            )}
        </View>
    );
};

const styles = themed(() => StyleSheet.create({
    row: { backgroundColor: Colors.surface, borderRadius: 12, borderWidth: 1, borderColor: Colors.border, paddingVertical: 12, paddingHorizontal: 14, marginBottom: 8, gap: 4 },
    top: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
    name: { flex: 1, fontSize: 15, fontWeight: '700', color: Colors.textPrimary },
    due: { fontSize: 15, fontWeight: '700', color: Colors.textPrimary },
    meta: { flexShrink: 1, fontSize: 12, color: Colors.textSecondary },
}));

export default PayeeListRow;
