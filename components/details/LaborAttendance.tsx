import { Ionicons } from '@expo/vector-icons';
import React, { useState } from 'react';
import { Text, tr } from '@/i18n/native';
import { StyleSheet, TouchableOpacity, View } from 'react-native';

import { Colors, themed } from '@/constants/theme';
import { Labor } from '@/types/labor';
import { isUnskilled, skillCounts } from '@/utils/attendance';
import { showsAmount } from '@/utils/countOnly';

export type AttendanceDay = { date: string; label: string; entries: Labor[] };

const rupees = (n: number) => `₹${(n || 0).toLocaleString('en-IN')}`;

/** Labor as an attendance register: one row per day with its skilled and unskilled workers. A day opens to its entries. */
const LaborAttendance = ({ days, miniSections }: { days: AttendanceDay[]; miniSections: { _id: string; name: string }[] }) => {
    const [open, setOpen] = useState('');
    const total = skillCounts(days.flatMap((d) => d.entries));

    return (
        <View style={styles.sheet}>
            <View style={[styles.row, styles.head]}>
                <Text style={[styles.headText, styles.dateCol]}>Date</Text>
                <Text style={[styles.headText, styles.numCol]}>Skilled</Text>
                <Text style={[styles.headText, styles.numCol]}>Unskilled</Text>
                <View style={styles.iconCol} />
            </View>

            {days.map((day) => {
                const n = skillCounts(day.entries);
                const expanded = open === day.date;
                return (
                    <View key={day.date} style={styles.divider}>
                        <TouchableOpacity
                            style={[styles.row, expanded && styles.rowOpen]}
                            onPress={() => setOpen(expanded ? '' : day.date)}
                            accessibilityRole="button"
                            accessibilityState={{ expanded }}
                            accessibilityLabel={tr(`${day.label}: ${n.skilled} skilled, ${n.unskilled} unskilled`)}
                        >
                            <Text style={[styles.date, styles.dateCol]} numberOfLines={1}>{day.label}</Text>
                            <Text style={[styles.num, styles.numCol, !n.skilled && styles.none]}>{n.skilled}</Text>
                            <Text style={[styles.num, styles.numCol, !n.unskilled && styles.none]}>{n.unskilled}</Text>
                            <View style={styles.iconCol}>
                                <Ionicons name={expanded ? 'chevron-up' : 'chevron-down'} size={16} color={Colors.textSecondary} />
                            </View>
                        </TouchableOpacity>
                        {expanded && (
                            <View style={styles.entries}>
                                {day.entries.map((e, i) => {
                                    const place = miniSections.find((m) => m._id === e.miniSectionId)?.name;
                                    return (
                                        <View key={`${e._id}-${i}`} style={styles.entry}>
                                            <View style={{ flex: 1, gap: 2 }}>
                                                <Text style={styles.type}>{e.type}</Text>
                                                <Text style={styles.muted}>{[isUnskilled(e) ? 'Unskilled' : 'Skilled', e.category, place].filter(Boolean).join('  ·  ')}</Text>
                                                {!!e.description && <Text style={styles.muted}>{e.description}</Text>}
                                            </View>
                                            {showsAmount(e) ? (
                                                <View style={{ alignItems: 'flex-end', gap: 2 }}>
                                                    <Text style={styles.type}>{rupees(e.totalCost)}</Text>
                                                    <Text style={styles.muted}>{e.count} × {rupees(e.perLaborCost)}</Text>
                                                </View>
                                            ) : (
                                                <Text style={styles.type}>{e.count} {e.count === 1 ? 'worker' : 'workers'}</Text>
                                            )}
                                        </View>
                                    );
                                })}
                            </View>
                        )}
                    </View>
                );
            })}

            <View style={[styles.row, styles.divider, styles.head]}>
                <Text style={[styles.date, styles.dateCol]}>Total, {days.length} {days.length === 1 ? 'day' : 'days'}</Text>
                <Text style={[styles.num, styles.numCol]}>{total.skilled}</Text>
                <Text style={[styles.num, styles.numCol]}>{total.unskilled}</Text>
                <View style={styles.iconCol} />
            </View>
        </View>
    );
};

const styles = themed(() => StyleSheet.create({
    sheet: { marginHorizontal: 16, marginTop: 12, backgroundColor: Colors.surface, borderRadius: 14, borderWidth: 1, borderColor: Colors.border, overflow: 'hidden' },
    row: { flexDirection: 'row', alignItems: 'center', minHeight: 48, paddingHorizontal: 14, gap: 8 },
    rowOpen: { backgroundColor: Colors.primaryLight },
    head: { backgroundColor: Colors.fill },
    headText: { fontSize: 12, fontWeight: '700', color: Colors.textSecondary },
    divider: { borderTopWidth: 1, borderTopColor: Colors.borderLight },
    dateCol: { flex: 1 },
    numCol: { width: 72, textAlign: 'center' },
    iconCol: { width: 16 },
    date: { fontSize: 14, fontWeight: '600', color: Colors.textPrimary },
    num: { fontSize: 17, fontWeight: '800', color: Colors.textPrimary, fontVariant: ['tabular-nums'] },
    none: { color: Colors.textTertiary, fontWeight: '500' },
    entries: { paddingHorizontal: 14 },
    entry: { flexDirection: 'row', gap: 12, paddingVertical: 10, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: Colors.border },
    type: { fontSize: 14, fontWeight: '700', color: Colors.textPrimary },
    muted: { fontSize: 12, color: Colors.textSecondary },
}));

export default LaborAttendance;
