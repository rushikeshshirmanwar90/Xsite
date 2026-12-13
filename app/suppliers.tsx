import { signalError, signalSuccess } from '@/components/auth/AuthUI'
import VendorScreenHeader from '@/components/vendor/VendorScreenHeader'
import { Colors, Radius, Spacing, Type, themed } from '@/constants/theme'
import { getClientId } from '@/functions/clientId'
import {
  cancelSupplierInvite,
  inviteSupplier,
  listSuppliers,
  setSupplierPreference,
  type InviteOutcome,
  type Supplier,
  type SupplierInvite,
} from '@/functions/suppliers'
import { formatPrice } from '@/functions/vendorStock'
import { Ionicons } from '@expo/vector-icons'
import { useFocusEffect, type Href } from 'expo-router'
import React, { useCallback, useMemo, useState } from 'react'
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Linking,
  Modal,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native'
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context'

// Builder: My suppliers (Xsite-Vendor-Plan.md step 14), opened from Profile.
// Favourites, shops ordered from before, pending invites and blocked shops, plus
// "Invite my supplier". An invited supplier becomes a favourite once it goes live.

const PROFILE = '/profile' as Href

export default function SuppliersScreen() {
  const [clientId, setClientId] = useState<string | null>(null)
  const [suppliers, setSuppliers] = useState<Supplier[] | null>(null)
  const [invites, setInvites] = useState<SupplierInvite[]>([])
  const [error, setError] = useState<string | null>(null)
  const [refreshing, setRefreshing] = useState(false)
  const [inviting, setInviting] = useState(false)

  const load = useCallback(async () => {
    const id = clientId ?? (await getClientId())
    if (!id) {
      setError("Couldn't find your company. Please log in again.")
      return
    }
    setClientId(id)
    const res = await listSuppliers(id)
    if (res.success) {
      setSuppliers(res.data.suppliers)
      setInvites(res.data.invites)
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
    return {
      favourites: list.filter((s) => s.isFavourite && !s.blocked),
      past: list.filter((s) => !s.isFavourite && !s.blocked),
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

  const empty = suppliers !== null && suppliers.length === 0 && invites.length === 0

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'left', 'right']}>
      <VendorScreenHeader title="My suppliers" fallback={PROFILE} />
      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={Colors.primary} colors={[Colors.primary]} />}
      >
        <Pressable
          onPress={() => setInviting(true)}
          disabled={!clientId}
          style={({ pressed }) => [styles.inviteButton, pressed && styles.invitePressed]}
          accessibilityRole="button"
          accessibilityHint="Ask a supplier you already buy from to join Xsite"
        >
          <Ionicons name="person-add-outline" size={20} color={Colors.onPrimary} />
          <Text style={styles.inviteText}>Invite my supplier</Text>
        </Pressable>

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
            <Text style={styles.emptyTitle}>No suppliers yet</Text>
            <Text style={styles.emptyText}>
              Shops you order material from will show here, and you can star your favourites. Invite the suppliers you
              already buy from: once they join Xsite, they&apos;re added here.
            </Text>
          </View>
        )}

        <Group title="Favourites" items={groups.favourites} onStar={change} onMenu={openMenu} />
        <Group title="Ordered from before" items={groups.past} onStar={change} onMenu={openMenu} />

        {invites.length > 0 && (
          <View style={styles.section}>
            <Text style={styles.heading} accessibilityRole="header">Invited, not joined yet</Text>
            <View style={styles.card}>
              {invites.map((i, index) => (
                <View key={i._id} style={[styles.row, index < invites.length - 1 && styles.rowDivider]}>
                  <Ionicons name="hourglass-outline" size={20} color={Colors.textTertiary} />
                  <View style={{ flex: 1 }}>
                    <Text style={styles.name} numberOfLines={1}>{i.name}</Text>
                    <Text style={styles.meta} numberOfLines={1}>
                      {[i.phone, i.email].filter(Boolean).join(' · ')} · invited {new Date(i.createdAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })}
                    </Text>
                  </View>
                  <Pressable onPress={() => cancelInvite(i)} hitSlop={8} accessibilityRole="button" accessibilityLabel={`Cancel the invite to ${i.name}`}>
                    <Ionicons name="close-circle-outline" size={24} color={Colors.textTertiary} />
                  </Pressable>
                </View>
              ))}
            </View>
          </View>
        )}

        <Group title="Blocked" items={groups.blocked} onStar={change} onMenu={openMenu} />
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
    </SafeAreaView>
  )
}

function Group({
  title,
  items,
  onStar,
  onMenu,
}: {
  title: string
  items: Supplier[]
  onStar: (s: Supplier, change: { isFavourite: boolean }) => void
  onMenu: (s: Supplier) => void
}) {
  if (items.length === 0) return null
  return (
    <View style={styles.section}>
      <Text style={styles.heading} accessibilityRole="header">{title}</Text>
      <View style={styles.card}>
        {items.map((s, index) => (
          <SupplierRow key={s.vendorId} supplier={s} last={index === items.length - 1} onStar={onStar} onMenu={onMenu} />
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
}: {
  supplier: Supplier
  last: boolean
  onStar: (s: Supplier, change: { isFavourite: boolean }) => void
  onMenu: (s: Supplier) => void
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
      onPress={() => onMenu(s)}
      style={({ pressed }) => [styles.row, !last && styles.rowDivider, pressed && styles.pressed]}
      accessibilityRole="button"
      accessibilityLabel={`${s.shopName}${s.available ? '' : ', not taking orders right now'}`}
      accessibilityHint="Call or block"
    >
      <View style={[styles.avatar, !s.available && styles.avatarMuted]}>
        <Ionicons name="storefront" size={18} color={s.available ? Colors.primaryText : Colors.textTertiary} />
      </View>
      <View style={{ flex: 1 }}>
        <Text style={styles.name} numberOfLines={1}>{s.shopName}</Text>
        {!!details.length && <Text style={styles.meta} numberOfLines={1}>{details.join(' · ')}</Text>}
        {!s.blocked && !s.available ? (
          <Text style={[styles.meta, { color: Colors.warningText }]}>Not taking orders right now</Text>
        ) : (
          !!terms.length && <Text style={styles.meta} numberOfLines={1}>{terms.join(' · ')}</Text>
        )}
      </View>
      {!s.blocked && (
        <Pressable
          onPress={() => onStar(s, { isFavourite: !s.isFavourite })}
          hitSlop={10}
          style={styles.star}
          accessibilityRole="button"
          accessibilityState={{ selected: s.isFavourite }}
          accessibilityLabel={s.isFavourite ? `Remove ${s.shopName} from favourites` : `Add ${s.shopName} to favourites`}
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
    if (res.data.kind === 'linked') {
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
        <Pressable style={styles.scrim} onPress={outcome ? onDone : onClose} accessibilityLabel="Close" accessibilityRole="button" />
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
        accessibilityLabel={label}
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
      borderRadius: Radius.lg,
      backgroundColor: Colors.primary,
    },
    invitePressed: { backgroundColor: Colors.primaryDark },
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
