import ReportGenerator from '@/components/profile/ReportGenerator';
import { useReportsContext } from '@/components/reports/reportsStore';
import { useTabBarSpace } from '@/components/tabBarMetrics';
import { Colors, Radius, Shadow, Spacing, Type, themed } from '@/constants/theme';
import { getClientId } from '@/functions/clientId';
import { useUser } from '@/hooks/useUser';
import type { Project } from '@/types/project';
import apiClient from '@/utils/axiosConfig';
import { contractAmountsHidden } from '@/utils/contractAccess';
import { shareContractorReport } from '@/utils/contractorReport';
import { exportAllProjectsToExcel, exportProjectMaterialsToExcel } from '@/utils/excelExport';
import { fetchMaterialStockRows } from '@/utils/materialStockReport';
import { PDFReportGenerator } from '@/utils/pdfReportGenerator';
import { PROJECT_STATUS_LABEL, projectStatus, type ProjectStatus } from '@/utils/projectStatus';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { useFocusEffect, useNavigation, useRouter } from 'expo-router';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Alert, rawText, Text, TextInput, toast, tr } from '@/i18n/native';
import {
    ActivityIndicator,
    BackHandler,
    Platform,
    Pressable,
    RefreshControl,
    ScrollView,
    StyleSheet,
    View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

type IoniconName = keyof typeof Ionicons.glyphMap;
type ReportKey =
    | 'costSummary'
    | 'complete'
    | 'stock'
    | 'contractors'
    | 'equipment'
    | 'other'
    | 'materialsExcel'
    | 'allExcel';

interface ReportItem {
    key: ReportKey;
    icon: IoniconName;
    tint: { fg: string; bg: string };
    title: string;
    description: string;
    /** 'open' shows a screen or sheet; 'download' makes a file */
    kind: 'open' | 'download';
}

// A finished task returns a message when there was nothing to put in the report
type ReportTask = () => Promise<string | null>;

const haptic = () => {
    if (Platform.OS !== 'web') Haptics.selectionAsync().catch(() => {});
};

// Search only shows once the project list is long enough to need it
const SEARCH_THRESHOLD = 6;
const STATUS_ORDER: Record<ProjectStatus, number> = { ongoing: 0, upcoming: 1, completed: 2 };

// Reports, in two steps: it opens on the list of projects; picking one shows
// that project's reports (back, or Insights in the tab bar, returns to the list).
// Shown in the Insights tab next to Analytics (owners, admins and active project partners).
const ReportsScreen: React.FC<{ embedded?: boolean }> = ({ embedded = false }) => {
    const ctx = useReportsContext();
    const { user } = useUser();
    const tabBarSpace = useTabBarSpace();

    const router = useRouter();
    const navigation = useNavigation();
    const [selectedId, setSelectedId] = useState<string | null>(null);
    const [query, setQuery] = useState('');
    const [completeOpen, setCompleteOpen] = useState(false);
    const [busy, setBusy] = useState<ReportKey | null>(null);
    const [refreshing, setRefreshing] = useState(false);

    const projects = useMemo(() => ctx?.projects ?? [], [ctx]);
    // Undefined until a project is picked (or if the picked one is no longer listed)
    const project: Project | undefined = selectedId ? projects.find((p) => p._id === selectedId) : undefined;
    const companyName = ctx?.companyName ?? '';
    const userName = [user?.firstName, user?.lastName].filter(Boolean).join(' ') || 'Admin';

    const backToProjects = () => {
        setSelectedId(null);
        setQuery('');
    };

    // Tapping Insights in the tab bar always starts again from the project list
    useEffect(() => {
        const unsubscribe = (navigation as any).addListener('tabPress', backToProjects);
        return unsubscribe;
    }, [navigation]);

    // Android back steps out of a project's reports to the list instead of leaving the tab
    useFocusEffect(
        useCallback(() => {
            if (!project) return undefined;
            const sub = BackHandler.addEventListener('hardwareBackPress', () => {
                backToProjects();
                return true;
            });
            return () => sub.remove();
        }, [project])
    );

    const chooseProject = (p: Project) => {
        if (!p._id) return;
        haptic();
        setSelectedId(p._id);
    };

    // Ongoing first, then upcoming, then completed; A–Z within each
    const sortedProjects = useMemo(
        () =>
            projects
                .filter((p) => !!p._id)
                .slice()
                .sort(
                    (a, b) =>
                        STATUS_ORDER[projectStatus(a)] - STATUS_ORDER[projectStatus(b)] ||
                        (a.name || '').localeCompare(b.name || '')
                ),
        [projects]
    );
    const search = query.trim().toLowerCase();
    const visibleProjects = search
        ? sortedProjects.filter(
              (p) => (p.name || '').toLowerCase().includes(search) || (p.address || '').toLowerCase().includes(search)
          )
        : sortedProjects;

    const onRefresh = async () => {
        if (!ctx) return;
        setRefreshing(true);
        try {
            await ctx.refresh();
        } finally {
            setRefreshing(false);
        }
    };

    const run = async (key: ReportKey, task: ReportTask) => {
        if (busy) return;
        haptic();
        setBusy(key);
        try {
            const nothingToShow = await task();
            if (nothingToShow) toast(nothingToShow);
        } catch (error) {
            console.error(`❌ ${key} report failed:`, error);
            toast.error('Could not create the report. Check your connection and try again.');
        } finally {
            setBusy(null);
        }
    };

    const pdf = () => new PDFReportGenerator({ companyName }, { name: userName });

    const downloadAllProjects = () =>
        run('allExcel', async () => {
            const { failedProjects } = await exportAllProjectsToExcel(projects, companyName);
            if (failedProjects.length > 0) {
                Alert.alert(
                    'Some projects were skipped',
                    `Couldn't load materials for: ${failedProjects.join(', ')}. Their tabs say so — download again to fill them in.`
                );
            }
            return null;
        });

    const open = (key: ReportKey) => {
        if (key === 'allExcel') return downloadAllProjects();
        if (!project?._id) return;
        const projectId = project._id;
        const projectName = project.name || 'Project';

        switch (key) {
            case 'costSummary':
                haptic();
                router.push({ pathname: '/cost-summary', params: { projectId, projectName } } as any);
                return;

            case 'complete':
                haptic();
                setCompleteOpen(true);
                return;

            case 'stock':
                return run(key, async () => {
                    const clientId = await getClientId();
                    if (!clientId) throw new Error('Missing client');
                    const rows = await fetchMaterialStockRows(projectId, clientId);
                    if (rows.length === 0) return `No materials have been added to ${projectName} yet.`;
                    await pdf().generateMaterialStockReport(rows, projectName);
                    return null;
                });

            case 'contractors':
                return run(key, async () => {
                    const res = await apiClient.get('/api/contractor', {
                        params: { projectId, includeCompleted: true },
                    });
                    // A report needs amounts: contracts whose amounts this user may not see are left out
                    const all = (res.data as any)?.data || [];
                    const contractors = all.filter((c: any) => !contractAmountsHidden(c));
                    if (all.length > 0 && contractors.length === 0) return 'Contractor amounts are shown to the owner, admins and partners.';
                    if (contractors.length === 0) return `No contractors have been added to ${projectName} yet.`;
                    const savedTo = await shareContractorReport(contractors, projectName);
                    if (savedTo) Alert.alert('Report ready', `PDF saved to: ${savedTo}`);
                    return null;
                });

            case 'equipment':
                return run(key, async () => {
                    const res = await apiClient.get('/api/equipment', {
                        params: { projectId, status: 'active' },
                    });
                    const equipment = (res.data as any)?.data || [];
                    if (equipment.length === 0) return `No equipment costs recorded for ${projectName} yet.`;
                    await pdf().generateEquipmentCostReport(equipment, projectName);
                    return null;
                });

            case 'other':
                return run(key, async () => {
                    const res = await apiClient.get('/api/otherCost', {
                        params: { entityType: 'project', entityId: projectId, useStandalone: true },
                    });
                    const entries = (res.data as any)?.data?.otherCostEntries || [];
                    if (entries.length === 0) return `No other costs recorded for ${projectName} yet.`;
                    await pdf().generateOtherCostReport(entries, projectName);
                    return null;
                });

            case 'materialsExcel':
                return run(key, async () => {
                    const count = await exportProjectMaterialsToExcel(project);
                    return count === 0 ? `No materials have been added to ${projectName} yet.` : null;
                });

        }
    };

    const onScreen: ReportItem[] = [
        {
            key: 'costSummary',
            icon: 'pie-chart-outline',
            tint: { fg: Colors.primaryText, bg: Colors.primaryLight },
            title: 'Cost summary',
            description: 'Where the money went, section by section',
            kind: 'open',
        },
    ];

    const pdfReports: ReportItem[] = [
        {
            key: 'complete',
            icon: 'document-text-outline',
            tint: { fg: Colors.successText, bg: Colors.successLight },
            title: 'Complete report',
            description: 'Materials, labour, equipment and other costs. Choose the dates and sections',
            kind: 'open',
        },
        {
            key: 'stock',
            icon: 'cube-outline',
            tint: { fg: Colors.purpleText, bg: Colors.purpleLight },
            title: 'Material stock',
            description: 'Bought, used and left, with cost and who bought it',
            kind: 'download',
        },
        {
            key: 'contractors',
            icon: 'people-outline',
            tint: { fg: Colors.orangeText, bg: Colors.orangeLight },
            title: 'Contractors',
            description: 'Every contract with what has been paid and when',
            kind: 'download',
        },
        {
            key: 'equipment',
            icon: 'construct-outline',
            tint: { fg: Colors.tealText, bg: Colors.tealLight },
            title: 'Equipment',
            description: 'Equipment used on site and what it cost',
            kind: 'download',
        },
        {
            key: 'other',
            icon: 'wallet-outline',
            tint: { fg: Colors.pinkText, bg: Colors.pinkLight },
            title: 'Other costs',
            description: 'Everything else spent on the project',
            kind: 'download',
        },
    ];

    const excelReports: ReportItem[] = [
        {
            key: 'materialsExcel',
            icon: 'grid-outline',
            tint: { fg: Colors.successText, bg: Colors.successLight },
            title: 'Materials & bills',
            description: 'Every purchase with vendor, bill date and bill photo',
            kind: 'download',
        },
    ];

    const renderGroup = (heading: string, items: ReportItem[]) => (
        <View style={styles.group}>
            <Text style={styles.groupHeading} accessibilityRole="header">{heading}</Text>
            <View style={styles.card}>
                {items.map((item, i) => {
                    const isBusy = busy === item.key;
                    const disabled = !!busy && !isBusy;
                    return (
                        <View key={item.key}>
                            <Pressable
                                onPress={() => open(item.key)}
                                disabled={!!busy}
                                style={({ pressed }) => [
                                    styles.row,
                                    pressed && styles.rowPressed,
                                    disabled && styles.rowDisabled,
                                ]}
                                accessibilityRole="button"
                                accessibilityLabel={tr(`${item.title}. ${item.description}`)}
                                accessibilityHint={tr(item.kind === 'download' ? 'Creates the file and opens the share sheet' : undefined)}
                                accessibilityState={{ busy: isBusy, disabled: !!busy }}
                            >
                                <View style={[styles.rowIcon, { backgroundColor: item.tint.bg }]}>
                                    <Ionicons name={item.icon} size={20} color={item.tint.fg} />
                                </View>
                                <View style={styles.rowText}>
                                    <Text style={styles.rowTitle} numberOfLines={1}>{item.title}</Text>
                                    <Text style={styles.rowDescription} numberOfLines={2}>
                                        {isBusy ? 'Preparing your file…' : item.description}
                                    </Text>
                                </View>
                                {isBusy ? (
                                    <ActivityIndicator size="small" color={Colors.primary} />
                                ) : (
                                    <Ionicons
                                        name={item.kind === 'download' ? 'download-outline' : 'chevron-forward'}
                                        size={item.kind === 'download' ? 20 : 18}
                                        color={Colors.textTertiary}
                                    />
                                )}
                            </Pressable>
                            {i < items.length - 1 && <View style={styles.divider} />}
                        </View>
                    );
                })}
            </View>
        </View>
    );

    const renderEmpty = (icon: IoniconName, title: string, body: string, action?: { label: string; onPress: () => void }) => (
        <View style={styles.empty}>
            <View style={styles.emptyIcon}>
                <Ionicons name={icon} size={30} color={Colors.primaryText} />
            </View>
            <Text style={styles.emptyTitle}>{title}</Text>
            <Text style={styles.emptyBody}>{body}</Text>
            {action && (
                <Pressable
                    onPress={action.onPress}
                    style={({ pressed }) => [styles.emptyButton, pressed && styles.rowPressed]}
                    accessibilityRole="button"
                >
                    <Text style={styles.emptyButtonText}>{action.label}</Text>
                </Pressable>
            )}
        </View>
    );

    const allProjectsItem: ReportItem = {
        key: 'allExcel',
        icon: 'albums-outline',
        tint: { fg: Colors.primaryText, bg: Colors.primaryLight },
        title: 'All projects in one Excel',
        description: `${projects.length} projects · a summary tab, then one tab of materials each`,
        kind: 'download',
    };

    // Step 1: pick the project
    const renderProjectList = () => (
        <>
            {sortedProjects.length > SEARCH_THRESHOLD && (
                <View style={styles.searchBox}>
                    <Ionicons name="search" size={18} color={Colors.textSecondary} />
                    <TextInput
                        style={styles.searchInput}
                        value={query}
                        onChangeText={setQuery}
                        placeholder="Search projects"
                        placeholderTextColor={Colors.textSecondary}
                        autoCorrect={false}
                        returnKeyType="search"
                        accessibilityLabel={tr("Search projects")}
                    />
                    {query.length > 0 && (
                        <Pressable onPress={() => setQuery('')} hitSlop={10} accessibilityRole="button" accessibilityLabel={tr("Clear search")}>
                            <Ionicons name="close-circle" size={18} color={Colors.textSecondary} />
                        </Pressable>
                    )}
                </View>
            )}

            <View style={styles.group}>
                <Text style={styles.groupHeading} accessibilityRole="header">
                    {`Projects · ${sortedProjects.length}`}
                </Text>
                {visibleProjects.length === 0 ? (
                    <Text style={styles.noMatch}>No project matches “{query.trim()}”.</Text>
                ) : (
                    <View style={styles.card}>
                        {visibleProjects.map((p, i) => {
                            const status = projectStatus(p);
                            return (
                                <View key={p._id}>
                                    <Pressable
                                        onPress={() => chooseProject(p)}
                                        style={({ pressed }) => [styles.row, pressed && styles.rowPressed]}
                                        accessibilityRole="button"
                                        accessibilityLabel={tr(`${p.name}, ${PROJECT_STATUS_LABEL[status]}`)}
                                        accessibilityHint={tr("Shows this project's reports")}
                                    >
                                        <View style={[styles.rowIcon, { backgroundColor: Colors.primaryLight }]}>
                                            <Ionicons name="business-outline" size={20} color={Colors.primaryText} />
                                        </View>
                                        <View style={styles.rowText}>
                                            <Text style={styles.rowTitle} numberOfLines={1}>{rawText(p.name)}</Text>
                                            <View style={styles.metaRow}>
                                                <View style={[styles.statusChip, statusChipStyle(status)]}>
                                                    <Text style={[styles.statusText, { color: statusColor(status) }]}>
                                                        {PROJECT_STATUS_LABEL[status]}
                                                    </Text>
                                                </View>
                                                {!!p.address && (
                                                    <Text style={styles.metaText} numberOfLines={1}>{rawText(p.address)}</Text>
                                                )}
                                            </View>
                                        </View>
                                        <Ionicons name="chevron-forward" size={18} color={Colors.textTertiary} />
                                    </Pressable>
                                    {i < visibleProjects.length - 1 && <View style={styles.divider} />}
                                </View>
                            );
                        })}
                    </View>
                )}
            </View>

            {ctx?.canExportAll && projects.length > 1 && !search && renderGroup('All projects', [allProjectsItem])}
        </>
    );

    // Step 2: that project's reports
    const renderReports = (p: Project) => (
        <>
            <Pressable
                onPress={() => {
                    haptic();
                    backToProjects();
                }}
                disabled={!!busy}
                style={({ pressed }) => [styles.projectCard, pressed && styles.rowPressed]}
                accessibilityRole="button"
                accessibilityLabel={tr(`Reports for ${p.name}`)}
                accessibilityHint={tr("Choose another project")}
            >
                <View style={styles.projectIcon}>
                    <Ionicons name="business" size={22} color={Colors.onPrimary} />
                </View>
                <View style={styles.rowText}>
                    <Text style={styles.projectLabel}>Reports for</Text>
                    <Text style={styles.projectName} numberOfLines={1}>{rawText(p.name)}</Text>
                    {!!p.address && <Text style={styles.projectAddress} numberOfLines={1}>{rawText(p.address)}</Text>}
                </View>
                {projects.length > 1 && (
                    <View style={styles.changePill}>
                        <Text style={styles.changeText}>Change</Text>
                        <Ionicons name="swap-horizontal" size={14} color={Colors.primaryText} />
                    </View>
                )}
            </Pressable>

            {renderGroup('View', onScreen)}
            {renderGroup('PDF reports', pdfReports)}
            {renderGroup('Excel', excelReports)}

            <Text style={styles.closingNote}>
                Files open in your share sheet, so you can save, print or send them on WhatsApp or email.
            </Text>
        </>
    );

    const renderBody = () => {
        if (!ctx) {
            return renderEmpty(
                'lock-closed-outline',
                'No reports for you yet',
                'Reports are available to owners, admins and project partners.'
            );
        }
        if (ctx.loading && projects.length === 0) {
            return (
                <View style={styles.empty}>
                    <ActivityIndicator color={Colors.primary} />
                    <Text style={styles.emptyBody}>Loading your projects…</Text>
                </View>
            );
        }
        if (projects.length === 0) {
            return renderEmpty(
                'business-outline',
                'No projects yet',
                'Add a project and its reports will show up here.',
                ctx.canExportAll ? { label: 'Add a project', onPress: () => router.push('/(tabs)/add-project' as any) } : undefined
            );
        }
        return project ? renderReports(project) : renderProjectList();
    };

    // Embedded in the Insights tab, which draws the title and the top safe area
    const Root = embedded ? View : SafeAreaView;
    return (
        <Root style={styles.safe} {...(embedded ? {} : { edges: ['top', 'left', 'right'] as const })}>
            <View style={[styles.header, embedded && styles.headerEmbedded]}>
                {project ? (
                    <Pressable
                        onPress={backToProjects}
                        disabled={!!busy}
                        hitSlop={8}
                        style={({ pressed }) => [styles.backButton, pressed && { opacity: 0.6 }]}
                        accessibilityRole="button"
                        accessibilityLabel={tr("Back to projects")}
                    >
                        <Ionicons name="chevron-back" size={22} color={Colors.primaryText} />
                        <Text style={styles.backText}>Projects</Text>
                    </Pressable>
                ) : null}
                {!embedded && <Text style={styles.title} accessibilityRole="header">Reports</Text>}
                {/* Embedded, Insights' own subtitle already says this until a project is open */}
                {(!embedded || project) && (
                    <Text style={styles.subtitle}>
                        {project ? 'Open or download any report below' : 'Choose a project to see its reports'}
                    </Text>
                )}
            </View>

            <ScrollView
                // A new key per step so each one starts at the top
                key={project?._id ?? 'projects'}
                contentContainerStyle={[styles.content, { paddingBottom: tabBarSpace + Spacing.md }]}
                showsVerticalScrollIndicator={false}
                keyboardShouldPersistTaps="handled"
                keyboardDismissMode="on-drag"
                refreshControl={
                    ctx ? (
                        <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={Colors.primary} colors={[Colors.primary]} />
                    ) : undefined
                }
            >
                {renderBody()}
            </ScrollView>

            {!!project?._id && (
                <ReportGenerator
                    visible={completeOpen}
                    onClose={() => setCompleteOpen(false)}
                    initialProjectId={project._id}
                    clientData={{ companyName }}
                    userData={{ name: userName, firstName: user?.firstName, lastName: user?.lastName, company: companyName }}
                />
            )}
        </Root>
    );
};

const statusColor = (status: ProjectStatus) =>
    status === 'completed' ? Colors.successText : status === 'upcoming' ? Colors.warningText : Colors.primaryText;
const statusChipStyle = (status: ProjectStatus) =>
    status === 'completed'
        ? { backgroundColor: Colors.successLight, borderColor: Colors.successBorder }
        : status === 'upcoming'
          ? { backgroundColor: Colors.warningLight, borderColor: Colors.warningBorder }
          : { backgroundColor: Colors.primaryLight, borderColor: Colors.primaryBorder };

const styles = themed(() =>
    StyleSheet.create({
        safe: { flex: 1, backgroundColor: Colors.background },
        header: {
            paddingHorizontal: Spacing.md,
            paddingTop: Spacing.sm,
            paddingBottom: Spacing.sm,
        },
        headerEmbedded: { paddingTop: 0 },
        backButton: {
            flexDirection: 'row',
            alignItems: 'center',
            alignSelf: 'flex-start',
            minHeight: 36,
            marginLeft: -6,
            marginBottom: 2,
        },
        backText: { ...Type.callout, fontWeight: '600', color: Colors.primaryText },
        title: { ...Type.title1, color: Colors.textPrimary },
        subtitle: { ...Type.subhead, color: Colors.textSecondary, marginTop: 2 },
        content: { paddingHorizontal: Spacing.md, paddingTop: Spacing.xs },

        projectCard: {
            flexDirection: 'row',
            alignItems: 'center',
            gap: Spacing.sm + 2,
            padding: Spacing.md,
            borderRadius: Radius.xl,
            backgroundColor: Colors.surface,
            borderWidth: 1,
            borderColor: Colors.primaryBorder,
            ...Shadow.sm,
        },
        projectIcon: {
            width: 44,
            height: 44,
            borderRadius: Radius.md,
            backgroundColor: Colors.primary,
            alignItems: 'center',
            justifyContent: 'center',
        },
        projectLabel: { ...Type.caption1, color: Colors.textSecondary, fontWeight: '600', textTransform: 'uppercase', letterSpacing: 0.5 },
        projectName: { ...Type.headline, color: Colors.textPrimary, marginTop: 1 },
        projectAddress: { ...Type.footnote, color: Colors.textSecondary, marginTop: 1 },
        changePill: {
            flexDirection: 'row',
            alignItems: 'center',
            gap: 2,
            minHeight: 32,
            paddingHorizontal: Spacing.sm,
            borderRadius: Radius.full,
            backgroundColor: Colors.primaryLight,
        },
        changeText: { ...Type.footnote, fontWeight: '600', color: Colors.primaryText },

        group: { marginTop: Spacing.lg - 4 },
        groupHeading: {
            ...Type.footnote,
            fontWeight: '700',
            color: Colors.textSecondary,
            textTransform: 'uppercase',
            letterSpacing: 0.5,
            marginBottom: Spacing.xs + 2,
            marginLeft: Spacing.xxs,
        },
        card: {
            backgroundColor: Colors.surface,
            borderRadius: Radius.xl,
            borderWidth: 1,
            borderColor: Colors.border,
            overflow: 'hidden',
            ...Shadow.sm,
        },
        row: {
            flexDirection: 'row',
            alignItems: 'center',
            gap: Spacing.sm + 2,
            minHeight: 64,
            paddingHorizontal: Spacing.md,
            paddingVertical: Spacing.sm + 2,
        },
        rowPressed: { backgroundColor: Colors.fill },
        rowDisabled: { opacity: 0.45 },
        rowIcon: {
            width: 40,
            height: 40,
            borderRadius: Radius.md,
            alignItems: 'center',
            justifyContent: 'center',
        },
        rowText: { flex: 1, minWidth: 0 },
        metaRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.xs, marginTop: 4 },
        metaText: { ...Type.footnote, color: Colors.textSecondary, flexShrink: 1 },
        statusChip: { paddingHorizontal: 7, paddingVertical: 2, borderRadius: Radius.full, borderWidth: 1 },
        statusText: { ...Type.caption2, fontWeight: '700' },
        searchBox: {
            flexDirection: 'row',
            alignItems: 'center',
            gap: Spacing.xs + 2,
            minHeight: 44,
            paddingHorizontal: Spacing.sm + 2,
            borderRadius: Radius.lg,
            backgroundColor: Colors.surface,
            borderWidth: 1,
            borderColor: Colors.border,
        },
        searchInput: { flex: 1, ...Type.callout, color: Colors.textPrimary, paddingVertical: Spacing.xs },
        noMatch: { ...Type.subhead, color: Colors.textSecondary, textAlign: 'center', paddingVertical: Spacing.lg },
        rowTitle: { ...Type.callout, fontWeight: '600', color: Colors.textPrimary },
        rowDescription: { ...Type.footnote, color: Colors.textSecondary, marginTop: 2 },
        divider: { height: StyleSheet.hairlineWidth, backgroundColor: Colors.separator, marginLeft: Spacing.md + 40 + Spacing.sm + 2 },
        closingNote: {
            ...Type.footnote,
            color: Colors.textTertiary,
            textAlign: 'center',
            marginTop: Spacing.lg,
            marginHorizontal: Spacing.md,
        },

        empty: { alignItems: 'center', paddingTop: Spacing.xxl, paddingHorizontal: Spacing.lg, gap: Spacing.sm },
        emptyIcon: {
            width: 64,
            height: 64,
            borderRadius: 32,
            backgroundColor: Colors.primaryLight,
            alignItems: 'center',
            justifyContent: 'center',
            marginBottom: Spacing.xxs,
        },
        emptyTitle: { ...Type.title3, color: Colors.textPrimary, textAlign: 'center' },
        emptyBody: { ...Type.subhead, color: Colors.textSecondary, textAlign: 'center', maxWidth: 300 },
        emptyButton: {
            marginTop: Spacing.sm,
            minHeight: 44,
            paddingHorizontal: Spacing.lg,
            borderRadius: Radius.lg,
            backgroundColor: Colors.primary,
            alignItems: 'center',
            justifyContent: 'center',
        },
        emptyButtonText: { ...Type.callout, fontWeight: '600', color: Colors.onPrimary },
    })
);

export default ReportsScreen;
