import { signalError, signalSuccess } from '@/components/auth/AuthUI'
import { Colors, Radius, Spacing, Type, themed } from '@/constants/theme'
import { GST_RATES, adjustStock, formatPrice, formatQty, fromPaise, oneUnit, parseQtyInput, toPaise, type Product } from '@/functions/vendorStock'
import PriceTotals from '@/components/vendor/PriceTotals'
import { Ionicons } from '@expo/vector-icons'
import React, { useEffect, useState } from 'react'
import { rawText, Text, TextInput, toast, tr } from '@/i18n/native';
import {
  ActivityIndicator,
  Keyboard,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

// The small sheet behind the + / − buttons (Xsite-Vendor-Plan.md step 12):
//   Add       goods came in            → inward  +qty
//   Remove    sold outside, damaged     → adjust  −qty
//   Count     "I counted 40"            → adjust  (40 − on hand)
// Two taps from the Stock list: tap + or −, type the number, Save.
//
// Add also takes two prices per unit: what the shop paid (purchase price, only it
// sees this) and what builders pay (selling price). Stock plus a selling price puts
// the product on sale straight away.

export type QuantityMode = 'add' | 'remove' | 'count'

// Opened to add stock (the + button): Add only, no switch. Opened to take stock
// out (the − button): Remove and Set count.
const REDUCE_MODES: { key: QuantityMode; label: string }[] = [
  { key: 'remove', label: 'Remove' },
  { key: 'count', label: 'Set count' },
]

const REMOVE_REASONS = ['Sold at shop', 'Damaged', 'Used', 'Count correction']

type SheetProps = {
  initialMode?: QuantityMode
  onClose: () => void
  onSaved: (product: Product) => void
}

export default function QuantitySheet({ product, ...props }: SheetProps & { /** null hides the sheet */ product: Product | null }) {
  if (!product) return null
  // A new key each time it opens, so every sheet starts empty
  return <Sheet key={`${product._id}:${props.initialMode}`} product={product} {...props} />
}

/** True while the on-screen keyboard is up */
function useKeyboardOpen() {
  const [open, setOpen] = useState(false)
  useEffect(() => {
    // iOS has "will" events (in step with the animation); Android only "did"
    const show = Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow'
    const hide = Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide'
    const subs = [Keyboard.addListener(show, () => setOpen(true)), Keyboard.addListener(hide, () => setOpen(false))]
    return () => subs.forEach((s) => s.remove())
  }, [])
  return open
}

function Sheet({ product, initialMode = 'add', onClose, onSaved }: SheetProps & { product: Product }) {
  const insets = useSafeAreaInsets()
  const [mode, setMode] = useState<QuantityMode>(initialMode)
  const [text, setText] = useState('')
  const [reason, setReason] = useState<string | null>(null)
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const keyboardOpen = useKeyboardOpen()
  // Prices per unit, in rupees as typed; start from what's saved
  const [buyText, setBuyText] = useState(fromPaise(product.purchasePrice?.amount ?? null))
  const [sellText, setSellText] = useState(fromPaise(product.price.amount))
  const [gst, setGst] = useState<number>(product.price.gstRate)
  const [priceError, setPriceError] = useState<{ field: 'buy' | 'sell'; message: string } | null>(null)

  const buy = toPaise(buyText)
  const sell = toPaise(sellText)
  const perUnit = oneUnit(product.unit)

  const n = parseQtyInput(text)
  const valid = Number.isFinite(n) && (mode === 'count' ? n >= 0 : n > 0)
  const delta = !valid ? 0 : mode === 'add' ? n : mode === 'remove' ? -n : n - product.qtyOnHand
  const after = product.qtyOnHand + delta
  const belowReserved = after < product.qtyReserved

  const save = async () => {
    if (!valid) {
      setError(mode === 'count' ? 'Enter the number you counted.' : 'Enter a number more than 0.')
      return
    }
    if (delta === 0) {
      onClose()
      return
    }
    if (belowReserved) {
      setError(`${formatQty(product.qtyReserved)} ${product.unit} is held for open orders, so stock can't go below that.`)
      return
    }
    // Prices only go with stock coming in
    let prices: { purchasePrice?: number; sellingPrice?: number } = {}
    if (mode === 'add') {
      if (buy !== null && Number.isNaN(buy)) {
        setPriceError({ field: 'buy', message: 'Enter the purchase price in rupees, like 350 or 350.50.' })
        return
      }
      if (sell !== null && (Number.isNaN(sell) || sell === 0)) {
        setPriceError({ field: 'sell', message: 'Enter the selling price in rupees, more than 0.' })
        return
      }
      prices = {
        ...(buy !== null ? { purchasePrice: buy } : {}),
        // Only when it changed, so the price's "as of" date stays honest
        ...(sell !== null && sell !== product.price.amount ? { sellingPrice: sell } : {}),
        ...(gst !== product.price.gstRate ? { gstRate: gst } : {}),
      }
    }
    setSaving(true)
    try {
      const note =
        mode === 'add' ? undefined : mode === 'count' ? `Counted ${formatQty(n)} ${product.unit}` : reason ?? undefined
      const result = await adjustStock({
        productId: product._id,
        type: mode === 'add' ? 'inward' : 'adjust',
        qty: Math.round(delta * 1000) / 1000,
        note,
        ...prices,
      })
      if (!result.success) {
        if (result.field === 'purchasePrice' || result.field === 'sellingPrice') {
          setPriceError({ field: result.field === 'purchasePrice' ? 'buy' : 'sell', message: result.error })
        } else setError(result.error)
        signalError(result.error)
        return
      }
      const saved = result.data.product
      const onSale = saved.price.amount !== null && saved.qtyFree > 0
      signalSuccess('Stock updated')
      toast.success(`${product.name}: ${formatQty(saved.qtyOnHand)} ${product.unit}`, {
        description:
          mode !== 'add'
            ? undefined
            : onSale
              ? `On sale to builders at ${formatPrice(saved.price.amount)} per ${perUnit}.`
              : 'Add a selling price so builders can see and order it.',
      })
      onSaved(result.data.product)
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      {/* "padding" on both platforms: Android is edge-to-edge (SDK 58), so the
          window no longer resizes for the keyboard and the sheet must lift itself */}
      <KeyboardAvoidingView style={[styles.flex, { paddingTop: insets.top + Spacing.lg }]} behavior="padding">
        <Pressable style={styles.scrim} onPress={onClose} accessibilityLabel={tr("Close")} accessibilityRole="button" />
        {/* The keyboard covers the home indicator, so its inset isn't needed while it's up */}
        <View style={[styles.sheet, { paddingBottom: (keyboardOpen ? 0 : insets.bottom) + Spacing.md }]}>
          <View style={styles.handle} />
          {/* Scrolls when the keyboard leaves too little room (small phones, large text).
              "handled" lets a tap on Save or a chip work without first closing the keyboard. */}
          <ScrollView style={styles.body} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false} bounces={false}>
            <Text style={styles.title} numberOfLines={2}>
              {rawText(product.name)}
            </Text>
            <Text style={styles.subtitle}>
              In stock: {formatQty(product.qtyOnHand)} {product.unit}
              {product.qtyReserved > 0 ? ` · ${formatQty(product.qtyReserved)} held for orders` : ''}
            </Text>

            {initialMode === 'add' ? (
              <View style={styles.addBadge}>
                <Ionicons name="add-circle" size={18} color={Colors.successText} />
                <Text style={styles.addBadgeText}>Add stock</Text>
              </View>
            ) : (
              <View style={styles.segment} accessibilityRole="tablist">
                {REDUCE_MODES.map((m) => {
                  const active = m.key === mode
                  return (
                    <Pressable
                      key={m.key}
                      onPress={() => {
                        setMode(m.key)
                        setError('')
                      }}
                      style={[styles.segmentItem, active && styles.segmentActive]}
                      accessibilityRole="tab"
                      accessibilityState={{ selected: active }}
                    >
                      <Text style={[styles.segmentText, active && styles.segmentTextActive]}>{m.label}</Text>
                    </Pressable>
                  )
                })}
              </View>
            )}

            <Text style={styles.label}>
              {mode === 'add' ? 'How much came in?' : mode === 'remove' ? 'How much to remove?' : 'How much is in the shop now?'}
            </Text>
            <View style={[styles.inputRow, !!error && styles.inputRowError]}>
              <TextInput
                value={text}
                onChangeText={(v) => {
                  setText(v.replace(/[^0-9.]/g, ''))
                  setError('')
                }}
                keyboardType="decimal-pad"
                autoFocus
                placeholder="0"
                placeholderTextColor={Colors.textTertiary}
                style={styles.input}
                accessibilityLabel={tr(`Quantity in ${product.unit}`)}
                returnKeyType="done"
                onSubmitEditing={save}
              />
              <Text style={styles.unit}>{product.unit}</Text>
            </View>

            {mode === 'add' && (
              <View style={styles.priceCard}>
                <Text style={styles.priceHeading}>Price per {perUnit}</Text>
                <View style={styles.priceRow}>
                  <View style={styles.priceCol}>
                    <Text style={styles.priceLabel}>Cost per {perUnit}</Text>
                    <View style={[styles.priceInputRow, priceError?.field === 'buy' && styles.inputRowError]}>
                      <Text style={styles.rupee}>₹</Text>
                      <TextInput
                        value={buyText}
                        onChangeText={(v) => {
                          setBuyText(v.replace(/[^0-9.]/g, ''))
                          setPriceError(null)
                        }}
                        keyboardType="decimal-pad"
                        placeholder="0"
                        placeholderTextColor={Colors.textTertiary}
                        style={styles.priceInput}
                        accessibilityLabel={tr(`Purchase price per ${perUnit}, in rupees`)}
                      />
                    </View>
                    <Text style={styles.priceHint}>What you paid · only you see it</Text>
                  </View>
                  <View style={styles.priceCol}>
                    <Text style={styles.priceLabel}>Selling per {perUnit}</Text>
                    <View style={[styles.priceInputRow, styles.sellInputRow, priceError?.field === 'sell' && styles.inputRowError]}>
                      <Text style={[styles.rupee, styles.sellRupee]}>₹</Text>
                      <TextInput
                        value={sellText}
                        onChangeText={(v) => {
                          setSellText(v.replace(/[^0-9.]/g, ''))
                          setPriceError(null)
                        }}
                        keyboardType="decimal-pad"
                        placeholder="0"
                        placeholderTextColor={Colors.textTertiary}
                        style={styles.priceInput}
                        accessibilityLabel={tr(`Selling price per ${perUnit}, in rupees`)}
                      />
                    </View>
                    <Text style={styles.priceHint}>
                      What builders pay{product.price.inclGst ? ' · incl. GST' : ''}
                    </Text>
                  </View>
                </View>

                {/* GST on the selling price: its own field, one tap to change */}
                <View style={styles.gstHead}>
                  <Text style={styles.priceLabel}>GST %</Text>
                  <Text style={styles.priceHint}>{product.price.inclGst ? 'Included in the selling price' : 'Added on top for builders'}</Text>
                </View>
                <View style={styles.gstRow} accessibilityRole="radiogroup" accessibilityLabel={tr("GST rate")}>
                  {GST_RATES.map((r) => {
                    const active = r === gst
                    return (
                      <Pressable
                        key={r}
                        onPress={() => setGst(r)}
                        style={[styles.gstChip, active && styles.gstChipActive]}
                        accessibilityRole="radio"
                        accessibilityState={{ selected: active }}
                        accessibilityLabel={tr(`${r} percent GST`)}
                        hitSlop={4}
                      >
                        <Text style={[styles.gstText, active && styles.gstTextActive]}>{r}%</Text>
                      </Pressable>
                    )
                  })}
                </View>

                {priceError ? (
                  <Text style={styles.error} accessibilityLiveRegion="polite">
                    {priceError.message}
                  </Text>
                ) : (
                  // Totals for this lot, worked out from the per-unit prices and the quantity
                  <PriceTotals
                    qty={valid ? n : 0}
                    unit={product.unit}
                    buy={buy !== null && !Number.isNaN(buy) ? buy : null}
                    sell={sell !== null && !Number.isNaN(sell) ? sell : null}
                    gstRate={gst}
                    inclGst={product.price.inclGst}
                  />
                )}
                {!priceError && sell === null && (
                  <View style={styles.marginRow}>
                    <Ionicons name="eye-off-outline" size={16} color={Colors.warningText} />
                    <Text style={[styles.marginText, { color: Colors.warningText }]}>
                      Add a selling price so builders can see it
                    </Text>
                  </View>
                )}
              </View>
            )}

            {mode === 'remove' && (
              <View style={styles.reasons}>
                {REMOVE_REASONS.map((r) => {
                  const active = r === reason
                  return (
                    <Pressable
                      key={r}
                      onPress={() => setReason(active ? null : r)}
                      style={[styles.reason, active && styles.reasonActive]}
                      accessibilityRole="button"
                      accessibilityState={{ selected: active }}
                    >
                      <Text style={[styles.reasonText, active && styles.reasonTextActive]}>{r}</Text>
                    </Pressable>
                  )
                })}
              </View>
            )}

            {!!error ? (
              <Text style={styles.error} accessibilityLiveRegion="polite">
                {error}
              </Text>
            ) : valid && delta !== 0 ? (
              <Text style={[styles.preview, belowReserved && styles.previewBad]}>
                New stock: {formatQty(Math.max(0, after))} {product.unit}
              </Text>
            ) : null}

            <Pressable
              onPress={save}
              disabled={saving}
              style={({ pressed }) => [styles.save, pressed && styles.savePressed, saving && styles.saveDisabled]}
              accessibilityRole="button"
              accessibilityLabel={tr("Save stock")}
            >
              {saving ? (
                <ActivityIndicator color={Colors.onPrimary} />
              ) : (
                <>
                  <Ionicons name="checkmark" size={20} color={Colors.onPrimary} />
                  <Text style={styles.saveText}>Save</Text>
                </>
              )}
            </Pressable>
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  )
}

const styles = themed(() =>
  StyleSheet.create({
    flex: { flex: 1, justifyContent: 'flex-end' },
    scrim: { ...StyleSheet.absoluteFill, backgroundColor: Colors.overlay },
    sheet: {
      backgroundColor: Colors.surfaceElevated,
      borderTopLeftRadius: Radius.xxl,
      borderTopRightRadius: Radius.xxl,
      paddingHorizontal: Spacing.md,
      paddingTop: Spacing.xs,
      // Shrinks to the room left above the keyboard; the body then scrolls
      flexShrink: 1,
    },
    body: { flexGrow: 0, flexShrink: 1 },
    handle: { alignSelf: 'center', width: 40, height: 5, borderRadius: 3, backgroundColor: Colors.fillStrong, marginBottom: Spacing.sm },
    title: { ...Type.title3, color: Colors.textPrimary },
    subtitle: { ...Type.subhead, color: Colors.textSecondary, marginTop: 2 },
    addBadge: {
      flexDirection: 'row',
      alignItems: 'center',
      alignSelf: 'flex-start',
      gap: Spacing.xxs,
      marginTop: Spacing.md,
      paddingHorizontal: Spacing.sm,
      minHeight: 32,
      borderRadius: Radius.full,
      backgroundColor: Colors.successLight,
    },
    addBadgeText: { ...Type.subhead, fontWeight: '700', color: Colors.successText },
    segment: { flexDirection: 'row', backgroundColor: Colors.fill, borderRadius: Radius.md, padding: 3, marginTop: Spacing.md },
    segmentItem: { flex: 1, minHeight: 36, alignItems: 'center', justifyContent: 'center', borderRadius: Radius.sm },
    segmentActive: { backgroundColor: Colors.surface },
    segmentText: { ...Type.subhead, fontWeight: '600', color: Colors.textSecondary },
    segmentTextActive: { color: Colors.textPrimary },
    label: { ...Type.footnote, fontWeight: '600', color: Colors.textSecondary, marginTop: Spacing.md, marginBottom: Spacing.xs },
    inputRow: {
      flexDirection: 'row',
      alignItems: 'center',
      borderWidth: 1.5,
      borderColor: Colors.primaryBorder,
      borderRadius: Radius.lg,
      paddingHorizontal: Spacing.md,
      backgroundColor: Colors.surface,
    },
    inputRowError: { borderColor: Colors.error },
    input: { flex: 1, ...Type.title1, color: Colors.textPrimary, paddingVertical: Spacing.sm },
    unit: { ...Type.headline, color: Colors.textSecondary },
    reasons: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.xs, marginTop: Spacing.sm },
    reason: { paddingHorizontal: 12, minHeight: 34, justifyContent: 'center', borderRadius: Radius.full, borderWidth: 1, borderColor: Colors.border, backgroundColor: Colors.surface },
    reasonActive: { backgroundColor: Colors.primaryLight, borderColor: Colors.primaryBorder },
    reasonText: { ...Type.footnote, fontWeight: '600', color: Colors.textSecondary },
    reasonTextActive: { color: Colors.primaryText },
    error: { ...Type.footnote, color: Colors.errorText, marginTop: Spacing.sm },
    // Add mode: purchase and selling price
    priceCard: {
      marginTop: Spacing.md,
      padding: Spacing.sm + 2,
      borderRadius: Radius.lg,
      backgroundColor: Colors.surface,
      borderWidth: 1,
      borderColor: Colors.border,
    },
    priceHeading: { ...Type.footnote, fontWeight: '700', color: Colors.textSecondary, textTransform: 'uppercase', letterSpacing: 0.4 },
    priceRow: { flexDirection: 'row', gap: Spacing.sm, marginTop: Spacing.xs },
    priceCol: { flex: 1, minWidth: 0 },
    priceLabel: { ...Type.footnote, fontWeight: '600', color: Colors.textPrimary, marginBottom: 4 },
    priceInputRow: {
      flexDirection: 'row',
      alignItems: 'center',
      minHeight: 48,
      paddingHorizontal: Spacing.sm,
      borderRadius: Radius.md,
      borderWidth: 1.5,
      borderColor: Colors.border,
      backgroundColor: Colors.background,
    },
    sellInputRow: { borderColor: Colors.primaryBorder, backgroundColor: Colors.primaryLight },
    rupee: { ...Type.headline, color: Colors.textSecondary, marginRight: 2 },
    sellRupee: { color: Colors.primaryText },
    priceInput: { flex: 1, ...Type.title3, color: Colors.textPrimary, paddingVertical: Spacing.xs },
    priceHint: { ...Type.caption2, color: Colors.textTertiary, marginTop: 4 },
    gstHead: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: Spacing.xs, marginTop: Spacing.sm },
    gstRow: { flexDirection: 'row', gap: Spacing.xxs, marginTop: 2 },
    gstChip: {
      flex: 1,
      minHeight: 40,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: Radius.sm,
      borderWidth: 1,
      borderColor: Colors.border,
      backgroundColor: Colors.background,
    },
    gstChipActive: { backgroundColor: Colors.primary, borderColor: Colors.primary },
    gstText: { ...Type.subhead, fontWeight: '700', color: Colors.textSecondary, fontVariant: ['tabular-nums'] },
    gstTextActive: { color: Colors.onPrimary },
    marginRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Spacing.xxs,
      marginTop: Spacing.sm,
      paddingHorizontal: Spacing.sm,
      minHeight: 34,
      borderRadius: Radius.sm,
      backgroundColor: Colors.successLight,
    },
    marginText: { ...Type.footnote, fontWeight: '600', color: Colors.successText, flexShrink: 1 },

    preview: { ...Type.subhead, color: Colors.textSecondary, marginTop: Spacing.sm },
    previewBad: { color: Colors.errorText },
    save: {
      marginTop: Spacing.md,
      minHeight: 52,
      borderRadius: Radius.lg,
      backgroundColor: Colors.primary,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: Spacing.xs,
    },
    savePressed: { backgroundColor: Colors.primaryDark },
    saveDisabled: { opacity: 0.7 },
    saveText: { ...Type.headline, color: Colors.onPrimary },
  })
)
