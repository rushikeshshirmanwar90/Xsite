import UsageWorkPicker, { useWorkChoices } from '@/components/details/UsageWorkPicker';
import { Colors, themed } from '@/constants/theme';
import { setUsageWork } from '@/functions/contractWork';
import { serverMessage } from '@/utils/serverMessage';
import { usedForRows, workInput, type WorkPick } from '@/utils/usageWork';
import { Ionicons } from '@expo/vector-icons';
import React, { useState } from 'react';
import { Text, toast, tr } from '@/i18n/native';
import { ActivityIndicator, Modal, Pressable, ScrollView, StyleSheet, TouchableOpacity, View } from 'react-native';

// "Used for" on the material popup (payments plan, Step 19): how much went to each work, and the part
// with no work chosen. The missing work can be added from here. It never changes the quantity or the cost.

export interface UsedVariant {
    _id: string;
    quantity: number;
    work?: { name?: string } | null;
}

interface Props {
    projectId?: string;
    unit: string;
    variants: UsedVariant[];
    pastWorks: string[];
    onChanged?: () => void;
}

const UsedForWork: React.FC<Props> = ({ projectId, unit, variants, pastWorks, onChanged }) => {
    const [open, setOpen] = useState(false);
    const rows = usedForRows(variants.map((v) => ({ qnt: v.quantity, unit, work: v.work })));
    const missing = variants.filter((v) => !v.work?.name);
    if (rows.length === 0) return null;
    return (
        <View style={styles.wrap}>
            <Text style={styles.title}>Used for</Text>
            {rows.map((r) => (
                <View key={r.label} style={styles.row}>
                    <Ionicons name={r.label === 'Not selected' ? 'help-circle-outline' : 'construct-outline'} size={14} color={Colors.textSecondary} />
                    <Text style={styles.label}>{r.label}</Text>
                    <Text style={styles.value}>{r.qty} {r.unit}</Text>
                </View>
            ))}
            {missing.length > 0 && !!projectId && (
                <TouchableOpacity onPress={() => setOpen(true)} accessibilityRole="button" accessibilityLabel={tr("Add the missing work")}>
                    <Text style={styles.link}>Add the missing work</Text>
                </TouchableOpacity>
            )}
            {open && !!projectId && <AddWork projectId={projectId} variants={missing} pastWorks={pastWorks} onClose={() => setOpen(false)} onDone={() => { setOpen(false); onChanged?.(); }} />}
        </View>
    );
};

const AddWork: React.FC<{ projectId: string; variants: UsedVariant[]; pastWorks: string[]; onClose: () => void; onDone: () => void }> = ({ projectId, variants, pastWorks, onClose, onDone }) => {
    const choices = useWorkChoices(projectId, [], true);
    const [pick, setPick] = useState<WorkPick>(null);
    const [saving, setSaving] = useState(false);
    const input = workInput(pick);

    const save = async () => {
        if (!input || saving) return;
        setSaving(true);
        try {
            for (const v of variants) await setUsageWork(v._id, projectId, input);
            toast.success('Work added');
            onDone();
        } catch (e) {
            toast.error(serverMessage(e, 'Could not add the work. Check the usage before trying again.'));
        } finally {
            setSaving(false);
        }
    };

    return (
        <Modal visible animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
            <View style={styles.sheet}>
                <View style={styles.sheetHead}>
                    <Text style={styles.sheetTitle}>What work was this for?</Text>
                    <Pressable onPress={onClose} hitSlop={8} accessibilityRole="button" accessibilityLabel={tr("Close")}><Ionicons name="close" size={24} color={Colors.textSecondary} /></Pressable>
                </View>
                <ScrollView contentContainerStyle={{ paddingBottom: 24 }} keyboardShouldPersistTaps="handled">
                    <UsageWorkPicker works={choices.works} state={choices.state} value={pick} onChange={setPick} pastNames={pastWorks} />
                </ScrollView>
                <TouchableOpacity style={[styles.save, (!input || saving) && { opacity: 0.5 }]} onPress={save} disabled={!input || saving} accessibilityRole="button">
                    {saving ? <ActivityIndicator color={Colors.onPrimary} /> : <Text style={styles.saveText}>Save work</Text>}
                </TouchableOpacity>
            </View>
        </Modal>
    );
};

const styles = themed(() => StyleSheet.create({
    wrap: { marginTop: 12, gap: 6 },
    title: { fontSize: 13, fontWeight: '700', color: Colors.textSecondary },
    row: { flexDirection: 'row', alignItems: 'center', gap: 8 },
    label: { flex: 1, fontSize: 14, color: Colors.textPrimary },
    value: { fontSize: 14, fontWeight: '700', color: Colors.textPrimary },
    link: { fontSize: 13, fontWeight: '700', color: Colors.primaryText, marginTop: 2 },
    sheet: { flex: 1, backgroundColor: Colors.background, padding: 16, gap: 10 },
    sheetHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
    sheetTitle: { fontSize: 18, fontWeight: '700', color: Colors.textPrimary },
    save: { backgroundColor: Colors.primaryText, borderRadius: 12, alignItems: 'center', paddingVertical: 14 },
    saveText: { fontSize: 16, fontWeight: '700', color: Colors.onPrimary },
}));

export default UsedForWork;
