import CostSummaryProjectPicker from '@/components/CostSummaryProjectPicker';
import PayeeListRow from '@/components/payments/PayeeListRow';
import { payeeHref } from '@/utils/payeeAccount';
import PaymentListRow from '@/components/payments/PaymentListRow';
import { Colors, themed } from '@/constants/theme';
import { getClientId } from '@/functions/clientId';
import {
    fetchOtherCostsPage,
    fetchPayeesPage,
    fetchPaymentsOverview,
    fetchPaymentsPage,
    loadAllPages,
} from '@/functions/payments';
import { getProjectData } from '@/functions/project';
import { isStaff, useUser } from '@/hooks/useUser';
import { Project } from '@/types/project';
import { serverMessage } from '@/utils/serverMessage';
import {
    appendPage,
    groupToPay,
    METHODS,
    moneyText,
    OtherCostRow,
    OverviewAnswer,
    PageOf,
    payeesParams,
    PayeeRow,
    paymentsParams,
    PaymentRow,
    PaymentsTab,
    RANGES,
    RangeKey,
    rangeOf,
    shortDate,
    TABS,
    tabTotal,
} from '@/utils/payments';
import { exportPayments } from '@/utils/paymentsReport';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Alert, rawText, Text, TextInput, tr } from '@/i18n/native';
import {
    ActivityIndicator,
    FlatList,
    Pressable,
    RefreshControl,
    ScrollView,
    StyleSheet,
    TouchableOpacity,
    View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

// Payments (payments plan, Step 13): what you owe, what was paid, and your vendors and contractors.
// The server decides what each person may see: a login that may not see payments gets its message
// and no money at all. Opened from the Home banner, Notifications and a project's Cost Summary
// (with that site already chosen). Paying from here comes with the vendor and contractor accounts.

type Listed<T> = PageOf<T> & { sum?: number };

const errorOf = (e: unknown) => serverMessage(e, 'Could not load payments. Check your connection and try again.');
const isForbidden = (e: unknown) => (e as { response?: { status?: number } })?.response?.status === 403;

export default function PaymentsScreen() {
    const router = useRouter();
    const { user } = useUser();
    const params = useLocalSearchParams<{ projectId?: string; projectName?: string; tab?: string }>();

    const [clientId, setClientId] = useState<string | null>(null);
    const [tab, setTab] = useState<PaymentsTab>(TABS.some((t) => t.key === params.tab) ? (params.tab as PaymentsTab) : 'toPay');
    const [site, setSite] = useState<{ id: string | null; name: string }>({ id: params.projectId ?? null, name: params.projectName ?? 'All sites' });
    const [method, setMethod] = useState<string | null>(null);
    const [range, setRange] = useState<RangeKey>('all');
    const [search, setSearch] = useState('');
    const [query, setQuery] = useState('');

    const [overview, setOverview] = useState<OverviewAnswer | null>(null);
    const [paid, setPaid] = useState<Listed<PaymentRow> | null>(null);
    const [costs, setCosts] = useState<Listed<OtherCostRow> | null>(null);
    const [toPay, setToPay] = useState<PayeeRow[] | null>(null);
    const [people, setPeople] = useState<PageOf<PayeeRow> | null>(null);

    // `loadedKey` is what the screen last finished loading: it is loading while that differs from what is asked
    const [loadedKey, setLoadedKey] = useState('');
    const [noClient, setNoClient] = useState(false);
    const [loadingMore, setLoadingMore] = useState(false);
    const [refreshing, setRefreshing] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [forbidden, setForbidden] = useState(false);
    const [attempt, setAttempt] = useState(0);
    const [exporting, setExporting] = useState(false);

    const [projects, setProjects] = useState<Project[]>([]);
    const [pickerOpen, setPickerOpen] = useState(false);

    useEffect(() => {
        getClientId()
            .then((id) => (id ? setClientId(id) : setNoClient(true)))
            .catch(() => setNoClient(true));
    }, []);

    // The search box waits for a pause in typing before asking the server
    useEffect(() => {
        const t = setTimeout(() => setQuery(search), 400);
        return () => clearTimeout(t);
    }, [search]);

    const filters = useMemo(() => ({ projectId: site.id, method, range, q: query }), [site.id, method, range, query]);
    const filtersKey = JSON.stringify(filters);

    // Reload when the screen comes back (a payment may have been reversed on the detail screen)
    useFocusEffect(useCallback(() => setAttempt((n) => n + 1), []));

    const requestKey = `${clientId}|${tab}|${filtersKey}|${attempt}`;
    const loading = !noClient && loadedKey !== requestKey;

    useEffect(() => {
        if (!clientId) return;
        let stale = false;
        const parsed = JSON.parse(filtersKey) as typeof filters;
        const run = async () => {
            setError(null);
            try {
                const [ov] = await Promise.all([fetchPaymentsOverview(clientId, parsed.projectId)]);
                if (stale) return;
                setOverview(ov);
                setForbidden(false);

                if (tab === 'paid') {
                    const first = await fetchPaymentsPage(paymentsParams(clientId, parsed, 1));
                    const other = parsed.method
                        ? null
                        : await fetchOtherCostsPage({ clientId, ...(parsed.projectId ? { projectId: parsed.projectId } : {}), ...rangeOf(parsed.range ?? 'all'), page: 1, limit: 20 }).catch(() => null);
                    if (stale) return;
                    setPaid(first);
                    setCosts(other);
                } else if (tab === 'toPay') {
                    const both = await Promise.all(
                        (['vendor', 'contractor'] as const).map((type) => loadAllPages((page) => fetchPayeesPage(payeesParams(clientId, type, parsed, page)), 10))
                    );
                    if (stale) return;
                    setToPay(both.flat());
                } else {
                    const page = await fetchPayeesPage(payeesParams(clientId, tab === 'vendors' ? 'vendor' : 'contractor', parsed, 1));
                    if (stale) return;
                    setPeople(page);
                }
            } catch (e) {
                if (stale) return;
                if (isForbidden(e)) setForbidden(true);
                setError(errorOf(e));
            } finally {
                if (!stale) {
                    setLoadedKey(requestKey);
                    setRefreshing(false);
                }
            }
        };
        run();
        return () => {
            stale = true;
        };
    }, [clientId, tab, filtersKey, attempt, requestKey]);

    const loadMore = async () => {
        if (!clientId || loadingMore || loading) return;
        setLoadingMore(true);
        try {
            if (tab === 'paid' && paid?.hasMore) {
                const next = await fetchPaymentsPage(paymentsParams(clientId, filters, paid.page + 1));
                setPaid((old) => ({ ...appendPage(old, next), sum: next.sum }));
            } else if (tab === 'paid' && costs?.hasMore && !paid?.hasMore) {
                const next = await fetchOtherCostsPage({ clientId, ...(filters.projectId ? { projectId: filters.projectId } : {}), ...rangeOf(filters.range ?? 'all'), page: costs.page + 1, limit: 20 });
                setCosts((old) => ({ ...appendPage(old, next), sum: next.sum }));
            } else if ((tab === 'vendors' || tab === 'contractors') && people?.hasMore) {
                const next = await fetchPayeesPage(payeesParams(clientId, tab === 'vendors' ? 'vendor' : 'contractor', filters, people.page + 1));
                setPeople((old) => appendPage(old, next));
            }
        } catch (e) {
            Alert.alert('Could not load more', errorOf(e));
        } finally {
            setLoadingMore(false);
        }
    };

    const openPicker = async () => {
        setPickerOpen(true);
        if (projects.length > 0 || !clientId) return;
        try {
            const staffId = user && isStaff(user) ? String(user._id) : undefined;
            const list = await getProjectData(clientId, staffId, true, staffId ? 'staff' : 'admin');
            setProjects(Array.isArray(list) ? list : []);
        } catch (e) {
            Alert.alert('Could not load sites', errorOf(e));
        }
    };

    const total = tabTotal(tab, overview, paid?.sum);
    const totalLabel = tab === 'paid' ? 'Paid' : tab === 'toPay' ? 'To pay' : tab === 'vendors' ? 'Vendors owed' : 'Contractors owed';

    const doExport = (format: 'pdf' | 'xlsx') => {
        if (!clientId || exporting) return;
        setExporting(true);
        const subtitle = [site.name, RANGES.find((r) => r.key === range)?.label, method ? METHODS.find((m) => m.key === method)?.label : ''].filter(Boolean).join(' | ');
        (async () => {
            const items: (PaymentRow | PayeeRow)[] =
                tab === 'paid'
                    ? await loadAllPages((page) => fetchPaymentsPage(paymentsParams(clientId, filters, page)))
                    : tab === 'toPay'
                      ? (toPay ?? []).filter((r) => r.balance.due > 0)
                      : await loadAllPages((page) => fetchPayeesPage(payeesParams(clientId, tab === 'vendors' ? 'vendor' : 'contractor', filters, page)));
            const count = await exportPayments(format, tab, items, subtitle);
            if (count === 0) Alert.alert('Nothing to export', 'There is nothing in this list yet.');
        })()
            .catch((e) => Alert.alert('Could not create the file', errorOf(e)))
            .finally(() => setExporting(false));
    };

    // ─── What the list shows ────────────────────────────────────────────────
    type Entry =
        | { key: string; kind: 'group'; title: string; total: number }
        | { key: string; kind: 'payee'; payee: PayeeRow }
        | { key: string; kind: 'payment'; payment: PaymentRow }
        | { key: string; kind: 'costHead' }
        | { key: string; kind: 'cost'; cost: OtherCostRow };

    const entries: Entry[] = useMemo(() => {
        if (tab === 'toPay') {
            return groupToPay(toPay ?? []).flatMap<Entry>((g) => [
                { key: `g-${g.key}`, kind: 'group', title: g.title, total: g.total },
                ...g.rows.map<Entry>((r) => ({ key: `p-${r.id}`, kind: 'payee', payee: r })),
            ]);
        }
        if (tab === 'paid') {
            const rows = (paid?.items ?? []).map<Entry>((p) => ({ key: `pay-${p.id}`, kind: 'payment', payment: p }));
            const more = costs && costs.items.length > 0 && !paid?.hasMore ? [{ key: 'ch', kind: 'costHead' } as Entry, ...costs.items.map<Entry>((c) => ({ key: `c-${c.kind}-${c.id}`, kind: 'cost', cost: c }))] : [];
            return [...rows, ...more];
        }
        return (people?.items ?? []).map<Entry>((r) => ({ key: `p-${r.id}`, kind: 'payee', payee: r }));
    }, [tab, toPay, paid, costs, people]);

    if (forbidden) {
        return (
            <SafeAreaView style={styles.container} edges={['top', 'left', 'right']}>
                <View style={styles.topBar}>
                    <Pressable onPress={() => router.back()} style={styles.backButton} accessibilityRole="button" accessibilityLabel={tr("Back")}>
                        <Ionicons name="chevron-back" size={24} color={Colors.textPrimary} />
                    </Pressable>
                    <Text style={styles.topTitle}>Payments</Text>
                </View>
                <View style={styles.centered}>
                    <Ionicons name="lock-closed-outline" size={30} color={Colors.textTertiary} />
                    <Text style={styles.emptyTitle}>Payments are not open to you</Text>
                    <Text style={styles.emptyBody}>{error ?? 'Ask the owner or an admin.'}</Text>
                </View>
            </SafeAreaView>
        );
    }

    const header = (
        <View>
            <View style={styles.siteRow}>
                <TouchableOpacity style={styles.siteChip} onPress={openPicker} accessibilityRole="button" accessibilityLabel={tr(`Site: ${site.name}. Change site`)}>
                    <Ionicons name="business-outline" size={15} color={Colors.primaryText} />
                    <Text style={styles.siteChipText} numberOfLines={1}>{rawText(site.name)}</Text>
                    <Ionicons name="chevron-down" size={14} color={Colors.primaryText} />
                </TouchableOpacity>
            </View>

            <View style={styles.oweCard} accessible accessibilityLabel={tr(`You owe ${moneyText(overview?.owe)}`)}>
                <Text style={styles.oweLabel}>YOU OWE</Text>
                <Text style={styles.oweAmount}>{overview ? moneyText(overview.owe) : '…'}</Text>
                {!!overview && (
                    <Text style={styles.oweMeta}>
                        Overdue {moneyText(overview.overdue) || '₹0'}  |  Next 7 days {moneyText(overview.next7Days) || '₹0'}
                    </Text>
                )}
                {!!overview && overview.awaitingApproval > 0 && (
                    <Text style={styles.oweMeta}>Work bills waiting for approval {moneyText(overview.awaitingApproval)} (not counted above)</Text>
                )}
                {!!overview && overview.advance > 0 && <Text style={styles.oweMeta}>Paid ahead {moneyText(overview.advance)}</Text>}
            </View>

            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.tabs}>
                {TABS.map((t) => (
                    <TouchableOpacity
                        key={t.key}
                        style={[styles.tab, tab === t.key && styles.tabOn]}
                        onPress={() => setTab(t.key)}
                        accessibilityRole="tab"
                        accessibilityState={{ selected: tab === t.key }}
                    >
                        <Text style={[styles.tabText, tab === t.key && styles.tabTextOn]}>{rawText(t.title)}</Text>
                    </TouchableOpacity>
                ))}
            </ScrollView>

            {tab === 'paid' && (
                <View style={styles.filters}>
                    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow}>
                        {RANGES.map((r) => (
                            <TouchableOpacity key={r.key} style={[styles.chip, range === r.key && styles.chipOn]} onPress={() => setRange(r.key)} accessibilityRole="button">
                                <Text style={[styles.chipText, range === r.key && styles.chipTextOn]}>{r.label}</Text>
                            </TouchableOpacity>
                        ))}
                    </ScrollView>
                    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chipRow}>
                        <TouchableOpacity style={[styles.chip, method === null && styles.chipOn]} onPress={() => setMethod(null)} accessibilityRole="button">
                            <Text style={[styles.chipText, method === null && styles.chipTextOn]}>Any method</Text>
                        </TouchableOpacity>
                        {METHODS.map((m) => (
                            <TouchableOpacity key={m.key} style={[styles.chip, method === m.key && styles.chipOn]} onPress={() => setMethod(method === m.key ? null : m.key)} accessibilityRole="button">
                                <Text style={[styles.chipText, method === m.key && styles.chipTextOn]}>{m.label}</Text>
                            </TouchableOpacity>
                        ))}
                    </ScrollView>
                </View>
            )}

            {(tab === 'vendors' || tab === 'contractors') && (
                <TextInput
                    style={styles.search}
                    value={search}
                    onChangeText={setSearch}
                    placeholder={tab === 'vendors' ? 'Search vendors' : 'Search contractors'}
                    placeholderTextColor={Colors.textTertiary}
                    autoCorrect={false}
                    accessibilityLabel={tr("Search")}
                />
            )}

            <View style={styles.totalRow}>
                <View>
                    <Text style={styles.totalLabel}>{totalLabel}</Text>
                    <Text style={styles.totalAmount}>{total === null ? '…' : moneyText(total) || '₹0'}</Text>
                </View>
                <View style={styles.exportRow}>
                    {exporting ? (
                        <ActivityIndicator size="small" color={Colors.primaryText} />
                    ) : (
                        <>
                            <TouchableOpacity style={styles.exportButton} onPress={() => doExport('pdf')} accessibilityRole="button" accessibilityLabel={tr("Download as PDF")}>
                                <Ionicons name="document-text-outline" size={15} color={Colors.primaryText} />
                                <Text style={styles.exportText}>PDF</Text>
                            </TouchableOpacity>
                            <TouchableOpacity style={styles.exportButton} onPress={() => doExport('xlsx')} accessibilityRole="button" accessibilityLabel={tr("Download as Excel")}>
                                <Ionicons name="grid-outline" size={15} color={Colors.primaryText} />
                                <Text style={styles.exportText}>Excel</Text>
                            </TouchableOpacity>
                        </>
                    )}
                </View>
            </View>
        </View>
    );

    const empty = loading ? (
        <View style={styles.stateBox}>
            <ActivityIndicator size="large" color={Colors.primaryText} />
        </View>
    ) : error || noClient ? (
        <View style={styles.stateBox}>
            <Ionicons name="alert-circle-outline" size={26} color={Colors.errorText} />
            <Text style={styles.emptyBody}>{noClient ? 'Missing company information. Sign in again.' : error}</Text>
            <TouchableOpacity onPress={() => setAttempt((n) => n + 1)} accessibilityRole="button" accessibilityLabel={tr("Try again")}>
                <Text style={styles.link}>Try again</Text>
            </TouchableOpacity>
        </View>
    ) : (
        <View style={styles.stateBox}>
            <Ionicons name="wallet-outline" size={26} color={Colors.textTertiary} />
            <Text style={styles.emptyBody}>
                {tab === 'toPay' ? 'Nothing is due. You are all paid up.' : tab === 'paid' ? 'No payments match these filters.' : 'None yet.'}
            </Text>
        </View>
    );

    return (
        <SafeAreaView style={styles.container} edges={['top', 'left', 'right']}>
            <View style={styles.topBar}>
                <Pressable onPress={() => router.back()} style={styles.backButton} accessibilityRole="button" accessibilityLabel={tr("Back")}>
                    <Ionicons name="chevron-back" size={24} color={Colors.textPrimary} />
                </Pressable>
                <Text style={styles.topTitle} accessibilityRole="header">Payments</Text>
            </View>
            <FlatList
                data={loading && entries.length === 0 ? [] : entries}
                keyExtractor={(e) => e.key}
                ListHeaderComponent={header}
                ListEmptyComponent={empty}
                contentContainerStyle={styles.content}
                keyboardShouldPersistTaps="handled"
                onEndReachedThreshold={0.4}
                onEndReached={loadMore}
                refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); setAttempt((n) => n + 1); }} tintColor={Colors.primaryText} />}
                ListFooterComponent={loadingMore ? <ActivityIndicator style={{ marginVertical: 16 }} color={Colors.primaryText} /> : undefined}
                renderItem={({ item }) => {
                    if (item.kind === 'group') {
                        return (
                            <View style={styles.groupRow}>
                                <Text style={styles.groupTitle}>{item.title.toUpperCase()}</Text>
                                <Text style={styles.groupTotal}>{moneyText(item.total)}</Text>
                            </View>
                        );
                    }
                    if (item.kind === 'payee') return <PayeeListRow payee={item.payee} onPress={() => router.push(payeeHref(item.payee) as never)} />;
                    if (item.kind === 'payment') return <PaymentListRow payment={item.payment} onPress={() => router.push({ pathname: '/payment/[id]', params: { id: item.payment.id } } as never)} />;
                    if (item.kind === 'costHead') {
                        return (
                            <View style={styles.groupRow}>
                                <Text style={styles.groupTitle}>EQUIPMENT AND OTHER COSTS</Text>
                                <Text style={styles.groupTotal}>{moneyText(costs?.sum)}</Text>
                            </View>
                        );
                    }
                    return (
                        <View style={styles.costRow} accessible accessibilityLabel={tr(`${item.cost.title}, ${moneyText(item.cost.amount)}`)}>
                            <View style={{ flex: 1 }}>
                                <Text style={styles.costTitle} numberOfLines={1}>{rawText(item.cost.title)}</Text>
                                <Text style={styles.costMeta}>{item.cost.kind === 'equipment' ? 'Equipment' : 'Other cost'} · {shortDate(item.cost.date)} · paid when entered</Text>
                            </View>
                            <Text style={styles.costAmount}>{moneyText(item.cost.amount)}</Text>
                        </View>
                    );
                }}
            />
            <CostSummaryProjectPicker
                visible={pickerOpen}
                projects={projects}
                title="Site"
                subtitle="Show payments of one site, or all"
                selectHint="Show payments of this site"
                emptyBody="No sites found."
                topAction={{ icon: 'apps-outline', label: 'All sites', onPress: () => { setSite({ id: null, name: 'All sites' }); setPickerOpen(false); } }}
                onClose={() => setPickerOpen(false)}
                onSelect={(p) => {
                    setSite({ id: String(p._id), name: p.name || 'Site' });
                    setPickerOpen(false);
                }}
            />
        </SafeAreaView>
    );
}

const styles = themed(() => StyleSheet.create({
    container: { flex: 1, backgroundColor: Colors.background },
    topBar: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 8, paddingVertical: 6 },
    backButton: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
    topTitle: { fontSize: 20, fontWeight: '700', color: Colors.textPrimary },
    content: { paddingHorizontal: 16, paddingBottom: 40 },
    centered: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 32, gap: 10 },
    stateBox: { alignItems: 'center', gap: 10, paddingVertical: 36, paddingHorizontal: 24 },
    emptyTitle: { fontSize: 17, fontWeight: '700', color: Colors.textPrimary, textAlign: 'center' },
    emptyBody: { fontSize: 14, color: Colors.textSecondary, textAlign: 'center', lineHeight: 20 },
    link: { fontSize: 14, fontWeight: '700', color: Colors.primaryText },
    siteRow: { flexDirection: 'row', marginBottom: 10 },
    siteChip: { flexDirection: 'row', alignItems: 'center', gap: 6, maxWidth: '100%', borderWidth: 1, borderColor: Colors.primaryText, borderRadius: 18, paddingVertical: 6, paddingHorizontal: 12 },
    siteChipText: { flexShrink: 1, fontSize: 13, fontWeight: '700', color: Colors.primaryText },
    oweCard: { backgroundColor: Colors.surface, borderRadius: 14, borderWidth: 1, borderColor: Colors.border, padding: 16, gap: 4, marginBottom: 12 },
    oweLabel: { fontSize: 12, fontWeight: '700', letterSpacing: 0.6, color: Colors.textSecondary },
    oweAmount: { fontSize: 30, fontWeight: '800', color: Colors.textPrimary },
    oweMeta: { fontSize: 13, color: Colors.textSecondary },
    tabs: { gap: 8, paddingBottom: 10 },
    tab: { paddingVertical: 8, paddingHorizontal: 16, borderRadius: 18, backgroundColor: Colors.surface, borderWidth: 1, borderColor: Colors.border },
    tabOn: { backgroundColor: Colors.primaryText, borderColor: Colors.primaryText },
    tabText: { fontSize: 14, fontWeight: '700', color: Colors.textSecondary },
    tabTextOn: { color: Colors.onPrimary },
    filters: { gap: 8, marginBottom: 8 },
    chipRow: { gap: 8 },
    chip: { paddingVertical: 5, paddingHorizontal: 12, borderRadius: 14, borderWidth: 1, borderColor: Colors.border, backgroundColor: Colors.surface },
    chipOn: { borderColor: Colors.primaryText, backgroundColor: Colors.background },
    chipText: { fontSize: 12, color: Colors.textSecondary },
    chipTextOn: { color: Colors.primaryText, fontWeight: '700' },
    search: { height: 40, borderWidth: 1, borderColor: Colors.border, borderRadius: 10, paddingHorizontal: 12, fontSize: 14, color: Colors.textPrimary, backgroundColor: Colors.surface, marginBottom: 8 },
    totalRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 8, marginBottom: 4 },
    totalLabel: { fontSize: 12, fontWeight: '700', letterSpacing: 0.4, color: Colors.textSecondary, textTransform: 'uppercase' },
    totalAmount: { fontSize: 20, fontWeight: '800', color: Colors.textPrimary },
    exportRow: { flexDirection: 'row', gap: 8, alignItems: 'center' },
    exportButton: { flexDirection: 'row', alignItems: 'center', gap: 4, borderWidth: 1, borderColor: Colors.primaryText, borderRadius: 8, paddingVertical: 5, paddingHorizontal: 10 },
    exportText: { fontSize: 12, fontWeight: '700', color: Colors.primaryText },
    groupRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingTop: 10, paddingBottom: 6 },
    groupTitle: { fontSize: 12, fontWeight: '700', letterSpacing: 0.5, color: Colors.textSecondary },
    groupTotal: { fontSize: 13, fontWeight: '700', color: Colors.textPrimary },
    costRow: { flexDirection: 'row', alignItems: 'center', gap: 10, backgroundColor: Colors.surface, borderRadius: 12, borderWidth: 1, borderColor: Colors.border, paddingVertical: 10, paddingHorizontal: 14, marginBottom: 8 },
    costTitle: { fontSize: 14, fontWeight: '600', color: Colors.textPrimary },
    costMeta: { fontSize: 12, color: Colors.textSecondary },
    costAmount: { fontSize: 14, fontWeight: '700', color: Colors.textPrimary },
}));
