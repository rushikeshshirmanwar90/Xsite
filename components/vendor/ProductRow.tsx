import { Colors, Radius, Spacing, Type, themed } from '@/constants/theme'
import { formatQty, formatRupees, STATUS_LABEL, unitLabel, type VendorProductRow } from '@/functions/vendorStock'
import { Ionicons } from '@expo/vector-icons'
import React from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'

// One product in the vendor Stock list: what it is, its price, how much is in
// stock and the quick − / + buttons (Xsite-Vendor-Plan.md step 12).

export const statusColors = (status: VendorProductRow['status']) =>
  status === 'available'
    ? { fg: Colors.successText, bg: Colors.successLight, border: Colors.successBorder }
    : status === 'low'
      ? { fg: Colors.warningText, bg: Colors.warningLight, border: Colors.warningBorder }
      : { fg: Colors.errorText, bg: Colors.errorLight, border: Colors.errorBorder }

export function StatusChip({ status }: { status: VendorProductRow['status'] }) {
  const c = statusColors(status)
  return (
    <View style={[styles.chip, { backgroundColor: c.bg, borderColor: c.border }]}>
      <Text style={[styles.chipText, { color: c.fg }]}>{STATUS_LABEL[status]}</Text>
    </View>
  )
}

export default function ProductRow({
  product,
  onPress,
  onAdd,
  onRemove,
}: {
  product: VendorProductRow
  onPress: () => void
  onAdd: () => void
  onRemove: () => void
}) {
  const details = [product.size, product.grade && !product.name.includes(product.grade) ? product.grade : null]
    .filter(Boolean)
    .join(' · ')
  const price = product.price.amount
  const priceLine =
    price === null
      ? null
      : `${formatRupees(price)} / ${unitLabel(product.unit, 1)}${product.price.inclGst ? ' incl. GST' : ` + ${product.price.gstRate}% GST`}`

  return (
    <View style={styles.row}>
      <Pressable
        onPress={onPress}
        style={({ pressed }) => [styles.main, pressed && styles.pressed]}
        accessibilityRole="button"
        accessibilityLabel={`${product.name}. ${formatQty(product.qtyOnHand)} ${product.unit}, ${STATUS_LABEL[product.status]}${price === null ? '. No price set' : ''}`}
        accessibilityHint="Opens the product"
      >
        <Text style={styles.name} numberOfLines={2}>
          {product.name}
        </Text>
        {!!details && (
          <Text style={styles.details} numberOfLines={1}>
            {details}
          </Text>
        )}
        {priceLine ? (
          <Text style={styles.price} numberOfLines={1}>
            {priceLine}
          </Text>
        ) : (
          <View style={styles.noPrice}>
            <Ionicons name="pricetag-outline" size={13} color={Colors.warningText} />
            <Text style={styles.noPriceText}>Set your price</Text>
          </View>
        )}
      </Pressable>

      <View style={styles.side}>
        <Text style={styles.qty} numberOfLines={1}>
          {formatQty(product.qtyOnHand)}
          <Text style={styles.unit}> {unitLabel(product.unit, product.qtyOnHand)}</Text>
        </Text>
        <StatusChip status={product.status} />
        <View style={styles.buttons}>
          <Pressable
            onPress={onRemove}
            hitSlop={4}
            style={({ pressed }) => [styles.stepButton, pressed && styles.pressed]}
            accessibilityRole="button"
            accessibilityLabel={`Remove stock of ${product.name}`}
          >
            <Ionicons name="remove" size={20} color={Colors.textPrimary} />
          </Pressable>
          <Pressable
            onPress={onAdd}
            hitSlop={4}
            style={({ pressed }) => [styles.stepButton, styles.stepButtonAdd, pressed && styles.pressed]}
            accessibilityRole="button"
            accessibilityLabel={`Add stock of ${product.name}`}
          >
            <Ionicons name="add" size={20} color={Colors.onPrimary} />
          </Pressable>
        </View>
      </View>
    </View>
  )
}

const styles = themed(() =>
  StyleSheet.create({
    row: {
      flexDirection: 'row',
      gap: Spacing.sm,
      padding: Spacing.md,
      backgroundColor: Colors.surface,
    },
    main: { flex: 1, minWidth: 0, gap: 3 },
    pressed: { opacity: 0.7 },
    name: { ...Type.callout, fontWeight: '600', color: Colors.textPrimary },
    details: { ...Type.footnote, color: Colors.textSecondary },
    price: { ...Type.footnote, color: Colors.textPrimary, fontVariant: ['tabular-nums'] },
    noPrice: { flexDirection: 'row', alignItems: 'center', gap: 4 },
    noPriceText: { ...Type.footnote, fontWeight: '600', color: Colors.warningText },
    side: { alignItems: 'flex-end', gap: 6 },
    qty: { ...Type.headline, color: Colors.textPrimary, fontVariant: ['tabular-nums'] },
    unit: { ...Type.footnote, fontWeight: '400', color: Colors.textSecondary },
    chip: { paddingHorizontal: 8, paddingVertical: 2, borderRadius: Radius.full, borderWidth: 1 },
    chipText: { ...Type.caption1, fontWeight: '700' },
    buttons: { flexDirection: 'row', gap: 8, marginTop: 2 },
    stepButton: {
      width: 44,
      height: 36,
      borderRadius: Radius.md,
      alignItems: 'center',
      justifyContent: 'center',
      borderWidth: 1,
      borderColor: Colors.fillStrong,
      backgroundColor: Colors.surface,
    },
    stepButtonAdd: { backgroundColor: Colors.primary, borderColor: Colors.primary },
  })
)
