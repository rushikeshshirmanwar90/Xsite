import { signalError, signalSuccess } from '@/components/auth/AuthUI'
import { Colors, Radius, Spacing, Type, themed } from '@/constants/theme'
import { adjustStock, formatQty, unitLabel, type VendorProductRow } from '@/functions/vendorStock'
import { Ionicons } from '@expo/vector-icons'
import React, { useEffect, useRef, useState } from 'react'
import { ActivityIndicator, Keyboard, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

// Bottom sheet for changing one product's stock (Xsite-Vendor-Plan.md step 12).
// The + button opens "Add stock" (goods received) and the − button opens
// "Reduce stock" (damaged, used, lost); each shows only its own action
// (12 Dec 2026). Every change is recorded in the product's stock history.
// The sheet rises above the keyboard so the quantity and button stay in view.

export type StockMode = 'in' | 'out'

const COPY: Record<StockMode, { title: string; field: string; button: string; icon: keyof typeof Ionicons.glyphMap; notes: string[] }> = {
  in: { title: 'Add stock', field: 'Quantity received', button: 'Add to stock', icon: 'add', notes: ['New delivery', 'Returned by builder'] },
  out: { title: 'Reduce stock', field: 'Quantity to remove', button: 'Remove from stock', icon: 'remove', notes: ['Damaged', 'Used in shop', 'Lost', 'Count correction'] },
}

const QUICK = [10, 25, 50, 100]

/** How much of the screen the keyboard covers, measured against the sheet's own window */
const useKeyboardOverlap = (visible: boolean) => {
  const [keyboardTop, setKeyboardTop] = useState<number | null>(null)
  const [windowHeight, setWindowHeight] = useState(0)

  useEffect(() => {
    if (!visible) return
    const show = Keyboard.addListener(Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow', (e) =>
      setKeyboardTop(e.endCoordinates.screenY)
    )
    const hide = Keyboard.addListener(Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide', () => setKeyboardTop(null))
    return () => {
      show.remove()
      hide.remove()
      setKeyboardTop(null)
    }
  }, [visible])

  // If the window already shrank for the keyboard (Android resize), the overlap is 0
  const overlap = keyboardTop === null || windowHeight === 0 ? 0 : Math.max(0, windowHeight - keyboardTop)
  return { overlap, onRootLayout: (h: number) => setWindowHeight(h) }
}

export default function StockChangeSheet({
  visible,
  product,
  mode,
  onClose,
  onDone,
}: {
  visible: boolean
  product: VendorProductRow | null
  mode: StockMode
  onClose: () => void
  onDone: (product: VendorProductRow, message?: string) => void
}) {
  const insets = useSafeAreaInsets()
  const { overlap, onRootLayout } = useKeyboardOverlap(visible)
  const noteRef = useRef<React.ComponentRef<typeof TextInput>>(null)
  const [qtyText, setQtyText] = useState('')
  const [note, setNote] = useState('')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  // Start fresh each time the sheet opens
  useEffect(() => {
    if (!visible) return
    const t = setTimeout(() => {
      setQtyText('')
      setNote('')
      setError('')
    }, 0)
    return () => clearTimeout(t)
  }, [visible, mode])

  if (!product) return null

  const copy = COPY[mode]
  const isIn = mode === 'in'
  const unit = product.unit
  const qty = Number(qtyText.replace(/,/g, ''))
  const valid = qtyText.trim() !== '' && Number.isFinite(qty) && qty > 0
  const after = valid ? (isIn ? product.qtyOnHand + qty : product.qtyOnHand - qty) : null
  const tooMuch = after !== null && after < product.qtyReserved
  const quick = isIn ? QUICK : QUICK.filter((n) => n <= product.freeQty)

  const submit = async () => {
    if (saving) return
    if (!valid) {
      setError('Enter a quantity more than 0.')
      signalError('Enter a quantity more than 0.')
      return
    }
    if (tooMuch) {
      const message =
        product.qtyReserved > 0
          ? `You can remove up to ${formatQty(product.freeQty)} ${unit}. ${formatQty(product.qtyReserved)} are reserved for orders.`
          : `You have only ${formatQty(product.qtyOnHand)} ${unit} in stock.`
      setError(message)
      signalError(message)
      return
    }

    setSaving(true)
    setError('')
    const trimmedNote = note.trim() || undefined
    const result = await adjustStock(
      isIn
        ? { productId: product._id, type: 'inward', qty, note: trimmedNote }
        : { productId: product._id, type: 'adjust', qty, direction: 'down', note: trimmedNote }
    )
    setSaving(false)
    if (!result.success) {
      setError(result.error)
      signalError(result.error)
      return
    }
    Keyboard.dismiss()
    signalSuccess('Stock updated')
    onDone(result.data.product, result.message)
  }

  const accent = isIn ? { fg: Colors.successText, bg: Colors.successLight } : { fg: Colors.errorText, bg: Colors.errorLight }

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      <View style={styles.root} onLayout={(e) => onRootLayout(e.nativeEvent.layout.height)}>
        <Pressable style={styles.backdrop} onPress={onClose} accessibilityRole="button" accessibilityLabel="Close" />
        <View style={[styles.sheet, { paddingBottom: overlap > 0 ? overlap + Spacing.sm : Math.max(insets.bottom, 16) + 8 }]}>
          <View style={styles.handle} />

          {/* Header */}
          <View style={styles.header}>
            <View style={[styles.headerIcon, { backgroundColor: accent.bg }]}>
              <Ionicons name={copy.icon} size={22} color={accent.fg} />
            </View>
            <View style={styles.headerText}>
              <Text style={styles.title} accessibilityRole="header">
                {copy.title}
              </Text>
              <Text style={styles.subtitle} numberOfLines={1}>
                {product.name}
              </Text>
            </View>
            <Pressable onPress={onClose} style={styles.close} accessibilityRole="button" accessibilityLabel="Close">
              <Ionicons name="close" size={22} color={Colors.textSecondary} />
            </Pressable>
          </View>

          <Text style={styles.now}>
            In stock now: <Text style={styles.nowValue}>{formatQty(product.qtyOnHand)} {unitLabel(unit, product.qtyOnHand)}</Text>
            {product.qtyReserved > 0 ? ` · ${formatQty(product.qtyReserved)} reserved` : ''}
          </Text>

          {/* Quantity */}
          <Text style={styles.label}>{copy.field}</Text>
          <View style={[styles.qtyBox, (!!error || tooMuch) && styles.qtyBoxError]}>
            <TextInput
              value={qtyText}
              onChangeText={(t) => {
                setQtyText(t.replace(/[^\d.,]/g, ''))
                setError('')
              }}
              keyboardType="decimal-pad"
              placeholder="0"
              placeholderTextColor={Colors.textTertiary}
              style={styles.qtyInput}
              autoFocus
              accessibilityLabel={`${copy.field} in ${unit}`}
              returnKeyType="next"
              submitBehavior="submit"
              onSubmitEditing={() => (noteRef.current as unknown as { focus?: () => void } | null)?.focus?.()}
            />
            <Text style={styles.qtyUnit}>{unit}</Text>
          </View>

          {quick.length > 0 && (
            <View style={styles.quickRow}>
              {quick.map((n) => (
                <Pressable
                  key={n}
                  onPress={() => {
                    setQtyText(String(n))
                    setError('')
                  }}
                  style={({ pressed }) => [styles.quick, qtyText === String(n) && styles.quickOn, pressed && styles.pressed]}
                  accessibilityRole="button"
                  accessibilityLabel={`${n} ${unit}`}
                >
                  <Text style={[styles.quickText, qtyText === String(n) && styles.quickTextOn]}>
                    {isIn ? '+' : '−'}
                    {n}
                  </Text>
                </Pressable>
              ))}
            </View>
          )}

          {error ? (
            <Text style={styles.error} accessibilityLiveRegion="polite">
              {error}
            </Text>
          ) : after !== null ? (
            <Text style={[styles.preview, tooMuch && styles.previewBad]} accessibilityLiveRegion="polite">
              {formatQty(product.qtyOnHand)} → {formatQty(after)} {unitLabel(unit, after)}
              {tooMuch ? (product.qtyReserved > 0 ? ' · more than is free' : ' · more than you have') : ''}
            </Text>
          ) : null}

          {/* Note */}
          <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={styles.notes}>
            {copy.notes.map((n) => (
              <Pressable
                key={n}
                onPress={() => setNote(note === n ? '' : n)}
                style={[styles.noteChip, note === n && styles.noteChipOn]}
                accessibilityRole="button"
                accessibilityState={{ selected: note === n }}
              >
                <Text style={[styles.noteText, note === n && styles.noteTextOn]}>{n}</Text>
              </Pressable>
            ))}
          </ScrollView>
          <TextInput
            ref={noteRef}
            value={note}
            onChangeText={setNote}
            placeholder="Note (optional)"
            placeholderTextColor={Colors.textTertiary}
            style={styles.noteInput}
            maxLength={300}
            accessibilityLabel="Note"
            returnKeyType="done"
            onSubmitEditing={submit}
          />

          <Pressable
            onPress={submit}
            disabled={saving}
            style={({ pressed }) => [styles.button, !isIn && styles.buttonReduce, pressed && styles.pressed, saving && styles.disabled]}
            accessibilityRole="button"
            accessibilityState={{ busy: saving, disabled: saving }}
          >
            {saving ? <ActivityIndicator color={Colors.onPrimary} /> : <Ionicons name={copy.icon} size={20} color={Colors.onPrimary} />}
            <Text style={styles.buttonText}>
              {saving ? 'Saving…' : valid ? `${copy.button} · ${formatQty(qty)} ${unitLabel(unit, qty)}` : copy.button}
            </Text>
          </Pressable>
        </View>
      </View>
    </Modal>
  )
}

const styles = themed(() =>
  StyleSheet.create({
    root: { flex: 1, justifyContent: 'flex-end' },
    backdrop: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(15, 23, 42, 0.45)' },
    sheet: {
      backgroundColor: Colors.surfaceElevated,
      borderTopLeftRadius: 26,
      borderTopRightRadius: 26,
      paddingHorizontal: Spacing.md,
      paddingTop: Spacing.sm,
    },
    handle: { alignSelf: 'center', width: 36, height: 5, borderRadius: 3, backgroundColor: Colors.fillStrong, marginBottom: Spacing.sm },
    header: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm },
    headerIcon: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
    headerText: { flex: 1, minWidth: 0 },
    title: { ...Type.headline, color: Colors.textPrimary },
    subtitle: { ...Type.footnote, color: Colors.textSecondary },
    close: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', marginRight: -Spacing.xs },
    now: { ...Type.footnote, color: Colors.textSecondary, marginTop: Spacing.sm, fontVariant: ['tabular-nums'] },
    nowValue: { fontWeight: '700', color: Colors.textPrimary },
    label: { ...Type.footnote, fontWeight: '600', color: Colors.textSecondary, marginTop: Spacing.md, marginBottom: 6 },
    qtyBox: {
      flexDirection: 'row',
      alignItems: 'center',
      minHeight: 56,
      paddingHorizontal: Spacing.md,
      borderRadius: Radius.md,
      borderWidth: 1.5,
      borderColor: Colors.primaryBorder,
      backgroundColor: Colors.surface,
    },
    qtyBoxError: { borderColor: Colors.errorText },
    qtyInput: { flex: 1, fontSize: 26, fontWeight: '700', color: Colors.textPrimary, fontVariant: ['tabular-nums'], paddingVertical: 8 },
    qtyUnit: { ...Type.callout, color: Colors.textSecondary, marginLeft: Spacing.xs },
    quickRow: { flexDirection: 'row', gap: Spacing.xs, marginTop: Spacing.sm },
    quick: {
      flex: 1,
      minHeight: 44,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: Radius.md,
      borderWidth: 1,
      borderColor: Colors.fillStrong,
      backgroundColor: Colors.surface,
    },
    quickOn: { backgroundColor: Colors.primaryLight, borderColor: Colors.primaryBorder },
    quickText: { ...Type.subhead, fontWeight: '700', color: Colors.textPrimary, fontVariant: ['tabular-nums'] },
    quickTextOn: { color: Colors.primaryText },
    preview: { ...Type.footnote, fontWeight: '600', color: Colors.textSecondary, marginTop: Spacing.sm, fontVariant: ['tabular-nums'] },
    previewBad: { color: Colors.errorText },
    error: { ...Type.footnote, color: Colors.errorText, marginTop: Spacing.sm },
    notes: { gap: 6, paddingTop: Spacing.md },
    noteChip: { minHeight: 36, paddingHorizontal: 12, borderRadius: Radius.full, borderWidth: 1, borderColor: Colors.fillStrong, justifyContent: 'center' },
    noteChipOn: { backgroundColor: Colors.primaryLight, borderColor: Colors.primaryBorder },
    noteText: { ...Type.footnote, color: Colors.textPrimary },
    noteTextOn: { color: Colors.primaryText, fontWeight: '600' },
    noteInput: {
      ...Type.callout,
      color: Colors.textPrimary,
      minHeight: 44,
      marginTop: Spacing.sm,
      paddingHorizontal: Spacing.md,
      borderRadius: Radius.md,
      borderWidth: 1,
      borderColor: Colors.border,
      backgroundColor: Colors.surface,
    },
    button: {
      flexDirection: 'row',
      gap: Spacing.xs,
      alignItems: 'center',
      justifyContent: 'center',
      minHeight: 52,
      marginTop: Spacing.md,
      borderRadius: Radius.lg,
      backgroundColor: Colors.primary,
    },
    buttonReduce: { backgroundColor: Colors.error },
    buttonText: { ...Type.headline, color: Colors.onPrimary },
    pressed: { opacity: 0.85 },
    disabled: { opacity: 0.7 },
  })
)
