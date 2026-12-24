import { Colors, themed } from '@/constants/theme';
import { moneyText, paymentLine, type PaymentRow } from '@/utils/payments';
import { Ionicons } from '@expo/vector-icons';
import React from 'react';
import { rawText, Text, tr } from '@/i18n/native';
import { Pressable, StyleSheet, View } from 'react-native';

interface Props {
    payment: PaymentRow;
    onPress: () => void;
}

/** One payment in the Paid list: who, how much, how and when. A reversed payment is struck through. */
const PaymentListRow: React.FC<Props> = ({ payment, onPress }) => {
    const struck = payment.reversed || payment.isReversal;
    return (
        <Pressable
            style={({ pressed }) => [styles.row, pressed && { opacity: 0.6 }]}
            onPress={onPress}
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
        </Pressable>
    );
};

const styles = themed(() => StyleSheet.create({
    row: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: Colors.surface, minHeight: 64, borderRadius: 14, borderWidth: 1, borderColor: Colors.border, padding: 14, marginBottom: 8 },
    main: { flex: 1, gap: 2 },
    name: { fontSize: 16, fontWeight: '700', color: Colors.textPrimary },
    meta: { fontSize: 13, color: Colors.textSecondary },
    amount: { fontSize: 16, fontWeight: '800', color: Colors.textPrimary },
    struck: { textDecorationLine: 'line-through', color: Colors.textTertiary },
}));

export default PaymentListRow;
