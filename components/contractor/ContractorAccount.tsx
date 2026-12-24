import RecordPaymentSheet from '@/components/payments/RecordPaymentSheet';
import WorkBillSheet from '@/components/contractor/WorkBillSheet';
import { Colors, themed } from '@/constants/theme';
import {
    approveWorkBill, changeWorks, fetchWorkBills, rejectWorkBill, settleContract, type ContractSummary, type WorkBill,
} from '@/functions/contractWork';
import apiClient from '@/utils/axiosConfig';
import { UNITS, closesBySettlement, contractFigures, parseQty, parseRupeesToPaise, percentLabel } from '@/utils/contractWork';
import { moneyText, newRequestId, shortDate } from '@/utils/payments';
import { contractorPaymentBody, type SheetInput } from '@/utils/recordPayment';
import { PAYMENT_UNKNOWN_MESSAGE, isNoAnswer, serverMessage } from '@/utils/serverMessage';
import { Ionicons } from '@expo/vector-icons';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, rawText, Text, TextInput, toast, tr, typedText } from '@/i18n/native';
import { ActivityIndicator, Modal, Pressable, ScrollView, StyleSheet, TouchableOpacity, View } from 'react-native';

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
    /** How often this contractor is paid: daily, weekly or monthly */
    schedule?: string;
    /** The tab to open on; the first one when left out */
    initialTab?: Tab;
    /** Called after anything changed, so the screen around reloads its own numbers */
    onChanged?: () => void;
    /** The labor entries of the screen around: adds a first "Labor" tab, so everything sits under one set of tabs */
    laborContent?: React.ReactNode;
    onAddLabor?: () => void;
    /** Side margin for the account's own blocks, when the screen around has none (the labor cards bring their own) */
    gutter?: number;
}

type Tab = 'labor' | 'rates' | 'bills' | 'payments';
const paymentWords = (type?: string) => (type === 'advance' ? 'Advance' : type === 'final' ? 'Final payment' : 'Work payment');

const qty = (n: number) => n.toLocaleString('en-IN', { maximumFractionDigits: 2 });
const STATUS_WORDS: Record<string, string> = { submitted: 'Waiting for approval', open: 'Approved', paid: 'Paid', rejected: 'Rejected', void: 'Cancelled' };

const Line = ({ label, value, bold, minus }: { label: string; value: string; bold?: boolean; minus?: boolean }) => (
    <View style={styles.line}>
        <Text style={[styles.lineLabel, bold && styles.bold]}>{label}</Text>
        <Text style={[styles.lineValue, bold && styles.bold]}>{minus ? '- ' : ''}{value}</Text>
    </View>
);

/** Colours of a bill's status label: waiting, approved or paid, rejected, cancelled */
const toneOf = (status: string) =>
    status === 'submitted' ? { back: Colors.warningLight, text: Colors.warningText }
        : status === 'rejected' ? { back: Colors.errorLight, text: Colors.errorText }
            : status === 'void' ? { back: Colors.fill, text: Colors.textSecondary }
                : { back: Colors.successLight, text: Colors.successText };

const Empty = ({ icon, text }: { icon: keyof typeof Ionicons.glyphMap; text: string }) => (
    <View style={styles.empty}>
        <Ionicons name={icon} size={28} color={Colors.textTertiary} />
        <Text style={styles.muted}>{text}</Text>
    </View>
);

const ContractorAccount: React.FC<Props> = ({ contractId, contractorName, siteName, projectId, mode, status, payments = [], schedule = 'weekly', initialTab, onChanged, laborContent, onAddLabor, gutter = 0 }) => {
    const side = { paddingHorizontal: gutter };
    const owner = mode === 'owner';
    const [summary, setSummary] = useState<ContractSummary | null>(null);
    const [bills, setBills] = useState<WorkBill[]>([]);
    const [error, setError] = useState<string | null>(null);
    const [tab, setTab] = useState<Tab>(initialTab ?? (laborContent ? 'labor' : 'rates'));
    const [details, setDetails] = useState(false);
    const [billing, setBilling] = useState(false);
    const [paying, setPaying] = useState(false);
    const [answering, setAnswering] = useState<WorkBill | null>(null);
    const [changing, setChanging] = useState<ContractSummary['works'][number] | 'new' | null>(null);
    const [settling, setSettling] = useState(false);
    const [asAdvance, setAsAdvance] = useState(false);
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
            const res = await apiClient.patch('/api/contractor', { ...contractorPaymentBody(contractId, input, asAdvance ? 'advance' : schedule), ...(input.paidBy ? { paidBy: input.paidBy } : {}) });
            if ((res.data as { success?: boolean }).success) return { ok: true as const, message: 'Payment recorded.' };
            return { ok: false as const, message: (res.data as { message?: string }).message || 'Failed to record payment', status: 400 };
        } catch (e) {
            if (isNoAnswer(e)) return { ok: false as const, message: PAYMENT_UNKNOWN_MESSAGE };
            return { ok: false as const, message: serverMessage(e, 'Failed to record payment'), status: (e as { response?: { status?: number } })?.response?.status ?? 500 };
        }
    };

    if (!summary) {
        const state = error ? (
            <View style={styles.card}>
                <Text style={styles.error}>{error}</Text>
                <TouchableOpacity onPress={load} accessibilityRole="button"><Text style={styles.link}>Try again</Text></TouchableOpacity>
            </View>
        ) : <ActivityIndicator color={Colors.primaryText} style={{ margin: 16 }} />;
        // The labor entries never wait for the pay figures
        return laborContent ? (
            <View style={{ gap: 12 }}>
                <View style={[side, { gap: 12 }]}>
                    {state}
                    {onAddLabor && <TouchableOpacity style={[styles.primary, { flex: 0 }]} onPress={onAddLabor} accessibilityRole="button"><Text style={styles.primaryText}>Add labor</Text></TouchableOpacity>}
                </View>
                {laborContent}
            </View>
        ) : <View style={side}>{state}</View>;
    }

    const s = summary;
    const { given, advance, balance } = contractFigures({ status, summary: s });
    // Paid for work before a bill was approved: it goes against the next bill, unlike the advance
    const ahead = Math.max(0, s.advance - advance);
    const waiting = bills.filter((b) => b.status === 'submitted');
    const done = s.contract > 0 ? Math.min(100, Math.round((s.approved / s.contract) * 100)) : 0;
    return (
        <View style={{ gap: 12 }}>
            <View style={[side, { gap: 12 }]}>
            {/* Compact summary: the figures that matter in three rows; the breakdown opens on request */}
            <View style={styles.summary}>
                <View style={styles.summaryRow} accessible accessibilityLabel={tr(`Due now ${moneyText(s.dueNow)}, total given ${moneyText(given)}, left in the contract ${moneyText(balance)}`)}>
                    <View style={{ flex: 1.3 }}>
                        <Text style={styles.statLabel}>Due now</Text>
                        <Text style={[styles.statDue, s.dueNow === 0 && { color: Colors.successText }]} numberOfLines={1} adjustsFontSizeToFit>{moneyText(s.dueNow) || '₹0'}</Text>
                    </View>
                    <View style={{ flex: 1 }}>
                        <Text style={styles.statLabel}>Total given</Text>
                        <Text style={styles.statValue} numberOfLines={1} adjustsFontSizeToFit>{moneyText(given)}</Text>
                    </View>
                    <View style={{ flex: 1 }}>
                        <Text style={styles.statLabel}>Contract left</Text>
                        <Text style={styles.statValue} numberOfLines={1} adjustsFontSizeToFit>{moneyText(balance)}</Text>
                    </View>
                </View>
                {advance > 0 && (
                    <View style={styles.advance}>
                        <Ionicons name="wallet-outline" size={16} color={Colors.primaryText} />
                        <Text style={styles.advanceText}>{moneyText(advance)} advance + {moneyText(given - advance)} for work</Text>
                    </View>
                )}
                <View style={styles.track} accessibilityRole="progressbar" accessibilityLabel={tr("Work approved out of the contract")} accessibilityValue={{ min: 0, max: 100, now: done }}>
                    <View style={[styles.fill, { width: `${done}%` }]} />
                </View>
                <TouchableOpacity style={styles.detailsToggle} onPress={() => setDetails(!details)} accessibilityRole="button" accessibilityState={{ expanded: details }} accessibilityLabel={tr("Show how the due amount is worked out")}>
                    <Text style={[styles.muted, { flex: 1 }]} numberOfLines={1}>{completed ? 'Completed  |  ' : ''}{done}% of {moneyText(s.contract) || '₹0'} approved</Text>
                    <Text style={styles.link}>{details ? 'Hide' : 'Details'}</Text>
                    <Ionicons name={details ? 'chevron-up' : 'chevron-down'} size={14} color={Colors.primaryText} />
                </TouchableOpacity>
                {details && (
                    <View style={{ gap: 6 }}>
                        <Line label="Contract" value={moneyText(s.contract) || '₹0'} />
                        <Line label="Work approved" value={moneyText(s.approved) || '₹0'} />
                        {s.held > 0 && <Line label="Security held" value={moneyText(s.held)} minus />}
                        {s.discount > 0 && <Line label="Discount" value={moneyText(s.discount)} minus />}
                        <Line label="Advance given" value={moneyText(advance)} />
                        <Line label="Paid for work" value={moneyText(given - advance)} />
                        <Line label="Total given" value={moneyText(given)} bold />
                        <Line label="Left to give on the contract" value={moneyText(balance)} />
                        {advance > 0 && !completed && <Text style={styles.muted}>The advance is on top of the bills. It is used at the end, when the bills reach the contract amount.</Text>}
                        {ahead > 0 && <Text style={styles.muted}>{moneyText(ahead)} paid ahead of approved work. It goes against the next bill.</Text>}
                        <Line label="Still to be billed" value={moneyText(s.toBeBilled) || '₹0'} />
                    </View>
                )}
                {owner && !completed && closesBySettlement({ workItems: s.works, summary: s }) && (
                    <TouchableOpacity style={styles.linkButton} onPress={() => setSettling(true)} accessibilityRole="button"><Text style={styles.link}>Final settlement</Text></TouchableOpacity>
                )}
                {owner && waiting.length > 0 && (
                    <TouchableOpacity style={styles.waiting} onPress={() => setTab('bills')} accessibilityRole="button">
                        <Ionicons name="time-outline" size={18} color={Colors.warningText} />
                        <Text style={styles.waitingText}>{waiting.length} to approve  |  {moneyText(s.waitingApproval)}</Text>
                        <Ionicons name="chevron-forward" size={16} color={Colors.warningText} />
                    </TouchableOpacity>
                )}
                {!owner && s.waitingApproval > 0 && <Text style={styles.muted}>{moneyText(s.waitingApproval)} waiting for approval, not counted yet</Text>}
            </View>

            <View style={styles.tabs}>
                {([...(laborContent ? [['labor', 'Labor']] : []), ['rates', 'Rates'], ['bills', `Bills${waiting.length ? ` (${waiting.length})` : ''}`], ['payments', 'Payments']] as [Tab, string][]).map(([k, label]) => (
                    <TouchableOpacity key={k} style={[styles.tab, tab === k && styles.tabActive]} hitSlop={{ top: 3, bottom: 3 }} onPress={() => setTab(k)} accessibilityRole="tab" accessibilityState={{ selected: tab === k }}>
                        <Text style={[styles.tabText, tab === k && styles.tabTextActive]} numberOfLines={1}>{label}</Text>
                    </TouchableOpacity>
                ))}
            </View>

            {/* The add buttons follow the tab: what you can do here is right under the tabs */}
            {(owner ? !completed : tab !== 'payments') && (
                <View style={styles.actions}>
                    {!owner && tab === 'labor' && onAddLabor && (
                        <TouchableOpacity style={styles.primary} onPress={onAddLabor} accessibilityRole="button">
                            <Ionicons name="add" size={18} color={Colors.onPrimary} /><Text style={styles.primaryText}>Add labor</Text>
                        </TouchableOpacity>
                    )}
                    {!completed && (
                        <TouchableOpacity style={!owner && tab === 'labor' ? styles.secondary : owner && s.dueNow > 0 ? styles.secondary : styles.primary} onPress={() => setBilling(true)} accessibilityRole="button">
                            <Ionicons name="add" size={18} color={(!owner && tab === 'labor') || (owner && s.dueNow > 0) ? Colors.primaryText : Colors.onPrimary} />
                            <Text style={(!owner && tab === 'labor') || (owner && s.dueNow > 0) ? styles.secondaryText : styles.primaryText}>Add work bill</Text>
                        </TouchableOpacity>
                    )}
                    {owner && !completed && (
                        <TouchableOpacity style={s.dueNow > 0 ? styles.primary : styles.secondary} onPress={() => { setAsAdvance(false); setPaying(true); }} accessibilityRole="button">
                            <Text style={s.dueNow > 0 ? styles.primaryText : styles.secondaryText}>Record payment</Text>
                        </TouchableOpacity>
                    )}
                </View>
            )}
            </View>

            {tab === 'labor' && laborContent}

            {tab !== 'labor' && (
            <View style={side}>
            {tab === 'rates' && (
                <View style={styles.list}>
                    {s.works.filter((w) => w.isActive).map((w, n) => (
                        <View key={w.id} style={[styles.item, n > 0 && styles.divider]}>
                            <View style={styles.line}>
                                <Text style={[styles.bold, { flex: 1 }]} numberOfLines={1}>{rawText(w.name)}</Text>
                                <Text style={styles.lineValue}>{moneyText(w.amount)}</Text>
                            </View>
                            <View style={styles.line}>
                                <Text style={[styles.muted, { flex: 1 }]} numberOfLines={2}>
                                    {w.unit === 'fixed' ? `Fixed amount  ·  ${moneyText(w.billedQty) || '₹0'} billed` : `${moneyText(w.rate)}/${w.unit}  ·  ${qty(w.billedQty)} of ${qty(w.qty)} ${w.unit}`}
                                </Text>
                                <Text style={styles.percent}>{percentLabel(w.billedQty, w.unit === 'fixed' ? w.amount : w.qty)}</Text>
                            </View>
                            <View style={styles.track}><View style={[styles.fill, { width: `${w.percent}%` }]} /></View>
                            {owner && w.unit !== 'fixed' && w.billedQty > 0 && (w.materialCost ?? 0) > 0 && (
                                // Real cost of the work: the contractor's bills and the material used for it, per unit (Step 19)
                                <Text style={styles.muted}>
                                    Contractor {moneyText(w.billedAmount)} ({moneyText(Math.round(w.billedAmount / w.billedQty))}/{w.unit}) + material {moneyText(w.materialCost ?? 0)} ({moneyText(Math.round((w.materialCost ?? 0) / w.billedQty))}/{w.unit}) = {moneyText(w.billedAmount + (w.materialCost ?? 0))} ({moneyText(Math.round((w.billedAmount + (w.materialCost ?? 0)) / w.billedQty))}/{w.unit})
                                </Text>
                            )}
                            {owner && !completed && (
                                <TouchableOpacity style={styles.rowLink} onPress={() => setChanging(w)} hitSlop={{ top: 6, bottom: 6 }} accessibilityRole="button" accessibilityLabel={tr(`Change ${w.name}`)}><Text style={styles.link}>Change rate or quantity</Text></TouchableOpacity>
                            )}
                        </View>
                    ))}
                    {owner && (s.materialContract ?? 0) > 0 && (
                        <Text style={[styles.muted, styles.item, styles.divider]}>{moneyText(s.materialContract ?? 0)} of material is recorded for this contract as a whole, so it is not in any single work above.</Text>
                    )}
                    {owner && (s.materialNoWork ?? 0) > 0 && (
                        <Text style={[styles.muted, styles.item, styles.divider]}>{moneyText(s.materialNoWork ?? 0)} of material used here has no work selected, so the material cost above may be low.</Text>
                    )}
                    {owner && !completed && (
                        <TouchableOpacity style={[styles.addRow, styles.divider]} onPress={() => setChanging('new')} accessibilityRole="button">
                            <Ionicons name="add" size={18} color={Colors.primaryText} />
                            <Text style={styles.addRowText}>Add work</Text>
                        </TouchableOpacity>
                    )}
                </View>
            )}

            {tab === 'bills' && (bills.length === 0 ? <Empty icon="receipt-outline" text="No work bills yet." /> : (
                <View style={styles.list}>
                    {bills.map((b, n) => {
                        const tone = toneOf(b.status);
                        return (
                            <View key={b._id} style={[styles.item, n > 0 && styles.divider]}>
                                <View style={styles.line}>
                                    <Text style={[styles.bold, { flex: 1 }]}>{shortDate(b.billDate, true)}</Text>
                                    <Text style={styles.bold}>{moneyText(b.total)}</Text>
                                </View>
                                <View style={[styles.badge, { backgroundColor: tone.back }]}>
                                    <Text style={[styles.badgeText, { color: tone.text }]}>{STATUS_WORDS[b.status] ?? b.status}</Text>
                                </View>
                                {b.items.map((i, k) => (
                                    <Text key={k} style={styles.muted}>
                                        {rawText(i.name)}: {moneyText(i.amount)}{i.unit === 'fixed' ? '' : ` (${qty(i.qty ?? 0)} ${i.unit})`}
                                        {i.sentAmount !== undefined && i.sentAmount !== i.amount ? `, sent ${moneyText(i.sentAmount)}` : ''}
                                    </Text>
                                ))}
                                {b.sentTotal !== undefined && b.sentTotal !== b.total && b.status !== 'submitted' && b.status !== 'rejected' && (
                                    <Text style={styles.muted}>Sent {moneyText(b.sentTotal)}, approved {moneyText(b.total)}</Text>
                                )}
                                {!!b.note && <Text style={styles.muted}>{rawText(b.note)}</Text>}
                                {b.status === 'rejected' && !!b.rejectReason && <Text style={styles.error}>Rejected: {b.rejectReason}</Text>}
                                {owner && b.status === 'submitted' && (
                                    <TouchableOpacity style={[styles.secondary, { flex: 0, marginTop: 6 }]} onPress={() => setAnswering(b)} accessibilityRole="button" accessibilityLabel={tr("Approve or reject this bill")}>
                                        <Text style={styles.secondaryText}>Approve or reject</Text>
                                    </TouchableOpacity>
                                )}
                            </View>
                        );
                    })}
                </View>
            ))}

            {tab === 'payments' && (payments.length === 0 ? <Empty icon="wallet-outline" text="No payments yet." /> : (
                <View style={styles.list}>
                    {[...payments].reverse().map((p, n) => (
                        <View key={p._id ?? n} style={[styles.payRow, n > 0 && styles.divider]}>
                            <View style={{ flex: 1, gap: 2 }}>
                                <Text style={styles.payMethod}>{paymentWords(p.paymentType)}</Text>
                                <Text style={styles.muted} numberOfLines={2}>{shortDate(p.paymentDate, true)}{p.notes ? <>{'  ·  '}{rawText(p.notes)}</> : null}</Text>
                            </View>
                            <Text style={styles.payAmount}>{moneyText(Math.round(p.amount * 100))}</Text>
                        </View>
                    ))}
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
                    subtitle={typedText(siteName)}
                    duePaise={!asAdvance && s.dueNow > 0 ? s.dueNow : balance}
                    dueWords={!asAdvance && s.dueNow > 0 ? 'owed' : 'left in the contract'}
                    initialAmountPaise={asAdvance ? 0 : s.dueNow}
                    projectId={projectId}
                    allowAboveDue={asAdvance}
                    askNextDate={!asAdvance && s.dueNow > 0}
                    top={
                        <View style={{ gap: 8 }}>
                            <View style={styles.kinds} accessibilityRole="radiogroup">
                                {([[false, 'For work done'], [true, 'Advance']] as const).map(([value, label]) => (
                                    <TouchableOpacity key={label} style={[styles.kind, asAdvance === value && styles.kindActive]} onPress={() => setAsAdvance(value)} accessibilityRole="radio" accessibilityState={{ checked: asAdvance === value }}>
                                        <Text style={[styles.kindText, asAdvance === value && styles.kindTextActive]}>{label}</Text>
                                    </TouchableOpacity>
                                ))}
                            </View>
                            <Text style={styles.muted}>{asAdvance ? 'On top of the work bills. It counts toward the contract amount.' : s.dueNow > 0 ? 'Pays the approved work bills, oldest first.' : 'No approved bill is due. This goes against the next bill.'}</Text>
                        </View>
                    }
                    confirmFirst={(input) => (asAdvance && input.amountPaise > balance ? `This is ${moneyText(input.amountPaise - balance)} more than what is left in the contract.` : null)}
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
    const [typed, setTyped] = useState<Record<string, string>>(() => Object.fromEntries(bill.items.map((i) => [String(i.workItemId), String(i.amount / 100)])));
    const [reason, setReason] = useState('');
    const [planReason, setPlanReason] = useState('');
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const requestId = useRef(newRequestId('approve'));

    const act = async (kind: 'approve' | 'reject') => {
        if (busy) return;
        setError(null);
        const corrections: Array<{ workItemId: string; amount: number }> = [];
        if (kind === 'approve') {
            for (const i of bill.items) {
                const paise = parseRupeesToPaise(typed[String(i.workItemId)]);
                if (paise === null || paise <= 0) return setError(`Enter the amount for ${i.name}`);
                if (paise !== i.amount) corrections.push({ workItemId: String(i.workItemId), amount: paise });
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
                    <Pressable onPress={onClose} hitSlop={8} accessibilityRole="button" accessibilityLabel={tr("Close")}><Ionicons name="close" size={24} color={Colors.textSecondary} /></Pressable>
                </View>
                <ScrollView contentContainerStyle={{ gap: 10, paddingBottom: 30 }} keyboardShouldPersistTaps="handled">
                    <Text style={styles.muted}>Check the work. You can correct the amount; both numbers are kept.</Text>
                    {bill.items.map((i) => (
                        <View key={String(i.workItemId)} style={styles.work}>
                            <Text style={styles.bold}>{rawText(i.name)}</Text>
                            <Text style={styles.muted}>Sent {moneyText(i.amount)}{i.unit === 'fixed' ? '' : ` (${qty(i.qty ?? 0)} ${i.unit})`}</Text>
                            <TextInput
                                style={styles.input}
                                value={typed[String(i.workItemId)]}
                                onChangeText={(t) => setTyped((p) => ({ ...p, [String(i.workItemId)]: t.replace(/[^0-9.,]/g, '') }))}
                                keyboardType="decimal-pad"
                                accessibilityLabel={tr(`Approved amount in rupees for ${i.name}`)}
                            />
                        </View>
                    ))}
                    <TextInput style={styles.input} value={planReason} onChangeText={setPlanReason} placeholder="Only if above the plan: why" placeholderTextColor={Colors.textTertiary} accessibilityLabel={tr("Reason for going above the plan")} />
                    <TouchableOpacity style={[styles.primary, busy && { opacity: 0.6 }]} onPress={() => act('approve')} disabled={busy} accessibilityRole="button"><Text style={styles.primaryText}>Approve</Text></TouchableOpacity>
                    <TextInput style={styles.input} value={reason} onChangeText={setReason} placeholder="To reject: why" placeholderTextColor={Colors.textTertiary} accessibilityLabel={tr("Reason for rejecting")} />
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
                    <Pressable onPress={onClose} hitSlop={8} accessibilityRole="button" accessibilityLabel={tr("Close")}><Ionicons name="close" size={24} color={Colors.textSecondary} /></Pressable>
                </View>
                {fresh && (
                    <>
                        <TextInput style={styles.input} value={name} onChangeText={setName} placeholder="Work, e.g. Painting" placeholderTextColor={Colors.textTertiary} accessibilityLabel={tr("Work name")} />
                        <View style={styles.chips}>
                            {UNITS.map((u) => (
                                <TouchableOpacity key={u.key} style={[styles.chip, unit === u.key && styles.chipActive]} onPress={() => setUnit(u.key)} accessibilityRole="radio" accessibilityState={{ checked: unit === u.key }}>
                                    <Text style={[styles.chipText, unit === u.key && styles.chipTextActive]}>{u.label}</Text>
                                </TouchableOpacity>
                            ))}
                        </View>
                    </>
                )}
                {!fixed && <TextInput style={styles.input} value={qtyText} onChangeText={(t) => setQtyText(t.replace(/[^0-9.,]/g, ''))} keyboardType="decimal-pad" placeholder="Planned quantity" placeholderTextColor={Colors.textTertiary} accessibilityLabel={tr("Planned quantity")} />}
                <TextInput style={styles.input} value={rateText} onChangeText={(t) => setRateText(t.replace(/[^0-9.,]/g, ''))} keyboardType="decimal-pad" placeholder={fixed ? 'Amount (₹)' : 'Rate (₹ per unit)'} placeholderTextColor={Colors.textTertiary} accessibilityLabel={tr(fixed ? 'Amount in rupees' : 'Rate in rupees')} />
                <TextInput style={styles.input} value={reason} onChangeText={setReason} placeholder="Why (needed after the first bill)" placeholderTextColor={Colors.textTertiary} accessibilityLabel={tr("Reason")} />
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
                setMessage(`Security money given back: ${moneyText(res.released ?? 0)}. Advance used: ${moneyText(res.advanceUsed ?? 0)}. Now due: ${moneyText(res.due ?? 0)}. Pay it, then complete the contract.`);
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

    const toPay = Math.max(0, summary.dueNow + summary.held - summary.advance);
    return (
        <Modal visible animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
            <View style={styles.sheet}>
                <View style={styles.line}>
                    <Text style={styles.title}>Final settlement</Text>
                    <Pressable onPress={onClose} hitSlop={8} accessibilityRole="button" accessibilityLabel={tr("Close")}><Ionicons name="close" size={24} color={Colors.textSecondary} /></Pressable>
                </View>
                <Text style={styles.muted}>1. Give back the security money{summary.held > 0 ? ` (${moneyText(summary.held)})` : ''}. The advance is used on what is due{summary.advance > 0 ? ` (${moneyText(summary.advance)})` : ''}.</Text>
                <TouchableOpacity style={[styles.secondary, busy && { opacity: 0.6 }]} onPress={() => run({ action: 'release' })} disabled={busy} accessibilityRole="button"><Text style={styles.secondaryText}>{summary.held > 0 || summary.advance === 0 ? 'Give back security money' : 'Use the advance'}</Text></TouchableOpacity>
                <Text style={styles.muted}>2. Pay what is still due ({moneyText(toPay)}). Work not billed is closed: it is not owed.</Text>
                <Text style={styles.muted}>3. Complete. To close a balance without paying it, give a reason (owner or admin).</Text>
                <TextInput style={styles.input} value={reason} onChangeText={setReason} placeholder="Reason, only to close a balance" placeholderTextColor={Colors.textTertiary} accessibilityLabel={tr("Reason to close a balance")} />
                <TouchableOpacity style={[styles.primary, busy && { opacity: 0.6 }]} onPress={() => run({ action: 'complete', closeReason: reason.trim() || undefined })} disabled={busy} accessibilityRole="button"><Text style={styles.primaryText}>Complete the contract</Text></TouchableOpacity>
                {!!message && <Text style={styles.muted}>{message}</Text>}
            </View>
        </Modal>
    );
};

const styles = themed(() => StyleSheet.create({
    card: { backgroundColor: Colors.surface, borderRadius: 14, borderWidth: 1, borderColor: Colors.border, padding: 14, gap: 6 },
    line: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
    lineLabel: { fontSize: 14, color: Colors.textSecondary },
    lineValue: { fontSize: 14, fontWeight: '700', color: Colors.textPrimary },
    bold: { fontWeight: '800', color: Colors.textPrimary, fontSize: 15 },
    muted: { fontSize: 13, color: Colors.textSecondary },
    summary: { backgroundColor: Colors.surface, borderRadius: 14, borderWidth: 1, borderColor: Colors.border, paddingHorizontal: 16, paddingTop: 14, paddingBottom: 4, gap: 10 },
    summaryRow: { flexDirection: 'row', alignItems: 'flex-end', gap: 10 },
    statLabel: { fontSize: 12, color: Colors.textSecondary, marginBottom: 2 },
    statDue: { fontSize: 24, fontWeight: '800', color: Colors.textPrimary },
    statValue: { fontSize: 16, fontWeight: '700', color: Colors.textPrimary, lineHeight: 28 },
    advance: { flexDirection: 'row', alignItems: 'center', gap: 6 },
    advanceText: { flex: 1, fontSize: 14, fontWeight: '600', color: Colors.primaryText },
    kinds: { flexDirection: 'row', gap: 8 },
    kind: { flex: 1, minHeight: 46, paddingHorizontal: 10, borderRadius: 12, borderWidth: 1, borderColor: Colors.border, backgroundColor: Colors.surface, alignItems: 'center', justifyContent: 'center' },
    kindActive: { borderColor: Colors.primary, backgroundColor: Colors.primaryLight },
    kindText: { fontSize: 15, fontWeight: '600', color: Colors.textSecondary },
    kindTextActive: { color: Colors.primaryText, fontWeight: '700' },
    detailsToggle: { flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 40 },
    actions: { flexDirection: 'row', gap: 8 },
    waiting: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 44, paddingHorizontal: 12, borderRadius: 10, borderWidth: 1, borderColor: Colors.warningText, marginTop: 6 },
    waitingText: { flex: 1, fontSize: 13, fontWeight: '700', color: Colors.warningText },
    list: { backgroundColor: Colors.surface, borderRadius: 14, borderWidth: 1, borderColor: Colors.border, paddingHorizontal: 16 },
    item: { paddingVertical: 14, gap: 6 },
    divider: { borderTopWidth: 1, borderTopColor: Colors.borderLight },
    percent: { fontSize: 12, fontWeight: '700', color: Colors.textPrimary },
    rowLink: { alignSelf: 'flex-start', minHeight: 32, justifyContent: 'center' },
    addRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 4, minHeight: 48 },
    addRowText: { fontSize: 14, fontWeight: '700', color: Colors.primaryText },
    badge: { alignSelf: 'flex-start', borderRadius: 8, paddingHorizontal: 8, paddingVertical: 3 },
    badgeText: { fontSize: 11, fontWeight: '700' },
    payRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 14 },
    payMethod: { fontSize: 14, fontWeight: '700', color: Colors.textPrimary },
    payAmount: { fontSize: 15, fontWeight: '800', color: Colors.textPrimary },
    empty: { alignItems: 'center', gap: 8, paddingVertical: 28, backgroundColor: Colors.surface, borderRadius: 14, borderWidth: 1, borderColor: Colors.border },
    linkButton: { minHeight: 44, justifyContent: 'center', alignItems: 'center' },
    primary: { flex: 1, flexDirection: 'row', gap: 4, justifyContent: 'center', backgroundColor: Colors.primaryText, borderRadius: 12, alignItems: 'center', paddingVertical: 12, minHeight: 44 },
    primaryText: { fontSize: 15, fontWeight: '700', color: Colors.onPrimary },
    secondary: { flex: 1, flexDirection: 'row', gap: 4, justifyContent: 'center', minHeight: 44, borderWidth: 1, borderColor: Colors.primaryText, borderRadius: 12, alignItems: 'center', paddingVertical: 12 },
    secondaryText: { fontSize: 15, fontWeight: '700', color: Colors.primaryText },
    link: { fontSize: 13, fontWeight: '700', color: Colors.primaryText },
    tabs: { flexDirection: 'row', gap: 2, padding: 3, borderRadius: 12, backgroundColor: Colors.fill },
    tab: { flex: 1, alignItems: 'center', justifyContent: 'center', minHeight: 40, borderRadius: 9 },
    tabActive: { backgroundColor: Colors.surface, elevation: 1, shadowColor: '#000', shadowOpacity: 0.08, shadowRadius: 3, shadowOffset: { width: 0, height: 1 } },
    tabText: { fontSize: 13, fontWeight: '600', color: Colors.textSecondary },
    tabTextActive: { color: Colors.primaryText, fontWeight: '700' },
    work: { gap: 6, paddingVertical: 10, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: Colors.border },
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
