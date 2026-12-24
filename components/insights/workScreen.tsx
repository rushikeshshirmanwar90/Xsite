import PieChart, { PieChartColors20 } from '@/components/PieChart';
import PieChartLegend, { type LegendItem } from '@/components/PieChartLegend';
import { Colors, themed } from '@/constants/theme';
import { formatCurrency } from '@/utils/analytics';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import React, { useCallback, useEffect, useState } from 'react';
import { Text, tr } from '@/i18n/native';
import { ActivityIndicator, RefreshControl, ScrollView, StyleSheet, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

// What the two contractor-work screens of Insights share: the header, the total card, the pie card and their styles.
// Kept plain on purpose: white cards on the app background, theme text colours, colour only where it means something.

/** Loads when opened and on pull to refresh */
export const useLoaded = <T,>(load: () => Promise<T>) => {
    const [data, setData] = useState<T | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [refreshing, setRefreshing] = useState(false);

    const run = useCallback(
        () =>
            load()
                .then((d) => { setData(d); setError(null); })
                .catch((e) => setError(e?.response?.data?.message || 'Could not load the costs. Check the connection and try again.')),
        [load],
    );
    useEffect(() => { run(); }, [run]);

    const refresh = async () => {
        setRefreshing(true);
        await run();
        setRefreshing(false);
    };
    return { data, error, refreshing, refresh };
};

interface PageProps {
    title: string;
    subtitle: string;
    error: string | null;
    loading: boolean;
    refreshing: boolean;
    onRefresh: () => void;
    children: React.ReactNode;
}

export const Page = ({ title, subtitle, error, loading, refreshing, onRefresh, children }: PageProps) => {
    const router = useRouter();
    return (
        <SafeAreaView style={styles.container}>
            <View style={styles.header}>
                <TouchableOpacity onPress={() => router.back()} style={styles.backButton} accessibilityRole="button" accessibilityLabel={tr("Back")}>
                    <Ionicons name="arrow-back" size={22} color={Colors.textPrimary} />
                </TouchableOpacity>
                <View style={styles.flex}>
                    <Text style={styles.headerTitle} numberOfLines={1} accessibilityRole="header">{title}</Text>
                    <Text style={styles.headerSubtitle} numberOfLines={1}>{subtitle}</Text>
                </View>
            </View>
            <ScrollView
                showsVerticalScrollIndicator={false}
                contentContainerStyle={styles.content}
                refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
            >
                {!!error && <Text style={styles.error}>{error}</Text>}
                {loading && !error && <ActivityIndicator size="large" color={Colors.primaryText} style={styles.spinner} />}
                {children}
            </ScrollView>
        </SafeAreaView>
    );
};

export interface Figure { label: string; value: string; alert?: boolean }

/** Small labelled amounts side by side; only an alert one is red */
export const Figures = ({ items }: { items: Figure[] }) => (
    <View style={styles.figures}>
        {items.map((f) => (
            <View key={f.label} style={[styles.figure, (items.length === 2 || items.length === 4) && styles.figureHalf]}>
                <Text style={styles.muted}>{f.label}</Text>
                <Text style={[styles.figureValue, f.alert && styles.alert]} numberOfLines={1} adjustsFontSizeToFit>{f.value}</Text>
            </View>
        ))}
    </View>
);

/** The total at the top of a screen, with what it is made of */
export const Summary = ({ total, parts }: { total: string; parts: Figure[] }) => (
    <View style={[styles.card, styles.cardBody]}>
        <View>
            <Text style={styles.muted}>Total expenses</Text>
            <Text style={styles.total} numberOfLines={1} adjustsFontSizeToFit>{total}</Text>
        </View>
        <Figures items={parts} />
    </View>
);

export interface Slice { key: string; name: string; paise: number; description?: string }
/** A part of the legend: an optional divider title, and whether its rows open something */
export interface SliceGroup { title?: string; slices: Slice[]; opens?: boolean }

interface ChartCardProps {
    title: string;
    subtitle: string;
    hint?: string;
    centre: string;
    groups: SliceGroup[];
    onPress?: (key: string) => void;
    children?: React.ReactNode;
}

/** The pie and its legend in one card; empty amounts stay in the legend but have no slice */
export const ChartCard = ({ title, subtitle, hint, centre, groups, onPress, children }: ChartCardProps) => {
    const all = groups.flatMap((g) => g.slices);
    const sum = all.reduce((s, x) => s + x.paise, 0);
    const percent = (paise: number) => (sum ? ((paise / sum) * 100).toFixed(1) : '0');
    const color = (key: string) => PieChartColors20[all.findIndex((x) => x.key === key) % PieChartColors20.length];
    const opens = new Set(groups.filter((g) => g.opens).flatMap((g) => g.slices.map((x) => x.key)));
    const press = (key: string) => { if (opens.has(key)) onPress?.(key); };

    return (
        <View style={[styles.card, styles.cardBody]}>
            <View>
                <Text style={styles.title} accessibilityRole="header">{title}</Text>
                <Text style={styles.muted}>{subtitle}</Text>
                {!!hint && <Text style={styles.muted}>{hint}</Text>}
            </View>
            {sum > 0 && (
                <View style={styles.chart}>
                    <PieChart
                        data={all.filter((x) => x.paise > 0).map((x) => ({
                            key: x.key,
                            name: x.name,
                            value: x.paise / 100,
                            formattedBudget: formatCurrency(x.paise / 100),
                            percentage: percent(x.paise),
                            svg: { fill: color(x.key).primary, gradientId: `gradient-${all.indexOf(x)}` },
                        }))}
                        colors={PieChartColors20}
                        size={280}
                        labelType="amount"
                        onSlicePress={press}
                        centerContent={{ label: '', value: formatCurrency(sum / 100), subtitle: centre }}
                    />
                </View>
            )}
            {groups.filter((g) => g.slices.length > 0).map((g, i) => (
                <View key={g.title ?? i}>
                    {!!g.title && (
                        <View style={styles.separator}>
                            <View style={styles.separatorLine} />
                            <Text style={styles.separatorText}>{g.title}</Text>
                            <View style={styles.separatorLine} />
                        </View>
                    )}
                    <PieChartLegend
                        items={g.slices.map((x): LegendItem => ({
                            key: x.key,
                            name: x.name,
                            value: formatCurrency(x.paise / 100),
                            percentage: percent(x.paise),
                            color: color(x.key).primary,
                            description: x.description,
                        }))}
                        onItemClick={g.opens ? press : undefined}
                        showPercentage
                        showDescription
                    />
                </View>
            ))}
            {children}
        </View>
    );
};

export const Line = ({ label, value, sub, strong }: { label: string; value: string; sub?: string; strong?: boolean }) => (
    <View style={styles.line}>
        <View style={styles.flex}>
            <Text style={[styles.text, strong && styles.strong]}>{label}</Text>
            {!!sub && <Text style={styles.muted}>{sub}</Text>}
        </View>
        <Text style={[styles.text, strong && styles.strong]}>{value}</Text>
    </View>
);

export const styles = themed(() =>
    StyleSheet.create({
        container: { flex: 1, backgroundColor: Colors.background },
        flex: { flex: 1 },
        header: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 8, paddingVertical: 8, backgroundColor: Colors.surface, borderBottomWidth: 1, borderBottomColor: Colors.border },
        backButton: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
        headerTitle: { fontSize: 17, fontWeight: '700', color: Colors.textPrimary },
        headerSubtitle: { fontSize: 12, color: Colors.textSecondary, marginTop: 2 },
        content: { paddingBottom: 48 },
        spinner: { marginTop: 24 },
        card: { marginHorizontal: 16, marginTop: 12, borderRadius: 14, borderWidth: 1, borderColor: Colors.border, backgroundColor: Colors.surface },
        cardBody: { padding: 16, gap: 12 },
        total: { fontSize: 30, fontWeight: '700', color: Colors.textPrimary, marginTop: 2, fontVariant: ['tabular-nums'] },
        figures: { flexDirection: 'row', flexWrap: 'wrap', rowGap: 12, paddingTop: 12, borderTopWidth: 1, borderTopColor: Colors.borderLight },
        figure: { width: '33.33%', paddingRight: 8, gap: 2 },
        figureHalf: { width: '50%' },
        figureValue: { fontSize: 15, fontWeight: '700', color: Colors.textPrimary, fontVariant: ['tabular-nums'] },
        alert: { color: Colors.errorText },
        title: { fontSize: 16, fontWeight: '700', color: Colors.textPrimary, marginBottom: 2 },
        chart: { alignItems: 'center' },
        separator: { flexDirection: 'row', alignItems: 'center', marginVertical: 12, paddingHorizontal: 8 },
        separatorLine: { flex: 1, height: 1, backgroundColor: Colors.borderLight },
        separatorText: { marginHorizontal: 12, fontSize: 12, fontWeight: '600', color: Colors.textSecondary },
        section: { fontSize: 15, fontWeight: '700', color: Colors.textPrimary, marginHorizontal: 16, marginTop: 24 },
        divided: { borderTopWidth: 1, borderTopColor: Colors.borderLight, paddingTop: 8, gap: 4 },
        line: { flexDirection: 'row', alignItems: 'center', gap: 12 },
        text: { fontSize: 14, color: Colors.textPrimary },
        strong: { fontWeight: '700' },
        muted: { fontSize: 12, color: Colors.textSecondary },
        note: { fontSize: 13, color: Colors.textSecondary, marginHorizontal: 16, marginTop: 12 },
        error: { fontSize: 14, color: Colors.errorText, marginHorizontal: 16, marginTop: 12 },
    }),
);
