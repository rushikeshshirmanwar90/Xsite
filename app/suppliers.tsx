import { signalError, signalSuccess } from '@/components/auth/AuthUI'
import CustomTextInput from '@/components/common/CustomTextInput'
import BottomSheet from '@/components/vendor/BottomSheet'
import { Colors, Radius, Spacing, Type, themed } from '@/constants/theme'
import { getClientId } from '@/functions/clientId'
import {
  inviteSupplier,
  listSuppliers,
  updateSupplier,
  type SupplierInvite,
  type SupplierList,
  type SupplierRow,
} from '@/functions/vendorLinks'
import { formatRupees } from '@/functions/vendorStock'
import { Ionicons } from '@expo/vector-icons'
import { useFocusEffect, useRouter } from 'expo-router'
import React, { useCallback, useRef, useState } from 'react'
import {
  ActivityIndicator,
  Alert,
  Linking,
  Pressable,
  RefreshControl,
  SectionList,
  Share,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { toast } from 'sonner-native'

// Builder "My suppliers" (Xsite-Vendor-Plan.md step 14), opened from Profile:
// favourite shops, shops the company ordered from, blocked shops, and suppliers
// invited to join Xsite. The company owner can favourite, block and invite;
// staff see the list only (decision 12 Dec 2026). An invited supplier becomes a
// favourite once their shop goes live.

const DAY_MS = 24 * 60 * 60 * 1000
const MAX_SENDS = 3

type Item = { kind: 'supplier'; row: SupplierRow } | { kind: 'invite'; row: SupplierInvite }
type Section = { key: string; title: string; hint?: string; data: Item[] }

const canResend = (i: SupplierInvite) =>
  i.sendCount < MAX_SENDS && (i.sendCount === 0 || !i.lastSentAt || Date.now() - new Date(i.lastSentAt).getTime() >= DAY_MS)

const sentText = (i: SupplierInvite) => {
  if (i.sendCount === 0) return 'Not sent yet'
  const how = i.sentBy.sms && i.sentBy.email ? 'SMS and email' : i.sentBy.sms ? 'SMS' : i.sentBy.email ? 'email' : ''
  const when = i.lastSentAt ? new Date(i.lastSentAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }) : ''
  return ['Invited', how && `by ${how}`, when && `on ${when}`].filter(Boolean).join(' ')
}

export default function SuppliersScreen() {
  const router = useRouter()
  const [clientId, setClientId] = useState<string | null>(null)
  const [list, setList] = useState<SupplierList | null>(null)
  const [error, setError] = useState('')
  const [refreshing, setRefreshing] = useState(false)
  const [open, setOpen] = useState<SupplierRow | null>(null)
  const [inviting, setInviting] = useState(false)
  const [resending, setResending] = useState<string | null>(null)

  const load = useCallback(async () => {
    const id = await getClientId()
    if (!id) {
      setError("Couldn't find your company. Please log in again.")
      return
    }
    setClientId(id)
    const res = await listSuppliers(id)
    if (res.success) {
      setList(res.data)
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

  const replace = (row: SupplierRow) => {
    setList((l) => (l ? { ...l, suppliers: l.suppliers.map((s) => (s._id === row._id ? row : s)) } : l))
    setOpen((o) => (o && o._id === row._id ? row : o))
  }

  const toggleFavourite = async (s: SupplierRow) => {
    const next = !s.isFavourite
    replace({ ...s, isFavourite: next })
    const res = await updateSupplier(s._id, { isFavourite: next })
    if (!res.success) {
      replace(s)
      signalError(res.error)
      toast.error(res.error)
      return
    }
    signalSuccess()
    replace(res.data)
  }

  const resend = async (i: SupplierInvite) => {
    if (!clientId) return
    setResending(i._id)
    const res = await inviteSupplier({ clientId, name: i.name, ...(i.phone ? { phone: i.phone } : {}), ...(i.email ? { email: i.email } : {}) })
    setResending(null)
    if (!res.success) {
      signalError(res.error)
      toast.error(res.error)
      return
    }
    signalSuccess()
    toast.success(res.message || 'Invite sent')
    load()
  }

  const canManage = !!list?.canManage
  const suppliers = list?.suppliers ?? []
  const sections: Section[] = [
    {
      key: 'fav',
      title: 'Favourites',
      data: suppliers.filter((s) => s.isFavourite && !s.blocked).map((row) => ({ kind: 'supplier' as const, row })),
    },
    {
      key: 'past',
      title: 'Past suppliers',
      data: suppliers.filter((s) => !s.isFavourite && !s.blocked).map((row) => ({ kind: 'supplier' as const, row })),
    },
    {
      key: 'invites',
      title: 'Invited',
      hint: 'They become favourites once their shop is live on Xsite.',
      data: (list?.invites ?? []).map((row) => ({ kind: 'invite' as const, row })),
    },
    {
      key: 'blocked',
      title: 'Blocked',
      hint: "These shops can't receive your orders.",
      data: suppliers.filter((s) => s.blocked).map((row) => ({ kind: 'supplier' as const, row })),
    },
  ].filter((s) => s.data.length > 0)

  const header = (
    <View style={styles.intro}>
      <Text style={styles.title} accessibilityRole="header">
        My suppliers
      </Text>
      <Text style={styles.subtitle}>Shops you buy material from. Star the ones you order from most.</Text>
      {canManage && (
        <Pressable
          onPress={() => setInviting(true)}
          style={({ pressed }) => [styles.inviteButton, pressed && styles.pressed]}
          accessibilityRole="button"
          accessibilityHint="Send your supplier an invite to join Xsite"
        >
          <Ionicons name="person-add-outline" size={20} color={Colors.onPrimary} />
          <Text style={styles.inviteText}>Invite my supplier</Text>
        </Pressable>
      )}
      {list && !canManage && (
        <View style={styles.note}>
          <Ionicons name="information-circle-outline" size={18} color={Colors.textSecondary} />
          <Text style={styles.noteText}>Only the company owner can change suppliers or invite new ones.</Text>
        </View>
      )}
      {!!error && list && (
        <Text style={styles.inlineError} accessibilityLiveRegion="polite">
          {error}
        </Text>
      )}
    </View>
  )

  const empty = !list ? (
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
  ) : (
    <View style={styles.empty}>
      <View style={styles.emptyIcon}>
        <Ionicons name="storefront-outline" size={32} color={Colors.primaryText} />
      </View>
      <Text style={styles.emptyTitle}>No suppliers yet</Text>
      <Text style={styles.emptyText}>
        Shops you order from on Xsite show here.{canManage ? ' Invite the suppliers you already buy from so you can order from them here.' : ''}
      </Text>
    </View>
  )

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'left', 'right']}>
      <View style={styles.topBar}>
        <Pressable
          onPress={() => router.back()}
          style={({ pressed }) => [styles.backButton, pressed && styles.pressed]}
          accessibilityRole="button"
          accessibilityLabel="Back"
        >
          <Ionicons name="chevron-back" size={24} color={Colors.textPrimary} />
        </Pressable>
      </View>

      <SectionList
        sections={sections}
        keyExtractor={(item) => `${item.kind}:${item.row._id}`}
        ListHeaderComponent={header}
        ListEmptyComponent={empty}
        contentContainerStyle={styles.content}
        stickySectionHeadersEnabled={false}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={Colors.primary} />}
        renderSectionHeader={({ section }) => (
          <View style={styles.sectionHead}>
            <Text style={styles.sectionTitle} accessibilityRole="header">
              {section.title} · {section.data.length}
            </Text>
            {!!section.hint && <Text style={styles.sectionHint}>{section.hint}</Text>}
          </View>
        )}
        ItemSeparatorComponent={() => <View style={styles.gap} />}
        renderItem={({ item }) =>
          item.kind === 'supplier' ? (
            <SupplierCard supplier={item.row} canManage={canManage} onPress={() => setOpen(item.row)} onStar={() => toggleFavourite(item.row)} />
          ) : (
            <InviteCard invite={item.row} canManage={canManage} busy={resending === item.row._id} onResend={() => resend(item.row)} />
          )
        }
      />

      <SupplierSheet supplier={open} canManage={canManage} onClose={() => setOpen(null)} onSaved={replace} onStar={toggleFavourite} />
      {clientId && (
        <InviteSheet
          visible={inviting}
          clientId={clientId}
          smsEnabled={!!list?.smsEnabled}
          onClose={() => setInviting(false)}
          onDone={() => load()}
        />
      )}
    </SafeAreaView>
  )
}

function SupplierCard({
  supplier: s,
  canManage,
  onPress,
  onStar,
}: {
  supplier: SupplierRow
  canManage: boolean
  onPress: () => void
  onStar: () => void
}) {
  const meta = [s.city, s.orderCount > 0 ? `${s.orderCount} order${s.orderCount === 1 ? '' : 's'}` : null].filter(Boolean).join(' · ')
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [styles.card, pressed && styles.pressed]}
      accessibilityRole="button"
      accessibilityLabel={`${s.shopName}${meta ? `, ${meta}` : ''}${s.isFavourite ? ', favourite' : ''}${!s.takingOrders ? ', not taking orders' : ''}`}
    >
      <View style={styles.shopIcon}>
        <Ionicons name="storefront" size={20} color={Colors.primaryText} />
      </View>
      <View style={styles.cardText}>
        <Text style={styles.name} numberOfLines={1}>
          {s.shopName}
        </Text>
        {!!meta && (
          <Text style={styles.meta} numberOfLines={1}>
            {meta}
          </Text>
        )}
        {s.categories.length > 0 && (
          <Text style={styles.cats} numberOfLines={1}>
            {s.categories.join(' · ')}
          </Text>
        )}
        {!s.takingOrders && (
          <View style={[styles.tag, styles.tagMuted]}>
            <Text style={styles.tagText}>Not taking orders right now</Text>
          </View>
        )}
      </View>
      {canManage && !s.blocked ? (
        <Pressable
          onPress={onStar}
          hitSlop={6}
          style={({ pressed }) => [styles.star, pressed && styles.pressed]}
          accessibilityRole="button"
          accessibilityState={{ selected: s.isFavourite }}
          accessibilityLabel={s.isFavourite ? `Remove ${s.shopName} from favourites` : `Add ${s.shopName} to favourites`}
        >
          <Ionicons name={s.isFavourite ? 'star' : 'star-outline'} size={24} color={s.isFavourite ? Colors.warning : Colors.textTertiary} />
        </Pressable>
      ) : s.isFavourite ? (
        <Ionicons name="star" size={20} color={Colors.warning} />
      ) : (
        <Ionicons name="chevron-forward" size={18} color={Colors.textTertiary} />
      )}
    </Pressable>
  )
}

function InviteCard({ invite: i, canManage, busy, onResend }: { invite: SupplierInvite; canManage: boolean; busy: boolean; onResend: () => void }) {
  return (
    <View style={styles.card}>
      <View style={[styles.shopIcon, styles.inviteIcon]}>
        <Ionicons name="paper-plane-outline" size={18} color={Colors.textSecondary} />
      </View>
      <View style={styles.cardText}>
        <Text style={styles.name} numberOfLines={1}>
          {i.name}
        </Text>
        <Text style={styles.meta} numberOfLines={1}>
          {[i.phone, i.email].filter(Boolean).join(' · ')}
        </Text>
        <Text style={styles.cats}>{sentText(i)}</Text>
      </View>
      {canManage && canResend(i) && (
        <Pressable
          onPress={onResend}
          disabled={busy}
          style={({ pressed }) => [styles.smallButton, pressed && styles.pressed]}
          accessibilityRole="button"
          accessibilityLabel={`Send the invite to ${i.name} again`}
        >
          {busy ? <ActivityIndicator size="small" color={Colors.primaryText} /> : <Text style={styles.smallButtonText}>Send again</Text>}
        </Pressable>
      )}
    </View>
  )
}

function SupplierSheet({
  supplier: s,
  canManage,
  onClose,
  onSaved,
  onStar,
}: {
  supplier: SupplierRow | null
  canManage: boolean
  onClose: () => void
  onSaved: (row: SupplierRow) => void
  onStar: (row: SupplierRow) => void
}) {
  const [busy, setBusy] = useState(false)
  if (!s) return null

  const toggleBlock = () => {
    const blocking = !s.blocked
    const run = async () => {
      setBusy(true)
      const res = await updateSupplier(s._id, { blocked: blocking })
      setBusy(false)
      if (!res.success) {
        signalError(res.error)
        toast.error(res.error)
        return
      }
      signalSuccess()
      toast.success(blocking ? `${s.shopName} is blocked` : `${s.shopName} is unblocked`)
      onSaved(res.data)
    }
    if (!blocking) return void run()
    Alert.alert(`Block ${s.shopName}?`, "Your company won't be able to order from this shop, and it's removed from favourites. You can unblock it any time.", [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Block', style: 'destructive', onPress: run },
    ])
  }

  return (
    <BottomSheet
      visible
      onClose={onClose}
      icon="storefront-outline"
      title={s.shopName}
      subtitle={[s.city, s.state].filter(Boolean).join(', ') || undefined}
    >
      {!s.takingOrders && (
        <View style={styles.note}>
          <Ionicons name="pause-circle-outline" size={18} color={Colors.textSecondary} />
          <Text style={styles.noteText}>This shop isn&apos;t taking orders on Xsite right now.</Text>
        </View>
      )}
      <View style={styles.facts}>
        {s.deliveryRadiusKm != null && <Fact icon="navigate-outline" text={`Delivers within ${s.deliveryRadiusKm} km`} />}
        <Fact icon="bag-check-outline" text={s.minOrderValue > 0 ? `Minimum order ${formatRupees(s.minOrderValue)}` : 'No minimum order'} />
        <Fact icon="car-outline" text={s.deliveryCharge > 0 ? `Delivery ${formatRupees(s.deliveryCharge)}` : 'Free delivery'} />
        {s.orderCount > 0 && (
          <Fact icon="receipt-outline" text={`${s.orderCount} order${s.orderCount === 1 ? '' : 's'} · ${formatRupees(s.totalValue)}`} />
        )}
        {s.categories.length > 0 && <Fact icon="pricetags-outline" text={s.categories.join(', ')} />}
      </View>

      {!!s.phone && (
        <Pressable
          onPress={() => Linking.openURL(`tel:${s.phone}`)}
          style={({ pressed }) => [styles.actionRow, pressed && styles.pressed]}
          accessibilityRole="button"
          accessibilityLabel={`Call ${s.shopName}`}
        >
          <Ionicons name="call-outline" size={20} color={Colors.primaryText} />
          <Text style={styles.actionText}>Call {s.phone}</Text>
        </Pressable>
      )}

      {canManage && !s.blocked && (
        <Pressable
          onPress={() => onStar(s)}
          style={({ pressed }) => [styles.actionRow, pressed && styles.pressed]}
          accessibilityRole="button"
          accessibilityState={{ selected: s.isFavourite }}
        >
          <Ionicons name={s.isFavourite ? 'star' : 'star-outline'} size={20} color={s.isFavourite ? Colors.warning : Colors.primaryText} />
          <Text style={styles.actionText}>{s.isFavourite ? 'Remove from favourites' : 'Add to favourites'}</Text>
        </Pressable>
      )}

      {canManage && (
        <Pressable
          onPress={toggleBlock}
          disabled={busy}
          style={({ pressed }) => [styles.actionRow, styles.blockRow, pressed && styles.pressed]}
          accessibilityRole="button"
          accessibilityState={{ busy }}
        >
          {busy ? (
            <ActivityIndicator color={Colors.errorText} />
          ) : (
            <Ionicons name={s.blocked ? 'checkmark-circle-outline' : 'ban'} size={20} color={s.blocked ? Colors.primaryText : Colors.errorText} />
          )}
          <Text style={[styles.actionText, !s.blocked && styles.blockText]}>{s.blocked ? 'Unblock this shop' : 'Block this shop'}</Text>
        </Pressable>
      )}
    </BottomSheet>
  )
}

function Fact({ icon, text }: { icon: keyof typeof Ionicons.glyphMap; text: string }) {
  return (
    <View style={styles.fact}>
      <Ionicons name={icon} size={18} color={Colors.textSecondary} />
      <Text style={styles.factText}>{text}</Text>
    </View>
  )
}

function InviteSheet({
  visible,
  clientId,
  smsEnabled,
  onClose,
  onDone,
}: {
  visible: boolean
  clientId: string
  smsEnabled: boolean
  onClose: () => void
  onDone: () => void
}) {
  const phoneRef = useRef<TextInput>(null)
  const emailRef = useRef<TextInput>(null)
  const [name, setName] = useState('')
  const [phone, setPhone] = useState('')
  const [email, setEmail] = useState('')
  const [errors, setErrors] = useState<{ name?: string; phone?: string; email?: string; form?: string }>({})
  const [sending, setSending] = useState(false)
  const [shareMessage, setShareMessage] = useState<string | null>(null)
  const [resultText, setResultText] = useState('')

  const reset = () => {
    setName('')
    setPhone('')
    setEmail('')
    setErrors({})
    setShareMessage(null)
    setResultText('')
  }
  const close = () => {
    reset()
    onClose()
  }
  const focus = (ref: React.RefObject<TextInput | null>) => (ref.current as unknown as { focus?: () => void } | null)?.focus?.()

  const send = async () => {
    const next: typeof errors = {}
    const digits = phone.replace(/\D/g, '').replace(/^(91|0)(?=\d{10}$)/, '')
    if (name.trim().length < 2) next.name = "Enter the supplier's or shop's name"
    if (!phone.trim() && !email.trim()) next.phone = 'Enter a mobile number or an email'
    else if (phone.trim() && !/^[6-9]\d{9}$/.test(digits)) next.phone = 'Enter a 10-digit mobile number'
    if (email.trim() && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) next.email = 'Enter a valid email'
    if (next.name || next.phone || next.email) {
      setErrors(next)
      signalError(next.name ?? next.phone ?? next.email ?? '')
      return
    }
    setSending(true)
    const res = await inviteSupplier({
      clientId,
      name: name.trim(),
      ...(phone.trim() ? { phone: digits } : {}),
      ...(email.trim() ? { email: email.trim() } : {}),
    })
    setSending(false)
    if (!res.success) {
      const field = res.field as 'name' | 'phone' | 'email' | undefined
      setErrors(field && ['name', 'phone', 'email'].includes(field) ? { [field]: res.error } : { form: res.error })
      signalError(res.error)
      return
    }
    signalSuccess(res.message)
    onDone()
    if (!('shareMessage' in res.data)) {
      toast.success(res.message || 'Done')
      close()
      return
    }
    // Sent or saved: offer to share it on WhatsApp too
    setShareMessage(res.data.shareMessage)
    setResultText(res.message || '')
  }

  const share = () => {
    if (shareMessage) Share.share({ message: shareMessage }).catch(() => {})
  }

  if (shareMessage) {
    const sent = !resultText.startsWith('Saved')
    return (
      <BottomSheet
        visible={visible}
        onClose={close}
        icon={sent ? 'checkmark-circle' : 'share-social-outline'}
        iconColor={sent ? Colors.successText : Colors.primaryText}
        iconBackground={sent ? Colors.successLight : Colors.primaryLight}
        title={sent ? 'Invite sent' : 'Share the invite'}
        footer={
          <View style={styles.footerRow}>
            <Pressable onPress={share} style={({ pressed }) => [styles.secondaryButton, pressed && styles.pressed]} accessibilityRole="button">
              <Ionicons name="share-social-outline" size={20} color={Colors.primaryText} />
              <Text style={styles.secondaryText}>{sent ? 'Also share' : 'Share'}</Text>
            </Pressable>
            <Pressable onPress={close} style={({ pressed }) => [styles.primaryButton, pressed && styles.pressed]} accessibilityRole="button">
              <Text style={styles.primaryText}>Done</Text>
            </Pressable>
          </View>
        }
      >
        <Text style={styles.resultText}>{resultText}</Text>
        <Text style={styles.help}>
          {sent
            ? 'You can also send it on WhatsApp so they see it sooner.'
            : "We couldn't send it from Xsite, so send it yourself on WhatsApp or SMS."}{' '}
          They&apos;ll be added to your favourites once their shop is live.
        </Text>
      </BottomSheet>
    )
  }

  return (
    <BottomSheet
      visible={visible}
      onClose={close}
      icon="person-add-outline"
      title="Invite my supplier"
      subtitle="Bring a shop you already buy from to Xsite"
      footer={
        <Pressable
          onPress={send}
          disabled={sending}
          style={({ pressed }) => [styles.primaryButton, styles.fullButton, pressed && styles.pressed, sending && styles.disabled]}
          accessibilityRole="button"
          accessibilityState={{ busy: sending }}
        >
          {sending ? <ActivityIndicator color={Colors.onPrimary} /> : <Ionicons name="paper-plane" size={18} color={Colors.onPrimary} />}
          <Text style={styles.primaryText}>{sending ? 'Sending…' : 'Send invite'}</Text>
        </Pressable>
      }
    >
      <View style={styles.form}>
        <CustomTextInput
          label="Shop or supplier name"
          value={name}
          onChangeText={(t: string) => {
            setName(t)
            setErrors({})
          }}
          error={errors.name}
          autoCapitalize="words"
          returnKeyType="next"
          onSubmitEditing={() => focus(phoneRef)}
          submitBehavior="submit"
        />
        <CustomTextInput
          ref={phoneRef}
          label="Mobile number"
          hint={smsEnabled ? "We'll send them an SMS" : undefined}
          value={phone}
          onChangeText={(t: string) => {
            setPhone(t.replace(/[^\d+\s-]/g, ''))
            setErrors({})
          }}
          error={errors.phone}
          keyboardType="phone-pad"
          returnKeyType="next"
          onSubmitEditing={() => focus(emailRef)}
          submitBehavior="submit"
        />
        <CustomTextInput
          ref={emailRef}
          label="Email (optional)"
          value={email}
          onChangeText={(t: string) => {
            setEmail(t)
            setErrors({})
          }}
          error={errors.email}
          keyboardType="email-address"
          autoCapitalize="none"
          autoCorrect={false}
          returnKeyType="send"
          onSubmitEditing={send}
        />
        {!!errors.form && (
          <Text style={styles.formError} accessibilityLiveRegion="polite">
            {errors.form}
          </Text>
        )}
        <Text style={styles.help}>If they&apos;re already on Xsite, they&apos;re added to your favourites straight away.</Text>
      </View>
    </BottomSheet>
  )
}

const styles = themed(() =>
  StyleSheet.create({
    safe: { flex: 1, backgroundColor: Colors.background },
    topBar: { height: 56, flexDirection: 'row', alignItems: 'center', paddingHorizontal: Spacing.md },
    backButton: {
      width: 44,
      height: 44,
      borderRadius: 22,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: Colors.surface,
      borderWidth: 1,
      borderColor: Colors.border,
    },
    content: { paddingHorizontal: Spacing.md, paddingBottom: Spacing.xl, flexGrow: 1 },
    intro: { marginBottom: Spacing.sm },
    title: { ...Type.title1, color: Colors.textPrimary },
    subtitle: { ...Type.subhead, color: Colors.textSecondary, marginTop: 4 },
    inviteButton: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: Spacing.xs,
      minHeight: 52,
      marginTop: Spacing.md,
      borderRadius: Radius.lg,
      backgroundColor: Colors.primary,
    },
    inviteText: { ...Type.callout, fontWeight: '700', color: Colors.onPrimary },
    note: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Spacing.xs,
      marginTop: Spacing.md,
      padding: Spacing.sm,
      borderRadius: Radius.md,
      backgroundColor: Colors.fill,
    },
    noteText: { ...Type.footnote, color: Colors.textSecondary, flex: 1 },
    inlineError: { ...Type.footnote, color: Colors.errorText, marginTop: Spacing.sm },
    sectionHead: { marginTop: Spacing.lg, marginBottom: Spacing.sm },
    sectionTitle: { ...Type.footnote, fontWeight: '700', color: Colors.textSecondary, textTransform: 'uppercase', letterSpacing: 0.5 },
    sectionHint: { ...Type.footnote, color: Colors.textTertiary, marginTop: 2 },
    gap: { height: Spacing.sm },
    loading: { marginTop: Spacing.xl },
    empty: { alignItems: 'center', paddingVertical: Spacing.xl, paddingHorizontal: Spacing.lg, gap: Spacing.sm },
    emptyIcon: { width: 64, height: 64, borderRadius: 32, backgroundColor: Colors.primaryLight, alignItems: 'center', justifyContent: 'center' },
    emptyTitle: { ...Type.headline, color: Colors.textPrimary, textAlign: 'center' },
    emptyText: { ...Type.subhead, color: Colors.textSecondary, textAlign: 'center' },
    retry: { minHeight: 44, paddingHorizontal: Spacing.lg, borderRadius: Radius.md, backgroundColor: Colors.primaryLight, justifyContent: 'center' },
    retryText: { ...Type.callout, fontWeight: '700', color: Colors.primaryText },

    card: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Spacing.sm,
      padding: Spacing.md,
      borderRadius: Radius.lg,
      backgroundColor: Colors.surface,
      borderWidth: 1,
      borderColor: Colors.borderLight,
    },
    shopIcon: { width: 40, height: 40, borderRadius: 20, backgroundColor: Colors.primaryLight, alignItems: 'center', justifyContent: 'center' },
    inviteIcon: { backgroundColor: Colors.fill },
    cardText: { flex: 1, minWidth: 0 },
    name: { ...Type.headline, color: Colors.textPrimary },
    meta: { ...Type.footnote, color: Colors.textSecondary },
    cats: { ...Type.footnote, color: Colors.textTertiary, marginTop: 2 },
    tag: { alignSelf: 'flex-start', paddingHorizontal: 8, paddingVertical: 3, borderRadius: Radius.full, marginTop: 6 },
    tagMuted: { backgroundColor: Colors.fill },
    tagText: { ...Type.caption1, fontWeight: '600', color: Colors.textSecondary },
    star: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', marginRight: -Spacing.xs },
    smallButton: {
      minHeight: 36,
      minWidth: 88,
      paddingHorizontal: Spacing.sm,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: Radius.md,
      backgroundColor: Colors.primaryLight,
    },
    smallButtonText: { ...Type.footnote, fontWeight: '700', color: Colors.primaryText },

    facts: { gap: Spacing.sm, marginTop: Spacing.md },
    fact: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm },
    factText: { ...Type.callout, color: Colors.textPrimary, flex: 1 },
    actionRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Spacing.sm,
      minHeight: 52,
      paddingHorizontal: Spacing.md,
      marginTop: Spacing.sm,
      borderRadius: Radius.md,
      backgroundColor: Colors.fill,
    },
    actionText: { ...Type.callout, fontWeight: '600', color: Colors.primaryText },
    blockRow: { marginBottom: Spacing.md },
    blockText: { color: Colors.errorText },

    form: { gap: Spacing.xs, marginTop: Spacing.sm },
    formError: { ...Type.footnote, color: Colors.errorText },
    help: { ...Type.footnote, color: Colors.textSecondary, marginTop: Spacing.xs, marginBottom: Spacing.sm },
    resultText: { ...Type.callout, fontWeight: '600', color: Colors.textPrimary, marginTop: Spacing.md },
    footerRow: { flexDirection: 'row', gap: Spacing.sm, marginTop: Spacing.sm },
    primaryButton: {
      flex: 1,
      flexDirection: 'row',
      gap: Spacing.xs,
      alignItems: 'center',
      justifyContent: 'center',
      minHeight: 52,
      borderRadius: Radius.lg,
      backgroundColor: Colors.primary,
    },
    fullButton: { marginTop: Spacing.sm },
    primaryText: { ...Type.callout, fontWeight: '700', color: Colors.onPrimary },
    secondaryButton: {
      flex: 1,
      flexDirection: 'row',
      gap: Spacing.xs,
      alignItems: 'center',
      justifyContent: 'center',
      minHeight: 52,
      borderRadius: Radius.lg,
      backgroundColor: Colors.primaryLight,
      borderWidth: 1,
      borderColor: Colors.primaryBorder,
    },
    secondaryText: { ...Type.callout, fontWeight: '700', color: Colors.primaryText },
    disabled: { opacity: 0.5 },
    pressed: { opacity: 0.75 },
  })
)
