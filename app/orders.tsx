import { StatusPill } from '@/components/orders/OrderParts'
import VendorScreenHeader from '@/components/vendor/VendorScreenHeader'
import { orderHref } from '@/constants/orderRoutes'
import { Colors, Radius, Spacing, Type, themed } from '@/constants/theme'
import { getClientId } from '@/functions/clientId'
import { formatOrderDate, itemsSummary, listOrders, type BuilderOrder } from '@/functions/orders'
import { formatPrice } from '@/functions/vendorStock'
import { Ionicons } from '@expo/vector-icons'
import { useFocusEffect, useLocalSearchParams, useRouter, type Href } from 'expo-router'
import React, { useCallback, useRef, useState } from 'react'
import { rawText, Text, tr } from '@/i18n/native';
import { ActivityIndicator, FlatList, Pressable, RefreshControl, StyleSheet, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'

// The company's material orders (Xsite-Vendor-Plan.md step 21), optionally for
// one project: waiting for approval, open, on the way, done.

type Group = 'approval' | 'open' | 'on_the_way' | 'done'
const GROUPS: { key: Group; label: string; empty: string }[] = [
  { key: 'open', label: 'Open', empty: "No orders waiting on a shop. Order material from a project's page." },
  { key: 'on_the_way', label: 'On the way', empty: 'Nothing on the way. Dispatched orders show here until you receive them.' },
  { key: 'approval', label: 'Approval', empty: 'No orders waiting for approval.' },
  { key: 'done', label: 'Done', empty: 'Received, rejected and cancelled orders show here.' },
]

export default function OrdersScreen() {
  const router = useRouter()
  const { projectId } = useLocalSearchParams<{ projectId?: string }>()
  const [group, setGroup] = useState<Group>('open')
  const [orders, setOrders] = useState<BuilderOrder[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [refreshing, setRefreshing] = useState(false)
  const [page, setPage] = useState(1)
  const [hasMore, setHasMore] = useState(false)
  const requestId = useRef(0)

  const load = useCallback(
    async (g: Group, nextPage = 1) => {
      const id = ++requestId.current
      const clientId = (await getClientId()) || undefined
      const res = await listOrders({ clientId, projectId, status: g, page: nextPage })
      if (id !== requestId.current) return
      if (!res.success) {
        setError(res.error)
        return
      }
      setError(null)
      setHasMore(res.data.hasMore)
      setPage(nextPage)
      setOrders((prev) => (nextPage === 1 ? res.data.orders : [...(prev ?? []), ...res.data.orders]))
    },
    [projectId]
  )

  useFocusEffect(
    useCallback(() => {
      load(group)
    }, [load, group])
  )

  const current = GROUPS.find((g) => g.key === group)!

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <VendorScreenHeader title={projectId ? 'Project orders' : 'Material orders'} fallback={'/(tabs)' as Href} />
      <View style={styles.filters}>
        {GROUPS.map((g) => (
          <Pressable
            key={g.key}
            onPress={() => {
              if (g.key === group) return
              setGroup(g.key)
              setOrders(null)
            }}
            style={[styles.filter, g.key === group && styles.filterActive]}
            accessibilityRole="tab"
            accessibilityState={{ selected: g.key === group }}
          >
            <Text style={[styles.filterText, g.key === group && styles.filterTextActive]}>{g.label}</Text>
          </Pressable>
        ))}
      </View>
      {orders === null && !error ? (
        <ActivityIndicator style={styles.loading} color={Colors.primary} />
      ) : (
        <FlatList
          data={orders ?? []}
          keyExtractor={(o) => o._id}
          contentContainerStyle={styles.list}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={async () => {
                setRefreshing(true)
                await load(group)
                setRefreshing(false)
              }}
              tintColor={Colors.primary}
            />
          }
          onEndReachedThreshold={0.4}
          onEndReached={() => hasMore && load(group, page + 1)}
          ListHeaderComponent={error ? <Text style={styles.error}>{error} Pull down to try again.</Text> : undefined}
          ListEmptyComponent={
            error ? undefined : (
              <View style={styles.empty}>
                <Ionicons name="receipt-outline" size={40} color={Colors.textTertiary} />
                <Text style={styles.emptyText}>{current.empty}</Text>
              </View>
            )
          }
          renderItem={({ item: o }) => (
            <Pressable
              onPress={() => router.push(orderHref(o._id))}
              style={({ pressed }) => [styles.row, pressed && styles.pressed]}
              accessibilityRole="button"
              accessibilityLabel={tr(`${o.orderNo}, ${o.vendor?.shopName ?? 'Shop'}, ${formatPrice(o.totals.grand)}`)}
            >
              <View style={styles.rowTop}>
                <Text style={styles.shop} numberOfLines={1}>
                  {rawText(o.vendor?.shopName) ?? 'Shop'}
                </Text>
                <Text style={styles.amount}>{formatPrice(o.totals.grand)}</Text>
              </View>
              <Text style={styles.meta} numberOfLines={1}>
                {itemsSummary(o.items)}
                {!projectId && o.projectName ? ` · ${o.projectName}` : ''}
              </Text>
              <View style={styles.rowTop}>
                <StatusPill status={o.status} />
                <Text style={styles.meta}>
                  {o.orderNo} · {formatOrderDate(o.createdAt)}
                </Text>
              </View>
              {o.status === 'requested' && !!o.placedByName && <Text style={styles.meta}>Asked by {rawText(o.placedByName)}</Text>}
            </Pressable>
          )}
        />
      )}
    </SafeAreaView>
  )
}

const styles = themed(() =>
  StyleSheet.create({
    safe: { flex: 1, backgroundColor: Colors.background },
    loading: { marginTop: Spacing.xl },
    filters: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.xs, paddingHorizontal: Spacing.md, paddingBottom: Spacing.xs },
    filter: { paddingHorizontal: 14, minHeight: 34, justifyContent: 'center', borderRadius: Radius.full, backgroundColor: Colors.surface, borderWidth: 1, borderColor: Colors.border },
    filterActive: { backgroundColor: Colors.primary, borderColor: Colors.primary },
    filterText: { ...Type.footnote, fontWeight: '600', color: Colors.textSecondary },
    filterTextActive: { color: Colors.onPrimary },
    list: { padding: Spacing.md, gap: Spacing.sm, paddingBottom: Spacing.xxl },
    row: { backgroundColor: Colors.surface, borderRadius: Radius.lg, borderWidth: 1, borderColor: Colors.border, padding: Spacing.md, gap: 6 },
    pressed: { opacity: 0.75 },
    rowTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: Spacing.sm },
    shop: { ...Type.headline, color: Colors.textPrimary, flex: 1 },
    amount: { ...Type.headline, color: Colors.textPrimary },
    meta: { ...Type.footnote, color: Colors.textSecondary },
    error: { ...Type.footnote, color: Colors.errorText, marginBottom: Spacing.sm },
    empty: { alignItems: 'center', gap: Spacing.sm, paddingTop: Spacing.xxl, paddingHorizontal: Spacing.lg },
    emptyText: { ...Type.callout, color: Colors.textSecondary, textAlign: 'center' },
  })
)
