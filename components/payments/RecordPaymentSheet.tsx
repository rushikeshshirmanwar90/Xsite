import PaidByPicker from '@/components/partnership/PaidByPicker';
import { Colors, themed } from '@/constants/theme';
import type { PaidBy } from '@/functions/partnership';
import { invalidateProjectPartnership, useProjectPartnership } from '@/hooks/useProjectPartnership';
import { METHODS, moneyText, newRequestId } from '@/utils/payments';
import {
    keepRequestId,
    parseRupees,
    settlePreview,
    todayYmd,
    validateSheet,
    type SettleBill,
    type SheetInput,
} from '@/utils/recordPayment';
import { PAYMENT_UNKNOWN_MESSAGE } from '@/utils/serverMessage';
import { Ionicons } from '@expo/vector-icons';
import React, { useRef, useState } from 'react';
import { Alert, rawText, Text, TextInput, tr } from '@/i18n/native';
import {
    ActivityIndicator,
    KeyboardAvoidingView,
    Modal,
    Platform,
    Pressable,
    ScrollView,
    StyleSheet,
    TouchableOpacity,
    View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

// The one "Record payment" sheet (payments plan, Step 15), for a material, a shop and a contractor.
// It asks the same things everywhere: amount, how, when, reference, note, and who paid on a
// partnership site. It shows which bills the money settles (oldest first). The request id is made
// when the sheet opens and kept on a retry, so a double tap or a lost answer saves one payment.
// Each place gives it a `submit` that sends the payment through the route that place already uses
// (those routes also keep the old paid amounts that older apps read).

export type SheetResult =
    | { ok: true; message?: string; warnings?: string[] }
    | { ok: false; message: string; status?: number };

export interface RecordPaymentSheetProps {
    visible: boolean;
    /** Who is paid: "Shree Traders", "Ramesh K" */
    payeeName: string;
    /** Under the name: "Cement, Site A" */
    subtitle?: string;
    /** paise owed on what this payment covers: the amount can't be more */
    duePaise: number;
    /** The bills this payment settles, to show the oldest-first split. Left out: no split is shown */
    bills?: SettleBill[];
    /** A partnership site: asks who paid */
    projectId?: string;
    initialMethod?: string;
    /** Words after the amount at the top; "owed" when left out */
    dueWords?: string;
    /** A first choice that decides the rest of the sheet, such as work or advance */
    top?: React.ReactNode;
    /** A contractor's payment type, and the like: shown above the reference */
    extra?: React.ReactNode;
    /** The amount to start with (paise): the whole due when left out, empty when 0 */
    initialAmountPaise?: number;
    /** A contractor's advance may be more than the due */
    allowAboveDue?: boolean;
    /** Ask when the rest will be paid, while something stays due after this payment */
    askNextDate?: boolean;
    /** Returns a warning to confirm ("Proceed anyway?") before the payment is sent, or null */
    confirmFirst?: (input: SheetInput) => string | null;
    /** Sends the payment. Never throws: it answers with the result */
    submit: (input: SheetInput) => Promise<SheetResult>;
    onClose: () => void;
    /** After a saved payment, with the server's message */
    onSaved: (result: { message?: string; warnings: string[] }) => void;
    /** After a refused or unanswered try: the amounts on the screen may have changed */
    onRefresh?: () => void;
}

const RecordPaymentSheet: React.FC<RecordPaymentSheetProps> = (props) => (props.visible ? <Sheet {...props} /> : null);

const Sheet: React.FC<RecordPaymentSheetProps> = ({
    payeeName, subtitle, duePaise, bills, projectId, initialMethod, initialAmountPaise, dueWords = 'owed', top, extra, allowAboveDue, askNextDate, confirmFirst, submit, onClose, onSaved, onRefresh,
}) => {
    const insets = useSafeAreaInsets();
    const partnershipInfo = useProjectPartnership(projectId);
    const partnership = partnershipInfo.activePartnership;
    const dueRupees = duePaise / 100;

    const startText = () => {
        if (initialAmountPaise === 0) return '';
        const start = initialAmountPaise === undefined ? dueRupees : initialAmountPaise / 100;
        return String(Number.isInteger(start) ? start : start.toFixed(2));
    };
    const [amountText, setAmountText] = useState(startText);
    // The choice in `top` can change the amount to start with
    const [startedWith, setStartedWith] = useState(initialAmountPaise);
    if (startedWith !== initialAmountPaise) {
        setStartedWith(initialAmountPaise);
        setAmountText(startText());
    }
    const [method, setMethod] = useState<string | null>(initialMethod ?? null);
    const [dateText, setDateText] = useState(todayYmd());
    const [reference, setReference] = useState('');
    const [note, setNote] = useState('');
    const [paidByChoice, setPaidByChoice] = useState<PaidBy | null>(null);
    const [nextDateText, setNextDateText] = useState('');
    const [errors, setErrors] = useState<{ amount?: string; method?: string; date?: string; paidBy?: string; nextDate?: string }>({});
    const [serverError, setServerError] = useState<string | null>(null);
    const [saving, setSaving] = useState(false);
    const busy = useRef(false);
    // Made when the sheet opens; the same one is sent again after a try that may have been saved
    const requestId = useRef(newRequestId('pay'));

    const paidBy = paidByChoice ?? partnershipInfo.defaultPaidBy ?? null;
    const amountPaise = parseRupees(amountText) ?? 0;
    const preview = bills && bills.length > 0 ? settlePreview(bills, Math.min(amountPaise, duePaise)) : null;

    const save = async (confirmed = false) => {
        if (busy.current) return;
        const check = validateSheet({ amountText, duePaise, method, dateText, needsPaidBy: !!partnership, paidBy, allowAboveDue, askNextDate, nextDateText });
        setErrors(check.errors);
        if (!check.ok || !method) return;
        const input: SheetInput = {
            amountPaise: check.amountPaise, method, date: dateText, reference, note,
            paidBy: partnership ? paidBy : null,
            nextPromiseDate: askNextDate && check.amountPaise < duePaise ? nextDateText : undefined,
            requestId: requestId.current,
        };
        const warning = confirmed ? null : confirmFirst?.(input) ?? null;
        if (warning) {
            Alert.alert('Check this payment', `${warning}\n\nProceed anyway?`, [
                { text: 'Cancel', style: 'cancel' },
                { text: 'Proceed anyway', style: 'destructive', onPress: () => save(true) },
            ]);
            return;
        }
        busy.current = true;
        setSaving(true);
        setServerError(null);
        let result: SheetResult;
        try {
            result = await submit(input);
        } catch (e) {
            result = { ok: false, message: e instanceof Error ? e.message : 'Could not record the payment.' };
        }
        busy.current = false;
        setSaving(false);
        if (result.ok) {
            if (projectId && partnership) invalidateProjectPartnership(projectId);
            onSaved({ message: result.message, warnings: result.warnings ?? [] });
            return;
        }
        if (!keepRequestId(result.status)) requestId.current = newRequestId('pay');
        setServerError(result.status === undefined ? PAYMENT_UNKNOWN_MESSAGE : result.message);
        onRefresh?.();
    };

    const yesterday = () => {
        const d = new Date();
        d.setDate(d.getDate() - 1);
        return todayYmd(d);
    };

    return (
        <Modal visible animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
            <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={[styles.safe, { paddingTop: Platform.OS === 'android' ? insets.top : 0 }]}>
                <View style={styles.head}>
                    <Text style={styles.title}>Record payment</Text>
                    <Pressable onPress={onClose} hitSlop={8} accessibilityRole="button" accessibilityLabel={tr("Close")}>
                        <Ionicons name="close" size={26} color={Colors.textSecondary} />
                    </Pressable>
                </View>
                <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
                    <View style={styles.summary}>
                        <Text style={styles.muted}>To {rawText(payeeName)}</Text>
                        {!!subtitle && <Text style={styles.muted}>{subtitle}</Text>}
                        <Text style={styles.due}>{moneyText(duePaise)} {dueWords}</Text>
                    </View>
                    {top}

                    <Text style={styles.label}>Amount paid (₹)</Text>
                    <TextInput
                        value={amountText}
                        onChangeText={(t) => { setAmountText(t.replace(/[^0-9.,]/g, '')); setErrors((e) => ({ ...e, amount: undefined })); }}
                        keyboardType="decimal-pad"
                        style={[styles.input, styles.amountInput, !!errors.amount && styles.inputError]}
                        accessibilityLabel={tr("Amount paid in rupees")}
                        selectTextOnFocus
                    />
                    {initialAmountPaise !== 0 && (
                        <View style={styles.chips}>
                            <Chip label={`Full ${moneyText(duePaise)}`} active={amountPaise === duePaise} onPress={() => setAmountText(String(dueRupees))} />
                            {duePaise >= 200 && <Chip label="Half" active={false} onPress={() => setAmountText(String(Math.round(dueRupees / 2)))} />}
                        </View>
                    )}
                    {!!errors.amount && <Text style={styles.error}>{errors.amount}</Text>}

                    {preview && amountPaise > 0 && (
                        <View style={styles.preview} accessible accessibilityLabel={tr("Bills this payment settles")}>
                            <Text style={styles.previewTitle}>THIS SETTLES (OLDEST FIRST)</Text>
                            {preview.rows.map((r) => (
                                <View key={r.id} style={styles.previewRow}>
                                    <Text style={styles.previewLabel} numberOfLines={1}>{r.label}</Text>
                                    <Text style={styles.previewAmount}>{moneyText(r.amount)}{r.fully ? ' · paid' : ' · part'}</Text>
                                </View>
                            ))}
                            <Text style={styles.muted}>{preview.remaining > 0 ? `${moneyText(preview.remaining)} will still be due.` : 'Nothing will be left due.'}</Text>
                        </View>
                    )}

                    <Text style={styles.label}>Paid by</Text>
                    <View style={styles.methods} accessibilityRole="radiogroup">
                        {METHODS.map((m) => {
                            const active = method === m.key;
                            return (
                                <Pressable
                                    key={m.key}
                                    onPress={() => { setMethod(m.key); setErrors((e) => ({ ...e, method: undefined })); }}
                                    style={[styles.method, active && styles.methodActive]}
                                    accessibilityRole="radio"
                                    accessibilityState={{ checked: active }}
                                >
                                    <Text style={[styles.methodText, active && styles.methodTextActive]}>{m.label}</Text>
                                </Pressable>
                            );
                        })}
                    </View>
                    {!!errors.method && <Text style={styles.error}>{errors.method}</Text>}

                    <PaidByPicker
                        partnership={partnership}
                        value={paidBy}
                        onChange={(v) => { setPaidByChoice(v); setErrors((e) => ({ ...e, paidBy: undefined })); }}
                        myPartnerId={partnershipInfo.myPartnerId}
                        poolBalance={partnershipInfo.summary?.pool.balance}
                        error={errors.paidBy}
                        style={{ marginTop: 16 }}
                    />

                    <Text style={styles.label}>Date paid</Text>
                    <TextInput
                        value={dateText}
                        onChangeText={(t) => { setDateText(t.replace(/[^0-9-]/g, '').slice(0, 10)); setErrors((e) => ({ ...e, date: undefined })); }}
                        placeholder="YYYY-MM-DD"
                        placeholderTextColor={Colors.textTertiary}
                        keyboardType="numbers-and-punctuation"
                        style={[styles.input, !!errors.date && styles.inputError]}
                        accessibilityLabel={tr("Date paid, year-month-day")}
                    />
                    <View style={styles.chips}>
                        <Chip label="Today" active={dateText === todayYmd()} onPress={() => setDateText(todayYmd())} />
                        <Chip label="Yesterday" active={dateText === yesterday()} onPress={() => setDateText(yesterday())} />
                    </View>
                    {!!errors.date && <Text style={styles.error}>{errors.date}</Text>}

                    {askNextDate && amountPaise > 0 && amountPaise < duePaise && (
                        <>
                            <Text style={styles.label}>When will the rest be paid? ({moneyText(duePaise - amountPaise)} left)</Text>
                            <TextInput
                                value={nextDateText}
                                onChangeText={(t) => { setNextDateText(t.replace(/[^0-9-]/g, '').slice(0, 10)); setErrors((e) => ({ ...e, nextDate: undefined })); }}
                                placeholder="YYYY-MM-DD"
                                placeholderTextColor={Colors.textTertiary}
                                keyboardType="numbers-and-punctuation"
                                style={[styles.input, !!errors.nextDate && styles.inputError]}
                                accessibilityLabel={tr("Date the rest will be paid, year-month-day")}
                            />
                            {!!errors.nextDate && <Text style={styles.error}>{errors.nextDate}</Text>}
                        </>
                    )}

                    {extra}

                    <Text style={styles.label}>Reference (optional)</Text>
                    <TextInput value={reference} onChangeText={setReference} placeholder="UPI reference, cheque number" placeholderTextColor={Colors.textTertiary} style={styles.input} maxLength={100} accessibilityLabel={tr("Reference")} />
                    <Text style={styles.label}>Note (optional)</Text>
                    <TextInput value={note} onChangeText={setNote} placeholder="Who took the cash, what it was for" placeholderTextColor={Colors.textTertiary} style={styles.input} maxLength={300} accessibilityLabel={tr("Note")} />

                    <View style={styles.info}>
                        <Ionicons name="information-circle-outline" size={18} color={Colors.textSecondary} />
                        <Text style={styles.infoText}>Xsite only records the payment; no money is sent.</Text>
                    </View>
                    {!!serverError && <Text style={[styles.error, { marginTop: 8 }]}>{serverError}</Text>}
                </ScrollView>
                <View style={[styles.footer, { paddingBottom: insets.bottom + 12 }]}>
                    <TouchableOpacity style={[styles.saveButton, saving && { opacity: 0.6 }]} onPress={() => save()} disabled={saving} accessibilityRole="button" accessibilityLabel={tr("Record payment")}>
                        {saving ? <ActivityIndicator color={Colors.onPrimary} /> : <Text style={styles.saveText}>{amountPaise > 0 ? `Record ${moneyText(amountPaise)} paid` : 'Record payment'}</Text>}
                    </TouchableOpacity>
                </View>
            </KeyboardAvoidingView>
        </Modal>
    );
};

const Chip = ({ label, active, onPress }: { label: string; active: boolean; onPress: () => void }) => (
    <Pressable onPress={onPress} style={[styles.chip, active && styles.chipActive]} accessibilityRole="button" accessibilityState={{ selected: active }}>
        <Text style={[styles.chipText, active && styles.chipTextActive]}>{label}</Text>
    </Pressable>
);

const styles = themed(() => StyleSheet.create({
    safe: { flex: 1, backgroundColor: Colors.background },
    head: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', padding: 16, borderBottomWidth: 1, borderBottomColor: Colors.border },
    title: { fontSize: 18, fontWeight: '700', color: Colors.textPrimary },
    body: { padding: 16, gap: 6, paddingBottom: 32 },
    summary: { backgroundColor: Colors.surface, borderRadius: 12, borderWidth: 1, borderColor: Colors.border, padding: 14, gap: 2, marginBottom: 8 },
    muted: { fontSize: 13, color: Colors.textSecondary },
    due: { fontSize: 20, fontWeight: '800', color: Colors.textPrimary },
    label: { fontSize: 13, fontWeight: '700', color: Colors.textSecondary, marginTop: 14 },
    input: { borderWidth: 1, borderColor: Colors.border, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10, fontSize: 15, color: Colors.textPrimary, backgroundColor: Colors.surface, marginTop: 6 },
    amountInput: { fontSize: 22, fontWeight: '700' },
    inputError: { borderColor: Colors.errorText },
    error: { fontSize: 13, color: Colors.errorText, marginTop: 4 },
    chips: { flexDirection: 'row', gap: 8, marginTop: 8 },
    chip: { paddingVertical: 5, paddingHorizontal: 12, borderRadius: 14, borderWidth: 1, borderColor: Colors.border, backgroundColor: Colors.surface },
    chipActive: { borderColor: Colors.primaryText },
    chipText: { fontSize: 12, color: Colors.textSecondary },
    chipTextActive: { color: Colors.primaryText, fontWeight: '700' },
    preview: { backgroundColor: Colors.surface, borderRadius: 12, borderWidth: 1, borderColor: Colors.border, padding: 12, gap: 4, marginTop: 12 },
    previewTitle: { fontSize: 11, fontWeight: '700', letterSpacing: 0.5, color: Colors.textSecondary },
    previewRow: { flexDirection: 'row', justifyContent: 'space-between', gap: 8 },
    previewLabel: { flex: 1, fontSize: 13, color: Colors.textPrimary },
    previewAmount: { fontSize: 13, fontWeight: '700', color: Colors.textPrimary },
    methods: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 8 },
    method: { paddingVertical: 8, paddingHorizontal: 14, borderRadius: 10, borderWidth: 1, borderColor: Colors.primaryText },
    methodActive: { backgroundColor: Colors.primaryText },
    methodText: { fontSize: 14, fontWeight: '700', color: Colors.primaryText },
    methodTextActive: { color: Colors.onPrimary },
    info: { flexDirection: 'row', gap: 8, alignItems: 'center', marginTop: 16 },
    infoText: { flex: 1, fontSize: 12, color: Colors.textSecondary },
    footer: { paddingHorizontal: 16, paddingTop: 10, borderTopWidth: 1, borderTopColor: Colors.border, backgroundColor: Colors.background },
    saveButton: { backgroundColor: Colors.primaryText, borderRadius: 12, alignItems: 'center', justifyContent: 'center', paddingVertical: 14 },
    saveText: { fontSize: 16, fontWeight: '700', color: Colors.onPrimary },
}));

export default RecordPaymentSheet;
