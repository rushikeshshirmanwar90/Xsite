import { StatusPill } from '@/components/orders/OrderParts'
import CustomerTermsSheet, { type TermsChange } from '@/components/vendor/CustomerTermsSheet'
import VendorScreenHeader from '@/components/vendor/VendorScreenHeader'
import { Colors, Radius, Spacing, Type, themed } from '@/constants/theme'
import { VENDOR_CUSTOMERS, vendorOrderHref } from '@/constants/vendorRoutes'
import { VENDOR_STATUS_LABEL, type OrderStatus } from '@/functions/orders'
import { getCustomerAccount, PAYMENT_METHODS, type CustomerAccount, type CustomerOrder } from '@/functions/suppliers'
import { formatPrice, formatQty } from '@/functions/vendorStock'
import { Ionicons } from '@expo/vector-icons'
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router'
import React, { useCallback, useMemo, useRef, useState } from 'react'
import { rawText, Text, tr } from '@/i18n/native';
import { ActivityIndicator, Linking, Pressable, RefreshControl, ScrollView, StyleSheet, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'

// One builder, from the vendor's Customers tab. Built so nothing needs a long
// scroll to reach:
//
//   [A] Patil Constructions            (call) (⋯)
//       Nanded · since 1 Nov 2026
//   ┌ Owes you ₹28,000 │ Orders 2 │ Total ₹76,000 ┐
//   [ Orders 3 | Payments 1 | Account ]          ← stays at the top while scrolling
//   (All 3) (Open 1) (Done 1) (Closed 1)          ← Orders only
//   ORD-01                           Received
//   OPC 53 Cement · 100 bags
//   ●──────●──────●──────●──────●
//   Ordered Accepted Dispatched Delivered Received
//   2 Nov   2 Nov    3 Nov      3 Nov     3 Nov
//   ₹38,000 · ₹28,000 due        Needed 4 Nov · On time
//
// Payments and Account (terms, balance, dates) are one tap away, not a scroll.

type IoniconName = keyof typeof Ionicons.glyphMap
type Tab = 'orders' | 'payments' | 'account'
type Filter = 'all' | 'open' | 'done' | 'closed'

const OPEN: OrderStatus[] = ['placed', 'accepted', 'packed', 'dispatched', 'delivered', 'partially_received']
const CLOSED: OrderStatus[] = ['rejected', 'cancelled']
const inFilter = (o: CustomerOrder, f: Filter) =>
  f === 'all' ? true : f === 'open' ? OPEN.includes(o.status) : f === 'done' ? o.status === 'received' : CLOSED.includes(o.status)

const FILTERS: { key: Filter; label: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'open', label: 'Open' },
  { key: 'done', label: 'Done' },
  { key: 'closed', label: 'Closed' },
]

const day = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : null)
const short = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }) : null)
const time = (iso: string | null) => (iso ? new Date(iso).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' }) : null)
const dayTime = (iso: string | null) => (iso ? `${day(iso)}, ${time(iso)}` : null)

const METHOD_LABEL = Object.fromEntries(PAYMENT_METHODS.map((m) => [m.key, m.label])) as Record<string, string>

/** Arrived on time? Compares delivery (or receipt) with the end of the needed-by day */
function punctuality(o: CustomerOrder): { label: string; good: boolean } | null {
  const arrived = o.dates.deliveredAt ?? o.dates.receivedAt
  if (!o.dates.requiredBy || !arrived) return null
  const due = new Date(o.dates.requiredBy)
  due.setHours(23, 59, 59, 999)
  const late = Math.ceil((new Date(arrived).getTime() - due.getTime()) / 86_400_000)
  return late <= 0 ? { label: 'On time', good: true } : { label: `${late}d late`, good: false }
}

const itemsLine = (o: CustomerOrder) => {
  const [first, ...rest] = o.items
  if (!first) return 'No items'
  return `${first.name} · ${formatQty(first.qty)} ${first.unit}${rest.length ? ` + ${rest.length} more` : ''}`
}

export default function VendorCustomerPage() {
  const router = useRouter()
  const { clientId } = useLocalSearchParams<{ clientId: string }>()
  const [account, setAccount] = useState<CustomerAccount | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [refreshing, setRefreshing] = useState(false)
  const [tab, setTab] = useState<Tab>('orders')
  const [filter, setFilter] = useState<Filter>('all')
  const [editingTerms, setEditingTerms] = useState(false)
  const scrollRef = useRef<React.ComponentRef<typeof ScrollView>>(null)
  // Where the tabs sit, so switching tab keeps them in view instead of jumping to the top
  const tabsY = useRef(0)
  const scrollY = useRef(0)

  const load = useCallback(async () => {
    if (!clientId) return
    const res = await getCustomerAccount(clientId)
    if (res.success) {
      setAccount(res.data)
      setError(null)
    } else {
      setError(res.error)
    }
  }, [clientId])

  // Fresh when shown again, e.g. after opening an order and changing it
  useFocusEffect(
    useCallback(() => {
      load()
    }, [load])
  )

  const onRefresh = async () => {
    setRefreshing(true)
    try {
      await load()
    } finally {
      setRefreshing(false)
    }
  }

  const counts = useMemo(() => {
    const out: Record<Filter, number> = { all: 0, open: 0, done: 0, closed: 0 }
    for (const o of account?.orders ?? []) for (const f of FILTERS) if (inFilter(o, f.key)) out[f.key] += 1
    return out
  }, [account])

  // Scrolled down a long list? Start the new tab at its top, tabs still in view.
  // At the top of the page nothing moves, so the summary stays visible.
  const showTab = (t: Tab) => {
    setTab(t)
    if (scrollY.current > tabsY.current) scrollRef.current?.scrollTo({ y: tabsY.current, animated: false })
  }

  if (!account) {
    return (
      <SafeAreaView style={styles.safe} edges={['top', 'left', 'right']}>
        <VendorScreenHeader title="Customer" fallback={VENDOR_CUSTOMERS} />
        {error ? (
          <View style={styles.center}>
            <Ionicons name="cloud-offline-outline" size={40} color={Colors.textTertiary} />
            <Text style={styles.emptyTitle}>{error}</Text>
            <Pressable onPress={load} style={styles.retry} accessibilityRole="button">
              <Text style={styles.retryText}>Try again</Text>
            </Pressable>
          </View>
        ) : (
          <ActivityIndicator style={{ marginTop: Spacing.xl }} color={Colors.primary} />
        )}
      </SafeAreaView>
    )
  }

  const { customer: c, stats, balance, orders, payments } = account
  const shown = orders.filter((o) => inFilter(o, filter))
  const since = day(c.connectedAt ?? stats.firstOrderAt)
  const terms =
    c.creditLimit > 0
      ? `${formatPrice(c.creditLimit)} · ${c.creditDays ? `${c.creditDays} days` : 'on delivery'}`
      : c.creditDays > 0
        ? `${c.creditDays} days to pay`
        : 'No credit'
  const TABS: { key: Tab; label: string; count?: number }[] = [
    { key: 'orders', label: 'Orders', count: orders.length },
    { key: 'payments', label: 'Payments', count: payments.length },
    { key: 'account', label: 'Account' },
  ]

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'left', 'right']}>
      <VendorScreenHeader title="Customer" fallback={VENDOR_CUSTOMERS} />
      <ScrollView
        ref={scrollRef}
        stickyHeaderIndices={[1]}
        scrollEventThrottle={32}
        onScroll={(e) => {
          scrollY.current = e.nativeEvent.contentOffset.y
        }}
        contentContainerStyle={styles.content}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={Colors.primary} colors={[Colors.primary]} />}
      >
        {/* [0] Who and how much, in one glance */}
        <View style={styles.summary}>
          <View style={styles.who}>
            <View style={styles.avatar}>
              <Text style={styles.avatarText}>{c.name.slice(0, 1).toUpperCase()}</Text>
            </View>
            <View style={styles.flex}>
              <Text style={styles.name} numberOfLines={1} accessibilityRole="header">
                {rawText(c.name)}
              </Text>
              <View style={styles.subRow}>
                <Text style={styles.muted} numberOfLines={1}>
                  {[c.city, since ? `since ${since}` : null].filter(Boolean).join(' · ') || 'Builder on Xsite'}
                </Text>
                {c.blocked && <Badge text="Blocked" tone="bad" />}
              </View>
            </View>
            {!!c.phone && (
              <Pressable
                onPress={() => Linking.openURL(`tel:${c.phone}`)}
                style={({ pressed }) => [styles.iconBtn, styles.iconBtnPrimary, pressed && styles.pressed]}
                accessibilityRole="button"
                accessibilityLabel={tr(`Call ${c.name} on ${c.phone}`)}
              >
                <Ionicons name="call" size={18} color={Colors.onPrimary} />
              </Pressable>
            )}
            {!!c.linkId && (
              <Pressable
                onPress={() => setEditingTerms(true)}
                style={({ pressed }) => [styles.iconBtn, pressed && styles.pressed]}
                accessibilityRole="button"
                accessibilityLabel={tr("Credit terms and block")}
              >
                <Ionicons name="options-outline" size={20} color={Colors.primaryText} />
              </Pressable>
            )}
          </View>

          <View style={styles.strip}>
            <Pressable
              onPress={() => showTab('account')}
              style={({ pressed }) => [styles.metric, pressed && styles.pressed]}
              accessibilityRole="button"
              accessibilityLabel={tr(`${balance.due > 0 ? 'Owes you' : 'Nothing due'} ${formatPrice(balance.due)}. Open account`)}
            >
              <Text style={[styles.metricValue, { color: balance.due > 0 ? Colors.errorText : Colors.successText }]} numberOfLines={1} adjustsFontSizeToFit>
                {formatPrice(balance.due)}
              </Text>
              <Text style={styles.metricLabel}>{balance.due > 0 ? 'Owes you' : 'Nothing due'}</Text>
            </Pressable>
            <View style={styles.vDivider} />
            <View style={styles.metric}>
              <Text style={styles.metricValue} numberOfLines={1}>
                {stats.orderCount}
              </Text>
              <Text style={styles.metricLabel}>Orders</Text>
            </View>
            <View style={styles.vDivider} />
            <View style={styles.metric}>
              <Text style={styles.metricValue} numberOfLines={1} adjustsFontSizeToFit>
                {formatPrice(stats.totalValue)}
              </Text>
              <Text style={styles.metricLabel}>Total value</Text>
            </View>
          </View>
        </View>

        {/* [1] Sticky: tabs, plus the order filter on the Orders tab */}
        <View
          style={styles.sticky}
          onLayout={(e) => {
            tabsY.current = e.nativeEvent.layout.y
          }}
        >
          <View style={styles.tabs} accessibilityRole="tablist">
            {TABS.map((t) => {
              const active = tab === t.key
              return (
                <Pressable
                  key={t.key}
                  onPress={() => showTab(t.key)}
                  style={[styles.tab, active && styles.tabActive]}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: active }}
                  accessibilityLabel={tr(t.count !== undefined ? `${t.label}, ${t.count}` : t.label)}
                >
                  <Text style={[styles.tabText, active && styles.tabTextActive]} numberOfLines={1}>
                    {t.label}
                  </Text>
                  {!!t.count && (
                    <View style={[styles.tabCount, active && styles.tabCountActive]}>
                      <Text style={[styles.tabCountText, active && styles.tabCountTextActive]}>{t.count}</Text>
                    </View>
                  )}
                </Pressable>
              )
            })}
          </View>
          {tab === 'orders' && orders.length > 0 && (
            <View style={styles.filters}>
              {FILTERS.map((f) => {
                const active = filter === f.key
                return (
                  <Pressable
                    key={f.key}
                    onPress={() => setFilter(f.key)}
                    style={[styles.filter, active && styles.filterActive]}
                    accessibilityRole="button"
                    accessibilityState={{ selected: active }}
                    accessibilityLabel={tr(`${f.label} orders, ${counts[f.key]}`)}
                  >
                    <Text style={[styles.filterText, active && styles.filterTextActive]}>
                      {f.label} {counts[f.key]}
                    </Text>
                  </Pressable>
                )
              })}
            </View>
          )}
        </View>

        {/* [2] The open tab */}
        <View style={styles.body}>
          {tab === 'orders' &&
            (shown.length === 0 ? (
              <Empty
                icon="file-tray-outline"
                title={orders.length === 0 ? 'No orders yet' : 'No orders here'}
                text={orders.length === 0 ? `Orders from ${c.name} will show here with every date, from ordered to received.` : 'Try another filter.'}
              />
            ) : (
              shown.map((o) => <OrderCard key={o._id} order={o} onPress={() => router.push(vendorOrderHref(o._id))} />)
            ))}

          {tab === 'payments' &&
            (payments.length === 0 ? (
              <Empty icon="wallet-outline" title="No payments yet" text="Payments the builder records against your orders show here." />
            ) : (
              <>
                <Text style={styles.note}>
                  {formatPrice(balance.paid)} paid of {formatPrice(balance.billed)} billed
                </Text>
                <View style={styles.card}>
                  {payments.map((p, i) => (
                    <View key={`${p.orderId}-${p.at}-${i}`} style={[styles.payRow, i > 0 && styles.rowDivider]}>
                      <View style={styles.payIcon}>
                        <Ionicons name="arrow-down" size={16} color={Colors.successText} />
                      </View>
                      <View style={styles.flex}>
                        <Text style={styles.payTitle} numberOfLines={1}>
                          {p.method ? (METHOD_LABEL[p.method] ?? p.method) : 'Payment'} · {p.orderNo}
                        </Text>
                        <Text style={styles.muted} numberOfLines={2}>
                          {[dayTime(p.at), p.byName ? `by ${p.byName}` : null, p.note].filter(Boolean).join(' · ')}
                        </Text>
                      </View>
                      <Text style={styles.payAmount}>{formatPrice(p.amount)}</Text>
                    </View>
                  ))}
                </View>
              </>
            ))}

          {tab === 'account' && (
            <>
              <View style={styles.card}>
                <Row label="Owes you" value={formatPrice(balance.due)} tone={balance.due > 0 ? 'bad' : 'good'} first />
                <Row label="Billed" value={formatPrice(balance.billed)} />
                <Row label="Paid" value={formatPrice(balance.paid)} />
                <Row label="Unpaid orders" value={String(balance.unpaidOrders)} />
              </View>
              <View style={styles.card}>
                <Row label="Orders" value={String(stats.orderCount)} first />
                <Row label="In progress" value={String(stats.openOrders)} />
                <Row label="Completed" value={String(stats.completedOrders)} />
                <Row label="First order" value={day(stats.firstOrderAt) ?? '—'} />
                <Row label="Last order" value={day(stats.lastOrderAt) ?? '—'} />
              </View>
              <View style={styles.card}>
                {!!c.phone && <Row label="Phone" value={c.phone} first onPress={() => Linking.openURL(`tel:${c.phone}`)} />}
                <Row label="Credit terms" value={terms} first={!c.phone} onPress={c.linkId ? () => setEditingTerms(true) : undefined} />
                <Row label="Customer since" value={since ?? '—'} />
                {c.invitedYou && <Row label="How you met" value="They invited you" />}
              </View>
              <Text style={styles.note}>Billed counts what the builder confirmed receiving.</Text>
            </>
          )}
        </View>
      </ScrollView>

      <CustomerTermsSheet
        customer={
          editingTerms && c.linkId
            ? { linkId: c.linkId, name: c.name, phone: c.phone, creditLimit: c.creditLimit, creditDays: c.creditDays, blocked: c.blocked, orderCount: stats.orderCount, totalValue: stats.totalValue, firstOrderAt: stats.firstOrderAt }
            : null
        }
        onClose={() => setEditingTerms(false)}
        onSaved={(change: TermsChange) => {
          setAccount((a) => (a ? { ...a, customer: { ...a.customer, ...change } } : a))
          setEditingTerms(false)
        }}
      />
    </SafeAreaView>
  )
}

/** The five steps every order goes through; the date shows under each one reached */
const STEPS: { key: keyof CustomerOrder['dates']; label: string }[] = [
  { key: 'orderedAt', label: 'Ordered' },
  { key: 'acceptedAt', label: 'Accepted' },
  { key: 'dispatchedAt', label: 'Dispatched' },
  { key: 'deliveredAt', label: 'Delivered' },
  { key: 'receivedAt', label: 'Received' },
]

/** One order in a compact card: what, how much, and every date on one progress line */
function OrderCard({ order: o, onPress }: { order: CustomerOrder; onPress: () => void }) {
  const closed = CLOSED.includes(o.status)
  const onTime = punctuality(o)
  const reached = STEPS.map((s) => !!o.dates[s.key])
  const lastReached = reached.lastIndexOf(true)

  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [styles.card, styles.order, pressed && styles.pressed]}
      accessibilityRole="button"
      accessibilityLabel={tr(`${o.orderNo}, ${VENDOR_STATUS_LABEL[o.status]}, ${formatPrice(o.grand)}. ${STEPS.filter((s) => o.dates[s.key])
        .map((s) => `${s.label} ${dayTime(o.dates[s.key])}`)
        .join(', ')}. Open order`)}
    >
      <View style={styles.orderTop}>
        <View style={styles.flex}>
          <Text style={styles.orderNo} numberOfLines={1}>
            {o.orderNo}
            {o.projectName ? <Text style={styles.muted}>{`  ·  ${o.projectName}`}</Text> : null}
          </Text>
          <Text style={styles.items} numberOfLines={1}>
            {itemsLine(o)}
          </Text>
        </View>
        <StatusPill status={o.status} label={VENDOR_STATUS_LABEL[o.status]} />
      </View>

      {closed ? (
        <View style={styles.closedBox}>
          <Ionicons name="close-circle" size={16} color={Colors.errorText} />
          <Text style={styles.closedText} numberOfLines={2}>
            {o.status === 'rejected' ? 'Rejected' : 'Cancelled'} {dayTime(o.dates.closedAt) ?? ''}
            {o.closedReason ? ` · ${o.closedReason}` : ''}
          </Text>
        </View>
      ) : (
        <View style={styles.progress}>
          {STEPS.map((s, i) => {
            const done = reached[i]
            const current = i === lastReached
            return (
              <View key={s.key} style={styles.stepCol}>
                <View style={styles.stepTrack}>
                  <View style={[styles.stepBar, i === 0 && styles.invisible, done && styles.stepBarDone]} />
                  <View style={[styles.stepDot, done && styles.stepDotDone, current && styles.stepDotCurrent]}>
                    {done && <Ionicons name="checkmark" size={10} color={Colors.onPrimary} />}
                  </View>
                  <View style={[styles.stepBar, i === STEPS.length - 1 && styles.invisible, reached[i + 1] && styles.stepBarDone]} />
                </View>
                <Text style={[styles.stepLabel, done && styles.stepLabelDone]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>
                  {s.label}
                </Text>
                <Text style={styles.stepDate} numberOfLines={1}>
                  {short(o.dates[s.key]) ?? ' '}
                </Text>
              </View>
            )
          })}
        </View>
      )}

      <View style={styles.orderFoot}>
        <View style={styles.footLeft}>
          <Text style={styles.orderTotal}>{formatPrice(o.grand)}</Text>
          {o.billed > 0 && (o.due > 0 ? <Badge text={`${formatPrice(o.due)} due`} tone="bad" /> : <Badge text="Paid" tone="good" />)}
        </View>
        {!!o.dates.requiredBy && (
          <View style={styles.footRight}>
            <Ionicons name="flag-outline" size={13} color={Colors.textSecondary} />
            <Text style={styles.muted}>{short(o.dates.requiredBy)}</Text>
            {onTime && <Badge text={onTime.label} tone={onTime.good ? 'good' : 'warn'} />}
          </View>
        )}
      </View>
    </Pressable>
  )
}

function Row({ label, value, tone, first, onPress }: { label: string; value: string; tone?: 'good' | 'bad'; first?: boolean; onPress?: () => void }) {
  const content = (
    <>
      <Text style={styles.rowLabel}>{label}</Text>
      <Text
        style={[styles.rowValue, tone === 'bad' && { color: Colors.errorText }, tone === 'good' && { color: Colors.successText }, !!onPress && { color: Colors.primaryText }]}
        numberOfLines={1}
      >
        {value}
      </Text>
      {!!onPress && <Ionicons name="chevron-forward" size={16} color={Colors.textTertiary} />}
    </>
  )
  return onPress ? (
    <Pressable onPress={onPress} style={({ pressed }) => [styles.row, !first && styles.rowDivider, pressed && styles.rowPressed]} accessibilityRole="button" accessibilityLabel={tr(`${label}: ${value}`)}>
      {content}
    </Pressable>
  ) : (
    <View style={[styles.row, !first && styles.rowDivider]} accessible accessibilityLabel={tr(`${label}: ${value}`)}>
      {content}
    </View>
  )
}

function Empty({ icon, title, text }: { icon: IoniconName; title: string; text: string }) {
  return (
    <View style={[styles.card, styles.empty]}>
      <Ionicons name={icon} size={30} color={Colors.textTertiary} />
      <Text style={styles.emptyTitle}>{title}</Text>
      <Text style={styles.emptyText}>{text}</Text>
    </View>
  )
}

function Badge({ text, tone }: { text: string; tone: 'good' | 'bad' | 'warn' | 'primary' }) {
  const bg = { good: Colors.successLight, bad: Colors.errorLight, warn: Colors.warningLight, primary: Colors.primaryLight }[tone]
  const fg = { good: Colors.successText, bad: Colors.errorText, warn: Colors.warningText, primary: Colors.primaryText }[tone]
  return (
    <View style={[styles.badge, { backgroundColor: bg }]}>
      <Text style={[styles.badgeText, { color: fg }]} numberOfLines={1}>
        {text}
      </Text>
    </View>
  )
}

const styles = themed(() =>
  StyleSheet.create({
    safe: { flex: 1, backgroundColor: Colors.background },
    content: { paddingBottom: Spacing.xxl },
    center: { alignItems: 'center', gap: Spacing.sm, padding: Spacing.lg, marginTop: Spacing.xl },
    flex: { flex: 1 },
    pressed: { opacity: 0.75 },
    invisible: { opacity: 0 },
    muted: { ...Type.footnote, fontWeight: '400', color: Colors.textSecondary },
    card: { backgroundColor: Colors.surface, borderRadius: Radius.xl, borderWidth: 1, borderColor: Colors.border, overflow: 'hidden' },
    rowDivider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: Colors.separator },
    vDivider: { width: StyleSheet.hairlineWidth, alignSelf: 'stretch', backgroundColor: Colors.separator, marginVertical: Spacing.xs },

    // Summary
    summary: { paddingHorizontal: Spacing.md, paddingTop: Spacing.xxs, gap: Spacing.sm },
    who: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm },
    avatar: { width: 44, height: 44, borderRadius: 22, backgroundColor: Colors.primaryLight, borderWidth: 1, borderColor: Colors.primaryBorder, alignItems: 'center', justifyContent: 'center' },
    avatarText: { ...Type.title3, color: Colors.primaryText },
    name: { ...Type.headline, color: Colors.textPrimary },
    subRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.xxs, marginTop: 1 },
    iconBtn: { width: 44, height: 44, borderRadius: 22, backgroundColor: Colors.primaryLight, alignItems: 'center', justifyContent: 'center' },
    iconBtnPrimary: { backgroundColor: Colors.primary },
    strip: { flexDirection: 'row', alignItems: 'stretch', backgroundColor: Colors.surface, borderRadius: Radius.xl, borderWidth: 1, borderColor: Colors.border },
    metric: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingVertical: Spacing.sm, paddingHorizontal: Spacing.xxs, minHeight: 60 },
    metricValue: { ...Type.headline, color: Colors.textPrimary },
    metricLabel: { ...Type.caption1, color: Colors.textSecondary, marginTop: 1 },

    // Sticky tabs + filters
    sticky: { backgroundColor: Colors.background, paddingHorizontal: Spacing.md, paddingTop: Spacing.md, paddingBottom: Spacing.xs, gap: Spacing.xs },
    tabs: { flexDirection: 'row', padding: 3, borderRadius: Radius.lg, backgroundColor: Colors.fill },
    tab: { flex: 1, flexDirection: 'row', gap: 5, minHeight: 40, borderRadius: Radius.md, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: 'transparent' },
    tabActive: { backgroundColor: Colors.surface, borderColor: Colors.border },
    tabText: { ...Type.subhead, fontWeight: '600', color: Colors.textSecondary },
    tabTextActive: { color: Colors.textPrimary, fontWeight: '700' },
    tabCount: { minWidth: 20, height: 20, borderRadius: 10, paddingHorizontal: 5, backgroundColor: Colors.surface, alignItems: 'center', justifyContent: 'center' },
    tabCountActive: { backgroundColor: Colors.primary },
    tabCountText: { ...Type.caption2, fontWeight: '700', color: Colors.textSecondary },
    tabCountTextActive: { color: Colors.onPrimary },
    filters: { flexDirection: 'row', gap: Spacing.xs },
    filter: { flex: 1, minHeight: 32, borderRadius: Radius.full, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: Colors.border, backgroundColor: Colors.surface },
    filterActive: { backgroundColor: Colors.primaryLight, borderColor: Colors.primaryBorder },
    filterText: { ...Type.footnote, fontWeight: '600', color: Colors.textSecondary },
    filterTextActive: { color: Colors.primaryText, fontWeight: '700' },

    body: { paddingHorizontal: Spacing.md, paddingTop: Spacing.xs, gap: Spacing.sm },
    note: { ...Type.footnote, color: Colors.textSecondary, marginLeft: Spacing.xxs },

    // Order card
    order: { padding: Spacing.md, gap: Spacing.sm },
    orderTop: { flexDirection: 'row', alignItems: 'flex-start', gap: Spacing.sm },
    orderNo: { ...Type.headline, color: Colors.textPrimary },
    items: { ...Type.subhead, color: Colors.textPrimary, marginTop: 2 },
    progress: { flexDirection: 'row' },
    stepCol: { flex: 1, alignItems: 'center' },
    stepTrack: { flexDirection: 'row', alignItems: 'center', alignSelf: 'stretch' },
    stepBar: { flex: 1, height: 2, backgroundColor: Colors.border },
    stepBarDone: { backgroundColor: Colors.primary },
    stepDot: { width: 16, height: 16, borderRadius: 8, borderWidth: 2, borderColor: Colors.border, backgroundColor: Colors.surface, alignItems: 'center', justifyContent: 'center' },
    stepDotDone: { backgroundColor: Colors.primary, borderColor: Colors.primary },
    stepDotCurrent: { width: 18, height: 18, borderRadius: 9 },
    stepLabel: { ...Type.caption2, fontWeight: '600', color: Colors.textTertiary, marginTop: 4, paddingHorizontal: 1 },
    stepLabelDone: { color: Colors.textPrimary },
    stepDate: { ...Type.caption2, color: Colors.textSecondary },
    closedBox: { flexDirection: 'row', alignItems: 'center', gap: Spacing.xs, padding: Spacing.sm, borderRadius: Radius.md, backgroundColor: Colors.errorLight },
    closedText: { ...Type.footnote, fontWeight: '600', color: Colors.errorText, flex: 1 },
    orderFoot: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: Spacing.xs, paddingTop: Spacing.sm, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: Colors.separator },
    footLeft: { flexDirection: 'row', alignItems: 'center', gap: Spacing.xs, flexShrink: 1 },
    footRight: { flexDirection: 'row', alignItems: 'center', gap: 4 },
    orderTotal: { ...Type.headline, color: Colors.textPrimary },

    // Account rows
    row: { flexDirection: 'row', alignItems: 'center', gap: Spacing.xs, minHeight: 46, paddingHorizontal: Spacing.md },
    rowPressed: { backgroundColor: Colors.fill },
    rowLabel: { ...Type.subhead, color: Colors.textSecondary },
    rowValue: { ...Type.subhead, fontWeight: '600', color: Colors.textPrimary, flex: 1, textAlign: 'right' },

    // Payments
    payRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm, paddingHorizontal: Spacing.md, paddingVertical: Spacing.sm, minHeight: 60 },
    payIcon: { width: 32, height: 32, borderRadius: 16, backgroundColor: Colors.successLight, alignItems: 'center', justifyContent: 'center' },
    payTitle: { ...Type.subhead, fontWeight: '600', color: Colors.textPrimary },
    payAmount: { ...Type.headline, color: Colors.successText },

    badge: { paddingHorizontal: 7, paddingVertical: 2, borderRadius: Radius.full, flexShrink: 1 },
    badgeText: { ...Type.caption1, fontWeight: '700' },
    empty: { alignItems: 'center', gap: Spacing.xs, padding: Spacing.lg },
    emptyTitle: { ...Type.headline, color: Colors.textPrimary, textAlign: 'center' },
    emptyText: { ...Type.footnote, color: Colors.textSecondary, textAlign: 'center' },
    retry: { paddingHorizontal: Spacing.lg, minHeight: 44, justifyContent: 'center', borderRadius: Radius.lg, backgroundColor: Colors.primaryLight },
    retryText: { ...Type.headline, color: Colors.primaryText },
  })
)
