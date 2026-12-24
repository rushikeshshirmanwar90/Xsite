import { signalError, signalSuccess } from '@/components/auth/AuthUI'
import { Button, Card, ItemLines, orderStyles, ReasonSheet, StatusPill, Timeline, Totals } from '@/components/orders/OrderParts'
import VendorScreenHeader from '@/components/vendor/VendorScreenHeader'
import { ORDERS } from '@/constants/orderRoutes'
import { Colors, Radius, Spacing, Type, themed } from '@/constants/theme'
import { useAuth } from '@/contexts/AuthContext'
import {
  cancelOrder,
  decideRequest,
  formatOrderDate,
  getOrder,
  rateShop,
  receiveOrder,
  reportShop,
  upiUrl,
  type BuilderOrder,
} from '@/functions/orders'
import { formatPrice } from '@/functions/vendorStock'
import { isStaff } from '@/hooks/useUser'
import { pickBillImage, toBillPayload, uploadBillImage, type BillImage } from '@/utils/billUpload'
import { getCurrentLocation, uploadMaterialSiteImage, type MaterialSiteImage } from '@/utils/locationPhoto'
import * as ImagePicker from 'expo-image-picker'
import { Ionicons } from '@expo/vector-icons'
import { Image } from 'expo-image'
import { useFocusEffect, useLocalSearchParams } from 'expo-router'
import React, { useCallback, useState } from 'react'
import { rawText, Text, TextInput, toast, tr, typedText } from '@/i18n/native';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Linking,
  Modal,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native'
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context'

// One material order, for the builder (Xsite-Vendor-Plan.md steps 19-21, 24, 25):
// where it is, call the shop or driver, cancel before dispatch, approve a staff
// request, receive it into the project's stock, pay by UPI, rate or report the shop.

type Sheet = null | 'cancel' | 'decline' | 'receive' | 'rate' | 'report'

export default function BuilderOrderScreen() {
  const { id } = useLocalSearchParams<{ id: string }>()
  const { user } = useAuth()
  const [order, setOrder] = useState<BuilderOrder | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [refreshing, setRefreshing] = useState(false)
  const [sheet, setSheet] = useState<Sheet>(null)
  const [busy, setBusy] = useState(false)

  const staff = isStaff(user as never)
  const permissions: string[] = staff ? ((user as { permissions?: string[] })?.permissions ?? []) : []
  const isManager = !staff
  const canReceive = isManager || permissions.includes('addMaterial')

  const load = useCallback(async () => {
    if (!id) return
    const res = await getOrder(id)
    if (res.success) {
      setOrder(res.data)
      setError(null)
    } else setError(res.error)
  }, [id])

  // Again on coming back, so a change made elsewhere shows
  useFocusEffect(
    useCallback(() => {
      load()
    }, [load])
  )

  const done = (res: { success: true; data: BuilderOrder; message?: string } | { success: false; error: string; status?: number }) => {
    if (!res.success) {
      signalError(res.error)
      if (res.status === 409) load()
      return res.error
    }
    signalSuccess(res.message)
    toast.success(res.message ?? 'Done')
    setOrder(res.data)
    setSheet(null)
    return null
  }

  if (!order) {
    return (
      <SafeAreaView style={styles.safe} edges={['top']}>
        <VendorScreenHeader title="Order" fallback={ORDERS} />
        {error ? (
          <Pressable onPress={load} style={styles.center} accessibilityRole="button">
            <Text style={orderStyles.error}>{error}</Text>
            <Text style={orderStyles.muted}>Tap to try again</Text>
          </Pressable>
        ) : (
          <ActivityIndicator style={styles.center} color={Colors.primary} />
        )}
      </SafeAreaView>
    )
  }

  const s = order.status
  const cancellable = ['requested', 'placed', 'accepted', 'packed'].includes(s)
  const receivable = (s === 'dispatched' || s === 'delivered') && canReceive
  // What's owed for what arrived (the server's figure; older servers: the order total less payments)
  const owed = order.due ?? order.totals.grand - order.payment.amountPaid
  const upi = order.vendor?.upiId && owed > 0 && ['delivered', 'partially_received', 'received'].includes(s)
    ? upiUrl(order.vendor.upiId, order.vendor.shopName, owed, order.orderNo)
    : null

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <VendorScreenHeader title={order.orderNo} fallback={ORDERS} />
      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={async () => {
              setRefreshing(true)
              await load()
              setRefreshing(false)
            }}
            tintColor={Colors.primary}
          />
        }
      >
        <View style={styles.headRow}>
          <StatusPill status={s} />
          <Text style={orderStyles.muted}>Ordered {formatOrderDate(order.createdAt, true)}</Text>
        </View>
        {s === 'requested' && (
          <Text style={styles.info}>
            {order.placedByName ? `${order.placedByName} asked for this. ` : ''}
            {isManager ? 'Approve it to send it to the shop.' : 'Your admin needs to approve it before it goes to the shop.'}
          </Text>
        )}
        {s === 'partially_received' && <Text style={styles.info}>Part of the order arrived. The shop will send the rest or close the order.</Text>}
        {!!order.closedReason && <Text style={styles.info}>{order.closedReason}</Text>}

        <Card title={typedText(order.vendor?.shopName) ?? 'Shop'}>
          <Text style={orderStyles.muted}>
            {[order.projectName, order.vendor?.city].filter(Boolean).join(' · ')}
            {order.requiredBy ? ` · needed by ${formatOrderDate(order.requiredBy)}` : ''}
          </Text>
          <View style={styles.contactRow}>
            {!!order.vendor?.phone && <Chip icon="call-outline" label="Call shop" onPress={() => Linking.openURL(`tel:${order.vendor!.phone}`)} />}
            {!!order.dispatchInfo?.driverPhone && (
              <Chip
                icon="car-outline"
                label={`Call driver${order.dispatchInfo.driverName ? ` ${order.dispatchInfo.driverName}` : ''}`}
                onPress={() => Linking.openURL(`tel:${order.dispatchInfo!.driverPhone}`)}
              />
            )}
          </View>
          {!!order.dispatchInfo?.vehicleNo && <Text style={orderStyles.muted}>Vehicle {order.dispatchInfo.vehicleNo}</Text>}
        </Card>

        <Card title="Items">
          <ItemLines items={order.items} showDelivered={['partially_received', 'received'].includes(s)} />
          <Totals totals={order.totals} />
          {order.payment.amountPaid > 0 && (
            <Text style={styles.paid}>
              Paid {formatPrice(order.payment.amountPaid)}
              {owed > 0 ? ` · ${formatPrice(owed)} to pay` : ''}
            </Text>
          )}
          {!!order.note && <Text style={styles.note}>Note: {rawText(order.note)}</Text>}
        </Card>

        {!!order.deliveryProof?.images?.length && (
          <Card title="Delivery photos">
            <View style={styles.photos}>
              {order.deliveryProof.images.map((img) => (
                <Image key={img.url} source={{ uri: img.url }} style={styles.photo} contentFit="cover" accessibilityLabel={tr("Delivery photo")} />
              ))}
            </View>
          </Card>
        )}

        <Card title="Progress">
          <Timeline timeline={order.timeline} />
        </Card>

        <View style={styles.actions}>
          {receivable && <Button label="Receive material" icon="download-outline" onPress={() => setSheet('receive')} />}
          {s === 'requested' && isManager && (
            <>
              <Button
                label="Approve and send"
                busy={busy}
                onPress={async () => {
                  setBusy(true)
                  done(await decideRequest(order._id, true))
                  setBusy(false)
                }}
              />
              <Button label="Decline" kind="danger" onPress={() => setSheet('decline')} />
            </>
          )}
          {!!upi && (
            <Button
              label={`Pay ${formatPrice(owed)} by UPI`}
              kind="secondary"
              icon="wallet-outline"
              onPress={() => Linking.openURL(upi).catch(() => toast.error('No UPI app found on this phone'))}
            />
          )}
          {order.canReview && <Button label="Rate this shop" kind="secondary" icon="star-outline" onPress={() => setSheet('rate')} />}
          {cancellable && s !== 'requested' && <Button label="Cancel order" kind="danger" onPress={() => setSheet('cancel')} />}
          {s === 'requested' && !isManager && <Button label="Withdraw request" kind="danger" onPress={() => setSheet('cancel')} />}
          {s !== 'requested' && (
            <Pressable onPress={() => setSheet('report')} style={styles.report} accessibilityRole="button">
              <Text style={styles.reportText}>Report a problem with this shop</Text>
            </Pressable>
          )}
        </View>
      </ScrollView>

      <ReasonSheet
        visible={sheet === 'cancel'}
        title={s === 'requested' ? 'Withdraw this request?' : 'Cancel this order?'}
        hint={s === 'requested' ? 'Your admin will no longer see it.' : 'The shop is told at once. You can cancel only until it is dispatched.'}
        confirmLabel={s === 'requested' ? 'Withdraw' : 'Cancel order'}
        danger
        onClose={() => setSheet(null)}
        onConfirm={async (reason) => done(await cancelOrder(order._id, reason))}
      />
      <ReasonSheet
        visible={sheet === 'decline'}
        title="Decline this request?"
        hint={`${order.placedByName ?? 'The person who asked'} sees your reason.`}
        confirmLabel="Decline"
        danger
        onClose={() => setSheet(null)}
        onConfirm={async (reason) => done(await decideRequest(order._id, false, reason))}
      />
      <ReasonSheet
        visible={sheet === 'report'}
        title="Report this shop"
        hint="Tell us what went wrong: wrong material, short weight, rude behaviour, fake listing… Our team reviews every report."
        confirmLabel="Send report"
        minLength={10}
        onClose={() => setSheet(null)}
        onConfirm={async (reason) => {
          const res = await reportShop({ vendorId: order.vendorId, reason, orderId: order._id })
          if (!res.success) return res.error
          toast.success(res.message ?? 'Report sent')
          setSheet(null)
          return null
        }}
      />
      {sheet === 'receive' && (
        <ReceiveSheet
          order={order}
          onClose={() => setSheet(null)}
          onDone={(updated, message) => {
            toast.success(message)
            setOrder(updated)
            setSheet(updated.canReview ? 'rate' : null)
          }}
        />
      )}
      {sheet === 'rate' && (
        <RateSheet
          shopName={order.vendor?.shopName ?? 'the shop'}
          onClose={() => setSheet(null)}
          onSubmit={async (r) => {
            const res = await rateShop({ orderId: order._id, ...r })
            if (!res.success) return res.error
            toast.success('Thanks for rating')
            setSheet(null)
            load()
            return null
          }}
        />
      )}
    </SafeAreaView>
  )
}

function Chip({ icon, label, onPress }: { icon: keyof typeof Ionicons.glyphMap; label: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [styles.chip, pressed && styles.pressed]} accessibilityRole="button">
      <Ionicons name={icon} size={16} color={Colors.primaryText} />
      <Text style={styles.chipText}>{label}</Text>
    </Pressable>
  )
}

function SheetModal({ title, children, footer, onClose }: { title: string; children: React.ReactNode; footer: React.ReactNode; onClose: () => void }) {
  const insets = useSafeAreaInsets()
  return (
    <Modal visible animationType="slide" onRequestClose={onClose} presentationStyle="pageSheet">
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={[styles.safe, { paddingTop: Platform.OS === 'android' ? insets.top : 0 }]}>
        <View style={styles.sheetHead}>
          <Text style={styles.sheetTitle}>{title}</Text>
          <Pressable onPress={onClose} hitSlop={8} accessibilityRole="button" accessibilityLabel={tr("Close")}>
            <Ionicons name="close" size={26} color={Colors.textSecondary} />
          </Pressable>
        </View>
        <ScrollView contentContainerStyle={styles.sheetBody} keyboardShouldPersistTaps="handled">
          {children}
        </ScrollView>
        <View style={[styles.sheetFoot, { paddingBottom: insets.bottom + Spacing.sm }]}>{footer}</View>
      </KeyboardAvoidingView>
    </Modal>
  )
}

const inDays = (n: number) => {
  const d = new Date()
  d.setDate(d.getDate() + n)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}

/** What arrived, the bill, and what was paid. Goes into the project's stock through Add Stock. */
function ReceiveSheet({ order, onClose, onDone }: { order: BuilderOrder; onClose: () => void; onDone: (o: BuilderOrder, message: string) => void }) {
  const lines = order.items.filter((i) => i.productId && i.qty - i.qtyDelivered > 0)
  const [qty, setQty] = useState<Record<string, string>>(() =>
    Object.fromEntries(lines.map((i) => [i.productId!, String(Math.round((i.qty - i.qtyDelivered) * 1000) / 1000)]))
  )
  const [payment, setPayment] = useState<'full' | 'partial' | 'unpaid'>('unpaid')
  const [amount, setAmount] = useState('')
  const [commitment, setCommitment] = useState<string | null>(inDays(15))
  const [bills, setBills] = useState<BillImage[]>([])
  const [photos, setPhotos] = useState<MaterialSiteImage[]>([])
  const [uploading, setUploading] = useState(false)
  const [receivedBy, setReceivedBy] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const addBill = async (source: 'camera' | 'library') => {
    const picked = await pickBillImage(source)
    if (!picked) return
    setUploading(true)
    try {
      const bill = await uploadBillImage(picked.uri)
      setBills((b) => [...b, bill])
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't upload the bill")
    } finally {
      setUploading(false)
    }
  }

  /** Photo of the unloaded material, tagged with where it was taken, like Add Stock */
  const addPhoto = async () => {
    const perm = await ImagePicker.requestCameraPermissionsAsync()
    if (!perm.granted) {
      setError('Allow camera access in Settings to photograph the material.')
      return
    }
    const picked = await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 0.7, exif: false })
    if (picked.canceled || !picked.assets?.[0]) return
    setUploading(true)
    try {
      const location = await getCurrentLocation(order.projectName ?? undefined).catch(() => null)
      const photo = await uploadMaterialSiteImage(picked.assets[0].uri, location, picked.assets[0].width)
      setPhotos((p) => [...p, photo])
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn't upload the photo")
    } finally {
      setUploading(false)
    }
  }

  const submit = async () => {
    const items = lines
      .map((i) => ({ productId: i.productId!, qtyReceived: Number((qty[i.productId!] ?? '').replace(',', '.')) }))
      .filter((i) => Number.isFinite(i.qtyReceived) && i.qtyReceived > 0)
    if (items.length === 0) {
      setError('Enter what arrived')
      return
    }
    const paid = Number(amount.replace(/[₹,\s]/g, ''))
    if (payment === 'partial' && !(paid > 0)) {
      setError('Enter the amount paid')
      return
    }
    if (payment !== 'full' && !commitment) {
      setError('Choose when you will pay the rest')
      return
    }
    setBusy(true)
    setError(null)
    const res = await receiveOrder(order._id, {
      items,
      paymentStatus: payment,
      ...(payment === 'partial' ? { amountPaid: paid } : {}),
      ...(payment !== 'full' && commitment ? { commitmentDate: commitment } : {}),
      ...(bills.length ? { billImages: toBillPayload(bills) } : {}),
      ...(photos.length ? { materialImages: photos.map(({ localUri: _local, ...img }) => img) } : {}),
      ...(receivedBy.trim() ? { receivedBy: receivedBy.trim() } : {}),
    })
    setBusy(false)
    if (!res.success) {
      signalError(res.error)
      setError(res.error)
      return
    }
    signalSuccess(res.message)
    onDone(res.data.order, res.message ?? 'Received')
  }

  const payOptions: { key: typeof payment; label: string }[] = [
    { key: 'full', label: 'Paid in full' },
    { key: 'partial', label: 'Part paid' },
    { key: 'unpaid', label: 'Not paid yet' },
  ]

  return (
    <SheetModal
      title="Receive material"
      onClose={onClose}
      footer={<Button label="Save to project stock" icon="checkmark" onPress={submit} busy={busy} disabled={uploading} />}
    >
      <Text style={orderStyles.muted}>Count what came off the truck. Anything short stays open with the shop.</Text>
      {lines.map((i) => (
        <View key={i.productId} style={styles.receiveRow}>
          <View style={styles.flex}>
            <Text style={styles.itemName}>{rawText(i.name)}</Text>
            <Text style={orderStyles.muted}>
              {i.qtyDelivered > 0 ? `${i.qtyDelivered} received earlier · ` : ''}expected {i.qty - i.qtyDelivered} {i.unit}
            </Text>
          </View>
          <TextInput
            value={qty[i.productId!] ?? ''}
            onChangeText={(t) => setQty((q) => ({ ...q, [i.productId!]: t.replace(/[^0-9.,]/g, '') }))}
            keyboardType="decimal-pad"
            style={styles.qtyInput}
            maxLength={8}
            accessibilityLabel={tr(`${i.name} received, in ${i.unit}`)}
          />
          <Text style={styles.unit}>{i.unit}</Text>
        </View>
      ))}

      <Text style={orderStyles.label}>Material photos</Text>
      <View style={styles.photos}>
        {photos.map((p) => (
          <Image key={p.url} source={{ uri: p.localUri ?? p.url }} style={styles.photo} contentFit="cover" accessibilityLabel={tr("Material photo")} />
        ))}
        {photos.length < 5 && !uploading && (
          <Pressable onPress={addPhoto} style={[styles.photo, styles.addPhoto]} accessibilityRole="button" accessibilityLabel={tr("Photograph the material")}>
            <Ionicons name="camera-outline" size={24} color={Colors.primaryText} />
          </Pressable>
        )}
      </View>

      <Text style={orderStyles.label}>Bill</Text>
      <View style={styles.photos}>
        {bills.map((b) => (
          <Image key={b.url} source={{ uri: b.localUri ?? b.url }} style={styles.photo} contentFit="cover" accessibilityLabel={tr("Bill photo")} />
        ))}
        {uploading ? (
          <View style={[styles.photo, styles.addPhoto]}>
            <ActivityIndicator color={Colors.primary} />
          </View>
        ) : (
          <>
            <Pressable onPress={() => addBill('camera')} style={[styles.photo, styles.addPhoto]} accessibilityRole="button" accessibilityLabel={tr("Photograph the bill")}>
              <Ionicons name="camera-outline" size={24} color={Colors.primaryText} />
            </Pressable>
            <Pressable onPress={() => addBill('library')} style={[styles.photo, styles.addPhoto]} accessibilityRole="button" accessibilityLabel={tr("Choose a bill photo")}>
              <Ionicons name="images-outline" size={24} color={Colors.primaryText} />
            </Pressable>
          </>
        )}
      </View>

      <Text style={orderStyles.label}>Payment to {rawText(order.vendor?.shopName) ?? 'the shop'}</Text>
      <View style={styles.options}>
        {payOptions.map((p) => (
          <Pressable
            key={p.key}
            onPress={() => setPayment(p.key)}
            style={[styles.option, payment === p.key && styles.optionActive]}
            accessibilityRole="radio"
            accessibilityState={{ checked: payment === p.key }}
          >
            <Text style={[styles.optionText, payment === p.key && styles.optionTextActive]}>{p.label}</Text>
          </Pressable>
        ))}
      </View>
      {payment === 'partial' && (
        <>
          <Text style={orderStyles.label}>Amount paid (₹)</Text>
          <TextInput
            value={amount}
            onChangeText={setAmount}
            keyboardType="decimal-pad"
            placeholder={`Up to ${formatPrice(order.totals.grand - order.payment.amountPaid)}`}
            placeholderTextColor={Colors.textTertiary}
            style={orderStyles.input}
            accessibilityLabel={tr("Amount paid in rupees")}
          />
        </>
      )}
      {payment !== 'full' && (
        <>
          <Text style={orderStyles.label}>Pay the rest by</Text>
          <View style={styles.options}>
            {[7, 15, 30, 45].map((n) => (
              <Pressable
                key={n}
                onPress={() => setCommitment(inDays(n))}
                style={[styles.option, commitment === inDays(n) && styles.optionActive]}
                accessibilityRole="radio"
                accessibilityState={{ checked: commitment === inDays(n) }}
              >
                <Text style={[styles.optionText, commitment === inDays(n) && styles.optionTextActive]}>{n} days</Text>
              </Pressable>
            ))}
          </View>
        </>
      )}

      <Text style={orderStyles.label}>Received by</Text>
      <TextInput
        value={receivedBy}
        onChangeText={setReceivedBy}
        placeholder="Name (optional)"
        placeholderTextColor={Colors.textTertiary}
        style={orderStyles.input}
        maxLength={60}
        accessibilityLabel={tr("Received by")}
      />
      {!!error && <Text style={orderStyles.error}>{error}</Text>}
    </SheetModal>
  )
}

function RateSheet({
  shopName,
  onClose,
  onSubmit,
}: {
  shopName: string
  onClose: () => void
  onSubmit: (r: { rating: number; onTime: boolean; qualityOk: boolean; comment?: string }) => Promise<string | null>
}) {
  const [rating, setRating] = useState(0)
  const [onTime, setOnTime] = useState<boolean | null>(null)
  const [qualityOk, setQualityOk] = useState<boolean | null>(null)
  const [comment, setComment] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const yesNo = (value: boolean | null, set: (v: boolean) => void, label: string) => (
    <View style={styles.options}>
      {[true, false].map((v) => (
        <Pressable
          key={String(v)}
          onPress={() => set(v)}
          style={[styles.option, value === v && styles.optionActive]}
          accessibilityRole="radio"
          accessibilityLabel={tr(`${label}: ${v ? 'Yes' : 'No'}`)}
          accessibilityState={{ checked: value === v }}
        >
          <Text style={[styles.optionText, value === v && styles.optionTextActive]}>{v ? 'Yes' : 'No'}</Text>
        </Pressable>
      ))}
    </View>
  )
  const submit = async () => {
    if (!rating || onTime === null || qualityOk === null) {
      setError('Answer all three')
      return
    }
    setBusy(true)
    const err = await onSubmit({ rating, onTime, qualityOk, ...(comment.trim() ? { comment: comment.trim() } : {}) })
    setBusy(false)
    if (err) setError(err)
  }
  return (
    <SheetModal title={`Rate ${shopName}`} onClose={onClose} footer={<Button label="Send rating" onPress={submit} busy={busy} />}>
      <Text style={orderStyles.muted}>Other builders see the average. Your name isn&apos;t shown.</Text>
      <View style={styles.stars}>
        {[1, 2, 3, 4, 5].map((n) => (
          <Pressable key={n} onPress={() => setRating(n)} hitSlop={6} accessibilityRole="button" accessibilityLabel={tr(`${n} star${n > 1 ? 's' : ''}`)} accessibilityState={{ selected: rating === n }}>
            <Ionicons name={n <= rating ? 'star' : 'star-outline'} size={36} color={Colors.warning} />
          </Pressable>
        ))}
      </View>
      <Text style={orderStyles.label}>Did it come on time?</Text>
      {yesNo(onTime, setOnTime, 'On time')}
      <Text style={orderStyles.label}>Was the material as ordered?</Text>
      {yesNo(qualityOk, setQualityOk, 'Quality as ordered')}
      <Text style={orderStyles.label}>Comment</Text>
      <TextInput
        value={comment}
        onChangeText={setComment}
        placeholder="Optional"
        placeholderTextColor={Colors.textTertiary}
        style={[orderStyles.input, styles.comment]}
        multiline
        maxLength={1000}
        accessibilityLabel={tr("Comment")}
      />
      {!!error && <Text style={orderStyles.error}>{error}</Text>}
    </SheetModal>
  )
}

const styles = themed(() =>
  StyleSheet.create({
    safe: { flex: 1, backgroundColor: Colors.background },
    flex: { flex: 1 },
    pressed: { opacity: 0.75 },
    center: { marginTop: Spacing.xl, alignItems: 'center', gap: 4 },
    content: { padding: Spacing.md, paddingBottom: Spacing.xxl },
    headRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
    info: { ...Type.footnote, color: Colors.textPrimary, backgroundColor: Colors.fill, borderRadius: Radius.md, padding: Spacing.sm, marginTop: Spacing.sm },
    contactRow: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.xs, marginTop: Spacing.sm },
    chip: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 12, minHeight: 36, borderRadius: Radius.full, backgroundColor: Colors.primaryLight },
    chipText: { ...Type.footnote, fontWeight: '700', color: Colors.primaryText },
    paid: { ...Type.footnote, fontWeight: '600', color: Colors.successText, marginTop: Spacing.xs },
    note: { ...Type.footnote, color: Colors.textPrimary, marginTop: Spacing.sm },
    photos: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.xs },
    photo: { width: 72, height: 72, borderRadius: Radius.md, backgroundColor: Colors.fill },
    addPhoto: { alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderStyle: 'dashed', borderColor: Colors.primaryBorder },
    actions: { gap: Spacing.sm, marginTop: Spacing.md },
    report: { alignSelf: 'center', paddingVertical: Spacing.sm },
    reportText: { ...Type.footnote, fontWeight: '600', color: Colors.errorText },

    sheetHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: Spacing.md },
    sheetTitle: { ...Type.title3, color: Colors.textPrimary, flex: 1 },
    sheetBody: { paddingHorizontal: Spacing.md, paddingBottom: Spacing.xl, gap: Spacing.xs },
    sheetFoot: { paddingHorizontal: Spacing.md, paddingTop: Spacing.sm, borderTopWidth: 1, borderTopColor: Colors.separator },
    receiveRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Spacing.xs,
      backgroundColor: Colors.surface,
      borderRadius: Radius.lg,
      borderWidth: 1,
      borderColor: Colors.border,
      padding: Spacing.sm,
    },
    itemName: { ...Type.subhead, fontWeight: '700', color: Colors.textPrimary },
    qtyInput: { width: 76, minHeight: 42, borderWidth: 1, borderColor: Colors.border, borderRadius: Radius.md, textAlign: 'center', ...Type.headline, color: Colors.textPrimary, backgroundColor: Colors.background },
    unit: { ...Type.footnote, color: Colors.textSecondary, width: 40 },
    options: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.xs },
    option: { paddingHorizontal: 14, minHeight: 38, justifyContent: 'center', borderRadius: Radius.full, backgroundColor: Colors.surface, borderWidth: 1, borderColor: Colors.border },
    optionActive: { backgroundColor: Colors.primary, borderColor: Colors.primary },
    optionText: { ...Type.footnote, fontWeight: '600', color: Colors.textSecondary },
    optionTextActive: { color: Colors.onPrimary },
    stars: { flexDirection: 'row', gap: Spacing.sm, justifyContent: 'center', marginVertical: Spacing.sm },
    comment: { minHeight: 80, textAlignVertical: 'top', paddingTop: Spacing.sm },
  })
)
