import { Colors, Radius, Spacing, Type, themed } from '@/constants/theme'
import {
  formatOrderDate,
  lineTotal,
  STATUS_LABEL,
  STATUS_TONE,
  type OrderItem,
  type OrderStatus,
  type Tone,
} from '@/functions/orders'
import { formatPrice } from '@/functions/vendorStock'
import { Ionicons } from '@expo/vector-icons'
import React, { useState } from 'react'
import { rawText, Text, TextInput, tr } from '@/i18n/native';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  View,
} from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

// Pieces shared by the builder's and the shop's order screens (plan steps 18-22).

const toneColors = (tone: Tone) =>
  ({
    info: { bg: Colors.primaryLight, fg: Colors.primaryText },
    warn: { bg: Colors.warningLight, fg: Colors.warningText },
    good: { bg: Colors.successLight, fg: Colors.successText },
    bad: { bg: Colors.errorLight, fg: Colors.errorText },
    muted: { bg: Colors.fill, fg: Colors.textSecondary },
  })[tone]

export function StatusPill({ status, label }: { status: OrderStatus; label?: string }) {
  const c = toneColors(STATUS_TONE[status])
  return (
    <View style={[styles.pill, { backgroundColor: c.bg }]}>
      <Text style={[styles.pillText, { color: c.fg }]}>{label ?? STATUS_LABEL[status]}</Text>
    </View>
  )
}

export function Card({ title, children, right }: { title?: string; children: React.ReactNode; right?: React.ReactNode }) {
  return (
    <View style={styles.card}>
      {(!!title || !!right) && (
        <View style={styles.cardHead}>
          {!!title && <Text style={styles.cardTitle}>{title}</Text>}
          {right}
        </View>
      )}
      {children}
    </View>
  )
}

export function ItemLines({ items, showDelivered }: { items: OrderItem[]; showDelivered?: boolean }) {
  return (
    <View style={styles.items}>
      {items.map((i, n) => {
        const detail = [i.brand, i.size].filter(Boolean).join(' · ')
        const short = showDelivered && i.qtyDelivered < i.qty
        return (
          <View key={`${i.productId ?? i.name}-${n}`} style={styles.itemRow}>
            <View style={styles.flex}>
              <Text style={styles.itemName}>{rawText(i.name)}</Text>
              {!!detail && <Text style={styles.itemMeta}>{detail}</Text>}
              <Text style={styles.itemMeta}>
                {i.qty} {i.unit} × {formatPrice(i.priceAtOrder)} + {i.gstRate}% GST
              </Text>
              {showDelivered && (
                <Text style={[styles.itemMeta, short ? styles.shortText : styles.goodText]}>
                  Received {i.qtyDelivered} of {i.qty}
                </Text>
              )}
            </View>
            <Text style={styles.itemTotal}>{formatPrice(lineTotal(i))}</Text>
          </View>
        )
      })}
    </View>
  )
}

export function Totals({ totals }: { totals: { subtotal: number; gst: number; delivery: number; grand: number } }) {
  const row = (label: string, value: number, strong = false) => (
    <View style={styles.totalRow}>
      <Text style={strong ? styles.grandLabel : styles.totalLabel}>{label}</Text>
      <Text style={strong ? styles.grandValue : styles.totalValue}>{formatPrice(value)}</Text>
    </View>
  )
  return (
    <View style={styles.totals}>
      {row('Goods', totals.subtotal)}
      {row('GST', totals.gst)}
      {row('Delivery', totals.delivery)}
      {row('Total', totals.grand, true)}
    </View>
  )
}

export function Timeline({ timeline, labels = STATUS_LABEL }: { timeline: { status: OrderStatus; at: string; note: string | null }[]; labels?: Record<OrderStatus, string> }) {
  return (
    <View>
      {timeline.map((t, n) => {
        const last = n === timeline.length - 1
        return (
          <View key={`${t.status}-${t.at}-${n}`} style={styles.step}>
            <View style={styles.stepRail}>
              <View style={[styles.stepDot, last && styles.stepDotNow]} />
              {!last && <View style={styles.stepLine} />}
            </View>
            <View style={[styles.flex, styles.stepBody]}>
              <Text style={[styles.stepTitle, last && styles.stepTitleNow]}>{labels[t.status]}</Text>
              <Text style={styles.itemMeta}>{formatOrderDate(t.at, true)}</Text>
              {!!t.note && <Text style={styles.stepNote}>{rawText(t.note)}</Text>}
            </View>
          </View>
        )
      })}
    </View>
  )
}

export function Button({
  label,
  onPress,
  kind = 'primary',
  busy,
  disabled,
  icon,
}: {
  label: string
  onPress: () => void
  kind?: 'primary' | 'secondary' | 'danger'
  busy?: boolean
  disabled?: boolean
  icon?: keyof typeof Ionicons.glyphMap
}) {
  const fg = kind === 'primary' ? Colors.onPrimary : kind === 'danger' ? Colors.errorText : Colors.primaryText
  return (
    <Pressable
      onPress={onPress}
      disabled={busy || disabled}
      style={({ pressed }) => [
        styles.button,
        kind === 'primary' ? styles.buttonPrimary : kind === 'danger' ? styles.buttonDanger : styles.buttonSecondary,
        (pressed || busy) && styles.pressed,
        disabled && styles.disabled,
      ]}
      accessibilityRole="button"
      accessibilityState={{ disabled: !!(busy || disabled), busy: !!busy }}
    >
      {busy ? (
        <ActivityIndicator color={fg} />
      ) : (
        <>
          {!!icon && <Ionicons name={icon} size={18} color={fg} />}
          <Text style={[styles.buttonText, { color: fg }]}>{label}</Text>
        </>
      )}
    </Pressable>
  )
}

/** A bottom sheet asking for a reason (reject, cancel, decline, report) */
export function ReasonSheet(props: {
  visible: boolean
  title: string
  hint: string
  confirmLabel: string
  danger?: boolean
  minLength?: number
  onClose: () => void
  onConfirm: (reason: string) => Promise<string | null>
  children?: React.ReactNode
}) {
  if (!props.visible) return null
  return <ReasonSheetInner {...props} />
}

function ReasonSheetInner({ title, hint, confirmLabel, danger, minLength = 3, onClose, onConfirm, children }: Parameters<typeof ReasonSheet>[0]) {
  const insets = useSafeAreaInsets()
  const [reason, setReason] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const submit = async () => {
    if (reason.trim().length < minLength) {
      setError(minLength > 3 ? 'Add a few more words' : 'Add a reason')
      return
    }
    setBusy(true)
    const err = await onConfirm(reason.trim())
    setBusy(false)
    if (err) setError(err)
  }
  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.sheetWrap}>
        <Pressable style={styles.scrim} onPress={onClose} accessibilityLabel={tr("Close")} />
        <View style={[styles.sheet, { paddingBottom: insets.bottom + Spacing.md }]}>
          <Text style={styles.sheetTitle}>{title}</Text>
          <Text style={styles.sheetHint}>{hint}</Text>
          {children}
          <TextInput
            value={reason}
            onChangeText={(t) => {
              setReason(t)
              setError(null)
            }}
            placeholder="Reason"
            placeholderTextColor={Colors.textTertiary}
            style={[styles.input, styles.multiline]}
            multiline
            maxLength={500}
            autoFocus
            accessibilityLabel={tr("Reason")}
          />
          {!!error && <Text style={styles.error}>{error}</Text>}
          <View style={styles.sheetButtons}>
            <View style={styles.flex}>
              <Button label="Back" kind="secondary" onPress={onClose} />
            </View>
            <View style={styles.flex}>
              <Button label={confirmLabel} kind={danger ? 'danger' : 'primary'} onPress={submit} busy={busy} />
            </View>
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  )
}

export const orderStyles = themed(() =>
  StyleSheet.create({
    input: {
      backgroundColor: Colors.surface,
      borderWidth: 1,
      borderColor: Colors.border,
      borderRadius: Radius.md,
      paddingHorizontal: Spacing.sm,
      minHeight: 46,
      ...Type.callout,
      color: Colors.textPrimary,
    },
    label: { ...Type.footnote, fontWeight: '600', color: Colors.textSecondary, marginBottom: 4, marginTop: Spacing.sm },
    error: { ...Type.footnote, color: Colors.errorText, marginTop: Spacing.xs },
    muted: { ...Type.footnote, color: Colors.textSecondary },
  })
)

const styles = themed(() =>
  StyleSheet.create({
    flex: { flex: 1 },
    pressed: { opacity: 0.75 },
    disabled: { opacity: 0.45 },
    pill: { paddingHorizontal: 10, paddingVertical: 3, borderRadius: Radius.full, alignSelf: 'flex-start' },
    pillText: { ...Type.caption1, fontWeight: '700' },

    card: {
      backgroundColor: Colors.surface,
      borderRadius: Radius.lg,
      borderWidth: 1,
      borderColor: Colors.border,
      padding: Spacing.md,
      marginTop: Spacing.sm,
    },
    cardHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: Spacing.xs },
    cardTitle: { ...Type.headline, color: Colors.textPrimary },

    items: { gap: Spacing.sm },
    itemRow: { flexDirection: 'row', gap: Spacing.sm },
    itemName: { ...Type.subhead, fontWeight: '700', color: Colors.textPrimary },
    itemMeta: { ...Type.footnote, color: Colors.textSecondary },
    itemTotal: { ...Type.subhead, fontWeight: '700', color: Colors.textPrimary },
    shortText: { color: Colors.warningText, fontWeight: '600' },
    goodText: { color: Colors.successText, fontWeight: '600' },

    totals: { marginTop: Spacing.sm, paddingTop: Spacing.sm, borderTopWidth: 1, borderTopColor: Colors.separator, gap: 4 },
    totalRow: { flexDirection: 'row', justifyContent: 'space-between' },
    totalLabel: { ...Type.footnote, color: Colors.textSecondary },
    totalValue: { ...Type.footnote, color: Colors.textPrimary },
    grandLabel: { ...Type.headline, color: Colors.textPrimary },
    grandValue: { ...Type.headline, color: Colors.textPrimary },

    step: { flexDirection: 'row', gap: Spacing.sm },
    stepRail: { width: 14, alignItems: 'center' },
    stepDot: { width: 10, height: 10, borderRadius: 5, backgroundColor: Colors.fillStrong, marginTop: 5 },
    stepDotNow: { backgroundColor: Colors.primary, width: 12, height: 12, borderRadius: 6 },
    stepLine: { flex: 1, width: 2, backgroundColor: Colors.fillStrong, marginVertical: 2 },
    stepBody: { paddingBottom: Spacing.sm },
    stepTitle: { ...Type.subhead, color: Colors.textSecondary },
    stepTitleNow: { color: Colors.textPrimary, fontWeight: '700' },
    stepNote: { ...Type.footnote, color: Colors.textPrimary, marginTop: 2 },

    button: {
      minHeight: 48,
      borderRadius: Radius.md,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 6,
      paddingHorizontal: Spacing.md,
    },
    buttonPrimary: { backgroundColor: Colors.primary },
    buttonSecondary: { backgroundColor: Colors.primaryLight, borderWidth: 1, borderColor: Colors.primaryBorder },
    buttonDanger: { backgroundColor: Colors.errorLight, borderWidth: 1, borderColor: Colors.errorBorder },
    buttonText: { ...Type.callout, fontWeight: '700' },

    sheetWrap: { flex: 1, justifyContent: 'flex-end' },
    scrim: { ...StyleSheet.absoluteFill, backgroundColor: Colors.overlay },
    sheet: {
      backgroundColor: Colors.surfaceElevated,
      borderTopLeftRadius: Radius.xl,
      borderTopRightRadius: Radius.xl,
      padding: Spacing.md,
      gap: Spacing.xs,
    },
    sheetTitle: { ...Type.title3, color: Colors.textPrimary },
    sheetHint: { ...Type.footnote, color: Colors.textSecondary, marginBottom: Spacing.xs },
    sheetButtons: { flexDirection: 'row', gap: Spacing.sm, marginTop: Spacing.sm },
    input: {
      backgroundColor: Colors.surface,
      borderWidth: 1,
      borderColor: Colors.border,
      borderRadius: Radius.md,
      paddingHorizontal: Spacing.sm,
      minHeight: 46,
      ...Type.callout,
      color: Colors.textPrimary,
    },
    multiline: { minHeight: 90, textAlignVertical: 'top', paddingTop: Spacing.sm },
    error: { ...Type.footnote, color: Colors.errorText },
  })
)
