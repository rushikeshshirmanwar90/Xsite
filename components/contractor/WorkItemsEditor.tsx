import { Colors, themed } from '@/constants/theme';
import { moneyText } from '@/utils/payments';
import {
    COMMON_WORKS,
    UNITS,
    rateSuggestion,
    rowAmountPaise,
    editorTotal,
    type EditorRow,
} from '@/utils/contractWork';
import { Ionicons } from '@expo/vector-icons';
import React from 'react';
import { Text, TextInput, tr } from '@/i18n/native';
import { ScrollView, StyleSheet, TouchableOpacity, View } from 'react-native';

// "Works and rates" (payments plan, Step 17): each work has its own quantity and rate, and the
// total is the sum. The server works out the real amounts; the numbers here are what is typed.

interface Props {
    rows: EditorRow[];
    onChange: (rows: EditorRow[]) => void;
    /** The builder's last rate for each work (rupees), to suggest */
    remembered?: Record<string, number>;
    error?: string | null;
}

const WorkItemsEditor: React.FC<Props> = ({ rows, onChange, remembered = {}, error }) => {
    const set = (i: number, patch: Partial<EditorRow>) => onChange(rows.map((r, n) => (n === i ? { ...r, ...patch } : r)));
    const add = (name = '') => {
        const rate = name ? rateSuggestion(remembered, name, 'sqft') : null;
        onChange([...rows, { name, unit: 'sqft', qtyText: '', rateText: rate !== null ? String(rate) : '' }]);
    };

    return (
        <View accessibilityLabel={tr("Works and rates")}>
            <Text style={styles.heading}>WORKS AND RATES</Text>
            {rows.map((r, i) => {
                const fixed = r.unit === 'fixed';
                const suggestion = !r.rateText && r.name ? rateSuggestion(remembered, r.name, r.unit) : null;
                return (
                    <View key={i} style={styles.row}>
                        <View style={styles.nameLine}>
                            <TextInput
                                style={[styles.input, { flex: 1 }]}
                                value={r.name}
                                onChangeText={(name) => set(i, { name })}
                                placeholder="Work, e.g. Slab"
                                placeholderTextColor={Colors.textTertiary}
                                accessibilityLabel={tr(`Work ${i + 1} name`)}
                            />
                            <TouchableOpacity onPress={() => onChange(rows.filter((_, n) => n !== i))} hitSlop={8} accessibilityRole="button" accessibilityLabel={tr(`Remove ${r.name || 'work'}`)}>
                                <Ionicons name="trash-outline" size={20} color={Colors.errorText} />
                            </TouchableOpacity>
                        </View>
                        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
                            {UNITS.map((u) => (
                                <TouchableOpacity
                                    key={u.key}
                                    style={[styles.chip, r.unit === u.key && styles.chipActive]}
                                    onPress={() => set(i, { unit: u.key })}
                                    accessibilityRole="radio"
                                    accessibilityState={{ checked: r.unit === u.key }}
                                >
                                    <Text style={[styles.chipText, r.unit === u.key && styles.chipTextActive]}>{u.label}</Text>
                                </TouchableOpacity>
                            ))}
                        </ScrollView>
                        <View style={styles.numbers}>
                            {!fixed && (
                                <TextInput
                                    style={[styles.input, styles.qty]}
                                    value={r.qtyText}
                                    onChangeText={(qtyText) => set(i, { qtyText: qtyText.replace(/[^0-9.,]/g, '') })}
                                    keyboardType="decimal-pad"
                                    placeholder="Qty"
                                    placeholderTextColor={Colors.textTertiary}
                                    accessibilityLabel={tr(`${r.name || 'Work'} planned quantity in ${r.unit}`)}
                                />
                            )}
                            <Text style={styles.times}>{fixed ? '₹' : `${r.unit} × ₹`}</Text>
                            <TextInput
                                style={[styles.input, styles.rate]}
                                value={r.rateText}
                                onChangeText={(rateText) => set(i, { rateText: rateText.replace(/[^0-9.,]/g, '') })}
                                keyboardType="decimal-pad"
                                placeholder={fixed ? 'Amount' : 'Rate'}
                                placeholderTextColor={Colors.textTertiary}
                                accessibilityLabel={tr(fixed ? `${r.name || 'Work'} amount in rupees` : `${r.name || 'Work'} rate per ${r.unit} in rupees`)}
                            />
                            <Text style={styles.amount}>{moneyText(rowAmountPaise(r)) || '₹0'}</Text>
                        </View>
                        {!!suggestion && (
                            <TouchableOpacity onPress={() => set(i, { rateText: String(suggestion) })} accessibilityRole="button">
                                <Text style={styles.suggest}>Use last rate ₹{suggestion}</Text>
                            </TouchableOpacity>
                        )}
                    </View>
                );
            })}
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
                {COMMON_WORKS.filter((w) => !rows.some((r) => r.name.trim().toLowerCase() === w.toLowerCase())).map((w) => (
                    <TouchableOpacity key={w} style={styles.addChip} onPress={() => add(w)} accessibilityRole="button" accessibilityLabel={tr(`Add ${w}`)}>
                        <Text style={styles.addChipText}>+ {w}</Text>
                    </TouchableOpacity>
                ))}
                <TouchableOpacity style={styles.addChip} onPress={() => add()} accessibilityRole="button" accessibilityLabel={tr("Add another work")}>
                    <Text style={styles.addChipText}>+ Other work</Text>
                </TouchableOpacity>
            </ScrollView>
            <View style={styles.totalLine}>
                <Text style={styles.totalLabel}>Total</Text>
                <Text style={styles.total}>{moneyText(editorTotal(rows)) || '₹0'}</Text>
            </View>
            {!!error && <Text style={styles.error}>{error}</Text>}
        </View>
    );
};

const styles = themed(() => StyleSheet.create({
    heading: { fontSize: 12, fontWeight: '700', letterSpacing: 0.5, color: Colors.textSecondary, marginBottom: 8 },
    row: { borderWidth: 1, borderColor: Colors.border, borderRadius: 12, padding: 10, gap: 8, marginBottom: 10, backgroundColor: Colors.surface },
    nameLine: { flexDirection: 'row', alignItems: 'center', gap: 10 },
    input: { borderWidth: 1, borderColor: Colors.border, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 8, fontSize: 15, color: Colors.textPrimary, backgroundColor: Colors.background },
    chips: { gap: 8, paddingVertical: 2 },
    chip: { borderWidth: 1, borderColor: Colors.border, borderRadius: 14, paddingHorizontal: 10, paddingVertical: 4 },
    chipActive: { borderColor: Colors.primaryText, backgroundColor: Colors.surface },
    chipText: { fontSize: 12, color: Colors.textSecondary },
    chipTextActive: { color: Colors.primaryText, fontWeight: '700' },
    numbers: { flexDirection: 'row', alignItems: 'center', gap: 6 },
    qty: { width: 90 },
    rate: { width: 90 },
    times: { fontSize: 13, color: Colors.textSecondary },
    amount: { flex: 1, textAlign: 'right', fontSize: 14, fontWeight: '700', color: Colors.textPrimary },
    suggest: { fontSize: 12, color: Colors.primaryText, fontWeight: '600' },
    addChip: { borderWidth: 1, borderColor: Colors.primaryText, borderRadius: 14, paddingHorizontal: 10, paddingVertical: 5 },
    addChipText: { fontSize: 12, fontWeight: '700', color: Colors.primaryText },
    totalLine: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 12 },
    totalLabel: { fontSize: 15, fontWeight: '700', color: Colors.textPrimary },
    total: { fontSize: 18, fontWeight: '800', color: Colors.textPrimary },
    error: { fontSize: 13, color: Colors.errorText, marginTop: 6 },
}));

export default WorkItemsEditor;
