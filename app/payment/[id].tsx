import ReversePaymentModal from '@/components/payments/ReversePaymentModal';
import { Colors, themed } from '@/constants/theme';
import { getClientId } from '@/functions/clientId';
import { fetchPayment, reversePayment } from '@/functions/payments';
import { isAdmin, useUser } from '@/hooks/useUser';
import { serverMessage } from '@/utils/serverMessage';
import {
    allocationLine,
    canReverse,
    methodLabel,
    moneyText,
    newRequestId,
    paidByLine,
    PaymentRow,
    reverseBody,
    shortDate,
} from '@/utils/payments';
import { Ionicons } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import React, { useEffect, useRef, useState } from 'react';
import { rawText, Text, tr } from '@/i18n/native';
import { ActivityIndicator, Image, Pressable, ScrollView, StyleSheet, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

// One payment (payments plan, Step 13): amount, date, method, who paid, who recorded it, the bills
// it covered and the photo. The owner or an admin can reverse it here, with a reason.

const Line = ({ label, value }: { label: string; value?: string | null }) =>
    value ? (
        <View style={styles.line}>
            <Text style={styles.lineLabel}>{label}</Text>
            <Text style={styles.lineValue}>{value}</Text>
        </View>
    ) : null;

export default function PaymentDetailScreen() {
    const router = useRouter();
    const { id } = useLocalSearchParams<{ id: string }>();
    const { user } = useUser();
    const [payment, setPayment] = useState<PaymentRow | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [loading, setLoading] = useState(true);
    const [attempt, setAttempt] = useState(0);
    const [askReverse, setAskReverse] = useState(false);
    const [busy, setBusy] = useState(false);
    const [reverseError, setReverseError] = useState<string | null>(null);
    // One request id for one try: sending it again after a lost answer reverses only once
    const requestId = useRef<string | null>(null);

    useEffect(() => {
        let stale = false;
        fetchPayment(String(id))
            .then((p) => !stale && (setPayment(p), setError(null)))
            .catch((e) => !stale && setError(serverMessage(e, 'Could not load this payment.')))
            .finally(() => !stale && setLoading(false));
        return () => {
            stale = true;
        };
    }, [id, attempt]);

    const confirmReverse = async (reason: string) => {
        if (!payment) return;
        setBusy(true);
        setReverseError(null);
        try {
            const clientId = await getClientId();
            if (!clientId) throw new Error('Missing company information.');
            requestId.current = requestId.current ?? newRequestId('reverse');
            const body = reverseBody(clientId, reason, requestId.current);
            if (!body) {
                setReverseError('Say why you are reversing it.');
                return;
            }
            await reversePayment(payment.id, body);
            requestId.current = null;
            setAskReverse(false);
            setAttempt((n) => n + 1);
        } catch (e) {
            // A 4xx saved nothing, so the next try is a new request; anything else may have been saved
            const status = (e as { response?: { status?: number } })?.response?.status;
            if (status && status >= 400 && status < 500 && status !== 409) requestId.current = null;
            setReverseError(serverMessage(e, 'Could not reverse the payment. Check the list before trying again.'));
        } finally {
            setBusy(false);
        }
    };

    return (
        <SafeAreaView style={styles.container} edges={['top', 'left', 'right']}>
            <View style={styles.topBar}>
                <Pressable onPress={() => router.back()} style={styles.backButton} accessibilityRole="button" accessibilityLabel={tr("Back")}>
                    <Ionicons name="chevron-back" size={24} color={Colors.textPrimary} />
                </Pressable>
                <Text style={styles.topTitle} accessibilityRole="header">Payment</Text>
            </View>

            {loading && !payment && (
                <View style={styles.centered}>
                    <ActivityIndicator size="large" color={Colors.primaryText} />
                </View>
            )}

            {!loading && error && (
                <View style={styles.centered}>
                    <Ionicons name="alert-circle-outline" size={26} color={Colors.errorText} />
                    <Text style={styles.body}>{error}</Text>
                    <TouchableOpacity onPress={() => { setLoading(true); setError(null); setAttempt((n) => n + 1); }} accessibilityRole="button" accessibilityLabel={tr("Try again")}>
                        <Text style={styles.link}>Try again</Text>
                    </TouchableOpacity>
                </View>
            )}

            {!error && payment && (
                <ScrollView contentContainerStyle={styles.content}>
                    {(payment.reversed || payment.isReversal) && (
                        <View style={styles.banner}>
                            <Ionicons name="return-down-back-outline" size={18} color={Colors.errorText} />
                            <Text style={styles.bannerText}>
                                {payment.isReversal ? 'This entry reverses an earlier payment.' : 'This payment was reversed. The bills it paid are due again.'}
                                {payment.reason ? ` Reason: ${payment.reason}` : ''}
                            </Text>
                        </View>
                    )}

                    <View style={styles.card}>
                        <Text style={styles.payee}>{rawText(payment.payee.name)}</Text>
                        <Text style={[styles.amount, (payment.reversed || payment.isReversal) && styles.struck]}>
                            {payment.isReversal ? '-' : ''}{moneyText(payment.amount)}
                        </Text>
                        {payment.partial && <Text style={styles.note}>You see only the part paid on your sites.</Text>}
                        <Line label="Date" value={shortDate(payment.date, true)} />
                        <Line label="Method" value={methodLabel(payment.method)} />
                        <Line label="Reference" value={payment.reference} />
                        <Line label="Paid" value={paidByLine(payment)} />
                        <Line label="Recorded by" value={payment.recordedBy?.name} />
                        <Line label="Note" value={payment.note} />
                        {!!payment.advance && payment.advance > 0 && <Line label="Kept ahead" value={`${moneyText(payment.advance)} for the next bill`} />}
                    </View>

                    {payment.allocations.length > 0 && (
                        <View style={styles.card}>
                            <Text style={styles.section}>BILLS IT COVERED</Text>
                            {payment.allocations.map((a) => (
                                <Text key={`${a.billId}`} style={styles.alloc}>{allocationLine(a)}</Text>
                            ))}
                        </View>
                    )}

                    {!!payment.proof && (
                        <View style={styles.card}>
                            <Text style={styles.section}>PHOTO</Text>
                            <Image source={{ uri: payment.proof }} style={styles.photo} resizeMode="contain" accessibilityLabel={tr("Payment photo")} />
                        </View>
                    )}

                    {canReverse(payment, isAdmin(user)) && (
                        <TouchableOpacity
                            style={styles.reverseButton}
                            onPress={() => { setReverseError(null); setAskReverse(true); }}
                            accessibilityRole="button"
                            accessibilityLabel={tr("Reverse this payment")}
                        >
                            <Ionicons name="return-down-back-outline" size={18} color={Colors.errorText} />
                            <Text style={styles.reverseText}>Reverse this payment</Text>
                        </TouchableOpacity>
                    )}
                </ScrollView>
            )}

            <ReversePaymentModal
                visible={askReverse}
                amountText={moneyText(payment?.amount)}
                payeeName={payment?.payee.name ?? ''}
                busy={busy}
                error={reverseError}
                onCancel={() => setAskReverse(false)}
                onConfirm={confirmReverse}
            />
        </SafeAreaView>
    );
}

const styles = themed(() => StyleSheet.create({
    container: { flex: 1, backgroundColor: Colors.background },
    topBar: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 8, paddingVertical: 6 },
    backButton: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
    topTitle: { fontSize: 20, fontWeight: '700', color: Colors.textPrimary },
    content: { padding: 16, gap: 12, paddingBottom: 40 },
    centered: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 32, gap: 10 },
    body: { fontSize: 14, color: Colors.textSecondary, textAlign: 'center' },
    link: { fontSize: 14, fontWeight: '700', color: Colors.primaryText },
    banner: { flexDirection: 'row', gap: 8, alignItems: 'flex-start', backgroundColor: Colors.surface, borderWidth: 1, borderColor: Colors.errorText, borderRadius: 12, padding: 12 },
    bannerText: { flex: 1, fontSize: 13, color: Colors.errorText, lineHeight: 18 },
    card: { backgroundColor: Colors.surface, borderRadius: 14, borderWidth: 1, borderColor: Colors.border, padding: 16, gap: 8 },
    payee: { fontSize: 16, fontWeight: '700', color: Colors.textPrimary },
    amount: { fontSize: 30, fontWeight: '800', color: Colors.textPrimary },
    struck: { textDecorationLine: 'line-through', color: Colors.textTertiary },
    note: { fontSize: 12, color: Colors.textSecondary },
    line: { flexDirection: 'row', justifyContent: 'space-between', gap: 12 },
    lineLabel: { fontSize: 13, color: Colors.textSecondary },
    lineValue: { flexShrink: 1, fontSize: 13, fontWeight: '600', color: Colors.textPrimary, textAlign: 'right' },
    section: { fontSize: 12, fontWeight: '700', letterSpacing: 0.5, color: Colors.textSecondary },
    alloc: { fontSize: 13, color: Colors.textPrimary },
    photo: { width: '100%', height: 240, borderRadius: 10, backgroundColor: Colors.background },
    reverseButton: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, borderWidth: 1, borderColor: Colors.errorText, borderRadius: 12, paddingVertical: 12 },
    reverseText: { fontSize: 14, fontWeight: '700', color: Colors.errorText },
}));
