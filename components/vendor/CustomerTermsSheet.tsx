import { signalError, signalSuccess } from '@/components/auth/AuthUI'
import { Colors, Radius, Spacing, Type, themed } from '@/constants/theme'
import { updateCustomerTerms } from '@/functions/suppliers'
import { formatPrice, fromPaise, toPaise } from '@/functions/vendorStock'
import { Ionicons } from '@expo/vector-icons'
import React, { useState } from 'react'
import { Alert, rawText, Text, TextInput, tr } from '@/i18n/native';
import { ActivityIndicator, KeyboardAvoidingView, Linking, Modal, Platform, Pressable, StyleSheet, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

// Credit terms and block for one builder (Xsite-Vendor-Plan.md step 14), opened
// from the vendor's customer page.

const CREDIT_DAY_OPTIONS = [0, 7, 15, 30, 45, 60, 90]

const formatDate = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : null

/** What the sheet needs to know about the builder */
export type TermsCustomer = {
  linkId: string
  name: string
  phone: string | null
  creditLimit: number
  creditDays: number
  blocked: boolean
  orderCount?: number
  totalValue?: number
  firstOrderAt?: string | null
}

export type TermsChange = { creditLimit: number; creditDays: number; blocked: boolean }

/** Credit terms and block, for one builder. Keyed so each opening starts from the saved values. */
export default function CustomerTermsSheet(props: { customer: TermsCustomer | null; onClose: () => void; onSaved: (change: TermsChange) => void }) {
  if (!props.customer) return null
  return <TermsSheetBody key={props.customer.linkId} {...props} customer={props.customer} />
}

function TermsSheetBody({
  customer: c,
  onClose,
  onSaved,
}: {
  customer: TermsCustomer
  onClose: () => void
  onSaved: (change: TermsChange) => void
}) {
  const insets = useSafeAreaInsets()
  const [limit, setLimit] = useState(c.creditLimit ? fromPaise(c.creditLimit) : '')
  const [days, setDays] = useState(c.creditDays)
  const [saving, setSaving] = useState(false)
  const [limitError, setLimitError] = useState<string | null>(null)

  const save = async (change: { creditLimit?: number; creditDays?: number; blocked?: boolean }) => {
    setSaving(true)
    const res = await updateCustomerTerms(c.linkId, change)
    setSaving(false)
    if (!res.success) {
      if (res.field === 'creditLimit') setLimitError(res.error)
      signalError(res.error)
      return
    }
    signalSuccess(res.message)
    onSaved({ creditLimit: res.data.creditLimit, creditDays: res.data.creditDays, blocked: res.data.blocked })
  }

  const saveTerms = () => {
    const paise = limit.trim() ? toPaise(limit) : 0
    if (paise === null || Number.isNaN(paise) || !Number.isInteger(paise)) {
      setLimitError('Enter an amount in rupees, like 50000')
      return
    }
    save({ creditLimit: paise, creditDays: days })
  }

  const toggleBlock = () => {
    if (c.blocked) {
      save({ blocked: false })
      return
    }
    Alert.alert(
      `Block ${c.name}?`,
      "They won't see your shop or be able to order from you. Orders already placed are not affected. You can unblock them any time.",
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Block', style: 'destructive', onPress: () => save({ blocked: true }) },
      ]
    )
  }

  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <Pressable style={styles.scrim} onPress={onClose} accessibilityLabel={tr("Close")} accessibilityRole="button" />
        <View style={[styles.sheet, { paddingBottom: insets.bottom + Spacing.md }]}>
          <View style={styles.handle} />
          <Text style={styles.sheetTitle} numberOfLines={2}>{rawText(c.name)}</Text>
          <Text style={styles.sheetSubtitle}>
            {c.orderCount ? `${c.orderCount} order${c.orderCount === 1 ? '' : 's'} · ${formatPrice(c.totalValue ?? 0)}` : 'No orders yet'}
            {c.firstOrderAt ? ` · since ${formatDate(c.firstOrderAt)}` : ''}
          </Text>

          {!!c.phone && (
            <Pressable
              style={({ pressed }) => [styles.call, pressed && styles.pressed]}
              onPress={() => Linking.openURL(`tel:${c.phone}`)}
              accessibilityRole="button"
              accessibilityLabel={tr(`Call ${c.name}`)}
            >
              <Ionicons name="call-outline" size={18} color={Colors.primaryText} />
              <Text style={styles.callText}>Call {c.phone}</Text>
            </Pressable>
          )}

          <Text style={styles.label}>Credit limit (₹)</Text>
          <View style={[styles.inputRow, !!limitError && styles.inputRowError]}>
            <Text style={styles.rupee}>₹</Text>
            <TextInput
              style={styles.input}
              value={limit}
              onChangeText={(t) => {
                setLimit(t)
                setLimitError(null)
              }}
              placeholder="0 = no credit"
              placeholderTextColor={Colors.textTertiary}
              keyboardType="numeric"
              accessibilityLabel={tr("Credit limit in rupees")}
            />
          </View>
          {!!limitError && <Text style={styles.error}>{limitError}</Text>}

          <Text style={styles.label}>Days to pay</Text>
          <View style={styles.chips}>
            {CREDIT_DAY_OPTIONS.map((d) => (
              <Pressable
                key={d}
                onPress={() => setDays(d)}
                style={[styles.chip, days === d && styles.chipActive]}
                accessibilityRole="button"
                accessibilityState={{ selected: days === d }}
              >
                <Text style={[styles.chipText, days === d && styles.chipTextActive]}>{d === 0 ? 'On delivery' : `${d} days`}</Text>
              </Pressable>
            ))}
          </View>
          <Text style={styles.note}>Saved for your own records for now. Pay-later orders will use these terms once they arrive.</Text>

          <Pressable
            onPress={saveTerms}
            disabled={saving}
            style={({ pressed }) => [styles.save, pressed && styles.savePressed, saving && styles.saveDisabled]}
            accessibilityRole="button"
          >
            {saving ? <ActivityIndicator color={Colors.onPrimary} /> : <Text style={styles.saveText}>Save credit terms</Text>}
          </Pressable>

          <Pressable
            onPress={toggleBlock}
            disabled={saving}
            style={({ pressed }) => [styles.block, pressed && styles.pressed]}
            accessibilityRole="button"
          >
            <Ionicons name={c.blocked ? 'lock-open-outline' : 'ban-outline'} size={18} color={c.blocked ? Colors.primaryText : Colors.errorText} />
            <Text style={[styles.blockText, { color: c.blocked ? Colors.primaryText : Colors.errorText }]}>
              {c.blocked ? 'Unblock this builder' : 'Block this builder'}
            </Text>
          </Pressable>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  )
}

const styles = themed(() =>
  StyleSheet.create({
    pressed: { opacity: 0.7 },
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
    sheetTitle: { ...Type.title3, color: Colors.textPrimary },
    sheetSubtitle: { ...Type.subhead, color: Colors.textSecondary, marginTop: 2 },
    call: { flexDirection: 'row', alignItems: 'center', gap: Spacing.xs, marginTop: Spacing.sm, alignSelf: 'flex-start', minHeight: 36 },
    callText: { ...Type.subhead, fontWeight: '600', color: Colors.primaryText },
    label: { ...Type.footnote, fontWeight: '600', color: Colors.textSecondary, marginTop: Spacing.md, marginBottom: Spacing.xs },
    inputRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Spacing.xs,
      borderWidth: 1.5,
      borderColor: Colors.primaryBorder,
      borderRadius: Radius.lg,
      paddingHorizontal: Spacing.md,
      backgroundColor: Colors.surface,
    },
    inputRowError: { borderColor: Colors.error },
    rupee: { ...Type.headline, color: Colors.textSecondary },
    input: { flex: 1, ...Type.title3, color: Colors.textPrimary, paddingVertical: Spacing.sm },
    error: { ...Type.footnote, color: Colors.errorText, marginTop: Spacing.xs },
    chips: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.xs },
    chip: { paddingHorizontal: 12, minHeight: 36, justifyContent: 'center', borderRadius: Radius.full, borderWidth: 1, borderColor: Colors.border, backgroundColor: Colors.surface },
    chipActive: { backgroundColor: Colors.primaryLight, borderColor: Colors.primaryBorder },
    chipText: { ...Type.footnote, fontWeight: '600', color: Colors.textSecondary },
    chipTextActive: { color: Colors.primaryText },
    note: { ...Type.footnote, color: Colors.textTertiary, marginTop: Spacing.sm },
    save: { marginTop: Spacing.md, minHeight: 52, borderRadius: Radius.lg, backgroundColor: Colors.primary, alignItems: 'center', justifyContent: 'center' },
    savePressed: { backgroundColor: Colors.primaryDark },
    saveDisabled: { opacity: 0.7 },
    saveText: { ...Type.headline, color: Colors.onPrimary },
    block: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: Spacing.xs, minHeight: 48, marginTop: Spacing.xs },
    blockText: { ...Type.headline },
  })
)
