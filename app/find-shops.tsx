import { Button } from '@/components/orders/OrderParts'
import { ConnectionPill, ConnectSheet, useConnect, useOrderFromShop } from '@/components/suppliers/Connection'
import VendorScreenHeader from '@/components/vendor/VendorScreenHeader'
import { SUPPLIERS, supplierHref } from '@/constants/orderRoutes'
import { Colors, Radius, Spacing, Type, themed } from '@/constants/theme'
import { useAuth } from '@/contexts/AuthContext'
import { getClientId } from '@/functions/clientId'
import { formatAddress, searchShops, type Connection, type FoundShop } from '@/functions/suppliers'
import { isStaff } from '@/hooks/useUser'
import { Ionicons } from '@expo/vector-icons'
import { useFocusEffect, useRouter, type Href } from 'expo-router'
import React, { useCallback, useEffect, useRef, useState } from 'react'
import { rawText, Text, TextInput, tr } from '@/i18n/native';
import { ActivityIndicator, FlatList, Keyboard, Pressable, StyleSheet, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'

// Builder: Find a shop (opened from the Vendors tab). Search live shops by name,
// owner, area, city or pin code; every result shows the full address so the
// right branch is easy to pick. Send a request, and order once the shop accepts.
// Owners and admins can send requests; staff can only look.

const MIN_QUERY = 2
const INVITE = { pathname: '/vendors', params: { invite: '1' } } as unknown as Href

export default function FindShopsScreen() {
  const router = useRouter()
  const { user } = useAuth()
  const canManage = !isStaff(user as never)
  const inputRef = useRef<React.ComponentRef<typeof TextInput>>(null)

  const [clientId, setClientId] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const [shops, setShops] = useState<FoundShop[] | null>(null)
  const [searching, setSearching] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [asking, setAsking] = useState<FoundShop | null>(null)
  const { busy, request, cancel } = useConnect(clientId)
  const order = useOrderFromShop(clientId)

  useEffect(() => {
    getClientId().then((id) => setClientId(id ?? null))
  }, [])

  // Back on this screen (e.g. after the shop accepted): search again for fresh statuses
  const [focusTick, setFocusTick] = useState(0)
  useFocusEffect(
    useCallback(() => {
      setFocusTick((t) => t + 1)
    }, [])
  )

  // Search as you type, a moment after the last key; the latest search wins
  const term = query.trim()
  const ready = !!clientId && term.length >= MIN_QUERY
  const latest = useRef(0)
  useEffect(() => {
    if (!ready || !clientId) return
    const ticket = ++latest.current
    const timer = setTimeout(async () => {
      setSearching(true)
      const res = await searchShops(clientId, term)
      if (ticket !== latest.current) return
      setSearching(false)
      if (res.success) {
        setShops(res.data.shops)
        setError(null)
      } else setError(res.error)
    }, 300)
    return () => clearTimeout(timer)
  }, [term, ready, clientId, focusTick])

  const setConnection = (vendorId: string, connection: Connection) =>
    setShops((list) => list?.map((s) => (s.vendorId === vendorId ? { ...s, connection, requestedAt: connection === 'requested' ? new Date().toISOString() : s.requestedAt } : s)) ?? null)

  const send = async (note: string) => {
    if (!asking) return
    const next = await request(asking.vendorId, note || undefined)
    if (next) {
      setConnection(asking.vendorId, next)
      setAsking(null)
    }
  }

  const takeBack = async (shop: FoundShop) => {
    const next = await cancel(shop.vendorId)
    if (next) setConnection(shop.vendorId, next)
  }

  const showResults = ready && shops !== null

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'left', 'right']}>
      <VendorScreenHeader title="Find a shop" fallback={SUPPLIERS} />

      <View style={styles.searchWrap}>
        <View style={styles.search}>
          <Ionicons name="search" size={20} color={Colors.textSecondary} />
          <TextInput
            ref={inputRef}
            value={query}
            onChangeText={setQuery}
            placeholder="Shop name, owner, area, city or pin code"
            placeholderTextColor={Colors.textTertiary}
            style={styles.searchInput}
            autoFocus
            autoCorrect={false}
            returnKeyType="search"
            onSubmitEditing={() => Keyboard.dismiss()}
            accessibilityLabel={tr("Search shops")}
          />
          {searching ? (
            <ActivityIndicator color={Colors.primary} />
          ) : (
            !!query && (
              <Pressable
                onPress={() => {
                  setQuery('')
                  setShops(null)
                  // the TextInput ref typing here has no focus(); the instance does
                  ;(inputRef.current as unknown as { focus?: () => void } | null)?.focus?.()
                }}
                hitSlop={10}
                accessibilityRole="button"
                accessibilityLabel={tr("Clear search")}
              >
                <Ionicons name="close-circle" size={20} color={Colors.textTertiary} />
              </Pressable>
            )
          )}
        </View>
      </View>

      {!showResults ? (
        <View style={styles.intro}>
          <View style={styles.introIcon}>
            <Ionicons name="storefront-outline" size={30} color={Colors.primaryText} />
          </View>
          <Text style={styles.introTitle}>Find the shops you buy from</Text>
          <Text style={styles.introText}>
            {term.length > 0 && term.length < MIN_QUERY ? 'Keep typing…' : 'Search by the shop’s name or where it is. The address shows under each shop.'}
          </Text>
          <View style={styles.flow}>
            <FlowStep icon="search" label="Find the shop" />
            <Ionicons name="chevron-forward" size={16} color={Colors.textTertiary} />
            <FlowStep icon="paper-plane-outline" label="Send request" />
            <Ionicons name="chevron-forward" size={16} color={Colors.textTertiary} />
            <FlowStep icon="cart-outline" label="Order once accepted" />
          </View>
        </View>
      ) : (
        <FlatList
          data={shops}
          keyExtractor={(s) => s.vendorId}
          contentContainerStyle={styles.list}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          ListHeaderComponent={
            error ? (
              <Text style={styles.error}>{error}</Text>
            ) : shops && shops.length > 0 ? (
              <Text style={styles.count}>
                {shops.length} shop{shops.length === 1 ? '' : 's'}
              </Text>
            ) : undefined
          }
          ListEmptyComponent={
            error ? undefined : (
              <View style={styles.empty}>
                <Ionicons name="search-outline" size={36} color={Colors.textTertiary} />
                <Text style={styles.emptyTitle}>No shops match “{term}”</Text>
                <Text style={styles.introText}>Try the shop’s area or pin code. If they aren’t on Xsite yet, invite them.</Text>
                {canManage && (
                  <View style={styles.emptyAction}>
                    <Button label="Invite my supplier" kind="secondary" icon="person-add-outline" onPress={() => router.replace(INVITE)} />
                  </View>
                )}
              </View>
            )
          }
          renderItem={({ item }) => (
            <ShopResult
              shop={item}
              canManage={canManage}
              busy={busy === item.vendorId}
              onOpen={() => router.push(supplierHref(item.vendorId))}
              onRequest={() => setAsking(item)}
              onCancel={() => takeBack(item)}
              onOrder={() => order.open(item.vendorId, item.shopName)}
            />
          )}
        />
      )}

      <ConnectSheet
        visible={!!asking}
        shopName={asking?.shopName ?? ''}
        address={asking ? formatAddress(asking.address) : undefined}
        busy={!!busy}
        onClose={() => setAsking(null)}
        onSend={send}
      />
      {order.picker}
    </SafeAreaView>
  )
}

function FlowStep({ icon, label }: { icon: keyof typeof Ionicons.glyphMap; label: string }) {
  return (
    <View style={styles.flowStep}>
      <Ionicons name={icon} size={18} color={Colors.primaryText} />
      <Text style={styles.flowText}>{label}</Text>
    </View>
  )
}

function ShopResult({
  shop: s,
  canManage,
  busy,
  onOpen,
  onRequest,
  onCancel,
  onOrder,
}: {
  shop: FoundShop
  canManage: boolean
  busy: boolean
  onOpen: () => void
  onRequest: () => void
  onCancel: () => void
  onOrder: () => void
}) {
  const address = formatAddress(s.address)
  const rating = s.ratingCount ? `★ ${s.ratingAvg.toFixed(1)} (${s.ratingCount})` : null
  return (
    <View style={styles.card}>
      <Pressable
        onPress={onOpen}
        style={({ pressed }) => [styles.cardBody, pressed && styles.pressed]}
        accessibilityRole="button"
        accessibilityLabel={tr(`${s.shopName}. ${address}. ${s.connection === 'connected' ? 'Connected' : s.connection === 'requested' ? 'Connection pending' : ''}`)}
        accessibilityHint={tr("Opens the shop")}
      >
        <View style={styles.cardTop}>
          <View style={styles.avatar}>
            <Ionicons name="storefront" size={20} color={Colors.primaryText} />
          </View>
          <View style={styles.flex}>
            <Text style={styles.shopName} numberOfLines={2}>
              {rawText(s.shopName)}
            </Text>
            {!!s.ownerName && <Text style={styles.meta}>{[s.ownerName, rating].filter(Boolean).join(' · ')}</Text>}
          </View>
          <ConnectionPill connection={s.connection} />
        </View>

        {!!address && (
          <View style={styles.addressRow}>
            <Ionicons name="location-outline" size={16} color={Colors.textSecondary} />
            <Text style={styles.address}>{rawText(address)}</Text>
          </View>
        )}

        {(s.categories.length > 0 || s.gstRegistered || s.isNew) && (
          <View style={styles.tags}>
            {s.gstRegistered && <Tag label="GST registered" icon="shield-checkmark-outline" />}
            {s.isNew && <Tag label="New on Xsite" icon="sparkles-outline" />}
            {s.categories.slice(0, 3).map((c) => (
              <Tag key={c} label={c} />
            ))}
            {s.categories.length > 3 && <Tag label={`+${s.categories.length - 3}`} />}
          </View>
        )}
      </Pressable>

      <View style={styles.cardFoot}>
        {s.connection === 'connected' ? (
          <Button label="Order material" icon="cart-outline" onPress={onOrder} />
        ) : s.connection === 'requested' ? (
          <View style={styles.waitRow}>
            <Text style={styles.waitText}>Connection pending · waiting for the shop to accept</Text>
            {canManage && (
              <Pressable onPress={onCancel} disabled={busy} hitSlop={8} accessibilityRole="button" style={styles.linkBtn}>
                {busy ? <ActivityIndicator color={Colors.primary} /> : <Text style={styles.linkText}>Take back</Text>}
              </Pressable>
            )}
          </View>
        ) : canManage ? (
          <Button
            label={s.connection === 'declined' ? 'Ask again' : 'Send request'}
            kind={s.connection === 'declined' ? 'secondary' : 'primary'}
            icon="paper-plane-outline"
            busy={busy}
            onPress={onRequest}
          />
        ) : (
          <Text style={styles.waitText}>Ask your owner or an admin to connect with this shop</Text>
        )}
      </View>
    </View>
  )
}

function Tag({ label, icon }: { label: string; icon?: keyof typeof Ionicons.glyphMap }) {
  return (
    <View style={styles.tag}>
      {!!icon && <Ionicons name={icon} size={12} color={Colors.textSecondary} />}
      <Text style={styles.tagText}>{label}</Text>
    </View>
  )
}

const styles = themed(() =>
  StyleSheet.create({
    safe: { flex: 1, backgroundColor: Colors.background },
    flex: { flex: 1 },
    pressed: { opacity: 0.7 },

    searchWrap: { paddingHorizontal: Spacing.md, paddingBottom: Spacing.sm },
    search: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Spacing.xs,
      minHeight: 48,
      paddingHorizontal: Spacing.sm,
      borderRadius: Radius.lg,
      backgroundColor: Colors.surface,
      borderWidth: 1,
      borderColor: Colors.border,
    },
    searchInput: { flex: 1, ...Type.callout, color: Colors.textPrimary, paddingVertical: Spacing.xs },

    intro: { alignItems: 'center', paddingHorizontal: Spacing.lg, paddingTop: Spacing.xl, gap: Spacing.xs },
    introIcon: {
      width: 64,
      height: 64,
      borderRadius: Radius.xl,
      backgroundColor: Colors.primaryLight,
      alignItems: 'center',
      justifyContent: 'center',
      marginBottom: Spacing.xs,
    },
    introTitle: { ...Type.title3, color: Colors.textPrimary, textAlign: 'center' },
    introText: { ...Type.subhead, color: Colors.textSecondary, textAlign: 'center' },
    flow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.xs, marginTop: Spacing.lg },
    flowStep: { alignItems: 'center', gap: 4, width: 84 },
    flowText: { ...Type.caption1, color: Colors.textSecondary, textAlign: 'center' },

    list: { paddingHorizontal: Spacing.md, paddingBottom: Spacing.xl, gap: Spacing.sm },
    count: { ...Type.footnote, fontWeight: '600', color: Colors.textSecondary, marginBottom: Spacing.xxs },
    error: { ...Type.subhead, color: Colors.errorText, marginBottom: Spacing.xs },

    card: {
      backgroundColor: Colors.surface,
      borderRadius: Radius.xl,
      borderWidth: 1,
      borderColor: Colors.border,
      overflow: 'hidden',
    },
    cardBody: { padding: Spacing.md, gap: Spacing.xs },
    cardTop: { flexDirection: 'row', alignItems: 'flex-start', gap: Spacing.sm },
    avatar: { width: 40, height: 40, borderRadius: Radius.md, backgroundColor: Colors.primaryLight, alignItems: 'center', justifyContent: 'center' },
    shopName: { ...Type.headline, color: Colors.textPrimary },
    meta: { ...Type.footnote, color: Colors.textSecondary, marginTop: 1 },
    addressRow: { flexDirection: 'row', alignItems: 'flex-start', gap: Spacing.xxs },
    address: { ...Type.subhead, color: Colors.textPrimary, flex: 1 },
    tags: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.xxs },
    tag: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 3,
      borderRadius: Radius.full,
      paddingHorizontal: Spacing.xs,
      paddingVertical: 2,
      backgroundColor: Colors.fill,
    },
    tagText: { ...Type.caption1, color: Colors.textSecondary },
    cardFoot: {
      paddingHorizontal: Spacing.md,
      paddingVertical: Spacing.sm,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: Colors.border,
    },
    waitRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', minHeight: 44, gap: Spacing.sm },
    waitText: { ...Type.subhead, color: Colors.textSecondary, flex: 1 },
    linkBtn: { minHeight: 44, minWidth: 80, alignItems: 'flex-end', justifyContent: 'center' },
    linkText: { ...Type.subhead, fontWeight: '700', color: Colors.primaryText },

    empty: { alignItems: 'center', paddingTop: Spacing.xl, paddingHorizontal: Spacing.lg, gap: Spacing.xs },
    emptyTitle: { ...Type.headline, color: Colors.textPrimary, textAlign: 'center' },
    emptyAction: { alignSelf: 'stretch', marginTop: Spacing.sm },
  })
)
