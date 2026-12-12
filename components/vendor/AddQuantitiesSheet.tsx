import { Colors, Radius, Spacing, Type, themed } from '@/constants/theme'
import { unitLabel } from '@/functions/vendorStock'
import { Ionicons } from '@expo/vector-icons'
import React, { useEffect, useRef, useState } from 'react'
import { ActivityIndicator, FlatList, KeyboardAvoidingView, Modal, Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'

// Second step of "Add from catalogue" (12 Dec 2026): the shop enters how much it
// has of each ticked product, then Finish adds them all with that stock.
// A blank box adds the product at zero stock.

export interface PickedProduct {
  masterSku: string
  name: string
  unit: string
  details: string
}

export default function AddQuantitiesSheet({
  visible,
  products,
  saving,
  error,
  onRemove,
  onClose,
  onFinish,
}: {
  visible: boolean
  products: PickedProduct[]
  saving: boolean
  error?: string
  onRemove: (masterSku: string) => void
  onClose: () => void
  onFinish: (items: { masterSku: string; qty: number }[]) => void
}) {
  const [qty, setQty] = useState<Record<string, string>>({})
  const [bad, setBad] = useState<Set<string>>(new Set())
  const [allText, setAllText] = useState('')
  const inputs = useRef(new Map<string, { focus?: () => void } | null>())

  // Fresh boxes each time the step opens
  useEffect(() => {
    if (!visible) return
    const t = setTimeout(() => {
      setQty({})
      setBad(new Set())
      setAllText('')
    }, 0)
    return () => clearTimeout(t)
  }, [visible])

  const parse = (text: string | undefined) => (text === undefined || text.trim() === '' ? 0 : Number(text.replace(/,/g, '')))

  const finish = () => {
    const wrong = new Set(products.filter((p) => !Number.isFinite(parse(qty[p.masterSku]))).map((p) => p.masterSku))
    setBad(wrong)
    if (wrong.size > 0) return
    onFinish(products.map((p) => ({ masterSku: p.masterSku, qty: parse(qty[p.masterSku]) })))
  }

  // "Same for all": fill every box with one quantity
  const applyAll = () => {
    const v = allText.trim()
    if (!v || !Number.isFinite(parse(v))) return
    setQty(Object.fromEntries(products.map((p) => [p.masterSku, v])))
    setBad(new Set())
  }

  const focusNext = (index: number) => {
    const next = products[index + 1]
    if (next) inputs.current.get(next.masterSku)?.focus?.()
    else finish()
  }

  const withStock = products.filter((p) => parse(qty[p.masterSku]) > 0).length

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={saving ? undefined : onClose}>
      <SafeAreaView style={styles.safe} edges={['top', 'left', 'right', 'bottom']}>
        <View style={styles.header}>
          <Pressable onPress={onClose} disabled={saving} hitSlop={8} style={styles.headerButton} accessibilityRole="button" accessibilityLabel="Back to the catalogue">
            <Ionicons name="chevron-back" size={24} color={Colors.textPrimary} />
          </Pressable>
          <View style={styles.headerText}>
            <Text style={styles.title} accessibilityRole="header">
              How much do you have?
            </Text>
            <Text style={styles.subtitle}>Step 2 of 2 · Leave blank for zero stock</Text>
          </View>
        </View>

        <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <FlatList
            data={products}
            keyExtractor={(p) => p.masterSku}
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={styles.list}
            ItemSeparatorComponent={() => <View style={styles.separator} />}
            ListHeaderComponent={
              products.length > 1 ? (
                <View style={styles.allRow}>
                  <Text style={styles.allLabel}>Same quantity for all {products.length}</Text>
                  <TextInput
                    value={allText}
                    onChangeText={(t) => setAllText(t.replace(/[^\d.,]/g, ''))}
                    keyboardType="decimal-pad"
                    placeholder="0"
                    placeholderTextColor={Colors.textTertiary}
                    style={styles.allInput}
                    editable={!saving}
                    returnKeyType="done"
                    onSubmitEditing={applyAll}
                    accessibilityLabel={`Same quantity for all ${products.length} products`}
                  />
                  <Pressable
                    onPress={applyAll}
                    disabled={saving || !allText.trim()}
                    style={({ pressed }) => [styles.allButton, (!allText.trim() || saving) && styles.disabled, pressed && styles.pressed]}
                    accessibilityRole="button"
                    accessibilityState={{ disabled: saving || !allText.trim() }}
                  >
                    <Text style={styles.allButtonText}>Apply</Text>
                  </Pressable>
                </View>
              ) : undefined
            }
            renderItem={({ item, index }) => {
              const isBad = bad.has(item.masterSku)
              return (
                <View style={styles.row}>
                  <View style={styles.rowText}>
                    <Text style={styles.name} numberOfLines={2}>
                      {item.name}
                    </Text>
                    {!!item.details && (
                      <Text style={styles.details} numberOfLines={1}>
                        {item.details}
                      </Text>
                    )}
                    {isBad && <Text style={styles.error}>Enter a number, like 50 or 2.5</Text>}
                  </View>
                  <View style={[styles.qtyBox, isBad && styles.qtyBoxBad]}>
                    <TextInput
                      ref={(r) => {
                        inputs.current.set(item.masterSku, r as unknown as { focus?: () => void } | null)
                      }}
                      value={qty[item.masterSku] ?? ''}
                      onChangeText={(t) => {
                        setQty((prev) => ({ ...prev, [item.masterSku]: t.replace(/[^\d.,]/g, '') }))
                        if (isBad) setBad((prev) => new Set([...prev].filter((s) => s !== item.masterSku)))
                      }}
                      keyboardType="decimal-pad"
                      placeholder="0"
                      placeholderTextColor={Colors.textTertiary}
                      style={styles.qtyInput}
                      editable={!saving}
                      accessibilityLabel={`Quantity of ${item.name} in ${item.unit}`}
                      returnKeyType={index < products.length - 1 ? 'next' : 'done'}
                      submitBehavior={index < products.length - 1 ? 'submit' : 'blurAndSubmit'}
                      onSubmitEditing={() => focusNext(index)}
                    />
                    <Text style={styles.unit} numberOfLines={1}>
                      {unitLabel(item.unit, parse(qty[item.masterSku]))}
                    </Text>
                  </View>
                  <Pressable
                    onPress={() => onRemove(item.masterSku)}
                    disabled={saving}
                    hitSlop={6}
                    style={styles.remove}
                    accessibilityRole="button"
                    accessibilityLabel={`Don't add ${item.name}`}
                  >
                    <Ionicons name="close" size={20} color={Colors.textSecondary} />
                  </Pressable>
                </View>
              )
            }}
          />

          <View style={styles.footer}>
            <Text style={styles.footerSummary}>
              {withStock} of {products.length} with stock{withStock < products.length ? ` · ${products.length - withStock} at zero` : ''}
            </Text>
            {!!error && (
              <Text style={styles.footerError} accessibilityLiveRegion="polite">
                {error}
              </Text>
            )}
            <Pressable
              onPress={finish}
              disabled={saving || products.length === 0}
              style={({ pressed }) => [styles.finish, pressed && styles.pressed, (saving || products.length === 0) && styles.disabled]}
              accessibilityRole="button"
              accessibilityState={{ busy: saving }}
            >
              {saving && <ActivityIndicator color={Colors.onPrimary} />}
              <Text style={styles.finishText}>{saving ? 'Adding…' : `Finish · add ${products.length}`}</Text>
            </Pressable>
          </View>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </Modal>
  )
}

const styles = themed(() =>
  StyleSheet.create({
    safe: { flex: 1, backgroundColor: Colors.background },
    flex: { flex: 1 },
    header: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: Spacing.xs, paddingVertical: Spacing.xs },
    headerButton: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
    headerText: { flex: 1 },
    title: { ...Type.headline, color: Colors.textPrimary },
    subtitle: { ...Type.footnote, color: Colors.textSecondary },
    list: { paddingBottom: Spacing.lg },
    separator: { height: StyleSheet.hairlineWidth, backgroundColor: Colors.separator, marginLeft: Spacing.md },
    row: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm, paddingLeft: Spacing.md, paddingRight: Spacing.xs, paddingVertical: Spacing.sm, backgroundColor: Colors.surface },
    rowText: { flex: 1, minWidth: 0, gap: 2 },
    name: { ...Type.callout, fontWeight: '600', color: Colors.textPrimary },
    details: { ...Type.footnote, color: Colors.textSecondary },
    error: { ...Type.footnote, color: Colors.errorText },
    qtyBox: {
      width: 128,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      minHeight: 46,
      paddingHorizontal: Spacing.sm,
      borderRadius: Radius.md,
      borderWidth: 1,
      borderColor: Colors.fillStrong,
      backgroundColor: Colors.surface,
    },
    qtyBoxBad: { borderColor: Colors.errorText },
    qtyInput: { flex: 1, minWidth: 0, ...Type.headline, color: Colors.textPrimary, paddingVertical: 6, textAlign: 'right', fontVariant: ['tabular-nums'] },
    unit: { ...Type.footnote, color: Colors.textSecondary, maxWidth: 56 },
    remove: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
    footer: {
      padding: Spacing.md,
      gap: Spacing.xs,
      backgroundColor: Colors.surfaceElevated,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: Colors.separator,
    },
    footerError: { ...Type.footnote, color: Colors.errorText },
    footerSummary: { ...Type.footnote, color: Colors.textSecondary, textAlign: 'center', fontVariant: ['tabular-nums'] },
    allRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Spacing.sm,
      margin: Spacing.md,
      marginTop: Spacing.xs,
      padding: Spacing.sm,
      paddingLeft: Spacing.md,
      borderRadius: Radius.lg,
      backgroundColor: Colors.primaryLight,
    },
    allLabel: { flex: 1, ...Type.subhead, fontWeight: '600', color: Colors.primaryText },
    allInput: {
      width: 80,
      minHeight: 44,
      paddingHorizontal: Spacing.sm,
      borderRadius: Radius.md,
      borderWidth: 1,
      borderColor: Colors.primaryBorder,
      backgroundColor: Colors.surface,
      ...Type.headline,
      color: Colors.textPrimary,
      textAlign: 'right',
      fontVariant: ['tabular-nums'],
    },
    allButton: { minHeight: 44, paddingHorizontal: Spacing.md, borderRadius: Radius.md, alignItems: 'center', justifyContent: 'center', backgroundColor: Colors.primary },
    allButtonText: { ...Type.subhead, fontWeight: '700', color: Colors.onPrimary },
    finish: { minHeight: 52, flexDirection: 'row', gap: Spacing.xs, alignItems: 'center', justifyContent: 'center', borderRadius: Radius.lg, backgroundColor: Colors.primary },
    finishText: { ...Type.headline, color: Colors.onPrimary },
    pressed: { opacity: 0.85 },
    disabled: { opacity: 0.6 },
  })
)
