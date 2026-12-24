import { Colors, themed } from '@/constants/theme';
import { fetchWorkChoices } from '@/functions/contractWork';
import { cleanOther, sameChoice, suggestOther, toggleChoice, OTHER_MAX, type WorkChoice, type WorkPick } from '@/utils/usageWork';
import { Ionicons } from '@expo/vector-icons';
import React, { useEffect, useState } from 'react';
import { rawText, Text, TextInput, tr } from '@/i18n/native';
import { ActivityIndicator, StyleSheet, TouchableOpacity, View } from 'react-native';

// "What work is this for?" (payments plan, Step 19, Screen 5). Optional: nothing has to be chosen.
// The contractor works of the section come from the server with names only, never a rate or an amount.

/** Loads the works of the sections once while `active`; a failed load never blocks the usage */
export const useWorkChoices = (projectId: string, sectionIds: string[], active: boolean) => {
    const [loaded, setLoaded] = useState<{ key: string; works: WorkChoice[]; failed: boolean } | null>(null);
    const key = `${projectId}|${sectionIds.join(',')}`;
    useEffect(() => {
        if (!active || !projectId) return;
        let stale = false;
        fetchWorkChoices(projectId, sectionIds)
            .then((works) => { if (!stale) setLoaded({ key, works, failed: false }); })
            .catch(() => { if (!stale) setLoaded({ key, works: [], failed: true }); });
        return () => { stale = true; };
        // eslint-disable-next-line react-hooks/exhaustive-deps -- `key` stands for projectId and sectionIds
    }, [active, key]);
    const current = loaded && loaded.key === key ? loaded : null;
    const state: 'idle' | 'loading' | 'done' | 'failed' = !active ? 'idle' : !current ? 'loading' : current.failed ? 'failed' : 'done';
    return { works: current?.works ?? [], state };
};

interface Props {
    works: WorkChoice[];
    state: 'idle' | 'loading' | 'done' | 'failed';
    value: WorkPick;
    onChange: (next: WorkPick) => void;
    /** Works typed earlier on this project, to suggest */
    pastNames: string[];
    /** Where the contractor works are from, e.g. "Tower A" */
    placeName?: string;
}

const UsageWorkPicker: React.FC<Props> = ({ works, state, value, onChange, pastNames, placeName }) => {
    const chosen = value?.kind === 'contract' ? value.choice : null;
    const other = value?.kind === 'other' ? value.name : '';
    const [otherOpen, setOtherOpen] = useState(value?.kind === 'other');
    const suggestions = otherOpen ? suggestOther(pastNames, other) : [];

    return (
        <View style={styles.wrap}>
            {state === 'loading' && <ActivityIndicator color={Colors.primaryText} style={{ alignSelf: 'flex-start', marginVertical: 8 }} />}
            {state === 'failed' && <Text style={styles.muted}>Could not load the contractor works. You can still type the work or record the usage without it.</Text>}
            {works.length > 0 && (
                <>
                    <Text style={styles.heading}>CONTRACTOR WORK{placeName ? ` IN ${placeName.toUpperCase()}` : ''}</Text>
                    {works.map((w) => {
                        const selected = sameChoice(chosen, w);
                        return (
                            <TouchableOpacity
                                key={`${w.contractId}:${w.workItemId ?? ''}`}
                                style={[styles.row, selected && styles.rowSelected]}
                                onPress={() => { setOtherOpen(false); onChange(toggleChoice(chosen, w) ? { kind: 'contract', choice: w } : null); }}
                                accessibilityRole="radio"
                                accessibilityState={{ checked: selected }}
                                accessibilityLabel={tr(`${w.name}, ${w.contractorName}`)}
                            >
                                <Ionicons name={selected ? 'radio-button-on' : 'radio-button-off'} size={20} color={selected ? Colors.primaryText : Colors.textTertiary} />
                                <View style={{ flex: 1 }}>
                                    <Text style={styles.name}>{rawText(w.name)}</Text>
                                    {!!w.contractorName && <Text style={styles.muted}>{rawText(w.contractorName)}</Text>}
                                </View>
                            </TouchableOpacity>
                        );
                    })}
                </>
            )}
            <Text style={styles.heading}>OTHER</Text>
            <TouchableOpacity
                style={[styles.row, otherOpen && styles.rowSelected]}
                onPress={() => { if (otherOpen) { setOtherOpen(false); if (value?.kind === 'other') onChange(null); } else { setOtherOpen(true); onChange({ kind: 'other', name: '' }); } }}
                accessibilityRole="radio"
                accessibilityState={{ checked: otherOpen }}
            >
                <Ionicons name={otherOpen ? 'radio-button-on' : 'radio-button-off'} size={20} color={otherOpen ? Colors.primaryText : Colors.textTertiary} />
                <Text style={styles.name}>Other work</Text>
            </TouchableOpacity>
            {otherOpen && (
                <>
                    <TextInput
                        style={styles.input}
                        value={other}
                        onChangeText={(t) => onChange({ kind: 'other', name: t.slice(0, OTHER_MAX) })}
                        onBlur={() => onChange({ kind: 'other', name: cleanOther(other) })}
                        placeholder="Type the work"
                        placeholderTextColor={Colors.textTertiary}
                        maxLength={OTHER_MAX}
                        accessibilityLabel={tr("Other work")}
                    />
                    {suggestions.length > 0 && (
                        <View style={styles.chips}>
                            {suggestions.map((s) => (
                                <TouchableOpacity key={s} style={styles.chip} onPress={() => onChange({ kind: 'other', name: s })} accessibilityRole="button" accessibilityLabel={tr(`Use ${s}`)}>
                                    <Text style={styles.chipText}>{s}</Text>
                                </TouchableOpacity>
                            ))}
                        </View>
                    )}
                </>
            )}
        </View>
    );
};

const styles = themed(() => StyleSheet.create({
    wrap: { gap: 6 },
    heading: { fontSize: 12, fontWeight: '700', color: Colors.textSecondary, marginTop: 8, letterSpacing: 0.4 },
    row: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 10, paddingHorizontal: 12, borderRadius: 12, borderWidth: 1, borderColor: Colors.border, backgroundColor: Colors.surface },
    rowSelected: { borderColor: Colors.primaryText },
    name: { fontSize: 15, fontWeight: '600', color: Colors.textPrimary },
    muted: { fontSize: 12, color: Colors.textSecondary },
    input: { borderWidth: 1, borderColor: Colors.border, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10, fontSize: 15, color: Colors.textPrimary, backgroundColor: Colors.background },
    chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
    chip: { borderWidth: 1, borderColor: Colors.border, borderRadius: 14, paddingHorizontal: 12, paddingVertical: 5 },
    chipText: { fontSize: 12, color: Colors.textSecondary },
}));

export default UsageWorkPicker;
