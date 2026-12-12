import StatCard from '@/components/StatCard'
import { useTabBarSpace } from '@/components/tabBarMetrics'
import { StatusChip } from '@/components/vendor/ProductRow'
import { Colors, Radius, Spacing, Type, themed } from '@/constants/theme'
import { VENDOR_CATALOGUE, VENDOR_STOCK, vendorProductHref } from '@/constants/vendorRoutes'
import { useAuth } from '@/contexts/AuthContext'
import { getVendorProfile, type VendorSummary } from '@/functions/vendor'
import { formatQty, formatRupees, unitLabel } from '@/functions/vendorStock'
import { Ionicons } from '@expo/vector-icons'
import { useFocusEffect, useRouter } from 'expo-router'
import React, { useCallback, useState } from 'react'
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'

type IoniconName = keyof typeof Ionicons.glyphMap

// Vendor Home (Xsite-Vendor-Plan.md step 13): four numbers (new orders, to
// dispatch, need stock, sales this month), the products that need stock first,
// and new orders. Orders arrive in Phase 3; until then those numbers are 0 and
// the list explains why. Going live and "What builders see" are on Profile.
export default function VendorHome() {
  const router = useRouter()
  const { user, forceRefresh } = useAuth()
  const tabBarSpace = useTabBarSpace()
  const [summary, setSummary] = useState<VendorSummary | null>(user?.summary ?? null)
  const [refreshing, setRefreshing] = useState(false)
  const [loadError, setLoadError] = useState('')

  const loadSummary = useCallback(async () => {
    const result = await getVendorProfile()
    if (result.success) {
      setSummary(result.data.summary ?? null)
      setLoadError('')
    } else {
      setLoadError(result.error)
    }
  }, [])

  // Fresh numbers each time Home is opened (after a stock change, for example)
  useFocusEffect(
    useCallback(() => {
      loadSummary()
    }, [loadSummary])
  )

  // Also re-reads the shop itself
  const onRefresh = async () => {
    setRefreshing(true)
    try {
      await Promise.all([forceRefresh(), loadSummary()])
    } finally {
      setRefreshing(false)
    }
  }

  const needStock = summary ? summary.lowStock + summary.outOfStock : null
  const stats: { key: string; icon: IoniconName; color: string; value: string; label: string; onPress?: () => void; hint?: string }[] = [
    { key: 'new', icon: 'receipt-outline', color: Colors.primary, value: summary ? String(summary.newOrders) : '–', label: 'New orders' },
    { key: 'dispatch', icon: 'car-outline', color: Colors.purple, value: summary ? String(summary.toDispatch) : '–', label: 'To dispatch' },
    {
      key: 'stock',
      icon: 'alert-circle-outline',
      color: needStock ? Colors.warning : Colors.success,
      value: needStock === null ? '–' : String(needStock),
      label: 'Need stock',
      onPress: () => router.push(VENDOR_STOCK),
      hint: 'Opens the Stock tab',
    },
    {
      key: 'sales',
      icon: 'cash-outline',
      color: Colors.success,
      value: summary ? formatRupees(summary.salesThisMonth) : '–',
      label: 'Sales this month',
    },
  ]

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'left', 'right']}>
      <ScrollView
        contentContainerStyle={[styles.content, { paddingBottom: tabBarSpace + Spacing.md }]}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={Colors.primary} colors={[Colors.primary]} />}
      >
        <Text style={styles.caption}>Your shop</Text>
        <Text style={styles.shopName} accessibilityRole="header" numberOfLines={2}>
          {user?.shopName || 'My Shop'}
        </Text>
        {!!user?.ownerName && <Text style={styles.owner}>{user.ownerName}</Text>}

        {/* Four numbers */}
        <View style={[styles.section, styles.stats]}>
          {stats.map((s) =>
            s.onPress ? (
              <Pressable
                key={s.key}
                onPress={s.onPress}
                style={({ pressed }) => [styles.statCell, pressed && styles.pressed]}
                accessibilityRole="button"
                accessibilityLabel={`${s.label}: ${s.value}`}
                accessibilityHint={s.hint}
              >
                <StatCard icon={s.icon} color={s.color} value={s.value} label={s.label} style={styles.statCard} />
              </Pressable>
            ) : (
              <View key={s.key} style={styles.statCell} accessible accessibilityLabel={`${s.label}: ${s.value}`}>
                <StatCard icon={s.icon} color={s.color} value={s.value} label={s.label} style={styles.statCard} />
              </View>
            )
          )}
        </View>
        {!!loadError && !summary && (
          <Pressable onPress={loadSummary} style={styles.errorBox} accessibilityRole="button">
            <Text style={styles.errorText}>{loadError}</Text>
            <Text style={styles.link}>Try again</Text>
          </Pressable>
        )}

        {/* Needs stock */}
        <View style={styles.section}>
          <View style={styles.headingRow}>
            <Text style={styles.heading} accessibilityRole="header">Needs stock</Text>
            {!!summary && summary.products > 0 && (
              <Pressable onPress={() => router.push(VENDOR_STOCK)} style={styles.seeAll} accessibilityRole="button" accessibilityLabel="See all stock">
                <Text style={styles.link}>See all</Text>
                <Ionicons name="chevron-forward" size={16} color={Colors.primaryText} />
              </Pressable>
            )}
          </View>
          <View style={styles.card}>
            {!summary ? (
              <Text style={[styles.muted, styles.padded]}>Loading…</Text>
            ) : summary.products === 0 ? (
              <View style={styles.empty}>
                <View style={styles.emptyIcon}>
                  <Ionicons name="cube-outline" size={24} color={Colors.primaryText} />
                </View>
                <Text style={styles.emptyTitle}>Add the products you sell</Text>
                <Text style={styles.muted}>Pick them from the Xsite catalogue and enter how much you have.</Text>
                <Pressable
                  onPress={() => router.push(VENDOR_CATALOGUE)}
                  style={({ pressed }) => [styles.primaryButton, pressed && styles.pressed]}
                  accessibilityRole="button"
                >
                  <Ionicons name="add" size={18} color={Colors.onPrimary} />
                  <Text style={styles.primaryButtonText}>Add from catalogue</Text>
                </Pressable>
              </View>
            ) : summary.needStock.length === 0 ? (
              <View style={[styles.allGood, styles.padded]}>
                <Ionicons name="checkmark-circle" size={22} color={Colors.successText} />
                <Text style={styles.allGoodText}>All {summary.products} products are well stocked</Text>
              </View>
            ) : (
              <>
                {summary.needStock.map((p, i) => (
                  <Pressable
                    key={p._id}
                    onPress={() => router.push(vendorProductHref(p._id))}
                    android_ripple={{ color: Colors.fill }}
                    style={({ pressed }) => [styles.stockRow, i < summary.needStock.length - 1 && styles.divider, pressed && styles.pressedRow]}
                    accessibilityRole="button"
                    accessibilityLabel={`${p.name}: ${formatQty(p.qtyOnHand)} ${p.unit} left, ${p.status === 'out' ? 'out of stock' : 'low'}`}
                    accessibilityHint="Opens the product"
                  >
                    <View style={styles.stockText}>
                      <Text style={styles.stockName} numberOfLines={1}>
                        {p.name}
                      </Text>
                      <Text style={styles.stockMeta} numberOfLines={1}>
                        {p.status === 'out'
                          ? 'None left'
                          : `${formatQty(p.qtyOnHand)} ${unitLabel(p.unit, p.qtyOnHand)} left · low below ${formatQty(p.reorderLevel)}`}
                      </Text>
                    </View>
                    <StatusChip status={p.status} />
                    <Ionicons name="chevron-forward" size={18} color={Colors.textTertiary} />
                  </Pressable>
                ))}
                {needStock !== null && needStock > summary.needStock.length && (
                  <Pressable onPress={() => router.push(VENDOR_STOCK)} style={styles.moreRow} accessibilityRole="button">
                    <Text style={styles.link}>+{needStock - summary.needStock.length} more in Stock</Text>
                  </Pressable>
                )}
              </>
            )}
          </View>
        </View>

        {/* New orders */}
        <View style={styles.section}>
          <Text style={styles.heading} accessibilityRole="header">New orders</Text>
          <View style={[styles.card, styles.ordersEmpty]}>
            <View style={styles.emptyIconMuted}>
              <Ionicons name="receipt-outline" size={22} color={Colors.textSecondary} />
            </View>
            <View style={styles.flex}>
              <Text style={styles.ordersTitle}>No orders yet</Text>
              <Text style={styles.muted}>
                {summary?.ordersEnabled === false
                  ? 'Builders will soon be able to order from your shop on Xsite. New orders will show here.'
                  : 'Orders from builders will show here.'}
              </Text>
            </View>
          </View>
        </View>

      </ScrollView>
    </SafeAreaView>
  )
}

const styles = themed(() =>
  StyleSheet.create({
    safe: { flex: 1, backgroundColor: Colors.background },
    flex: { flex: 1 },
    content: { padding: Spacing.md, paddingTop: Spacing.sm },
    caption: { ...Type.footnote, fontWeight: '600', color: Colors.textSecondary, textTransform: 'uppercase', letterSpacing: 0.5 },
    shopName: { ...Type.title1, color: Colors.textPrimary, marginTop: 2 },
    owner: { ...Type.subhead, color: Colors.textSecondary, marginTop: 2 },
    section: { marginTop: Spacing.lg - 4 },
    headingRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
    heading: {
      ...Type.footnote,
      fontWeight: '700',
      color: Colors.textSecondary,
      textTransform: 'uppercase',
      letterSpacing: 0.5,
      marginBottom: Spacing.xs + 2,
      marginLeft: Spacing.xxs,
    },
    seeAll: { flexDirection: 'row', alignItems: 'center', minHeight: 44, paddingLeft: Spacing.sm, marginTop: -Spacing.sm },
    link: { ...Type.subhead, fontWeight: '700', color: Colors.primaryText },
    stats: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.sm },
    statCell: { width: '48%', flexGrow: 1 },
    statCard: { minWidth: 0, minHeight: 64 },
    pressed: { opacity: 0.8 },
    errorBox: { marginTop: Spacing.sm, padding: Spacing.md, borderRadius: Radius.lg, backgroundColor: Colors.errorLight, gap: 4 },
    errorText: { ...Type.subhead, color: Colors.errorText },
    card: {
      backgroundColor: Colors.surface,
      borderRadius: Radius.xl,
      borderWidth: 1,
      borderColor: Colors.border,
      overflow: 'hidden',
    },
    padded: { padding: Spacing.md },
    divider: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: Colors.separator },
    stockRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm, minHeight: 60, paddingHorizontal: Spacing.md, paddingVertical: Spacing.sm },
    pressedRow: { backgroundColor: Colors.fill },
    stockText: { flex: 1, minWidth: 0, gap: 2 },
    stockName: { ...Type.callout, fontWeight: '600', color: Colors.textPrimary },
    stockMeta: { ...Type.footnote, color: Colors.textSecondary, fontVariant: ['tabular-nums'] },
    moreRow: { minHeight: 48, alignItems: 'center', justifyContent: 'center', borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: Colors.separator },
    allGood: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm },
    allGoodText: { ...Type.callout, fontWeight: '600', color: Colors.textPrimary, flex: 1 },
    empty: { alignItems: 'center', gap: Spacing.sm, padding: Spacing.lg },
    emptyIcon: { width: 52, height: 52, borderRadius: 26, alignItems: 'center', justifyContent: 'center', backgroundColor: Colors.primaryLight },
    emptyTitle: { ...Type.headline, color: Colors.textPrimary, textAlign: 'center' },
    primaryButton: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      minHeight: 48,
      paddingHorizontal: Spacing.lg,
      marginTop: Spacing.xs,
      borderRadius: Radius.lg,
      backgroundColor: Colors.primary,
    },
    primaryButtonText: { ...Type.callout, fontWeight: '700', color: Colors.onPrimary },
    ordersEmpty: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md, padding: Spacing.md },
    emptyIconMuted: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: Colors.fill },
    ordersTitle: { ...Type.callout, fontWeight: '600', color: Colors.textPrimary, marginBottom: 2 },
    muted: { ...Type.subhead, color: Colors.textSecondary },
  })
)
