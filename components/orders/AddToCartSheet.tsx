import { signalError } from '@/components/auth/AuthUI'
import StockStatusChip from '@/components/vendor/StockStatusChip'
import { Colors, Radius, Spacing, Type, themed } from '@/constants/theme'
import type { MarketplaceProduct } from '@/functions/marketplace'
import { formatPrice, formatQty } from '@/functions/vendorStock'
import { Ionicons } from '@expo/vector-icons'
import { Image } from 'expo-image'
import React, { useState } from 'react'
import { rawText, Text, TextInput, tr } from '@/i18n/native';
import { KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

// The sheet behind a product's Add button on Order material. Shows everything
// the builder needs to decide (price with GST, stock, specs, the shop's delivery
// terms) and asks how much, then adds that quantity to the cart:
//
//   [photo] Name · brand · grade · size          In stock
//   ₹380 / bag  incl. 18% GST
//   Specs · Shop, rating, distance, delivery, minimum order
//   Quantity   [−]  [ 50 ]  [+]    10 · 25 · 50 · 100
//   50 bags × ₹380 = ₹19,000
//   [ Add to cart · ₹19,000 ]
//
// Opened again for a product already in the cart, it edits that quantity.

/** Units sold only in whole numbers; the rest (tons, brass, kg…) take decimals */
const WHOLE_UNITS = new Set(['bags', 'pieces', 'boxes', 'sheets'])

/** Quick picks per unit, in that unit */
const PRESETS: Record<string, number[]> = {
  bags: [10, 25, 50, 100],
  pieces: [50, 100, 500, 1000],
  boxes: [5, 10, 20, 50],
  sheets: [5, 10, 25, 50],
  tons: [1, 2, 5, 10],
  brass: [1, 2, 3, 5],
  kg: [50, 100, 500, 1000],
  'cubic feet': [50, 100, 200, 500],
  'cubic meter': [1, 2, 5, 10],
  liters: [5, 10, 20, 50],
  sqft: [100, 250, 500, 1000],
  meter: [10, 50, 100, 500],
}
const DEFAULT_PRESETS = [1, 5, 10, 25]

/** Same cap as the API (vendorProductInput MAX_QTY) */
const MAX_QTY = 10_000_000

const SINGULAR: Record<string, string> = { bags: 'bag', pieces: 'piece', boxes: 'box', sheets: 'sheet', tons: 'ton', liters: 'liter', meter: 'meter' }
/** "1 bag", "2.5 tons", "10 bags" */
export const qtyWithUnit = (qty: number, unit: string) => `${formatQty(qty)} ${qty === 1 ? (SINGULAR[unit] ?? unit) : unit}`
/** "bag" for a price per unit */
const perUnit = (unit: string) => SINGULAR[unit] ?? unit

const parseQty = (text: string) => {
  const clean = text.replace(',', '.').trim()
  if (!clean) return NaN
  const n = Number(clean)
  return Number.isFinite(n) ? Math.round(n * 1000) / 1000 : NaN
}

/** The GST part of a price that includes it */
const gstPart = (withGst: number, rate: number) => (rate > 0 ? Math.round(withGst - (withGst * 100) / (100 + rate)) : 0)

const distanceLabel = (km: number | null) => (km === null ? null : km < 1 ? 'under 1 km away' : `${Math.round(km)} km away`)

const asOfLabel = (iso: string | null) => {
  if (!iso) return null
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return null
  const days = Math.floor((Date.now() - d.getTime()) / 86_400_000)
  if (days <= 0) return 'Price updated today'
  if (days === 1) return 'Price updated yesterday'
  if (days < 30) return `Price updated ${days} days ago`
  return `Price updated ${d.toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}`
}

type Props = {
  /** null hides the sheet */
  product: MarketplaceProduct | null
  /** Quantity already in the cart, to edit it */
  inCart?: string
  /** The cart holds another shop's items: adding this starts a new cart */
  otherShopInCart?: string | null
  onClose: () => void
  onConfirm: (product: MarketplaceProduct, qty: string) => void
  onRemove?: (product: MarketplaceProduct) => void
}

export default function AddToCartSheet({ product, ...props }: Props) {
  if (!product) return null
  // A new key per product, so the quantity starts fresh each time
  return <Sheet key={product.productId} product={product} {...props} />
}

function Sheet({ product: p, inCart, otherShopInCart, onClose, onConfirm, onRemove }: Props & { product: MarketplaceProduct }) {
  const insets = useSafeAreaInsets()
  const whole = WHOLE_UNITS.has(p.unit)
  const presets = PRESETS[p.unit] ?? DEFAULT_PRESETS
  const [text, setText] = useState(inCart ?? '')
  const [touched, setTouched] = useState(!!inCart)
  const qty = parseQty(text)
  const out = p.availability === 'out'

  const problem = (() => {
    if (!text.trim()) return 'Enter how much you need'
    if (!Number.isFinite(qty) || qty <= 0) return 'Enter a quantity above 0'
    if (qty > MAX_QTY) return 'That quantity is too large'
    if (whole && !Number.isInteger(qty)) return `${p.unit[0].toUpperCase()}${p.unit.slice(1)} are counted in whole numbers`
    return null
  })()

  const total = problem ? 0 : Math.round(p.price.withGst * qty)
  const gst = gstPart(total, p.price.gstRate)
  const detail = [p.brand, p.grade, p.size].filter(Boolean).join(' · ')
  const category = [p.category, p.subcategory].filter(Boolean).join(' › ')
  const specs = Object.entries(p.specs ?? {}).filter(([k, v]) => k && v)
  const shopFacts = [p.ratingCount > 0 ? `★ ${p.ratingAvg.toFixed(1)} (${p.ratingCount})` : p.isNew ? 'New on Xsite' : null, distanceLabel(p.distanceKm)].filter(Boolean)
  const asOf = asOfLabel(p.price.asOf)

  const step = (dir: 1 | -1) => {
    const by = whole ? 1 : qty >= 10 ? 1 : 0.5
    const base = Number.isFinite(qty) ? qty : 0
    const next = Math.max(0, Math.round((base + dir * by) * 1000) / 1000)
    setText(next > 0 ? String(next) : '')
    setTouched(true)
  }

  const confirm = () => {
    setTouched(true)
    if (problem) {
      signalError(problem)
      return
    }
    onConfirm(p, String(qty))
  }

  const actionLabel = out
    ? 'Out of stock'
    : inCart
      ? `Update cart${total ? ` · ${formatPrice(total)}` : ''}`
      : otherShopInCart
        ? `Start new cart${total ? ` · ${formatPrice(total)}` : ''}`
        : `Add to cart${total ? ` · ${formatPrice(total)}` : ''}`

  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.wrap}>
        <Pressable style={styles.scrim} onPress={onClose} accessibilityRole="button" accessibilityLabel={tr("Close")} />
        <View style={styles.sheet}>
          <View style={styles.grabber} />
          <View style={styles.head}>
            <View style={styles.thumb}>
              {p.image ? (
                <Image source={{ uri: p.image }} style={styles.thumbImage} contentFit="cover" accessibilityLabel={tr(`Photo of ${p.name}`)} />
              ) : (
                <Ionicons name="cube-outline" size={30} color={Colors.primaryText} />
              )}
            </View>
            <View style={styles.flex}>
              <Text style={styles.title} accessibilityRole="header" numberOfLines={2}>
                {rawText(p.name)}
              </Text>
              {!!detail && <Text style={styles.detail}>{detail}</Text>}
              {!!category && <Text style={styles.category}>{category}</Text>}
            </View>
            <Pressable onPress={onClose} hitSlop={10} style={styles.close} accessibilityRole="button" accessibilityLabel={tr("Close")}>
              <Ionicons name="close" size={20} color={Colors.textSecondary} />
            </Pressable>
          </View>

          <ScrollView style={styles.scroll} contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled" bounces={false}>
            {/* Price */}
            <View style={styles.priceCard}>
              <View style={styles.flex}>
                <Text style={styles.price}>
                  {formatPrice(p.price.withGst)}
                  <Text style={styles.priceUnit}> / {perUnit(p.unit)}</Text>
                </Text>
                <Text style={styles.priceNote}>
                  {p.price.gstRate > 0 ? `Includes ${p.price.gstRate}% GST` : 'No GST'}
                  {!p.price.inclGst && p.price.gstRate > 0 ? ` · ${formatPrice(p.price.amount)} + GST` : ''}
                </Text>
                {!!asOf && <Text style={styles.asOf}>{asOf}</Text>}
              </View>
              <StockStatusChip status={p.availability} />
            </View>
            {p.availability === 'low' && (
              <View style={[styles.notice, styles.noticeWarn]}>
                <Ionicons name="alert-circle" size={16} color={Colors.warningText} />
                <Text style={[styles.noticeText, { color: Colors.warningText }]}>Low stock. The shop confirms how much it can send when it accepts.</Text>
              </View>
            )}

            {/* Specs */}
            {specs.length > 0 && (
              <View style={styles.group}>
                <Text style={styles.label}>Details</Text>
                <View style={styles.table}>
                  {specs.map(([k, v], i) => (
                    <View key={k} style={[styles.row, i > 0 && styles.rowBorder]}>
                      <Text style={styles.rowKey}>{k}</Text>
                      <Text style={styles.rowValue}>{v}</Text>
                    </View>
                  ))}
                </View>
              </View>
            )}

            {/* Shop */}
            <View style={styles.group}>
              <Text style={styles.label}>Sold by</Text>
              <View style={styles.table}>
                <View style={styles.row}>
                  <View style={styles.shopIcon}>
                    <Ionicons name="storefront" size={16} color={Colors.primaryText} />
                  </View>
                  <View style={styles.flex}>
                    <View style={styles.shopNameRow}>
                      {p.isFavourite && <Ionicons name="star" size={13} color={Colors.warning} />}
                      <Text style={styles.shopName} numberOfLines={1}>
                        {rawText(p.shopName)}
                      </Text>
                    </View>
                    {shopFacts.length > 0 && <Text style={styles.muted}>{shopFacts.join(' · ')}</Text>}
                  </View>
                </View>
                <View style={[styles.row, styles.rowBorder]}>
                  <Text style={styles.rowKey}>Delivery</Text>
                  <Text style={styles.rowValue}>{p.deliveryCharge > 0 ? `${formatPrice(p.deliveryCharge)} per order` : 'Free'}</Text>
                </View>
                <View style={[styles.row, styles.rowBorder]}>
                  <Text style={styles.rowKey}>Minimum order</Text>
                  <Text style={styles.rowValue}>{p.minOrderValue > 0 ? formatPrice(p.minOrderValue) : 'None'}</Text>
                </View>
              </View>
            </View>

            {/* Quantity */}
            {!out && (
              <View style={styles.group}>
                <Text style={styles.label}>How much do you need? ({p.unit})</Text>
                <View style={styles.stepper}>
                  <Pressable
                    onPress={() => step(-1)}
                    disabled={!Number.isFinite(qty) || qty <= 0}
                    style={({ pressed }) => [styles.stepButton, pressed && styles.pressed, (!Number.isFinite(qty) || qty <= 0) && styles.stepDisabled]}
                    accessibilityRole="button"
                    accessibilityLabel={tr("Less")}
                  >
                    <Ionicons name="remove" size={22} color={Colors.textPrimary} />
                  </Pressable>
                  <View style={[styles.qtyField, touched && !!problem && styles.qtyFieldError]}>
                    <TextInput
                      value={text}
                      onChangeText={(t) => {
                        setText(t.replace(/[^0-9.,]/g, ''))
                        setTouched(true)
                      }}
                      placeholder="0"
                      placeholderTextColor={Colors.textTertiary}
                      keyboardType={whole ? 'number-pad' : 'decimal-pad'}
                      style={styles.qtyInput}
                      maxLength={10}
                      selectTextOnFocus
                      returnKeyType="done"
                      onSubmitEditing={confirm}
                      accessibilityLabel={tr(`Quantity in ${p.unit}`)}
                    />
                    <Text style={styles.qtyUnit}>{p.unit}</Text>
                  </View>
                  <Pressable
                    onPress={() => step(1)}
                    style={({ pressed }) => [styles.stepButton, styles.stepPlus, pressed && styles.pressed]}
                    accessibilityRole="button"
                    accessibilityLabel={tr("More")}
                  >
                    <Ionicons name="add" size={22} color={Colors.onPrimary} />
                  </Pressable>
                </View>
                <View style={styles.presets}>
                  {presets.map((n) => {
                    const active = qty === n
                    return (
                      <Pressable
                        key={n}
                        onPress={() => {
                          setText(String(n))
                          setTouched(true)
                        }}
                        style={[styles.preset, active && styles.presetActive]}
                        accessibilityRole="button"
                        accessibilityState={{ selected: active }}
                        accessibilityLabel={tr(qtyWithUnit(n, p.unit))}
                      >
                        <Text style={[styles.presetText, active && styles.presetTextActive]}>{formatQty(n)}</Text>
                      </Pressable>
                    )
                  })}
                </View>
                {touched && !!problem && <Text style={styles.error}>{problem}</Text>}
              </View>
            )}

            {/* Cost */}
            {!out && !problem && (
              <View style={styles.cost}>
                <View style={styles.costRow}>
                  <Text style={styles.muted}>
                    {qtyWithUnit(qty, p.unit)} × {formatPrice(p.price.withGst)}
                  </Text>
                  <Text style={styles.costTotal}>{formatPrice(total)}</Text>
                </View>
                {gst > 0 && <Text style={styles.costNote}>Includes {formatPrice(gst)} GST</Text>}
                {p.minOrderValue > 0 && total < p.minOrderValue && (
                  <Text style={styles.costWarn}>
                    {rawText(p.shopName)} needs an order of at least {formatPrice(p.minOrderValue)}. You can add more items before you place it.
                  </Text>
                )}
                <Text style={styles.costNote}>Delivery is added once per order. The shop&apos;s price when you place the order is used.</Text>
              </View>
            )}

            {!!otherShopInCart && !inCart && !out && (
              <View style={[styles.notice, styles.noticeInfo]}>
                <Ionicons name="information-circle" size={16} color={Colors.primaryText} />
                <Text style={[styles.noticeText, { color: Colors.primaryText }]}>
                  Your cart has items from {otherShopInCart}. One order goes to one shop, so adding this starts a new cart.
                </Text>
              </View>
            )}
          </ScrollView>

          <View style={[styles.foot, { paddingBottom: insets.bottom + Spacing.sm }]}>
            {!!inCart && !!onRemove && (
              <Pressable onPress={() => onRemove(p)} style={styles.remove} accessibilityRole="button" accessibilityLabel={tr(`Remove ${p.name} from the cart`)}>
                <Ionicons name="trash-outline" size={20} color={Colors.errorText} />
              </Pressable>
            )}
            <Pressable
              onPress={confirm}
              disabled={out}
              style={({ pressed }) => [styles.primary, out && styles.primaryDisabled, pressed && styles.pressed]}
              accessibilityRole="button"
              accessibilityLabel={tr(actionLabel)}
            >
              <Ionicons name={out ? 'close-circle-outline' : inCart ? 'checkmark' : 'cart'} size={18} color={out ? Colors.textSecondary : Colors.onPrimary} />
              <Text style={[styles.primaryText, out && styles.primaryTextDisabled]} numberOfLines={1}>
                {actionLabel}
              </Text>
            </Pressable>
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  )
}

const styles = themed(() =>
  StyleSheet.create({
    wrap: { flex: 1, justifyContent: 'flex-end' },
    scrim: { ...StyleSheet.absoluteFill, backgroundColor: Colors.overlay },
    sheet: { backgroundColor: Colors.surfaceElevated, borderTopLeftRadius: Radius.xxl, borderTopRightRadius: Radius.xxl, maxHeight: '90%' },
    grabber: { alignSelf: 'center', width: 40, height: 5, borderRadius: 3, backgroundColor: Colors.separator, marginTop: Spacing.xs },
    flex: { flex: 1 },
    pressed: { opacity: 0.75 },

    head: { flexDirection: 'row', alignItems: 'flex-start', gap: Spacing.sm, paddingHorizontal: Spacing.md, paddingTop: Spacing.sm, paddingBottom: Spacing.sm },
    thumb: { width: 64, height: 64, borderRadius: Radius.lg, backgroundColor: Colors.primaryLight, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
    thumbImage: { width: '100%', height: '100%' },
    title: { ...Type.title3, color: Colors.textPrimary },
    detail: { ...Type.subhead, color: Colors.textSecondary, marginTop: 2 },
    category: { ...Type.caption1, color: Colors.textTertiary, marginTop: 2 },
    close: { width: 32, height: 32, borderRadius: 16, backgroundColor: Colors.fill, alignItems: 'center', justifyContent: 'center' },

    scroll: { flexGrow: 0 },
    body: { paddingHorizontal: Spacing.md, paddingBottom: Spacing.md, gap: Spacing.md },

    priceCard: { flexDirection: 'row', alignItems: 'flex-start', gap: Spacing.sm, padding: Spacing.md, borderRadius: Radius.lg, backgroundColor: Colors.primaryLight },
    price: { ...Type.title1, color: Colors.textPrimary },
    priceUnit: { ...Type.callout, color: Colors.textSecondary, fontWeight: '600' },
    priceNote: { ...Type.footnote, color: Colors.textSecondary, marginTop: 2 },
    asOf: { ...Type.caption1, color: Colors.textTertiary, marginTop: 2 },

    notice: { flexDirection: 'row', alignItems: 'flex-start', gap: Spacing.xs, padding: Spacing.sm, borderRadius: Radius.md, marginTop: -Spacing.xs },
    noticeWarn: { backgroundColor: Colors.warningLight },
    noticeInfo: { backgroundColor: Colors.primaryLight, marginTop: 0 },
    noticeText: { ...Type.footnote, fontWeight: '600', flex: 1 },

    group: { gap: Spacing.xs },
    label: { ...Type.footnote, fontWeight: '700', color: Colors.textSecondary, textTransform: 'uppercase', letterSpacing: 0.4 },
    table: { borderRadius: Radius.lg, borderWidth: 1, borderColor: Colors.border, backgroundColor: Colors.surface },
    row: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm, paddingHorizontal: Spacing.md, minHeight: 44, paddingVertical: Spacing.xs },
    rowBorder: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: Colors.separator },
    rowKey: { ...Type.subhead, color: Colors.textSecondary, flex: 1 },
    rowValue: { ...Type.subhead, fontWeight: '600', color: Colors.textPrimary, textAlign: 'right', flexShrink: 1 },
    shopIcon: { width: 32, height: 32, borderRadius: 16, backgroundColor: Colors.primaryLight, alignItems: 'center', justifyContent: 'center' },
    shopNameRow: { flexDirection: 'row', alignItems: 'center', gap: 4 },
    shopName: { ...Type.headline, color: Colors.textPrimary, flexShrink: 1 },
    muted: { ...Type.footnote, color: Colors.textSecondary },

    stepper: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm },
    stepButton: { width: 52, height: 52, borderRadius: Radius.lg, backgroundColor: Colors.fill, alignItems: 'center', justifyContent: 'center' },
    stepPlus: { backgroundColor: Colors.primary },
    stepDisabled: { opacity: 0.4 },
    qtyField: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: Spacing.xxs,
      height: 52,
      borderRadius: Radius.lg,
      borderWidth: 1.5,
      borderColor: Colors.border,
      backgroundColor: Colors.surface,
      paddingHorizontal: Spacing.sm,
    },
    qtyFieldError: { borderColor: Colors.errorText },
    qtyInput: { ...Type.title2, color: Colors.textPrimary, textAlign: 'center', minWidth: 48, paddingVertical: 0 },
    qtyUnit: { ...Type.subhead, color: Colors.textSecondary },
    presets: { flexDirection: 'row', gap: Spacing.xs },
    preset: { flex: 1, minHeight: 38, borderRadius: Radius.full, borderWidth: 1, borderColor: Colors.border, backgroundColor: Colors.surface, alignItems: 'center', justifyContent: 'center' },
    presetActive: { backgroundColor: Colors.primary, borderColor: Colors.primary },
    presetText: { ...Type.subhead, fontWeight: '600', color: Colors.textPrimary },
    presetTextActive: { color: Colors.onPrimary },
    error: { ...Type.footnote, fontWeight: '600', color: Colors.errorText },

    cost: { padding: Spacing.md, borderRadius: Radius.lg, backgroundColor: Colors.surface, borderWidth: 1, borderColor: Colors.border, gap: 4 },
    costRow: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: Spacing.sm },
    costTotal: { ...Type.title3, color: Colors.textPrimary },
    costNote: { ...Type.caption1, color: Colors.textTertiary },
    costWarn: { ...Type.footnote, fontWeight: '600', color: Colors.warningText },

    foot: {
      flexDirection: 'row',
      gap: Spacing.sm,
      paddingHorizontal: Spacing.md,
      paddingTop: Spacing.sm,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: Colors.separator,
    },
    remove: { width: 52, height: 52, borderRadius: Radius.lg, backgroundColor: Colors.errorLight, alignItems: 'center', justifyContent: 'center' },
    primary: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: Spacing.xs, height: 52, borderRadius: Radius.lg, backgroundColor: Colors.primary },
    primaryDisabled: { backgroundColor: Colors.fill },
    primaryText: { ...Type.headline, color: Colors.onPrimary },
    primaryTextDisabled: { color: Colors.textSecondary },
  })
)
