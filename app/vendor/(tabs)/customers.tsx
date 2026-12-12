import { signalError, signalSuccess } from '@/components/auth/AuthUI'
import { useTabBarSpace } from '@/components/tabBarMetrics'
import BottomSheet from '@/components/vendor/BottomSheet'
import { Colors, Radius, Spacing, Type, themed } from '@/constants/theme'
import { listCustomers, updateCustomer, type CustomerRow } from '@/functions/vendorLinks'
import { formatRupees } from '@/functions/vendorStock'
import { Ionicons } from '@expo/vector-icons'
import { useFocusEffect } from 'expo-router'
import React, { useCallback, useEffect, useMemo, useState } from 'react'
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Linking,
  Pressable,
  RefreshControl,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { toast } from 'sonner-native'

// Vendor Customers tab (Xsite-Vendor-Plan.md step 14): builders who ordered from
// the shop or invited it, with order count, amount due and credit terms. Tap a
// builder to set credit or block them (a blocked builder can't order).
// Orders arrive in Phase 3; until then counts and amounts due are 0.

const CREDIT_DAYS = [7, 15, 30, 45, 60]
const SEARCH_FROM = 8

const creditText = (c: CustomerRow) =>
  c.creditLimit > 0 ? `Credit ${formatRupees(c.creditLimit)} · ${c.creditDays} days` : 'Pays on delivery'

export default function VendorCustomers() {
  const tabBarSpace = useTabBarSpace()
  const [customers, setCustomers] = useState<CustomerRow[] | null>(null)
  const [error, setError] = useState('')
  const [refreshing, setRefreshing] = useState(false)
  const [q, setQ] = useState('')
  const [open, setOpen] = useState<CustomerRow | null>(null)

  const load = useCallback(async () => {
    const res = await listCustomers()
    if (res.success) {
      setCustomers(res.data.customers)
      setError('')
    } else {
      setError(res.error)
    }
  }, [])

  useFocusEffect(
    useCallback(() => {
      load()
    }, [load])
  )

  const refresh = async () => {
    setRefreshing(true)
    await load()
    setRefreshing(false)
  }

  const shown = useMemo(() => {
    const term = q.trim().toLowerCase()
    if (!customers || !term) return customers ?? []
    return customers.filter((c) => c.name.toLowerCase().includes(term) || (c.city ?? '').toLowerCase().includes(term))
  }, [customers, q])

  const replace = (row: CustomerRow) => {
    setCustomers((list) => (list ?? []).map((c) => (c._id === row._id ? row : c)))
    setOpen(row)
  }

  const header = (
    <View>
      <Text style={styles.heading} accessibilityRole="header">
        Customers
      </Text>
      <Text style={styles.sub}>
        {customers && customers.length > 0
          ? `${customers.length} builder${customers.length === 1 ? '' : 's'}`
          : 'Builders who order from you'}
      </Text>
      {(customers?.length ?? 0) >= SEARCH_FROM && (
        <View style={styles.search}>
          <Ionicons name="search" size={18} color={Colors.textTertiary} />
          <TextInput
            value={q}
            onChangeText={setQ}
            placeholder="Search by name or city"
            placeholderTextColor={Colors.textTertiary}
            style={styles.searchInput}
            accessibilityLabel="Search customers"
            returnKeyType="search"
          />
          {!!q && (
            <Pressable onPress={() => setQ('')} style={styles.clear} accessibilityRole="button" accessibilityLabel="Clear search">
              <Ionicons name="close-circle" size={18} color={Colors.textTertiary} />
            </Pressable>
          )}
        </View>
      )}
      {!!error && customers && (
        <Text style={styles.inlineError} accessibilityLiveRegion="polite">
          {error}
        </Text>
      )}
    </View>
  )

  const empty =
    customers === null ? (
      error ? (
        <View style={styles.empty}>
          <Ionicons name="cloud-offline-outline" size={40} color={Colors.textTertiary} />
          <Text style={styles.emptyTitle}>{error}</Text>
          <Pressable onPress={load} style={({ pressed }) => [styles.retry, pressed && styles.pressed]} accessibilityRole="button">
            <Text style={styles.retryText}>Try again</Text>
          </Pressable>
        </View>
      ) : (
        <ActivityIndicator style={styles.loading} color={Colors.primary} />
      )
    ) : q ? (
      <View style={styles.empty}>
        <Text style={styles.emptyText}>No builder matches “{q.trim()}”.</Text>
      </View>
    ) : (
      <View style={styles.empty}>
        <View style={styles.emptyIcon}>
          <Ionicons name="people-outline" size={32} color={Colors.primaryText} />
        </View>
        <Text style={styles.emptyTitle}>No customers yet</Text>
        <Text style={styles.emptyText}>
          Builders show here once they order from you, or when a builder who invited you to Xsite finds your shop.
        </Text>
      </View>
    )

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'left', 'right']}>
      <FlatList
        data={shown}
        keyExtractor={(c) => c._id}
        ListHeaderComponent={header}
        ListEmptyComponent={empty}
        contentContainerStyle={[styles.content, { paddingBottom: tabBarSpace + Spacing.md }]}
        ItemSeparatorComponent={() => <View style={styles.gap} />}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={Colors.primary} />}
        keyboardShouldPersistTaps="handled"
        renderItem={({ item }) => <CustomerCard customer={item} onPress={() => setOpen(item)} />}
      />
      <CustomerSheet customer={open} onClose={() => setOpen(null)} onSaved={replace} />
    </SafeAreaView>
  )
}

function CustomerCard({ customer: c, onPress }: { customer: CustomerRow; onPress: () => void }) {
  const invitedOnly = c.source === 'invite' && c.orderCount === 0
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [styles.card, pressed && styles.pressed]}
      accessibilityRole="button"
      accessibilityLabel={`${c.name}${c.city ? `, ${c.city}` : ''}. ${c.orderCount} orders. ${creditText(c)}${c.blocked ? '. Blocked' : ''}`}
      accessibilityHint="Opens credit and block settings"
    >
      <View style={styles.cardTop}>
        <View style={styles.avatar}>
          <Text style={styles.avatarText}>{c.name.trim().charAt(0).toUpperCase() || 'B'}</Text>
        </View>
        <View style={styles.cardText}>
          <Text style={styles.name} numberOfLines={1}>
            {c.name}
          </Text>
          <Text style={styles.meta} numberOfLines={1}>
            {[c.city, invitedOnly ? 'Invited you to Xsite' : null].filter(Boolean).join(' · ') || 'Builder'}
          </Text>
        </View>
        {c.blocked ? (
          <View style={[styles.tag, styles.tagBlocked]}>
            <Ionicons name="ban" size={12} color={Colors.errorText} />
            <Text style={[styles.tagText, styles.tagTextBlocked]}>Blocked</Text>
          </View>
        ) : (
          <Ionicons name="chevron-forward" size={18} color={Colors.textTertiary} />
        )}
      </View>
      <View style={styles.stats}>
        <Stat label="Orders" value={String(c.orderCount)} />
        <Stat label="Ordered" value={formatRupees(c.totalValue)} />
        <Stat label="Due" value={formatRupees(c.outstanding)} warn={c.outstanding > 0} />
      </View>
      <Text style={styles.credit}>{creditText(c)}</Text>
    </Pressable>
  )
}

function Stat({ label, value, warn }: { label: string; value: string; warn?: boolean }) {
  return (
    <View style={styles.stat}>
      <Text style={styles.statLabel}>{label}</Text>
      <Text style={[styles.statValue, warn && styles.statWarn]} numberOfLines={1}>
        {value}
      </Text>
    </View>
  )
}

function CustomerSheet({
  customer,
  onClose,
  onSaved,
}: {
  customer: CustomerRow | null
  onClose: () => void
  onSaved: (row: CustomerRow) => void
}) {
  const [limitText, setLimitText] = useState('')
  const [daysText, setDaysText] = useState('')
  const [errors, setErrors] = useState<{ limit?: string; days?: string; form?: string }>({})
  const [saving, setSaving] = useState<'credit' | 'block' | null>(null)
  const id = customer?._id

  // Fill in the saved terms each time a builder is opened
  useEffect(() => {
    if (!customer) return
    const t = setTimeout(() => {
      setLimitText(customer.creditLimit > 0 ? String(Math.round(customer.creditLimit / 100)) : '')
      setDaysText(customer.creditDays > 0 ? String(customer.creditDays) : '')
      setErrors({})
    }, 0)
    return () => clearTimeout(t)
    // Only when another builder is opened, not after each save
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id])

  if (!customer) return null

  const limit = limitText ? Number(limitText) : 0
  const days = daysText ? Number(daysText) : 0
  const changed = limit * 100 !== customer.creditLimit || days !== customer.creditDays

  const saveCredit = async () => {
    const next: typeof errors = {}
    if (!Number.isInteger(limit) || limit < 0 || limit > 10_000_000) next.limit = 'Enter a whole amount up to ₹1,00,00,000'
    if (!Number.isInteger(days) || days < 0 || days > 180) next.days = 'Enter 0 to 180 days'
    if (!next.limit && !next.days) {
      if (limit > 0 && days === 0) next.days = 'How many days do they get to pay?'
      if (days > 0 && limit === 0) next.limit = 'Set a credit limit, or clear the days'
    }
    if (next.limit || next.days) {
      setErrors(next)
      signalError(next.limit ?? next.days ?? '')
      return
    }
    setSaving('credit')
    const res = await updateCustomer(customer._id, { creditLimit: limit * 100, creditDays: days })
    setSaving(null)
    if (!res.success) {
      setErrors(res.field === 'creditLimit' ? { limit: res.error } : res.field === 'creditDays' ? { days: res.error } : { form: res.error })
      signalError(res.error)
      return
    }
    signalSuccess()
    toast.success(limit > 0 ? `${customer.name} gets ${formatRupees(limit * 100)} credit for ${days} days` : `${customer.name} pays on delivery`)
    onSaved(res.data)
  }

  const toggleBlock = () => {
    const blocking = !customer.blocked
    const run = async () => {
      setSaving('block')
      const res = await updateCustomer(customer._id, { blocked: blocking })
      setSaving(null)
      if (!res.success) {
        setErrors({ form: res.error })
        signalError(res.error)
        return
      }
      signalSuccess()
      toast.success(blocking ? `${customer.name} is blocked` : `${customer.name} can order again`)
      onSaved(res.data)
    }
    if (!blocking) return void run()
    Alert.alert(`Block ${customer.name}?`, "They won't be able to send you orders. You can unblock them any time.", [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Block', style: 'destructive', onPress: run },
    ])
  }

  return (
    <BottomSheet
      visible
      onClose={onClose}
      icon="business-outline"
      title={customer.name}
      subtitle={[customer.city, `${customer.orderCount} order${customer.orderCount === 1 ? '' : 's'}`].filter(Boolean).join(' · ')}
      footer={
        <Pressable
          onPress={saveCredit}
          disabled={!changed || !!saving}
          style={({ pressed }) => [styles.button, pressed && styles.pressed, (!changed || !!saving) && styles.disabled]}
          accessibilityRole="button"
          accessibilityState={{ disabled: !changed || !!saving, busy: saving === 'credit' }}
        >
          {saving === 'credit' && <ActivityIndicator color={Colors.onPrimary} />}
          <Text style={styles.buttonText}>{saving === 'credit' ? 'Saving…' : changed ? 'Save credit terms' : 'No changes'}</Text>
        </Pressable>
      }
    >
      {!!customer.phone && (
        <Pressable
          onPress={() => Linking.openURL(`tel:${customer.phone}`)}
          style={({ pressed }) => [styles.callRow, pressed && styles.pressed]}
          accessibilityRole="button"
          accessibilityLabel={`Call ${customer.name}`}
        >
          <Ionicons name="call-outline" size={18} color={Colors.primaryText} />
          <Text style={styles.callText}>{customer.phone}</Text>
        </Pressable>
      )}

      <Text style={styles.sectionLabel}>Credit</Text>
      <Text style={styles.help}>Leave empty if they pay on delivery. Credit is checked when they order.</Text>

      <Text style={styles.label}>Credit limit</Text>
      <View style={[styles.inputBox, !!errors.limit && styles.inputBoxError]}>
        <Text style={styles.prefix}>₹</Text>
        <TextInput
          value={limitText}
          onChangeText={(t) => {
            setLimitText(t.replace(/\D/g, '').slice(0, 8))
            setErrors({})
          }}
          keyboardType="number-pad"
          placeholder="0"
          placeholderTextColor={Colors.textTertiary}
          style={styles.input}
          accessibilityLabel="Credit limit in rupees"
        />
      </View>
      {!!errors.limit && <Text style={styles.error}>{errors.limit}</Text>}

      <Text style={styles.label}>Days to pay</Text>
      <View style={styles.chips}>
        {CREDIT_DAYS.map((d) => {
          const on = daysText === String(d)
          return (
            <Pressable
              key={d}
              onPress={() => {
                setDaysText(on ? '' : String(d))
                setErrors({})
              }}
              style={({ pressed }) => [styles.chip, on && styles.chipOn, pressed && styles.pressed]}
              accessibilityRole="button"
              accessibilityState={{ selected: on }}
              accessibilityLabel={`${d} days`}
            >
              <Text style={[styles.chipText, on && styles.chipTextOn]}>{d}</Text>
            </Pressable>
          )
        })}
        <View style={[styles.daysBox, !!errors.days && styles.inputBoxError]}>
          <TextInput
            value={CREDIT_DAYS.includes(days) ? '' : daysText}
            onChangeText={(t) => {
              setDaysText(t.replace(/\D/g, '').slice(0, 3))
              setErrors({})
            }}
            keyboardType="number-pad"
            placeholder="Other"
            placeholderTextColor={Colors.textTertiary}
            style={styles.daysInput}
            accessibilityLabel="Other number of days"
          />
        </View>
      </View>
      {!!errors.days && <Text style={styles.error}>{errors.days}</Text>}

      {!!errors.form && (
        <Text style={styles.error} accessibilityLiveRegion="polite">
          {errors.form}
        </Text>
      )}

      <View style={styles.blockBox}>
        <View style={styles.blockText}>
          <Text style={styles.blockTitle}>{customer.blocked ? 'Blocked' : 'Block this builder'}</Text>
          <Text style={styles.help}>
            {customer.blocked ? "They can't send you orders." : "They won't be able to send you orders."}
          </Text>
        </View>
        <Pressable
          onPress={toggleBlock}
          disabled={!!saving}
          style={({ pressed }) => [styles.blockButton, customer.blocked && styles.unblockButton, pressed && styles.pressed]}
          accessibilityRole="button"
          accessibilityState={{ busy: saving === 'block' }}
        >
          {saving === 'block' ? (
            <ActivityIndicator color={customer.blocked ? Colors.primaryText : Colors.errorText} />
          ) : (
            <Text style={[styles.blockButtonText, customer.blocked && styles.unblockButtonText]}>
              {customer.blocked ? 'Unblock' : 'Block'}
            </Text>
          )}
        </Pressable>
      </View>
    </BottomSheet>
  )
}

const styles = themed(() =>
  StyleSheet.create({
    safe: { flex: 1, backgroundColor: Colors.background },
    content: { paddingHorizontal: Spacing.md, paddingTop: Spacing.md, flexGrow: 1 },
    heading: { ...Type.largeTitle, color: Colors.textPrimary },
    sub: { ...Type.subhead, color: Colors.textSecondary, marginTop: 2, marginBottom: Spacing.md },
    search: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Spacing.xs,
      minHeight: 44,
      paddingHorizontal: Spacing.sm,
      borderRadius: Radius.md,
      backgroundColor: Colors.fill,
      marginBottom: Spacing.md,
    },
    searchInput: { ...Type.callout, flex: 1, color: Colors.textPrimary, paddingVertical: 8 },
    clear: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center' },
    inlineError: { ...Type.footnote, color: Colors.errorText, marginBottom: Spacing.sm },
    gap: { height: Spacing.sm },
    loading: { marginTop: Spacing.xl },
    empty: { alignItems: 'center', paddingVertical: Spacing.xl, paddingHorizontal: Spacing.lg, gap: Spacing.sm },
    emptyIcon: { width: 64, height: 64, borderRadius: 32, backgroundColor: Colors.primaryLight, alignItems: 'center', justifyContent: 'center' },
    emptyTitle: { ...Type.headline, color: Colors.textPrimary, textAlign: 'center' },
    emptyText: { ...Type.subhead, color: Colors.textSecondary, textAlign: 'center' },
    retry: { minHeight: 44, paddingHorizontal: Spacing.lg, borderRadius: Radius.md, backgroundColor: Colors.primaryLight, justifyContent: 'center' },
    retryText: { ...Type.callout, fontWeight: '700', color: Colors.primaryText },

    card: { backgroundColor: Colors.surface, borderRadius: Radius.lg, padding: Spacing.md, borderWidth: 1, borderColor: Colors.borderLight },
    cardTop: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm },
    avatar: { width: 40, height: 40, borderRadius: 20, backgroundColor: Colors.primaryLight, alignItems: 'center', justifyContent: 'center' },
    avatarText: { ...Type.headline, color: Colors.primaryText },
    cardText: { flex: 1, minWidth: 0 },
    name: { ...Type.headline, color: Colors.textPrimary },
    meta: { ...Type.footnote, color: Colors.textSecondary },
    tag: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 8, paddingVertical: 3, borderRadius: Radius.full },
    tagBlocked: { backgroundColor: Colors.errorLight },
    tagText: { ...Type.caption1, fontWeight: '700' },
    tagTextBlocked: { color: Colors.errorText },
    stats: { flexDirection: 'row', marginTop: Spacing.sm, paddingTop: Spacing.sm, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: Colors.separator },
    stat: { flex: 1, minWidth: 0 },
    statLabel: { ...Type.caption1, color: Colors.textSecondary },
    statValue: { ...Type.callout, fontWeight: '700', color: Colors.textPrimary, fontVariant: ['tabular-nums'] },
    statWarn: { color: Colors.warningText },
    credit: { ...Type.footnote, color: Colors.textSecondary, marginTop: Spacing.xs },

    callRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Spacing.xs,
      alignSelf: 'flex-start',
      minHeight: 44,
      paddingHorizontal: Spacing.sm,
      marginTop: Spacing.sm,
      borderRadius: Radius.md,
      backgroundColor: Colors.primaryLight,
    },
    callText: { ...Type.callout, fontWeight: '600', color: Colors.primaryText, fontVariant: ['tabular-nums'] },
    sectionLabel: { ...Type.headline, color: Colors.textPrimary, marginTop: Spacing.md },
    help: { ...Type.footnote, color: Colors.textSecondary },
    label: { ...Type.footnote, fontWeight: '600', color: Colors.textSecondary, marginTop: Spacing.md, marginBottom: 6 },
    inputBox: {
      flexDirection: 'row',
      alignItems: 'center',
      minHeight: 52,
      paddingHorizontal: Spacing.md,
      borderRadius: Radius.md,
      borderWidth: 1,
      borderColor: Colors.border,
      backgroundColor: Colors.surface,
    },
    inputBoxError: { borderColor: Colors.errorText },
    prefix: { ...Type.title3, color: Colors.textSecondary, marginRight: 6 },
    input: { flex: 1, fontSize: 20, fontWeight: '700', color: Colors.textPrimary, fontVariant: ['tabular-nums'], paddingVertical: 8 },
    chips: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.xs },
    chip: {
      minWidth: 48,
      minHeight: 44,
      paddingHorizontal: 12,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: Radius.md,
      borderWidth: 1,
      borderColor: Colors.fillStrong,
      backgroundColor: Colors.surface,
    },
    chipOn: { backgroundColor: Colors.primaryLight, borderColor: Colors.primaryBorder },
    chipText: { ...Type.subhead, fontWeight: '700', color: Colors.textPrimary },
    chipTextOn: { color: Colors.primaryText },
    daysBox: { minWidth: 72, minHeight: 44, borderRadius: Radius.md, borderWidth: 1, borderColor: Colors.border, backgroundColor: Colors.surface, justifyContent: 'center' },
    daysInput: { ...Type.subhead, fontWeight: '700', color: Colors.textPrimary, textAlign: 'center', paddingVertical: 8 },
    error: { ...Type.footnote, color: Colors.errorText, marginTop: 6 },
    blockBox: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Spacing.sm,
      marginTop: Spacing.lg,
      marginBottom: Spacing.md,
      padding: Spacing.md,
      borderRadius: Radius.md,
      backgroundColor: Colors.fill,
    },
    blockText: { flex: 1 },
    blockTitle: { ...Type.callout, fontWeight: '600', color: Colors.textPrimary },
    blockButton: {
      minWidth: 88,
      minHeight: 44,
      paddingHorizontal: Spacing.md,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: Radius.md,
      borderWidth: 1,
      borderColor: Colors.errorBorder,
      backgroundColor: Colors.errorLight,
    },
    unblockButton: { borderColor: Colors.primaryBorder, backgroundColor: Colors.primaryLight },
    blockButtonText: { ...Type.callout, fontWeight: '700', color: Colors.errorText },
    unblockButtonText: { color: Colors.primaryText },
    button: {
      flexDirection: 'row',
      gap: Spacing.xs,
      alignItems: 'center',
      justifyContent: 'center',
      minHeight: 52,
      marginTop: Spacing.sm,
      borderRadius: Radius.lg,
      backgroundColor: Colors.primary,
    },
    buttonText: { ...Type.callout, fontWeight: '700', color: Colors.onPrimary },
    disabled: { opacity: 0.5 },
    pressed: { opacity: 0.75 },
  })
)
