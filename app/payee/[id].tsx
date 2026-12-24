import RecordPaymentSheet from '@/components/payments/RecordPaymentSheet';
import { signalError, signalSuccess } from '@/components/auth/AuthUI';
import { Colors, themed } from '@/constants/theme';
import { VENDOR_MODULE } from '@/constants/features';
import { getClientId } from '@/functions/clientId';
import { editPayee, fetchPayeeAccount, fetchPayeesPage, mergePayee, payBatches } from '@/functions/payments';
import { isAdmin, useUser } from '@/hooks/useUser';
import {
    materialLine,
    mergeChoices,
    payeeHref,
    statementHtml,
    telUrl,
    upiPayUrl,
    whatsappUrl,
} from '@/utils/payeeAccount';
import {
    methodLabel,
    moneyText,
    paymentLine,
    shortDate,
    type PayeeAccount,
    type PayeeRow,
} from '@/utils/payments';
import { printPdfToFile } from '@/utils/printPdf';
import { serverMessage } from '@/utils/serverMessage';
import { Ionicons } from '@expo/vector-icons';
import * as Sharing from 'expo-sharing';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import React, { useCallback, useState } from 'react';
import { Alert, rawText, Text, TextInput, toast, tr, typedText } from '@/i18n/native';
import {
    ActionSheetIOS,
    ActivityIndicator,
    Linking,
    Modal,
    Platform,
    Pressable,
    ScrollView,
    StyleSheet,
    TouchableOpacity,
    View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

// One vendor's account (payments plan, Step 14): what is due, by site, the materials bought,
// the bills and the payments. Call, WhatsApp, UPI and a statement to share. The owner or an
// admin can join this vendor with another one. Paying goes through the shared Record payment sheet.

type Paying = { projectId: string; projectName?: string; due: number; batchIds: string[] };

export default function PayeeAccountScreen() {
    const router = useRouter();
    const { id } = useLocalSearchParams<{ id: string }>();
    const { user } = useUser();
    const admin = isAdmin(user);

    const [account, setAccount] = useState<PayeeAccount | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [paying, setPaying] = useState<Paying | null>(null);
    const [choosingSite, setChoosingSite] = useState(false);
    const [merging, setMerging] = useState(false);
    const [sharing, setSharing] = useState(false);

    const load = useCallback(async () => {
        try {
            setAccount(await fetchPayeeAccount(String(id)));
            setError(null);
        } catch (e) {
            setError(serverMessage(e, 'Could not load this vendor.'));
        }
    }, [id]);

    useFocusEffect(
        useCallback(() => {
            load();
        }, [load])
    );

    // A shop on Xsite has its own screen with orders and the connection
    const shopHref = account?.payee.vendorId ? payeeHref(account.payee) : null;

    // A contractor is paid on the contractor page of the site: that is where the contracts and bills are
    const isContractor = account?.payee.type === 'contractor';
    const contractSites = isContractor ? account.dueBySite.filter((s) => s.due > 0) : [];
    const openContractorPage = async (site: { projectId: string; projectName?: string }) => {
        const clientId = await getClientId();
        router.push({ pathname: '/contractor', params: { projectId: site.projectId, clientId: clientId ?? '', projectName: site.projectName ?? '' } } as never);
    };

    const startPay = () => {
        if (!account) return;
        if (isContractor) {
            if (contractSites.length === 1) openContractorPage(contractSites[0]);
            else setChoosingSite(true);
            return;
        }
        if (account.payTargets.length === 1) setPaying(account.payTargets[0]);
        else if (account.payTargets.length > 1) setChoosingSite(true);
    };

    const share = async () => {
        if (!account || sharing) return;
        setSharing(true);
        try {
            const full = await fetchPayeeAccount(account.payee.id, { limit: 100 });
            const html = statementHtml({
                name: full.payee.name,
                phone: full.payee.phone,
                balance: full.balance,
                bills: full.bills.items.map((b) => ({
                    date: shortDate(b.billDate, true),
                    label: b.billNo ? `Bill ${b.billNo}` : b.kind,
                    site: b.projectName,
                    total: b.total,
                    due: b.due,
                })),
                payments: full.payments.items
                    .filter((p) => !p.isReversal && !p.reversed)
                    .map((p) => ({ date: shortDate(p.date, true), method: methodLabel(p.method), amount: p.amount, note: p.reference || p.note })),
                dateText: shortDate(new Date(), true),
            });
            const uri = await printPdfToFile(html, `statement-${full.payee.name.replace(/[^a-z0-9]+/gi, '-')}.pdf`);
            if (await Sharing.isAvailableAsync()) await Sharing.shareAsync(uri, { mimeType: 'application/pdf', UTI: 'com.adobe.pdf', dialogTitle: `Statement: ${full.payee.name}` });
            else toast.error('Sharing is not available on this phone.');
        } catch (e) {
            toast.error(serverMessage(e, 'Could not make the statement.'));
        } finally {
            setSharing(false);
        }
    };

    const open = (url: string | null, whenMissing: string) => {
        if (!url) return toast.error(whenMissing);
        Linking.openURL(url).catch(() => toast.error('Could not open that on this phone.'));
    };

    const askEdit = () => {
        if (!account) return;
        Alert.prompt?.(
            'Rename vendor',
            undefined,
            async (name) => {
                if (!name?.trim()) return;
                try {
                    await editPayee(account.payee.id, { name: name.trim() });
                    load();
                } catch (e) {
                    signalError(serverMessage(e, 'Could not rename the vendor.'));
                }
            },
            'plain-text',
            account.payee.name
        );
    };

    const menu = () => {
        const options = ['Join with another vendor', ...(Platform.OS === 'ios' ? ['Rename'] : []), 'Cancel'];
        const run = (i: number) => {
            if (options[i] === 'Join with another vendor') setMerging(true);
            else if (options[i] === 'Rename') askEdit();
        };
        if (Platform.OS === 'ios') ActionSheetIOS.showActionSheetWithOptions({ options: options.map((o) => tr(o)), cancelButtonIndex: options.length - 1 }, run);
        else setMerging(true);
    };

    const due = account?.balance.due ?? 0;
    const upi = account ? upiPayUrl(account.payee.upiId, account.payee.name, due) : null;
    const siteBills = paying && account ? account.bills.items.filter((b) => b.projectId === paying.projectId && b.due > 0 && b.status === 'open') : [];

    return (
        <SafeAreaView style={styles.container} edges={['top', 'left', 'right']}>
            <View style={styles.topBar}>
                <Pressable onPress={() => router.back()} style={styles.backButton} accessibilityRole="button" accessibilityLabel={tr("Back")}>
                    <Ionicons name="chevron-back" size={24} color={Colors.textPrimary} />
                </Pressable>
                <Text style={styles.topTitle} numberOfLines={1} accessibilityRole="header">{rawText(account?.payee.name) ?? 'Vendor'}</Text>
                {admin && !!account && (
                    <Pressable onPress={menu} hitSlop={8} accessibilityRole="button" accessibilityLabel={tr("More")}>
                        <Ionicons name="ellipsis-horizontal" size={22} color={Colors.textPrimary} />
                    </Pressable>
                )}
            </View>

            {!account && !error && <ActivityIndicator style={{ marginTop: 40 }} color={Colors.primaryText} />}
            {!account && !!error && (
                <View style={styles.centered}>
                    <Ionicons name="alert-circle-outline" size={26} color={Colors.errorText} />
                    <Text style={styles.body}>{error}</Text>
                    <TouchableOpacity onPress={load} accessibilityRole="button" accessibilityLabel={tr("Try again")}><Text style={styles.link}>Try again</Text></TouchableOpacity>
                </View>
            )}

            {!!account && (
                <ScrollView contentContainerStyle={styles.content}>
                    {!!shopHref && (
                        <TouchableOpacity style={styles.shopNote} onPress={() => router.replace(shopHref as never)} accessibilityRole="button">
                            <Ionicons name="storefront-outline" size={18} color={Colors.primaryText} />
                            <Text style={styles.shopNoteText}>{VENDOR_MODULE ? 'This shop is on Xsite. Open it to order and see its orders.' : 'This shop is on Xsite. Open it to see its orders and pay.'}</Text>
                        </TouchableOpacity>
                    )}

                    <View style={styles.card}>
                        <Text style={styles.label}>YOU OWE</Text>
                        <Text style={[styles.big, due === 0 && { color: Colors.successText }]}>{due > 0 ? moneyText(due) : 'Settled'}</Text>
                        <Text style={styles.meta}>
                            Billed {moneyText(account.balance.billed) || '₹0'} · Paid {moneyText(account.balance.paid) || '₹0'}
                            {account.balance.advance > 0 ? ` · Advance ${moneyText(account.balance.advance)}` : ''}
                        </Text>
                        {account.balance.awaitingApproval > 0 && <Text style={styles.meta}>Waiting for approval {moneyText(account.balance.awaitingApproval)}</Text>}
                        {!!account.payee.phone && <Text style={styles.meta}>{account.payee.phone}</Text>}
                        {!!account.payee.upiId && <Text style={styles.meta}>UPI {account.payee.upiId}</Text>}

                        {(account.payTargets.length > 0 || contractSites.length > 0) && (
                            <TouchableOpacity style={styles.pay} onPress={startPay} accessibilityRole="button" accessibilityLabel={tr("Record a payment")}>
                                <Text style={styles.payText}>Record payment</Text>
                            </TouchableOpacity>
                        )}
                        <View style={styles.actions}>
                            {!!account.payee.phone && <Action icon="call-outline" label="Call" onPress={() => open(telUrl(account.payee.phone), 'No phone number saved.')} />}
                            {!!account.payee.phone && <Action icon="logo-whatsapp" label="WhatsApp" onPress={() => open(whatsappUrl(account.payee.phone), 'This number cannot be used on WhatsApp.')} />}
                            {!!upi && <Action icon="phone-portrait-outline" label="Pay by UPI" onPress={() => open(upi, 'No UPI id saved.')} />}
                            <Action icon="share-outline" label={sharing ? 'Making…' : 'Statement'} onPress={share} />
                        </View>
                    </View>

                    {account.dueBySite.length > 0 && (
                        <Section title="BY SITE">
                            {account.dueBySite.map((s) => (
                                <View key={s.projectId} style={styles.line}>
                                    <Text style={styles.lineName} numberOfLines={1}>{rawText(s.projectName) ?? 'Site'}</Text>
                                    <Text style={[styles.lineAmount, s.due === 0 && { color: Colors.successText }]}>{s.due > 0 ? `${moneyText(s.due)} due` : 'Settled'}</Text>
                                </View>
                            ))}
                        </Section>
                    )}

                    {account.materials.length > 0 && (
                        <Section title="MATERIALS BOUGHT">
                            {account.materials.map((m, i) => (
                                <View key={`${m.name}-${m.unit}-${i}`} style={styles.line}>
                                    <Text style={styles.lineName} numberOfLines={1}>{materialLine(m)}</Text>
                                    <Text style={styles.lineAmount}>{moneyText(m.amount)}</Text>
                                </View>
                            ))}
                        </Section>
                    )}

                    <Section title={`BILLS (${account.bills.total})`}>
                        {account.bills.items.length === 0 && <Text style={styles.meta}>No bills yet.</Text>}
                        {account.bills.items.map((b) => (
                            <View key={b.id} style={styles.line}>
                                <View style={{ flex: 1 }}>
                                    <Text style={styles.lineName} numberOfLines={1}>{b.billNo ? `Bill ${b.billNo}` : b.kind} · {shortDate(b.billDate, true)}</Text>
                                    <Text style={styles.meta} numberOfLines={1}>{rawText(b.projectName) ?? ''}{b.status === 'void' ? ' · cancelled' : ''}</Text>
                                </View>
                                <View style={{ alignItems: 'flex-end' }}>
                                    <Text style={styles.lineAmount}>{moneyText(b.total)}</Text>
                                    <Text style={[styles.meta, b.due === 0 && { color: Colors.successText }]}>{b.due > 0 ? `${moneyText(b.due)} due` : 'Paid'}</Text>
                                </View>
                            </View>
                        ))}
                    </Section>

                    <Section title={`PAYMENTS (${account.payments.total})`}>
                        {account.payments.items.length === 0 && <Text style={styles.meta}>No payments yet.</Text>}
                        {account.payments.items.map((p) => (
                            <TouchableOpacity key={p.id} style={styles.line} onPress={() => router.push(`/payment/${p.id}` as never)} accessibilityRole="button" accessibilityLabel={tr(`Open payment of ${moneyText(p.amount)}`)}>
                                <Text style={[styles.meta, { flex: 1 }]} numberOfLines={1}>{paymentLine(p)}</Text>
                                <Text style={[styles.lineAmount, (p.reversed || p.isReversal) && styles.struck]}>{p.isReversal ? '-' : ''}{moneyText(p.amount)}</Text>
                            </TouchableOpacity>
                        ))}
                    </Section>
                </ScrollView>
            )}

            {/* Which site, when this vendor is owed on several */}
            <Modal visible={choosingSite} transparent animationType="fade" onRequestClose={() => setChoosingSite(false)}>
                <Pressable style={styles.backdrop} onPress={() => setChoosingSite(false)}>
                    <View style={styles.dialog}>
                        <Text style={styles.dialogTitle}>Pay for which site?</Text>
                        {(isContractor ? contractSites : account?.payTargets ?? []).map((t) => (
                            <TouchableOpacity key={t.projectId} style={styles.line} onPress={() => { setChoosingSite(false); if (isContractor) openContractorPage(t); else setPaying(t as Paying); }} accessibilityRole="button">
                                <Text style={styles.lineName}>{rawText(t.projectName) ?? 'Site'}</Text>
                                <Text style={styles.lineAmount}>{moneyText(t.due)}</Text>
                            </TouchableOpacity>
                        ))}
                    </View>
                </Pressable>
            </Modal>

            {!!paying && !!account && (
                <RecordPaymentSheet
                    visible
                    payeeName={account.payee.name}
                    subtitle={typedText(paying.projectName)}
                    duePaise={paying.due}
                    projectId={paying.projectId}
                    bills={siteBills.map((b) => ({ id: b.id, label: b.billNo ? `Bill ${b.billNo}` : b.kind, due: b.due, date: b.billDate }))}
                    submit={async (input) => {
                        const clientId = await getClientId();
                        if (!clientId) return { ok: false, message: 'Missing company information.', status: 400 };
                        return payBatches(clientId, paying.projectId, paying.batchIds, input);
                    }}
                    onClose={() => setPaying(null)}
                    onSaved={({ message, warnings }) => {
                        signalSuccess(message ?? 'Payment recorded');
                        for (const w of warnings) toast.warning(w);
                        setPaying(null);
                        load();
                    }}
                    onRefresh={load}
                />
            )}

            {!!account && (
                <MergeModal
                    visible={merging}
                    selfId={account.payee.id}
                    selfName={account.payee.name}
                    onClose={() => setMerging(false)}
                    onDone={(intoId) => {
                        setMerging(false);
                        signalSuccess('Vendors joined');
                        router.replace(`/payee/${intoId}` as never);
                    }}
                />
            )}
        </SafeAreaView>
    );
}

const Section = ({ title, children }: { title: string; children: React.ReactNode }) => (
    <View style={styles.card}>
        <Text style={styles.label}>{title}</Text>
        {children}
    </View>
);

const Action = ({ icon, label, onPress }: { icon: keyof typeof Ionicons.glyphMap; label: string; onPress: () => void }) => (
    <TouchableOpacity style={styles.action} onPress={onPress} accessibilityRole="button" accessibilityLabel={tr(label)}>
        <Ionicons name={icon} size={20} color={Colors.primaryText} />
        <Text style={styles.actionText}>{label}</Text>
    </TouchableOpacity>
);

/** Pick the vendor to join this one into: this vendor's bills and payments move over to it */
const MergeModal = ({ visible, selfId, selfName, onClose, onDone }: { visible: boolean; selfId: string; selfName: string; onClose: () => void; onDone: (intoId: string) => void }) =>
    visible ? <MergeDialog selfId={selfId} selfName={selfName} onClose={onClose} onDone={onDone} /> : null;

const MergeDialog = ({ selfId, selfName, onClose, onDone }: { selfId: string; selfName: string; onClose: () => void; onDone: (intoId: string) => void }) => {
    const [vendors, setVendors] = useState<PayeeRow[] | null>(null);
    const [query, setQuery] = useState('');
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);

    React.useEffect(() => {
        let stale = false;
        getClientId()
            .then((clientId) => {
                if (!clientId) throw new Error('Missing company information.');
                return fetchPayeesPage({ clientId, type: 'vendor', limit: 100 });
            })
            .then((page) => !stale && setVendors(page.items))
            .catch((e) => !stale && setError(serverMessage(e, 'Could not load the vendors.')));
        return () => {
            stale = true;
        };
    }, []);

    const choose = (target: PayeeRow) => {
        Alert.alert(
            'Join vendors?',
            `${selfName} will be joined into ${target.name}. Their bills and payments move to ${target.name}. This cannot be undone.`,
            [
                { text: 'Cancel', style: 'cancel' },
                {
                    text: 'Join',
                    style: 'destructive',
                    onPress: async () => {
                        setBusy(true);
                        try {
                            await mergePayee(selfId, target.id);
                            onDone(target.id);
                        } catch (e) {
                            setError(serverMessage(e, 'Could not join the vendors.'));
                            setBusy(false);
                        }
                    },
                },
            ]
        );
    };

    const list = vendors ? mergeChoices(vendors, selfId, query) : [];
    return (
        <Modal visible animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
            <SafeAreaView style={styles.container}>
                <View style={styles.topBar}>
                    <Text style={styles.topTitle}>Join with another vendor</Text>
                    <Pressable onPress={onClose} hitSlop={8} accessibilityRole="button" accessibilityLabel={tr("Close")}><Ionicons name="close" size={24} color={Colors.textSecondary} /></Pressable>
                </View>
                <View style={{ paddingHorizontal: 16, gap: 8 }}>
                    <Text style={styles.meta}>Same vendor saved twice? Pick the one to keep.</Text>
                    <TextInput value={query} onChangeText={setQuery} placeholder="Search vendors" placeholderTextColor={Colors.textTertiary} style={styles.input} accessibilityLabel={tr("Search vendors")} />
                    {!!error && <Text style={styles.errorText}>{error}</Text>}
                </View>
                {!vendors && !error && <ActivityIndicator style={{ marginTop: 24 }} color={Colors.primaryText} />}
                <ScrollView contentContainerStyle={{ padding: 16 }} keyboardShouldPersistTaps="handled">
                    {list.map((v) => (
                        <TouchableOpacity key={v.id} style={styles.line} disabled={busy} onPress={() => choose(v)} accessibilityRole="button" accessibilityLabel={tr(`Join into ${v.name}`)}>
                            <Text style={styles.lineName}>{rawText(v.name)}</Text>
                            <Text style={styles.meta}>{v.balance.due > 0 ? `${moneyText(v.balance.due)} due` : ''}</Text>
                        </TouchableOpacity>
                    ))}
                    {!!vendors && list.length === 0 && <Text style={styles.meta}>No other vendor to join.</Text>}
                </ScrollView>
            </SafeAreaView>
        </Modal>
    );
};

const styles = themed(() => StyleSheet.create({
    container: { flex: 1, backgroundColor: Colors.background },
    topBar: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, paddingVertical: 10 },
    backButton: { padding: 4 },
    topTitle: { flex: 1, fontSize: 18, fontWeight: '700', color: Colors.textPrimary },
    centered: { alignItems: 'center', gap: 10, padding: 32 },
    body: { fontSize: 14, color: Colors.textSecondary, textAlign: 'center' },
    link: { fontSize: 14, fontWeight: '700', color: Colors.primaryText },
    content: { padding: 16, gap: 12, paddingBottom: 40 },
    card: { backgroundColor: Colors.surface, borderRadius: 14, borderWidth: 1, borderColor: Colors.border, padding: 14, gap: 6 },
    label: { fontSize: 11, fontWeight: '700', letterSpacing: 0.5, color: Colors.textSecondary },
    big: { fontSize: 28, fontWeight: '800', color: Colors.textPrimary },
    meta: { fontSize: 12, color: Colors.textSecondary },
    pay: { backgroundColor: Colors.primaryText, borderRadius: 12, alignItems: 'center', paddingVertical: 12, marginTop: 8 },
    payText: { fontSize: 15, fontWeight: '700', color: Colors.onPrimary },
    actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 8 },
    action: { flexDirection: 'row', alignItems: 'center', gap: 6, borderWidth: 1, borderColor: Colors.border, borderRadius: 10, paddingVertical: 8, paddingHorizontal: 12 },
    actionText: { fontSize: 13, fontWeight: '600', color: Colors.primaryText },
    line: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 8, paddingVertical: 8 },
    lineName: { flex: 1, fontSize: 14, color: Colors.textPrimary },
    lineAmount: { fontSize: 14, fontWeight: '700', color: Colors.textPrimary },
    struck: { textDecorationLine: 'line-through', color: Colors.textTertiary },
    shopNote: { flexDirection: 'row', gap: 8, alignItems: 'center', backgroundColor: Colors.surface, borderRadius: 12, borderWidth: 1, borderColor: Colors.border, padding: 12 },
    shopNoteText: { flex: 1, fontSize: 13, color: Colors.textPrimary },
    backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.4)', justifyContent: 'center', padding: 24 },
    dialog: { backgroundColor: Colors.background, borderRadius: 14, padding: 16, gap: 4 },
    dialogTitle: { fontSize: 16, fontWeight: '700', color: Colors.textPrimary, marginBottom: 6 },
    input: { borderWidth: 1, borderColor: Colors.border, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10, fontSize: 15, color: Colors.textPrimary, backgroundColor: Colors.surface },
    errorText: { fontSize: 13, color: Colors.errorText },
}));
