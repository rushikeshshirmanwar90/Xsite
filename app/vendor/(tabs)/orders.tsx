import { StatusPill } from '@/components/orders/OrderParts'
import { useTabBarSpace } from '@/components/tabBarMetrics'
import { Colors, Radius, Spacing, Type, themed } from '@/constants/theme'
import { vendorOrderHref } from '@/constants/vendorRoutes'
import {
  formatOrderDate,
  itemsSummary,
  listVendorOrders,
  VENDOR_STATUS_LABEL,
  type VendorOrder,
  type VendorOrderGroup,
} from '@/functions/orders'
import { formatPrice } from '@/functions/vendorStock'
import { Ionicons } from '@expo/vector-icons'
import { useFocusEffect, useRouter } from 'expo-router'
import React, { useCallback, useRef, useState } from 'react'
import { rawText, Text, tr } from '@/i18n/native';
import { ActivityIndicator, FlatList, Pressable, RefreshControl, StyleSheet, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'

// Vendor Orders tab (Xsite-Vendor-Plan.md step 22): New (waiting for an answer),
// Active (accepted to delivered) and Done. Tap an order to act on it.

const GROUPS: { key: VendorOrderGroup; label: string; empty: string }[] = [
  { key: 'new', label: 'New', empty: 'No new orders. Builders near you will see your shop when they order material.' },
  { key: 'active', label: 'Active', empty: 'Nothing to pack or deliver right now.' },
  { key: 'done', label: 'Done', empty: 'Finished, rejected and cancelled orders show here.' },
]

export default function VendorOrders() {
  const router = useRouter()
  const tabBarSpace = useTabBarSpace()
  const [group, setGroup] = useState<VendorOrderGroup>('new')
  const [orders, setOrders] = useState<VendorOrder[] | null>(null)
  const [counts, setCounts] = useState<Record<VendorOrderGroup, number>>({ new: 0, active: 0, done: 0 })
  const [hasMore, setHasMore] = useState(false)
  const [page, setPage] = useState(1)
  const [error, setError] = useState<string | null>(null)
  const [refreshing, setRefreshing] = useState(false)
  const [loadingMore, setLoadingMore] = useState(false)
  const requestId = useRef(0)

  const load = useCallback(async (g: VendorOrderGroup, nextPage = 1) => {
    const id = ++requestId.current
    const res = await listVendorOrders(g, nextPage)
    if (id !== requestId.current) return
    setLoadingMore(false)
    if (!res.success) {
      setError(res.error)
      return
    }
    setError(null)
    setCounts(res.data.counts)
    setHasMore(res.data.hasMore)
    setPage(nextPage)
    setOrders((prev) => (nextPage === 1 ? res.data.orders : [...(prev ?? []), ...res.data.orders]))
  }, [])

  useFocusEffect(
    useCallback(() => {
      load(group)
    }, [load, group])
  )

  const choose = (g: VendorOrderGroup) => {
    if (g === group) return
    setGroup(g)
    setOrders(null)
  }

  const refresh = async () => {
    setRefreshing(true)
    await load(group)
    setRefreshing(false)
  }

  const current = GROUPS.find((g) => g.key === group)!

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <View style={styles.header}>
        <Text style={styles.title} accessibilityRole="header">
          Orders
        </Text>
        <View style={styles.segment} accessibilityRole="tablist">
          {GROUPS.map((g) => {
            const active = g.key === group
            const n = counts[g.key]
            return (
              <Pressable
                key={g.key}
                onPress={() => choose(g.key)}
                style={[styles.segmentItem, active && styles.segmentActive]}
                accessibilityRole="tab"
                accessibilityState={{ selected: active }}
                accessibilityLabel={tr(`${g.label}${g.key !== 'done' && n ? `, ${n}` : ''}`)}
              >
                <Text style={[styles.segmentText, active && styles.segmentTextActive]}>{g.label}</Text>
                {g.key !== 'done' && n > 0 && (
                  <View style={[styles.count, g.key === 'new' && styles.countNew]}>
                    <Text style={[styles.countText, g.key === 'new' && styles.countTextNew]}>{n}</Text>
                  </View>
                )}
              </Pressable>
            )
          })}
        </View>
      </View>

      {orders === null && !error ? (
        <ActivityIndicator style={styles.loading} color={Colors.primary} />
      ) : (
        <FlatList
          data={orders ?? []}
          keyExtractor={(o) => o._id}
          contentContainerStyle={[styles.list, { paddingBottom: tabBarSpace + Spacing.lg }]}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={Colors.primary} />}
          onEndReachedThreshold={0.4}
          onEndReached={() => {
            if (hasMore && !loadingMore) {
              setLoadingMore(true)
              load(group, page + 1)
            }
          }}
          ListHeaderComponent={
            error ? (
              <Pressable onPress={refresh} style={styles.errorBox} accessibilityRole="button">
                <Ionicons name="cloud-offline-outline" size={18} color={Colors.errorText} />
                <Text style={styles.errorText}>{error} Tap to try again.</Text>
              </Pressable>
            ) : undefined
          }
          ListEmptyComponent={
            error ? undefined : (
              <View style={styles.empty}>
                <Ionicons name="receipt-outline" size={40} color={Colors.textTertiary} />
                <Text style={styles.emptyText}>{current.empty}</Text>
              </View>
            )
          }
          ListFooterComponent={loadingMore ? <ActivityIndicator color={Colors.primary} /> : undefined}
          renderItem={({ item }) => <OrderRow order={item} onPress={() => router.push(vendorOrderHref(item._id))} />}
        />
      )}
    </SafeAreaView>
  )
}

function OrderRow({ order, onPress }: { order: VendorOrder; onPress: () => void }) {
  const due = order.requiredBy ? `Needed by ${formatOrderDate(order.requiredBy)}` : null
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [styles.row, pressed && styles.pressed]}
      accessibilityRole="button"
      accessibilityLabel={tr(`${order.orderNo}, ${order.builder.name}, ${VENDOR_STATUS_LABEL[order.status]}, ${formatPrice(order.totals.grand)}`)}
    >
      <View style={styles.rowTop}>
        <Text style={styles.builder} numberOfLines={1}>
          {rawText(order.builder.name)}
        </Text>
        <Text style={styles.amount}>{formatPrice(order.totals.grand)}</Text>
      </View>
      <Text style={styles.meta} numberOfLines={1}>
        {itemsSummary(order.items)}
        {order.deliveryAddress?.city ? ` · ${order.deliveryAddress.city}` : ''}
      </Text>
      <View style={styles.rowBottom}>
        <StatusPill status={order.status} label={VENDOR_STATUS_LABEL[order.status]} />
        <Text style={styles.meta}>
          {order.orderNo} · {formatOrderDate(order.createdAt, true)}
        </Text>
      </View>
      {!!due && <Text style={styles.due}>{due}</Text>}
    </Pressable>
  )
}

const styles = themed(() =>
  StyleSheet.create({
    safe: { flex: 1, backgroundColor: Colors.background },
    header: { paddingHorizontal: Spacing.md, paddingTop: Spacing.sm, gap: Spacing.sm },
    title: { ...Type.largeTitle, color: Colors.textPrimary },
    segment: { flexDirection: 'row', backgroundColor: Colors.fill, borderRadius: Radius.md, padding: 3 },
    segmentItem: {
      flex: 1,
      minHeight: 38,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 6,
      borderRadius: Radius.sm,
    },
    segmentActive: { backgroundColor: Colors.surface },
    segmentText: { ...Type.subhead, fontWeight: '600', color: Colors.textSecondary },
    segmentTextActive: { color: Colors.textPrimary },
    count: { minWidth: 20, paddingHorizontal: 6, height: 20, borderRadius: 10, backgroundColor: Colors.fillStrong, alignItems: 'center', justifyContent: 'center' },
    countNew: { backgroundColor: Colors.error },
    countText: { ...Type.caption2, fontWeight: '700', color: Colors.textSecondary },
    countTextNew: { color: Colors.onPrimary },
    loading: { marginTop: Spacing.xl },
    list: { paddingHorizontal: Spacing.md, paddingTop: Spacing.sm, gap: Spacing.sm },
    row: {
      backgroundColor: Colors.surface,
      borderRadius: Radius.lg,
      borderWidth: 1,
      borderColor: Colors.border,
      padding: Spacing.md,
      gap: 6,
    },
    pressed: { opacity: 0.75 },
    rowTop: { flexDirection: 'row', justifyContent: 'space-between', gap: Spacing.sm },
    rowBottom: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: Spacing.sm },
    builder: { ...Type.headline, color: Colors.textPrimary, flex: 1 },
    amount: { ...Type.headline, color: Colors.textPrimary },
    meta: { ...Type.footnote, color: Colors.textSecondary },
    due: { ...Type.footnote, fontWeight: '600', color: Colors.warningText },
    errorBox: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Spacing.xs,
      backgroundColor: Colors.errorLight,
      borderRadius: Radius.md,
      padding: Spacing.sm,
    },
    errorText: { ...Type.footnote, color: Colors.errorText, flex: 1 },
    empty: { alignItems: 'center', gap: Spacing.sm, paddingTop: Spacing.xxl, paddingHorizontal: Spacing.lg },
    emptyText: { ...Type.callout, color: Colors.textSecondary, textAlign: 'center' },
  })
)
