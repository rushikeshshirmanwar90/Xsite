import CustomTextInput from '@/components/common/CustomTextInput'
import PriceTotals from '@/components/vendor/PriceTotals'
import { Colors, Radius, Spacing, Type, themed } from '@/constants/theme'
import { VENDOR_CATEGORIES } from '@/constants/vendor'
import {
  GST_RATES,
  PRODUCT_UNITS,
  fromPaise,
  oneUnit,
  parseQtyInput,
  toPaise,
  type MasterItem,
  type Product,
  type ProductInput,
  type ProductUnit,
} from '@/functions/vendorStock'
import React from 'react'
import { Text, tr } from '@/i18n/native';
import { Pressable, StyleSheet, Switch, View } from 'react-native'

// The product fields, shared by "Add product" and the product detail screen
// (Xsite-Vendor-Plan.md step 12). Values are kept as text while typing and
// turned into an API body by formToInput, which also checks them.

export interface ProductFormValues {
  masterSku?: string
  name: string
  category: string
  unit: ProductUnit | ''
  size: string
  brand: string
  grade: string
  /** rupees, as typed: what builders pay */
  price: string
  /** rupees, as typed: what the shop pays (only the shop sees it) */
  purchasePrice: string
  gstRate: number
  inclGst: boolean
  reorderLevel: string
  /** comma or space separated */
  searchWords: string
  /** only when adding */
  openingStock: string
}

export type ProductFormErrors = Partial<Record<'name' | 'category' | 'unit' | 'price' | 'purchasePrice' | 'reorderLevel' | 'openingStock', string>>

export const emptyForm = (category = ''): ProductFormValues => ({
  name: '',
  category,
  unit: '',
  size: '',
  brand: '',
  grade: '',
  price: '',
  purchasePrice: '',
  gstRate: 18,
  inclGst: false,
  reorderLevel: '',
  searchWords: '',
  openingStock: '',
})

export const formFromMaster = (item: MasterItem): ProductFormValues => ({
  ...emptyForm(item.category),
  masterSku: item.masterSku,
  name: item.name,
  unit: item.unit,
  size: item.size ?? '',
  brand: item.brand ?? '',
  grade: item.grade ?? '',
  gstRate: (GST_RATES as readonly number[]).includes(item.gstRate) ? item.gstRate : 18,
  reorderLevel: item.reorderLevel ? String(item.reorderLevel) : '',
  searchWords: item.searchTokens.join(', '),
})

export const formFromProduct = (p: Product): ProductFormValues => ({
  masterSku: p.masterSku ?? undefined,
  name: p.name,
  category: p.category,
  unit: p.unit,
  size: p.size ?? '',
  brand: p.brand ?? '',
  grade: p.grade ?? '',
  price: fromPaise(p.price.amount),
  purchasePrice: fromPaise(p.purchasePrice?.amount ?? null),
  gstRate: p.price.gstRate,
  inclGst: p.price.inclGst,
  reorderLevel: p.reorderLevel ? String(p.reorderLevel) : '',
  searchWords: p.searchTokens.join(', '),
  openingStock: '',
})

/** Checks the form; returns the API body, or the errors to show. */
export const formToInput = (
  v: ProductFormValues,
  opts: { adding: boolean }
): { ok: true; input: ProductInput } | { ok: false; errors: ProductFormErrors } => {
  const errors: ProductFormErrors = {}
  if (v.name.trim().length < 2) errors.name = 'Enter the product name.'
  if (!v.category) errors.category = 'Choose a category.'
  if (!v.unit) errors.unit = 'Choose how you sell it.'

  const paise = toPaise(v.price)
  if (Number.isNaN(paise)) errors.price = 'Enter the price in rupees, like 380 or 380.50.'
  const cost = toPaise(v.purchasePrice)
  if (Number.isNaN(cost)) errors.purchasePrice = 'Enter the price in rupees, like 350 or 350.50.'

  const reorder = v.reorderLevel.trim() ? parseQtyInput(v.reorderLevel) : 0
  if (!Number.isFinite(reorder) || reorder < 0) errors.reorderLevel = 'Enter a number, 0 or more.'

  const opening = opts.adding && v.openingStock.trim() ? parseQtyInput(v.openingStock) : 0
  if (!Number.isFinite(opening) || opening < 0) errors.openingStock = 'Enter a number, 0 or more.'

  if (Object.keys(errors).length) return { ok: false, errors }

  const input: ProductInput = {
    name: v.name.trim(),
    category: v.category,
    unit: v.unit as ProductUnit,
    size: v.size.trim(),
    brand: v.brand.trim(),
    grade: v.grade.trim(),
    price: { amount: paise, gstRate: v.gstRate, inclGst: v.inclGst },
    reorderLevel: reorder,
    // Editing: an emptied field removes it. Adding: left out when empty
    ...(cost !== null ? { purchasePrice: cost } : opts.adding ? {} : { purchasePrice: null }),
    searchTokens: v.searchWords.split(/[\s,]+/).map((w) => w.trim().toLowerCase()).filter(Boolean),
  }
  if (opts.adding) {
    if (v.masterSku) input.masterSku = v.masterSku
    input.qtyOnHand = opening
  }
  return { ok: true, input }
}

/** Maps a server error field to the form field it belongs under */
export const serverFieldToForm = (field?: string): keyof ProductFormErrors | null => {
  if (!field) return null
  if (field === 'purchasePrice') return 'purchasePrice'
  if (field.startsWith('price')) return 'price'
  if (field === 'qtyOnHand') return 'openingStock'
  return (['name', 'category', 'unit', 'reorderLevel'] as const).find((f) => f === field) ?? null
}

/** Rupees as typed → paise, or null when empty or not a price */
const paiseOrNull = (rupees: string): number | null => {
  const p = toPaise(rupees)
  return p === null || Number.isNaN(p) ? null : p
}

const Chips = <T extends string | number>({
  options,
  value,
  onChange,
  format = (o) => String(o),
  label,
}: {
  options: readonly T[]
  value: T | ''
  onChange: (v: T) => void
  format?: (o: T) => string
  label: string
}) => (
  <View style={styles.chips} accessibilityLabel={tr(label)}>
    {options.map((o) => {
      const active = o === value
      return (
        <Pressable
          key={String(o)}
          onPress={() => onChange(o)}
          style={[styles.chip, active && styles.chipActive]}
          accessibilityRole="radio"
          accessibilityState={{ selected: active }}
          accessibilityLabel={tr(`${label}: ${format(o)}`)}
        >
          <Text style={[styles.chipText, active && styles.chipTextActive]}>{format(o)}</Text>
        </Pressable>
      )
    })}
  </View>
)

export default function ProductForm({
  values,
  errors,
  onChange,
  adding,
}: {
  values: ProductFormValues
  errors: ProductFormErrors
  onChange: (patch: Partial<ProductFormValues>) => void
  adding: boolean
}) {
  const fromMaster = !!values.masterSku

  return (
    <View style={styles.form}>
      <CustomTextInput
        label="Product name"
        value={values.name}
        onChangeText={(name) => onChange({ name })}
        error={errors.name}
        placeholder="e.g. OPC 53 Grade Cement (50 kg)"
        maxLength={200}
      />

      <View>
        <Text style={styles.label}>Category</Text>
        <Chips label="Category" options={VENDOR_CATEGORIES} value={values.category} onChange={(category) => onChange({ category })} />
        {!!errors.category && <Text style={styles.error}>{errors.category}</Text>}
      </View>

      <View>
        <Text style={styles.label}>Sold in</Text>
        {fromMaster && !adding ? (
          <Text style={styles.fixed}>{values.unit}</Text>
        ) : (
          <Chips label="Unit" options={PRODUCT_UNITS} value={values.unit} onChange={(unit) => onChange({ unit })} />
        )}
        {!!errors.unit && <Text style={styles.error}>{errors.unit}</Text>}
      </View>

      {/* Two prices: what the shop pays, and what builders pay */}
      <View style={styles.row}>
        <View style={styles.half}>
          <CustomTextInput
            label={`Cost per ${values.unit ? oneUnit(values.unit) : 'unit'} (₹)`}
            hint="What you pay · only you see it"
            value={values.purchasePrice}
            onChangeText={(purchasePrice) => onChange({ purchasePrice: purchasePrice.replace(/[^0-9.]/g, '') })}
            error={errors.purchasePrice}
            keyboardType="decimal-pad"
            placeholder="Optional"
          />
        </View>
        <View style={styles.half}>
          <CustomTextInput
            label={`Selling per ${values.unit ? oneUnit(values.unit) : 'unit'} (₹)`}
            hint="What builders pay"
            value={values.price}
            onChangeText={(price) => onChange({ price: price.replace(/[^0-9.]/g, '') })}
            error={errors.price}
            keyboardType="decimal-pad"
            placeholder="Not set"
          />
        </View>
      </View>
      {/* GST % right under the prices it applies to, before the totals that use it */}
      <View>
        <Text style={styles.label}>GST %</Text>
        <Chips label="GST rate" options={GST_RATES} value={values.gstRate} onChange={(gstRate) => onChange({ gstRate })} format={(r) => `${r}%`} />
        <View style={styles.switchRow}>
          <Text style={styles.switchLabel}>Selling price already includes GST</Text>
          <Switch
            value={values.inclGst}
            onValueChange={(inclGst) => onChange({ inclGst })}
            trackColor={{ true: Colors.primary, false: Colors.fillStrong }}
            accessibilityLabel={tr("Selling price already includes GST")}
          />
        </View>
      </View>
      {/* Totals worked out from the per-unit prices (and the opening stock, when adding) */}
      <PriceTotals
        qty={adding ? parseQtyInput(values.openingStock) || 0 : 0}
        unit={values.unit}
        buy={paiseOrNull(values.purchasePrice)}
        sell={paiseOrNull(values.price)}
        gstRate={values.gstRate}
        inclGst={values.inclGst}
      />

      <CustomTextInput
        label="Alert me at"
        hint={values.unit ? `Low stock below this many ${values.unit}` : 'Low stock level'}
        value={values.reorderLevel}
        onChangeText={(reorderLevel) => onChange({ reorderLevel: reorderLevel.replace(/[^0-9.]/g, '') })}
        error={errors.reorderLevel}
        keyboardType="decimal-pad"
        placeholder="0"
      />

      {adding && (
        <CustomTextInput
          label={`Stock in the shop now${values.unit ? ` (${values.unit})` : ''}`}
          value={values.openingStock}
          onChangeText={(openingStock) => onChange({ openingStock: openingStock.replace(/[^0-9.]/g, '') })}
          error={errors.openingStock}
          keyboardType="decimal-pad"
          placeholder="0"
        />
      )}

      <View style={styles.row}>
        <View style={styles.half}>
          <CustomTextInput label="Size" value={values.size} onChangeText={(size) => onChange({ size })} placeholder="e.g. 12 mm" maxLength={80} />
        </View>
        <View style={styles.half}>
          <CustomTextInput label="Brand" value={values.brand} onChangeText={(brand) => onChange({ brand })} placeholder="e.g. Tata" maxLength={80} />
        </View>
      </View>
      <CustomTextInput label="Grade" value={values.grade} onChangeText={(grade) => onChange({ grade })} placeholder="e.g. Fe 500D" maxLength={80} />
      <CustomTextInput
        label="Other names builders use"
        hint="Helps search, e.g. saria, reti, gitti"
        value={values.searchWords}
        onChangeText={(searchWords) => onChange({ searchWords })}
        placeholder="saria, sariya"
        autoCapitalize="none"
      />
    </View>
  )
}

const styles = themed(() =>
  StyleSheet.create({
    form: { gap: Spacing.md },
    label: { ...Type.footnote, fontWeight: '600', color: Colors.textSecondary, marginBottom: Spacing.xs },
    fixed: { ...Type.callout, color: Colors.textPrimary },
    error: { ...Type.footnote, color: Colors.errorText, marginTop: Spacing.xxs },
    chips: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.xs },
    chip: {
      paddingHorizontal: 12,
      minHeight: 36,
      justifyContent: 'center',
      borderRadius: Radius.full,
      borderWidth: 1,
      borderColor: Colors.border,
      backgroundColor: Colors.surface,
    },
    chipActive: { backgroundColor: Colors.primary, borderColor: Colors.primary },
    chipText: { ...Type.footnote, fontWeight: '600', color: Colors.textSecondary },
    chipTextActive: { color: Colors.onPrimary },
    row: { flexDirection: 'row', gap: Spacing.sm },
    half: { flex: 1 },
    switchRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: Spacing.sm },
    switchLabel: { ...Type.subhead, color: Colors.textPrimary, flex: 1 },
  })
)
