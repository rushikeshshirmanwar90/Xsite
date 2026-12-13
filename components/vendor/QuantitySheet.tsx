import { signalError, signalSuccess } from '@/components/auth/AuthUI'
import { Colors, Radius, Spacing, Type, themed } from '@/constants/theme'
import { adjustStock, formatQty, parseQtyInput, type Product } from '@/functions/vendorStock'
import { Ionicons } from '@expo/vector-icons'
import React, { useState } from 'react'
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { toast } from 'sonner-native'

// The small sheet behind the + / − buttons (Xsite-Vendor-Plan.md step 12):
//   Add       goods came in            → inward  +qty
//   Remove    sold outside, damaged     → adjust  −qty
//   Count     "I counted 40"            → adjust  (40 − on hand)
// Two taps from the Stock list: tap + or −, type the number, Save.

export type QuantityMode = 'add' | 'remove' | 'count'

const MODES: { key: QuantityMode; label: string }[] = [
  { key: 'add', label: 'Add' },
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

function Sheet({ product, initialMode = 'add', onClose, onSaved }: SheetProps & { product: Product }) {
  const insets = useSafeAreaInsets()
  const [mode, setMode] = useState<QuantityMode>(initialMode)
  const [text, setText] = useState('')
  const [reason, setReason] = useState<string | null>(null)
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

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
    setSaving(true)
    try {
      const note =
        mode === 'add' ? undefined : mode === 'count' ? `Counted ${formatQty(n)} ${product.unit}` : reason ?? undefined
      const result = await adjustStock({
        productId: product._id,
        type: mode === 'add' ? 'inward' : 'adjust',
        qty: Math.round(delta * 1000) / 1000,
        note,
      })
      if (!result.success) {
        setError(result.error)
        signalError(result.error)
        return
      }
      signalSuccess('Stock updated')
      toast.success(`${product.name}: ${formatQty(result.data.product.qtyOnHand)} ${product.unit}`)
      onSaved(result.data.product)
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <Pressable style={styles.scrim} onPress={onClose} accessibilityLabel="Close" accessibilityRole="button" />
        <View style={[styles.sheet, { paddingBottom: insets.bottom + Spacing.md }]}>
          <View style={styles.handle} />
          <Text style={styles.title} numberOfLines={2}>
            {product.name}
          </Text>
          <Text style={styles.subtitle}>
            In stock: {formatQty(product.qtyOnHand)} {product.unit}
            {product.qtyReserved > 0 ? ` · ${formatQty(product.qtyReserved)} held for orders` : ''}
          </Text>

          <View style={styles.segment} accessibilityRole="tablist">
            {MODES.map((m) => {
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
              accessibilityLabel={`Quantity in ${product.unit}`}
              returnKeyType="done"
              onSubmitEditing={save}
            />
            <Text style={styles.unit}>{product.unit}</Text>
          </View>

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
            accessibilityLabel="Save stock"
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
    },
    handle: { alignSelf: 'center', width: 40, height: 5, borderRadius: 3, backgroundColor: Colors.fillStrong, marginBottom: Spacing.sm },
    title: { ...Type.title3, color: Colors.textPrimary },
    subtitle: { ...Type.subhead, color: Colors.textSecondary, marginTop: 2 },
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
