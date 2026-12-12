import CustomTextInput from '@/components/common/CustomTextInput'
import { signalError } from '@/components/auth/AuthUI'
import SelectField from '@/components/vendor/SelectField'
import { Colors, Radius, Spacing, Type, themed } from '@/constants/theme'
import { GST_RATES, MATERIAL_UNITS, VENDOR_CATEGORIES } from '@/constants/vendor'
import { vendorProductHref } from '@/constants/vendorRoutes'
import { addProduct, browseCatalogue, formatRupees, unitLabel, type CatalogueTreeNode } from '@/functions/vendorStock'
import { Ionicons } from '@expo/vector-icons'
import { useRouter } from 'expo-router'
import React, { useEffect, useRef, useState } from 'react'
import { ActivityIndicator, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { toast } from 'sonner-native'

// "My own product" (Xsite-Vendor-Plan.md step 12): a product that isn't in the
// catalogue. The API matches it to an existing catalogue product if it is one,
// or adds it to the catalogue for every shop (decision 12 Dec 2026).
// Four short sections (what it is, details, price, stock); only the first is
// required. Add stays on screen; a failed check scrolls to the first problem.

type Errors = Partial<Record<string, string>>
type SectionKey = 'what' | 'price' | 'stock'

const FIELD_SECTION: Record<string, SectionKey> = {
  name: 'what',
  category: 'what',
  subcategory: 'what',
  unit: 'what',
  price: 'price',
  openingStock: 'stock',
  reorderLevel: 'stock',
}

const focusInput = (ref: React.RefObject<TextInput | null>) => (ref.current as unknown as { focus?: () => void } | null)?.focus?.()
const numberText = (t: string) => t.replace(/[^\d.]/g, '')

export default function NewVendorProduct() {
  const router = useRouter()
  const scrollRef = useRef<React.ComponentRef<typeof ScrollView>>(null)
  const sectionY = useRef<Partial<Record<SectionKey, number>>>({})
  const nameRef = useRef<TextInput>(null)
  const sizeRef = useRef<TextInput>(null)
  const gradeRef = useRef<TextInput>(null)
  const priceRef = useRef<TextInput>(null)
  const openingRef = useRef<TextInput>(null)
  const reorderRef = useRef<TextInput>(null)

  const [tree, setTree] = useState<CatalogueTreeNode[]>([])
  const [name, setName] = useState('')
  const [category, setCategory] = useState<string | null>(null)
  const [subcategory, setSubcategory] = useState<string | null>(null)
  const [unit, setUnit] = useState<string | null>(null)
  const [brand, setBrand] = useState('')
  const [grade, setGrade] = useState('')
  const [size, setSize] = useState('')
  const [price, setPrice] = useState('')
  const [inclGst, setInclGst] = useState(false)
  const [gstRate, setGstRate] = useState(18)
  const [opening, setOpening] = useState('')
  const [reorder, setReorder] = useState('')
  const [errors, setErrors] = useState<Errors>({})
  const [saving, setSaving] = useState(false)

  // Types come from the catalogue, so new products file in with the rest
  useEffect(() => {
    let active = true
    browseCatalogue({ limit: 1 }).then((r) => {
      if (active && r.success) setTree(r.data.categories)
    })
    return () => {
      active = false
    }
  }, [])

  const categoryCounts = new Map(tree.map((c) => [c.name, c.count]))
  const types = (tree.find((c) => c.name === category)?.subcategories ?? []).filter((s) => s.name !== 'Other')
  const errorCount = Object.values(errors).filter(Boolean).length

  const clear = (field: string) => setErrors((e) => (e[field] ? { ...e, [field]: undefined } : e))

  const showErrors = (next: Errors) => {
    setErrors(next)
    const first = Object.keys(next).find((k) => next[k])
    if (!first) return
    signalError(next[first]!)
    const y = sectionY.current[FIELD_SECTION[first] ?? 'what']
    if (y !== undefined) scrollRef.current?.scrollTo({ y: Math.max(0, y - Spacing.sm), animated: true })
    if (first === 'name') setTimeout(() => focusInput(nameRef), 250)
  }

  const priceNum = price.trim() === '' ? null : Number(price)
  const pricePaise = priceNum !== null && Number.isFinite(priceNum) && priceNum > 0 ? Math.round(priceNum * 100) : null
  const builderPays = pricePaise === null ? null : inclGst ? pricePaise : Math.round(pricePaise * (1 + gstRate / 100))

  const submit = async () => {
    const next: Errors = {}
    if (name.trim().length < 2) next.name = 'Enter the product name.'
    if (!category) next.category = 'Choose a category.'
    if (!unit) next.unit = 'Choose the unit you sell it in.'
    if (priceNum !== null && (!Number.isFinite(priceNum) || priceNum < 0)) next.price = 'Enter the price in rupees, like 410 or 410.50.'
    const openingNum = opening.trim() === '' ? 0 : Number(opening)
    if (!Number.isFinite(openingNum) || openingNum < 0) next.openingStock = 'Enter 0 or more.'
    const reorderNum = reorder.trim() === '' ? 0 : Number(reorder)
    if (!Number.isFinite(reorderNum) || reorderNum < 0) next.reorderLevel = 'Enter 0 or more.'
    if (Object.keys(next).length) {
      showErrors(next)
      return
    }

    setSaving(true)
    const result = await addProduct({
      name: name.trim(),
      category,
      ...(subcategory ? { subcategory } : {}),
      unit,
      ...(brand.trim() ? { brand: brand.trim() } : {}),
      ...(grade.trim() ? { grade: grade.trim() } : {}),
      ...(size.trim() ? { size: size.trim() } : {}),
      price: { amount: priceNum === null ? null : Math.round(priceNum * 100), gstRate, inclGst },
      openingStock: openingNum,
      reorderLevel: reorderNum,
    })
    setSaving(false)

    if (!result.success) {
      if (result.field) showErrors({ [result.field.startsWith('price') ? 'price' : result.field]: result.error })
      else {
        toast.error(result.error)
        signalError(result.error)
      }
      return
    }
    toast.success(result.message ?? 'Product added')
    router.replace(vendorProductHref(result.data.product._id))
  }

  const unitOne = unit ? unitLabel(unit, 1) : 'unit'

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'left', 'right', 'bottom']}>
      <View style={styles.topBar}>
        <Pressable onPress={() => router.back()} style={styles.backButton} accessibilityRole="button" accessibilityLabel="Back">
          <Ionicons name="chevron-back" size={24} color={Colors.textPrimary} />
        </Pressable>
        <View style={styles.topText}>
          <Text style={styles.topTitle} accessibilityRole="header">
            My own product
          </Text>
          <Text style={styles.topSubtitle}>For something that isn&apos;t in the catalogue</Text>
        </View>
      </View>

      <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView
          ref={scrollRef}
          contentContainerStyle={styles.content}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="interactive"
        >
          <View style={styles.info}>
            <Ionicons name="information-circle-outline" size={20} color={Colors.primaryText} />
            <Text style={styles.infoText}>
              If it&apos;s already in the catalogue we link it to that product. If not, it&apos;s added so other shops can find it too.
            </Text>
          </View>

          {/* 1. What it is */}
          <Section
            title="What is it?"
            icon="cube-outline"
            onLayout={(y) => (sectionY.current.what = y)}
          >
            <CustomTextInput
              ref={nameRef}
              label="Product name *"
              placeholder="Local Red Bricks"
              hint="Write it the way builders ask for it"
              value={name}
              onChangeText={(t) => {
                setName(t)
                clear('name')
              }}
              error={errors.name}
              maxLength={160}
              autoCapitalize="words"
              returnKeyType="done"
            />

            <View>
              <View style={styles.selectRow}>
                <SelectField
                  label="Category *"
                  value={category}
                  allLabel="Choose"
                  options={VENDOR_CATEGORIES.map((c) => ({ value: c, label: c, count: categoryCounts.get(c) }))}
                  onChange={(v) => {
                    setCategory(v)
                    setSubcategory(null)
                    clear('category')
                  }}
                />
                <SelectField
                  label="Type"
                  value={subcategory}
                  allLabel={types.length ? 'Any' : 'None'}
                  options={types.map((s) => ({ value: s.name, label: s.name, count: s.count }))}
                  onChange={setSubcategory}
                  disabled={!category || types.length === 0}
                  disabledHint={category ? 'None' : 'Category first'}
                />
              </View>
              {!!errors.category && <Text style={styles.error}>{errors.category}</Text>}
            </View>

            <View>
              <Text style={styles.fieldLabel}>Sold in *</Text>
              <View style={styles.chips} accessibilityRole="radiogroup" accessibilityLabel="Sold in">
                {MATERIAL_UNITS.map((u) => (
                  <Choice
                    key={u}
                    label={u}
                    selected={unit === u}
                    onPress={() => {
                      setUnit(u)
                      clear('unit')
                    }}
                  />
                ))}
              </View>
              {!!errors.unit && <Text style={styles.error}>{errors.unit}</Text>}
            </View>
          </Section>

          {/* 2. Details */}
          <Section title="Details" icon="pricetags-outline" optional>
            <View style={styles.row}>
              <View style={styles.rowItem}>
                <CustomTextInput
                  label="Brand"
                  placeholder="Any"
                  value={brand}
                  onChangeText={setBrand}
                  maxLength={80}
                  autoCapitalize="words"
                  returnKeyType="next"
                  submitBehavior="submit"
                  onSubmitEditing={() => focusInput(sizeRef)}
                />
              </View>
              <View style={styles.rowItem}>
                <CustomTextInput
                  ref={sizeRef}
                  label="Size"
                  placeholder="9 inch"
                  value={size}
                  onChangeText={setSize}
                  maxLength={80}
                  returnKeyType="next"
                  submitBehavior="submit"
                  onSubmitEditing={() => focusInput(gradeRef)}
                />
              </View>
            </View>
            <CustomTextInput
              ref={gradeRef}
              label="Grade"
              placeholder="First class"
              value={grade}
              onChangeText={setGrade}
              maxLength={80}
              returnKeyType="next"
              submitBehavior="submit"
              onSubmitEditing={() => focusInput(priceRef)}
            />
          </Section>

          {/* 3. Price */}
          <Section title="Price" icon="cash-outline" optional onLayout={(y) => (sectionY.current.price = y)}>
            <CustomTextInput
              ref={priceRef}
              label={`Price per ${unitOne} (₹)`}
              placeholder="Set later"
              hint={priceNum === null ? 'You can set it later on the product' : undefined}
              value={price}
              onChangeText={(t) => {
                setPrice(numberText(t))
                clear('price')
              }}
              error={errors.price}
              keyboardType="decimal-pad"
              returnKeyType="next"
              submitBehavior="submit"
              onSubmitEditing={() => focusInput(openingRef)}
            />
            <View style={styles.segment} accessibilityRole="radiogroup" accessibilityLabel="Is GST in the price?">
              {([false, true] as const).map((v) => (
                <Pressable
                  key={String(v)}
                  onPress={() => setInclGst(v)}
                  style={[styles.segmentItem, inclGst === v && styles.segmentItemOn]}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: inclGst === v }}
                >
                  <Text style={[styles.segmentText, inclGst === v && styles.segmentTextOn]}>{v ? 'GST included' : 'Plus GST'}</Text>
                </Pressable>
              ))}
            </View>
            <View>
              <Text style={styles.fieldLabel}>GST rate</Text>
              <View style={styles.chips} accessibilityRole="radiogroup" accessibilityLabel="GST rate">
                {GST_RATES.map((r) => (
                  <Choice key={r} label={`${r}%`} selected={gstRate === r} onPress={() => setGstRate(r)} wide />
                ))}
              </View>
            </View>
            {builderPays !== null && (
              <View style={styles.preview} accessibilityLiveRegion="polite">
                <Text style={styles.previewLabel}>Builders pay</Text>
                <Text style={styles.previewValue}>
                  {formatRupees(builderPays)} <Text style={styles.previewUnit}>per {unitOne} incl. GST</Text>
                </Text>
              </View>
            )}
          </Section>

          {/* 4. Stock */}
          <Section title="Stock" icon="layers-outline" optional onLayout={(y) => (sectionY.current.stock = y)}>
            <View style={styles.row}>
              <View style={styles.rowItem}>
                <CustomTextInput
                  ref={openingRef}
                  label={`In stock now${unit ? ` (${unit})` : ''}`}
                  placeholder="0"
                  value={opening}
                  onChangeText={(t) => {
                    setOpening(numberText(t))
                    clear('openingStock')
                  }}
                  error={errors.openingStock}
                  keyboardType="decimal-pad"
                  returnKeyType="next"
                  submitBehavior="submit"
                  onSubmitEditing={() => focusInput(reorderRef)}
                />
              </View>
              <View style={styles.rowItem}>
                <CustomTextInput
                  ref={reorderRef}
                  label="Low below"
                  placeholder="0"
                  value={reorder}
                  onChangeText={(t) => {
                    setReorder(numberText(t))
                    clear('reorderLevel')
                  }}
                  error={errors.reorderLevel}
                  keyboardType="decimal-pad"
                  returnKeyType="done"
                />
              </View>
            </View>
            <Text style={styles.hint}>The product shows as Low when stock reaches this number.</Text>
          </Section>
        </ScrollView>

        {/* Always reachable */}
        <View style={styles.footer}>
          {errorCount > 0 && (
            <Text style={styles.footerError} accessibilityLiveRegion="polite">
              {errorCount === 1 ? '1 thing to fix above' : `${errorCount} things to fix above`}
            </Text>
          )}
          <Pressable
            onPress={submit}
            disabled={saving}
            style={({ pressed }) => [styles.saveButton, pressed && styles.pressed, saving && styles.disabled]}
            accessibilityRole="button"
            accessibilityState={{ busy: saving, disabled: saving }}
          >
            {saving ? <ActivityIndicator color={Colors.onPrimary} /> : <Ionicons name="add" size={20} color={Colors.onPrimary} />}
            <Text style={styles.saveText}>{saving ? 'Adding…' : 'Add product'}</Text>
          </Pressable>
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  )
}

function Section({
  title,
  icon,
  optional,
  onLayout,
  children,
}: {
  title: string
  icon: keyof typeof Ionicons.glyphMap
  optional?: boolean
  onLayout?: (y: number) => void
  children: React.ReactNode
}) {
  return (
    <View style={styles.section} onLayout={onLayout ? (e) => onLayout(e.nativeEvent.layout.y) : undefined}>
      <View style={styles.sectionHead}>
        <View style={styles.sectionIcon} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
          <Ionicons name={icon} size={18} color={Colors.primaryText} />
        </View>
        <Text style={styles.sectionTitle} accessibilityRole="header">
          {title}
        </Text>
        {optional && <Text style={styles.optional}>Optional</Text>}
      </View>
      <View style={styles.sectionBody}>{children}</View>
    </View>
  )
}

function Choice({ label, selected, onPress, wide }: { label: string; selected: boolean; onPress: () => void; wide?: boolean }) {
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [styles.chip, wide && styles.chipWide, selected && styles.chipSelected, pressed && !selected && styles.chipPressed]}
      accessibilityRole="radio"
      accessibilityState={{ checked: selected }}
    >
      {selected && <Ionicons name="checkmark" size={14} color={Colors.onPrimary} />}
      <Text style={[styles.chipText, selected && styles.chipTextSelected]}>{label}</Text>
    </Pressable>
  )
}

const styles = themed(() =>
  StyleSheet.create({
    safe: { flex: 1, backgroundColor: Colors.background },
    flex: { flex: 1 },
    topBar: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: Spacing.xs, paddingVertical: 2 },
    backButton: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
    topText: { flex: 1 },
    topTitle: { ...Type.headline, color: Colors.textPrimary },
    topSubtitle: { ...Type.footnote, color: Colors.textSecondary },
    content: { padding: Spacing.md, paddingTop: Spacing.xs, gap: Spacing.md, paddingBottom: Spacing.lg },
    info: { flexDirection: 'row', gap: Spacing.xs, padding: Spacing.sm + 2, borderRadius: Radius.lg, backgroundColor: Colors.primaryLight },
    infoText: { flex: 1, ...Type.footnote, color: Colors.primaryText },
    section: { borderRadius: Radius.xl, borderWidth: 1, borderColor: Colors.border, backgroundColor: Colors.surface, overflow: 'hidden' },
    sectionHead: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Spacing.sm,
      paddingHorizontal: Spacing.md,
      paddingTop: Spacing.md,
    },
    sectionIcon: { width: 32, height: 32, borderRadius: Radius.md, alignItems: 'center', justifyContent: 'center', backgroundColor: Colors.primaryLight },
    sectionTitle: { flex: 1, ...Type.headline, color: Colors.textPrimary },
    optional: { ...Type.caption1, fontWeight: '600', color: Colors.textSecondary, paddingHorizontal: 8, paddingVertical: 2, borderRadius: Radius.full, backgroundColor: Colors.fill },
    sectionBody: { padding: Spacing.md, gap: Spacing.md },
    fieldLabel: { fontSize: 15, fontWeight: '600', color: Colors.textPrimary, marginBottom: 8 },
    hint: { ...Type.footnote, color: Colors.textSecondary, marginTop: -Spacing.xs },
    error: { ...Type.footnote, color: Colors.errorText, marginTop: 6 },
    selectRow: { flexDirection: 'row', gap: Spacing.sm },
    chips: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.xs },
    chip: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      minHeight: 44,
      paddingHorizontal: 14,
      justifyContent: 'center',
      borderRadius: Radius.full,
      borderWidth: 1,
      borderColor: Colors.fillStrong,
      backgroundColor: Colors.surface,
    },
    chipWide: { minWidth: 60 },
    chipSelected: { backgroundColor: Colors.primary, borderColor: Colors.primary },
    chipPressed: { backgroundColor: Colors.fill },
    chipText: { ...Type.subhead, fontWeight: '600', color: Colors.textPrimary },
    chipTextSelected: { color: Colors.onPrimary },
    row: { flexDirection: 'row', gap: Spacing.sm },
    rowItem: { flex: 1 },
    segment: { flexDirection: 'row', gap: 4, padding: 4, borderRadius: Radius.lg, backgroundColor: Colors.fill },
    segmentItem: { flex: 1, minHeight: 40, alignItems: 'center', justifyContent: 'center', borderRadius: Radius.md },
    segmentItemOn: { backgroundColor: Colors.surface, borderWidth: 1, borderColor: Colors.primaryBorder },
    segmentText: { ...Type.subhead, fontWeight: '600', color: Colors.textSecondary },
    segmentTextOn: { color: Colors.primaryText },
    preview: { padding: Spacing.sm + 2, borderRadius: Radius.md, backgroundColor: Colors.successLight, gap: 2 },
    previewLabel: { ...Type.caption1, fontWeight: '600', color: Colors.successText },
    previewValue: { ...Type.title3, color: Colors.successText, fontVariant: ['tabular-nums'] },
    previewUnit: { ...Type.footnote, fontWeight: '400', color: Colors.successText },
    footer: {
      paddingHorizontal: Spacing.md,
      paddingTop: Spacing.sm,
      paddingBottom: Spacing.sm,
      gap: Spacing.xs,
      backgroundColor: Colors.surfaceElevated,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: Colors.separator,
    },
    footerError: { ...Type.footnote, fontWeight: '600', color: Colors.errorText, textAlign: 'center' },
    saveButton: { flexDirection: 'row', gap: Spacing.xs, alignItems: 'center', justifyContent: 'center', minHeight: 52, borderRadius: Radius.lg, backgroundColor: Colors.primary },
    saveText: { ...Type.headline, color: Colors.onPrimary },
    pressed: { opacity: 0.85 },
    disabled: { opacity: 0.6 },
  })
)
