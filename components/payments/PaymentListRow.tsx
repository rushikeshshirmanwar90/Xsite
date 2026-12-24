import { Colors, themed } from '@/constants/theme';
import { moneyText, paymentLine, type PaymentRow } from '@/utils/payments';
import { Ionicons } from '@expo/vector-icons';
import React from 'react';
import { rawText, Text, tr } from '@/i18n/native';
import { StyleSheet, TouchableOpacity, View } from 'react-native';

interface Props {
    payment: PaymentRow;
    onPress: () => void;
}

/** One payment in the Paid list: who, how much, how and when. A reversed payment is struck through. */
const PaymentListRow: React.FC<Props> = ({ payment, onPress }) => {
    const struck = payment.reversed || payment.isReversal;
    return (
        <TouchableOpacity
            style={styles.row}
            onPress={onPress}
            activeOpacity={0.7}
            accessibilityRole="button"
            accessibilityLabel={tr(`${payment.payee.name}, ${moneyText(payment.amount)}, open payment`)}
        >
            <View style={styles.main}>
                <Text style={styles.name} numberOfLines={1}>{rawText(payment.payee.name)}</Text>
                <Text style={styles.meta} numberOfLines={1}>{paymentLine(payment)}</Text>
            </View>
            <Text style={[styles.amount, struck && styles.struck, payment.isReversal && { color: Colors.errorText }]}>
                {payment.isReversal ? '-' : ''}{moneyText(payment.amount)}
            </Text>
            <Ionicons name="chevron-forward" size={16} color={Colors.textTertiary} />
        </TouchableOpacity>
    );
};

const styles = themed(() => StyleSheet.create({
    row: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: Colors.surface, borderRadius: 12, borderWidth: 1, borderColor: Colors.border, paddingVertical: 12, paddingHorizontal: 14, marginBottom: 8 },
    main: { flex: 1, gap: 2 },
    name: { fontSize: 15, fontWeight: '700', color: Colors.textPrimary },
    meta: { fontSize: 12, color: Colors.textSecondary },
    amount: { fontSize: 15, fontWeight: '700', color: Colors.textPrimary },
    struck: { textDecorationLine: 'line-through', color: Colors.textTertiary },
}));

export default PaymentListRow;
