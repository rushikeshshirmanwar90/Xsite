import { signalError, signalSuccess } from '@/components/auth/AuthUI'
import { Button, StatusPill, orderStyles } from '@/components/orders/OrderParts'
import { ConnectionPanel, ConnectSheet, useConnect, useOrderFromShop } from '@/components/suppliers/Connection'
import VendorScreenHeader from '@/components/vendor/VendorScreenHeader'
import { orderHref, SUPPLIERS } from '@/constants/orderRoutes'
import { Colors, Radius, Shadow, Spacing, Type, themed } from '@/constants/theme'
import { useAuth } from '@/contexts/AuthContext'
import { getClientId } from '@/functions/clientId'
import { formatOrderDate, upiUrl } from '@/functions/orders'
import {
  formatAddress,
  getSupplierAccount,
  PAYMENT_METHODS,
  recordSupplierPayment,
  setSupplierPreference,
  type PaymentMethod,
  type SupplierAccount,
} from '@/functions/suppliers'
import { formatPrice } from '@/functions/vendorStock'
import { answerWarnings, PAYMENT_UNKNOWN_MESSAGE } from '@/utils/serverMessage'
import { isStaff } from '@/hooks/useUser'
import { Ionicons } from '@expo/vector-icons'
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router'
import React, { useCallback, useEffect, useRef, useState } from 'react'
import {
  ActivityIndicator,
  Alert,
  AppState,
  KeyboardAvoidingView,
  Linking,
  Modal,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native'
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context'
import { toast } from 'sonner-native'

// Builder: one shop's account (Vendors & payments). Contact the shop, see what
// was bought, paid and is still owed, its orders and every payment, and record a
// payment. Payments are only recorded (plan A3); each one also updates the
// project's material costs and tells the shop.

type Tab = 'orders' | 'payments'
type Order = SupplierAccount['orders'][number]

const methodLabel = (m: PaymentMethod | null) => PAYMENT_METHODS.find((x) => x.key === m)?.label ?? 'Payment'

export default function SupplierAccountScreen() {
  const { vendorId } = useLocalSearchParams<{ vendorId: string }>()
  const router = useRouter()
  const { user } = useAuth()
  const isManager = !isStaff(user as never)

  const [clientId, setClientId] = useState<string | null>(null)
  const [account, setAccount] = useState<SupplierAccount | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [refreshing, setRefreshing] = useState(false)
  const [tab, setTab] = useState<Tab>('orders')
  // The payment sheet: for the whole account, or one order
  const [paying, setPaying] = useState<{ order?: Order; method?: PaymentMethod } | null>(null)
  const [asking, setAsking] = useState(false)
  const connect = useConnect(clientId)
  const orderFromShop = useOrderFromShop(clientId)

  const load = useCallback(async () => {
    const id = clientId ?? (await getClientId())
    if (!id) {
      setError("Couldn't find your company. Please log in again.")
      return
    }
    setClientId(id)
    const res = await getSupplierAccount(id, String(vendorId))
    if (res.success) {
      setAccount(res.data)
      setError(null)
    } else setError(res.error)
  }, [clientId, vendorId])

  useFocusEffect(
    useCallback(() => {
      load()
    }, [load])
  )

  // Back from the UPI app: offer to record what was just paid
  const upiPending = useRef(false)
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state !== 'active' || !upiPending.current) return
      upiPending.current = false
      Alert.alert('Did the UPI payment go through?', 'Record it here so the shop and your project costs are up to date.', [
        { text: 'Not yet', style: 'cancel' },
        { text: 'Yes, record it', onPress: () => setPaying({ method: 'upi' }) },
      ])
    })
    return () => sub.remove()
  }, [])

  const onRefresh = async () => {
    setRefreshing(true)
    await load()
    setRefreshing(false)
  }

  if (!account) {
    return (
      <SafeAreaView style={styles.safe} edges={['top', 'left', 'right']}>
        <VendorScreenHeader title="Shop" fallback={SUPPLIERS} />
        {error ? (
          <View style={styles.center}>
            <Ionicons name="cloud-offline-outline" size={40} color={Colors.textTertiary} />
            <Text style={styles.centerText}>{error}</Text>
            <Pressable style={styles.retry} onPress={load} accessibilityRole="button">
              <Text style={styles.retryText}>Try again</Text>
            </Pressable>
          </View>
        ) : (
          <ActivityIndicator style={styles.loading} color={Colors.primary} />
        )}
      </SafeAreaView>
    )
  }

  const { shop, balance, orders, payments } = account
  const owes = balance.due > 0

  const setPreference = async (change: { isFavourite?: boolean; blocked?: boolean }) => {
    if (!clientId) return
    const before = account
    setAccount({ ...account, shop: { ...shop, ...change, ...(change.blocked ? { isFavourite: false } : {}) } })
    const res = await setSupplierPreference(clientId, shop.vendorId, change)
    if (!res.success) {
      setAccount(before)
      signalError(res.error)
    } else if (change.blocked !== undefined) signalSuccess(res.message)
  }

  const openMore = () =>
    Alert.alert(shop.shopName, undefined, [
      shop.blocked
        ? { text: 'Unblock', onPress: () => setPreference({ blocked: false }) }
        : {
            text: 'Block this shop',
            style: 'destructive' as const,
            onPress: () =>
              Alert.alert(`Block ${shop.shopName}?`, "You won't see this shop when ordering, and can't order from it. You can still record payments.", [
                { text: 'Cancel', style: 'cancel' },
                { text: 'Block', style: 'destructive', onPress: () => setPreference({ blocked: true }) },
              ]),
          },
      { text: 'Close', style: 'cancel' },
    ])

  const payByUpi = () => {
    if (!shop.upiId) return
    const url = upiUrl(shop.upiId, shop.shopName, balance.due, `Payment to ${shop.shopName}`)
    Linking.openURL(url)
      .then(() => {
        upiPending.current = true
      })
      .catch(() => toast.error('No UPI app found on this phone'))
  }

  const details = [shop.ownerName, shop.ratingCount ? `★ ${shop.ratingAvg.toFixed(1)} (${shop.ratingCount})` : null].filter(Boolean)
  const address = formatAddress(shop.address) || shop.city
  // Money and orders only once there is something to show: a shop found in
  // search starts with just its details and the connect card
  const hasHistory = orders.length > 0 || balance.billed > 0 || payments.length > 0

  const setConnection = (connection: SupplierAccount['shop']['connection']) =>
    setAccount((a) => (a ? { ...a, shop: { ...a.shop, connection, requestedAt: connection === 'requested' ? new Date().toISOString() : a.shop.requestedAt } } : a))

  const sendRequest = async (note: string) => {
    const next = await connect.request(shop.vendorId, note || undefined)
    if (next) {
      setConnection(next)
      setAsking(false)
      load()
    }
  }

  const takeBack = () =>
    Alert.alert('Take back your request?', `${shop.shopName} won't see it any more. You can send a new one later.`, [
      { text: 'Keep it', style: 'cancel' },
      {
        text: 'Take back',
        style: 'destructive',
        onPress: async () => {
          const next = await connect.cancel(shop.vendorId)
          if (next) setConnection(next)
        },
      },
    ])

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'left', 'right']}>
      <VendorScreenHeader
        title={shop.shopName}
        fallback={SUPPLIERS}
        right={
          !shop.blocked && isManager ? (
            <Pressable
              onPress={() => setPreference({ isFavourite: !shop.isFavourite })}
              hitSlop={10}
              style={styles.headerIcon}
              accessibilityRole="button"
              accessibilityState={{ selected: shop.isFavourite }}
              accessibilityLabel={shop.isFavourite ? 'Remove from favourites' : 'Add to favourites'}
            >
              <Ionicons name={shop.isFavourite ? 'star' : 'star-outline'} size={24} color={shop.isFavourite ? Colors.warning : Colors.textSecondary} />
            </Pressable>
          ) : undefined
        }
      />
      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={Colors.primary} colors={[Colors.primary]} />}
      >
        {/* Shop */}
        <View style={styles.shopCard}>
          <View style={styles.shopTop}>
            <View style={[styles.avatar, !shop.available && styles.avatarMuted]}>
              <Ionicons name="storefront" size={22} color={shop.available ? Colors.primaryText : Colors.textTertiary} />
            </View>
            <View style={styles.flex}>
              <Text style={styles.shopName} numberOfLines={2}>
                {shop.shopName}
              </Text>
              {!!details.length && <Text style={orderStyles.muted}>{details.join(' · ')}</Text>}
              {!!address && (
                <View style={styles.addressRow}>
                  <Ionicons name="location-outline" size={14} color={Colors.textSecondary} />
                  <Text style={styles.addressText}>{address}</Text>
                </View>
              )}
              {!!shop.categories.length && (
                <Text style={orderStyles.muted} numberOfLines={1}>
                  {shop.categories.join(' · ')}
                </Text>
              )}
            </View>
          </View>
          {(shop.blocked || !shop.available) && (
            <View style={styles.flag}>
              <Ionicons name="alert-circle-outline" size={16} color={Colors.warningText} />
              <Text style={styles.flagText}>{shop.blocked ? 'You blocked this shop' : 'Not taking orders right now'}</Text>
            </View>
          )}
          {(!!shop.phone || isManager) && (
          <View style={styles.contactRow}>
            {!!shop.phone && <Contact icon="call-outline" label="Call" onPress={() => Linking.openURL(`tel:${shop.phone}`)} />}
            {!!shop.phone && (
              <Contact
                icon="logo-whatsapp"
                label="WhatsApp"
                onPress={() => Linking.openURL(`https://wa.me/91${shop.phone}`).catch(() => toast.error("Couldn't open WhatsApp"))}
              />
            )}
            {isManager && <Contact icon="ellipsis-horizontal" label="More" onPress={openMore} />}
          </View>
          )}
          {!shop.phone && shop.connection !== 'connected' && (
            <Text style={styles.contactHint}>The shop’s phone number shows once you’re connected.</Text>
          )}
        </View>

        {/* Connected? The one next step: send a request, wait, ask again, or order */}
        {!shop.blocked && (
          <ConnectionPanel
            shopName={shop.shopName}
            connection={shop.connection}
            requestedAt={shop.requestedAt}
            requestedByName={shop.requestedByName}
            respondedAt={shop.respondedAt}
            canManage={isManager}
            available={shop.available}
            busy={connect.busy === shop.vendorId}
            onRequest={() => setAsking(true)}
            onCancel={takeBack}
            onOrder={() => orderFromShop.open(shop.vendorId, shop.shopName)}
          />
        )}

        {hasHistory && (
        <>

        {/* Balance */}
        <View style={styles.balanceCard}>
          <Text style={styles.balanceLabel}>{owes ? 'You owe' : 'Balance'}</Text>
          <Text style={[styles.balanceAmount, owes ? styles.owed : styles.settled]} accessibilityLabel={owes ? `You owe ${formatPrice(balance.due)}` : 'All paid'}>
            {owes ? formatPrice(balance.due) : 'All paid'}
          </Text>
          {owes && (
            <Text style={orderStyles.muted}>
              On {balance.unpaidOrders} order{balance.unpaidOrders === 1 ? '' : 's'} · oldest are paid first
            </Text>
          )}
          <View style={styles.statsRow}>
            <Stat label="Bought" value={formatPrice(balance.billed)} />
            <View style={styles.statDivider} />
            <Stat label="Paid" value={formatPrice(balance.paid)} />
          </View>
          {isManager && owes && (
            <View style={styles.balanceActions}>
              <Button label="Record a payment" icon="checkmark-circle-outline" onPress={() => setPaying({})} />
              {!!shop.upiId && <Button label={`Pay ${formatPrice(balance.due)} by UPI`} kind="secondary" icon="phone-portrait-outline" onPress={payByUpi} />}
            </View>
          )}
          {!owes && balance.billed === 0 && <Text style={orderStyles.muted}>Nothing to pay yet. You owe a shop once you confirm what arrived.</Text>}
        </View>

        {/* Orders | Payments */}
        <View style={styles.segment} accessibilityRole="tablist">
          {(
            [
              { key: 'orders', label: 'Orders', n: orders.length },
              { key: 'payments', label: 'Payments', n: payments.length },
            ] as const
          ).map((t) => {
            const active = tab === t.key
            return (
              <Pressable
                key={t.key}
                onPress={() => setTab(t.key)}
                style={[styles.segmentItem, active && styles.segmentActive]}
                accessibilityRole="tab"
                accessibilityState={{ selected: active }}
              >
                <Text style={[styles.segmentText, active && styles.segmentTextActive]}>{t.label}</Text>
                {t.n > 0 && (
                  <View style={styles.count}>
                    <Text style={styles.countText}>{t.n}</Text>
                  </View>
                )}
              </Pressable>
            )
          })}
        </View>

        {tab === 'orders' ? (
          orders.length === 0 ? (
            <Text style={styles.emptyText}>No orders with this shop yet.</Text>
          ) : (
            <View style={styles.list}>
              {orders.map((o, i) => (
                <OrderRow
                  key={o._id}
                  order={o}
                  last={i === orders.length - 1}
                  onOpen={() => router.push(orderHref(o._id))}
                  onPay={isManager && o.due > 0 ? () => setPaying({ order: o }) : undefined}
                />
              ))}
            </View>
          )
        ) : payments.length === 0 ? (
          <Text style={styles.emptyText}>No payments recorded yet.</Text>
        ) : (
          <View style={styles.list}>
            {payments.map((p, i) => (
              <View key={`${p.orderId}-${p.at}-${i}`} style={[styles.row, i < payments.length - 1 && styles.rowDivider]}>
                <View style={styles.payIcon}>
                  <Ionicons name={PAYMENT_METHODS.find((m) => m.key === p.method)?.icon ?? 'wallet-outline'} size={18} color={Colors.successText} />
                </View>
                <View style={styles.flex}>
                  <Text style={styles.rowTitle}>{formatPrice(p.amount)}</Text>
                  <Text style={orderStyles.muted} numberOfLines={1}>
                    {p.atReceipt ? 'Paid at delivery' : methodLabel(p.method)} · {p.orderNo}
                  </Text>
                  {!!p.note && (
                    <Text style={styles.note} numberOfLines={2}>
                      {p.note}
                    </Text>
                  )}
                </View>
                <View style={styles.rowRight}>
                  <Text style={orderStyles.muted}>{formatOrderDate(p.at)}</Text>
                  {!!p.byName && (
                    <Text style={styles.byName} numberOfLines={1}>
                      {p.byName}
                    </Text>
                  )}
                </View>
              </View>
            ))}
          </View>
        )}
        </>
        )}
      </ScrollView>

      <ConnectSheet
        visible={asking}
        shopName={shop.shopName}
        address={address ?? undefined}
        busy={connect.busy === shop.vendorId}
        onClose={() => setAsking(false)}
        onSend={sendRequest}
      />
      {orderFromShop.picker}

      {paying && !!clientId && (
        <PaymentSheet
          clientId={clientId}
          shop={shop}
          due={paying.order ? paying.order.due : balance.due}
          order={paying.order}
          initialMethod={paying.method}
          onClose={() => setPaying(null)}
          onSaved={() => {
            setPaying(null)
            setTab('payments')
            load()
          }}
          onRefresh={load}
        />
      )}
    </SafeAreaView>
  )
}

function Contact({ icon, label, onPress }: { icon: keyof typeof Ionicons.glyphMap; label: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={({ pressed }) => [styles.contact, pressed && styles.pressed]} accessibilityRole="button" accessibilityLabel={label}>
      <Ionicons name={icon} size={18} color={Colors.primaryText} />
      <Text style={styles.contactText}>{label}</Text>
    </Pressable>
  )
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.stat}>
      <Text style={styles.statLabel}>{label}</Text>
      <Text style={styles.statValue}>{value}</Text>
    </View>
  )
}

function OrderRow({ order: o, last, onOpen, onPay }: { order: Order; last: boolean; onOpen: () => void; onPay?: () => void }) {
  const received = o.billed > 0
  return (
    <Pressable
      onPress={onOpen}
      style={({ pressed }) => [styles.row, !last && styles.rowDivider, pressed && styles.rowPressed]}
      accessibilityRole="button"
      accessibilityLabel={`${o.orderNo}, ${formatPrice(o.grand)}${o.due > 0 ? `, ${formatPrice(o.due)} due` : ''}. Opens the order`}
    >
      <View style={styles.flex}>
        <View style={styles.rowHead}>
          <Text style={styles.rowTitle}>{o.orderNo}</Text>
          <StatusPill status={o.status} />
        </View>
        <Text style={orderStyles.muted} numberOfLines={1}>
          {[o.projectName, formatOrderDate(o.createdAt)].filter(Boolean).join(' · ')}
        </Text>
      </View>
      <View style={styles.rowRight}>
        <Text style={styles.rowAmount}>{formatPrice(o.grand)}</Text>
        {!received ? (
          <Text style={orderStyles.muted}>Not received</Text>
        ) : o.due > 0 ? (
          onPay ? (
            <Pressable onPress={onPay} hitSlop={8} style={styles.duePill} accessibilityRole="button" accessibilityLabel={`Pay ${formatPrice(o.due)} for ${o.orderNo}`}>
              <Text style={styles.duePillText}>{formatPrice(o.due)} due · Pay</Text>
            </Pressable>
          ) : (
            <Text style={styles.dueText}>{formatPrice(o.due)} due</Text>
          )
        ) : (
          <Text style={styles.paidText}>Paid</Text>
        )}
      </View>
    </Pressable>
  )
}

function PaymentSheet({
  clientId,
  shop,
  due,
  order,
  initialMethod,
  onClose,
  onSaved,
  onRefresh,
}: {
  clientId: string
  shop: SupplierAccount['shop']
  /** paise owed on what this payment covers */
  due: number
  order?: Order
  initialMethod?: PaymentMethod
  onClose: () => void
  onSaved: () => void
  /** reloads the amounts from the server after a refused or unanswered payment */
  onRefresh: () => void
}) {
  const insets = useSafeAreaInsets()
  const dueRupees = due / 100
  const [amount, setAmount] = useState(String(Number.isInteger(dueRupees) ? dueRupees : dueRupees.toFixed(2)))
  const [method, setMethod] = useState<PaymentMethod | null>(initialMethod ?? null)
  const [note, setNote] = useState('')
  const [fieldError, setFieldError] = useState<{ field: string; message: string } | null>(null)
  const [saving, setSaving] = useState(false)
  const savingRef = useRef(false)

  const value = Number(amount.replace(/,/g, ''))

  const save = async () => {
    if (!Number.isFinite(value) || value <= 0) return setFieldError({ field: 'amount', message: 'Enter the amount you paid' })
    if (Math.round(value * 100) > due) return setFieldError({ field: 'amount', message: `You owe ${formatPrice(due)}. Enter that or less.` })
    if (!method) return setFieldError({ field: 'method', message: 'Choose how you paid' })
    // Set at once, so a double tap can't send two payments (no requestId until Steps 9 and 15)
    if (savingRef.current) return
    savingRef.current = true
    setFieldError(null)
    setSaving(true)
    const res = await recordSupplierPayment(clientId, shop.vendorId, {
      amount: value,
      method,
      ...(note.trim() ? { note: note.trim() } : {}),
      ...(order ? { orderId: order._id } : {}),
    })
    savingRef.current = false
    setSaving(false)
    if (!res.success) {
      if (res.status === undefined) {
        // No answer: it may have been saved. Never retry by itself.
        signalError(PAYMENT_UNKNOWN_MESSAGE)
        onClose()
      } else if (res.field) setFieldError({ field: res.field, message: res.error })
      else signalError(res.error)
      // The amounts may have changed (a busy order, a site payment copied first)
      onRefresh()
      return
    }
    signalSuccess(res.message ?? 'Payment recorded')
    for (const w of answerWarnings(res)) toast.warning(w)
    onSaved()
  }

  return (
    <Modal visible animationType="slide" onRequestClose={onClose} presentationStyle="pageSheet">
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={[styles.safe, { paddingTop: Platform.OS === 'android' ? insets.top : 0 }]}
      >
        <View style={styles.sheetHead}>
          <Text style={styles.sheetTitle}>Record a payment</Text>
          <Pressable onPress={onClose} hitSlop={8} accessibilityRole="button" accessibilityLabel="Close">
            <Ionicons name="close" size={26} color={Colors.textSecondary} />
          </Pressable>
        </View>
        <ScrollView contentContainerStyle={styles.sheetBody} keyboardShouldPersistTaps="handled">
          <View style={styles.sheetSummary}>
            <Text style={orderStyles.muted}>To {shop.shopName}</Text>
            <Text style={styles.sheetDue}>{formatPrice(due)} owed</Text>
            <Text style={orderStyles.muted}>{order ? `For order ${order.orderNo}` : 'Goes to the oldest unpaid orders first'}</Text>
          </View>

          <Text style={orderStyles.label}>Amount paid (₹)</Text>
          <TextInput
            value={amount}
            onChangeText={(t) => {
              setAmount(t.replace(/[^0-9.]/g, ''))
              if (fieldError?.field === 'amount') setFieldError(null)
            }}
            keyboardType="decimal-pad"
            style={[orderStyles.input, styles.amountInput, fieldError?.field === 'amount' && styles.inputError]}
            accessibilityLabel="Amount paid in rupees"
            selectTextOnFocus
          />
          <View style={styles.quickRow}>
            <QuickChip label={`Full ${formatPrice(due)}`} active={Math.round(value * 100) === due} onPress={() => setAmount(String(dueRupees))} />
            {due >= 200 && <QuickChip label="Half" active={false} onPress={() => setAmount(String(Math.round(dueRupees / 2)))} />}
          </View>
          {fieldError?.field === 'amount' && <Text style={orderStyles.error}>{fieldError.message}</Text>}

          <Text style={orderStyles.label}>Paid by</Text>
          <View style={styles.methods} accessibilityRole="radiogroup">
            {PAYMENT_METHODS.map((m) => {
              const active = method === m.key
              return (
                <Pressable
                  key={m.key}
                  onPress={() => {
                    setMethod(m.key)
                    if (fieldError?.field === 'method') setFieldError(null)
                  }}
                  style={[styles.method, active && styles.methodActive]}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: active }}
                >
                  <Ionicons name={m.icon} size={18} color={active ? Colors.onPrimary : Colors.primaryText} />
                  <Text style={[styles.methodText, active && styles.methodTextActive]}>{m.label}</Text>
                </Pressable>
              )
            })}
          </View>
          {fieldError?.field === 'method' && <Text style={orderStyles.error}>{fieldError.message}</Text>}

          <Text style={orderStyles.label}>Note (optional)</Text>
          <TextInput
            value={note}
            onChangeText={setNote}
            placeholder="UPI reference, cheque no., who took the cash…"
            placeholderTextColor={Colors.textTertiary}
            style={orderStyles.input}
            maxLength={300}
            accessibilityLabel="Note"
          />

          <View style={styles.infoBox}>
            <Ionicons name="information-circle-outline" size={18} color={Colors.textSecondary} />
            <Text style={styles.infoText}>
              Xsite only records the payment; no money is sent. The shop is told, and your project&apos;s material costs and payment reminders are updated.
            </Text>
          </View>
        </ScrollView>
        <View style={[styles.sheetFooter, { paddingBottom: insets.bottom + Spacing.sm }]}>
          <Button label={value > 0 ? `Record ${formatPrice(Math.round(value * 100))} paid` : 'Record payment'} busy={saving} onPress={save} />
        </View>
      </KeyboardAvoidingView>
    </Modal>
  )
}

function QuickChip({ label, active, onPress }: { label: string; active: boolean; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={[styles.quick, active && styles.quickActive]} accessibilityRole="button" accessibilityState={{ selected: active }}>
      <Text style={[styles.quickText, active && styles.quickTextActive]}>{label}</Text>
    </Pressable>
  )
}

const styles = themed(() =>
  StyleSheet.create({
    safe: { flex: 1, backgroundColor: Colors.background },
    flex: { flex: 1 },
    content: { padding: Spacing.md, paddingTop: Spacing.xs, gap: Spacing.sm, paddingBottom: Spacing.xl },
    loading: { marginTop: Spacing.xl },
    center: { alignItems: 'center', padding: Spacing.lg, gap: Spacing.sm },
    centerText: { ...Type.subhead, color: Colors.textSecondary, textAlign: 'center' },
    retry: { paddingHorizontal: Spacing.md, minHeight: 40, justifyContent: 'center', borderRadius: Radius.full, backgroundColor: Colors.primaryLight },
    retryText: { ...Type.subhead, fontWeight: '700', color: Colors.primaryText },
    pressed: { opacity: 0.75 },
    headerIcon: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },

    shopCard: {
      backgroundColor: Colors.surface,
      borderRadius: Radius.lg,
      borderWidth: 1,
      borderColor: Colors.border,
      padding: Spacing.md,
      gap: Spacing.sm,
    },
    shopTop: { flexDirection: 'row', gap: Spacing.sm, alignItems: 'flex-start' },
    avatar: { width: 48, height: 48, borderRadius: Radius.md, backgroundColor: Colors.primaryLight, alignItems: 'center', justifyContent: 'center' },
    avatarMuted: { backgroundColor: Colors.fill },
    shopName: { ...Type.title3, color: Colors.textPrimary },
    flag: { flexDirection: 'row', alignItems: 'center', gap: Spacing.xs, backgroundColor: Colors.warningLight, borderRadius: Radius.md, padding: Spacing.xs, paddingHorizontal: Spacing.sm },
    flagText: { ...Type.footnote, fontWeight: '600', color: Colors.warningText },
    contactRow: { flexDirection: 'row', gap: Spacing.xs },
    contactHint: { ...Type.footnote, color: Colors.textTertiary },
    addressRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 3, marginTop: 2 },
    addressText: { ...Type.footnote, color: Colors.textPrimary, flex: 1 },
    contact: {
      flex: 1,
      minHeight: 44,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: Spacing.xs,
      borderRadius: Radius.md,
      backgroundColor: Colors.primaryLight,
    },
    contactText: { ...Type.subhead, fontWeight: '600', color: Colors.primaryText },

    balanceCard: {
      backgroundColor: Colors.surface,
      borderRadius: Radius.lg,
      borderWidth: 1,
      borderColor: Colors.border,
      padding: Spacing.md,
      gap: Spacing.xxs,
      ...Shadow.sm,
    },
    balanceLabel: { ...Type.footnote, fontWeight: '700', color: Colors.textSecondary, textTransform: 'uppercase', letterSpacing: 0.5 },
    balanceAmount: { ...Type.largeTitle },
    owed: { color: Colors.errorText },
    settled: { color: Colors.successText },
    statsRow: {
      flexDirection: 'row',
      alignItems: 'center',
      marginTop: Spacing.sm,
      paddingTop: Spacing.sm,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: Colors.separator,
    },
    stat: { flex: 1, gap: 2 },
    statDivider: { width: StyleSheet.hairlineWidth, alignSelf: 'stretch', backgroundColor: Colors.separator, marginHorizontal: Spacing.md },
    statLabel: { ...Type.caption1, color: Colors.textSecondary },
    statValue: { ...Type.headline, color: Colors.textPrimary },
    balanceActions: { gap: Spacing.xs, marginTop: Spacing.sm },

    segment: { flexDirection: 'row', backgroundColor: Colors.fill, borderRadius: Radius.md, padding: 3, marginTop: Spacing.xs },
    segmentItem: { flex: 1, minHeight: 38, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: Spacing.xs, borderRadius: Radius.sm },
    segmentActive: { backgroundColor: Colors.surface, ...Shadow.sm },
    segmentText: { ...Type.subhead, fontWeight: '600', color: Colors.textSecondary },
    segmentTextActive: { color: Colors.textPrimary },
    count: { minWidth: 20, height: 20, paddingHorizontal: Spacing.xs, borderRadius: Radius.full, backgroundColor: Colors.fillStrong, alignItems: 'center', justifyContent: 'center' },
    countText: { ...Type.caption2, fontWeight: '700', color: Colors.textSecondary },

    list: { backgroundColor: Colors.surface, borderRadius: Radius.lg, borderWidth: 1, borderColor: Colors.border, overflow: 'hidden' },
    row: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm, padding: Spacing.sm + Spacing.xxs },
    rowDivider: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: Colors.separator },
    rowPressed: { backgroundColor: Colors.fill },
    rowHead: { flexDirection: 'row', alignItems: 'center', gap: Spacing.xs, flexWrap: 'wrap', marginBottom: 2 },
    rowTitle: { ...Type.subhead, fontWeight: '700', color: Colors.textPrimary },
    rowRight: { alignItems: 'flex-end', gap: 4, maxWidth: 150 },
    rowAmount: { ...Type.subhead, fontWeight: '700', color: Colors.textPrimary },
    dueText: { ...Type.footnote, fontWeight: '600', color: Colors.errorText },
    paidText: { ...Type.footnote, fontWeight: '600', color: Colors.successText },
    duePill: { backgroundColor: Colors.errorLight, borderRadius: Radius.full, paddingHorizontal: Spacing.sm, paddingVertical: 4 },
    duePillText: { ...Type.caption1, fontWeight: '700', color: Colors.errorText },
    payIcon: { width: 36, height: 36, borderRadius: Radius.md, backgroundColor: Colors.successLight, alignItems: 'center', justifyContent: 'center' },
    note: { ...Type.footnote, color: Colors.textPrimary, marginTop: 2 },
    byName: { ...Type.caption1, color: Colors.textTertiary },
    emptyText: { ...Type.subhead, color: Colors.textSecondary, textAlign: 'center', paddingVertical: Spacing.lg },

    sheetHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: Spacing.md, paddingBottom: Spacing.xs },
    sheetTitle: { ...Type.title3, color: Colors.textPrimary },
    sheetBody: { padding: Spacing.md, paddingTop: 0 },
    sheetSummary: { backgroundColor: Colors.fill, borderRadius: Radius.md, padding: Spacing.sm, gap: 2 },
    sheetDue: { ...Type.title2, color: Colors.textPrimary },
    sheetFooter: { paddingHorizontal: Spacing.md, paddingTop: Spacing.sm, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: Colors.separator },
    amountInput: { ...Type.title2, minHeight: 56 },
    inputError: { borderColor: Colors.error },
    quickRow: { flexDirection: 'row', gap: Spacing.xs, marginTop: Spacing.xs },
    quick: { paddingHorizontal: Spacing.sm, minHeight: 32, justifyContent: 'center', borderRadius: Radius.full, borderWidth: 1, borderColor: Colors.border, backgroundColor: Colors.surface },
    quickActive: { backgroundColor: Colors.primaryLight, borderColor: Colors.primaryBorder },
    quickText: { ...Type.footnote, fontWeight: '600', color: Colors.textSecondary },
    quickTextActive: { color: Colors.primaryText },
    methods: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.xs },
    method: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Spacing.xs,
      minHeight: 44,
      paddingHorizontal: Spacing.sm + Spacing.xxs,
      borderRadius: Radius.md,
      borderWidth: 1,
      borderColor: Colors.primaryBorder,
      backgroundColor: Colors.surface,
    },
    methodActive: { backgroundColor: Colors.primary, borderColor: Colors.primary },
    methodText: { ...Type.subhead, fontWeight: '600', color: Colors.primaryText },
    methodTextActive: { color: Colors.onPrimary },
    infoBox: { flexDirection: 'row', gap: Spacing.xs, backgroundColor: Colors.fill, borderRadius: Radius.md, padding: Spacing.sm, marginTop: Spacing.md },
    infoText: { ...Type.footnote, color: Colors.textSecondary, flex: 1 },
  })
)
