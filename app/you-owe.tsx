import { Colors, themed } from '@/constants/theme';
import { getClientId } from '@/functions/clientId';
import { fetchPayeesPage, loadAllPages } from '@/functions/payments';
import { listSuppliers } from '@/functions/suppliers';
import { owedList, type OwedRow } from '@/utils/owed';
import { moneyText } from '@/utils/payments';
import { serverMessage } from '@/utils/serverMessage';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useRouter } from 'expo-router';
import React, { useCallback, useState } from 'react';
import { rawText, Text, tr } from '@/i18n/native';
import { ActivityIndicator, FlatList, Pressable, RefreshControl, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

// Opened from "You owe" on the Vendors tab: from whom, and how much. Tapping a row opens that vendor to pay.
export default function YouOweScreen() {
    const router = useRouter();
    const [owed, setOwed] = useState<{ rows: OwedRow[]; total: number } | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [refreshing, setRefreshing] = useState(false);

    // Both lists or neither: a list missing its other half would show too little owed
    const load = useCallback(async () => {
        try {
            const clientId = await getClientId();
            if (!clientId) throw new Error("Couldn't find your company. Please log in again.");
            const [shops, payees] = await Promise.all([
                listSuppliers(clientId),
                loadAllPages((page) => fetchPayeesPage({ clientId, type: 'vendor', sort: 'due', limit: 100, page })),
            ]);
            if (!shops.success) throw new Error(shops.error);
            setOwed(owedList(shops.data.suppliers, payees));
            setError(null);
        } catch (e) {
            setError(serverMessage(e, (e as Error).message || 'Could not load what you owe.'));
        }
    }, []);

    // Again on every return: a payment may just have been recorded
    useFocusEffect(
        useCallback(() => {
            load();
        }, [load])
    );

    const onRefresh = async () => {
        setRefreshing(true);
        await load();
        setRefreshing(false);
    };

    return (
        <SafeAreaView style={styles.container} edges={['top', 'left', 'right']}>
            <View style={styles.topBar}>
                <Pressable onPress={() => router.back()} style={styles.back} accessibilityRole="button" accessibilityLabel={tr("Back")}>
                    <Ionicons name="chevron-back" size={24} color={Colors.textPrimary} />
                </Pressable>
                <Text style={styles.title} accessibilityRole="header">You owe</Text>
            </View>

            {!!error && (
                <View style={styles.message}>
                    <Ionicons name="cloud-offline-outline" size={32} color={Colors.textTertiary} />
                    <Text style={styles.muted}>{error}</Text>
                    <Pressable onPress={load} style={styles.retry} accessibilityRole="button"><Text style={styles.link}>Try again</Text></Pressable>
                </View>
            )}
            {!owed && !error && <ActivityIndicator style={{ marginTop: 32 }} color={Colors.primaryText} />}

            {!!owed && !error && (
                <FlatList
                    data={owed.rows}
                    keyExtractor={(r) => r.key}
                    contentContainerStyle={styles.content}
                    refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={Colors.primaryText} colors={[Colors.primary]} />}
                    ListHeaderComponent={
                        <View style={styles.total}>
                            <Text style={styles.muted}>Total to vendors</Text>
                            <Text style={styles.totalAmount}>{moneyText(owed.total) || '₹0'}</Text>
                            <Text style={styles.muted}>{owed.rows.length} vendor{owed.rows.length === 1 ? '' : 's'}</Text>
                        </View>
                    }
                    ListEmptyComponent={
                        <View style={styles.message}>
                            <Ionicons name="checkmark-done" size={32} color={Colors.successText} />
                            <Text style={styles.muted}>Nothing to pay to any vendor.</Text>
                        </View>
                    }
                    ItemSeparatorComponent={() => <View style={{ height: 8 }} />}
                    renderItem={({ item }) => (
                        <Pressable
                            style={({ pressed }) => [styles.row, pressed && { opacity: 0.7 }]}
                            onPress={() => router.push(item.href as never)}
                            accessibilityRole="button"
                            accessibilityLabel={tr(`${item.name}, ${moneyText(item.due)} to pay`)}
                        >
                            <View style={styles.icon}>
                                <Ionicons name={item.shop ? 'storefront-outline' : 'person-outline'} size={18} color={Colors.primaryText} />
                            </View>
                            <View style={{ flex: 1, gap: 2 }}>
                                <Text style={styles.name} numberOfLines={1}>{rawText(item.name)}</Text>
                                <Text style={[styles.muted, item.overdue > 0 && { color: Colors.errorText }]}>
                                    {item.overdue > 0 ? `${moneyText(item.overdue)} overdue` : item.shop ? 'Shop on Xsite' : 'Vendor'}
                                </Text>
                            </View>
                            <Text style={styles.amount}>{moneyText(item.due)}</Text>
                            <Ionicons name="chevron-forward" size={16} color={Colors.textTertiary} />
                        </Pressable>
                    )}
                    ListFooterComponent={
                        <Pressable onPress={() => router.push('/payments' as never)} style={styles.retry} accessibilityRole="button">
                            <Text style={styles.link}>Contractors and all payments</Text>
                        </Pressable>
                    }
                />
            )}
        </SafeAreaView>
    );
}

const styles = themed(() => StyleSheet.create({
    container: { flex: 1, backgroundColor: Colors.background },
    topBar: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 8, paddingVertical: 6 },
    back: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
    title: { fontSize: 20, fontWeight: '700', color: Colors.textPrimary },
    content: { padding: 16, paddingBottom: 40 },
    total: { backgroundColor: Colors.surface, borderRadius: 14, borderWidth: 1, borderColor: Colors.border, padding: 16, gap: 4, marginBottom: 16 },
    totalAmount: { fontSize: 28, fontWeight: '800', color: Colors.textPrimary },
    row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 64, paddingHorizontal: 14, backgroundColor: Colors.surface, borderRadius: 14, borderWidth: 1, borderColor: Colors.border },
    icon: { width: 36, height: 36, borderRadius: 10, alignItems: 'center', justifyContent: 'center', backgroundColor: Colors.primaryLight },
    name: { fontSize: 15, fontWeight: '700', color: Colors.textPrimary },
    amount: { fontSize: 15, fontWeight: '800', color: Colors.errorText, fontVariant: ['tabular-nums'] },
    muted: { fontSize: 13, color: Colors.textSecondary },
    message: { alignItems: 'center', gap: 8, padding: 32 },
    retry: { minHeight: 44, alignItems: 'center', justifyContent: 'center', marginTop: 8 },
    link: { fontSize: 14, fontWeight: '700', color: Colors.primaryText },
}));
