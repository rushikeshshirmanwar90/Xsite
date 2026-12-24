// Owner/admin: every buyer of this builder and the homes linked to them (Profile → Customers).
import CustomerEmptyState from '@/components/customer/CustomerEmptyState'
import CustomerHeader from '@/components/customer/CustomerHeader'
import { Colors, Radius, Shadow, Spacing, themed } from '@/constants/theme'
import { type DirectoryCustomer, getCustomers, linkErrorMessage } from '@/services/customerLinkService'
import { Ionicons } from '@expo/vector-icons'
import { type Href, router, useFocusEffect } from 'expo-router'
import React, { useCallback, useMemo, useState } from 'react'
import { rawText, Text, TextInput, toast, tr } from '@/i18n/native';
import { FlatList, Linking, Pressable, RefreshControl, StyleSheet, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'

const ADD_HREF = '/customers/add' as Href
const SCAN_HREF = { pathname: '/customers/add', params: { scan: '1' } } as unknown as Href

type Filter = 'all' | 'linked' | 'unlinked'

const openLink = async (url: string, fallback: string) => {
  try {
    await Linking.openURL(url)
  } catch {
    toast.error(fallback)
  }
}

const SkeletonRow = () => (
  <View style={styles.card} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
    <View style={styles.row}>
      <View style={[styles.avatar, { backgroundColor: Colors.fill }]} />
      <View style={{ flex: 1, gap: 6 }}>
        <View style={{ width: '50%', height: 14, borderRadius: 6, backgroundColor: Colors.fill }} />
        <View style={{ width: '75%', height: 11, borderRadius: 6, backgroundColor: Colors.fill }} />
      </View>
    </View>
    <View style={{ width: '60%', height: 22, borderRadius: 11, backgroundColor: Colors.fill, marginTop: Spacing.sm + 4 }} />
  </View>
)

const CustomerRow = ({ c }: { c: DirectoryCustomer }) => {
  const name = `${c.firstName} ${c.lastName}`.trim()
  const initials = `${(c.firstName[0] || '').toUpperCase()}${(c.lastName[0] || '').toUpperCase()}`
  return (
    <View style={styles.card}>
      <View style={styles.row}>
        <View style={styles.avatar} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
          <Text style={styles.avatarText}>{initials || '?'}</Text>
        </View>
        <View style={{ flex: 1, minWidth: 0 }} accessible accessibilityLabel={tr(`${name}, ${c.phoneNumber}, ${c.email}`)}>
          <Text style={styles.name} numberOfLines={1}>{rawText(name)}</Text>
          <Text style={styles.meta} numberOfLines={1}>{c.phoneNumber}</Text>
          <Text style={styles.meta} numberOfLines={1}>{rawText(c.email)}</Text>
        </View>
        {!!c.phoneNumber && (
          <Pressable
            onPress={() => openLink(`tel:${c.phoneNumber}`, "Couldn't open the phone app")}
            style={({ pressed }) => [styles.iconBtn, pressed && { opacity: 0.7 }]}
            accessibilityRole="button"
            accessibilityLabel={tr(`Call ${name}`)}
          >
            <Ionicons name="call-outline" size={20} color={Colors.primaryText} />
          </Pressable>
        )}
        {!!c.email && (
          <Pressable
            onPress={() => openLink(`mailto:${c.email}`, "Couldn't open the mail app")}
            style={({ pressed }) => [styles.iconBtn, pressed && { opacity: 0.7 }]}
            accessibilityRole="button"
            accessibilityLabel={tr(`Email ${name}`)}
          >
            <Ionicons name="mail-outline" size={20} color={Colors.primaryText} />
          </Pressable>
        )}
      </View>
      {c.homes.length === 0 ? (
        <View style={styles.noHome}>
          <Ionicons name="alert-circle-outline" size={14} color={Colors.warningText} />
          <Text style={styles.noHomeText}>No home linked. Use Add manually with this email, or Flats &amp; Owners.</Text>
        </View>
      ) : (
        <View style={styles.homes}>
          {c.homes.map((h) => (
            <View key={`${h.buildingId}-${h.unitId || 'house'}`} style={styles.home}>
              <Ionicons name={h.kind === 'flat' ? 'business-outline' : 'home-outline'} size={14} color={Colors.successText} />
              <Text style={styles.homeText} numberOfLines={1}>
                {h.label} · {h.kind === 'flat' ? `${h.buildingName}, ` : ''}{rawText(h.projectName)}
              </Text>
            </View>
          ))}
        </View>
      )}
    </View>
  )
}

export default function CustomersScreen() {
  const [customers, setCustomers] = useState<DirectoryCustomer[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [refreshing, setRefreshing] = useState(false)
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState<Filter>('all')

  const load = useCallback(async () => {
    try {
      setCustomers(await getCustomers())
      setError(null)
    } catch (e) {
      setError(linkErrorMessage(e, "Couldn't load customers. Check your connection and try again."))
    }
  }, [])

  // Reload when coming back from "Add customer"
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

  const counts = useMemo(() => {
    const all = customers?.length ?? 0
    const linked = customers?.filter((c) => c.homes.length > 0).length ?? 0
    return { all, linked, unlinked: all - linked }
  }, [customers])

  const filtered = useMemo(() => {
    if (!customers) return customers
    const q = query.trim().toLowerCase()
    return customers.filter((c) => {
      if (filter === 'linked' && c.homes.length === 0) return false
      if (filter === 'unlinked' && c.homes.length > 0) return false
      if (!q) return true
      return [`${c.firstName} ${c.lastName}`, c.email, c.phoneNumber, ...c.homes.map((h) => `${h.label} ${h.buildingName} ${h.projectName}`)]
        .join(' ')
        .toLowerCase()
        .includes(q)
    })
  }, [customers, query, filter])

  const hasAny = !!customers && customers.length > 0

  const header = (
    <View>
      <View style={styles.actions}>
        <Pressable
          style={({ pressed }) => [styles.action, styles.actionPrimary, pressed && { opacity: 0.85 }]}
          onPress={() => router.push(SCAN_HREF)}
          accessibilityRole="button"
          accessibilityHint={tr("Opens the camera to scan the buyer's QR code")}
        >
          <Ionicons name="qr-code-outline" size={20} color={Colors.onPrimary} />
          <Text style={styles.actionPrimaryText}>Scan QR</Text>
        </Pressable>
        <Pressable
          style={({ pressed }) => [styles.action, pressed && { opacity: 0.85 }]}
          onPress={() => router.push(ADD_HREF)}
          accessibilityRole="button"
        >
          <Ionicons name="person-add-outline" size={20} color={Colors.primaryText} />
          <Text style={styles.actionText}>Add manually</Text>
        </Pressable>
      </View>

      {hasAny && (
        <>
          <View style={styles.search}>
            <Ionicons name="search" size={18} color={Colors.textTertiary} />
            <TextInput
              style={styles.searchInput}
              value={query}
              onChangeText={setQuery}
              placeholder="Search name, phone, email or flat"
              placeholderTextColor={Colors.textTertiary}
              autoCapitalize="none"
              autoCorrect={false}
              returnKeyType="search"
              accessibilityLabel={tr("Search customers")}
            />
            {!!query && (
              <Pressable onPress={() => setQuery('')} style={styles.clearBtn} accessibilityRole="button" accessibilityLabel={tr("Clear search")}>
                <Ionicons name="close-circle" size={18} color={Colors.textTertiary} />
              </Pressable>
            )}
          </View>

          <View style={styles.filters} accessibilityRole="tablist">
            {([
              { key: 'all', label: `All ${counts.all}` },
              { key: 'linked', label: `With home ${counts.linked}` },
              { key: 'unlinked', label: `No home ${counts.unlinked}` },
            ] as const).map((f) => {
              const selected = filter === f.key
              return (
                <Pressable
                  key={f.key}
                  onPress={() => setFilter(f.key)}
                  style={[styles.filter, selected && styles.filterOn, f.key === 'unlinked' && counts.unlinked > 0 && !selected && styles.filterWarn]}
                  accessibilityRole="tab"
                  accessibilityState={{ selected }}
                >
                  <Text style={[styles.filterText, selected && styles.filterTextOn]}>{f.label}</Text>
                </Pressable>
              )
            })}
          </View>

          {(!!query.trim() || filter !== 'all') && (
            <Text style={styles.count} accessibilityLiveRegion="polite">
              {filtered!.length} of {customers!.length} customers
            </Text>
          )}
        </>
      )}

      {!!error && hasAny && (
        <View style={styles.banner}>
          <Ionicons name="cloud-offline-outline" size={16} color={Colors.warningText} />
          <Text style={styles.bannerText}>{"Couldn't refresh. Pull down to try again."}</Text>
        </View>
      )}
    </View>
  )

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <CustomerHeader title="Customers" fallback="/(tabs)/profile" />
      <FlatList
        data={customers === null && !error ? [] : filtered || []}
        keyExtractor={(c) => c._id}
        contentContainerStyle={styles.content}
        ListHeaderComponent={header}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={Colors.primary} colors={[Colors.primary]} />}
        ItemSeparatorComponent={() => <View style={{ height: Spacing.sm + 4 }} />}
        ListEmptyComponent={
          customers === null && !error ? (
            <View style={{ gap: Spacing.sm + 4 }} accessible accessibilityLabel={tr("Loading customers")} accessibilityState={{ busy: true }}>
              <SkeletonRow />
              <SkeletonRow />
              <SkeletonRow />
            </View>
          ) : error && !hasAny ? (
            <CustomerEmptyState
              icon="cloud-offline-outline"
              title="Couldn't load customers"
              message={error}
              action={{ label: 'Try again', onPress: () => { setError(null); setCustomers(null); load() } }}
            />
          ) : hasAny ? (
            <CustomerEmptyState
              icon="search-outline"
              title="No matches"
              message={query.trim() ? `No customers match “${query.trim()}”.` : 'No customers in this filter.'}
              action={{ label: 'Clear filters', onPress: () => { setQuery(''); setFilter('all') } }}
            />
          ) : (
            <CustomerEmptyState
              icon="people-outline"
              title="No customers yet"
              message="Scan a buyer's QR code or add them by hand, then pick their flat or house. They can then follow its progress in the app."
            />
          )
        }
        renderItem={({ item }) => <CustomerRow c={item} />}
      />
    </SafeAreaView>
  )
}

const styles = themed(() => StyleSheet.create({
  safe: { flex: 1, backgroundColor: Colors.background },
  content: { padding: Spacing.md, paddingBottom: Spacing.xxl, flexGrow: 1 },
  actions: { flexDirection: 'row', gap: Spacing.sm, marginBottom: Spacing.md },
  action: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.sm,
    minHeight: 52,
    borderRadius: Radius.lg,
    borderWidth: 1,
    borderColor: Colors.primary,
    backgroundColor: Colors.surface,
  },
  actionPrimary: { backgroundColor: Colors.primary },
  actionText: { fontSize: 15, fontWeight: '600', color: Colors.primaryText },
  actionPrimaryText: { fontSize: 15, fontWeight: '600', color: Colors.onPrimary },
  search: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    backgroundColor: Colors.surface,
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: Radius.lg,
    paddingLeft: 12,
    minHeight: 48,
  },
  searchInput: { flex: 1, paddingVertical: 10, fontSize: 16, color: Colors.textPrimary },
  clearBtn: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  filters: { flexDirection: 'row', gap: Spacing.sm, marginTop: Spacing.sm + 4, flexWrap: 'wrap' },
  filter: {
    minHeight: 36,
    paddingHorizontal: 14,
    borderRadius: Radius.full,
    borderWidth: 1,
    borderColor: Colors.border,
    backgroundColor: Colors.surface,
    justifyContent: 'center',
  },
  filterOn: { backgroundColor: Colors.primary, borderColor: Colors.primary },
  filterWarn: { borderColor: Colors.warning },
  filterText: { fontSize: 13, fontWeight: '600', color: Colors.textPrimary, fontVariant: ['tabular-nums'] },
  filterTextOn: { color: Colors.onPrimary },
  count: { fontSize: 13, color: Colors.textSecondary, marginTop: Spacing.sm + 4 },
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    marginTop: Spacing.sm + 4,
    padding: Spacing.sm + 2,
    borderRadius: Radius.md,
    backgroundColor: Colors.warningLight,
    borderWidth: 1,
    borderColor: Colors.warning,
  },
  bannerText: { flex: 1, fontSize: 13, color: Colors.warningText },
  card: {
    backgroundColor: Colors.surface,
    borderRadius: Radius.xl,
    borderWidth: 1,
    borderColor: Colors.border,
    padding: Spacing.md,
    marginTop: 0,
    ...Shadow.sm,
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm + 4 },
  avatar: { width: 44, height: 44, borderRadius: 22, backgroundColor: Colors.primaryLight, alignItems: 'center', justifyContent: 'center' },
  avatarText: { fontSize: 15, fontWeight: '700', color: Colors.primaryText },
  name: { fontSize: 16, fontWeight: '600', color: Colors.textPrimary },
  meta: { fontSize: 13, color: Colors.textSecondary, marginTop: 1 },
  iconBtn: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: Colors.primaryLight },
  homes: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: Spacing.sm + 4 },
  home: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: Colors.successLight,
    borderRadius: Radius.full,
    paddingHorizontal: 10,
    paddingVertical: 5,
    maxWidth: '100%',
  },
  homeText: { fontSize: 12, fontWeight: '600', color: Colors.successText, flexShrink: 1 },
  noHome: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 6,
    marginTop: Spacing.sm + 4,
    padding: Spacing.sm,
    borderRadius: Radius.md,
    backgroundColor: Colors.warningLight,
  },
  noHomeText: { flex: 1, fontSize: 12, color: Colors.warningText, lineHeight: 17 },
}))
