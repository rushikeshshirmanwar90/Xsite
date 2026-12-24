import BillViewerModal from '@/components/common/BillViewerModal';
import { Colors, themed } from '@/constants/theme';
import { getClientId } from '@/functions/clientId';
import { fetchMaterialPurchases } from '@/functions/payments';
import {
    allPurchases,
    hasAmounts,
    purchasesParams,
    rupeesText,
    vendorLine,
    type MaterialPurchasesAnswer,
} from '@/utils/materialPurchases';
import { serverMessage } from '@/utils/serverMessage';
import { Ionicons } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import React, { useEffect, useState } from 'react';
import { rawText, Text, tr } from '@/i18n/native';
import { ActivityIndicator, ScrollView, StyleSheet, TouchableOpacity, View, Image } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** "2026-12-02" as "2 Dec 2026"; purchases saved without a date say so */
const longDate = (ymd?: string | null): string => {
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(ymd || '');
    return m ? `${Number(m[3])} ${MONTHS[Number(m[2]) - 1]} ${m[1]}` : 'Date not recorded';
};

/**
 * All purchases of one material on one site (opened from "Bought from" in the
 * material popup): date, vendor, quantity, rate, amount and bill photos, with a
 * vendor filter. Staff who may not see amounts get vendor names and quantities only.
 */
const MaterialPurchases: React.FC = () => {
    const router = useRouter();
    const params = useLocalSearchParams();
    const { projectId, name, unit, specs, vendor: vendorParam } = purchasesParams(params as Record<string, string | string[] | undefined>);
    const [vendor, setVendor] = useState<string | null>(vendorParam);
    const [answer, setAnswer] = useState<MaterialPurchasesAnswer | null>(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);
    const [viewer, setViewer] = useState<{ photos: string[]; index: number } | null>(null);

    const specsKey = JSON.stringify(specs);
    // Retry reads again: loading and the error are reset in the click, the effect reads
    const [attempt, setAttempt] = useState(0);
    useEffect(() => {
        let stale = false;
        getClientId()
            .then((clientId) => {
                if (!clientId || !projectId || !name || !unit) throw new Error('Missing project or client information.');
                return fetchMaterialPurchases(clientId, projectId, { name, unit, specs: JSON.parse(specsKey) });
            })
            .then((result) => {
                if (stale) return;
                setAnswer(result);
                setLoading(false);
            })
            .catch((e) => {
                if (stale) return;
                setAnswer(null);
                setError(serverMessage(e, 'Could not load the purchases.'));
                setLoading(false);
            });
        return () => {
            stale = true;
        };
    }, [projectId, name, unit, specsKey, attempt]);

    const load = () => {
        setLoading(true);
        setError(null);
        setAttempt((n) => n + 1);
    };

    const showAmounts = hasAmounts(answer);
    const vendors = answer?.vendors ?? [];
    const selected = vendors.find((v) => v.name === vendor) ?? null;
    const rows = allPurchases(vendors, selected ? selected.name : null);
    const summary = selected ? vendorLine(selected) : null;

    return (
        <SafeAreaView style={styles.container} edges={['top']}>
            <View style={styles.header}>
                <TouchableOpacity onPress={() => router.back()} accessibilityRole="button" accessibilityLabel={tr("Back")} hitSlop={8}>
                    <Ionicons name="arrow-back" size={24} color={Colors.textPrimary} />
                </TouchableOpacity>
                <View style={{ flex: 1 }}>
                    <Text style={styles.title} numberOfLines={1}>{rawText(name) || 'Material'}</Text>
                    <Text style={styles.subtitle}>All purchases</Text>
                </View>
            </View>

            {loading && (
                <View style={styles.center}>
                    <ActivityIndicator color={Colors.primaryText} />
                </View>
            )}

            {!loading && error && (
                <View style={styles.center}>
                    <Ionicons name="alert-circle-outline" size={32} color={Colors.errorText} />
                    <Text style={styles.message}>{error}</Text>
                    <TouchableOpacity style={styles.retry} onPress={load} accessibilityRole="button">
                        <Text style={styles.retryText}>Retry</Text>
                    </TouchableOpacity>
                </View>
            )}

            {!loading && !error && vendors.length === 0 && (
                <View style={styles.center}>
                    <Ionicons name="receipt-outline" size={32} color={Colors.textTertiary} />
                    <Text style={styles.message}>No purchases recorded for this material</Text>
                </View>
            )}

            {!loading && !error && vendors.length > 0 && (
                <ScrollView contentContainerStyle={styles.content}>
                    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
                        {[{ name: 'All vendors', value: null as string | null }, ...vendors.map((v) => ({ name: v.name, value: v.name as string | null }))].map((chip) => {
                            const active = (selected ? selected.name : null) === chip.value;
                            return (
                                <TouchableOpacity
                                    key={chip.name}
                                    style={[styles.chip, active && styles.chipActive]}
                                    onPress={() => setVendor(chip.value)}
                                    accessibilityRole="button"
                                    accessibilityState={{ selected: active }}
                                >
                                    <Text style={[styles.chipText, active && styles.chipTextActive]} numberOfLines={1}>{chip.name}</Text>
                                </TouchableOpacity>
                            );
                        })}
                    </ScrollView>

                    {showAmounts && (
                        <View style={styles.summary}>
                            {selected ? (
                                <>
                                    <Text style={styles.summaryMain}>{rupeesText(selected.amount)}</Text>
                                    <Text style={styles.summaryLine}>
                                        {[rupeesText(selected.paid) ? `Paid ${rupeesText(selected.paid)}` : null, summary].filter(Boolean).join('  ·  ')}
                                    </Text>
                                </>
                            ) : (
                                <>
                                    <Text style={styles.summaryMain}>{rupeesText(answer?.totals.amount)}</Text>
                                    <Text style={styles.summaryLine}>
                                        {[rupeesText(answer?.totals.paid) ? `Paid ${rupeesText(answer?.totals.paid)}` : null, rupeesText(answer?.totals.due) ? `Due ${rupeesText(answer?.totals.due)}` : null].filter(Boolean).join('  ·  ') || 'Payment not recorded'}
                                    </Text>
                                </>
                            )}
                        </View>
                    )}

                    {rows.map((p, i) => (
                        <View key={`${p.vendor}-${p.date}-${i}`} style={styles.card}>
                            <View style={styles.cardTop}>
                                <Text style={styles.cardDate}>{longDate(p.date)}</Text>
                                {showAmounts && !!rupeesText(p.amount) && <Text style={styles.cardAmount}>{rupeesText(p.amount)}</Text>}
                            </View>
                            <Text style={styles.cardVendor}>{p.vendor}</Text>
                            <Text style={styles.cardMeta}>
                                {p.qty} {unit}{showAmounts && p.rate ? ` at ${rupeesText(p.rate)}` : ''}
                            </Text>
                            {showAmounts && !!p.photos?.length && (
                                <View style={styles.photos}>
                                    {p.photos.map((url, index) => (
                                        <TouchableOpacity key={url} onPress={() => setViewer({ photos: p.photos ?? [], index })} activeOpacity={0.8}>
                                            <Image source={{ uri: url }} style={styles.photo} resizeMode="cover" />
                                        </TouchableOpacity>
                                    ))}
                                </View>
                            )}
                        </View>
                    ))}
                </ScrollView>
            )}

            <BillViewerModal
                visible={viewer !== null}
                images={viewer?.photos ?? []}
                initialIndex={viewer?.index ?? 0}
                onClose={() => setViewer(null)}
            />
        </SafeAreaView>
    );
};

const styles = themed(() => (StyleSheet.create({
    container: { flex: 1, backgroundColor: Colors.background },
    header: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 12 },
    title: { fontSize: 18, fontWeight: '700', color: Colors.textPrimary },
    subtitle: { fontSize: 12, color: Colors.textSecondary },
    center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12, padding: 24 },
    message: { fontSize: 14, color: Colors.textSecondary, textAlign: 'center' },
    retry: { paddingVertical: 8, paddingHorizontal: 20, borderRadius: 8, borderWidth: 1, borderColor: Colors.primaryText },
    retryText: { fontSize: 14, fontWeight: '700', color: Colors.primaryText },
    content: { padding: 16, gap: 12 },
    chips: { gap: 8, paddingBottom: 4 },
    chip: { maxWidth: 200, paddingVertical: 6, paddingHorizontal: 14, borderRadius: 16, borderWidth: 1, borderColor: Colors.border, backgroundColor: Colors.fill },
    chipActive: { backgroundColor: Colors.primaryLight, borderColor: Colors.primaryText },
    chipText: { fontSize: 13, color: Colors.textSecondary, fontWeight: '600' },
    chipTextActive: { color: Colors.primaryText },
    summary: { backgroundColor: Colors.fill, borderRadius: 12, padding: 14, gap: 2 },
    summaryMain: { fontSize: 22, fontWeight: '700', color: Colors.textPrimary },
    summaryLine: { fontSize: 13, color: Colors.textSecondary },
    card: { backgroundColor: Colors.fill, borderRadius: 12, padding: 14, gap: 4, borderWidth: 1, borderColor: Colors.border },
    cardTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
    cardDate: { fontSize: 13, fontWeight: '600', color: Colors.textSecondary },
    cardAmount: { fontSize: 15, fontWeight: '700', color: Colors.textPrimary },
    cardVendor: { fontSize: 15, fontWeight: '700', color: Colors.textPrimary },
    cardMeta: { fontSize: 13, color: Colors.textSecondary },
    photos: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginTop: 8 },
    photo: { width: 64, height: 64, borderRadius: 10, borderWidth: 1, borderColor: Colors.border, backgroundColor: Colors.background },
})));

export default MaterialPurchases;
