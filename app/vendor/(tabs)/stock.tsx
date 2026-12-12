import { useTabBarSpace } from '@/components/tabBarMetrics'
import ProductRow from '@/components/vendor/ProductRow'
import StockChangeSheet, { type StockMode } from '@/components/vendor/StockChangeSheet'
import { Colors, Radius, Spacing, Type, themed } from '@/constants/theme'
import { CATEGORY_ICONS, type VendorCategory } from '@/constants/vendor'
import { VENDOR_CATALOGUE, VENDOR_IMPORT, VENDOR_PRODUCT_NEW, vendorProductHref } from '@/constants/vendorRoutes'
import { listProducts, type ProductList, type StockStatus, type VendorProductRow } from '@/functions/vendorStock'
import { Ionicons } from '@expo/vector-icons'
import { useFocusEffect, useRouter } from 'expo-router'
import React, { useCallback, useEffect, useRef, useState } from 'react'
import {
  ActivityIndicator,
  BackHandler,
  FlatList,
  Modal,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native'
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context'
import { toast } from 'sonner-native'

// Vendor Stock tab (Xsite-Vendor-Plan.md step 12): the screen a shop uses every
// day. Categories with In stock / Low / Out counts, search (name, brand, grade
// and local words like "saria"), and quick + / − on every product.

type IoniconName = keyof typeof Ionicons.glyphMap
const PAGE = 50

const STATUS_FILTERS: { key: StockStatus; label: string }[] = [
  { key: 'available', label: 'In stock' },
  { key: 'low', label: 'Low' },
  { key: 'out', label: 'Out' },
]

export default function VendorStock() {
  const router = useRouter()
  const insets = useSafeAreaInsets()
  const tabBarSpace = useTabBarSpace()

  const [search, setSearch] = useState('')
  const [q, setQ] = useState('')
  const [category, setCategory] = useState<string | null>(null)
  const [status, setStatus] = useState<StockStatus | null>(null)
  const [showAll, setShowAll] = useState(false)

  const [data, setData] = useState<ProductList | null>(null)
  const [products, setProducts] = useState<VendorProductRow[]>([])
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [loadingMore, setLoadingMore] = useState(false)
  const [error, setError] = useState('')
  const [fromCache, setFromCache] = useState(false)

  const [sheet, setSheet] = useState<{ product: VendorProductRow; mode: StockMode } | null>(null)
  const [addMenu, setAddMenu] = useState(false)
  const requestId = useRef(0)

  const listMode = showAll || !!category || !!status || !!q

  // Wait for typing to pause before searching
  useEffect(() => {
    const t = setTimeout(() => setQ(search.trim()), 300)
    return () => clearTimeout(t)
  }, [search])

  const load = useCallback(
    async (page = 1) => {
      const id = ++requestId.current
      const result = await listProducts({ category: category ?? undefined, status: status ?? undefined, q: q || undefined, page, limit: PAGE })
      if (id !== requestId.current) return // a newer request is on its way
      if (!result.success) {
        setError(result.error)
        return
      }
      setError('')
      setFromCache(!!result.fromCache)
      setData(result.data)
      setProducts((prev) => (page === 1 ? result.data.products : [...prev, ...result.data.products]))
    },
    [category, status, q]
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

  // Back from a product, the catalogue or an import: show the latest numbers.
  // Runs only when the screen regains focus (not when a filter changes).
  const loadRef = useRef(load)
  useEffect(() => {
    loadRef.current = load
  }, [load])
  const firstFocus = useRef(true)
  useFocusEffect(
    useCallback(() => {
      if (firstFocus.current) {
        firstFocus.current = false
        return
      }
      loadRef.current(1)
    }, [])
  )

  const clearFilters = useCallback(() => {
    setCategory(null)
    setStatus(null)
    setShowAll(false)
    setSearch('')
    setQ('')
  }, [])

  // Phone back button inside a category, filter or search: go back to the
  // category grid instead of leaving the Stock tab
  useFocusEffect(
    useCallback(() => {
      if (!listMode) return
      const sub = BackHandler.addEventListener('hardwareBackPress', () => {
        clearFilters()
        return true
      })
      return () => sub.remove()
    }, [listMode, clearFilters])
  )

  const onRefresh = async () => {
    setRefreshing(true)
    await load(1)
    setRefreshing(false)
  }

  const loadMore = async () => {
    if (loadingMore || !data || products.length >= data.total) return
    setLoadingMore(true)
    await load(Math.floor(products.length / PAGE) + 1)
    setLoadingMore(false)
  }

  // A stock change: update the row in place and the counts in the background
  const onStockChanged = (updated: VendorProductRow, message?: string) => {
    setSheet(null)
    setProducts((prev) => prev.map((p) => (p._id === updated._id ? updated : p)))
    if (message) toast.success(message)
    load(1)
  }

  const counts = data?.counts ?? { total: 0, available: 0, low: 0, out: 0 }
  const shopIsEmpty = !loading && !error && !!data && counts.total === 0 && !listMode

  const header = (
    <View>
      <View style={styles.titleRow}>
        <Text style={styles.title} accessibilityRole="header">Stock</Text>
        <View style={styles.titleActions}>
          <Pressable
            onPress={() => router.push(VENDOR_IMPORT)}
            style={({ pressed }) => [styles.iconButton, pressed && styles.pressed]}
            accessibilityRole="button"
            accessibilityLabel="Import or export a spreadsheet"
          >
            <Ionicons name="document-text-outline" size={20} color={Colors.primaryText} />
          </Pressable>
          <Pressable
            onPress={() => setAddMenu(true)}
            style={({ pressed }) => [styles.addButton, pressed && styles.pressed]}
            accessibilityRole="button"
            accessibilityLabel="Add products"
          >
            <Ionicons name="add" size={20} color={Colors.onPrimary} />
            <Text style={styles.addButtonText}>Add</Text>
          </Pressable>
        </View>
      </View>

      {!shopIsEmpty && (
        <>
          <View style={styles.searchBox}>
            <Ionicons name="search" size={18} color={Colors.textSecondary} />
            <TextInput
              value={search}
              onChangeText={setSearch}
              placeholder="Search: 12 mm TMT, saria, OPC 53…"
              placeholderTextColor={Colors.textSecondary}
              style={styles.searchInput}
              autoCorrect={false}
              returnKeyType="search"
              accessibilityLabel="Search your products"
            />
            {search.length > 0 && (
              <Pressable onPress={() => setSearch('')} hitSlop={10} accessibilityRole="button" accessibilityLabel="Clear search">
                <Ionicons name="close-circle" size={18} color={Colors.textSecondary} />
              </Pressable>
            )}
          </View>

          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.filters}>
            {STATUS_FILTERS.map((f) => {
              const selected = status === f.key
              const n = counts[f.key]
              return (
                <Pressable
                  key={f.key}
                  onPress={() => setStatus(selected ? null : f.key)}
                  style={[styles.filter, selected && styles.filterSelected]}
                  accessibilityRole="button"
                  accessibilityState={{ selected }}
                  accessibilityLabel={`${f.label}: ${n} products`}
                >
                  <View style={[styles.dot, { backgroundColor: f.key === 'available' ? Colors.success : f.key === 'low' ? Colors.warning : Colors.error }]} />
                  <Text style={[styles.filterText, selected && styles.filterTextSelected]}>
                    {f.label} {n}
                  </Text>
                </Pressable>
              )
            })}
            {category && (
              <Pressable onPress={() => setCategory(null)} style={[styles.filter, styles.filterSelected]} accessibilityRole="button" accessibilityLabel={`Remove filter ${category}`}>
                <Text style={[styles.filterText, styles.filterTextSelected]}>{category}</Text>
                <Ionicons name="close" size={14} color={Colors.onPrimary} />
              </Pressable>
            )}
          </ScrollView>

          {fromCache && (
            <View style={styles.cacheBanner}>
              <Ionicons name="cloud-offline-outline" size={16} color={Colors.warningText} />
              <Text style={styles.cacheText}>No connection. Showing your last saved list.</Text>
            </View>
          )}
          {!!error && !data && (
            <Pressable onPress={() => load(1)} style={styles.errorBox} accessibilityRole="button">
              <Text style={styles.errorText}>{error}</Text>
              <Text style={styles.retry}>Try again</Text>
            </Pressable>
          )}
        </>
      )}
    </View>
  )

  const categoryGrid = (
    <View style={styles.grid}>
      <Pressable
        onPress={() => setShowAll(true)}
        style={({ pressed }) => [styles.tile, styles.tileAll, pressed && styles.pressed]}
        accessibilityRole="button"
        accessibilityLabel={`All products, ${counts.total}`}
      >
        <Ionicons name="list-outline" size={22} color={Colors.onPrimary} />
        <Text style={[styles.tileName, styles.tileNameAll]}>All products</Text>
        <Text style={[styles.tileTotal, styles.tileNameAll]}>{counts.total}</Text>
      </Pressable>
      {(data?.categories ?? []).map((c) => (
        <Pressable
          key={c.category}
          onPress={() => setCategory(c.category)}
          style={({ pressed }) => [styles.tile, pressed && styles.pressed]}
          accessibilityRole="button"
          accessibilityLabel={`${c.category}: ${c.total} products, ${c.available} in stock, ${c.low} low, ${c.out} out`}
        >
          <Ionicons name={(CATEGORY_ICONS[c.category as VendorCategory] ?? 'cube-outline') as IoniconName} size={22} color={Colors.primaryText} />
          <Text style={styles.tileName} numberOfLines={2}>
            {c.category}
          </Text>
          <View style={styles.tileCounts}>
            <Text style={[styles.count, { color: Colors.successText }]}>● {c.available}</Text>
            <Text style={[styles.count, { color: Colors.warningText }]}>● {c.low}</Text>
            <Text style={[styles.count, { color: Colors.errorText }]}>● {c.out}</Text>
          </View>
        </Pressable>
      ))}
    </View>
  )

  const emptyShop = (
    <View style={styles.empty}>
      <View style={styles.emptyIcon}>
        <Ionicons name="cube-outline" size={32} color={Colors.primaryText} />
      </View>
      <Text style={styles.emptyTitle}>Add the products you sell</Text>
      <Text style={styles.emptyBody}>Pick them from the Xsite catalogue of 2,400+ construction materials. Each starts at zero stock; set your price and stock after.</Text>
      <Pressable onPress={() => router.push(VENDOR_CATALOGUE)} style={({ pressed }) => [styles.primaryButton, pressed && styles.pressed]} accessibilityRole="button">
        <Ionicons name="albums-outline" size={18} color={Colors.onPrimary} />
        <Text style={styles.primaryButtonText}>Add from catalogue</Text>
      </Pressable>
      <Pressable onPress={() => router.push(VENDOR_IMPORT)} style={({ pressed }) => [styles.secondaryButton, pressed && styles.pressed]} accessibilityRole="button">
        <Text style={styles.secondaryButtonText}>Import a spreadsheet</Text>
      </Pressable>
      <Pressable onPress={() => router.push(VENDOR_PRODUCT_NEW)} style={({ pressed }) => [styles.secondaryButton, pressed && styles.pressed]} accessibilityRole="button">
        <Text style={styles.secondaryButtonText}>Add my own product</Text>
      </Pressable>
    </View>
  )

  const listEmpty = !loading && listMode ? (
    <View style={styles.noResults}>
      <Text style={styles.emptyBody}>{q ? `No products match “${q}”.` : 'No products here.'}</Text>
      <Pressable onPress={clearFilters} accessibilityRole="button" hitSlop={8}>
        <Text style={styles.retry}>Show all categories</Text>
      </Pressable>
    </View>
  ) : undefined

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'left', 'right']}>
      {listMode ? (
        <FlatList
          data={products}
          keyExtractor={(p) => p._id}
          ListHeaderComponent={
            <View style={styles.padded}>
              {header}
              <Pressable
                onPress={clearFilters}
                style={({ pressed }) => [styles.backToGrid, pressed && styles.pressed]}
                accessibilityRole="button"
                accessibilityLabel="Back to all categories"
              >
                <Ionicons name="chevron-back" size={18} color={Colors.primaryText} />
                <Text style={styles.backToGridText}>Categories</Text>
              </Pressable>
              <View style={styles.listHeading}>
                <Text style={styles.listTitle} accessibilityRole="header" numberOfLines={1}>
                  {q ? `Results for “${q}”` : category ?? (status ? STATUS_FILTERS.find((f) => f.key === status)?.label : 'All products')}
                </Text>
                {!!data && (
                  <Text style={styles.resultCount}>
                    {data.total} product{data.total === 1 ? '' : 's'}
                  </Text>
                )}
              </View>
            </View>
          }
          renderItem={({ item }) => (
            <ProductRow
              product={item}
              onPress={() => router.push(vendorProductHref(item._id))}
              onAdd={() => setSheet({ product: item, mode: 'in' })}
              onRemove={() => setSheet({ product: item, mode: 'out' })}
            />
          )}
          ItemSeparatorComponent={() => <View style={styles.separator} />}
          ListEmptyComponent={loading ? <ActivityIndicator style={styles.spinner} color={Colors.primary} /> : listEmpty}
          ListFooterComponent={loadingMore ? <ActivityIndicator style={styles.spinner} color={Colors.primary} /> : undefined}
          onEndReached={loadMore}
          onEndReachedThreshold={0.4}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="on-drag"
          contentContainerStyle={{ paddingBottom: tabBarSpace + Spacing.md }}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={Colors.primary} colors={[Colors.primary]} />}
        />
      ) : (
        <ScrollView
          contentContainerStyle={[styles.padded, { paddingBottom: tabBarSpace + Spacing.md }]}
          keyboardShouldPersistTaps="handled"
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={Colors.primary} colors={[Colors.primary]} />}
        >
          {header}
          {loading && !data ? <ActivityIndicator style={styles.spinner} color={Colors.primary} /> : shopIsEmpty ? emptyShop : categoryGrid}
        </ScrollView>
      )}

      <StockChangeSheet
        visible={!!sheet}
        product={sheet?.product ?? null}
        mode={sheet?.mode ?? 'in'}
        onClose={() => setSheet(null)}
        onDone={onStockChanged}
      />

      {/* How to add products */}
      <Modal visible={addMenu} transparent animationType="slide" onRequestClose={() => setAddMenu(false)} statusBarTranslucent>
        <Pressable style={styles.backdrop} onPress={() => setAddMenu(false)} accessibilityRole="button" accessibilityLabel="Close" />
        <View style={[styles.sheet, { paddingBottom: Math.max(insets.bottom, 16) + 8 }]}>
          <View style={styles.handle} />
          <Text style={styles.sheetTitle} accessibilityRole="header">Add products</Text>
          {(
            [
              { icon: 'albums-outline', label: 'From the Xsite catalogue', hint: 'Pick from 2,400+ materials', go: VENDOR_CATALOGUE },
              { icon: 'create-outline', label: 'My own product', hint: "Something that isn't in the catalogue", go: VENDOR_PRODUCT_NEW },
              { icon: 'document-text-outline', label: 'Import a spreadsheet', hint: 'Your whole list from Excel (CSV)', go: VENDOR_IMPORT },
            ] as const
          ).map((o) => (
            <Pressable
              key={o.label}
              onPress={() => {
                setAddMenu(false)
                router.push(o.go)
              }}
              style={({ pressed }) => [styles.menuRow, pressed && styles.menuRowPressed]}
              accessibilityRole="button"
            >
              <View style={styles.menuIcon}>
                <Ionicons name={o.icon} size={20} color={Colors.primaryText} />
              </View>
              <View style={styles.menuText}>
                <Text style={styles.menuLabel}>{o.label}</Text>
                <Text style={styles.menuHint}>{o.hint}</Text>
              </View>
              <Ionicons name="chevron-forward" size={18} color={Colors.textTertiary} />
            </Pressable>
          ))}
        </View>
      </Modal>
    </SafeAreaView>
  )
}

const styles = themed(() =>
  StyleSheet.create({
    safe: { flex: 1, backgroundColor: Colors.background },
    padded: { paddingHorizontal: Spacing.md, paddingTop: Spacing.sm },
    pressed: { opacity: 0.75 },
    titleRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: Spacing.sm },
    title: { ...Type.title1, color: Colors.textPrimary },
    titleActions: { flexDirection: 'row', gap: Spacing.xs },
    iconButton: {
      width: 44,
      height: 44,
      borderRadius: Radius.md,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: Colors.primaryLight,
    },
    addButton: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      minHeight: 44,
      paddingHorizontal: Spacing.md,
      borderRadius: Radius.md,
      backgroundColor: Colors.primary,
    },
    addButtonText: { ...Type.callout, fontWeight: '700', color: Colors.onPrimary },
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
    filters: { gap: Spacing.xs, paddingVertical: Spacing.sm },
    filter: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      minHeight: 36,
      paddingHorizontal: 12,
      borderRadius: Radius.full,
      borderWidth: 1,
      borderColor: Colors.fillStrong,
      backgroundColor: Colors.surface,
    },
    filterSelected: { backgroundColor: Colors.primary, borderColor: Colors.primary },
    filterText: { ...Type.footnote, fontWeight: '600', color: Colors.textPrimary, fontVariant: ['tabular-nums'] },
    filterTextSelected: { color: Colors.onPrimary },
    dot: { width: 8, height: 8, borderRadius: 4 },
    cacheBanner: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      padding: Spacing.sm,
      borderRadius: Radius.md,
      backgroundColor: Colors.warningLight,
      marginBottom: Spacing.sm,
    },
    cacheText: { ...Type.footnote, color: Colors.warningText, flex: 1 },
    errorBox: { padding: Spacing.md, borderRadius: Radius.md, backgroundColor: Colors.errorLight, gap: 4, marginBottom: Spacing.sm },
    errorText: { ...Type.subhead, color: Colors.errorText },
    retry: { ...Type.subhead, fontWeight: '700', color: Colors.primaryText },
    grid: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.sm, marginTop: Spacing.xs },
    tile: {
      width: '48%',
      flexGrow: 1,
      minHeight: 108,
      padding: Spacing.md,
      gap: 6,
      borderRadius: Radius.xl,
      borderWidth: 1,
      borderColor: Colors.border,
      backgroundColor: Colors.surface,
    },
    tileAll: { backgroundColor: Colors.primary, borderColor: Colors.primary },
    tileName: { ...Type.callout, fontWeight: '600', color: Colors.textPrimary },
    tileNameAll: { color: Colors.onPrimary },
    tileTotal: { ...Type.title2 },
    tileCounts: { flexDirection: 'row', gap: 10, marginTop: 'auto' },
    count: { ...Type.footnote, fontWeight: '700', fontVariant: ['tabular-nums'] },
    backToGrid: { flexDirection: 'row', alignItems: 'center', gap: 2, alignSelf: 'flex-start', minHeight: 44, paddingRight: Spacing.sm },
    listHeading: { flexDirection: 'row', alignItems: 'baseline', gap: Spacing.sm, marginBottom: Spacing.sm },
    listTitle: { flexShrink: 1, ...Type.title3, color: Colors.textPrimary },
    backToGridText: { ...Type.subhead, fontWeight: '600', color: Colors.primaryText },
    resultCount: { ...Type.footnote, color: Colors.textSecondary, marginLeft: 'auto', fontVariant: ['tabular-nums'] },
    separator: { height: StyleSheet.hairlineWidth, backgroundColor: Colors.separator, marginLeft: Spacing.md },
    spinner: { marginTop: Spacing.xl },
    noResults: { alignItems: 'center', gap: Spacing.sm, padding: Spacing.lg },
    empty: { alignItems: 'center', gap: Spacing.sm, paddingTop: Spacing.xl, paddingHorizontal: Spacing.md },
    emptyIcon: { width: 64, height: 64, borderRadius: 32, alignItems: 'center', justifyContent: 'center', backgroundColor: Colors.primaryLight },
    emptyTitle: { ...Type.title3, color: Colors.textPrimary, textAlign: 'center' },
    emptyBody: { ...Type.subhead, color: Colors.textSecondary, textAlign: 'center', maxWidth: 320 },
    primaryButton: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: Spacing.xs,
      alignSelf: 'stretch',
      minHeight: 52,
      marginTop: Spacing.sm,
      borderRadius: Radius.lg,
      backgroundColor: Colors.primary,
    },
    primaryButtonText: { ...Type.headline, color: Colors.onPrimary },
    secondaryButton: { alignSelf: 'stretch', minHeight: 48, alignItems: 'center', justifyContent: 'center', borderRadius: Radius.lg, borderWidth: 1, borderColor: Colors.primaryBorder },
    secondaryButtonText: { ...Type.callout, fontWeight: '600', color: Colors.primaryText },
    backdrop: { flex: 1, backgroundColor: 'rgba(15, 23, 42, 0.4)' },
    sheet: { backgroundColor: Colors.surfaceElevated, borderTopLeftRadius: 26, borderTopRightRadius: 26, paddingHorizontal: Spacing.md, paddingTop: Spacing.sm, gap: 4 },
    handle: { alignSelf: 'center', width: 36, height: 5, borderRadius: 3, backgroundColor: Colors.fillStrong, marginBottom: Spacing.sm },
    sheetTitle: { ...Type.title3, color: Colors.textPrimary, marginBottom: Spacing.xs },
    menuRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm, minHeight: 64, paddingHorizontal: Spacing.xs, borderRadius: Radius.lg },
    menuRowPressed: { backgroundColor: Colors.fill },
    menuIcon: { width: 40, height: 40, borderRadius: Radius.md, alignItems: 'center', justifyContent: 'center', backgroundColor: Colors.primaryLight },
    menuText: { flex: 1, gap: 2 },
    menuLabel: { ...Type.callout, fontWeight: '600', color: Colors.textPrimary },
    menuHint: { ...Type.footnote, color: Colors.textSecondary },
  })
)
