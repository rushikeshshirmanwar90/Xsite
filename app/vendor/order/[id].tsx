import { signalError, signalSuccess } from '@/components/auth/AuthUI'
import { Button, Card, ItemLines, orderStyles, ReasonSheet, StatusPill, Timeline, Totals } from '@/components/orders/OrderParts'
import VendorScreenHeader from '@/components/vendor/VendorScreenHeader'
import { Colors, Radius, Spacing, Type, themed } from '@/constants/theme'
import { VENDOR_ORDERS } from '@/constants/vendorRoutes'
import {
  ACTION_LABEL,
  formatOrderDate,
  getVendorOrder,
  mapsUrl,
  uploadDeliveryPhoto,
  VENDOR_STATUS_LABEL,
  vendorOrderAction,
  type VendorAction,
  type VendorOrder,
} from '@/functions/orders'
import { Ionicons } from '@expo/vector-icons'
import { Image } from 'expo-image'
import * as ImagePicker from 'expo-image-picker'
import { useFocusEffect, useLocalSearchParams } from 'expo-router'
import React, { useCallback, useState } from 'react'
import { Alert, rawText, Text, TextInput, toast, tr, typedText } from '@/i18n/native';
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
  Switch,
  View,
} from 'react-native'
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context'

// One order, for the shop (Xsite-Vendor-Plan.md step 22): what to send, where,
// who to call, and the next step: accept or reject, pack, dispatch with the
// driver's number, mark delivered with an optional photo.

type Sheet = null | 'reject' | 'cancel' | 'close_shortfall' | 'dispatch' | 'deliver'

export default function VendorOrderScreen() {
  const { id } = useLocalSearchParams<{ id: string }>()
  const [order, setOrder] = useState<VendorOrder | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [refreshing, setRefreshing] = useState(false)
  const [busy, setBusy] = useState<VendorAction | null>(null)
  const [sheet, setSheet] = useState<Sheet>(null)
  const [restock, setRestock] = useState(true)

  const load = useCallback(async () => {
    if (!id) return
    const res = await getVendorOrder(id)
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

  /** Runs an action; returns an error message for sheets to show, or null */
  const run = async (action: VendorAction, extra: Record<string, unknown> = {}): Promise<string | null> => {
    if (!order) return null
    setBusy(action)
    const res = await vendorOrderAction(order._id, action, extra)
    setBusy(null)
    if (!res.success) {
      signalError(res.error)
      // Someone else moved it (another phone, or the builder cancelled): show the latest
      if (res.status === 409) load()
      return res.error
    }
    signalSuccess(res.message)
    toast.success(res.message ?? 'Done')
    setOrder(res.data)
    setSheet(null)
    return null
  }

  const confirmAccept = () => run('accept')

  if (!order) {
    return (
      <SafeAreaView style={styles.safe} edges={['top']}>
        <VendorScreenHeader title="Order" fallback={VENDOR_ORDERS} />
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

  const address = order.deliveryAddress
  const map = mapsUrl(order)
  const actions = order.allowedActions
  const primary = actions.find((a) => a !== 'reject' && a !== 'cancel' && a !== 'close_shortfall')
  const call = (phone: string) => Linking.openURL(`tel:${phone}`)

  const onPrimary = (a: VendorAction) => {
    if (a === 'dispatch') setSheet('dispatch')
    else if (a === 'deliver') setSheet('deliver')
    else if (a === 'accept') confirmAccept()
    else run(a)
  }

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <VendorScreenHeader title={order.orderNo} fallback={VENDOR_ORDERS} />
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
          <StatusPill status={order.status} label={VENDOR_STATUS_LABEL[order.status]} />
          <Text style={orderStyles.muted}>Ordered {formatOrderDate(order.createdAt, true)}</Text>
        </View>
        {!!order.requiredBy && <Text style={styles.due}>Needed by {formatOrderDate(order.requiredBy)}</Text>}
        {!!order.closedReason && (
          <View style={styles.notice}>
            <Ionicons name="information-circle-outline" size={18} color={Colors.textSecondary} />
            <Text style={styles.noticeText}>{order.closedReason}</Text>
          </View>
        )}

        <Card title={typedText(order.builder.name)}>
          {!!order.projectName && <Text style={orderStyles.muted}>Project: {rawText(order.projectName)}</Text>}
          {!!address && (
            <Text style={styles.address}>
              {[address.line, address.city, address.state, address.pincode].filter(Boolean).join(', ')}
            </Text>
          )}
          <View style={styles.contactRow}>
            {!!order.builder.phone && (
              <ContactButton icon="call-outline" label="Call builder" onPress={() => call(order.builder.phone!)} />
            )}
            {!!address?.contactPhone && (
              <ContactButton
                icon="person-outline"
                label={`Call ${address.contactName || 'site'}`}
                onPress={() => call(address.contactPhone!)}
              />
            )}
            {!!map && <ContactButton icon="navigate-outline" label="Open map" onPress={() => Linking.openURL(map)} />}
          </View>
        </Card>

        <Card title="Items">
          <ItemLines items={order.items} showDelivered={['partially_received', 'received'].includes(order.status)} />
          <Totals totals={order.totals} />
          {!!order.note && <Text style={styles.note}>Note: {rawText(order.note)}</Text>}
        </Card>

        {!!order.dispatchInfo?.driverPhone && (
          <Card title="Delivery">
            <Text style={styles.body}>
              {[order.dispatchInfo.driverName, order.dispatchInfo.driverPhone, order.dispatchInfo.vehicleNo].filter(Boolean).join(' · ')}
            </Text>
            {!!order.deliveryProof?.images?.length && (
              <View style={styles.photos}>
                {order.deliveryProof.images.map((img) => (
                  <Image key={img.url} source={{ uri: img.url }} style={styles.photo} contentFit="cover" accessibilityLabel={tr("Delivery photo")} />
                ))}
              </View>
            )}
          </Card>
        )}

        <Card title="Progress">
          <Timeline timeline={order.timeline} labels={VENDOR_STATUS_LABEL} />
        </Card>

        {actions.length > 0 && (
          <View style={styles.actions}>
            {!!primary && <Button label={ACTION_LABEL[primary]} onPress={() => onPrimary(primary)} busy={busy === primary} />}
            {/* Packing is optional: offer Dispatch beside it */}
            {primary === 'pack' && <Button label="Dispatch" kind="secondary" onPress={() => setSheet('dispatch')} />}
            {actions.includes('reject') && <Button label="Reject" kind="danger" onPress={() => setSheet('reject')} />}
            {actions.includes('close_shortfall') && (
              <Button label="Can't send the rest" kind="secondary" onPress={() => setSheet('close_shortfall')} />
            )}
            {actions.includes('cancel') && <Button label="Cancel order" kind="danger" onPress={() => setSheet('cancel')} />}
          </View>
        )}
        {order.status === 'partially_received' && (
          <Text style={[orderStyles.muted, styles.centerText]}>
            The builder received less than ordered. Send the rest, or close the order if you can&apos;t.
          </Text>
        )}
      </ScrollView>

      <ReasonSheet
        visible={sheet === 'reject'}
        title="Reject this order?"
        hint="The builder sees your reason. The items go back into your stock."
        confirmLabel="Reject"
        danger
        onClose={() => setSheet(null)}
        onConfirm={(reason) => run('reject', { reason })}
      />
      <ReasonSheet
        visible={sheet === 'cancel'}
        title="Cancel this order?"
        hint="The builder sees your reason. The items go back into your stock."
        confirmLabel="Cancel order"
        danger
        onClose={() => setSheet(null)}
        onConfirm={(reason) => run('cancel', { reason })}
      />
      <ReasonSheet
        visible={sheet === 'close_shortfall'}
        title="Close with less delivered"
        hint="The order is closed with what the builder received. Tell them why the rest isn't coming."
        confirmLabel="Close order"
        onClose={() => setSheet(null)}
        onConfirm={(reason) => run('close_shortfall', { reason, restock })}
      >
        <View style={styles.switchRow}>
          <Text style={styles.body}>Put the undelivered items back in my stock</Text>
          <Switch value={restock} onValueChange={setRestock} accessibilityLabel={tr("Put the undelivered items back in my stock")} />
        </View>
      </ReasonSheet>
      {sheet === 'dispatch' && <DispatchSheet onClose={() => setSheet(null)} onSubmit={(info) => run('dispatch', info)} />}
      {sheet === 'deliver' && (
        <DeliverSheet orderId={order._id} onClose={() => setSheet(null)} onSubmit={(info) => run('deliver', info)} />
      )}
    </SafeAreaView>
  )
}

function ContactButton({ icon, label, onPress }: { icon: keyof typeof Ionicons.glyphMap; label: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [styles.contact, pressed && styles.pressed]} accessibilityRole="button">
      <Ionicons name={icon} size={16} color={Colors.primaryText} />
      <Text style={styles.contactText}>{label}</Text>
    </Pressable>
  )
}

function SheetFrame({ title, hint, children, onClose }: { title: string; hint: string; children: React.ReactNode; onClose: () => void }) {
  const insets = useSafeAreaInsets()
  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.sheetWrap}>
        <Pressable style={styles.scrim} onPress={onClose} accessibilityLabel={tr("Close")} />
        <View style={[styles.sheet, { paddingBottom: insets.bottom + Spacing.md }]}>
          <Text style={styles.sheetTitle}>{title}</Text>
          <Text style={orderStyles.muted}>{hint}</Text>
          {children}
        </View>
      </KeyboardAvoidingView>
    </Modal>
  )
}

function DispatchSheet({ onClose, onSubmit }: { onClose: () => void; onSubmit: (info: Record<string, string>) => Promise<string | null> }) {
  const [driverName, setDriverName] = useState('')
  const [driverPhone, setDriverPhone] = useState('')
  const [vehicleNo, setVehicleNo] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const submit = async () => {
    const digits = driverPhone.replace(/\D/g, '').slice(-10)
    if (digits.length !== 10) {
      setError("Enter the driver's 10-digit mobile number")
      return
    }
    setBusy(true)
    const err = await onSubmit({ driverPhone: digits, driverName: driverName.trim(), vehicleNo: vehicleNo.trim() })
    setBusy(false)
    if (err) setError(err)
  }
  return (
    <SheetFrame title="Dispatch" hint="The builder gets the driver's number so the site can call them." onClose={onClose}>
      <Text style={orderStyles.label}>Driver&apos;s mobile *</Text>
      <TextInput
        value={driverPhone}
        onChangeText={(t) => {
          setDriverPhone(t)
          setError(null)
        }}
        keyboardType="phone-pad"
        maxLength={14}
        placeholder="98765 43210"
        placeholderTextColor={Colors.textTertiary}
        style={orderStyles.input}
        autoFocus
        accessibilityLabel={tr("Driver's mobile number")}
      />
      <Text style={orderStyles.label}>Driver&apos;s name</Text>
      <TextInput
        value={driverName}
        onChangeText={setDriverName}
        placeholder="Optional"
        placeholderTextColor={Colors.textTertiary}
        style={orderStyles.input}
        maxLength={60}
        accessibilityLabel={tr("Driver's name")}
      />
      <Text style={orderStyles.label}>Vehicle number</Text>
      <TextInput
        value={vehicleNo}
        onChangeText={setVehicleNo}
        autoCapitalize="characters"
        placeholder="MH 26 AB 1234 (optional)"
        placeholderTextColor={Colors.textTertiary}
        style={orderStyles.input}
        maxLength={15}
        accessibilityLabel={tr("Vehicle number")}
      />
      {!!error && <Text style={orderStyles.error}>{error}</Text>}
      <View style={styles.sheetButtons}>
        <View style={styles.flex}>
          <Button label="Back" kind="secondary" onPress={onClose} />
        </View>
        <View style={styles.flex}>
          <Button label="Dispatch" onPress={submit} busy={busy} />
        </View>
      </View>
    </SheetFrame>
  )
}

function DeliverSheet({
  orderId,
  onClose,
  onSubmit,
}: {
  orderId: string
  onClose: () => void
  onSubmit: (info: Record<string, unknown>) => Promise<string | null>
}) {
  const [photos, setPhotos] = useState<{ url: string; publicId: string | null }[]>([])
  const [receivedBy, setReceivedBy] = useState('')
  const [uploading, setUploading] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const addPhoto = async () => {
    const perm = await ImagePicker.requestCameraPermissionsAsync()
    let picked: ImagePicker.ImagePickerResult
    if (perm.granted) {
      picked = await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 0.7, exif: false })
    } else {
      Alert.alert('Camera access needed', 'Allow camera access in Settings, or pick a photo you already took.')
      picked = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.7, exif: false })
    }
    if (picked.canceled || !picked.assets?.[0]) return
    setUploading(true)
    const res = await uploadDeliveryPhoto(orderId, picked.assets[0].uri)
    setUploading(false)
    if (!res.success) {
      setError(res.error)
      return
    }
    setPhotos((p) => [...p, res.data])
  }

  const submit = async () => {
    setBusy(true)
    const err = await onSubmit({
      images: photos.map((p) => ({ url: p.url, ...(p.publicId ? { publicId: p.publicId } : {}) })),
      ...(receivedBy.trim() ? { receivedBy: receivedBy.trim() } : {}),
    })
    setBusy(false)
    if (err) setError(err)
  }

  return (
    <SheetFrame title="Mark delivered" hint="A photo of the unloaded material helps if there's a question later. It's optional." onClose={onClose}>
      <View style={styles.photos}>
        {photos.map((p) => (
          <Image key={p.url} source={{ uri: p.url }} style={styles.photo} contentFit="cover" accessibilityLabel={tr("Delivery photo")} />
        ))}
        {photos.length < 5 && (
          <Pressable onPress={addPhoto} style={[styles.photo, styles.addPhoto]} disabled={uploading} accessibilityRole="button" accessibilityLabel={tr("Add a delivery photo")}>
            {uploading ? <ActivityIndicator color={Colors.primary} /> : <Ionicons name="camera-outline" size={26} color={Colors.primaryText} />}
          </Pressable>
        )}
      </View>
      <Text style={orderStyles.label}>Received by</Text>
      <TextInput
        value={receivedBy}
        onChangeText={setReceivedBy}
        placeholder="Name of the person at site (optional)"
        placeholderTextColor={Colors.textTertiary}
        style={orderStyles.input}
        maxLength={60}
        accessibilityLabel={tr("Received by")}
      />
      {!!error && <Text style={orderStyles.error}>{error}</Text>}
      <View style={styles.sheetButtons}>
        <View style={styles.flex}>
          <Button label="Back" kind="secondary" onPress={onClose} />
        </View>
        <View style={styles.flex}>
          <Button label="Delivered" onPress={submit} busy={busy} disabled={uploading} />
        </View>
      </View>
    </SheetFrame>
  )
}

const styles = themed(() =>
  StyleSheet.create({
    safe: { flex: 1, backgroundColor: Colors.background },
    flex: { flex: 1 },
    pressed: { opacity: 0.75 },
    center: { marginTop: Spacing.xl, alignItems: 'center', gap: 4 },
    centerText: { textAlign: 'center', marginTop: Spacing.sm },
    content: { padding: Spacing.md, paddingBottom: Spacing.xxl },
    headRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
    due: { ...Type.subhead, fontWeight: '700', color: Colors.warningText, marginTop: Spacing.xs },
    notice: {
      flexDirection: 'row',
      gap: Spacing.xs,
      backgroundColor: Colors.fill,
      borderRadius: Radius.md,
      padding: Spacing.sm,
      marginTop: Spacing.sm,
    },
    noticeText: { ...Type.footnote, color: Colors.textPrimary, flex: 1 },
    address: { ...Type.callout, color: Colors.textPrimary, marginTop: 4 },
    body: { ...Type.callout, color: Colors.textPrimary, flex: 1 },
    note: { ...Type.footnote, color: Colors.textPrimary, marginTop: Spacing.sm },
    contactRow: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.xs, marginTop: Spacing.sm },
    contact: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      paddingHorizontal: 12,
      minHeight: 36,
      borderRadius: Radius.full,
      backgroundColor: Colors.primaryLight,
    },
    contactText: { ...Type.footnote, fontWeight: '700', color: Colors.primaryText },
    photos: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.xs, marginTop: Spacing.sm },
    photo: { width: 72, height: 72, borderRadius: Radius.md, backgroundColor: Colors.fill },
    addPhoto: { alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderStyle: 'dashed', borderColor: Colors.primaryBorder },
    actions: { gap: Spacing.sm, marginTop: Spacing.md },
    switchRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm, marginVertical: Spacing.xs },
    sheetWrap: { flex: 1, justifyContent: 'flex-end' },
    scrim: { ...StyleSheet.absoluteFill, backgroundColor: Colors.overlay },
    sheet: {
      backgroundColor: Colors.surfaceElevated,
      borderTopLeftRadius: Radius.xl,
      borderTopRightRadius: Radius.xl,
      padding: Spacing.md,
      gap: 2,
    },
    sheetTitle: { ...Type.title3, color: Colors.textPrimary },
    sheetButtons: { flexDirection: 'row', gap: Spacing.sm, marginTop: Spacing.md },
  })
)
