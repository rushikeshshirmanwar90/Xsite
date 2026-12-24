import CommitmentDateModal from '@/components/common/CommitmentDateModal';
import CostSummaryProjectPicker from '@/components/CostSummaryProjectPicker';
import MoneyRow from '@/components/payments/MoneyRow';
import { useTabBarSpace } from '@/components/tabBarMetrics';
import { payeeHref } from '@/utils/payeeAccount';
import { Colors, themed } from '@/constants/theme';
import { getClientId } from '@/functions/clientId';
import {
    changePromiseDate,
    fetchContracts,
    fetchOtherCostsPage,
    fetchPayeesPage,
    fetchPaymentsOverview,
    fetchPaymentsPage,
    fetchPromises,
    loadAllPages,
} from '@/functions/payments';
import { getProjectData } from '@/functions/project';
import { isStaff, useUser } from '@/hooks/useUser';
import { Project } from '@/types/project';
import { contractsToGive, type ContractBalance } from '@/utils/contractWork';
import { serverMessage } from '@/utils/serverMessage';
import {
    appendPage,
    groupToPay,
    METHODS,
    moneyText,
    openPromises,
    paymentLine,
    promiseTiming,
    OtherCostRow,
    OverviewAnswer,
    PageOf,
    payeesParams,
    PayeeRow,
    paymentsParams,
    PaymentRow,
    PaymentsTab,
    PromiseRow,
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
import { Alert, rawText, Text, TextInput, toast, tr } from '@/i18n/native';
import {
    ActivityIndicator,
    FlatList,
    Modal,
    Pressable,
    RefreshControl,
    StyleSheet,
    View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

// Payments (payments plan, Step 13): what you owe, the dates you promised, what is left on contracts,
// what was paid, and your vendors and contractors. The server decides what each person may see: a
// login that may not see payments gets its message and no money at all. It is the Payments tab of
// owners and admins, and opens on its own from Home (partners), Notifications and a project's Cost
// Summary (with that site already chosen).

type Listed<T> = PageOf<T> & { sum?: number };

const errorOf = (e: unknown) => serverMessage(e, 'Could not load payments. Check your connection and try again.');
const isForbidden = (e: unknown) => (e as { response?: { status?: number } })?.response?.status === 403;

export default function PaymentsView({ inTab = false }: { inTab?: boolean }) {
    const router = useRouter();
    const tabBarSpace = useTabBarSpace();
    const { user } = useUser();
    const params = useLocalSearchParams<{ projectId?: string; projectName?: string; tab?: string }>();

    const [clientId, setClientId] = useState<string | null>(null);
    const [tab, showTab] = useState<PaymentsTab>(TABS.some((t) => t.key === params.tab) ? (params.tab as PaymentsTab) : 'toPay');
    const [site, setSite] = useState<{ id: string | null; name: string }>({ id: params.projectId ?? null, name: params.projectName ?? 'All sites' });
    const [method, setMethod] = useState<string | null>(null);
    // The Paid list: money given to people, or equipment and other costs (paid the day they are entered)
    const [filterOpen, setFilterOpen] = useState(false);
    // Promised dates and contracts stay folded until opened
    const [openSections, setOpenSections] = useState<string[]>([]);
    const [paidKind, setPaidKind] = useState<'people' | 'costs'>('people');
    const [range, setRange] = useState<RangeKey>('all');
    const [search, setSearch] = useState('');
    const [query, setQuery] = useState('');
    // A name typed on one tab must not hide things on the next
    const setTab = (next: PaymentsTab) => {
        showTab(next);
        setSearch('');
        setQuery('');
    };

    const [overview, setOverview] = useState<OverviewAnswer | null>(null);
    const [paid, setPaid] = useState<Listed<PaymentRow> | null>(null);
    const [costs, setCosts] = useState<Listed<OtherCostRow> | null>(null);
    const [toPay, setToPay] = useState<PayeeRow[] | null>(null);
    const [people, setPeople] = useState<PageOf<PayeeRow> | null>(null);
    const [promises, setPromises] = useState<PromiseRow[]>([]);
    const [contracts, setContracts] = useState<any[]>([]);
    const [costsPaid, setCostsPaid] = useState<number | null>(null);
    const [extrasFailed, setExtrasFailed] = useState(false);
    const [redating, setRedating] = useState<PromiseRow | null>(null);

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
                    const other = await fetchOtherCostsPage({ clientId, ...(parsed.projectId ? { projectId: parsed.projectId } : {}), ...rangeOf(parsed.range ?? 'all'), page: 1, limit: 20 }).catch(() => null);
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

    // Promised dates, contracts and other costs. One that fails leaves its part out and says so
    useEffect(() => {
        if (!clientId) return;
        let stale = false;
        Promise.allSettled([
            fetchPromises(clientId),
            fetchContracts(clientId),
            fetchOtherCostsPage({ clientId, ...(site.id ? { projectId: site.id } : {}), page: 1, limit: 1 }),
        ]).then(([p, c, o]) => {
            if (stale) return;
            if (p.status === 'fulfilled') setPromises(p.value);
            if (c.status === 'fulfilled') setContracts(c.value);
            setCostsPaid(o.status === 'fulfilled' ? o.value.sum : null);
            // Costs are closed to someone who manages contractors only: that is not a failure
            setExtrasFailed(p.status === 'rejected' || c.status === 'rejected' || (o.status === 'rejected' && !isForbidden(o.reason)));
        });
        return () => {
            stale = true;
        };
    }, [clientId, site.id, attempt]);

    // The sites, for the picker and for the names on contracts
    const staffId = user && isStaff(user) ? String(user._id) : undefined;
    useEffect(() => {
        if (!clientId) return;
        let stale = false;
        getProjectData(clientId, staffId, true, staffId ? 'staff' : 'admin')
            .then((list) => !stale && setProjects(Array.isArray(list) ? list : []))
            .catch(() => undefined);
        return () => {
            stale = true;
        };
    }, [clientId, staffId]);
    const siteName = (id: string) => projects.find((p) => String(p._id) === id)?.name ?? '';

    const saveDate = async (date: string) => {
        if (!redating) return;
        try {
            await changePromiseDate(redating._id, date);
            toast.success('New date saved');
            setAttempt((n) => n + 1);
        } catch (e) {
            toast.error(serverMessage(e, 'Could not save the date. Please try again.'));
        }
    };

    const openContractorPage = (projectId: string, projectName: string) =>
        router.push({ pathname: '/contractor', params: { projectId, clientId: clientId ?? '', projectName } } as never);
    const openPromise = (p: PromiseRow) =>
        p.entityType === 'contractor'
            ? openContractorPage(String(p.projectId), p.projectName)
            : router.push({ pathname: '/details', params: { projectId: String(p.projectId), clientId: clientId ?? '', projectName: p.projectName } } as never);

    const loadMore = async () => {
        if (!clientId || loadingMore || loading) return;
        setLoadingMore(true);
        try {
            if (tab === 'paid' && paidKind === 'people' && paid?.hasMore) {
                const next = await fetchPaymentsPage(paymentsParams(clientId, filters, paid.page + 1));
                setPaid((old) => ({ ...appendPage(old, next), sum: next.sum }));
            } else if (tab === 'paid' && paidKind === 'costs' && costs?.hasMore) {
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
            const list = await getProjectData(clientId, staffId, true, staffId ? 'staff' : 'admin');
            setProjects(Array.isArray(list) ? list : []);
        } catch (e) {
            Alert.alert('Could not load sites', errorOf(e));
        }
    };

    const showCosts = tab === 'paid' && paidKind === 'costs';
    const paidView = tab === 'paid';
    const total = tabTotal(tab, overview, showCosts ? costs?.sum : paid?.sum);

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

    const chooseFile = () =>
        Alert.alert('Download this list', 'Choose the kind of file.', [
            { text: 'Cancel', style: 'cancel' },
            { text: 'PDF', onPress: () => doExport('pdf') },
            { text: 'Excel', onPress: () => doExport('xlsx') },
        ]);

    // ─── What the list shows ────────────────────────────────────────────────
    type Entry =
        | { key: string; kind: 'fold'; section: string; title: string; total: number; count: number; note: string; late: boolean; open: boolean }
        | { key: string; kind: 'promise'; promise: PromiseRow }
        | { key: string; kind: 'contract'; contract: ContractBalance }
        | { key: string; kind: 'payee'; payee: PayeeRow }
        | { key: string; kind: 'payment'; payment: PaymentRow }
        | { key: string; kind: 'cost'; cost: OtherCostRow };

    const entries: Entry[] = useMemo(() => {
        if (tab === 'paid') {
            return paidKind === 'costs'
                ? (costs?.items ?? []).map<Entry>((c) => ({ key: `c-${c.kind}-${c.id}`, kind: 'cost', cost: c }))
                : (paid?.items ?? []).map<Entry>((p) => ({ key: `pay-${p.id}`, kind: 'payment', payment: p }));
        }
        const fold = (section: string, title: string, sum: number, note: string, late: boolean, rows: Entry[]): Entry[] => {
            const open = openSections.includes(section);
            return rows.length === 0 ? [] : [{ key: `h-${section}`, kind: 'fold', section, title, total: sum, count: rows.length, note, late, open }, ...(open ? rows : [])];
        };
        // Someone searching wants the person, not these
        const dated = query.trim() ? [] : openPromises(promises, { projectId: site.id, type: tab === 'vendors' ? 'material' : tab === 'contractors' ? 'contractor' : undefined });
        const left = query.trim() || tab === 'vendors' ? [] : contractsToGive(contracts, site.id);
        const first = dated[0] && promiseTiming(dated[0].commitmentDate);
        const dates = fold('dates', 'Promised dates', Math.round(dated.reduce((s, p) => s + p.amountDue, 0) * 100), first?.text ?? '', first?.tone === 'late',
            dated.map<Entry>((p) => ({ key: `d-${p._id}`, kind: 'promise', promise: p })));
        const onContracts = fold('contracts', 'Left on contracts', left.reduce((s, c) => s + c.figures.balance, 0), 'Only approved bills are due now', false,
            left.map<Entry>((c) => ({ key: `k-${c.id}`, kind: 'contract', contract: c })));
        // The most urgent first: overdue, the next 7 days, later, then no date
        const rows = tab === 'toPay' ? groupToPay(toPay ?? []).flatMap((g) => g.rows) : people?.items ?? [];
        return [...rows.map<Entry>((r) => ({ key: `p-${r.id}`, kind: 'payee', payee: r })), ...dates, ...onContracts];
    }, [tab, paidKind, toPay, paid, costs, people, promises, contracts, site.id, query, openSections]);

    const topBar = (
        <View style={[styles.topBar, inTab && styles.topBarInTab]}>
            {!inTab && (
                <Pressable onPress={() => router.back()} style={styles.backButton} accessibilityRole="button" accessibilityLabel={tr("Back")}>
                    <Ionicons name="chevron-back" size={24} color={Colors.textPrimary} />
                </Pressable>
            )}
            <Text style={styles.topTitle} accessibilityRole="header">Payments</Text>
            {!forbidden && (
                <Pressable style={({ pressed }) => [styles.site, pressed && styles.pressed]} onPress={openPicker} accessibilityRole="button" accessibilityLabel={tr(`Site: ${site.name}. Change site`)}>
                    <Text style={styles.siteName} numberOfLines={1}>{site.id ? rawText(site.name) : 'All sites'}</Text>
                    <Ionicons name="chevron-down" size={16} color={Colors.primaryText} />
                </Pressable>
            )}
            {!forbidden && !showCosts && (
                <Pressable
                    style={({ pressed }) => [styles.iconButton, pressed && styles.pressed]}
                    onPress={chooseFile}
                    disabled={exporting}
                    accessibilityRole="button"
                    accessibilityLabel={tr('Download this list')}
                    accessibilityState={{ busy: exporting, disabled: exporting }}
                >
                    {exporting ? <ActivityIndicator size="small" color={Colors.primaryText} /> : <Ionicons name="download-outline" size={22} color={Colors.primaryText} />}
                </Pressable>
            )}
        </View>
    );

    if (forbidden) {
        return (
            <SafeAreaView style={styles.container} edges={['top', 'left', 'right']}>
                {topBar}
                <View style={styles.centered}>
                    <Ionicons name="lock-closed-outline" size={30} color={Colors.textTertiary} />
                    <Text style={styles.emptyTitle}>Payments are not open to you</Text>
                    <Text style={styles.emptyBody}>{error ?? 'Ask the owner or an admin.'}</Text>
                </View>
            </SafeAreaView>
        );
    }

    const pill = (key: string, label: string, on: boolean, onPress: () => void) => (
        <Pressable key={key} style={({ pressed }) => [styles.pill, on && styles.pillOn, pressed && styles.pressed]} hitSlop={4} onPress={onPress} accessibilityRole="button" accessibilityState={{ selected: on }}>
            <Text style={[styles.pillText, on && styles.pillTextOn]}>{label}</Text>
        </Pressable>
    );
    const rangeLabel = RANGES.find((r) => r.key === range)?.label ?? 'All time';
    const methodName = showCosts ? undefined : METHODS.find((m) => m.key === method)?.label;
    const stats = !overview || tab !== 'toPay' ? [] : [
        { label: 'Overdue', amount: overview.overdue, late: overview.overdue > 0 },
        { label: 'Next 7 days', amount: overview.next7Days, late: false },
        ...(overview.awaitingApproval > 0 ? [{ label: 'To approve', amount: overview.awaitingApproval, late: false }] : []),
    ];

    const header = (
        <View style={styles.header}>
            <View style={styles.segments} accessibilityRole="tablist">
                {([['toPay', 'To pay'], ['paid', 'Paid']] as const).map(([key, label]) => {
                    const on = paidView === (key === 'paid');
                    return (
                        <Pressable key={key} style={[styles.segment, on && styles.segmentOn]} onPress={() => !on && setTab(key)} accessibilityRole="tab" accessibilityState={{ selected: on }}>
                            <Text style={[styles.segmentText, on && styles.segmentTextOn]}>{label}</Text>
                        </Pressable>
                    );
                })}
            </View>

            <View style={styles.summary}>
                <Text style={styles.summaryLabel}>{paidView ? rangeLabel : tab === 'contractors' ? 'You owe contractors' : tab === 'vendors' ? 'You owe vendors' : 'You owe'}</Text>
                <Text style={styles.summaryAmount} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6}>
                    {total === null || (paidView && loading) ? '…' : moneyText(total) || '₹0'}
                </Text>
                {stats.length > 0 && (
                    <View style={styles.stats}>
                        {stats.map((s) => (
                            <View key={s.label} style={styles.stat}>
                                <Text style={styles.statLabel}>{s.label}</Text>
                                <Text style={[styles.statAmount, s.late && styles.late]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>{moneyText(s.amount) || '₹0'}</Text>
                            </View>
                        ))}
                    </View>
                )}
            </View>

            {paidView ? (
                <View style={styles.pills}>
                    {costsPaid !== null && pill('people', 'People', paidKind === 'people', () => setPaidKind('people'))}
                    {costsPaid !== null && pill('costs', 'Other costs', paidKind === 'costs', () => setPaidKind('costs'))}
                    <Pressable style={({ pressed }) => [styles.filter, pressed && styles.pressed]} onPress={() => setFilterOpen(true)} accessibilityRole="button" accessibilityLabel={tr('Filter')}>
                        <Ionicons name="options-outline" size={18} color={Colors.primaryText} />
                        <Text style={styles.filterText} numberOfLines={1}>{methodName ?? 'Filter'}</Text>
                    </Pressable>
                </View>
            ) : (
                <View style={styles.pills}>
                    {pill('all', 'All', tab === 'toPay', () => setTab('toPay'))}
                    {pill('contractors', 'Contractors', tab === 'contractors', () => setTab('contractors'))}
                    {pill('vendors', 'Vendors', tab === 'vendors', () => setTab('vendors'))}
                </View>
            )}

            {(tab === 'vendors' || tab === 'contractors') && (
                <View style={styles.search}>
                    <Ionicons name="search" size={18} color={Colors.textSecondary} />
                    <TextInput
                        style={styles.searchInput}
                        value={search}
                        onChangeText={setSearch}
                        placeholder={tab === 'vendors' ? 'Search vendors' : 'Search contractors'}
                        placeholderTextColor={Colors.textTertiary}
                        autoCorrect={false}
                        returnKeyType="search"
                        accessibilityLabel={tr(tab === 'vendors' ? 'Search vendors' : 'Search contractors')}
                    />
                    {!!search && (
                        <Pressable style={styles.iconButton} onPress={() => setSearch('')} accessibilityRole="button" accessibilityLabel={tr('Clear search')}>
                            <Ionicons name="close-circle" size={20} color={Colors.textSecondary} />
                        </Pressable>
                    )}
                </View>
            )}
            {!!error && !loading && entries.length > 0 && <Text style={styles.warn}>{error}</Text>}
            {(extrasFailed || (showCosts && !loading && !costs)) && <Text style={styles.warn}>Some payments could not be loaded. Pull down to try again.</Text>}
        </View>
    );

    // The one detail under a name: when to pay, or what else matters
    const payeeMeta = (r: PayeeRow) => {
        const { due, advance, awaitingApproval } = r.balance;
        const detail =
            r.overdue > 0 && r.overdue < due ? `Overdue ${moneyText(r.overdue)}`
            : due > 0 && r.nextDue ? `Pay by ${shortDate(r.nextDue)}`
            : awaitingApproval > 0 ? `To approve ${moneyText(awaitingApproval)}`
            : advance > 0 ? `Advance ${moneyText(advance)}`
            : '';
        return [r.type === 'contractor' ? 'Contractor' : 'Vendor', detail].filter(Boolean).join(' · ');
    };

    const renderEntry = (item: Entry, index: number) => {
        // Rows of one kind stand together as one list
        const ends = { first: entries[index - 1]?.kind !== item.kind, last: entries[index + 1]?.kind !== item.kind };
        switch (item.kind) {
            case 'fold':
                return (
                    <Pressable
                        style={({ pressed }) => [styles.fold, pressed && styles.pressed]}
                        onPress={() => setOpenSections((s) => (item.open ? s.filter((k) => k !== item.section) : [...s, item.section]))}
                        accessibilityRole="button"
                        accessibilityState={{ expanded: item.open }}
                    >
                        <View style={styles.foldWords}>
                            <Text style={styles.foldTitle}>{item.title} ({item.count})</Text>
                            <Text style={[styles.foldNote, item.late && styles.late]}>{item.note}</Text>
                        </View>
                        <Text style={styles.foldTotal}>{moneyText(item.total)}</Text>
                        <Ionicons name={item.open ? 'chevron-up' : 'chevron-down'} size={18} color={Colors.textSecondary} />
                    </Pressable>
                );
            case 'promise': {
                const p = item.promise;
                const { tone, text } = promiseTiming(p.commitmentDate);
                const amount = moneyText(Math.round(p.amountDue * 100));
                return (
                    <MoneyRow
                        {...ends}
                        title={rawText(p.vendorName || p.entityLabel)}
                        meta={text}
                        place={p.projectName}
                        tone={tone === 'late' ? 'late' : undefined}
                        amount={amount}
                        onPress={() => openPromise(p)}
                        action={{ label: 'Change date', onPress: () => setRedating(p) }}
                        accessibilityLabel={tr(`Open to pay ${amount}`)}
                    />
                );
            }
            case 'contract': {
                const c = item.contract;
                const name = siteName(c.projectId);
                return (
                    <MoneyRow
                        {...ends}
                        title={rawText(c.name)}
                        meta={`${c.work} · ${moneyText(c.figures.given)} given of ${moneyText(c.figures.contract)}`}
                        amount={moneyText(c.figures.balance)}
                        onPress={() => openContractorPage(c.projectId, name)}
                        accessibilityLabel={tr(`${c.name}, ${moneyText(c.figures.balance)} left on the contract`)}
                    />
                );
            }
            case 'payee': {
                const r = item.payee;
                const due = r.balance.due;
                return (
                    <MoneyRow
                        {...ends}
                        title={rawText(r.name)}
                        meta={payeeMeta(r)}
                        tone={r.overdue > 0 ? 'late' : due > 0 ? undefined : 'quiet'}
                        amount={due > 0 ? moneyText(due) : 'Settled'}
                        onPress={() => router.push(payeeHref(r) as never)}
                        accessibilityLabel={tr(`${r.name}, due ${moneyText(due)}, open account`)}
                    />
                );
            }
            case 'payment': {
                const p = item.payment;
                const undone = p.reversed || p.isReversal;
                return (
                    <MoneyRow
                        {...ends}
                        title={rawText(p.payee.name)}
                        meta={paymentLine(p)}
                        tone={undone ? 'quiet' : undefined}
                        struck={undone}
                        amount={`${p.isReversal ? '-' : ''}${moneyText(p.amount)}`}
                        onPress={() => router.push({ pathname: '/payment/[id]', params: { id: p.id } } as never)}
                        accessibilityLabel={tr(`${p.payee.name}, ${moneyText(p.amount)}, open payment`)}
                    />
                );
            }
            default:
                return (
                    <MoneyRow
                        {...ends}
                        title={rawText(item.cost.title)}
                        meta={`${item.cost.kind === 'equipment' ? 'Equipment' : 'Other cost'} · ${shortDate(item.cost.date)}`}
                        amount={moneyText(item.cost.amount)}
                        accessibilityLabel={tr(`${item.cost.title}, ${moneyText(item.cost.amount)}`)}
                    />
                );
        }
    };

    const empty = loading ? (
        <View style={styles.stateBox}>
            <ActivityIndicator size="large" color={Colors.primaryText} />
        </View>
    ) : error || noClient ? (
        <View style={styles.stateBox}>
            <Ionicons name="alert-circle-outline" size={26} color={Colors.errorText} />
            <Text style={styles.emptyBody}>{noClient ? 'Missing company information. Sign in again.' : error}</Text>
            <Pressable style={({ pressed }) => [styles.filter, pressed && styles.pressed]} onPress={() => setAttempt((n) => n + 1)} accessibilityRole="button">
                <Text style={styles.filterText}>Try again</Text>
            </Pressable>
        </View>
    ) : (
        <View style={styles.stateBox}>
            <Ionicons name="wallet-outline" size={26} color={Colors.textTertiary} />
            <Text style={styles.emptyBody}>
                {query.trim() ? 'No one found with this name.' : tab === 'toPay' ? 'Nothing is due. You are all paid up.' : paidView ? 'No payments in this period.' : tab === 'vendors' ? 'No vendors yet.' : 'No contractors yet.'}
            </Text>
        </View>
    );

    return (
        <SafeAreaView style={styles.container} edges={['top', 'left', 'right']}>
            {topBar}
            <FlatList
                data={loading && entries.length === 0 ? [] : entries}
                keyExtractor={(e) => e.key}
                ListHeaderComponent={header}
                ListEmptyComponent={empty}
                contentContainerStyle={[styles.content, inTab && { paddingBottom: tabBarSpace + 16 }]}
                keyboardShouldPersistTaps="handled"
                onEndReachedThreshold={0.4}
                onEndReached={loadMore}
                refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); setAttempt((n) => n + 1); }} tintColor={Colors.primaryText} />}
                ListFooterComponent={loadingMore ? <ActivityIndicator style={{ marginVertical: 16 }} color={Colors.primaryText} /> : undefined}
                renderItem={({ item, index }) => renderEntry(item, index)}
            />
            <Modal visible={filterOpen} transparent animationType="slide" onRequestClose={() => setFilterOpen(false)}>
                <View style={styles.sheetSpace}>
                    <Pressable style={styles.scrim} onPress={() => setFilterOpen(false)} accessibilityRole="button" accessibilityLabel={tr('Close')} />
                    <SafeAreaView style={styles.sheet} edges={['bottom', 'left', 'right']}>
                        <Text style={styles.sheetTitle} accessibilityRole="header">When</Text>
                        <View style={styles.options}>{RANGES.map((r) => pill(r.key, r.label, range === r.key, () => setRange(r.key)))}</View>
                        {!showCosts && (
                            <>
                                <Text style={styles.sheetTitle} accessibilityRole="header">How it was paid</Text>
                                <View style={styles.options}>
                                    {pill('any', 'Any', method === null, () => setMethod(null))}
                                    {METHODS.map((m) => pill(m.key, m.label, method === m.key, () => setMethod(m.key)))}
                                </View>
                            </>
                        )}
                        <Pressable style={({ pressed }) => [styles.done, pressed && styles.pressed]} onPress={() => setFilterOpen(false)} accessibilityRole="button">
                            <Text style={styles.doneText}>Done</Text>
                        </Pressable>
                    </SafeAreaView>
                </View>
            </Modal>
            <CommitmentDateModal
                key={redating?._id ?? 'none'}
                visible={!!redating}
                value=""
                title="Change date"
                onConfirm={saveDate}
                onClose={() => setRedating(null)}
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
    topBar: { flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 56, paddingHorizontal: 8 },
    topBarInTab: { paddingLeft: 20 },
    backButton: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
    iconButton: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
    topTitle: { flex: 1, fontSize: 24, fontWeight: '700', color: Colors.textPrimary },
    site: { flexDirection: 'row', alignItems: 'center', gap: 4, maxWidth: '45%', minHeight: 44, paddingHorizontal: 8 },
    siteName: { flexShrink: 1, fontSize: 15, fontWeight: '600', color: Colors.primaryText },
    content: { paddingHorizontal: 16, paddingBottom: 40 },
    centered: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 32, gap: 10 },
    stateBox: { alignItems: 'center', gap: 10, paddingVertical: 48, paddingHorizontal: 24 },
    emptyTitle: { fontSize: 17, fontWeight: '700', color: Colors.textPrimary, textAlign: 'center' },
    emptyBody: { fontSize: 15, lineHeight: 22, color: Colors.textSecondary, textAlign: 'center' },
    pressed: { opacity: 0.5 },
    late: { color: Colors.errorText },
    warn: { fontSize: 14, lineHeight: 20, color: Colors.errorText },

    header: { gap: 20, paddingTop: 8, paddingBottom: 12 },
    segments: { flexDirection: 'row', padding: 3, borderRadius: 12, backgroundColor: Colors.fillStrong },
    segment: { flex: 1, minHeight: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 10 },
    segmentOn: { backgroundColor: Colors.surface },
    segmentText: { fontSize: 15, fontWeight: '600', color: Colors.textSecondary },
    segmentTextOn: { color: Colors.textPrimary },

    summary: { gap: 2, paddingHorizontal: 4 },
    summaryLabel: { fontSize: 15, color: Colors.textSecondary },
    summaryAmount: { fontSize: 36, lineHeight: 46, fontWeight: '700', color: Colors.textPrimary },
    stats: { flexDirection: 'row', gap: 16, paddingTop: 10 },
    stat: { flex: 1, gap: 2 },
    statLabel: { fontSize: 13, lineHeight: 18, color: Colors.textSecondary },
    statAmount: { fontSize: 16, fontWeight: '600', color: Colors.textPrimary },

    pills: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    pill: { minHeight: 40, justifyContent: 'center', paddingHorizontal: 14, borderRadius: 20 },
    pillOn: { backgroundColor: Colors.primaryLight },
    pillText: { fontSize: 15, fontWeight: '600', color: Colors.textSecondary },
    pillTextOn: { color: Colors.primaryText },
    filter: { flexShrink: 1, flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 44, marginLeft: 'auto', paddingHorizontal: 8 },
    filterText: { flexShrink: 1, fontSize: 15, fontWeight: '600', color: Colors.primaryText },
    search: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 48, paddingLeft: 14, borderRadius: 12, backgroundColor: Colors.surface },
    searchInput: { flex: 1, minHeight: 46, fontSize: 16, color: Colors.textPrimary },

    fold: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 60, marginTop: 12, paddingVertical: 10, paddingHorizontal: 4 },
    foldWords: { flex: 1, gap: 2 },
    foldTitle: { fontSize: 16, fontWeight: '600', color: Colors.textPrimary },
    foldNote: { fontSize: 14, lineHeight: 19, color: Colors.textSecondary },
    foldTotal: { fontSize: 16, fontWeight: '600', color: Colors.textPrimary },

    sheetSpace: { flex: 1, justifyContent: 'flex-end' },
    scrim: { position: 'absolute', top: 0, bottom: 0, left: 0, right: 0, backgroundColor: Colors.overlay },
    sheet: { gap: 12, paddingTop: 20, paddingHorizontal: 20, borderTopLeftRadius: 20, borderTopRightRadius: 20, backgroundColor: Colors.surfaceElevated },
    sheetTitle: { fontSize: 16, fontWeight: '700', color: Colors.textPrimary },
    options: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginLeft: -6 },
    done: { minHeight: 50, alignItems: 'center', justifyContent: 'center', marginTop: 8, marginBottom: 16, borderRadius: 14, backgroundColor: Colors.primary },
    doneText: { fontSize: 16, fontWeight: '700', color: Colors.onPrimary },
}));
