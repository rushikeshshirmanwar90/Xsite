import LaborAttendance from '@/components/details/LaborAttendance';
import { Figures, Line, Page, styles as base, Summary, useLoaded } from '@/components/insights/workScreen';
import { Colors, themed } from '@/constants/theme';
import { fetchWorkDetail } from '@/functions/contractWork';
import type { Labor } from '@/types/labor';
import { attendanceDays, dayLabel, rupees, type AttendanceEntry, type WorkContractor, type WorkDetail } from '@/utils/workCostView';
import { Ionicons } from '@expo/vector-icons';
import { useLocalSearchParams } from 'expo-router';
import React, { useCallback, useState } from 'react';
import { rawText, Text, tr, typedText } from '@/i18n/native';
import { StyleSheet, TouchableOpacity, View } from 'react-native';

// One contractor work (e.g. Finishing Works) in two tabs: the materials used on it, and the contractor (what is
// spent, bills or payments, labor attendance). Plain lists, no charts. Blue marks the chosen tab and each material's
// share; red is only for money due or a rejected bill, amber only for a bill that waits.

type Tab = 'materials' | 'contractor';
const TABS: { key: Tab; label: string }[] = [
    { key: 'materials', label: 'Materials' },
    { key: 'contractor', label: 'Contractor' },
];

const STATUS = { waiting: 'Waiting for approval', approved: 'Approved', paid: 'Paid', rejected: 'Rejected' };

const Tabs = ({ tab, onChange, counts }: { tab: Tab; onChange: (t: Tab) => void; counts: Record<Tab, number> }) => (
    <View style={styles.tabs} accessibilityRole="tablist">
        {TABS.map((t) => {
            const active = tab === t.key;
            return (
                <TouchableOpacity
                    key={t.key}
                    style={[styles.tab, active && styles.tabActive]}
                    onPress={() => onChange(t.key)}
                    accessibilityRole="tab"
                    accessibilityState={{ selected: active }}
                >
                    <Text style={[styles.tabText, active && styles.tabTextActive]}>{t.label} ({counts[t.key]})</Text>
                </TouchableOpacity>
            );
        })}
    </View>
);

const Materials = ({ lines, total }: { lines: WorkDetail['materials']; total: number }) => {
    const [open, setOpen] = useState('');
    if (lines.length === 0) {
        return <Text style={styles.empty}>No material recorded under this work. Material recorded without a work is listed on the project page.</Text>;
    }
    return (
        <View style={base.card}>
            {lines.map((m, index) => {
                const key = `${m.name}|${m.unit}`;
                const expanded = open === key;
                const share = total > 0 ? Math.round((m.cost / total) * 100) : 0;
                return (
                    <View key={key} style={index > 0 && styles.rule}>
                        <TouchableOpacity
                            style={styles.material}
                            onPress={() => setOpen(expanded ? '' : key)}
                            accessibilityRole="button"
                            accessibilityState={{ expanded }}
                            accessibilityLabel={tr(`${m.name}, ${m.qty} ${m.unit}, ${rupees(m.cost)}`)}
                        >
                            <View style={styles.row}>
                                <Text style={[styles.name, base.flex]}>{rawText(m.name)}</Text>
                                <Text style={styles.name}>{rupees(m.cost)}</Text>
                            </View>
                            <View style={styles.track}>
                                <View style={[styles.bar, { width: `${share}%` }]} />
                            </View>
                            <View style={styles.row}>
                                <Text style={[base.muted, base.flex]}>{m.qty} {m.unit}  ·  {share}% of material</Text>
                                <Ionicons name={expanded ? 'chevron-up' : 'chevron-down'} size={16} color={Colors.textTertiary} />
                            </View>
                        </TouchableOpacity>
                        {expanded && (
                            <View style={styles.uses}>
                                {m.uses.map((u, i) => (
                                    <View key={`${u.date}-${i}`} style={base.divided}>
                                        <Line label={dayLabel(u.date)} sub={[u.area, u.item, `${u.qty} ${m.unit}`].filter(Boolean).join('  ·  ')} value={rupees(u.cost)} />
                                    </View>
                                ))}
                            </View>
                        )}
                    </View>
                );
            })}
        </View>
    );
};

const Contractor = ({ c }: { c: WorkContractor }) => (
    <View style={[base.card, base.cardBody]}>
        <View>
            <Text style={styles.name}>{rawText(c.name)}</Text>
            <Text style={base.muted}>Contract {rupees(c.contract)}{c.hasRates ? '' : '  ·  without rates'}</Text>
        </View>
        <Figures
            items={[
                { label: 'Cost', value: rupees(c.cost) },
                { label: 'Paid', value: rupees(c.paid) },
                { label: 'Due', value: rupees(c.due), alert: c.due > 0 },
            ]}
        />

        {(c.approved !== null || c.labour > 0 || c.waiting > 0 || c.advance > 0) && (
            <View style={styles.block}>
                {c.approved !== null && <Line label="Approved bills" value={rupees(c.approved)} />}
                {c.labour > 0 && <Line label={c.hasRates ? 'Labour logged earlier' : 'Labour logged'} value={rupees(c.labour)} />}
                {c.waiting > 0 && <Line label="Waiting for approval" sub="Not counted in cost" value={rupees(c.waiting)} />}
                {c.advance > 0 && <Line label="Paid ahead of work" sub="Not counted in cost" value={rupees(c.advance)} />}
                {!c.hasRates && c.paid > c.labour && <Text style={base.muted}>Cost is the amount paid, because it is more than the labour logged.</Text>}
            </View>
        )}

        <View style={styles.block}>
            <Text style={styles.subhead} accessibilityRole="header">{c.hasRates ? 'Bills' : 'Payments'}</Text>
            {c.hasRates && c.bills.length === 0 && <Text style={base.muted}>No bills yet.</Text>}
            {!c.hasRates && c.payments.length === 0 && <Text style={base.muted}>No payments yet.</Text>}
            {c.bills.map((b) => (
                <View key={b.id} style={base.divided}>
                    <Line label={dayLabel(b.date)} value={rupees(b.amount)} />
                    <Text style={[base.muted, b.status === 'waiting' && styles.waiting, b.status === 'rejected' && base.alert]}>{STATUS[b.status]}</Text>
                    {b.items.map((i, index) => (
                        <Text key={`${i.name}-${index}`} style={base.muted}>{rawText(i.name)}: {rupees(i.amount)}</Text>
                    ))}
                    {b.opening && <Text style={base.muted}>Opening balance, counted in labour</Text>}
                    {b.discount > 0 && <Text style={base.muted}>Discount: {rupees(b.discount)}</Text>}
                    {b.due > 0 && <Text style={[base.muted, base.alert]}>Due on this bill: {rupees(b.due)}</Text>}
                </View>
            ))}
            {c.payments.map((p, index) => (
                <View key={`${p.date}-${index}`} style={base.divided}>
                    <Line label={dayLabel(p.date)} sub={`Payment (${p.type})`} value={rupees(p.amount)} />
                </View>
            ))}
        </View>
    </View>
);

const Attendance = ({ name, entries }: { name: string; entries: AttendanceEntry[] }) => (
    <View>
        <Text style={base.section} accessibilityRole="header">Labour attendance · {rawText(name)}</Text>
        {entries.length === 0 ? (
            <Text style={base.note}>No attendance recorded.</Text>
        ) : (
            <LaborAttendance
                // The table reads only the fields these entries carry
                days={attendanceDays(entries).map((d) => ({ ...d, entries: d.entries as unknown as Labor[] }))}
                miniSections={entries.filter((e) => e.miniSectionId && e.miniSectionName).map((e) => ({ _id: e.miniSectionId!, name: e.miniSectionName! }))}
            />
        )}
    </View>
);

export default function WorkDetailScreen() {
    const { projectId, projectName, work, workName } = useLocalSearchParams<{ projectId: string; projectName?: string; work: string; workName?: string }>();
    const load = useCallback(() => fetchWorkDetail(projectId, work), [projectId, work]);
    const { data, error, refreshing, refresh } = useLoaded(load);
    const [tab, setTab] = useState<Tab>('materials');

    const workerDays = data
        ? Math.round([...data.contractors.flatMap((c) => c.attendance), ...data.teamAttendance].reduce((s, e) => s + (e.count || 0), 0) * 100) / 100
        : 0;

    return (
        <Page title={typedText(workName) || 'Work'} subtitle={typedText(projectName) || 'Project'} error={error} loading={!data} refreshing={refreshing} onRefresh={refresh}>
            {data && (
                <>
                    <Summary
                        total={rupees(data.total)}
                        parts={[
                            { label: 'Material', value: rupees(data.material) },
                            { label: 'Contractor', value: rupees(data.contractorCost) },
                            ...(data.teamLabour > 0 ? [{ label: 'Your team', value: rupees(data.teamLabour) }] : []),
                            { label: 'Worker days', value: String(workerDays) },
                        ]}
                    />
                    <Tabs tab={tab} onChange={setTab} counts={{ materials: data.materials.length, contractor: data.contractors.length }} />

                    {tab === 'materials' ? (
                        <Materials lines={data.materials} total={data.material} />
                    ) : (
                        <>
                            {data.contractors.map((c) => (
                                <View key={c.contractId}>
                                    <Contractor c={c} />
                                    <Attendance name={c.name} entries={c.attendance} />
                                </View>
                            ))}
                            {data.teamAttendance.length > 0 && <Attendance name="Added by your team" entries={data.teamAttendance} />}
                        </>
                    )}
                </>
            )}
        </Page>
    );
}

const styles = themed(() =>
    StyleSheet.create({
        tabs: { flexDirection: 'row', marginHorizontal: 16, marginTop: 12, borderBottomWidth: 1, borderBottomColor: Colors.border },
        tab: { flex: 1, minHeight: 44, alignItems: 'center', justifyContent: 'center', borderBottomWidth: 2, borderBottomColor: 'transparent', marginBottom: -1 },
        tabActive: { borderBottomColor: Colors.primary },
        tabText: { fontSize: 14, fontWeight: '600', color: Colors.textSecondary },
        tabTextActive: { color: Colors.textPrimary, fontWeight: '700' },
        material: { padding: 16, gap: 8 },
        rule: { borderTopWidth: 1, borderTopColor: Colors.borderLight },
        row: { flexDirection: 'row', alignItems: 'center', gap: 12 },
        name: { fontSize: 15, fontWeight: '700', color: Colors.textPrimary, fontVariant: ['tabular-nums'] },
        track: { height: 3, borderRadius: 2, backgroundColor: Colors.fill, overflow: 'hidden' },
        bar: { height: 3, borderRadius: 2, backgroundColor: Colors.primary },
        uses: { paddingHorizontal: 16, paddingBottom: 12, gap: 8 },
        block: { gap: 8, paddingTop: 12, borderTopWidth: 1, borderTopColor: Colors.borderLight },
        subhead: { fontSize: 13, fontWeight: '700', color: Colors.textPrimary },
        waiting: { color: Colors.warningText },
        empty: { fontSize: 13, lineHeight: 19, textAlign: 'center', color: Colors.textSecondary, marginHorizontal: 32, marginTop: 24 },
    }),
);
