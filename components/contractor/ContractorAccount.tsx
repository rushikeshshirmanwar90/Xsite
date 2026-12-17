import RecordPaymentSheet from '@/components/payments/RecordPaymentSheet';
import WorkBillSheet from '@/components/contractor/WorkBillSheet';
import { Colors, themed } from '@/constants/theme';
import {
    approveWorkBill, changeWorks, fetchWorkBills, rejectWorkBill, settleContract, type ContractSummary, type WorkBill,
} from '@/functions/contractWork';
import apiClient from '@/utils/axiosConfig';
import { UNITS, parseQty, parseRupeesToPaise, percentLabel } from '@/utils/contractWork';
import { methodLabel, moneyText, newRequestId, shortDate } from '@/utils/payments';
import { contractorPaymentBody, type SheetInput } from '@/utils/recordPayment';
import { PAYMENT_UNKNOWN_MESSAGE, isNoAnswer, serverMessage } from '@/utils/serverMessage';
import { Ionicons } from '@expo/vector-icons';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Modal, Pressable, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { toast } from 'sonner-native';

// The contractor's account (payments plan, Steps 17 and 18, Screen 3): why an amount is due, the works
// with their rates and progress, the work bills and the payments. The owner (or a partner) approves
// bills, records payments and settles; the contractor sees the same numbers and sends bills.

interface Payment {
    _id?: string;
    amount: number;
    paymentDate?: string;
    paymentType?: string;
    notes?: string;
}

interface Props {
    contractId: string;
    contractorName: string;
    siteName?: string;
    projectId: string;
    /** owner: approve, pay, change rates, settle. own: the contractor himself, who sees and sends bills */
    mode: 'owner' | 'own';
    status?: string;
    payments?: Payment[];
    /** Called after anything changed, so the screen around reloads its own numbers */
    onChanged?: () => void;
}

type Tab = 'rates' | 'bills' | 'payments';

const qty = (n: number) => n.toLocaleString('en-IN', { maximumFractionDigits: 2 });
const STATUS_WORDS: Record<string, string> = { submitted: 'Sent, waiting', open: 'Approved', paid: 'Approved, paid', rejected: 'Rejected', void: 'Cancelled' };

const Line = ({ label, value, bold, minus }: { label: string; value: string; bold?: boolean; minus?: boolean }) => (
    <View style={styles.line}>
        <Text style={[styles.lineLabel, bold && styles.bold]}>{label}</Text>
        <Text style={[styles.lineValue, bold && styles.bold]}>{minus ? '- ' : ''}{value}</Text>
    </View>
);

const ContractorAccount: React.FC<Props> = ({ contractId, contractorName, siteName, projectId, mode, status, payments = [], onChanged }) => {
    const owner = mode === 'owner';
    const [summary, setSummary] = useState<ContractSummary | null>(null);
    const [bills, setBills] = useState<WorkBill[]>([]);
    const [error, setError] = useState<string | null>(null);
    const [tab, setTab] = useState<Tab>('rates');
    const [billing, setBilling] = useState(false);
    const [paying, setPaying] = useState(false);
    const [answering, setAnswering] = useState<WorkBill | null>(null);
    const [changing, setChanging] = useState<ContractSummary['works'][number] | 'new' | null>(null);
    const [settling, setSettling] = useState(false);
    const [paymentType, setPaymentType] = useState('weekly');
    const completed = status === 'completed';

    const load = useCallback(async () => {
        try {
            const data = await fetchWorkBills(contractId);
            setSummary(data.summary);
            setBills(data.bills);
            setError(null);
        } catch (e) {
            setError(serverMessage(e, 'Could not load the account.'));
        }
    }, [contractId]);

    useEffect(() => {
        let stale = false;
        fetchWorkBills(contractId)
            .then((d) => !stale && (setSummary(d.summary), setBills(d.bills), setError(null)))
            .catch((e) => !stale && setError(serverMessage(e, 'Could not load the account.')));
        return () => {
            stale = true;
        };
    }, [contractId]);

    const changed = () => {
        load();
        onChanged?.();
    };

    const submitPayment = async (input: SheetInput) => {
        try {
            const res = await apiClient.patch('/api/contractor', { ...contractorPaymentBody(contractId, input, paymentType), ...(input.paidBy ? { paidBy: input.paidBy } : {}) });
            if ((res.data as { success?: boolean }).success) return { ok: true as const, message: 'Payment recorded.' };
            return { ok: false as const, message: (res.data as { message?: string }).message || 'Failed to record payment', status: 400 };
        } catch (e) {
            if (isNoAnswer(e)) return { ok: false as const, message: PAYMENT_UNKNOWN_MESSAGE };
            return { ok: false as const, message: serverMessage(e, 'Failed to record payment'), status: (e as { response?: { status?: number } })?.response?.status ?? 500 };
        }
    };

    if (!summary) {
        return error ? (
            <View style={styles.card}>
                <Text style={styles.error}>{error}</Text>
                <TouchableOpacity onPress={load} accessibilityRole="button"><Text style={styles.link}>Try again</Text></TouchableOpacity>
            </View>
        ) : <ActivityIndicator color={Colors.primaryText} style={{ margin: 16 }} />;
    }

    const s = summary;
    const waiting = bills.filter((b) => b.status === 'submitted');
    return (
        <View style={{ gap: 12 }}>
            <View style={styles.card} accessible accessibilityLabel={`Due now ${moneyText(s.dueNow) || '₹0'}`}>
                <Text style={styles.name}>{contractorName}{siteName ? `  |  ${siteName}` : ''}</Text>
                <Line label="Contract" value={moneyText(s.contract) || '₹0'} />
                <View style={styles.rule} />
                <Line label="Work approved" value={moneyText(s.approved) || '₹0'} />
                {s.held > 0 && <Line label="Security held" value={moneyText(s.held)} minus />}
                {s.discount > 0 && <Line label="Discount" value={moneyText(s.discount)} minus />}
                <Line label="Paid, including advance" value={moneyText(s.paid) || '₹0'} minus />
                <Line label="DUE NOW" value={moneyText(s.dueNow) || '₹0'} bold />
                {s.advance > 0 && <Text style={styles.muted}>{moneyText(s.advance)} paid ahead of approved work</Text>}
                {s.waitingApproval > 0 && <Text style={styles.muted}>{moneyText(s.waitingApproval)} waiting for approval, not counted</Text>}
                <View style={styles.rule} />
                <Line label="Contract still to be billed" value={moneyText(s.toBeBilled) || '₹0'} />
                {completed && <Text style={styles.muted}>This contract is completed.</Text>}
                {!completed && (
                    <View style={styles.buttons}>
                        <TouchableOpacity style={styles.primary} onPress={() => setBilling(true)} accessibilityRole="button"><Text style={styles.primaryText}>Add work bill</Text></TouchableOpacity>
                        {owner && <TouchableOpacity style={styles.secondary} onPress={() => setPaying(true)} accessibilityRole="button"><Text style={styles.secondaryText}>Record payment</Text></TouchableOpacity>}
                    </View>
                )}
                {owner && !completed && (
                    <TouchableOpacity onPress={() => setSettling(true)} accessibilityRole="button"><Text style={styles.link}>Final settlement</Text></TouchableOpacity>
                )}
            </View>

            <View style={styles.tabs}>
                {([['rates', 'Rates'], ['bills', `Work bills${waiting.length ? ` (${waiting.length})` : ''}`], ['payments', 'Payments']] as const).map(([k, label]) => (
                    <TouchableOpacity key={k} style={[styles.tab, tab === k && styles.tabActive]} onPress={() => setTab(k)} accessibilityRole="tab" accessibilityState={{ selected: tab === k }}>
                        <Text style={[styles.tabText, tab === k && styles.tabTextActive]}>{label}</Text>
                    </TouchableOpacity>
                ))}
            </View>

            {tab === 'rates' && (
                <View style={styles.card}>
                    {s.works.filter((w) => w.isActive).map((w) => (
                        <View key={w.id} style={styles.work}>
                            <View style={styles.line}>
                                <Text style={styles.bold}>{w.name}</Text>
                                <Text style={styles.lineValue}>{moneyText(w.amount)}</Text>
                            </View>
                            <Text style={styles.muted}>
                                {w.unit === 'fixed' ? 'Fixed amount' : `${moneyText(w.rate)} per ${w.unit}`}
                            </Text>
                            <Text style={styles.muted}>
                                {w.unit === 'fixed' ? `${moneyText(w.billedQty) || '₹0'} of ${moneyText(w.amount)} billed` : `${qty(w.billedQty)} of ${qty(w.qty)} ${w.unit} billed`}  {percentLabel(w.billedQty, w.unit === 'fixed' ? w.amount : w.qty)}
                            </Text>
                            <View style={styles.track}><View style={[styles.fill, { width: `${w.percent}%` }]} /></View>
                            {owner && w.unit !== 'fixed' && w.billedQty > 0 && (w.materialCost ?? 0) > 0 && (
                                // Real cost of the work: the contractor's bills and the material used for it, per unit (Step 19)
                                <Text style={styles.muted}>
                                    Contractor {moneyText(w.billedAmount)} ({moneyText(Math.round(w.billedAmount / w.billedQty))}/{w.unit}) + material {moneyText(w.materialCost ?? 0)} ({moneyText(Math.round((w.materialCost ?? 0) / w.billedQty))}/{w.unit}) = {moneyText(w.billedAmount + (w.materialCost ?? 0))} ({moneyText(Math.round((w.billedAmount + (w.materialCost ?? 0)) / w.billedQty))}/{w.unit})
                                </Text>
                            )}
                            {owner && !completed && (
                                <TouchableOpacity onPress={() => setChanging(w)} accessibilityRole="button" accessibilityLabel={`Change ${w.name}`}><Text style={styles.link}>Change rate or quantity</Text></TouchableOpacity>
                            )}
                        </View>
                    ))}
                    {owner && (s.materialNoWork ?? 0) > 0 && (
                        <Text style={styles.muted}>{moneyText(s.materialNoWork ?? 0)} of material used here has no work selected, so the material cost above may be low.</Text>
                    )}
                    {owner && !completed && (
                        <TouchableOpacity onPress={() => setChanging('new')} accessibilityRole="button"><Text style={styles.link}>+ Add work</Text></TouchableOpacity>
                    )}
                </View>
            )}

            {tab === 'bills' && (
                <View style={styles.card}>
                    {bills.length === 0 && <Text style={styles.muted}>No work bills yet.</Text>}
                    {bills.map((b) => (
                        <View key={b._id} style={styles.work}>
                            <View style={styles.line}>
                                <Text style={styles.bold}>{shortDate(b.billDate, true)}  |  {STATUS_WORDS[b.status] ?? b.status}</Text>
                                <Text style={styles.lineValue}>{moneyText(b.total)}</Text>
                            </View>
                            {b.sentTotal !== undefined && b.sentTotal !== b.total && b.status !== 'submitted' && b.status !== 'rejected' && (
                                <Text style={styles.muted}>Sent {moneyText(b.sentTotal)}, approved {moneyText(b.total)}</Text>
                            )}
                            {b.items.map((i, n) => (
                                <Text key={n} style={styles.muted}>
                                    {i.name}: {i.unit === 'fixed' ? moneyText(i.amount) : `${qty(i.qty ?? 0)} ${i.unit}`}
                                    {i.sentQty !== undefined && i.qty !== undefined && i.sentQty !== i.qty ? ` (sent ${qty(i.sentQty)})` : ''}
                                </Text>
                            ))}
                            {!!b.note && <Text style={styles.muted}>{b.note}</Text>}
                            {b.status === 'rejected' && !!b.rejectReason && <Text style={styles.error}>Rejected: {b.rejectReason}</Text>}
                            {owner && b.status === 'submitted' && (
                                <TouchableOpacity style={styles.secondary} onPress={() => setAnswering(b)} accessibilityRole="button" accessibilityLabel="Approve or reject this bill">
                                    <Text style={styles.secondaryText}>Approve or reject</Text>
                                </TouchableOpacity>
                            )}
                        </View>
                    ))}
                </View>
            )}

            {tab === 'payments' && (
                <View style={styles.card}>
                    {payments.length === 0 && <Text style={styles.muted}>No payments yet.</Text>}
                    {[...payments].reverse().map((p, n) => (
                        <View key={p._id ?? n} style={styles.line}>
                            <Text style={[styles.muted, { flex: 1 }]} numberOfLines={2}>{shortDate(p.paymentDate, true)} | {methodLabel(p.paymentType)}{p.notes ? ` | ${p.notes}` : ''}</Text>
                            <Text style={styles.lineValue}>{moneyText(Math.round(p.amount * 100))}</Text>
                        </View>
                    ))}
                </View>
            )}

            <WorkBillSheet
                visible={billing}
                contractId={contractId}
                contractorName={contractorName}
                siteName={siteName}
                works={s.works}
                canOverPlan={owner}
                onClose={() => setBilling(false)}
                onSaved={() => { setBilling(false); toast.success(owner ? 'Work bill sent. Approve it to make it due.' : 'Work bill sent for approval.'); setTab('bills'); changed(); }}
            />

            {owner && (
                <RecordPaymentSheet
                    visible={paying}
                    payeeName={contractorName}
                    subtitle={siteName}
                    duePaise={s.dueNow}
                    projectId={projectId}
                    allowAboveDue={paymentType === 'advance'}
                    extra={
                        <View style={styles.chips}>
                            {['daily', 'weekly', 'monthly', 'advance'].map((t) => (
                                <TouchableOpacity key={t} style={[styles.chip, paymentType === t && styles.chipActive]} onPress={() => setPaymentType(t)} accessibilityRole="radio" accessibilityState={{ checked: paymentType === t }}>
                                    <Text style={[styles.chipText, paymentType === t && styles.chipTextActive]}>{t.charAt(0).toUpperCase() + t.slice(1)}</Text>
                                </TouchableOpacity>
                            ))}
                        </View>
                    }
                    submit={submitPayment}
                    onClose={() => setPaying(false)}
                    onSaved={() => { setPaying(false); toast.success('Payment recorded'); setTab('payments'); changed(); }}
                    onRefresh={changed}
                />
            )}

            {owner && <AnswerBillModal bill={answering} contractId={contractId} works={s.works} onClose={() => setAnswering(null)} onDone={() => { setAnswering(null); changed(); }} />}
            {owner && <ChangeWorkModal target={changing} contractId={contractId} onClose={() => setChanging(null)} onDone={() => { setChanging(null); changed(); }} />}
            {owner && <SettleModal visible={settling} contractId={contractId} summary={s} onClose={() => setSettling(false)} onDone={() => { changed(); }} onCompleted={() => { setSettling(false); changed(); }} />}
        </View>
    );
};

// ─── Approve or reject ──────────────────────────────────────────────────────

const AnswerBillModal: React.FC<{ bill: WorkBill | null; contractId: string; works: ContractSummary['works']; onClose: () => void; onDone: () => void }> = ({ bill, ...rest }) =>
    bill ? <AnswerBillDialog bill={bill} {...rest} /> : null;

const AnswerBillDialog: React.FC<{ bill: WorkBill; contractId: string; works: ContractSummary['works']; onClose: () => void; onDone: () => void }> = ({ bill, contractId, onClose, onDone }) => {
    const [typed, setTyped] = useState<Record<string, string>>(() => Object.fromEntries(bill.items.map((i) => [String(i.workItemId), String(i.unit === 'fixed' ? i.amount / 100 : i.qty)])));
    const [reason, setReason] = useState('');
    const [planReason, setPlanReason] = useState('');
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const requestId = useRef(newRequestId('approve'));

    const act = async (kind: 'approve' | 'reject') => {
        if (busy) return;
        setError(null);
        let corrections: Array<{ workItemId: string; qty?: number; amount?: number }> = [];
        if (kind === 'approve') {
            for (const i of bill.items) {
                const text = typed[String(i.workItemId)];
                if (i.unit === 'fixed') {
                    const paise = parseRupeesToPaise(text);
                    if (paise === null || paise <= 0) return setError(`Enter the amount for ${i.name}`);
                    if (paise !== i.amount) corrections.push({ workItemId: String(i.workItemId), amount: paise });
                } else {
                    const q = parseQty(text);
                    if (q === null || q <= 0) return setError(`Enter the quantity for ${i.name}`);
                    if (q !== i.qty) corrections.push({ workItemId: String(i.workItemId), qty: q });
                }
            }
        } else if (!reason.trim()) return setError('Say why you are rejecting it');
        setBusy(true);
        try {
            if (kind === 'approve') {
                await approveWorkBill(contractId, bill._id, { corrections, ...(planReason.trim() ? { confirmOverPlan: true, overPlanReason: planReason.trim() } : {}), requestId: requestId.current });
            } else await rejectWorkBill(contractId, bill._id, reason.trim(), requestId.current);
            onDone();
        } catch (e) {
            const status = (e as { response?: { status?: number } })?.response?.status;
            if (status && status >= 400 && status < 500 && status !== 409) requestId.current = newRequestId('approve');
            setError(isNoAnswer(e) ? PAYMENT_UNKNOWN_MESSAGE : serverMessage(e, 'Could not save. Check the bill before trying again.'));
        } finally {
            setBusy(false);
        }
    };

    return (
        <Modal visible animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
            <View style={styles.sheet}>
                <View style={styles.line}>
                    <Text style={styles.title}>Work bill {moneyText(bill.total)}</Text>
                    <Pressable onPress={onClose} hitSlop={8} accessibilityRole="button" accessibilityLabel="Close"><Ionicons name="close" size={24} color={Colors.textSecondary} /></Pressable>
                </View>
                <ScrollView contentContainerStyle={{ gap: 10, paddingBottom: 30 }} keyboardShouldPersistTaps="handled">
                    <Text style={styles.muted}>Check the work. You can correct the quantity; both numbers are kept.</Text>
                    {bill.items.map((i) => (
                        <View key={String(i.workItemId)} style={styles.work}>
                            <Text style={styles.bold}>{i.name}</Text>
                            <Text style={styles.muted}>Sent {i.unit === 'fixed' ? moneyText(i.amount) : `${qty(i.qty ?? 0)} ${i.unit}`}</Text>
                            <TextInput
                                style={styles.input}
                                value={typed[String(i.workItemId)]}
                                onChangeText={(t) => setTyped((p) => ({ ...p, [String(i.workItemId)]: t.replace(/[^0-9.,]/g, '') }))}
                                keyboardType="decimal-pad"
                                accessibilityLabel={`Approved ${i.unit === 'fixed' ? 'amount in rupees' : i.unit} for ${i.name}`}
                            />
                        </View>
                    ))}
                    <TextInput style={styles.input} value={planReason} onChangeText={setPlanReason} placeholder="Only if above the plan: why" placeholderTextColor={Colors.textTertiary} accessibilityLabel="Reason for going above the plan" />
                    <TouchableOpacity style={[styles.primary, busy && { opacity: 0.6 }]} onPress={() => act('approve')} disabled={busy} accessibilityRole="button"><Text style={styles.primaryText}>Approve</Text></TouchableOpacity>
                    <TextInput style={styles.input} value={reason} onChangeText={setReason} placeholder="To reject: why" placeholderTextColor={Colors.textTertiary} accessibilityLabel="Reason for rejecting" />
                    <TouchableOpacity style={[styles.secondary, busy && { opacity: 0.6 }]} onPress={() => act('reject')} disabled={busy} accessibilityRole="button"><Text style={styles.secondaryText}>Reject</Text></TouchableOpacity>
                    {!!error && <Text style={styles.error}>{error}</Text>}
                </ScrollView>
            </View>
        </Modal>
    );
};

// ─── Add or change a work ───────────────────────────────────────────────────

const ChangeWorkModal: React.FC<{ target: ContractSummary['works'][number] | 'new' | null; contractId: string; onClose: () => void; onDone: () => void }> = ({ target, ...rest }) =>
    target ? <ChangeWorkDialog target={target} {...rest} /> : null;

const ChangeWorkDialog: React.FC<{ target: ContractSummary['works'][number] | 'new'; contractId: string; onClose: () => void; onDone: () => void }> = ({ target, contractId, onClose, onDone }) => {
    const fresh = target === 'new';
    const w = fresh ? null : target;
    const [name, setName] = useState('');
    const [unit, setUnit] = useState('sqft');
    const fixed = (w ? w.unit : unit) === 'fixed';
    const [qtyText, setQtyText] = useState(w ? String(w.qty) : '');
    const [rateText, setRateText] = useState(w ? String((fixed ? w.amount : w.rate) / 100) : '');
    const [reason, setReason] = useState('');
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const save = async () => {
        const money = parseRupeesToPaise(rateText);
        const q = parseQty(qtyText);
        if (money === null || money <= 0) return setError(fixed ? 'Enter the amount' : 'Enter the rate');
        if (!fixed && (q === null || q <= 0)) return setError('Enter the quantity (2 decimals at most)');
        if (fresh && !name.trim()) return setError('Give the work a name');
        setBusy(true);
        setError(null);
        try {
            await changeWorks(contractId, fresh
                ? { add: [fixed ? { name: name.trim(), unit, amount: money } : { name: name.trim(), unit, rate: money, qty: q }], reason: reason.trim() || undefined }
                : { change: [{ workItemId: w!.id, ...(fixed ? { amount: money } : { rate: money, qty: q ?? undefined }) }], reason: reason.trim() || undefined });
            onDone();
        } catch (e) {
            setError(serverMessage(e, 'Could not save the change.'));
        } finally {
            setBusy(false);
        }
    };

    return (
        <Modal visible animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
            <View style={styles.sheet}>
                <View style={styles.line}>
                    <Text style={styles.title}>{fresh ? 'Add work' : `Change ${w!.name}`}</Text>
                    <Pressable onPress={onClose} hitSlop={8} accessibilityRole="button" accessibilityLabel="Close"><Ionicons name="close" size={24} color={Colors.textSecondary} /></Pressable>
                </View>
                {fresh && (
                    <>
                        <TextInput style={styles.input} value={name} onChangeText={setName} placeholder="Work, e.g. Painting" placeholderTextColor={Colors.textTertiary} accessibilityLabel="Work name" />
                        <View style={styles.chips}>
                            {UNITS.map((u) => (
                                <TouchableOpacity key={u.key} style={[styles.chip, unit === u.key && styles.chipActive]} onPress={() => setUnit(u.key)} accessibilityRole="radio" accessibilityState={{ checked: unit === u.key }}>
                                    <Text style={[styles.chipText, unit === u.key && styles.chipTextActive]}>{u.label}</Text>
                                </TouchableOpacity>
                            ))}
                        </View>
                    </>
                )}
                {!fixed && <TextInput style={styles.input} value={qtyText} onChangeText={(t) => setQtyText(t.replace(/[^0-9.,]/g, ''))} keyboardType="decimal-pad" placeholder="Planned quantity" placeholderTextColor={Colors.textTertiary} accessibilityLabel="Planned quantity" />}
                <TextInput style={styles.input} value={rateText} onChangeText={(t) => setRateText(t.replace(/[^0-9.,]/g, ''))} keyboardType="decimal-pad" placeholder={fixed ? 'Amount (₹)' : 'Rate (₹ per unit)'} placeholderTextColor={Colors.textTertiary} accessibilityLabel={fixed ? 'Amount in rupees' : 'Rate in rupees'} />
                <TextInput style={styles.input} value={reason} onChangeText={setReason} placeholder="Why (needed after the first bill)" placeholderTextColor={Colors.textTertiary} accessibilityLabel="Reason" />
                <Text style={styles.muted}>Bills already sent keep the old rate.</Text>
                {!!error && <Text style={styles.error}>{error}</Text>}
                <TouchableOpacity style={[styles.primary, busy && { opacity: 0.6 }]} onPress={save} disabled={busy} accessibilityRole="button"><Text style={styles.primaryText}>Save</Text></TouchableOpacity>
            </View>
        </Modal>
    );
};

// ─── Final settlement ───────────────────────────────────────────────────────

const SettleModal: React.FC<{ visible: boolean; contractId: string; summary: ContractSummary; onClose: () => void; onDone: () => void; onCompleted: () => void }> = ({ visible, ...rest }) =>
    visible ? <SettleDialog {...rest} /> : null;

const SettleDialog: React.FC<{ contractId: string; summary: ContractSummary; onClose: () => void; onDone: () => void; onCompleted: () => void }> = ({ contractId, summary, onClose, onDone, onCompleted }) => {
    const [reason, setReason] = useState('');
    const [busy, setBusy] = useState(false);
    const [message, setMessage] = useState<string | null>(null);

    const run = async (body: { action: 'release' } | { action: 'complete'; closeReason?: string }) => {
        setBusy(true);
        setMessage(null);
        try {
            const res = await settleContract(contractId, body);
            if (body.action === 'release') {
                setMessage(`Security money given back: ${moneyText(res.released ?? 0) || '₹0'}. Now due: ${moneyText(res.due ?? 0) || '₹0'}. Pay it, then complete the contract.`);
                onDone();
            } else {
                Alert.alert('Contract completed', 'The unbilled quantity was closed.');
                onCompleted();
            }
        } catch (e) {
            setMessage(serverMessage(e, 'Could not settle.'));
        } finally {
            setBusy(false);
        }
    };

    return (
        <Modal visible animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
            <View style={styles.sheet}>
                <View style={styles.line}>
                    <Text style={styles.title}>Final settlement</Text>
                    <Pressable onPress={onClose} hitSlop={8} accessibilityRole="button" accessibilityLabel="Close"><Ionicons name="close" size={24} color={Colors.textSecondary} /></Pressable>
                </View>
                <Text style={styles.muted}>1. Give back the security money{summary.held > 0 ? ` (${moneyText(summary.held)})` : ''}.</Text>
                <TouchableOpacity style={[styles.secondary, busy && { opacity: 0.6 }]} onPress={() => run({ action: 'release' })} disabled={busy} accessibilityRole="button"><Text style={styles.secondaryText}>Give back security money</Text></TouchableOpacity>
                <Text style={styles.muted}>2. Pay what is due ({moneyText(summary.dueNow + summary.held) || '₹0'} with the security money). Work not billed is closed: it is not owed.</Text>
                <Text style={styles.muted}>3. Complete. To close a balance without paying it, give a reason (owner or admin).</Text>
                <TextInput style={styles.input} value={reason} onChangeText={setReason} placeholder="Reason, only to close a balance" placeholderTextColor={Colors.textTertiary} accessibilityLabel="Reason to close a balance" />
                <TouchableOpacity style={[styles.primary, busy && { opacity: 0.6 }]} onPress={() => run({ action: 'complete', closeReason: reason.trim() || undefined })} disabled={busy} accessibilityRole="button"><Text style={styles.primaryText}>Complete the contract</Text></TouchableOpacity>
                {!!message && <Text style={styles.muted}>{message}</Text>}
            </View>
        </Modal>
    );
};

const styles = themed(() => StyleSheet.create({
    card: { backgroundColor: Colors.surface, borderRadius: 14, borderWidth: 1, borderColor: Colors.border, padding: 14, gap: 6 },
    name: { fontSize: 16, fontWeight: '700', color: Colors.textPrimary, marginBottom: 4 },
    line: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
    lineLabel: { fontSize: 14, color: Colors.textSecondary },
    lineValue: { fontSize: 14, fontWeight: '700', color: Colors.textPrimary },
    bold: { fontWeight: '800', color: Colors.textPrimary, fontSize: 15 },
    muted: { fontSize: 12, color: Colors.textSecondary },
    rule: { height: 1, backgroundColor: Colors.border, marginVertical: 4 },
    buttons: { flexDirection: 'row', gap: 8, marginTop: 8 },
    primary: { flex: 1, backgroundColor: Colors.primaryText, borderRadius: 12, alignItems: 'center', paddingVertical: 12 },
    primaryText: { fontSize: 15, fontWeight: '700', color: Colors.onPrimary },
    secondary: { flex: 1, borderWidth: 1, borderColor: Colors.primaryText, borderRadius: 12, alignItems: 'center', paddingVertical: 12 },
    secondaryText: { fontSize: 15, fontWeight: '700', color: Colors.primaryText },
    link: { fontSize: 13, fontWeight: '700', color: Colors.primaryText, marginTop: 4 },
    tabs: { flexDirection: 'row', gap: 6 },
    tab: { flex: 1, alignItems: 'center', paddingVertical: 8, borderRadius: 10, borderWidth: 1, borderColor: Colors.border },
    tabActive: { borderColor: Colors.primaryText, backgroundColor: Colors.surface },
    tabText: { fontSize: 13, color: Colors.textSecondary },
    tabTextActive: { color: Colors.primaryText, fontWeight: '700' },
    work: { gap: 4, paddingVertical: 8, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: Colors.border },
    track: { height: 6, borderRadius: 3, backgroundColor: Colors.border, overflow: 'hidden' },
    fill: { height: 6, backgroundColor: Colors.primaryText },
    error: { fontSize: 13, color: Colors.errorText },
    sheet: { flex: 1, backgroundColor: Colors.background, padding: 16, gap: 10 },
    title: { fontSize: 18, fontWeight: '700', color: Colors.textPrimary },
    input: { borderWidth: 1, borderColor: Colors.border, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 10, fontSize: 15, color: Colors.textPrimary, backgroundColor: Colors.surface },
    chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 8 },
    chip: { borderWidth: 1, borderColor: Colors.border, borderRadius: 14, paddingHorizontal: 12, paddingVertical: 5 },
    chipActive: { borderColor: Colors.primaryText },
    chipText: { fontSize: 12, color: Colors.textSecondary },
    chipTextActive: { color: Colors.primaryText, fontWeight: '700' },
}));

export default ContractorAccount;
