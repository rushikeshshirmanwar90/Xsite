import { useTabBarSpace } from '@/components/tabBarMetrics'
import GoLiveBanner from '@/components/vendor/GoLiveBanner'
import StockStatusChip from '@/components/vendor/StockStatusChip'
import { Colors, Radius, Shadow, Spacing, Type, themed } from '@/constants/theme'
import { StatusPill } from '@/components/orders/OrderParts'
import {
  VENDOR_CUSTOMERS,
  VENDOR_EDIT_SHOP,
  VENDOR_ORDERS,
  VENDOR_STOCK,
  vendorAddProductHref,
  vendorOrderHref,
  vendorProductHref,
  vendorProfileHref,
} from '@/constants/vendorRoutes'
import { useAuth } from '@/contexts/AuthContext'
import { getVendorSummary, type VendorSummary } from '@/functions/vendor'
import { itemsSummary, VENDOR_STATUS_LABEL } from '@/functions/orders'
import { formatPrice, formatQty } from '@/functions/vendorStock'
import { Ionicons } from '@expo/vector-icons'
import { useFocusEffect, useRouter, type Href } from 'expo-router'
import React, { useCallback, useState } from 'react'
import { rawText, Text, tr } from '@/i18n/native';
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, StyleSheet, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'

type IoniconName = keyof typeof Ionicons.glyphMap

// Vendor Home (Xsite-Vendor-Plan.md steps 6, 13 and 22). Top to bottom, in the
// order a shop owner needs it:
//
//   Header        shop, owner, Live / Not live
//   Hero          this month's sales; new orders and orders to dispatch
//   To do         only what needs the owner now (builder requests, new orders,
//                 products without a price…), or "All caught up"
//   Quick actions add product, stock, orders, shop details
//   Getting ready only before the shop is live
//   Stock         one bar: in stock / low / out
//   Running low · Latest orders · What builders see

const greeting = () => {
  const h = new Date().getHours()
  return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening'
}

const monthName = () => new Date().toLocaleDateString('en-IN', { month: 'long' })

const timeAgo = (iso: string | null) => {
  if (!iso) return ''
  const mins = Math.floor((Date.now() - new Date(iso).getTime()) / 60_000)
  if (!Number.isFinite(mins) || mins < 0) return ''
  if (mins < 1) return 'just now'
  if (mins < 60) return `${mins} min ago`
  const hours = Math.floor(mins / 60)
  if (hours < 24) return `${hours} h ago`
  const days = Math.floor(hours / 24)
  if (days < 7) return days === 1 ? 'yesterday' : `${days} days ago`
  return new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`

type Tone = 'primary' | 'warn' | 'good' | 'bad'
type Todo = { key: string; icon: IoniconName; tone: Tone; title: string; body: string; href: Href; count?: number }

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
  const shopName: string = user?.shopName || 'My Shop'
  const city: string | undefined = user?.address?.city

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
    // Optional: builders see a "GST registered" badge when it's added
    { label: 'GSTIN added (optional)', done: !!user?.gstin, icon: 'document-text-outline' },
  ]
  const checklistDone = checklist.filter((c) => c.done).length

  // Only what needs the owner now, most urgent first
  const todos: Todo[] = []
  if (summary) {
    const requests = summary.requests ?? 0
    const lowOrOut = summary.stock.low + summary.stock.out
    if (requests > 0)
      todos.push({
        key: 'requests',
        icon: 'people',
        tone: 'warn',
        title: `${plural(requests, 'builder wants', 'builders want')} to order from you`,
        body: 'Accept to start taking their orders',
        href: VENDOR_CUSTOMERS,
        count: requests,
      })
    if (summary.orders.new > 0)
      todos.push({
        key: 'new',
        icon: 'receipt',
        tone: 'primary',
        title: `${plural(summary.orders.new, 'new order', 'new orders')} to answer`,
        body: 'Accept or decline so the builder can plan',
        href: VENDOR_ORDERS,
        count: summary.orders.new,
      })
    if (summary.stock.products === 0)
      todos.push({
        key: 'products',
        icon: 'cube',
        tone: 'primary',
        title: 'Add your products',
        body: 'Builders can only order what is in your list',
        href: vendorAddProductHref(),
      })
    if (summary.stock.unpriced > 0)
      todos.push({
        key: 'unpriced',
        icon: 'pricetag',
        tone: 'warn',
        title: `${plural(summary.stock.unpriced, 'product has', 'products have')} no price`,
        body: "Builders can't order them until you set one",
        href: VENDOR_STOCK,
        count: summary.stock.unpriced,
      })
    if (lowOrOut > 0)
      todos.push({
        key: 'low',
        icon: 'alert-circle',
        tone: 'bad',
        title: `${plural(lowOrOut, 'product is', 'products are')} low or out`,
        body: 'Restock or update the count',
        href: VENDOR_STOCK,
        count: lowOrOut,
      })
  }

  const quickActions: { label: string; icon: IoniconName; href: Href }[] = [
    { label: 'Add product', icon: 'add-circle-outline', href: vendorAddProductHref() },
    { label: 'Stock', icon: 'cube-outline', href: VENDOR_STOCK },
    { label: 'Orders', icon: 'receipt-outline', href: VENDOR_ORDERS },
    { label: 'Shop details', icon: 'storefront-outline', href: VENDOR_EDIT_SHOP },
  ]

  const stock = summary?.stock
  const stockTotal = stock ? stock.available + stock.low + stock.out : 0

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'left', 'right']}>
      <ScrollView
        contentContainerStyle={[styles.content, { paddingBottom: tabBarSpace + Spacing.md }]}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={Colors.primary} colors={[Colors.primary]} />}
      >
        {/* Header */}
        <View style={styles.header}>
          <View style={styles.avatar} accessible={false}>
            <Text style={styles.avatarText}>{shopName.trim().charAt(0).toUpperCase()}</Text>
          </View>
          <View style={styles.flex}>
            <Text style={styles.greeting}>{greeting()}</Text>
            <Text style={styles.shopName} accessibilityRole="header" numberOfLines={1}>
              {rawText(shopName)}
            </Text>
            {!!(user?.ownerName || city) && (
              <Text style={styles.owner} numberOfLines={1}>
                {[user?.ownerName, city].filter(Boolean).join(' · ')}
              </Text>
            )}
          </View>
          <Pressable
            onPress={() => router.push(vendorProfileHref())}
            style={[styles.statusPill, isLive ? styles.statusLive : styles.statusSetup]}
            hitSlop={6}
            accessibilityRole="button"
            accessibilityLabel={tr(isLive ? 'Your shop is live. Open profile' : 'Your shop is not live yet. Open profile')}
          >
            <View style={[styles.statusDot, { backgroundColor: isLive ? Colors.success : Colors.warning }]} />
            <Text style={[styles.statusText, { color: isLive ? Colors.successText : Colors.warningText }]}>{isLive ? 'Live' : 'Not live'}</Text>
          </Pressable>
        </View>

        {/* Hero: the month at a glance */}
        <View style={styles.hero}>
          <Text style={styles.heroCaption}>Sales in {monthName()}</Text>
          <Text style={styles.heroValue} numberOfLines={1} adjustsFontSizeToFit>
            {summary ? formatPrice(summary.orders.monthSales) : '–'}
          </Text>
          <View style={styles.heroDivider} />
          <View style={styles.heroStats}>
            <Pressable
              onPress={() => router.push(VENDOR_ORDERS)}
              style={({ pressed }) => [styles.heroStat, pressed && styles.pressed]}
              accessibilityRole="button"
              accessibilityLabel={tr(`${summary?.orders.new ?? 0} new orders. Open orders`)}
            >
              <Text style={styles.heroStatValue}>{summary?.orders.new ?? '–'}</Text>
              <Text style={styles.heroStatLabel}>New orders</Text>
            </Pressable>
            <View style={styles.heroStatDivider} />
            <Pressable
              onPress={() => router.push(VENDOR_ORDERS)}
              style={({ pressed }) => [styles.heroStat, pressed && styles.pressed]}
              accessibilityRole="button"
              accessibilityLabel={tr(`${summary?.orders.toDispatch ?? 0} orders to dispatch. Open orders`)}
            >
              <Text style={styles.heroStatValue}>{summary?.orders.toDispatch ?? '–'}</Text>
              <Text style={styles.heroStatLabel}>To dispatch</Text>
            </Pressable>
            <View style={styles.heroStatDivider} />
            <Pressable
              onPress={() => router.push(VENDOR_STOCK)}
              style={({ pressed }) => [styles.heroStat, pressed && styles.pressed]}
              accessibilityRole="button"
              accessibilityLabel={tr(`${stock?.products ?? 0} products. Open stock`)}
            >
              <Text style={styles.heroStatValue}>{stock?.products ?? '–'}</Text>
              <Text style={styles.heroStatLabel}>Products</Text>
            </Pressable>
          </View>
        </View>
        {!!summaryError && (
          <Pressable onPress={loadSummary} style={styles.errorBox} accessibilityRole="button">
            <Ionicons name="cloud-offline-outline" size={18} color={Colors.errorText} />
            <Text style={styles.errorText}>{summaryError} Tap to try again.</Text>
          </Pressable>
        )}

        {/* To do */}
        <View style={styles.section}>
          <Text style={styles.heading} accessibilityRole="header">
            To do
          </Text>
          {!summary && !summaryError ? (
            <View style={[styles.card, styles.loadingCard]}>
              <ActivityIndicator color={Colors.primary} />
            </View>
          ) : todos.length > 0 ? (
            <View style={styles.card}>
              {todos.map((t, i) => (
                <Pressable
                  key={t.key}
                  onPress={() => router.push(t.href)}
                  style={({ pressed }) => [styles.todoRow, i > 0 && styles.divider, pressed && styles.rowPressed]}
                  accessibilityRole="button"
                  accessibilityLabel={tr(`${t.title}. ${t.body}`)}
                >
                  <View style={[styles.todoIcon, TONE_BG[t.tone]()]}>
                    <Ionicons name={t.icon} size={18} color={TONE_FG[t.tone]()} />
                  </View>
                  <View style={styles.flex}>
                    <Text style={styles.todoTitle}>{t.title}</Text>
                    <Text style={styles.todoBody}>{t.body}</Text>
                  </View>
                  <Ionicons name="chevron-forward" size={18} color={Colors.textTertiary} />
                </Pressable>
              ))}
            </View>
          ) : summary ? (
            <View style={[styles.card, styles.caughtUp]}>
              <View style={[styles.todoIcon, { backgroundColor: Colors.successLight }]}>
                <Ionicons name="checkmark-done" size={18} color={Colors.successText} />
              </View>
              <View style={styles.flex}>
                <Text style={styles.todoTitle}>All caught up</Text>
                <Text style={styles.todoBody}>No new orders or requests. Keep your stock and prices fresh.</Text>
              </View>
            </View>
          ) : null}
        </View>

        {/* Quick actions */}
        <View style={styles.actions}>
          {quickActions.map((a) => (
            <Pressable
              key={a.label}
              onPress={() => router.push(a.href)}
              style={({ pressed }) => [styles.action, pressed && styles.pressed]}
              accessibilityRole="button"
              accessibilityLabel={tr(a.label)}
            >
              <View style={styles.actionIcon}>
                <Ionicons name={a.icon} size={22} color={Colors.primaryText} />
              </View>
              <Text style={styles.actionLabel} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.85}>
                {a.label}
              </Text>
            </Pressable>
          ))}
        </View>

        {/* Before the shop is live: what's blocking it, and what's done */}
        {!isLive && (
          <View style={styles.section}>
            <View style={styles.headingRow}>
              <Text style={styles.heading} accessibilityRole="header">
                Getting ready
              </Text>
              <Text style={styles.headingMeta}>
                {checklistDone} of {checklist.length} done
              </Text>
            </View>
            <GoLiveBanner status={status} blocker={user?.goLiveBlocker} deliveryRadiusKm={user?.deliveryRadiusKm} onPress={() => router.push(vendorProfileHref('gstin'))} />
            <View style={[styles.card, styles.gap]}>
              <View style={styles.progressTrack}>
                <View style={[styles.progressFill, { width: `${(checklistDone / checklist.length) * 100}%` }]} />
              </View>
              {checklist.map((item, i) => (
                <View
                  key={item.label}
                  style={[styles.checkRow, i > 0 && styles.divider]}
                  accessible
                  accessibilityLabel={tr(`${item.label}: ${item.done ? 'done' : 'not done yet'}`)}
                >
                  <Ionicons name={item.icon} size={20} color={Colors.textSecondary} />
                  <Text style={[styles.checkLabel, !item.done && styles.checkLabelTodo]}>{item.label}</Text>
                  <Ionicons name={item.done ? 'checkmark-circle' : 'ellipse-outline'} size={22} color={item.done ? Colors.successText : Colors.textTertiary} />
                </View>
              ))}
            </View>
          </View>
        )}

        {/* Stock at a glance */}
        {!!stock && stockTotal > 0 && (
          <View style={styles.section}>
            <View style={styles.headingRow}>
              <Text style={styles.heading} accessibilityRole="header">
                Stock
              </Text>
              <Pressable onPress={() => router.push(VENDOR_STOCK)} hitSlop={8} accessibilityRole="button">
                <Text style={styles.link}>Manage</Text>
              </Pressable>
            </View>
            <Pressable
              onPress={() => router.push(VENDOR_STOCK)}
              style={({ pressed }) => [styles.card, styles.stockCard, pressed && styles.pressed]}
              accessibilityRole="button"
              accessibilityLabel={tr(`${stock.available} in stock, ${stock.low} low, ${stock.out} out of stock. Open stock`)}
            >
              <View style={styles.stockBar}>
                {stock.available > 0 && <View style={[styles.stockSeg, { flex: stock.available, backgroundColor: Colors.success }]} />}
                {stock.low > 0 && <View style={[styles.stockSeg, { flex: stock.low, backgroundColor: Colors.warning }]} />}
                {stock.out > 0 && <View style={[styles.stockSeg, { flex: stock.out, backgroundColor: Colors.error }]} />}
              </View>
              <View style={styles.stockLegend}>
                <Legend color={Colors.success} value={stock.available} label="In stock" />
                <Legend color={Colors.warning} value={stock.low} label="Low" />
                <Legend color={Colors.error} value={stock.out} label="Out" />
              </View>
            </Pressable>
          </View>
        )}

        {/* Running low */}
        {!!summary?.lowStockItems.length && (
          <View style={styles.section}>
            <View style={styles.headingRow}>
              <Text style={styles.heading} accessibilityRole="header">
                Running low
              </Text>
              <Pressable onPress={() => router.push(VENDOR_STOCK)} hitSlop={8} accessibilityRole="button">
                <Text style={styles.link}>See all</Text>
              </Pressable>
            </View>
            <View style={styles.card}>
              {summary.lowStockItems.map((p, i) => (
                <Pressable
                  key={p._id}
                  onPress={() => router.push(vendorProductHref(p._id))}
                  style={({ pressed }) => [styles.listRow, i > 0 && styles.divider, pressed && styles.rowPressed]}
                  accessibilityRole="button"
                  accessibilityLabel={tr(`${p.name}: ${formatQty(p.qtyFree)} ${p.unit} left`)}
                >
                  <View style={styles.flex}>
                    <Text style={styles.listName} numberOfLines={1}>
                      {rawText(p.name)}
                    </Text>
                    <Text style={styles.listSub}>
                      <Text style={styles.listQty}>
                        {formatQty(p.qtyFree)} {p.unit}
                      </Text>{' '}
                      left{p.reorderLevel ? ` · alert at ${formatQty(p.reorderLevel)}` : ''}
                    </Text>
                  </View>
                  <StockStatusChip status={p.status} compact />
                </Pressable>
              ))}
            </View>
          </View>
        )}

        {/* Latest orders */}
        <View style={styles.section}>
          <View style={styles.headingRow}>
            <Text style={styles.heading} accessibilityRole="header">
              Latest orders
            </Text>
            {summary?.ordersEnabled && summary.orders.recent.length > 0 && (
              <Pressable onPress={() => router.push(VENDOR_ORDERS)} hitSlop={8} accessibilityRole="button">
                <Text style={styles.link}>All orders</Text>
              </Pressable>
            )}
          </View>
          {summary?.ordersEnabled && summary.orders.recent.length > 0 ? (
            <View style={styles.card}>
              {summary.orders.recent.map((o, i) => (
                <Pressable
                  key={o._id}
                  onPress={() => router.push(vendorOrderHref(o._id))}
                  style={({ pressed }) => [styles.orderRow, i > 0 && styles.divider, pressed && styles.rowPressed]}
                  accessibilityRole="button"
                  accessibilityLabel={tr(`${o.orderNo}, ${o.builder.name}, ${VENDOR_STATUS_LABEL[o.status]}, ${formatPrice(o.totals.grand)}`)}
                >
                  <View style={styles.flex}>
                    <View style={styles.orderTop}>
                      <Text style={styles.orderName} numberOfLines={1}>
                        {rawText(o.builder.name)}
                      </Text>
                      <Text style={styles.orderTotal}>{formatPrice(o.totals.grand)}</Text>
                    </View>
                    <Text style={styles.orderMeta} numberOfLines={1}>
                      {itemsSummary(o.items)}
                    </Text>
                    <View style={styles.orderBottom}>
                      <Text style={styles.orderNo} numberOfLines={1}>
                        {[o.orderNo, timeAgo(o.createdAt)].filter(Boolean).join(' · ')}
                      </Text>
                      <StatusPill status={o.status} label={VENDOR_STATUS_LABEL[o.status]} />
                    </View>
                  </View>
                </Pressable>
              ))}
            </View>
          ) : (
            <View style={[styles.card, styles.empty]}>
              <Ionicons name={summary?.ordersEnabled ? 'file-tray-outline' : 'sparkles-outline'} size={28} color={Colors.textTertiary} />
              <Text style={styles.emptyTitle}>{summary?.ordersEnabled ? 'No orders yet' : 'Orders are coming soon'}</Text>
              <Text style={styles.emptyText}>
                {summary?.ordersEnabled
                  ? 'Builders who connect with you can order once your products have prices.'
                  : 'Keep your stock and prices up to date so builders can order as soon as it starts.'}
              </Text>
            </View>
          )}
        </View>

        {/* What builders see */}
        <View style={styles.section}>
          <View style={styles.headingRow}>
            <Text style={styles.heading} accessibilityRole="header">
              What builders see
            </Text>
            <Pressable onPress={() => router.push(VENDOR_EDIT_SHOP)} hitSlop={8} accessibilityRole="button" accessibilityLabel={tr("Edit shop details")}>
              <Text style={styles.link}>Edit</Text>
            </Pressable>
          </View>
          <View style={[styles.card, styles.preview]}>
            <View style={styles.previewTop}>
              <View style={styles.previewIcon}>
                <Ionicons name="storefront" size={18} color={Colors.primaryText} />
              </View>
              <View style={styles.flex}>
                <Text style={styles.previewName} numberOfLines={1}>
                  {rawText(shopName)}
                </Text>
                {!!city && <Text style={styles.muted}>{city}</Text>}
              </View>
              {!!user?.gstin && (
                <View style={styles.gstBadge}>
                  <Ionicons name="shield-checkmark" size={12} color={Colors.successText} />
                  <Text style={styles.gstText}>GST</Text>
                </View>
              )}
            </View>
            <View style={styles.previewFacts}>
              <Fact icon="navigate-outline" text={`Delivers within ${user?.deliveryRadiusKm ?? 15} km`} />
              <Fact icon="car-outline" text={user?.deliveryCharge > 0 ? `Delivery ${formatPrice(user.deliveryCharge)}` : 'Free delivery'} />
              {user?.minOrderValue > 0 && <Fact icon="cart-outline" text={`Minimum order ${formatPrice(user.minOrderValue)}`} />}
            </View>
            {categories.length > 0 ? (
              <View style={styles.chips}>
                {categories.map((c) => (
                  <View key={c} style={styles.chip}>
                    <Text style={styles.chipText}>{c}</Text>
                  </View>
                ))}
              </View>
            ) : (
              <Text style={styles.muted}>No categories chosen yet. Add them so builders find you.</Text>
            )}
          </View>
        </View>
      </ScrollView>
    </SafeAreaView>
  )
}

function Legend({ color, value, label }: { color: string; value: number; label: string }) {
  return (
    <View style={styles.legend}>
      <View style={[styles.legendDot, { backgroundColor: color }]} />
      <Text style={styles.legendValue}>{value}</Text>
      <Text style={styles.legendLabel}>{label}</Text>
    </View>
  )
}

function Fact({ icon, text }: { icon: IoniconName; text: string }) {
  return (
    <View style={styles.fact}>
      <Ionicons name={icon} size={16} color={Colors.textSecondary} />
      <Text style={styles.factText}>{text}</Text>
    </View>
  )
}

// Functions, so the colours follow the current theme (light / dark)
const TONE_BG: Record<Tone, () => { backgroundColor: string }> = {
  primary: () => ({ backgroundColor: Colors.primaryLight }),
  warn: () => ({ backgroundColor: Colors.warningLight }),
  good: () => ({ backgroundColor: Colors.successLight }),
  bad: () => ({ backgroundColor: Colors.errorLight }),
}
const TONE_FG: Record<Tone, () => string> = {
  primary: () => Colors.primaryText,
  warn: () => Colors.warningText,
  good: () => Colors.successText,
  bad: () => Colors.errorText,
}

const styles = themed(() =>
  StyleSheet.create({
    safe: { flex: 1, backgroundColor: Colors.background },
    content: { padding: Spacing.md, paddingTop: Spacing.sm },
    flex: { flex: 1 },
    pressed: { opacity: 0.75 },
    rowPressed: { backgroundColor: Colors.fill },
    divider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: Colors.separator },
    gap: { marginTop: Spacing.sm },

    // Header
    header: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm },
    avatar: { width: 48, height: 48, borderRadius: 24, backgroundColor: Colors.primaryLight, borderWidth: 1, borderColor: Colors.primaryBorder, alignItems: 'center', justifyContent: 'center' },
    avatarText: { ...Type.title3, color: Colors.primaryText },
    greeting: { ...Type.footnote, color: Colors.textSecondary },
    shopName: { ...Type.title2, color: Colors.textPrimary },
    owner: { ...Type.footnote, color: Colors.textSecondary, marginTop: 1 },
    statusPill: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, minHeight: 32, borderRadius: Radius.full, borderWidth: 1 },
    statusLive: { backgroundColor: Colors.successLight, borderColor: Colors.successBorder },
    statusSetup: { backgroundColor: Colors.warningLight, borderColor: Colors.warningBorder },
    statusDot: { width: 8, height: 8, borderRadius: 4 },
    statusText: { ...Type.footnote, fontWeight: '700' },

    // Hero
    hero: { marginTop: Spacing.md, padding: Spacing.lg - 6, borderRadius: Radius.xxl, backgroundColor: Colors.primary, ...Shadow.md },
    heroCaption: { ...Type.subhead, fontWeight: '600', color: Colors.onPrimary, opacity: 0.85 },
    heroValue: { ...Type.largeTitle, color: Colors.onPrimary, marginTop: 2 },
    heroDivider: { height: StyleSheet.hairlineWidth, backgroundColor: Colors.onPrimary, opacity: 0.3, marginVertical: Spacing.md },
    heroStats: { flexDirection: 'row', alignItems: 'center' },
    heroStat: { flex: 1, alignItems: 'center', minHeight: 44, justifyContent: 'center' },
    heroStatValue: { ...Type.title3, color: Colors.onPrimary },
    heroStatLabel: { ...Type.caption1, fontWeight: '600', color: Colors.onPrimary, opacity: 0.85, marginTop: 1 },
    heroStatDivider: { width: StyleSheet.hairlineWidth, alignSelf: 'stretch', backgroundColor: Colors.onPrimary, opacity: 0.3 },
    errorBox: { flexDirection: 'row', alignItems: 'center', gap: Spacing.xs, marginTop: Spacing.sm, padding: Spacing.sm, borderRadius: Radius.md, backgroundColor: Colors.errorLight },
    errorText: { ...Type.footnote, fontWeight: '600', color: Colors.errorText, flex: 1 },

    // Sections
    section: { marginTop: Spacing.lg },
    headingRow: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between' },
    heading: { ...Type.headline, color: Colors.textPrimary, marginBottom: Spacing.xs + 2, marginLeft: Spacing.xxs },
    headingMeta: { ...Type.footnote, fontWeight: '600', color: Colors.textSecondary, marginBottom: Spacing.xs + 2 },
    link: { ...Type.subhead, fontWeight: '600', color: Colors.primaryText, marginBottom: Spacing.xs + 2 },
    card: { backgroundColor: Colors.surface, borderRadius: Radius.xl, borderWidth: 1, borderColor: Colors.border, overflow: 'hidden' },
    loadingCard: { padding: Spacing.lg, alignItems: 'center' },
    muted: { ...Type.footnote, color: Colors.textSecondary },

    // To do
    todoRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm, minHeight: 64, paddingHorizontal: Spacing.md, paddingVertical: Spacing.sm },
    todoIcon: { width: 36, height: 36, borderRadius: Radius.md, alignItems: 'center', justifyContent: 'center' },
    todoTitle: { ...Type.callout, fontWeight: '600', color: Colors.textPrimary },
    todoBody: { ...Type.footnote, color: Colors.textSecondary, marginTop: 1 },
    caughtUp: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm, padding: Spacing.md },

    // Quick actions
    actions: { flexDirection: 'row', gap: Spacing.xs, marginTop: Spacing.md },
    action: { flex: 1, alignItems: 'center', gap: Spacing.xs, paddingVertical: Spacing.sm, borderRadius: Radius.lg, backgroundColor: Colors.surface, borderWidth: 1, borderColor: Colors.border },
    actionIcon: { width: 40, height: 40, borderRadius: 20, backgroundColor: Colors.primaryLight, alignItems: 'center', justifyContent: 'center' },
    actionLabel: { ...Type.caption1, fontWeight: '600', color: Colors.textPrimary, paddingHorizontal: 4 },

    // Getting ready
    progressTrack: { height: 6, borderRadius: 3, backgroundColor: Colors.fill, margin: Spacing.md, marginBottom: Spacing.xs, overflow: 'hidden' },
    progressFill: { height: '100%', borderRadius: 3, backgroundColor: Colors.success },
    checkRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm, minHeight: 52, paddingHorizontal: Spacing.md },
    checkLabel: { ...Type.callout, color: Colors.textPrimary, flex: 1 },
    checkLabelTodo: { fontWeight: '600' },

    // Stock
    stockCard: { padding: Spacing.md, gap: Spacing.sm },
    stockBar: { flexDirection: 'row', height: 10, borderRadius: 5, overflow: 'hidden', gap: 2, backgroundColor: Colors.fill },
    stockSeg: { height: '100%' },
    stockLegend: { flexDirection: 'row', justifyContent: 'space-between' },
    legend: { flexDirection: 'row', alignItems: 'center', gap: 6 },
    legendDot: { width: 8, height: 8, borderRadius: 4 },
    legendValue: { ...Type.headline, color: Colors.textPrimary },
    legendLabel: { ...Type.footnote, color: Colors.textSecondary },

    // Running low
    listRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm, minHeight: 56, paddingHorizontal: Spacing.md, paddingVertical: Spacing.xs },
    listName: { ...Type.callout, fontWeight: '600', color: Colors.textPrimary },
    listSub: { ...Type.footnote, color: Colors.textSecondary, marginTop: 1 },
    listQty: { fontWeight: '700', color: Colors.textPrimary },

    // Latest orders
    orderRow: { paddingHorizontal: Spacing.md, paddingVertical: Spacing.sm + 2 },
    orderTop: { flexDirection: 'row', alignItems: 'baseline', gap: Spacing.sm },
    orderName: { ...Type.callout, fontWeight: '700', color: Colors.textPrimary, flex: 1 },
    orderTotal: { ...Type.callout, fontWeight: '700', color: Colors.textPrimary },
    orderMeta: { ...Type.footnote, color: Colors.textSecondary, marginTop: 2 },
    orderBottom: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: Spacing.sm, marginTop: Spacing.xs },
    orderNo: { ...Type.caption1, color: Colors.textTertiary, flex: 1 },
    empty: { alignItems: 'center', gap: Spacing.xs, paddingVertical: Spacing.lg, paddingHorizontal: Spacing.md },
    emptyTitle: { ...Type.headline, color: Colors.textPrimary },
    emptyText: { ...Type.footnote, color: Colors.textSecondary, textAlign: 'center' },

    // What builders see
    preview: { padding: Spacing.md, gap: Spacing.sm },
    previewTop: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm },
    previewIcon: { width: 36, height: 36, borderRadius: 18, backgroundColor: Colors.primaryLight, alignItems: 'center', justifyContent: 'center' },
    previewName: { ...Type.headline, color: Colors.textPrimary },
    gstBadge: { flexDirection: 'row', alignItems: 'center', gap: 3, paddingHorizontal: 8, paddingVertical: 3, borderRadius: Radius.full, backgroundColor: Colors.successLight },
    gstText: { ...Type.caption1, fontWeight: '700', color: Colors.successText },
    previewFacts: { gap: 6 },
    fact: { flexDirection: 'row', alignItems: 'center', gap: Spacing.xs },
    factText: { ...Type.subhead, color: Colors.textPrimary, flex: 1 },
    chips: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.xs },
    chip: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: Radius.full, backgroundColor: Colors.primaryLight },
    chipText: { ...Type.footnote, fontWeight: '600', color: Colors.primaryText },
  })
)
