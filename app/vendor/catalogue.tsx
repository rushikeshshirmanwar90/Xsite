import AddQuantitiesSheet, { type PickedProduct } from '@/components/vendor/AddQuantitiesSheet'
import SelectField from '@/components/vendor/SelectField'
import { Colors, Radius, Spacing, Type, themed } from '@/constants/theme'
import { VENDOR_PRODUCT_NEW } from '@/constants/vendorRoutes'
import { addFromCatalogue, browseCatalogue, type CatalogueItem, type CatalogueTreeNode } from '@/functions/vendorStock'
import { Ionicons } from '@expo/vector-icons'
import { useRouter } from 'expo-router'
import React, { useCallback, useEffect, useRef, useState } from 'react'
import { ActivityIndicator, FlatList, Platform, Pressable, StyleSheet, Text, TextInput, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { toast } from 'sonner-native'

// "Add from catalogue" (Xsite-Vendor-Plan.md step 12; decision 11 Dec 2026):
// browse the Xsite list and products added by shops by category and
// subcategory, or search; tick products, then enter how much you have of each
// (AddQuantitiesSheet) and finish. Prices are set later on the product.

const PAGE = 50
const MAX_PER_ADD = 200

export default function VendorCatalogue() {
  const router = useRouter()
  const [search, setSearch] = useState('')
  const [q, setQ] = useState('')
  const [category, setCategory] = useState<string | null>(null)
  const [subcategory, setSubcategory] = useState<string | null>(null)

  const [tree, setTree] = useState<CatalogueTreeNode[]>([])
  const [items, setItems] = useState<CatalogueItem[]>([])
  const [total, setTotal] = useState(0)
  const [loading, setLoading] = useState(true)
  const [loadingMore, setLoadingMore] = useState(false)
  const [error, setError] = useState('')
  const [selected, setSelected] = useState<Map<string, PickedProduct>>(new Map())
  const [qtyStep, setQtyStep] = useState(false)
  const [adding, setAdding] = useState(false)
  const [addError, setAddError] = useState('')
  const requestId = useRef(0)

  useEffect(() => {
    const t = setTimeout(() => setQ(search.trim()), 300)
    return () => clearTimeout(t)
  }, [search])

  const load = useCallback(
    async (page = 1) => {
      const id = ++requestId.current
      const result = await browseCatalogue({ category: category ?? undefined, subcategory: subcategory ?? undefined, q: q || undefined, page, limit: PAGE })
      if (id !== requestId.current) return
      if (!result.success) {
        setError(result.error)
        return
      }
      setError('')
      setTree(result.data.categories)
      setTotal(result.data.total)
      setItems((prev) => (page === 1 ? result.data.items : [...prev, ...result.data.items]))
    },
    [category, subcategory, q]
  )

  useEffect(() => {
    let active = true
    const t = setTimeout(() => {
      setLoading(true)
      load(1).finally(() => active && setLoading(false))
    }, 0)
    return () => {
      active = false
      clearTimeout(t)
    }
  }, [load])

  const loadMore = async () => {
    if (loadingMore || items.length >= total) return
    setLoadingMore(true)
    await load(Math.floor(items.length / PAGE) + 1)
    setLoadingMore(false)
  }

  const toggle = (item: CatalogueItem) => {
    if (item.added) return
    setSelected((prev) => {
      const next = new Map(prev)
      if (next.has(item.masterSku)) next.delete(item.masterSku)
      else if (next.size >= MAX_PER_ADD) toast.info(`Add up to ${MAX_PER_ADD} products at a time`)
      else
        next.set(item.masterSku, {
          masterSku: item.masterSku,
          name: item.name,
          unit: item.unit,
          details: [item.brand, item.size || item.grade].filter(Boolean).join(' · '),
        })
      return next
    })
  }

  const removePicked = (sku: string) => {
    const next = new Map(selected)
    next.delete(sku)
    setSelected(next)
    if (next.size === 0) setQtyStep(false)
  }

  // Finish: add every ticked product with the quantity entered for it
  const add = async (items: { masterSku: string; qty: number }[]) => {
    if (items.length === 0 || adding) return
    setAdding(true)
    setAddError('')
    const result = await addFromCatalogue(items)
    setAdding(false)
    if (!result.success) {
      setAddError(result.error)
      return
    }
    setQtyStep(false)
    toast.success(result.message ?? 'Products added')
    router.back()
  }

  const clearAll = () => {
    setCategory(null)
    setSubcategory(null)
    setSearch('')
  }

  const subcategories = tree.find((c) => c.name === category)?.subcategories ?? []

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'left', 'right', 'bottom']}>
      <View style={styles.topBar}>
        <Pressable onPress={() => router.back()} hitSlop={8} style={styles.backButton} accessibilityRole="button" accessibilityLabel="Back">
          <Ionicons name="chevron-back" size={24} color={Colors.textPrimary} />
        </Pressable>
        <View style={styles.topText}>
          <Text style={styles.topTitle} accessibilityRole="header">
            Add from catalogue
          </Text>
          <Text style={styles.topStep}>Step 1 of 2 · Tick what you sell</Text>
        </View>
      </View>

      <View style={styles.controls}>
        <View style={styles.searchBox}>
          <Ionicons name="search" size={18} color={Colors.textSecondary} />
          <TextInput
            value={search}
            onChangeText={setSearch}
            placeholder="Search 2,400+ materials"
            placeholderTextColor={Colors.textSecondary}
            style={styles.searchInput}
            autoCorrect={false}
            returnKeyType="search"
            accessibilityLabel="Search the catalogue"
          />
          {search.length > 0 && (
            <Pressable onPress={() => setSearch('')} style={styles.clearSearch} accessibilityRole="button" accessibilityLabel="Clear search">
              <Ionicons name="close-circle" size={20} color={Colors.textSecondary} />
            </Pressable>
          )}
        </View>

        <View style={styles.filters}>
          <SelectField
            label="Category"
            value={category}
            allLabel="All categories"
            options={tree.map((c) => ({ value: c.name, label: c.name, count: c.count }))}
            onChange={(v) => {
              setCategory(v)
              setSubcategory(null)
            }}
          />
          <SelectField
            label="Subcategory"
            value={subcategory}
            allLabel="All subcategories"
            options={subcategories.map((s) => ({ value: s.name, label: s.name, count: s.count }))}
            onChange={setSubcategory}
            disabled={!category}
            disabledHint="Pick a category first"
          />
        </View>
      </View>

      <FlatList
        data={items}
        keyExtractor={(i) => i.masterSku}
        renderItem={({ item }) => {
          const isSelected = selected.has(item.masterSku)
          const details = [item.brand, item.size || item.grade].filter(Boolean).join(' · ')
          return (
            <Pressable
              onPress={() => toggle(item)}
              disabled={item.added}
              android_ripple={{ color: Colors.fill }}
              style={({ pressed }) => [styles.row, isSelected && styles.rowSelected, pressed && Platform.OS === 'ios' && styles.pressed]}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: isSelected || item.added, disabled: item.added }}
              accessibilityLabel={`${item.name}${details ? `, ${details}` : ''}, sold in ${item.unit}${item.added ? ', already in your products' : ''}`}
            >
              <View style={[styles.check, isSelected && styles.checkOn, item.added && styles.checkAdded]}>
                {(isSelected || item.added) && <Ionicons name="checkmark" size={16} color={item.added ? Colors.successText : Colors.onPrimary} />}
              </View>
              <View style={styles.rowText}>
                <Text style={[styles.rowName, item.added && styles.rowNameAdded]} numberOfLines={2}>
                  {item.name}
                </Text>
                {!!details && (
                  <Text style={styles.rowMeta} numberOfLines={1}>
                    {details}
                  </Text>
                )}
                <View style={styles.badges}>
                  {item.added ? <Badge text="In your products" tone="success" icon="checkmark-circle" /> : item.core && <Badge text="Common" tone="primary" icon="star" />}
                  <Badge text={`${item.unit} · ${item.gstRate}% GST`} tone="neutral" />
                  {item.source === 'shops' && <Badge text="Added by shops" tone="neutral" icon="storefront-outline" />}
                </View>
              </View>
            </Pressable>
          )
        }}
        ItemSeparatorComponent={() => <View style={styles.separator} />}
        ListHeaderComponent={
          !loading && !error ? (
            <View style={styles.countRow}>
              <Text style={styles.count} numberOfLines={1} accessibilityLiveRegion="polite">
                {total.toLocaleString('en-IN')} product{total === 1 ? '' : 's'}
                {subcategory ? ` in ${subcategory}` : category ? ` in ${category}` : ''}
              </Text>
              {(category || q) && (
                <Pressable onPress={clearAll} style={styles.clearFilters} accessibilityRole="button">
                  <Ionicons name="close-circle-outline" size={16} color={Colors.primaryText} />
                  <Text style={styles.clearFiltersText}>Clear</Text>
                </Pressable>
              )}
            </View>
          ) : undefined
        }
        ListEmptyComponent={
          loading ? (
            <SkeletonRows />
          ) : error ? (
            <Pressable onPress={() => load(1)} style={styles.message} accessibilityRole="button">
              <Text style={styles.muted}>{error}</Text>
              <Text style={styles.link}>Try again</Text>
            </Pressable>
          ) : (
            <View style={styles.message}>
              <View style={styles.emptyIcon}>
                <Ionicons name="search-outline" size={26} color={Colors.primaryText} />
              </View>
              <Text style={styles.emptyTitle}>{q ? `Nothing matches “${q}”` : 'No products here'}</Text>
              <Text style={styles.muted}>Try another word or category, or add it yourself. Other shops will find it too.</Text>
              <Pressable onPress={() => router.push(VENDOR_PRODUCT_NEW)} style={({ pressed }) => [styles.emptyButton, pressed && styles.pressed]} accessibilityRole="button">
                <Ionicons name="add" size={18} color={Colors.onPrimary} />
                <Text style={styles.emptyButtonText}>Add my own product</Text>
              </Pressable>
              {(category || q) && (
                <Pressable onPress={clearAll} style={styles.ownLink} accessibilityRole="button">
                  <Text style={styles.link}>Clear search and filters</Text>
                </Pressable>
              )}
            </View>
          )
        }
        ListFooterComponent={
          <View>
            {loadingMore && <ActivityIndicator style={styles.spinner} color={Colors.primary} />}
            {items.length > 0 && items.length >= total && (
              <Pressable onPress={() => router.push(VENDOR_PRODUCT_NEW)} style={styles.ownLink} accessibilityRole="button">
                <Ionicons name="create-outline" size={18} color={Colors.primaryText} />
                <Text style={styles.link}>Can&apos;t find it? Add your own product</Text>
              </Pressable>
            )}
          </View>
        }
        onEndReached={loadMore}
        onEndReachedThreshold={0.4}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        contentContainerStyle={styles.list}
      />

      {selected.size > 0 && (
        <View style={styles.bottomBar}>
          <Pressable onPress={() => setSelected(new Map())} accessibilityRole="button" accessibilityLabel={`Untick all ${selected.size}`} style={styles.clear}>
            <Text style={styles.selectedCount}>{selected.size} ticked</Text>
            <Text style={styles.link}>Untick all</Text>
          </Pressable>
          <Pressable
            onPress={() => {
              setAddError('')
              setQtyStep(true)
            }}
            style={({ pressed }) => [styles.addButton, pressed && styles.pressed]}
            accessibilityRole="button"
            accessibilityLabel={`Next: enter quantities for ${selected.size} product${selected.size === 1 ? '' : 's'}`}
          >
            <Text style={styles.addButtonText}>{`Add ${selected.size} product${selected.size === 1 ? '' : 's'}`}</Text>
            <Ionicons name="arrow-forward" size={18} color={Colors.onPrimary} />
          </Pressable>
        </View>
      )}

      <AddQuantitiesSheet
        visible={qtyStep}
        products={[...selected.values()]}
        saving={adding}
        error={addError}
        onRemove={removePicked}
        onClose={() => setQtyStep(false)}
        onFinish={add}
      />
    </SafeAreaView>
  )
}

// Placeholder rows while the first page loads, so the list doesn't jump
function SkeletonRows() {
  return (
    <View accessibilityLabel="Loading products" accessibilityState={{ busy: true }}>
      {[0, 1, 2, 3, 4, 5].map((i) => (
        <View key={i} style={styles.row}>
          <View style={styles.check} />
          <View style={styles.rowText}>
            <View style={[styles.skeleton, { width: i % 2 ? '70%' : '85%' }]} />
            <View style={[styles.skeleton, styles.skeletonShort]} />
            <View style={[styles.skeleton, styles.skeletonBadge]} />
          </View>
        </View>
      ))}
    </View>
  )
}

function Badge({ text, tone, icon }: { text: string; tone: 'success' | 'primary' | 'neutral'; icon?: keyof typeof Ionicons.glyphMap }) {
  const palette =
    tone === 'success'
      ? { bg: Colors.successLight, fg: Colors.successText }
      : tone === 'primary'
        ? { bg: Colors.primaryLight, fg: Colors.primaryText }
        : { bg: Colors.fill, fg: Colors.textSecondary }
  return (
    <View style={[styles.badge, { backgroundColor: palette.bg }]}>
      {icon && <Ionicons name={icon} size={12} color={palette.fg} />}
      <Text style={[styles.badgeText, { color: palette.fg }]}>{text}</Text>
    </View>
  )
}

const styles = themed(() =>
  StyleSheet.create({
    safe: { flex: 1, backgroundColor: Colors.background },
    topBar: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: Spacing.xs, minHeight: 48 },
    backButton: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
    topText: { flex: 1 },
    topTitle: { ...Type.headline, color: Colors.textPrimary },
    topStep: { ...Type.footnote, color: Colors.textSecondary },
    controls: { paddingHorizontal: Spacing.md },
    searchBox: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Spacing.xs,
      minHeight: 46,
      paddingHorizontal: Spacing.sm + 2,
      borderRadius: Radius.lg,
      borderWidth: 1,
      borderColor: Colors.border,
      backgroundColor: Colors.surface,
    },
    searchInput: { flex: 1, ...Type.callout, color: Colors.textPrimary, paddingVertical: 8 },
    clearSearch: { width: 44, height: 44, marginRight: -Spacing.sm, alignItems: 'center', justifyContent: 'center' },
    filters: { flexDirection: 'row', gap: Spacing.sm, marginTop: Spacing.sm },
    clearFilters: { flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 44, paddingLeft: Spacing.sm },
    clearFiltersText: { ...Type.footnote, fontWeight: '700', color: Colors.primaryText },
    list: { paddingBottom: Spacing.lg },
    countRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: Spacing.md, minHeight: 44, marginTop: Spacing.xs },
    count: { flex: 1, ...Type.footnote, fontWeight: '600', color: Colors.textSecondary },
    row: { flexDirection: 'row', alignItems: 'flex-start', gap: Spacing.sm + 4, paddingHorizontal: Spacing.md, paddingVertical: Spacing.sm + 4, backgroundColor: Colors.surface },
    check: {
      width: 24,
      height: 24,
      marginTop: 1,
      borderRadius: 7,
      borderWidth: 2,
      borderColor: Colors.fillStrong,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: Colors.surface,
    },
    checkOn: { borderColor: Colors.primary, backgroundColor: Colors.primary },
    checkAdded: { borderColor: Colors.successBorder, backgroundColor: Colors.successLight },
    rowSelected: { backgroundColor: Colors.primaryLight },
    pressed: { opacity: 0.75 },
    disabled: { opacity: 0.7 },
    rowText: { flex: 1, minWidth: 0, gap: 3 },
    rowName: { ...Type.callout, fontWeight: '600', color: Colors.textPrimary },
    rowNameAdded: { color: Colors.textSecondary },
    rowMeta: { ...Type.footnote, color: Colors.textSecondary },
    badges: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 2 },
    badge: { flexDirection: 'row', alignItems: 'center', gap: 3, paddingHorizontal: 8, paddingVertical: 3, borderRadius: Radius.full },
    skeleton: { height: 12, borderRadius: 6, backgroundColor: Colors.fill },
    skeletonShort: { width: '45%' },
    skeletonBadge: { width: 96, height: 18, borderRadius: 9 },
    badgeText: { ...Type.caption1, fontWeight: '700' },
    separator: { height: StyleSheet.hairlineWidth, backgroundColor: Colors.separator, marginLeft: Spacing.md + 24 + Spacing.sm + 4 },
    spinner: { marginTop: Spacing.lg },
    message: { alignItems: 'center', gap: Spacing.sm, padding: Spacing.lg, paddingTop: Spacing.xl },
    emptyIcon: { width: 56, height: 56, borderRadius: 28, alignItems: 'center', justifyContent: 'center', backgroundColor: Colors.primaryLight },
    emptyTitle: { ...Type.headline, color: Colors.textPrimary, textAlign: 'center' },
    emptyButton: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 48, paddingHorizontal: Spacing.lg, marginTop: Spacing.xs, borderRadius: Radius.lg, backgroundColor: Colors.primary },
    emptyButtonText: { ...Type.callout, fontWeight: '700', color: Colors.onPrimary },
    muted: { ...Type.subhead, color: Colors.textSecondary, textAlign: 'center' },
    link: { ...Type.subhead, fontWeight: '700', color: Colors.primaryText },
    ownLink: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, minHeight: 56 },
    bottomBar: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Spacing.md,
      paddingHorizontal: Spacing.md,
      paddingVertical: Spacing.sm,
      backgroundColor: Colors.surfaceElevated,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: Colors.separator,
    },
    clear: { minHeight: 44, justifyContent: 'center' },
    selectedCount: { ...Type.subhead, fontWeight: '700', color: Colors.textPrimary, fontVariant: ['tabular-nums'] },
    addButton: { flex: 1, minHeight: 52, flexDirection: 'row', gap: Spacing.xs, alignItems: 'center', justifyContent: 'center', borderRadius: Radius.lg, backgroundColor: Colors.primary },
    addButtonText: { ...Type.headline, color: Colors.onPrimary },
  })
)
