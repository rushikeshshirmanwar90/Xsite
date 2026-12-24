import { signalError, signalSuccess } from '@/components/auth/AuthUI'
import { useTabBarSpace } from '@/components/tabBarMetrics'
import { Colors, Radius, Spacing, Type, themed } from '@/constants/theme'
import { vendorCustomerHref } from '@/constants/vendorRoutes'
import { listCustomers, respondToRequest, type Customer, type CustomerRequest } from '@/functions/suppliers'
import { formatPrice } from '@/functions/vendorStock'
import { Ionicons } from '@expo/vector-icons'
import { useFocusEffect, useRouter } from 'expo-router'
import React, { useCallback, useMemo, useState } from 'react'
import { Alert, rawText, Text, TextInput, tr } from '@/i18n/native';
import {
  ActivityIndicator,
  FlatList,
  Linking,
  Pressable,
  RefreshControl,
  StyleSheet,
  View,
} from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'

// Vendor Customers tab (Xsite-Vendor-Plan.md step 14). At the top, builders
// asking to connect: Accept lets them order from the shop, Decline doesn't (they
// can ask again after a day). Below, connected builders with order count, total
// and what they owe. Tap one to open their page: every order with its dates,
// what they owe, payments, and credit terms or block.

const formatDate = (iso: string | null) =>
  iso ? new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : null

const creditLabel = (c: Pick<Customer, 'creditLimit' | 'creditDays'>) =>
  c.creditLimit > 0
    ? `Credit ${formatPrice(c.creditLimit)} · ${c.creditDays ? `${c.creditDays} days` : 'pay on delivery'}`
    : c.creditDays > 0
      ? `${c.creditDays} days to pay`
      : 'No credit'

export default function VendorCustomers() {
  const tabBarSpace = useTabBarSpace()
  const [customers, setCustomers] = useState<Customer[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [refreshing, setRefreshing] = useState(false)
  const [query, setQuery] = useState('')
  const router = useRouter()
  const [requests, setRequests] = useState<CustomerRequest[]>([])
  const [answering, setAnswering] = useState<string | null>(null)

  const load = useCallback(async () => {
    const res = await listCustomers()
    if (res.success) {
      setCustomers(res.data.customers)
      setRequests(res.data.requests ?? [])
      setError(null)
    } else {
      setError(res.error)
    }
  }, [])

  useFocusEffect(
    useCallback(() => {
      load()
    }, [load])
  )

  const onRefresh = async () => {
    setRefreshing(true)
    await load()
    setRefreshing(false)
  }

  // Filtered here: the list is short, and typing shouldn't wait for the network
  const shown = useMemo(() => {
    const needle = query.trim().toLowerCase()
    if (!customers || !needle) return customers ?? []
    return customers.filter((c) => c.name.toLowerCase().includes(needle) || (c.city ?? '').toLowerCase().includes(needle))
  }, [customers, query])

  const totals = useMemo(() => {
    const list = customers ?? []
    return {
      builders: list.filter((c) => !c.blocked).length,
      value: list.reduce((sum, c) => sum + c.totalValue, 0),
    }
  }, [customers])

  const answer = async (r: CustomerRequest, accept: boolean) => {
    setAnswering(r.linkId)
    const res = await respondToRequest(r.linkId, accept)
    setAnswering(null)
    if (!res.success) {
      signalError(res.error)
      load()
      return
    }
    signalSuccess(res.message ?? (accept ? 'Accepted' : 'Declined'))
    setRequests((list) => list.filter((x) => x.linkId !== r.linkId))
    // An accepted builder joins the customer list
    if (accept) load()
  }

  const decline = (r: CustomerRequest) =>
    Alert.alert(`Decline ${r.name}?`, "They won't be able to order from your shop. They can send a new request after a day.", [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Decline', style: 'destructive', onPress: () => answer(r, false) },
    ])

  const header = (
    <View>
      <Text style={styles.title} accessibilityRole="header">Customers</Text>

      {requests.length > 0 && (
        <View style={styles.requests}>
          <View style={styles.requestsHead}>
            <Text style={styles.requestsTitle} accessibilityRole="header">
              Asking to order from you
            </Text>
            <View style={styles.requestsCount}>
              <Text style={styles.requestsCountText}>{requests.length}</Text>
            </View>
          </View>
          {requests.map((r) => (
            <RequestCard
              key={r.linkId}
              request={r}
              busy={answering === r.linkId}
              onAccept={() => answer(r, true)}
              onDecline={() => decline(r)}
            />
          ))}
        </View>
      )}

      {requests.length > 0 && !!customers?.length && (
        <Text style={styles.customersHeading} accessibilityRole="header">
          Your customers
        </Text>
      )}
      {!!customers?.length && (
        <Text style={styles.subtitle}>
          {totals.builders} builder{totals.builders === 1 ? '' : 's'}
          {totals.value > 0 ? ` · ${formatPrice(totals.value)} in orders` : ''}
        </Text>
      )}
      {(customers?.length ?? 0) > 5 && (
        <View style={styles.search}>
          <Ionicons name="search" size={18} color={Colors.textTertiary} />
          <TextInput
            style={styles.searchInput}
            value={query}
            onChangeText={setQuery}
            placeholder="Search by name or city"
            placeholderTextColor={Colors.textTertiary}
            returnKeyType="search"
            accessibilityLabel={tr("Search customers")}
            clearButtonMode="while-editing"
          />
        </View>
      )}
    </View>
  )

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'left', 'right']}>
      <FlatList
        data={shown}
        keyExtractor={(c) => c.linkId}
        contentContainerStyle={[styles.content, { paddingBottom: tabBarSpace + Spacing.md }]}
        ListHeaderComponent={header}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={Colors.primary} colors={[Colors.primary]} />}
        ItemSeparatorComponent={() => <View style={{ height: Spacing.sm }} />}
        renderItem={({ item }) => <CustomerRow customer={item} onPress={() => router.push(vendorCustomerHref(item.clientId))} />}
        ListEmptyComponent={
          customers === null && !error ? (
            <ActivityIndicator style={{ marginTop: Spacing.xl }} color={Colors.primary} />
          ) : error ? (
            <View style={styles.empty}>
              <Ionicons name="cloud-offline-outline" size={40} color={Colors.textTertiary} />
              <Text style={styles.emptyTitle}>{error}</Text>
              <Pressable style={styles.retry} onPress={load} accessibilityRole="button">
                <Text style={styles.retryText}>Try again</Text>
              </Pressable>
            </View>
          ) : query ? (
            <Text style={styles.noMatch}>No customer matches “{query}”</Text>
          ) : requests.length > 0 ? undefined : (
            <View style={styles.empty}>
              <Ionicons name="people-outline" size={44} color={Colors.textTertiary} />
              <Text style={styles.emptyTitle}>Builders you work with will show here</Text>
              <Text style={styles.emptyText}>
                Builders find your shop on Xsite and send a request. Accept it, and they can order material from you.
                You&apos;ll see their orders and totals here, and can set credit terms or block a builder.
              </Text>
            </View>
          )
        }
      />
    </SafeAreaView>
  )
}

/** A builder asking to connect: who, from where, who sent it, their note, and Accept / Decline */
function RequestCard({
  request: r,
  busy,
  onAccept,
  onDecline,
}: {
  request: CustomerRequest
  busy: boolean
  onAccept: () => void
  onDecline: () => void
}) {
  const when = formatDate(r.requestedAt)
  return (
    <View style={styles.requestCard} accessible={false}>
      <View style={styles.requestTop}>
        <View style={[styles.avatar, styles.avatarRequest]}>
          <Text style={styles.avatarText}>{r.name.slice(0, 1).toUpperCase()}</Text>
        </View>
        <View style={{ flex: 1 }}>
          <Text style={styles.name} numberOfLines={1}>
            {rawText(r.name)}
          </Text>
          <Text style={styles.meta} numberOfLines={1}>
            {[r.city, r.requestedByName ? `sent by ${r.requestedByName}` : null, when].filter(Boolean).join(' · ')}
          </Text>
        </View>
        {!!r.phone && (
          <Pressable
            onPress={() => Linking.openURL(`tel:${r.phone}`)}
            hitSlop={8}
            style={styles.callBtn}
            accessibilityRole="button"
            accessibilityLabel={tr(`Call ${r.name}`)}
          >
            <Ionicons name="call-outline" size={20} color={Colors.primaryText} />
          </Pressable>
        )}
      </View>
      {!!r.note && (
        <View style={styles.requestNote}>
          <Ionicons name="chatbubble-ellipses-outline" size={14} color={Colors.textSecondary} />
          <Text style={styles.requestNoteText}>{rawText(r.note)}</Text>
        </View>
      )}
      <View style={styles.requestActions}>
        <Pressable
          onPress={onDecline}
          disabled={busy}
          style={({ pressed }) => [styles.declineBtn, pressed && styles.cardPressed]}
          accessibilityRole="button"
          accessibilityLabel={tr(`Decline ${r.name}`)}
        >
          <Text style={styles.declineText}>Decline</Text>
        </Pressable>
        <Pressable
          onPress={onAccept}
          disabled={busy}
          style={({ pressed }) => [styles.acceptBtn, pressed && styles.acceptPressed]}
          accessibilityRole="button"
          accessibilityLabel={tr(`Accept ${r.name}. They can then order from you`)}
        >
          {busy ? (
            <ActivityIndicator color={Colors.onPrimary} />
          ) : (
            <>
              <Ionicons name="checkmark" size={18} color={Colors.onPrimary} />
              <Text style={styles.acceptText}>Accept</Text>
            </>
          )}
        </Pressable>
      </View>
    </View>
  )
}

function CustomerRow({ customer: c, onPress }: { customer: Customer; onPress: () => void }) {
  const last = formatDate(c.lastOrderAt)
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [styles.card, pressed && styles.cardPressed, c.blocked && styles.cardBlocked]}
      accessibilityRole="button"
      accessibilityLabel={tr(`${c.name}. ${c.orderCount} orders.${(c.outstanding ?? 0) > 0 ? ` Owes you ${formatPrice(c.outstanding ?? 0)}.` : ''} ${creditLabel(c)}${c.blocked ? '. Blocked' : ''}`)}
      accessibilityHint={tr("Opens their orders, payments and credit terms")}
    >
      <View style={styles.avatar}>
        <Text style={styles.avatarText}>{c.name.slice(0, 1).toUpperCase()}</Text>
      </View>
      <View style={{ flex: 1 }}>
        <View style={styles.nameRow}>
          <Text style={styles.name} numberOfLines={1}>{rawText(c.name)}</Text>
          {c.blocked && <Badge text="Blocked" tone="error" />}
          {!c.blocked && c.invitedYou && c.orderCount === 0 && <Badge text="Invited you" tone="primary" />}
        </View>
        {(c.outstanding ?? 0) > 0 && <Text style={styles.owes}>Owes you {formatPrice(c.outstanding ?? 0)}</Text>}
        <Text style={styles.meta} numberOfLines={1}>
          {[c.city, c.orderCount ? `${c.orderCount} order${c.orderCount === 1 ? '' : 's'}` : 'No orders yet', c.totalValue ? formatPrice(c.totalValue) : null]
            .filter(Boolean)
            .join(' · ')}
        </Text>
        <Text style={styles.meta} numberOfLines={1}>
          {creditLabel(c)}
          {last ? ` · last order ${last}` : ''}
        </Text>
      </View>
      <Ionicons name="chevron-forward" size={20} color={Colors.textTertiary} />
    </Pressable>
  )
}

function Badge({ text, tone }: { text: string; tone: 'error' | 'primary' }) {
  return (
    <View style={[styles.badge, tone === 'error' ? styles.badgeError : styles.badgePrimary]}>
      <Text style={[styles.badgeText, { color: tone === 'error' ? Colors.errorText : Colors.primaryText }]}>{text}</Text>
    </View>
  )
}

const styles = themed(() =>
  StyleSheet.create({
    safe: { flex: 1, backgroundColor: Colors.background },
    content: { padding: Spacing.md, paddingTop: Spacing.sm, flexGrow: 1 },
    title: { ...Type.title1, color: Colors.textPrimary },
    subtitle: { ...Type.subhead, color: Colors.textSecondary, marginTop: 2 },
    search: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Spacing.xs,
      marginTop: Spacing.md,
      paddingHorizontal: Spacing.sm,
      minHeight: 44,
      borderRadius: Radius.lg,
      backgroundColor: Colors.fill,
    },
    searchInput: { flex: 1, ...Type.body, color: Colors.textPrimary, paddingVertical: Spacing.xs },
    card: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Spacing.sm,
      padding: Spacing.md,
      backgroundColor: Colors.surface,
      borderRadius: Radius.xl,
      borderWidth: 1,
      borderColor: Colors.border,
    },
    cardPressed: { opacity: 0.7 },

    // Requests waiting for an answer: amber-edged so they stand out from customers
    requests: { marginTop: Spacing.md, gap: Spacing.sm },
    requestsHead: { flexDirection: 'row', alignItems: 'center', gap: Spacing.xs },
    requestsTitle: { ...Type.headline, color: Colors.textPrimary },
    requestsCount: { minWidth: 22, height: 22, borderRadius: 11, paddingHorizontal: 6, backgroundColor: Colors.warning, alignItems: 'center', justifyContent: 'center' },
    requestsCountText: { ...Type.caption1, fontWeight: '700', color: Colors.onPrimary },
    requestCard: {
      backgroundColor: Colors.surface,
      borderRadius: Radius.lg,
      borderWidth: 1,
      borderColor: Colors.warning,
      borderLeftWidth: 4,
      padding: Spacing.md,
      gap: Spacing.sm,
    },
    requestTop: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm },
    avatarRequest: { backgroundColor: Colors.warningLight },
    callBtn: { width: 44, height: 44, borderRadius: 22, backgroundColor: Colors.primaryLight, alignItems: 'center', justifyContent: 'center' },
    requestNote: { flexDirection: 'row', gap: Spacing.xxs, backgroundColor: Colors.fill, borderRadius: Radius.md, padding: Spacing.sm },
    requestNoteText: { ...Type.subhead, color: Colors.textPrimary, flex: 1 },
    requestActions: { flexDirection: 'row', gap: Spacing.sm },
    declineBtn: {
      flex: 1,
      minHeight: 46,
      borderRadius: Radius.md,
      borderWidth: 1,
      borderColor: Colors.border,
      alignItems: 'center',
      justifyContent: 'center',
    },
    declineText: { ...Type.callout, fontWeight: '600', color: Colors.textPrimary },
    acceptBtn: {
      flex: 2,
      minHeight: 46,
      borderRadius: Radius.md,
      backgroundColor: Colors.primary,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: Spacing.xxs,
    },
    acceptPressed: { backgroundColor: Colors.primaryDark },
    acceptText: { ...Type.callout, fontWeight: '700', color: Colors.onPrimary },
    customersHeading: { ...Type.headline, color: Colors.textPrimary, marginTop: Spacing.lg },

    cardBlocked: { opacity: 0.65 },
    avatar: { width: 42, height: 42, borderRadius: 21, backgroundColor: Colors.primaryLight, alignItems: 'center', justifyContent: 'center' },
    avatarText: { ...Type.headline, color: Colors.primaryText },
    nameRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.xs },
    name: { ...Type.headline, color: Colors.textPrimary, flexShrink: 1 },
    meta: { ...Type.footnote, color: Colors.textSecondary, marginTop: 2 },
    owes: { ...Type.footnote, fontWeight: '700', color: Colors.errorText, marginTop: 2 },
    badge: { paddingHorizontal: 8, paddingVertical: 2, borderRadius: Radius.full },
    badgeError: { backgroundColor: Colors.errorLight },
    badgePrimary: { backgroundColor: Colors.primaryLight },
    badgeText: { ...Type.caption1, fontWeight: '700' },
    empty: { alignItems: 'center', paddingHorizontal: Spacing.lg, marginTop: Spacing.xl * 1.5, gap: Spacing.sm },
    emptyTitle: { ...Type.headline, color: Colors.textPrimary, textAlign: 'center' },
    emptyText: { ...Type.subhead, color: Colors.textSecondary, textAlign: 'center' },
    noMatch: { ...Type.subhead, color: Colors.textSecondary, textAlign: 'center', marginTop: Spacing.lg },
    retry: { marginTop: Spacing.xs, paddingHorizontal: Spacing.lg, minHeight: 44, justifyContent: 'center', borderRadius: Radius.lg, backgroundColor: Colors.primaryLight },
    retryText: { ...Type.headline, color: Colors.primaryText },

  })
)
