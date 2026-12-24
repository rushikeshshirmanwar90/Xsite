import { Colors, themed } from '@/constants/theme';
import { fetchMaterialPurchases, type MaterialRef } from '@/functions/payments';
import { getClientId } from '@/functions/clientId';
import { serverMessage } from '@/utils/serverMessage';
import {
    hasAmounts,
    payTargetOf,
    rupeesText,
    vendorLine,
    vendorsToShow,
    type MaterialPurchasesAnswer,
    type PayTarget,
} from '@/utils/materialPurchases';
import { Ionicons } from '@expo/vector-icons';
import React, { useEffect, useState } from 'react';
import { rawText, Text, tr } from '@/i18n/native';
import { ActivityIndicator, StyleSheet, TouchableOpacity, View } from 'react-native';

interface MaterialVendorsProps {
    projectId?: string;
    material: MaterialRef;
    /** Never show amounts or Pay (e.g. a staff login), whatever the server sends */
    hideAmounts?: boolean;
    /** Pay one vendor only */
    onPay: (target: PayTarget) => void;
    /** Open "All purchases", optionally for one vendor */
    onOpenAll: (vendorName: string | null) => void;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** "2026-12-02" as "2 Dec" */
const shortDate = (ymd?: string | null): string | null => {
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(ymd || '');
    return m ? `${Number(m[3])} ${MONTHS[Number(m[2]) - 1]}` : null;
};

/** "Bought from" in the material popup: each vendor with quantity, amount, paid and due. */
const MaterialVendors: React.FC<MaterialVendorsProps> = ({ projectId, material, hideAmounts = false, onPay, onOpenAll }) => {
    const [answer, setAnswer] = useState<MaterialPurchasesAnswer | null>(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);
    const [showAll, setShowAll] = useState(false);

    const specsKey = JSON.stringify(material.specs ?? {});
    // Retry reads again: loading and the error are reset in the click, the effect reads
    const [attempt, setAttempt] = useState(0);
    useEffect(() => {
        let stale = false;
        getClientId()
            .then((clientId) => {
                if (!clientId || !projectId) throw new Error('Missing project or client information.');
                return fetchMaterialPurchases(clientId, projectId, { name: material.name, unit: material.unit, specs: JSON.parse(specsKey) });
            })
            .then((result) => {
                if (stale) return;
                setAnswer(result);
                setLoading(false);
            })
            .catch((e) => {
                if (stale) return;
                setAnswer(null);
                setError(serverMessage(e, 'Could not load the vendors.'));
                setLoading(false);
            });
        return () => {
            stale = true;
        };
    }, [projectId, material.name, material.unit, specsKey, attempt]);

    const load = () => {
        setLoading(true);
        setError(null);
        setAttempt((n) => n + 1);
    };

    const showAmounts = !hideAmounts && hasAmounts(answer);
    const vendors = answer?.vendors ?? [];
    const { shown, hidden } = vendorsToShow(vendors, showAll);
    const totals = answer?.totals;

    return (
        <View style={styles.section}>
            <View style={styles.titleRow}>
                <Text style={styles.title}>
                    {answer ? `Bought from ${vendors.length} ${vendors.length === 1 ? 'vendor' : 'vendors'}` : 'Bought from'}
                </Text>
                {showAmounts && !!rupeesText(totals?.amount) && <Text style={styles.titleAmount}>{rupeesText(totals?.amount)}</Text>}
            </View>

            {loading && (
                <View style={styles.stateRow}>
                    <ActivityIndicator size="small" color={Colors.primaryText} />
                    <Text style={styles.stateText}>Loading vendors…</Text>
                </View>
            )}

            {!loading && error && (
                <View style={styles.stateRow}>
                    <Ionicons name="alert-circle-outline" size={16} color={Colors.errorText} />
                    <Text style={[styles.stateText, { color: Colors.errorText }]} numberOfLines={2}>{error}</Text>
                    <TouchableOpacity onPress={load} accessibilityRole="button" accessibilityLabel={tr("Retry loading vendors")} hitSlop={8}>
                        <Text style={styles.link}>Retry</Text>
                    </TouchableOpacity>
                </View>
            )}

            {!loading && !error && vendors.length === 0 && (
                <View style={styles.stateRow}>
                    <Ionicons name="information-circle-outline" size={16} color={Colors.textTertiary} />
                    <Text style={[styles.stateText, { fontStyle: 'italic' }]}>No purchases recorded for this material</Text>
                </View>
            )}

            {!loading && !error && shown.map((vendor) => {
                const line = showAmounts ? vendorLine(vendor) : null;
                const target = showAmounts ? payTargetOf(vendor) : null;
                const rate = showAmounts ? rupeesText(vendor.avgRate) : null;
                const bought = shortDate(vendor.lastBoughtAt);
                const payBy = showAmounts && target ? shortDate(vendor.payBy) : null;
                return (
                    <TouchableOpacity
                        key={vendor.name}
                        style={styles.vendorRow}
                        onPress={() => onOpenAll(vendor.notRecorded ? null : vendor.name)}
                        activeOpacity={0.7}
                        accessibilityRole="button"
                        accessibilityLabel={tr(`${vendor.name}, see purchases`)}
                    >
                        <View style={styles.vendorTop}>
                            <Text style={styles.vendorName} numberOfLines={1}>{rawText(vendor.name)}</Text>
                            {showAmounts && !!rupeesText(vendor.amount) && <Text style={styles.vendorAmount}>{rupeesText(vendor.amount)}</Text>}
                        </View>
                        <View style={styles.vendorTop}>
                            <Text style={styles.vendorMeta}>
                                {vendor.qty} {material.unit}{rate ? ` at ${rate}` : ''}
                            </Text>
                            {!!line && (
                                <Text style={[styles.vendorMeta, { fontWeight: '700', color: line === 'Paid' ? Colors.successText : line.startsWith('Due') ? Colors.errorText : Colors.textTertiary }]}>
                                    {line}
                                </Text>
                            )}
                        </View>
                        <View style={styles.vendorTop}>
                            <Text style={styles.vendorMeta}>
                                {[bought ? `Last bought ${bought}` : null, payBy ? `Pay by ${payBy}` : null].filter(Boolean).join(' | ')}
                            </Text>
                            {!!target && (
                                <TouchableOpacity
                                    style={styles.payButton}
                                    onPress={() => onPay(target)}
                                    activeOpacity={0.7}
                                    hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
                                    accessibilityRole="button"
                                    accessibilityLabel={tr(`Pay ${vendor.name}`)}
                                >
                                    <Ionicons name="card-outline" size={14} color={Colors.primaryText} />
                                    <Text style={styles.payButtonText}>Pay</Text>
                                </TouchableOpacity>
                            )}
                        </View>
                    </TouchableOpacity>
                );
            })}

            {!loading && !error && hidden > 0 && (
                <TouchableOpacity onPress={() => setShowAll(true)} accessibilityRole="button">
                    <Text style={styles.link}>Show all {vendors.length} vendors</Text>
                </TouchableOpacity>
            )}

            {!loading && !error && showAmounts && !!rupeesText(totals?.paid) && !!rupeesText(totals?.due) && (
                <View style={styles.totalsRow}>
                    <Text style={styles.vendorMeta}>Paid <Text style={styles.totalsValue}>{rupeesText(totals?.paid)}</Text></Text>
                    <Text style={styles.vendorMeta}>Due <Text style={styles.totalsValue}>{rupeesText(totals?.due)}</Text></Text>
                </View>
            )}

            {!loading && !error && vendors.length > 0 && (
                <TouchableOpacity style={styles.allButton} onPress={() => onOpenAll(null)} accessibilityRole="button">
                    <Text style={styles.allButtonText}>{showAmounts ? 'See all purchases and bills' : 'See all purchases'}</Text>
                    <Ionicons name="chevron-forward" size={14} color={Colors.primaryText} />
                </TouchableOpacity>
            )}
        </View>
    );
};

const styles = themed(() => (StyleSheet.create({
    section: { marginBottom: 16, gap: 8 },
    titleRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
    title: { fontSize: 13, fontWeight: '700', color: Colors.textPrimary, textTransform: 'uppercase', letterSpacing: 0.4 },
    titleAmount: { fontSize: 14, fontWeight: '700', color: Colors.textPrimary },
    stateRow: { flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: Colors.background, borderRadius: 8, paddingVertical: 10, paddingHorizontal: 10 },
    stateText: { flex: 1, fontSize: 13, color: Colors.textTertiary },
    link: { fontSize: 13, fontWeight: '700', color: Colors.primaryText },
    vendorRow: { backgroundColor: Colors.background, borderRadius: 10, paddingVertical: 10, paddingHorizontal: 12, gap: 4 },
    vendorTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: 8 },
    vendorName: { flex: 1, fontSize: 14, fontWeight: '700', color: Colors.textPrimary },
    vendorAmount: { fontSize: 14, fontWeight: '700', color: Colors.textPrimary },
    vendorMeta: { flexShrink: 1, fontSize: 12, color: Colors.textSecondary },
    payButton: { flexDirection: 'row', alignItems: 'center', gap: 4, borderWidth: 1, borderColor: Colors.primaryText, borderRadius: 8, paddingVertical: 4, paddingHorizontal: 10 },
    payButtonText: { fontSize: 12, fontWeight: '700', color: Colors.primaryText },
    totalsRow: { flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: 4 },
    totalsValue: { fontWeight: '700', color: Colors.textPrimary },
    allButton: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 4, paddingVertical: 8 },
    allButtonText: { fontSize: 13, fontWeight: '700', color: Colors.primaryText },
})));

export default MaterialVendors;
