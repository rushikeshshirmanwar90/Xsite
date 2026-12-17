import { Colors, themed } from '@/constants/theme';
import { sendWorkBill, type ContractSummary } from '@/functions/contractWork';
import { billBody, billLines, billTotal, type WorkRef } from '@/utils/contractWork';
import { moneyText, newRequestId } from '@/utils/payments';
import { keepRequestId, todayYmd } from '@/utils/recordPayment';
import { PAYMENT_UNKNOWN_MESSAGE, isNoAnswer, serverMessage } from '@/utils/serverMessage';
import { Ionicons } from '@expo/vector-icons';
import React, { useRef, useState } from 'react';
import {
    ActivityIndicator, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

// "New work bill" (payments plan, Step 17, Screen 4): the quantity done for each work. The server
// takes the rate from the contract and the bill is a due only after it is approved. The request id
// is made when the sheet opens and kept when a try may have been saved.

interface Props {
    visible: boolean;
    contractId: string;
    contractorName: string;
    siteName?: string;
    works: ContractSummary['works'];
    /** The owner, an admin or a partner may confirm more than the plan, with a reason (a contractor can't) */
    canOverPlan: boolean;
    onClose: () => void;
    onSaved: () => void;
}

const WorkBillSheet: React.FC<Props> = (props) => (props.visible ? <Sheet {...props} /> : null);

const unitLabel = (u: string) => (u === 'fixed' ? '₹' : u);
const qtyText = (n: number) => n.toLocaleString('en-IN', { maximumFractionDigits: 2 });

const Sheet: React.FC<Props> = ({ contractId, contractorName, siteName, works, canOverPlan, onClose, onSaved }) => {
    const insets = useSafeAreaInsets();
    const active = works.filter((w) => w.isActive);
    const refs: WorkRef[] = active.map((w) => ({ id: w.id, name: w.name, unit: w.unit, rate: w.rate, qty: w.qty, billedQty: w.billedQty, amount: w.amount }));
    const [typed, setTyped] = useState<Record<string, string>>({});
    const [note, setNote] = useState('');
    const [date, setDate] = useState(todayYmd());
    const [reason, setReason] = useState('');
    const [error, setError] = useState<string | null>(null);
    const [saving, setSaving] = useState(false);
    const busy = useRef(false);
    const requestId = useRef(newRequestId('workbill'));

    const lines = billLines(refs, typed);
    const total = billTotal(lines);
    const over = lines.some((l) => l.over);

    const save = async () => {
        if (busy.current) return;
        if (lines.length === 0) return setError('Enter the work done for at least one work');
        if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date > todayYmd()) return setError("Enter a date that isn't in the future (year-month-day)");
        if (over && !canOverPlan) return setError('This is more than the plan has left. Ask the owner to raise the plan.');
        if (over && !reason.trim()) return setError('Say why this goes above the plan');
        const body = billBody(refs, typed, { note, date, requestId: requestId.current, confirmOverPlan: over && canOverPlan, overPlanReason: reason.trim() });
        if (!body) return;
        busy.current = true;
        setSaving(true);
        setError(null);
        try {
            await sendWorkBill(contractId, body);
            onSaved();
        } catch (e) {
            const status = (e as { response?: { status?: number } })?.response?.status;
            if (!keepRequestId(status)) requestId.current = newRequestId('workbill');
            setError(isNoAnswer(e) ? PAYMENT_UNKNOWN_MESSAGE : serverMessage(e, 'Could not send the bill. Check the list before trying again.'));
        } finally {
            busy.current = false;
            setSaving(false);
        }
    };

    return (
        <Modal visible animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
            <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.safe}>
                <View style={styles.head}>
                    <View style={{ flex: 1 }}>
                        <Text style={styles.title}>New work bill</Text>
                        <Text style={styles.muted}>{contractorName}{siteName ? ` | ${siteName}` : ''}</Text>
                    </View>
                    <Pressable onPress={onClose} hitSlop={8} accessibilityRole="button" accessibilityLabel="Close">
                        <Ionicons name="close" size={26} color={Colors.textSecondary} />
                    </Pressable>
                </View>
                <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
                    {active.map((w) => {
                        const fixed = w.unit === 'fixed';
                        const line = lines.find((l) => l.id === w.id);
                        return (
                            <View key={w.id} style={styles.work}>
                                <Text style={styles.workName}>{w.name}  <Text style={styles.muted}>{fixed ? `fixed ${moneyText(w.amount)}` : `${moneyText(w.rate)} per ${w.unit}`}</Text></Text>
                                <View style={styles.inputLine}>
                                    <Text style={styles.muted}>Done in this bill</Text>
                                    <TextInput
                                        style={[styles.input, line?.over && styles.inputOver]}
                                        value={typed[w.id] ?? ''}
                                        onChangeText={(t) => { setTyped((p) => ({ ...p, [w.id]: t.replace(/[^0-9.,]/g, '') })); setError(null); }}
                                        keyboardType="decimal-pad"
                                        placeholder="0"
                                        placeholderTextColor={Colors.textTertiary}
                                        accessibilityLabel={`${w.name} ${fixed ? 'amount in rupees' : `done in ${w.unit}`}`}
                                    />
                                    <Text style={styles.muted}>{unitLabel(w.unit)}</Text>
                                    <Text style={styles.lineAmount}>{line ? moneyText(line.amount) : ''}</Text>
                                </View>
                                <Text style={[styles.muted, line?.over && { color: Colors.errorText }]}>
                                    {fixed
                                        ? `Billed before ${moneyText(w.billedQty) || '₹0'}${line ? ` | Left after this ${moneyText(Math.max(0, line.left))}` : ''}`
                                        : `Billed before ${qtyText(w.billedQty)} | Left after this ${qtyText(line ? Math.max(0, line.left) : w.qty - w.billedQty)}${line?.over ? ' (above the plan)' : ''}`}
                                </Text>
                            </View>
                        );
                    })}
                    {over && canOverPlan && (
                        <View style={styles.work}>
                            <Text style={styles.warn}>More than the plan. The plan and the contract total go up. Say why:</Text>
                            <TextInput style={styles.input} value={reason} onChangeText={setReason} placeholder="Extra work, 2nd floor" placeholderTextColor={Colors.textTertiary} accessibilityLabel="Reason for going above the plan" />
                        </View>
                    )}
                    <Text style={styles.label}>Date of the work</Text>
                    <TextInput style={styles.input} value={date} onChangeText={(t) => setDate(t.replace(/[^0-9-]/g, '').slice(0, 10))} placeholder="YYYY-MM-DD" placeholderTextColor={Colors.textTertiary} accessibilityLabel="Date of the work, year-month-day" />
                    <Text style={styles.label}>Where / note</Text>
                    <TextInput style={styles.input} value={note} onChangeText={setNote} placeholder="Ground floor" placeholderTextColor={Colors.textTertiary} maxLength={500} accessibilityLabel="Where or note" />
                    {!!error && <Text style={styles.error}>{error}</Text>}
                </ScrollView>
                <View style={[styles.footer, { paddingBottom: insets.bottom + 12 }]}>
                    <View style={styles.totalLine}>
                        <Text style={styles.workName}>Total</Text>
                        <Text style={styles.total}>{moneyText(total) || '₹0'}</Text>
                    </View>
                    <TouchableOpacity style={[styles.send, saving && { opacity: 0.6 }]} onPress={save} disabled={saving} accessibilityRole="button" accessibilityLabel="Send for approval">
                        {saving ? <ActivityIndicator color={Colors.onPrimary} /> : <Text style={styles.sendText}>Send for approval</Text>}
                    </TouchableOpacity>
                </View>
            </KeyboardAvoidingView>
        </Modal>
    );
};

const styles = themed(() => StyleSheet.create({
    safe: { flex: 1, backgroundColor: Colors.background },
    head: { flexDirection: 'row', alignItems: 'center', padding: 16, borderBottomWidth: 1, borderBottomColor: Colors.border },
    title: { fontSize: 18, fontWeight: '700', color: Colors.textPrimary },
    muted: { fontSize: 12, color: Colors.textSecondary },
    body: { padding: 16, gap: 10, paddingBottom: 32 },
    work: { backgroundColor: Colors.surface, borderRadius: 12, borderWidth: 1, borderColor: Colors.border, padding: 12, gap: 6 },
    workName: { fontSize: 15, fontWeight: '700', color: Colors.textPrimary },
    inputLine: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    input: { borderWidth: 1, borderColor: Colors.border, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 8, fontSize: 15, color: Colors.textPrimary, backgroundColor: Colors.background, minWidth: 80 },
    inputOver: { borderColor: Colors.errorText },
    lineAmount: { flex: 1, textAlign: 'right', fontSize: 14, fontWeight: '700', color: Colors.textPrimary },
    label: { fontSize: 13, fontWeight: '700', color: Colors.textSecondary, marginTop: 8 },
    warn: { fontSize: 13, color: Colors.errorText },
    error: { fontSize: 13, color: Colors.errorText },
    footer: { paddingHorizontal: 16, paddingTop: 10, borderTopWidth: 1, borderTopColor: Colors.border, gap: 10, backgroundColor: Colors.background },
    totalLine: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
    total: { fontSize: 20, fontWeight: '800', color: Colors.textPrimary },
    send: { backgroundColor: Colors.primaryText, borderRadius: 12, alignItems: 'center', paddingVertical: 14 },
    sendText: { fontSize: 16, fontWeight: '700', color: Colors.onPrimary },
}));

export default WorkBillSheet;
