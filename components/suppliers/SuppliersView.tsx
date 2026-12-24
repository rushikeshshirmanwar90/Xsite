import { signalError, signalSuccess } from '@/components/auth/AuthUI'
import { useTabBarSpace } from '@/components/tabBarMetrics'
import { ConnectionPill, useOrderMaterial } from '@/components/suppliers/Connection'
import { FIND_SHOPS, ORDERS, supplierHref } from '@/constants/orderRoutes'
import { Colors, Radius, Shadow, Spacing, Type, themed } from '@/constants/theme'
import { getClientId } from '@/functions/clientId'
import { listOrders } from '@/functions/orders'
import {
  cancelSupplierInvite,
  inviteSupplier,
  listSuppliers,
  setSupplierPreference,
  type InviteOutcome,
  type Supplier,
  type SupplierInvite,
  type SupplierTotals,
} from '@/functions/suppliers'
import { fetchPayeesPage, loadAllPages } from '@/functions/payments'
import { formatPrice } from '@/functions/vendorStock'
import { owedList } from '@/utils/owed'
import { moneyText, type PayeeRow } from '@/utils/payments'
import { Ionicons } from '@expo/vector-icons'
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router'
import React, { useCallback, useMemo, useState } from 'react'
import { Alert, rawText, Text, TextInput, tr } from '@/i18n/native';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Linking,
  Modal,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  Share,
  StyleSheet,
  View,
} from 'react-native'
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context'

// Builder: the Vendors tab (Xsite-Vendor-Plan.md step 14), for owners and admins.
// Top to bottom: title and Invite · Find a shop · what the company owes ·
// material orders in progress · requests waiting for a shop, favourites, your
// shops, pending invites and blocked shops. Orders go only to connected shops:
// find a shop, send a request, and order once it accepts. Tapping a shop opens
// its page (connect, orders, payments); a long press gives the quick menu. An
// invited supplier is connected and a favourite once it joins Xsite.
// /vendors?invite=1 opens the invite sheet (from Find a shop).

type OrderCounts = { approval: number; open: number; onTheWay: number }

export default function SuppliersView() {
  const tabBarSpace = useTabBarSpace()
  const [orderCounts, setOrderCounts] = useState<OrderCounts | null>(null)
  const [clientId, setClientId] = useState<string | null>(null)
  const orderMaterial = useOrderMaterial(clientId)
  const [suppliers, setSuppliers] = useState<Supplier[] | null>(null)
  const [invites, setInvites] = useState<SupplierInvite[]>([])
  const [totals, setTotals] = useState<SupplierTotals | null>(null)
  // Vendors that are not shops on Xsite (a dealer, a local supplier): they have an account too
  const [others, setOthers] = useState<PayeeRow[]>([])
  const [othersFailed, setOthersFailed] = useState(false)
  const router = useRouter()
  const [error, setError] = useState<string | null>(null)
  const [refreshing, setRefreshing] = useState(false)
  const [inviting, setInviting] = useState(false)

  // /vendors?invite=1 (Find a shop → "Invite my supplier") opens the invite sheet
  const { invite } = useLocalSearchParams<{ invite?: string }>()
  const [lastInvite, setLastInvite] = useState<string | undefined>(undefined)
  if (invite !== lastInvite) {
    setLastInvite(invite)
    if (invite === '1') setInviting(true)
  }

  const load = useCallback(async () => {
    const id = clientId ?? (await getClientId())
    if (!id) {
      setError("Couldn't find your company. Please log in again.")
      return
    }
    setClientId(id)
    // Orders in progress, for the Material orders card (failures just hide the counts)
    Promise.all(
      (['approval', 'open', 'on_the_way'] as const).map((status) => listOrders({ clientId: id, status }).then((r) => (r.success ? r.data.total : 0)))
    )
      .then(([approval, open, onTheWay]) => setOrderCounts({ approval, open, onTheWay }))
      .catch(() => setOrderCounts(null))
    // Failures just hide this section: the shops above still work
    loadAllPages((page) => fetchPayeesPage({ clientId: id, type: 'vendor', sort: 'due', limit: 100, page }))
      .then((items) => {
        setOthers(items.filter((p) => !p.vendorId))
        setOthersFailed(false)
      })
      .catch(() => {
        setOthers([])
        setOthersFailed(true)
      })
    const res = await listSuppliers(id)
    if (res.success) {
      setSuppliers(res.data.suppliers)
      setInvites(res.data.invites)
      setTotals(res.data.totals ?? null)
      setError(null)
    } else {
      setError(res.error)
    }
  }, [clientId])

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

  const groups = useMemo(() => {
    const list = suppliers ?? []
    // Requests the shop hasn't accepted come first: they're what you're waiting on
    const waiting = (s: Supplier) => s.connection === 'requested' || s.connection === 'declined'
    return {
      waiting: list.filter((s) => !s.blocked && waiting(s)),
      favourites: list.filter((s) => s.isFavourite && !s.blocked && !waiting(s)),
      past: list.filter((s) => !s.isFavourite && !s.blocked && !waiting(s)),
      blocked: list.filter((s) => s.blocked),
    }
  }, [suppliers])

  const change = async (s: Supplier, update: { isFavourite?: boolean; blocked?: boolean }) => {
    if (!clientId) return
    // Show it at once; put it back if the save fails
    const before = suppliers
    setSuppliers((list) =>
      list?.map((x) =>
        x.vendorId === s.vendorId
          ? { ...x, ...update, ...(update.blocked ? { isFavourite: false } : {}) }
          : x
      ) ?? list
    )
    const res = await setSupplierPreference(clientId, s.vendorId, update)
    if (!res.success) {
      setSuppliers(before)
      signalError(res.error)
    } else if (update.blocked !== undefined) {
      signalSuccess(res.message)
    }
  }

  const openMenu = (s: Supplier) => {
    Alert.alert(s.shopName, s.ownerName ? `Owner: ${s.ownerName}` : undefined, [
      ...(s.phone ? [{ text: `Call ${s.phone}`, onPress: () => Linking.openURL(`tel:${s.phone}`) }] : []),
      s.blocked
        ? { text: 'Unblock', onPress: () => change(s, { blocked: false }) }
        : {
            text: 'Block this shop',
            style: 'destructive' as const,
            onPress: () =>
              Alert.alert(
                `Block ${s.shopName}?`,
                "You won't see this shop when ordering, and can't order from it. You can unblock it any time from here.",
                [
                  { text: 'Cancel', style: 'cancel' },
                  { text: 'Block', style: 'destructive', onPress: () => change(s, { blocked: true }) },
                ]
              ),
          },
      { text: 'Close', style: 'cancel' },
    ])
  }

  const cancelInvite = (invite: SupplierInvite) => {
    if (!clientId) return
    Alert.alert(`Cancel the invite to ${invite.name}?`, "If they join later, they won't be added to your favourites.", [
      { text: 'Keep', style: 'cancel' },
      {
        text: 'Cancel invite',
        style: 'destructive',
        onPress: async () => {
          const res = await cancelSupplierInvite(clientId, invite._id)
          if (res.success) setInvites((list) => list.filter((i) => i._id !== invite._id))
          else signalError(res.error)
        },
      },
    ])
  }

  // What the card shows is what its page lists: shops and vendors not on Xsite
  const owed = owedList(suppliers ?? [], others)

  const empty = suppliers !== null && suppliers.length === 0 && invites.length === 0 && others.length === 0

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'left', 'right']}>
      <ScrollView
        contentContainerStyle={[styles.content, { paddingBottom: tabBarSpace + Spacing.md }]}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={Colors.primary} colors={[Colors.primary]} />}
      >
        <View style={styles.titleRow}>
          <View style={styles.titleText}>
            <Text style={styles.screenTitle} accessibilityRole="header">
              Vendors
            </Text>
            <Text style={styles.screenSubtitle}>Shops you buy from, what you owe, and orders</Text>
          </View>
          <Pressable
            onPress={() => setInviting(true)}
            disabled={!clientId}
            style={({ pressed }) => [styles.invitePill, pressed && styles.invitePillPressed]}
            accessibilityRole="button"
            accessibilityLabel={tr("Invite a supplier")}
            accessibilityHint={tr("Ask a supplier you already buy from to join Xsite")}
            hitSlop={6}
          >
            <Ionicons name="person-add" size={16} color={Colors.primaryText} />
            <Text style={styles.invitePillText}>Invite</Text>
          </Pressable>
        </View>

        {/* The way to a new shop: search, then send a request */}
        <Pressable
          onPress={() => router.push(FIND_SHOPS)}
          style={({ pressed }) => [styles.findBar, pressed && styles.pressed]}
          accessibilityRole="search"
          accessibilityLabel={tr("Find a shop by name or area")}
          accessibilityHint={tr("Search shops on Xsite and send them a request")}
        >
          <Ionicons name="search" size={20} color={Colors.textSecondary} />
          <Text style={styles.findText}>Find a shop by name or area</Text>
          <Ionicons name="chevron-forward" size={18} color={Colors.textTertiary} />
        </Pressable>

        {/* The two things done most here, side by side under the search:
            order something new, and see everything already ordered */}
        <View style={styles.actionRow}>
          <Pressable
            onPress={() => orderMaterial.open()}
            style={({ pressed }) => [styles.actionTile, styles.orderTile, pressed && styles.orderTilePressed]}
            accessibilityRole="button"
            accessibilityLabel={tr("Order material")}
            accessibilityHint={tr("Choose a site, compare prices from your shops and order")}
          >
            <View style={styles.tileTop}>
              <View style={[styles.tileIcon, styles.orderTileIcon]}>
                <Ionicons name="cart" size={22} color={Colors.primary} />
              </View>
              <Ionicons name="arrow-forward" size={18} color={Colors.onPrimary} />
            </View>
            <Text style={[styles.tileTitle, styles.orderTileTitle]}>Order material</Text>
            <Text style={[styles.tileSub, styles.orderTileSub]} numberOfLines={2}>
              Compare prices and order
            </Text>
          </Pressable>

          <Pressable
            onPress={() => router.push(ORDERS)}
            style={({ pressed }) => [styles.actionTile, styles.myOrdersTile, pressed && styles.myOrdersTilePressed]}
            accessibilityRole="button"
            accessibilityLabel={tr(`My orders${
              orderCounts ? `. ${orderCounts.approval} to approve, ${orderCounts.open} open, ${orderCounts.onTheWay} on the way` : ''
            }`)}
            accessibilityHint={tr("Every material order, to approve, track and receive")}
          >
            <View style={styles.tileTop}>
              <View style={[styles.tileIcon, styles.myOrdersIcon]}>
                <Ionicons name="receipt" size={22} color={Colors.primaryText} />
              </View>
              {!!orderCounts && orderCounts.approval + orderCounts.open + orderCounts.onTheWay > 0 ? (
                <View style={[styles.tileBadge, orderCounts.approval > 0 && styles.tileBadgeWarn]}>
                  <Text style={[styles.tileBadgeText, orderCounts.approval > 0 && styles.tileBadgeTextWarn]}>
                    {orderCounts.approval + orderCounts.open + orderCounts.onTheWay}
                  </Text>
                </View>
              ) : (
                <Ionicons name="chevron-forward" size={18} color={Colors.textTertiary} />
              )}
            </View>
            <Text style={styles.tileTitle}>My orders</Text>
            <Text style={styles.tileSub} numberOfLines={2}>
              {!orderCounts || orderCounts.approval + orderCounts.open + orderCounts.onTheWay === 0
                ? 'All ordered material'
                : [
                    orderCounts.approval > 0 ? `${orderCounts.approval} to approve` : null,
                    orderCounts.open > 0 ? `${orderCounts.open} open` : null,
                    orderCounts.onTheWay > 0 ? `${orderCounts.onTheWay} on the way` : null,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
            </Text>
          </Pressable>
        </View>

        {!!totals && (!!suppliers?.length || others.length > 0) && (
          <Pressable
            onPress={() => router.push('/you-owe' as never)}
            style={({ pressed }) => [styles.owedCard, pressed && styles.pressed]}
            accessibilityRole="button"
            accessibilityLabel={tr(owed.total > 0 ? `You owe ${moneyText(owed.total)}` : 'All vendors paid')}
            accessibilityHint={tr("Shows whom you owe, and how much")}
          >
            <View style={[styles.owedIcon, owed.total > 0 ? styles.owedIconDue : styles.owedIconClear]}>
              <Ionicons name={owed.total > 0 ? 'wallet-outline' : 'checkmark-done'} size={22} color={owed.total > 0 ? Colors.errorText : Colors.successText} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.owedLabel}>{owed.total > 0 ? 'You owe' : 'All vendors paid'}</Text>
              {owed.total > 0 ? (
                <>
                  <Text style={styles.owedAmount}>{moneyText(owed.total)}</Text>
                  <Text style={styles.meta}>
                    to {owed.rows.length} vendor{owed.rows.length === 1 ? '' : 's'} · tap to see who
                  </Text>
                </>
              ) : (
                <Text style={styles.meta}>Nothing owed for material received</Text>
              )}
              {othersFailed && <Text style={styles.meta}>Some vendors could not be loaded. Pull down to try again.</Text>}
            </View>
            <Ionicons name="chevron-forward" size={20} color={Colors.textTertiary} />
          </Pressable>
        )}

        {suppliers === null && !error && <ActivityIndicator style={{ marginTop: Spacing.xl }} color={Colors.primary} />}

        {!!error && (
          <View style={styles.empty}>
            <Ionicons name="cloud-offline-outline" size={40} color={Colors.textTertiary} />
            <Text style={styles.emptyTitle}>{error}</Text>
            <Pressable style={styles.retry} onPress={load} accessibilityRole="button">
              <Text style={styles.retryText}>Try again</Text>
            </Pressable>
          </View>
        )}

        {empty && !error && (
          <View style={styles.empty}>
            <Ionicons name="storefront-outline" size={44} color={Colors.textTertiary} />
            <Text style={styles.emptyTitle}>No vendors yet</Text>
            <Text style={styles.emptyText}>
              Find the shops you buy from and send them a request. Once a shop accepts, you can order material from it.
              Not on Xsite yet? Invite them.
            </Text>
            <Pressable
              onPress={() => router.push(FIND_SHOPS)}
              style={({ pressed }) => [styles.inviteButton, pressed && styles.invitePressed]}
              accessibilityRole="button"
            >
              <Ionicons name="search" size={20} color={Colors.onPrimary} />
              <Text style={styles.inviteText}>Find a shop</Text>
            </Pressable>
            <Pressable
              onPress={() => setInviting(true)}
              disabled={!clientId}
              style={({ pressed }) => [styles.outlineButton, pressed && styles.pressed]}
              accessibilityRole="button"
            >
              <Ionicons name="person-add-outline" size={20} color={Colors.primaryText} />
              <Text style={styles.outlineText}>Invite my supplier</Text>
            </Pressable>
          </View>
        )}

        <Group
          title="Connection pending"
          hint="Orders open once the shop accepts your request"
          items={groups.waiting}
          onStar={change}
          onMenu={openMenu}
          onOpen={(s) => router.push(supplierHref(s.vendorId))}
        />
        <Group title="Favourites" items={groups.favourites} onStar={change} onMenu={openMenu} onOpen={(s) => router.push(supplierHref(s.vendorId))} />
        <Group title="Your shops" items={groups.past} onStar={change} onMenu={openMenu} onOpen={(s) => router.push(supplierHref(s.vendorId))} />

        {others.length > 0 && (
          <View style={styles.section}>
            <Text style={styles.heading} accessibilityRole="header">Other vendors</Text>
            <Text style={styles.groupHint}>Not on Xsite. Their bills and payments are kept here.</Text>
            <View style={styles.card}>
              {others.map((p, index) => (
                <Pressable
                  key={p.id}
                  onPress={() => router.push(`/payee/${p.id}` as never)}
                  style={({ pressed }) => [styles.row, index < others.length - 1 && styles.rowDivider, pressed && styles.pressed]}
                  accessibilityRole="button"
                  accessibilityLabel={tr(`${p.name}${p.balance.due > 0 ? `, ${moneyText(p.balance.due)} to pay` : ''}`)}
                  accessibilityHint={tr("Opens the account")}
                >
                  <View style={styles.avatar}>
                    <Ionicons name="person-outline" size={18} color={Colors.primaryText} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.name} numberOfLines={1}>{rawText(p.name)}</Text>
                    {!!p.phone && <Text style={styles.meta} numberOfLines={1}>{p.phone}</Text>}
                  </View>
                  {p.balance.due > 0 && (
                    <View style={styles.duePill}>
                      <Text style={styles.duePillText}>{moneyText(p.balance.due)}</Text>
                    </View>
                  )}
                </Pressable>
              ))}
            </View>
          </View>
        )}

        {invites.length > 0 && (
          <View style={styles.section}>
            <Text style={styles.heading} accessibilityRole="header">Invited, not joined yet</Text>
            <View style={styles.card}>
              {invites.map((i, index) => (
                <View key={i._id} style={[styles.row, index < invites.length - 1 && styles.rowDivider]}>
                  <Ionicons name="hourglass-outline" size={20} color={Colors.textTertiary} />
                  <View style={{ flex: 1 }}>
                    <Text style={styles.name} numberOfLines={1}>{rawText(i.name)}</Text>
                    <Text style={styles.meta} numberOfLines={1}>
                      {[i.phone, i.email].filter(Boolean).join(' · ')} · invited {new Date(i.createdAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}
                    </Text>
                  </View>
                  <Pressable onPress={() => cancelInvite(i)} hitSlop={8} accessibilityRole="button" accessibilityLabel={tr(`Cancel the invite to ${i.name}`)}>
                    <Ionicons name="close-circle-outline" size={24} color={Colors.textTertiary} />
                  </Pressable>
                </View>
              ))}
            </View>
          </View>
        )}

        <Group title="Blocked" items={groups.blocked} onStar={change} onMenu={openMenu} onOpen={(s) => router.push(supplierHref(s.vendorId))} />
      </ScrollView>

      {inviting && !!clientId && (
        <InviteSheet
          clientId={clientId}
          onClose={() => setInviting(false)}
          onDone={() => {
            setInviting(false)
            load()
          }}
        />
      )}
      {orderMaterial.picker}
    </SafeAreaView>
  )
}

function Group({
  title,
  hint,
  items,
  onStar,
  onMenu,
  onOpen,
}: {
  title: string
  hint?: string
  items: Supplier[]
  onStar: (s: Supplier, change: { isFavourite: boolean }) => void
  onMenu: (s: Supplier) => void
  onOpen: (s: Supplier) => void
}) {
  if (items.length === 0) return null
  return (
    <View style={styles.section}>
      <Text style={styles.heading} accessibilityRole="header">{title}</Text>
      {!!hint && <Text style={styles.groupHint}>{hint}</Text>}
      <View style={styles.card}>
        {items.map((s, index) => (
          <SupplierRow key={s.vendorId} supplier={s} last={index === items.length - 1} onStar={onStar} onMenu={onMenu} onOpen={onOpen} />
        ))}
      </View>
    </View>
  )
}

function SupplierRow({
  supplier: s,
  last,
  onStar,
  onMenu,
  onOpen,
}: {
  supplier: Supplier
  last: boolean
  onStar: (s: Supplier, change: { isFavourite: boolean }) => void
  onMenu: (s: Supplier) => void
  onOpen: (s: Supplier) => void
}) {
  const details = [
    s.city,
    s.orderCount ? `${s.orderCount} order${s.orderCount === 1 ? '' : 's'}` : null,
    s.ratingCount ? `★ ${s.ratingAvg.toFixed(1)}` : null,
  ].filter(Boolean)
  const terms = [
    s.minOrderValue ? `Min. order ${formatPrice(s.minOrderValue)}` : null,
    s.deliveryCharge ? `Delivery ${formatPrice(s.deliveryCharge)}` : s.available ? 'Free delivery' : null,
  ].filter(Boolean)

  return (
    <Pressable
      onPress={() => onOpen(s)}
      onLongPress={() => onMenu(s)}
      style={({ pressed }) => [styles.row, !last && styles.rowDivider, pressed && styles.pressed]}
      accessibilityRole="button"
      accessibilityLabel={tr(`${s.shopName}${s.due > 0 ? `, ${formatPrice(s.due)} to pay` : ''}${s.available ? '' : ', not taking orders right now'}${s.connection === 'requested' ? ', request sent' : s.connection === 'declined' ? ', request not accepted' : s.connection === 'none' ? ', not connected' : ''}`)}
      accessibilityHint={tr("Opens orders and payments. Long press to call or block")}
    >
      <View style={[styles.avatar, !s.available && styles.avatarMuted]}>
        <Ionicons name="storefront" size={18} color={s.available ? Colors.primaryText : Colors.textTertiary} />
      </View>
      <View style={{ flex: 1 }}>
        <View style={styles.nameRow}>
          <Text style={[styles.name, { flexShrink: 1 }]} numberOfLines={1}>{rawText(s.shopName)}</Text>
          <View style={styles.badge}><Text style={styles.badgeText}>On Xsite</Text></View>
        </View>
        {!!details.length && <Text style={styles.meta} numberOfLines={1}>{details.join(' · ')}</Text>}
        {!s.blocked && s.connection !== 'connected' && (
          <View style={styles.rowPill}>
            <ConnectionPill connection={s.connection} showNone />
          </View>
        )}
        {!s.blocked && !s.available ? (
          <Text style={[styles.meta, { color: Colors.warningText }]}>Not taking orders right now</Text>
        ) : (
          !!terms.length && <Text style={styles.meta} numberOfLines={1}>{terms.join(' · ')}</Text>
        )}
      </View>
      {s.due > 0 && (
        <View style={styles.duePill}>
          <Text style={styles.duePillText}>{formatPrice(s.due)}</Text>
        </View>
      )}
      {!s.blocked && (
        <Pressable
          onPress={() => onStar(s, { isFavourite: !s.isFavourite })}
          hitSlop={10}
          style={styles.star}
          accessibilityRole="button"
          accessibilityState={{ selected: s.isFavourite }}
          accessibilityLabel={tr(s.isFavourite ? `Remove ${s.shopName} from favourites` : `Add ${s.shopName} to favourites`)}
        >
          <Ionicons name={s.isFavourite ? 'star' : 'star-outline'} size={24} color={s.isFavourite ? Colors.warning : Colors.textTertiary} />
        </Pressable>
      )}
    </Pressable>
  )
}

/** Name + mobile and/or email. After saving, offers WhatsApp / SMS / other apps. */
function InviteSheet({ clientId, onClose, onDone }: { clientId: string; onClose: () => void; onDone: () => void }) {
  const insets = useSafeAreaInsets()
  const [name, setName] = useState('')
  const [phone, setPhone] = useState('')
  const [email, setEmail] = useState('')
  const [errors, setErrors] = useState<Partial<Record<'name' | 'phone' | 'email', string>>>({})
  const [saving, setSaving] = useState(false)
  const [outcome, setOutcome] = useState<InviteOutcome | null>(null)

  const submit = async () => {
    setSaving(true)
    const res = await inviteSupplier(clientId, { name: name.trim(), phone: phone.trim() || undefined, email: email.trim() || undefined })
    setSaving(false)
    if (!res.success) {
      if (res.field === 'name' || res.field === 'phone' || res.field === 'email') setErrors({ [res.field]: res.error })
      signalError(res.error)
      return
    }
    // Already on Xsite: a request was sent instead (or they're already connected)
    if (res.data.kind === 'linked' || res.data.kind === 'connected') {
      signalSuccess(res.message)
      onDone()
      return
    }
    setOutcome(res.data)
  }

  const digits = phone.replace(/\D/g, '').slice(-10)
  const shareWhatsApp = async (text: string) => {
    const url = `whatsapp://send?${digits.length === 10 ? `phone=91${digits}&` : ''}text=${encodeURIComponent(text)}`
    try {
      await Linking.openURL(url)
    } catch {
      Share.share({ message: text })
    }
  }
  const shareSms = (text: string) => {
    const sep = Platform.OS === 'ios' ? '&' : '?'
    Linking.openURL(`sms:${digits}${sep}body=${encodeURIComponent(text)}`).catch(() => Share.share({ message: text }))
  }

  return (
    <Modal visible transparent animationType="slide" onRequestClose={outcome ? onDone : onClose} statusBarTranslucent>
      <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <Pressable style={styles.scrim} onPress={outcome ? onDone : onClose} accessibilityLabel={tr("Close")} accessibilityRole="button" />
        <View style={[styles.sheet, { paddingBottom: insets.bottom + Spacing.md }]}>
          <View style={styles.handle} />
          {outcome ? (
            <>
              <Ionicons name="checkmark-circle" size={44} color={Colors.successText} style={{ alignSelf: 'center' }} />
              <Text style={[styles.sheetTitle, { textAlign: 'center' }]}>
                {outcome.kind === 'already_invited' ? 'Already invited' : 'Invite saved'}
              </Text>
              <Text style={[styles.sheetSubtitle, { textAlign: 'center' }]}>
                {outcome.emailSent
                  ? `We emailed ${name.trim()}. Send it on WhatsApp too, so they see it sooner.`
                  : `Send it to ${name.trim()} on WhatsApp or SMS. They're added to your favourites once they join.`}
              </Text>
              <Pressable style={({ pressed }) => [styles.whatsapp, pressed && styles.pressed]} onPress={() => shareWhatsApp(outcome.shareText)} accessibilityRole="button">
                <Ionicons name="logo-whatsapp" size={20} color="#fff" />
                <Text style={styles.whatsappText}>Send on WhatsApp</Text>
              </Pressable>
              <View style={styles.shareRow}>
                <Pressable style={({ pressed }) => [styles.secondary, pressed && styles.pressed]} onPress={() => shareSms(outcome.shareText)} accessibilityRole="button">
                  <Ionicons name="chatbubble-outline" size={18} color={Colors.primaryText} />
                  <Text style={styles.secondaryText}>SMS</Text>
                </Pressable>
                <Pressable style={({ pressed }) => [styles.secondary, pressed && styles.pressed]} onPress={() => Share.share({ message: outcome.shareText })} accessibilityRole="button">
                  <Ionicons name="share-outline" size={18} color={Colors.primaryText} />
                  <Text style={styles.secondaryText}>Other apps</Text>
                </Pressable>
              </View>
              <Pressable style={styles.done} onPress={onDone} accessibilityRole="button">
                <Text style={styles.doneText}>Done</Text>
              </Pressable>
            </>
          ) : (
            <>
              <Text style={styles.sheetTitle}>Invite my supplier</Text>
              <Text style={styles.sheetSubtitle}>
                A shop you already buy from. They get an invite to join Xsite free, and show up in your favourites once they do.
              </Text>
              <Field label="Shop or owner name" value={name} error={errors.name} onChange={(t) => { setName(t); setErrors({}) }} placeholder="Gupta Hardware" autoCapitalize="words" />
              <Field label="Mobile number" value={phone} error={errors.phone} onChange={(t) => { setPhone(t); setErrors({}) }} placeholder="98XXXXXXXX" keyboardType="phone-pad" />
              <Field label="Email (optional)" value={email} error={errors.email} onChange={(t) => { setEmail(t); setErrors({}) }} placeholder="shop@example.com" keyboardType="email-address" autoCapitalize="none" />
              <Pressable
                onPress={submit}
                disabled={saving}
                style={({ pressed }) => [styles.save, pressed && styles.savePressed, saving && styles.saveDisabled]}
                accessibilityRole="button"
              >
                {saving ? <ActivityIndicator color={Colors.onPrimary} /> : <Text style={styles.saveText}>Send invite</Text>}
              </Pressable>
            </>
          )}
        </View>
      </KeyboardAvoidingView>
    </Modal>
  )
}

function Field({
  label,
  value,
  error,
  onChange,
  ...input
}: {
  label: string
  value: string
  error?: string
  onChange: (t: string) => void
} & Pick<React.ComponentProps<typeof TextInput>, 'placeholder' | 'keyboardType' | 'autoCapitalize'>) {
  return (
    <View>
      <Text style={styles.label}>{label}</Text>
      <TextInput
        style={[styles.input, !!error && styles.inputError]}
        value={value}
        onChangeText={onChange}
        placeholderTextColor={Colors.textTertiary}
        accessibilityLabel={tr(label)}
        {...input}
      />
      {!!error && <Text style={styles.error}>{error}</Text>}
    </View>
  )
}

const styles = themed(() =>
  StyleSheet.create({
    safe: { flex: 1, backgroundColor: Colors.background },
    content: { padding: Spacing.md, paddingTop: Spacing.xs, paddingBottom: Spacing.xl * 2 },
    inviteButton: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: Spacing.xs,
      minHeight: 50,
      alignSelf: 'stretch',
      marginTop: Spacing.xs,
      borderRadius: Radius.lg,
      backgroundColor: Colors.primary,
    },
    // Order material + My orders: two equal tiles, same height, same padding
    actionRow: { flexDirection: 'row', gap: Spacing.sm, marginBottom: Spacing.md },
    actionTile: {
      flex: 1,
      minHeight: 116,
      padding: Spacing.md - 2,
      borderRadius: Radius.xl,
      gap: 2,
    },
    tileTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: Spacing.xs },
    tileIcon: { width: 44, height: 44, borderRadius: Radius.md, alignItems: 'center', justifyContent: 'center' },
    tileTitle: { ...Type.headline, color: Colors.textPrimary },
    tileSub: { ...Type.footnote, color: Colors.textSecondary },
    orderTile: { backgroundColor: Colors.primary, ...Shadow.md },
    orderTilePressed: { backgroundColor: Colors.primaryDark },
    orderTileIcon: { backgroundColor: Colors.onPrimary },
    orderTileTitle: { color: Colors.onPrimary },
    orderTileSub: { color: Colors.onPrimary, opacity: 0.85 },
    myOrdersTile: { backgroundColor: Colors.surface, borderWidth: 1, borderColor: Colors.border, ...Shadow.sm },
    myOrdersTilePressed: { backgroundColor: Colors.fill },
    myOrdersIcon: { backgroundColor: Colors.primaryLight },
    tileBadge: {
      minWidth: 26,
      height: 26,
      paddingHorizontal: 7,
      borderRadius: 13,
      backgroundColor: Colors.primaryLight,
      alignItems: 'center',
      justifyContent: 'center',
    },
    tileBadgeWarn: { backgroundColor: Colors.warningLight },
    tileBadgeText: { ...Type.footnote, fontWeight: '700', color: Colors.primaryText, fontVariant: ['tabular-nums'] },
    tileBadgeTextWarn: { color: Colors.warningText },
    findBar: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Spacing.xs,
      minHeight: 48,
      paddingHorizontal: Spacing.sm,
      marginBottom: Spacing.sm,
      borderRadius: Radius.lg,
      backgroundColor: Colors.surface,
      borderWidth: 1,
      borderColor: Colors.border,
    },
    findText: { ...Type.callout, color: Colors.textTertiary, flex: 1 },
    groupHint: { ...Type.footnote, color: Colors.textSecondary, marginTop: -Spacing.xxs, marginBottom: Spacing.xs },
    rowPill: { marginTop: 3 },
    outlineButton: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: Spacing.xs,
      minHeight: 50,
      alignSelf: 'stretch',
      borderRadius: Radius.lg,
      borderWidth: 1,
      borderColor: Colors.border,
      backgroundColor: Colors.surface,
    },
    outlineText: { ...Type.callout, fontWeight: '700', color: Colors.primaryText },
    // Tab header: same title size and pill button as the vendor Stock and Orders tabs
    titleRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm, marginTop: Spacing.xs, marginBottom: Spacing.md },
    titleText: { flex: 1, gap: 2 },
    screenTitle: { ...Type.largeTitle, color: Colors.textPrimary },
    screenSubtitle: { ...Type.subhead, color: Colors.textSecondary },
    invitePill: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Spacing.xxs,
      minHeight: 44,
      paddingLeft: Spacing.sm,
      paddingRight: Spacing.md - Spacing.xxs,
      borderRadius: Radius.full,
      backgroundColor: Colors.primaryLight,
      borderWidth: 1,
      borderColor: Colors.primaryBorder,
    },
    invitePillText: { ...Type.subhead, fontWeight: '700', color: Colors.primaryText },
    invitePressed: { backgroundColor: Colors.primaryDark },
    invitePillPressed: { backgroundColor: Colors.fill },
    inviteText: { ...Type.headline, color: Colors.onPrimary },
    section: { marginTop: Spacing.lg },
    heading: {
      ...Type.footnote,
      fontWeight: '700',
      color: Colors.textSecondary,
      textTransform: 'uppercase',
      letterSpacing: 0.5,
      marginBottom: Spacing.xs + 2,
      marginLeft: Spacing.xxs,
    },
    card: { backgroundColor: Colors.surface, borderRadius: Radius.xl, borderWidth: 1, borderColor: Colors.border },
    row: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm, paddingHorizontal: Spacing.md, paddingVertical: Spacing.sm, minHeight: 60 },
    rowDivider: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: Colors.separator },
    pressed: { opacity: 0.7 },
    avatar: { width: 38, height: 38, borderRadius: 19, backgroundColor: Colors.primaryLight, alignItems: 'center', justifyContent: 'center' },
    avatarMuted: { backgroundColor: Colors.fill },
    name: { ...Type.headline, color: Colors.textPrimary },
    meta: { ...Type.footnote, color: Colors.textSecondary, marginTop: 2 },
    star: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
    duePill: { backgroundColor: Colors.errorLight, borderRadius: Radius.full, paddingHorizontal: Spacing.sm, paddingVertical: Spacing.xxs },
    duePillText: { ...Type.caption1, fontWeight: '700', color: Colors.errorText },
    owedCard: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Spacing.sm,
      backgroundColor: Colors.surface,
      borderRadius: Radius.xl,
      borderWidth: 1,
      borderColor: Colors.border,
      padding: Spacing.md,
      marginBottom: Spacing.sm,
    },
    owedIcon: { width: 44, height: 44, borderRadius: Radius.md, alignItems: 'center', justifyContent: 'center' },
    owedIconDue: { backgroundColor: Colors.errorLight },
    owedIconClear: { backgroundColor: Colors.successLight },
    owedLabel: { ...Type.footnote, fontWeight: '700', color: Colors.textSecondary, textTransform: 'uppercase', letterSpacing: 0.5 },
    owedAmount: { ...Type.title1, color: Colors.errorText },
    nameRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
    badge: { borderRadius: 6, borderWidth: 1, borderColor: Colors.border, paddingHorizontal: 6, paddingVertical: 1 },
    badgeText: { fontSize: 10, fontWeight: '700', color: Colors.textSecondary },
    empty: { alignItems: 'center', paddingHorizontal: Spacing.lg, marginTop: Spacing.xl, gap: Spacing.sm },
    emptyTitle: { ...Type.headline, color: Colors.textPrimary, textAlign: 'center' },
    emptyText: { ...Type.subhead, color: Colors.textSecondary, textAlign: 'center' },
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
      gap: Spacing.xs,
    },
    handle: { alignSelf: 'center', width: 40, height: 5, borderRadius: 3, backgroundColor: Colors.fillStrong, marginBottom: Spacing.xs },
    sheetTitle: { ...Type.title3, color: Colors.textPrimary },
    sheetSubtitle: { ...Type.subhead, color: Colors.textSecondary },
    label: { ...Type.footnote, fontWeight: '600', color: Colors.textSecondary, marginTop: Spacing.sm, marginBottom: Spacing.xxs },
    input: {
      ...Type.body,
      color: Colors.textPrimary,
      borderWidth: 1.5,
      borderColor: Colors.border,
      borderRadius: Radius.lg,
      paddingHorizontal: Spacing.md,
      minHeight: 48,
      backgroundColor: Colors.surface,
    },
    inputError: { borderColor: Colors.error },
    error: { ...Type.footnote, color: Colors.errorText, marginTop: Spacing.xxs },
    save: { marginTop: Spacing.md, minHeight: 52, borderRadius: Radius.lg, backgroundColor: Colors.primary, alignItems: 'center', justifyContent: 'center' },
    savePressed: { backgroundColor: Colors.primaryDark },
    saveDisabled: { opacity: 0.7 },
    saveText: { ...Type.headline, color: Colors.onPrimary },
    // WhatsApp's own green, so the button is recognisable
    whatsapp: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: Spacing.xs, minHeight: 52, borderRadius: Radius.lg, backgroundColor: '#1FA855', marginTop: Spacing.sm },
    whatsappText: { ...Type.headline, color: '#fff' },
    shareRow: { flexDirection: 'row', gap: Spacing.sm },
    secondary: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: Spacing.xs, minHeight: 48, borderRadius: Radius.lg, backgroundColor: Colors.primaryLight },
    secondaryText: { ...Type.headline, color: Colors.primaryText },
    done: { minHeight: 48, alignItems: 'center', justifyContent: 'center' },
    doneText: { ...Type.headline, color: Colors.textSecondary },
  })
)
