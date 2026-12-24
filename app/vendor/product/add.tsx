import { signalError, signalSuccess } from '@/components/auth/AuthUI'
import ProductForm, {
  emptyForm,
  formFromMaster,
  formToInput,
  serverFieldToForm,
  type ProductFormErrors,
  type ProductFormValues,
} from '@/components/vendor/ProductForm'
import VendorScreenHeader from '@/components/vendor/VendorScreenHeader'
import { Colors, Radius, Shadow, Spacing, Type, themed } from '@/constants/theme'
import { VENDOR_CATEGORIES } from '@/constants/vendor'
import { categoryStyle } from '@/constants/vendorCategoryStyle'
import { VENDOR_STOCK, vendorProductHref } from '@/constants/vendorRoutes'
import QuantitySheet from '@/components/vendor/QuantitySheet'
import { createProduct, formatQty, getProduct, oneUnit, searchMasterItems, type MasterItem, type Product } from '@/functions/vendorStock'
import { Ionicons } from '@expo/vector-icons'
import { useLocalSearchParams, useRouter } from 'expo-router'
import React, { useEffect, useRef, useState } from 'react'
import { rawText, Text, TextInput, toast, tr } from '@/i18n/native';
import {
  ActivityIndicator,
  FlatList,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'

// "Add product" (Xsite-Vendor-Plan.md step 12). The whole materials master list
// (so names, units and search words match what builders search for). One tap on
// an item the shop doesn't have adds it straight away, at 0 stock, and the vendor
// can keep adding; price is set afterwards (the toast's "Set price"). An item the
// shop already has shows "Add stock", which opens the quantity sheet right here.
// "Add your own item" still opens the full form.

export default function AddProduct() {
  const router = useRouter()
  const params = useLocalSearchParams<{ category?: string }>()
  const [form, setForm] = useState<ProductFormValues | null>(null)

  if (!form) {
    return (
      <PickMasterItem
        category={params.category}
        onDone={() => (router.canGoBack() ? router.back() : router.replace(VENDOR_STOCK))}
        onOpenProduct={(id) => router.push(vendorProductHref(id))}
        onCustom={(name, category) => setForm({ ...emptyForm(category ?? params.category ?? ''), name })}
      />
    )
  }
  return <AddForm initial={form} onBack={() => setForm(null)} />
}

function PickMasterItem({
  category: startCategory,
  onDone,
  onOpenProduct,
  onCustom,
}: {
  category?: string
  onDone: () => void
  onOpenProduct: (productId: string) => void
  onCustom: (name: string, category?: string) => void
}) {
  const [query, setQuery] = useState('')
  const [category, setCategory] = useState<string | null>(startCategory ?? null)
  const [items, setItems] = useState<MasterItem[]>([])
  const [page, setPage] = useState(1)
  const [hasMore, setHasMore] = useState(false)
  const [loadingMore, setLoadingMore] = useState(false)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  // The item being added right now, and how many were added on this screen
  const [adding, setAdding] = useState<string | null>(null)
  const [addedCount, setAddedCount] = useState(0)
  const [justAdded, setJustAdded] = useState<Set<string>>(() => new Set())
  // An item already in the shop, open in the Add stock sheet
  const [stockFor, setStockFor] = useState<Product | null>(null)
  const requestId = useRef(0)
  const chipScroll = useRef<React.ComponentRef<typeof ScrollView>>(null)
  const chipX = useRef<Record<string, number>>({})
  const scrolledToStart = useRef(false)

  /** Pick a category and slide its chip into view, so the choice is always visible */
  const pickCategory = (c: string | null) => {
    setCategory(c)
    const x = chipX.current[c ?? '__all']
    if (x !== undefined) chipScroll.current?.scrollTo({ x: Math.max(0, x - Spacing.xl), animated: true })
  }

  // First page on every search or category change; more pages as the list scrolls
  useEffect(() => {
    const t = setTimeout(async () => {
      const id = ++requestId.current
      setLoading(true)
      setItems([])
      const result = await searchMasterItems({ q: query.trim() || undefined, category: category ?? undefined })
      if (id !== requestId.current) return
      setLoading(false)
      if (!result.success) {
        setError(result.error)
        return
      }
      setError('')
      setItems(result.data.items)
      setPage(1)
      setHasMore(result.data.hasMore)
    }, 250)
    return () => clearTimeout(t)
  }, [query, category])

  const loadMore = async () => {
    if (!hasMore || loading || loadingMore) return
    const id = requestId.current
    setLoadingMore(true)
    const result = await searchMasterItems({ q: query.trim() || undefined, category: category ?? undefined, page: page + 1 })
    setLoadingMore(false)
    if (id !== requestId.current || !result.success) return
    setItems((list) => {
      const seen = new Set(list.map((i) => i.masterSku))
      return [...list, ...result.data.items.filter((i) => !seen.has(i.masterSku))]
    })
    setPage((n) => n + 1)
    setHasMore(result.data.hasMore)
  }

  /** Adds the item to the shop in one tap, at 0 stock, and takes it off this list */
  const quickAdd = async (item: MasterItem) => {
    if (adding) return
    const checked = formToInput(formFromMaster(item), { adding: true })
    if (!checked.ok) {
      signalError(Object.values(checked.errors)[0] ?? "Couldn't add this item")
      return
    }
    setAdding(item.masterSku)
    try {
      const result = await createProduct(checked.input)
      if (!result.success) {
        signalError(result.error)
        toast.error(result.error)
        return
      }
      const added = result.data._id
      setItems((list) => list.map((i) => (i.masterSku === item.masterSku ? { ...i, inList: true, productId: added } : i)))
      setAddedCount((n) => n + 1)
      setJustAdded((prev) => new Set(prev).add(item.masterSku))
      signalSuccess('Product added')
      const productId = result.data._id
      toast.success(`${result.data.name} added`, {
        description: 'At 0 stock. Set its price and stock so builders can order it.',
        action: { label: 'Set price', onClick: () => onOpenProduct(productId) },
      })
    } finally {
      setAdding(null)
    }
  }

  /** The full form, with the search text as the name and the chosen category */
  const addOwn = () => onCustom(query.trim(), category ?? undefined)

  /** Already in the shop: open the Add stock sheet for it */
  const openStock = async (item: MasterItem) => {
    if (adding || !item.productId) return
    setAdding(item.masterSku)
    try {
      const result = await getProduct(item.productId)
      if (!result.success) {
        toast.error(result.error)
        return
      }
      setStockFor(result.data)
    } finally {
      setAdding(null)
    }
  }

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'left', 'right', 'bottom']}>
      <VendorScreenHeader title="Add product" />
      <View style={styles.pickHead}>
        <View style={styles.search}>
          <Ionicons name="search" size={18} color={Colors.textTertiary} />
          <TextInput
            value={query}
            onChangeText={setQuery}
            placeholder="Search the item list"
            placeholderTextColor={Colors.textTertiary}
            style={styles.searchInput}
            autoCorrect={false}
            returnKeyType="search"
            accessibilityLabel={tr("Search the item list")}
          />
          {!!query && (
            <Pressable onPress={() => setQuery('')} hitSlop={10} accessibilityRole="button" accessibilityLabel={tr("Clear search")}>
              <Ionicons name="close-circle" size={18} color={Colors.textTertiary} />
            </Pressable>
          )}
        </View>
      </View>

      {/* Fixed-height strip: a ScrollView shrinks by default and the list below can squeeze it */}
      <View style={styles.chipStrip}>
        <ScrollView
          ref={chipScroll}
          horizontal
          showsHorizontalScrollIndicator={false}
          style={styles.chipScroller}
          contentContainerStyle={styles.chipRow}
          keyboardShouldPersistTaps="handled"
        >
          {[null, ...VENDOR_CATEGORIES].map((c) => {
          const active = c === category
          return (
            <Pressable
              key={c ?? '__all'}
              onLayout={(e) => {
                chipX.current[c ?? '__all'] = e.nativeEvent.layout.x
                // Opened on a category: bring its chip into view
                if (c && c === startCategory && !scrolledToStart.current) {
                  scrolledToStart.current = true
                  chipScroll.current?.scrollTo({ x: Math.max(0, e.nativeEvent.layout.x - Spacing.md), animated: false })
                }
              }}
              onPress={() => pickCategory(c)}
              style={({ pressed }) => [styles.chip, active && styles.chipActive, pressed && !active && styles.chipPressed]}
              accessibilityRole="button"
              accessibilityState={{ selected: active }}
              accessibilityLabel={tr(c ? `Show ${c}` : 'Show all categories')}
            >
              <Ionicons
                name={c ? categoryStyle(c).icon : 'apps'}
                size={16}
                color={active ? Colors.onPrimary : c ? categoryStyle(c).color : Colors.primaryText}
              />
              <Text style={[styles.chipText, active && styles.chipTextActive]} numberOfLines={1}>
                {c ?? 'All'}
              </Text>
            </Pressable>
          )
          })}
        </ScrollView>
      </View>


      <FlatList
        data={items}
        keyExtractor={(i) => i.masterSku}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        contentContainerStyle={styles.pickList}
        ListEmptyComponent={
          loading ? (
            <ActivityIndicator style={styles.loader} color={Colors.primary} />
          ) : error ? (
            <Text style={styles.empty}>{error}</Text>
          ) : (
            <View style={styles.emptyCard}>
              <View style={styles.emptyIcon}>
                <Ionicons name="search-outline" size={26} color={Colors.primaryText} />
              </View>
              <Text style={styles.emptyTitle}>{query.trim() ? `No "${query.trim()}" in the list` : 'Nothing here yet'}</Text>
              <Text style={styles.emptyText}>Add it yourself: give it a name, unit and price, and builders can order it.</Text>
              <Pressable
                onPress={addOwn}
                style={({ pressed }) => [styles.ownPrimary, pressed && styles.ownPrimaryPressed]}
                accessibilityRole="button"
              >
                <Ionicons name="add" size={20} color={Colors.onPrimary} />
                <Text style={styles.ownPrimaryText} numberOfLines={1}>
                  {query.trim() ? `Add "${query.trim()}"` : 'Add your own item'}
                </Text>
              </Pressable>
            </View>
          )
        }
        renderItem={({ item }) => {
          const tags = [item.size, item.brand, item.grade].filter((t): t is string => !!t)
          const busy = adding === item.masterSku
          const added = justAdded.has(item.masterSku)
          const look = categoryStyle(item.category)
          return (
            <Pressable
              onPress={() => (item.inList && item.productId ? openStock(item) : quickAdd(item))}
              disabled={!!adding}
              style={({ pressed }) => [styles.item, added && styles.itemAdded, pressed && styles.itemPressed]}
              accessibilityRole="button"
              accessibilityLabel={
                tr(item.inList ? `${item.name}, ${added ? 'just added' : 'in your shop'}. Add stock` : `Add ${item.name} to your shop`)
              }
              accessibilityState={{ busy, disabled: !!adding && !busy }}
            >
              {/* Category tile: scan the list by colour and shape */}
              <View style={[styles.tile, { backgroundColor: look.tint }]}>
                <Ionicons name={look.icon} size={22} color={look.color} />
                {item.inList && (
                  <View style={styles.tileBadge}>
                    <Ionicons name="checkmark-circle" size={16} color={Colors.success} />
                  </View>
                )}
              </View>

              <View style={styles.itemBody}>
                <Text style={styles.itemName} numberOfLines={2}>
                  {rawText(item.name)}
                </Text>
                <View style={styles.metaRow}>
                  {tags.slice(0, 2).map((t) => (
                    <View key={t} style={styles.tag}>
                      <Text style={styles.tagText} numberOfLines={1}>
                        {t}
                      </Text>
                    </View>
                  ))}
                  <Text style={styles.unitText} numberOfLines={1}>
                    per {oneUnit(item.unit)}
                  </Text>
                </View>
                {item.inList && (
                  <Text style={[styles.stateText, added && styles.stateTextAdded]} numberOfLines={1}>
                    {added ? 'Added · set price & stock' : 'In your shop'}
                  </Text>
                )}
              </View>

              {busy ? (
                <View style={styles.actionSlot}>
                  <ActivityIndicator color={Colors.primary} />
                </View>
              ) : item.inList ? (
                <View style={styles.stockPill}>
                  <Ionicons name="add" size={15} color={Colors.primaryText} />
                  <Text style={styles.stockPillText}>Stock</Text>
                </View>
              ) : (
                <View style={styles.addButton}>
                  <Ionicons name="add" size={22} color={Colors.onPrimary} />
                </View>
              )}
            </Pressable>
          )
        }}
        ItemSeparatorComponent={() => <View style={styles.sep} />}
        onEndReachedThreshold={0.5}
        onEndReached={loadMore}
        ListFooterComponent={loadingMore ? <ActivityIndicator style={styles.loader} color={Colors.primary} /> : undefined}
        ListFooterComponentStyle={styles.listFooter}
      />

      {/* Fixed dock: "Add your own item" always in thumb reach; Done once something was added */}
      <View style={styles.dock}>
        <View style={styles.dockInfo}>
          {addedCount > 0 ? (
            <>
              <View style={styles.dockRow}>
                <Ionicons name="checkmark-circle" size={18} color={Colors.successText} />
                <Text style={styles.dockTitle}>{addedCount} added</Text>
              </View>
              <Text style={styles.dockSub} numberOfLines={1}>
                Set price &amp; stock in Stock
              </Text>
            </>
          ) : (
            <>
              <Text style={styles.dockTitle}>Can&apos;t find an item?</Text>
              <Text style={styles.dockSub} numberOfLines={1}>
                Add it with your own name and unit
              </Text>
            </>
          )}
        </View>
        <Pressable
          onPress={addOwn}
          style={({ pressed }) => [styles.ownButton, pressed && styles.ownButtonPressed]}
          accessibilityRole="button"
          accessibilityLabel={tr("Add your own item")}
        >
          <Ionicons name="create-outline" size={18} color={Colors.primaryText} />
          <Text style={styles.ownButtonText}>{addedCount > 0 ? 'Own item' : 'Add your own'}</Text>
        </Pressable>
        {addedCount > 0 && (
          <Pressable
            onPress={onDone}
            style={({ pressed }) => [styles.doneButton, pressed && styles.ownPrimaryPressed]}
            accessibilityRole="button"
            accessibilityLabel={tr(`Done, ${addedCount} added`)}
          >
            <Text style={styles.doneButtonText}>Done</Text>
          </Pressable>
        )}
      </View>

      <QuantitySheet
        product={stockFor}
        initialMode="add"
        onClose={() => setStockFor(null)}
        onSaved={(p) => {
          setStockFor(null)
          signalSuccess('Stock added')
          toast.success(`${p.name} updated`, { description: `${formatQty(p.qtyFree)} ${p.unit} available now.` })
        }}
      />
    </SafeAreaView>
  )
}

function AddForm({ initial, onBack }: { initial: ProductFormValues; onBack: () => void }) {
  const router = useRouter()
  const [values, setValues] = useState(initial)
  const [errors, setErrors] = useState<ProductFormErrors>({})
  const [saving, setSaving] = useState(false)

  const save = async () => {
    const checked = formToInput(values, { adding: true })
    if (!checked.ok) {
      setErrors(checked.errors)
      signalError(Object.values(checked.errors)[0] ?? 'Check the form')
      return
    }
    setSaving(true)
    try {
      const result = await createProduct(checked.input)
      if (!result.success) {
        const field = serverFieldToForm(result.field)
        if (field) setErrors({ [field]: result.error })
        signalError(result.error)
        toast.error(result.error)
        return
      }
      signalSuccess('Product added')
      toast.success(`${result.data.name} added`)
      router.replace(vendorProductHref(result.data._id))
    } finally {
      setSaving(false)
    }
  }

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'left', 'right', 'bottom']}>
      <VendorScreenHeader title={values.masterSku ? 'Add from list' : 'Add your own item'} />
      <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={styles.formContent} keyboardShouldPersistTaps="handled">
          <Pressable onPress={onBack} style={styles.change} accessibilityRole="button">
            <Ionicons name="swap-horizontal" size={16} color={Colors.primaryText} />
            <Text style={styles.changeText}>Pick a different item</Text>
          </Pressable>
          <ProductForm
            values={values}
            errors={errors}
            adding
            onChange={(patch) => {
              setValues((v) => ({ ...v, ...patch }))
              setErrors((e) => {
                const next = { ...e }
                for (const k of Object.keys(patch)) delete next[k as keyof ProductFormErrors]
                if ('price' in patch) delete next.price
                return next
              })
            }}
          />
        </ScrollView>
        <View style={styles.footer}>
          <Pressable
            onPress={save}
            disabled={saving}
            style={({ pressed }) => [styles.save, pressed && styles.savePressed, saving && styles.saving]}
            accessibilityRole="button"
            accessibilityLabel={tr("Add product")}
          >
            {saving ? <ActivityIndicator color={Colors.onPrimary} /> : <Text style={styles.saveText}>Add product</Text>}
          </Pressable>
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  )
}

const styles = themed(() =>
  StyleSheet.create({
    safe: { flex: 1, backgroundColor: Colors.background },
    flex: { flex: 1 },
    pressed: { opacity: 0.75 },
    pickHead: { paddingHorizontal: Spacing.md, paddingBottom: Spacing.xs },
    search: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Spacing.xs,
      backgroundColor: Colors.surface,
      borderRadius: Radius.lg,
      borderWidth: 1,
      borderColor: Colors.border,
      paddingHorizontal: Spacing.sm + 2,
      minHeight: 46,
    },
    searchInput: { flex: 1, ...Type.callout, color: Colors.textPrimary, paddingVertical: Spacing.xs },
    chipStrip: { height: 56, flexShrink: 0, justifyContent: 'center' },
    chipScroller: { flexGrow: 0, flexShrink: 0 },
    chipRow: { paddingHorizontal: Spacing.md, gap: Spacing.xs, alignItems: 'center' },
    chip: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Spacing.xxs + 2,
      height: 38,
      paddingLeft: Spacing.sm,
      paddingRight: Spacing.md - 2,
      borderRadius: Radius.full,
      backgroundColor: Colors.surface,
      borderWidth: 1,
      borderColor: Colors.fillStrong,
      ...Shadow.sm,
    },
    chipActive: { backgroundColor: Colors.primary, borderColor: Colors.primary },
    chipPressed: { backgroundColor: Colors.fill },
    chipText: { ...Type.subhead, fontWeight: '600', color: Colors.textPrimary },
    chipTextActive: { color: Colors.onPrimary },
    pickList: { paddingHorizontal: Spacing.md, paddingBottom: Spacing.xl },
    item: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Spacing.sm,
      paddingVertical: Spacing.sm,
      paddingLeft: Spacing.sm,
      paddingRight: Spacing.sm,
      minHeight: 76,
      backgroundColor: Colors.surface,
      borderRadius: Radius.lg,
      borderWidth: 1,
      borderColor: Colors.borderLight,
      ...Shadow.sm,
    },
    itemAdded: { borderColor: Colors.successBorder, backgroundColor: Colors.successLight },
    itemPressed: { backgroundColor: Colors.fill, transform: [{ scale: 0.99 }] },
    tile: { width: 48, height: 48, borderRadius: Radius.md, alignItems: 'center', justifyContent: 'center' },
    tileBadge: { position: 'absolute', right: -5, bottom: -5, backgroundColor: Colors.surface, borderRadius: 9, padding: 1 },
    itemBody: { flex: 1, minWidth: 0, gap: 4 },
    itemName: { ...Type.callout, fontWeight: '600', color: Colors.textPrimary },
    metaRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.xxs, flexWrap: 'nowrap' },
    tag: { paddingHorizontal: 7, paddingVertical: 2, borderRadius: Radius.sm, backgroundColor: Colors.fill, flexShrink: 1 },
    tagText: { ...Type.caption1, fontWeight: '600', color: Colors.textSecondary },
    unitText: { ...Type.caption1, color: Colors.textTertiary, flexShrink: 0 },
    stateText: { ...Type.caption1, fontWeight: '600', color: Colors.successText },
    stateTextAdded: { color: Colors.successText },
    actionSlot: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
    addButton: {
      width: 40,
      height: 40,
      borderRadius: 20,
      backgroundColor: Colors.primary,
      alignItems: 'center',
      justifyContent: 'center',
      ...Shadow.sm,
    },
    stockPill: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 2,
      height: 36,
      paddingHorizontal: Spacing.sm,
      borderRadius: Radius.full,
      backgroundColor: Colors.primaryLight,
      borderWidth: 1,
      borderColor: Colors.primaryBorder,
    },
    stockPillText: { ...Type.footnote, fontWeight: '700', color: Colors.primaryText },
    listFooter: { paddingBottom: Spacing.md },

    // Empty search: one clear way forward
    emptyCard: { alignItems: 'center', paddingHorizontal: Spacing.lg, paddingTop: Spacing.xl, gap: Spacing.xs },
    emptyIcon: {
      width: 56,
      height: 56,
      borderRadius: 28,
      backgroundColor: Colors.primaryLight,
      alignItems: 'center',
      justifyContent: 'center',
      marginBottom: Spacing.xs,
    },
    emptyTitle: { ...Type.headline, color: Colors.textPrimary, textAlign: 'center' },
    emptyText: { ...Type.subhead, color: Colors.textSecondary, textAlign: 'center', marginBottom: Spacing.sm },
    ownPrimary: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: Spacing.xs,
      minHeight: 48,
      maxWidth: '100%',
      paddingHorizontal: Spacing.lg,
      borderRadius: Radius.lg,
      backgroundColor: Colors.primary,
    },
    ownPrimaryPressed: { backgroundColor: Colors.primaryDark },
    ownPrimaryText: { ...Type.headline, color: Colors.onPrimary, flexShrink: 1 },

    // Bottom dock
    dock: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Spacing.sm,
      paddingHorizontal: Spacing.md,
      paddingVertical: Spacing.sm,
      backgroundColor: Colors.surface,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: Colors.separator,
    },
    dockInfo: { flex: 1, minWidth: 0 },
    dockRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.xxs },
    dockTitle: { ...Type.subhead, fontWeight: '700', color: Colors.textPrimary },
    dockSub: { ...Type.caption1, color: Colors.textSecondary, marginTop: 1 },
    ownButton: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Spacing.xxs,
      minHeight: 44,
      paddingHorizontal: Spacing.sm + Spacing.xxs,
      borderRadius: Radius.md,
      backgroundColor: Colors.primaryLight,
      borderWidth: 1,
      borderColor: Colors.primaryBorder,
    },
    ownButtonPressed: { backgroundColor: Colors.fill },
    ownButtonText: { ...Type.subhead, fontWeight: '700', color: Colors.primaryText },
    doneButton: {
      minHeight: 44,
      paddingHorizontal: Spacing.md,
      borderRadius: Radius.md,
      backgroundColor: Colors.primary,
      alignItems: 'center',
      justifyContent: 'center',
    },
    doneButtonText: { ...Type.subhead, fontWeight: '700', color: Colors.onPrimary },
    sep: { height: Spacing.sm - 2 },
    loader: { marginTop: Spacing.lg },
    empty: { ...Type.subhead, color: Colors.textSecondary, textAlign: 'center', marginTop: Spacing.lg },
    formContent: { padding: Spacing.md, paddingBottom: Spacing.xl },
    change: { flexDirection: 'row', alignItems: 'center', gap: 6, alignSelf: 'flex-start', marginBottom: Spacing.md, minHeight: 32 },
    changeText: { ...Type.subhead, fontWeight: '600', color: Colors.primaryText },
    footer: { padding: Spacing.md, paddingTop: Spacing.sm, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: Colors.separator, backgroundColor: Colors.background },
    save: { minHeight: 52, borderRadius: Radius.lg, backgroundColor: Colors.primary, alignItems: 'center', justifyContent: 'center' },
    savePressed: { backgroundColor: Colors.primaryDark },
    saving: { opacity: 0.7 },
    saveText: { ...Type.headline, color: Colors.onPrimary },
  })
)
