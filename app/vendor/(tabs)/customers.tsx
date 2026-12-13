import { signalError, signalSuccess } from '@/components/auth/AuthUI'
import { useTabBarSpace } from '@/components/tabBarMetrics'
import { Colors, Radius, Spacing, Type, themed } from '@/constants/theme'
import { listCustomers, updateCustomerTerms, type Customer } from '@/functions/suppliers'
import { formatPrice, fromPaise, toPaise } from '@/functions/vendorStock'
import { Ionicons } from '@expo/vector-icons'
import { useFocusEffect } from 'expo-router'
import React, { useCallback, useMemo, useState } from 'react'
import {
  ActivityIndicator,
  Alert,
  FlatList,
  KeyboardAvoidingView,
  Linking,
  Modal,
  Platform,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native'
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context'

// Vendor Customers tab (Xsite-Vendor-Plan.md step 14): builders who ordered from
// the shop or invited it, with order count and total. Tap one to set credit terms
// or block them. What they still owe comes with order payments (steps 19 and 29).

const CREDIT_DAY_OPTIONS = [0, 7, 15, 30, 45, 60, 90]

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
  const [editing, setEditing] = useState<Customer | null>(null)

  const load = useCallback(async () => {
    const res = await listCustomers()
    if (res.success) {
      setCustomers(res.data.customers)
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

  const replace = (linkId: string, change: Partial<Customer>) =>
    setCustomers((list) => list?.map((c) => (c.linkId === linkId ? { ...c, ...change } : c)) ?? list)

  const header = (
    <View>
      <Text style={styles.title} accessibilityRole="header">Customers</Text>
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
            accessibilityLabel="Search customers"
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
        renderItem={({ item }) => <CustomerRow customer={item} onPress={() => setEditing(item)} />}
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
          ) : (
            <View style={styles.empty}>
              <Ionicons name="people-outline" size={44} color={Colors.textTertiary} />
              <Text style={styles.emptyTitle}>Builders who order from you will show here</Text>
              <Text style={styles.emptyText}>
                You&apos;ll see how many orders each builder placed and their total, and you can set credit terms or block a
                builder. Builders who invite your shop to Xsite show here too.
              </Text>
            </View>
          )
        }
      />

      <TermsSheet
        customer={editing}
        onClose={() => setEditing(null)}
        onSaved={(change) => {
          if (editing) replace(editing.linkId, change)
          setEditing(null)
        }}
      />
    </SafeAreaView>
  )
}

function CustomerRow({ customer: c, onPress }: { customer: Customer; onPress: () => void }) {
  const last = formatDate(c.lastOrderAt)
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [styles.card, pressed && styles.cardPressed, c.blocked && styles.cardBlocked]}
      accessibilityRole="button"
      accessibilityLabel={`${c.name}. ${c.orderCount} orders. ${creditLabel(c)}${c.blocked ? '. Blocked' : ''}`}
      accessibilityHint="Set credit terms or block"
    >
      <View style={styles.avatar}>
        <Text style={styles.avatarText}>{c.name.slice(0, 1).toUpperCase()}</Text>
      </View>
      <View style={{ flex: 1 }}>
        <View style={styles.nameRow}>
          <Text style={styles.name} numberOfLines={1}>{c.name}</Text>
          {c.blocked && <Badge text="Blocked" tone="error" />}
          {!c.blocked && c.invitedYou && c.orderCount === 0 && <Badge text="Invited you" tone="primary" />}
        </View>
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

/** Credit terms and block, for one builder. Keyed so each opening starts from the saved values. */
function TermsSheet(props: { customer: Customer | null; onClose: () => void; onSaved: (change: Partial<Customer>) => void }) {
  if (!props.customer) return null
  return <TermsSheetBody key={props.customer.linkId} {...props} customer={props.customer} />
}

function TermsSheetBody({
  customer: c,
  onClose,
  onSaved,
}: {
  customer: Customer
  onClose: () => void
  onSaved: (change: Partial<Customer>) => void
}) {
  const insets = useSafeAreaInsets()
  const [limit, setLimit] = useState(c.creditLimit ? fromPaise(c.creditLimit) : '')
  const [days, setDays] = useState(c.creditDays)
  const [saving, setSaving] = useState(false)
  const [limitError, setLimitError] = useState<string | null>(null)

  const save = async (change: { creditLimit?: number; creditDays?: number; blocked?: boolean }) => {
    setSaving(true)
    const res = await updateCustomerTerms(c.linkId, change)
    setSaving(false)
    if (!res.success) {
      if (res.field === 'creditLimit') setLimitError(res.error)
      signalError(res.error)
      return
    }
    signalSuccess(res.message)
    onSaved({ creditLimit: res.data.creditLimit, creditDays: res.data.creditDays, blocked: res.data.blocked })
  }

  const saveTerms = () => {
    const paise = limit.trim() ? toPaise(limit) : 0
    if (paise === null || Number.isNaN(paise) || !Number.isInteger(paise)) {
      setLimitError('Enter an amount in rupees, like 50000')
      return
    }
    save({ creditLimit: paise, creditDays: days })
  }

  const toggleBlock = () => {
    if (c.blocked) {
      save({ blocked: false })
      return
    }
    Alert.alert(
      `Block ${c.name}?`,
      "They won't see your shop or be able to order from you. Orders already placed are not affected. You can unblock them any time.",
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Block', style: 'destructive', onPress: () => save({ blocked: true }) },
      ]
    )
  }

  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <Pressable style={styles.scrim} onPress={onClose} accessibilityLabel="Close" accessibilityRole="button" />
        <View style={[styles.sheet, { paddingBottom: insets.bottom + Spacing.md }]}>
          <View style={styles.handle} />
          <Text style={styles.sheetTitle} numberOfLines={2}>{c.name}</Text>
          <Text style={styles.sheetSubtitle}>
            {c.orderCount ? `${c.orderCount} order${c.orderCount === 1 ? '' : 's'} · ${formatPrice(c.totalValue)}` : 'No orders yet'}
            {c.firstOrderAt ? ` · since ${formatDate(c.firstOrderAt)}` : ''}
          </Text>

          {!!c.phone && (
            <Pressable
              style={({ pressed }) => [styles.call, pressed && styles.cardPressed]}
              onPress={() => Linking.openURL(`tel:${c.phone}`)}
              accessibilityRole="button"
              accessibilityLabel={`Call ${c.name}`}
            >
              <Ionicons name="call-outline" size={18} color={Colors.primaryText} />
              <Text style={styles.callText}>Call {c.phone}</Text>
            </Pressable>
          )}

          <Text style={styles.label}>Credit limit (₹)</Text>
          <View style={[styles.inputRow, !!limitError && styles.inputRowError]}>
            <Text style={styles.rupee}>₹</Text>
            <TextInput
              style={styles.input}
              value={limit}
              onChangeText={(t) => {
                setLimit(t)
                setLimitError(null)
              }}
              placeholder="0 = no credit"
              placeholderTextColor={Colors.textTertiary}
              keyboardType="numeric"
              accessibilityLabel="Credit limit in rupees"
            />
          </View>
          {!!limitError && <Text style={styles.error}>{limitError}</Text>}

          <Text style={styles.label}>Days to pay</Text>
          <View style={styles.chips}>
            {CREDIT_DAY_OPTIONS.map((d) => (
              <Pressable
                key={d}
                onPress={() => setDays(d)}
                style={[styles.chip, days === d && styles.chipActive]}
                accessibilityRole="button"
                accessibilityState={{ selected: days === d }}
              >
                <Text style={[styles.chipText, days === d && styles.chipTextActive]}>{d === 0 ? 'On delivery' : `${d} days`}</Text>
              </Pressable>
            ))}
          </View>
          <Text style={styles.note}>Saved for your own records for now. Pay-later orders will use these terms once they arrive.</Text>

          <Pressable
            onPress={saveTerms}
            disabled={saving}
            style={({ pressed }) => [styles.save, pressed && styles.savePressed, saving && styles.saveDisabled]}
            accessibilityRole="button"
          >
            {saving ? <ActivityIndicator color={Colors.onPrimary} /> : <Text style={styles.saveText}>Save credit terms</Text>}
          </Pressable>

          <Pressable
            onPress={toggleBlock}
            disabled={saving}
            style={({ pressed }) => [styles.block, pressed && styles.cardPressed]}
            accessibilityRole="button"
          >
            <Ionicons name={c.blocked ? 'lock-open-outline' : 'ban-outline'} size={18} color={c.blocked ? Colors.primaryText : Colors.errorText} />
            <Text style={[styles.blockText, { color: c.blocked ? Colors.primaryText : Colors.errorText }]}>
              {c.blocked ? 'Unblock this builder' : 'Block this builder'}
            </Text>
          </Pressable>
        </View>
      </KeyboardAvoidingView>
    </Modal>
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
    cardBlocked: { opacity: 0.65 },
    avatar: { width: 42, height: 42, borderRadius: 21, backgroundColor: Colors.primaryLight, alignItems: 'center', justifyContent: 'center' },
    avatarText: { ...Type.headline, color: Colors.primaryText },
    nameRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.xs },
    name: { ...Type.headline, color: Colors.textPrimary, flexShrink: 1 },
    meta: { ...Type.footnote, color: Colors.textSecondary, marginTop: 2 },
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

    flex: { flex: 1, justifyContent: 'flex-end' },
    scrim: { ...StyleSheet.absoluteFill, backgroundColor: Colors.overlay },
    sheet: {
      backgroundColor: Colors.surfaceElevated,
      borderTopLeftRadius: Radius.xxl,
      borderTopRightRadius: Radius.xxl,
      paddingHorizontal: Spacing.md,
      paddingTop: Spacing.xs,
    },
    handle: { alignSelf: 'center', width: 40, height: 5, borderRadius: 3, backgroundColor: Colors.fillStrong, marginBottom: Spacing.sm },
    sheetTitle: { ...Type.title3, color: Colors.textPrimary },
    sheetSubtitle: { ...Type.subhead, color: Colors.textSecondary, marginTop: 2 },
    call: { flexDirection: 'row', alignItems: 'center', gap: Spacing.xs, marginTop: Spacing.sm, alignSelf: 'flex-start', minHeight: 36 },
    callText: { ...Type.subhead, fontWeight: '600', color: Colors.primaryText },
    label: { ...Type.footnote, fontWeight: '600', color: Colors.textSecondary, marginTop: Spacing.md, marginBottom: Spacing.xs },
    inputRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Spacing.xs,
      borderWidth: 1.5,
      borderColor: Colors.primaryBorder,
      borderRadius: Radius.lg,
      paddingHorizontal: Spacing.md,
      backgroundColor: Colors.surface,
    },
    inputRowError: { borderColor: Colors.error },
    rupee: { ...Type.headline, color: Colors.textSecondary },
    input: { flex: 1, ...Type.title3, color: Colors.textPrimary, paddingVertical: Spacing.sm },
    error: { ...Type.footnote, color: Colors.errorText, marginTop: Spacing.xs },
    chips: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.xs },
    chip: { paddingHorizontal: 12, minHeight: 36, justifyContent: 'center', borderRadius: Radius.full, borderWidth: 1, borderColor: Colors.border, backgroundColor: Colors.surface },
    chipActive: { backgroundColor: Colors.primaryLight, borderColor: Colors.primaryBorder },
    chipText: { ...Type.footnote, fontWeight: '600', color: Colors.textSecondary },
    chipTextActive: { color: Colors.primaryText },
    note: { ...Type.footnote, color: Colors.textTertiary, marginTop: Spacing.sm },
    save: { marginTop: Spacing.md, minHeight: 52, borderRadius: Radius.lg, backgroundColor: Colors.primary, alignItems: 'center', justifyContent: 'center' },
    savePressed: { backgroundColor: Colors.primaryDark },
    saveDisabled: { opacity: 0.7 },
    saveText: { ...Type.headline, color: Colors.onPrimary },
    block: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: Spacing.xs, minHeight: 48, marginTop: Spacing.xs },
    blockText: { ...Type.headline },
  })
)
