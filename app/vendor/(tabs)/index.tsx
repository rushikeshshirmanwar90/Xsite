import StatCard from '@/components/StatCard'
import { useTabBarSpace } from '@/components/tabBarMetrics'
import GoLiveBanner from '@/components/vendor/GoLiveBanner'
import StockStatusChip from '@/components/vendor/StockStatusChip'
import { Colors, Radius, Spacing, Type, themed } from '@/constants/theme'
import { StatusPill } from '@/components/orders/OrderParts'
import { vendorOrderHref, vendorProductHref, vendorProfileHref } from '@/constants/vendorRoutes'
import { useAuth } from '@/contexts/AuthContext'
import { getVendorSummary, type VendorSummary } from '@/functions/vendor'
import { itemsSummary, VENDOR_STATUS_LABEL } from '@/functions/orders'
import { formatPrice, formatQty } from '@/functions/vendorStock'
import { Ionicons } from '@expo/vector-icons'
import { useFocusEffect, useRouter, type Href } from 'expo-router'
import React, { useCallback, useState } from 'react'
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'

const STOCK_TAB = '/vendor/stock' as Href
const ORDERS_TAB = '/vendor/orders' as Href

type IoniconName = keyof typeof Ionicons.glyphMap

// Vendor Home (Xsite-Vendor-Plan.md steps 6 and 13): whether builders can see the
// shop, four numbers (new orders, to dispatch, low stock, this month's sales),
// what's running low, and the latest orders (step 22).
export default function VendorHome() {
  const router = useRouter()
  const { user, forceRefresh } = useAuth()
  const tabBarSpace = useTabBarSpace()
  const [refreshing, setRefreshing] = useState(false)
  const [summary, setSummary] = useState<VendorSummary | null>(null)
  const [summaryError, setSummaryError] = useState('')

  const loadSummary = useCallback(async () => {
    const result = await getVendorSummary()
    if (result.success) {
      setSummary(result.data)
      setSummaryError('')
    } else {
      setSummaryError(result.error)
    }
  }, [])

  // Fresh numbers whenever Home is shown (e.g. after changing stock)
  useFocusEffect(
    useCallback(() => {
      loadSummary()
    }, [loadSummary])
  )

  const status: string | undefined = user?.status
  const isLive = status === 'active'
  const categories: string[] = Array.isArray(user?.categories) ? user.categories : []

  // Re-reads /api/vendor/me, e.g. after going live
  const onRefresh = async () => {
    setRefreshing(true)
    try {
      await Promise.all([forceRefresh(), loadSummary()])
    } finally {
      setRefreshing(false)
    }
  }

  const checklist: { label: string; done: boolean; icon: IoniconName }[] = [
    { label: 'Shop details added', done: true, icon: 'storefront-outline' },
    { label: 'Shop location set', done: !!user?.location, icon: 'location-outline' },
    { label: 'Email verified', done: user?.emailVerified !== false, icon: 'mail-outline' },
    { label: 'GSTIN added', done: !!user?.gstin, icon: 'document-text-outline' },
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

        <View style={styles.section}>
          <GoLiveBanner
            status={status}
            blocker={user?.goLiveBlocker}
            deliveryRadiusKm={user?.deliveryRadiusKm}
            onPress={() => router.push(vendorProfileHref('gstin'))}
          />
        </View>

        {/* What's left before going live */}
        {!isLive && (
          <View style={styles.section}>
            <Text style={styles.heading} accessibilityRole="header">Getting ready</Text>
            <View style={styles.card}>
              {checklist.map((item, i) => (
                <View
                  key={item.label}
                  style={[styles.checkRow, i < checklist.length - 1 && styles.checkRowDivider]}
                  accessible
                  accessibilityLabel={`${item.label}: ${item.done ? 'done' : 'not done yet'}`}
                >
                  <Ionicons name={item.icon} size={20} color={Colors.textSecondary} />
                  <Text style={[styles.checkLabel, !item.done && styles.checkLabelTodo]}>{item.label}</Text>
                  <Ionicons
                    name={item.done ? 'checkmark-circle' : 'ellipse-outline'}
                    size={22}
                    color={item.done ? Colors.successText : Colors.textTertiary}
                  />
                </View>
              ))}
            </View>
          </View>
        )}

        {/* The four numbers */}
        <View style={styles.section}>
          <View style={styles.stats}>
            <StatCard style={styles.stat} icon="receipt-outline" color={Colors.primary} value={summary?.orders.new ?? '–'} label="New orders" />
            <StatCard style={styles.stat} icon="car-outline" color={Colors.teal} value={summary?.orders.toDispatch ?? '–'} label="To dispatch" />
            <StatCard
              style={styles.stat}
              icon="alert-circle-outline"
              color={Colors.warning}
              value={summary ? summary.stock.low + summary.stock.out : '–'}
              label="Low or out"
            />
            <StatCard
              style={styles.stat}
              icon="trending-up-outline"
              color={Colors.success}
              value={summary ? formatPrice(summary.orders.monthSales) : '–'}
              label="Sales this month"
            />
          </View>
          {!!summaryError && <Text style={styles.errorText}>{summaryError} Pull down to try again.</Text>}
        </View>

        {/* Nudges */}
        {summary && summary.stock.products === 0 && (
          <Pressable onPress={() => router.push(STOCK_TAB)} style={({ pressed }) => [styles.card, styles.nudge, pressed && styles.pressed]} accessibilityRole="button">
            <Ionicons name="cube-outline" size={22} color={Colors.primaryText} />
            <View style={styles.flex}>
              <Text style={styles.nudgeTitle}>Add your products</Text>
              <Text style={styles.nudgeText}>Builders can only order what is in your list. Start from our common items in one tap.</Text>
            </View>
            <Ionicons name="chevron-forward" size={18} color={Colors.textTertiary} />
          </Pressable>
        )}
        {summary && summary.stock.unpriced > 0 && (
          <Pressable onPress={() => router.push(STOCK_TAB)} style={({ pressed }) => [styles.card, styles.nudge, styles.nudgeWarn, pressed && styles.pressed]} accessibilityRole="button">
            <Ionicons name="pricetag-outline" size={22} color={Colors.warningText} />
            <View style={styles.flex}>
              <Text style={styles.nudgeTitle}>
                {summary.stock.unpriced} {summary.stock.unpriced === 1 ? 'product has' : 'products have'} no price
              </Text>
              <Text style={styles.nudgeText}>Builders can&apos;t order them until you set a price.</Text>
            </View>
            <Ionicons name="chevron-forward" size={18} color={Colors.textTertiary} />
          </Pressable>
        )}

        {/* Running low */}
        {!!summary?.lowStockItems.length && (
          <View style={styles.section}>
            <View style={styles.headingRow}>
              <Text style={styles.heading} accessibilityRole="header">Running low</Text>
              <Pressable onPress={() => router.push(STOCK_TAB)} hitSlop={8} accessibilityRole="button">
                <Text style={styles.link}>See stock</Text>
              </Pressable>
            </View>
            <View style={styles.card}>
              {summary.lowStockItems.map((p, i) => (
                <Pressable
                  key={p._id}
                  onPress={() => router.push(vendorProductHref(p._id))}
                  style={({ pressed }) => [styles.listRow, i > 0 && styles.checkRowDivider, pressed && styles.rowPressed]}
                  accessibilityRole="button"
                  accessibilityLabel={`${p.name}: ${formatQty(p.qtyFree)} ${p.unit} left`}
                >
                  <View style={styles.flex}>
                    <Text style={styles.listName} numberOfLines={1}>{p.name}</Text>
                    <Text style={styles.listSub}>
                      {formatQty(p.qtyFree)} {p.unit} left{p.reorderLevel ? ` · alert at ${formatQty(p.reorderLevel)}` : ''}
                    </Text>
                  </View>
                  <StockStatusChip status={p.status} compact />
                </Pressable>
              ))}
            </View>
          </View>
        )}

        {/* New orders */}
        <View style={styles.section}>
          <View style={styles.headingRow}>
            <Text style={styles.heading} accessibilityRole="header">Latest orders</Text>
            {summary?.ordersEnabled && (
              <Pressable onPress={() => router.push(ORDERS_TAB)} hitSlop={8} accessibilityRole="button">
                <Text style={styles.link}>All orders</Text>
              </Pressable>
            )}
          </View>
          {summary?.ordersEnabled && summary.orders.recent.length > 0 ? (
            <View style={styles.recent}>
              {summary.orders.recent.map((o) => (
                <Pressable
                  key={o._id}
                  onPress={() => router.push(vendorOrderHref(o._id))}
                  style={({ pressed }) => [styles.card, styles.recentRow, pressed && styles.pressed]}
                  accessibilityRole="button"
                  accessibilityLabel={`${o.orderNo}, ${o.builder.name}, ${VENDOR_STATUS_LABEL[o.status]}, ${formatPrice(o.totals.grand)}`}
                >
                  <View style={styles.flex}>
                    <Text style={styles.recentName} numberOfLines={1}>
                      {o.builder.name}
                    </Text>
                    <Text style={styles.recentMeta} numberOfLines={1}>
                      {itemsSummary(o.items)} · {formatPrice(o.totals.grand)}
                    </Text>
                  </View>
                  <StatusPill status={o.status} label={VENDOR_STATUS_LABEL[o.status]} />
                </Pressable>
              ))}
            </View>
          ) : (
            <View style={[styles.card, styles.next]}>
              <Ionicons name={summary?.ordersEnabled ? 'checkmark-done-outline' : 'sparkles-outline'} size={20} color={Colors.primaryText} />
              <Text style={styles.nextText}>
                {summary?.ordersEnabled
                  ? 'No orders yet. Builders near you can order once your stock has prices.'
                  : 'Builder orders arrive in the next update of Xsite for shops. Keep your stock and prices up to date so builders can order as soon as it starts.'}
              </Text>
            </View>
          )}
        </View>

        {/* What builders see */}
        <View style={styles.section}>
          <Text style={styles.heading} accessibilityRole="header">What builders see</Text>
          <View style={[styles.card, styles.summary]}>
            <View style={styles.summaryRow}>
              <Ionicons name="navigate-outline" size={18} color={Colors.primaryText} />
              <Text style={styles.summaryText}>
                Delivers within {user?.deliveryRadiusKm ?? 15} km
                {user?.address?.city ? ` of ${user.address.city}` : ''}
              </Text>
            </View>
            {(user?.minOrderValue > 0 || user?.deliveryCharge > 0) && (
              <View style={styles.summaryRow}>
                <Ionicons name="cart-outline" size={18} color={Colors.primaryText} />
                <Text style={styles.summaryText}>
                  {[
                    user?.minOrderValue > 0 ? `Minimum order ${formatPrice(user.minOrderValue)}` : null,
                    user?.deliveryCharge > 0 ? `Delivery ${formatPrice(user.deliveryCharge)}` : 'Free delivery',
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </Text>
              </View>
            )}
            {categories.length > 0 ? (
              <View style={styles.chips}>
                {categories.map((c) => (
                  <View key={c} style={styles.chip}>
                    <Text style={styles.chipText}>{c}</Text>
                  </View>
                ))}
              </View>
            ) : (
              <Text style={styles.muted}>No categories chosen yet.</Text>
            )}
          </View>
        </View>
      </ScrollView>
    </SafeAreaView>
  )
}

const styles = themed(() =>
  StyleSheet.create({
    safe: { flex: 1, backgroundColor: Colors.background },
    content: { padding: Spacing.md, paddingTop: Spacing.sm },
    caption: { ...Type.footnote, fontWeight: '600', color: Colors.textSecondary, textTransform: 'uppercase', letterSpacing: 0.5 },
    shopName: { ...Type.title1, color: Colors.textPrimary, marginTop: 2 },
    owner: { ...Type.subhead, color: Colors.textSecondary, marginTop: 2 },
    section: { marginTop: Spacing.lg - 4 },
    heading: {
      ...Type.footnote,
      fontWeight: '700',
      color: Colors.textSecondary,
      textTransform: 'uppercase',
      letterSpacing: 0.5,
      marginBottom: Spacing.xs + 2,
      marginLeft: Spacing.xxs,
    },
    card: {
      backgroundColor: Colors.surface,
      borderRadius: Radius.xl,
      borderWidth: 1,
      borderColor: Colors.border,
    },
    checkRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Spacing.sm,
      minHeight: 52,
      paddingHorizontal: Spacing.md,
    },
    checkRowDivider: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: Colors.separator },
    checkLabel: { ...Type.callout, color: Colors.textPrimary, flex: 1 },
    checkLabelTodo: { fontWeight: '600' },
    summary: { padding: Spacing.md, gap: Spacing.sm },
    summaryRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.xs + 2 },
    summaryText: { ...Type.callout, color: Colors.textPrimary, flex: 1 },
    chips: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.xs },
    chip: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: Radius.full, backgroundColor: Colors.primaryLight },
    chipText: { ...Type.footnote, fontWeight: '600', color: Colors.primaryText },
    muted: { ...Type.subhead, color: Colors.textSecondary },
    next: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm, padding: Spacing.md, backgroundColor: Colors.fill, borderColor: Colors.fill },
    recent: { gap: Spacing.xs },
    recentRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm, padding: Spacing.md },
    recentName: { ...Type.subhead, fontWeight: '700', color: Colors.textPrimary },
    recentMeta: { ...Type.footnote, color: Colors.textSecondary },
    nextText: { ...Type.subhead, color: Colors.textSecondary, flex: 1 },
    flex: { flex: 1 },
    pressed: { opacity: 0.75 },
    stats: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.xs + 2 },
    stat: { flexBasis: '47%', flexGrow: 1, minWidth: 0 },
    errorText: { ...Type.footnote, color: Colors.errorText, marginTop: Spacing.xs },
    nudge: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm, padding: Spacing.md, marginTop: Spacing.sm },
    nudgeWarn: { backgroundColor: Colors.warningLight, borderColor: Colors.warningBorder },
    nudgeTitle: { ...Type.callout, fontWeight: '600', color: Colors.textPrimary },
    nudgeText: { ...Type.footnote, color: Colors.textSecondary, marginTop: 2 },
    headingRow: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between' },
    link: { ...Type.subhead, fontWeight: '600', color: Colors.primaryText, marginBottom: Spacing.xs + 2 },
    listRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm, minHeight: 56, paddingHorizontal: Spacing.md, paddingVertical: Spacing.xs },
    rowPressed: { backgroundColor: Colors.fill },
    listName: { ...Type.callout, fontWeight: '600', color: Colors.textPrimary },
    listSub: { ...Type.footnote, color: Colors.textSecondary, marginTop: 1 },
  })
)
