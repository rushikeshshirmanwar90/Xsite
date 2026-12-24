import { useTabBarSpace } from '@/components/tabBarMetrics'
import QuantitySheet, { type QuantityMode } from '@/components/vendor/QuantitySheet'
import StockStatusChip, { toneColors } from '@/components/vendor/StockStatusChip'
import { Colors, Radius, Shadow, Spacing, Type, themed } from '@/constants/theme'
import { vendorAddProductHref, vendorProductHref } from '@/constants/vendorRoutes'
import { useAuth } from '@/contexts/AuthContext'
import {
  addMasterList,
  formatPrice,
  formatQty,
  importProductsCsv,
  IMPORT_COLUMNS,
  listProducts,
  productSubtitle,
  readCachedStock,
  writeCachedStock,
  type CategoryCounts,
  type Product,
  type StockStatus,
} from '@/functions/vendorStock'
import { Ionicons } from '@expo/vector-icons'
import * as DocumentPicker from 'expo-document-picker'
import { useFocusEffect, useRouter } from 'expo-router'
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Alert, rawText, Text, TextInput, toast, tr } from '@/i18n/native';
import {
  ActivityIndicator,
  FlatList,
  Modal,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native'
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context'

type IoniconName = keyof typeof Ionicons.glyphMap

// Vendor Stock tab (Xsite-Vendor-Plan.md steps 11-12): the screen a shop owner
// uses every day. Search or pick a category, see what's in stock, and change it
// with + / − in two taps. The last full list is cached for a weak network.
//
// A product whose free stock reaches 0 leaves the main (In stock) list and is
// hidden from builders; it waits under "Out of stock", price and details kept,
// and comes back the moment stock is added.

type StockView = 'in_stock' | 'low' | 'out'

const STATUS_FILTERS: { key: StockView; label: string }[] = [
  { key: 'in_stock', label: 'In stock' },
  { key: 'low', label: 'Low' },
  { key: 'out', label: 'Out of stock' },
]

/** Does a product belong in this list? null: every product (a search) */
const belongsIn = (view: StockView | null, s: StockStatus) => (view === null ? true : view === 'in_stock' ? s !== 'out' : s === view)

const PAGE_SIZE = 40

export default function VendorStock() {
  const router = useRouter()
  const { user } = useAuth()
  const vendorId: string | undefined = user?.vendorId ?? user?._id
  const tabBarSpace = useTabBarSpace()

  const [query, setQuery] = useState('')
  const [debounced, setDebounced] = useState('')
  const [category, setCategory] = useState<string | null>(null)
  const [status, setStatus] = useState<StockView>('in_stock')

  const [products, setProducts] = useState<Product[]>([])
  const [counts, setCounts] = useState<CategoryCounts>({})
  const [total, setTotal] = useState(0)
  const [page, setPage] = useState(1)
  const [hasMore, setHasMore] = useState(false)
  const [loading, setLoading] = useState(true)
  const [loadingMore, setLoadingMore] = useState(false)
  const [refreshing, setRefreshing] = useState(false)
  const [error, setError] = useState('')
  const [fromCache, setFromCache] = useState(false)

  const [sheet, setSheet] = useState<{ product: Product; mode: QuantityMode } | null>(null)
  const [addMenu, setAddMenu] = useState(false)
  const [busy, setBusy] = useState<string | null>(null)

  // A search on the In stock list looks through every product, so one at 0 stock can still be found
  const sentStatus: StockView | null = debounced && status === 'in_stock' ? null : status
  const requestId = useRef(0)

  useEffect(() => {
    const t = setTimeout(() => setDebounced(query.trim()), 300)
    return () => clearTimeout(t)
  }, [query])

  const load = useCallback(
    async (nextPage = 1) => {
      const id = ++requestId.current
      const result = await listProducts({
        q: debounced || undefined,
        category: category ?? undefined,
        status: sentStatus ?? undefined,
        page: nextPage,
        limit: PAGE_SIZE,
      })
      if (id !== requestId.current) return // a newer search replaced this one
      setLoading(false)
      setLoadingMore(false)
      if (!result.success) {
        setError(result.error)
        return
      }
      setError('')
      setFromCache(false)
      setCounts(result.data.counts)
      setTotal(result.data.total)
      setHasMore(result.data.hasMore)
      setPage(nextPage)
      setProducts((prev) => (nextPage === 1 ? result.data.products : [...prev, ...result.data.products]))
      if (nextPage === 1 && !debounced && !category && status === 'in_stock' && vendorId) {
        writeCachedStock(vendorId, result.data)
      }
    },
    [debounced, category, status, sentStatus, vendorId]
  )

  // Show the cached list at once, then the fresh one
  useEffect(() => {
    if (!vendorId) return
    readCachedStock(vendorId).then((cached) => {
      if (cached && requestId.current <= 1) {
        setProducts((prev) => (prev.length ? prev : cached.products))
        setCounts((prev) => (Object.keys(prev).length ? prev : cached.counts))
        setTotal((prev) => prev || cached.total)
        setFromCache(true)
        setLoading(false)
      }
    })
  }, [vendorId])

  useEffect(() => {
    load(1)
  }, [load])

  // Coming back from a product or Add screen: pick up their changes
  const firstFocus = useRef(true)
  useFocusEffect(
    useCallback(() => {
      if (firstFocus.current) {
        firstFocus.current = false
        return
      }
      load(1)
    }, [load])
  )

  const onRefresh = async () => {
    setRefreshing(true)
    try {
      await load(1)
    } finally {
      setRefreshing(false)
    }
  }

  // Swap in the saved product and move it between the category counts, without
  // reloading, so a long list keeps its place. One that no longer fits this list
  // (hit 0 on In stock, got stock on Out of stock) leaves it, with a note.
  const replaceProduct = (p: Product) => {
    const before = products.find((x) => x._id === p._id)
    if (belongsIn(sentStatus, p.status)) {
      setProducts((prev) => prev.map((x) => (x._id === p._id ? p : x)))
    } else {
      setProducts((prev) => prev.filter((x) => x._id !== p._id))
      setTotal((t) => Math.max(0, t - 1))
    }
    if (before && before.status !== 'out' && p.status === 'out') {
      toast.info(`${p.name} is at 0 stock`, { description: 'Moved to Out of stock and hidden from builders until you add stock.' })
    } else if (before && before.status === 'out' && p.status !== 'out') {
      toast.success(`${p.name} is back in stock`, { description: 'Builders can see and order it again.' })
    }
    if (before && before.status !== p.status) {
      setCounts((prev) => {
        const c = prev[p.category]
        if (!c) return prev
        return { ...prev, [p.category]: { ...c, [before.status]: Math.max(0, c[before.status] - 1), [p.status]: c[p.status] + 1 } }
      })
    }
  }

  // A sheet that is still closing can block the next picker or alert on iOS
  const afterMenuCloses = (fn: () => void) => {
    setAddMenu(false)
    setTimeout(fn, 400)
  }

  // ─── Bulk adds ────────────────────────────────────────────────────────────

  const addCommonItems = (coreOnly: boolean) => {
    setAddMenu(false)
    setBusy(coreOnly ? 'Adding everyday items…' : 'Adding the full list…')
    addMasterList({ coreOnly })
      .then((result) => {
        if (!result.success) {
          toast.error(result.error)
          return
        }
        toast.success(result.message || `Added ${result.data.added} items`, {
          description: 'They start at 0 stock, so they wait under Out of stock. Add stock to the ones you sell.',
        })
        setCategory(null)
        // New items have 0 stock: show them where they are
        setStatus('out')
        setQuery('')
        load(1)
      })
      .finally(() => setBusy(null))
  }

  const confirmCommonItems = () => {
    const cats: string[] = Array.isArray(user?.categories) && user.categories.length ? user.categories : []
    Alert.alert(
      'Add the common items',
      `Adds items builders often order${cats.length ? ` in ${cats.join(', ')}` : ''}, with 0 stock. You then set the price and stock of the ones you sell. Items you already have are skipped.`,
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Full list', onPress: () => addCommonItems(false) },
        { text: 'Everyday items', style: 'default', onPress: () => addCommonItems(true) },
      ]
    )
  }

  const importCsv = async () => {
    setAddMenu(false)
    const picked = await DocumentPicker.getDocumentAsync({
      type: ['text/csv', 'text/comma-separated-values', 'application/csv', 'text/plain', 'application/vnd.ms-excel'],
      copyToCacheDirectory: true,
      multiple: false,
    })
    if (picked.canceled || !picked.assets?.[0]) return
    const file = picked.assets[0]

    setBusy('Importing your file…')
    try {
      const result = await importProductsCsv({ uri: file.uri, name: file.name, mimeType: file.mimeType })
      if (!result.success) {
        Alert.alert("Couldn't import the file", `${result.error}\n\nColumns: ${IMPORT_COLUMNS}`)
        return
      }
      const s = result.data
      const lines = [
        `${s.added} added, ${s.updated} updated${s.stockChanged ? `, ${s.stockChanged} stock counts changed` : ''}.`,
      ]
      if (s.errorCount > 0) {
        lines.push('', `${s.errorCount} line${s.errorCount === 1 ? ' was' : 's were'} skipped:`)
        for (const e of s.errors.slice(0, 6)) lines.push(`Line ${e.row}: ${e.message}`)
        if (s.errorCount > 6) lines.push(`…and ${s.errorCount - 6} more`)
      }
      Alert.alert(s.errorCount > 0 ? 'Import finished, with problems' : 'Import finished', lines.join('\n'))
      load(1)
    } finally {
      setBusy(null)
    }
  }

  // ─── Pieces ───────────────────────────────────────────────────────────────

  const categoryTiles = useMemo(
    () =>
      Object.entries(counts)
        .map(([name, c]) => ({ name, ...c, total: c.available + c.low + c.out }))
        .sort((a, b) => b.total - a.total),
    [counts]
  )
  const lowTotal = categoryTiles.reduce((n, c) => n + c.low, 0)
  const outTotal = categoryTiles.reduce((n, c) => n + c.out, 0)
  const allTotal = categoryTiles.reduce((n, c) => n + c.total, 0)
  const inStockTotal = allTotal - outTotal
  /** How many of a category's products are in the list being shown */
  const inView = (c: { available: number; low: number; out: number }) =>
    status === 'in_stock' ? c.available + c.low : status === 'low' ? c.low : c.out
  // Empty means no products at all, not just none in stock
  const isEmptyShop = !loading && !debounced && !category && allTotal === 0 && total === 0 && !error

  const clearFilters = () => {
    setCategory(null)
    setStatus('in_stock')
    setQuery('')
  }

  // Header, top to bottom: title and Add · saved-list notice · search ·
  // All / Low / Out (same control as the Orders tab) · one scrolling row of
  // categories · product count. Keeps the list itself on the first screen.
  const header = (
    <View style={styles.header}>
      <View style={styles.titleRow}>
        <Text style={styles.screenTitle} accessibilityRole="header">
          Stock
        </Text>
        <Pressable
          onPress={() => setAddMenu(true)}
          style={({ pressed }) => [styles.addButton, pressed && styles.pressed]}
          accessibilityRole="button"
          accessibilityLabel={tr("Add products")}
          hitSlop={6}
        >
          <Ionicons name="add" size={20} color={Colors.onPrimary} />
          <Text style={styles.addButtonText}>Add</Text>
        </Pressable>
      </View>

      {(fromCache || !!error) && !isEmptyShop && (
        <View style={styles.notice}>
          <Ionicons name={error ? 'cloud-offline-outline' : 'time-outline'} size={16} color={Colors.textSecondary} />
          <Text style={styles.noticeText}>{error ? `${error} Showing what was saved.` : 'Showing saved list…'}</Text>
        </View>
      )}

      {!isEmptyShop && (
        <>
          <View style={styles.search}>
            <Ionicons name="search" size={18} color={Colors.textTertiary} />
            <TextInput
              value={query}
              onChangeText={setQuery}
              placeholder="Search: 12 mm TMT, cement, saria…"
              placeholderTextColor={Colors.textTertiary}
              style={styles.searchInput}
              returnKeyType="search"
              autoCorrect={false}
              accessibilityLabel={tr("Search products")}
            />
            {!!query && (
              <Pressable onPress={() => setQuery('')} hitSlop={10} accessibilityLabel={tr("Clear search")} accessibilityRole="button">
                <Ionicons name="close-circle" size={18} color={Colors.textTertiary} />
              </Pressable>
            )}
          </View>

          <View style={styles.segment} accessibilityRole="tablist">
            {STATUS_FILTERS.map((f) => {
              const active = f.key === status
              const n = f.key === 'low' ? lowTotal : f.key === 'out' ? outTotal : inStockTotal
              const tone = f.key === 'low' ? toneColors('warning') : f.key === 'out' ? toneColors('error') : null
              return (
                <Pressable
                  key={f.label}
                  onPress={() => setStatus(f.key)}
                  style={[styles.segmentItem, active && styles.segmentActive]}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: active }}
                  accessibilityLabel={tr(`${f.label}, ${n} ${n === 1 ? 'product' : 'products'}`)}
                >
                  <Text style={[styles.segmentText, active && styles.segmentTextActive]}>{f.label}</Text>
                  {n > 0 && (
                    <View style={[styles.count, tone && { backgroundColor: tone.bg }]}>
                      <Text style={[styles.countText, tone && { color: tone.text }]}>{n}</Text>
                    </View>
                  )}
                </Pressable>
              )
            })}
          </View>

          {categoryTiles.length > 1 && (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              style={styles.chipScroller}
              contentContainerStyle={styles.chipRow}
              keyboardShouldPersistTaps="handled"
            >
              {[{ name: null as string | null, available: lowTotal, low: 0, out: outTotal, total: allTotal }, ...categoryTiles].map((c) => {
                const n = c.name ? inView(c) : status === 'in_stock' ? inStockTotal : status === 'low' ? lowTotal : outTotal
                const active = c.name === category
                const alert = c.name && (c.out > 0 ? toneColors('error') : c.low > 0 ? toneColors('warning') : null)
                return (
                  <Pressable
                    key={c.name ?? '__all'}
                    onPress={() => setCategory(c.name)}
                    style={({ pressed }) => [styles.chip, active && styles.chipActive, pressed && !active && styles.chipPressed]}
                    accessibilityRole="button"
                    accessibilityState={{ selected: active }}
                    accessibilityLabel={
                      tr(c.name ? `${c.name}: ${c.available} in stock, ${c.low} low, ${c.out} out of stock` : `All categories, ${n} products`)
                    }
                  >
                    {!!alert && <View style={[styles.dot, { backgroundColor: alert.solid }]} />}
                    <Text style={[styles.chipText, active && styles.chipTextActive]} numberOfLines={1}>
                      {rawText(c.name) ?? 'All categories'}
                    </Text>
                    <Text style={[styles.chipCount, active && styles.chipCountActive]}>{n}</Text>
                  </Pressable>
                )
              })}
            </ScrollView>
          )}

          <View style={styles.listHeadingRow}>
            <Text style={styles.listHeading} numberOfLines={1}>
              {total} {total === 1 ? 'product' : 'products'}
              {category ? ` in ${category}` : ''}
            </Text>
            {(!!category || status !== 'in_stock' || !!query) && (
              <Pressable onPress={clearFilters} hitSlop={8} accessibilityRole="button" accessibilityLabel={tr("Clear search and filters")}>
                <Text style={styles.clearText}>Clear filters</Text>
              </Pressable>
            )}
          </View>

          {/* 0-stock products are out of this list: say so, one tap to see them */}
          {status === 'in_stock' && !debounced && outTotal > 0 && (
            <Pressable
              onPress={() => setStatus('out')}
              style={({ pressed }) => [styles.hiddenNote, pressed && styles.pressed]}
              accessibilityRole="button"
              accessibilityLabel={tr(`${outTotal} products at 0 stock are hidden from this list and from builders. Show them`)}
            >
              <Ionicons name="eye-off-outline" size={16} color={Colors.textSecondary} />
              <Text style={styles.hiddenNoteText}>
                {outTotal} at 0 stock {outTotal === 1 ? 'is' : 'are'} hidden from this list and from builders
              </Text>
              <Text style={styles.hiddenNoteLink}>View</Text>
            </Pressable>
          )}
          {status === 'out' && outTotal > 0 && (
            <View style={[styles.hiddenNote, styles.outNote]}>
              <Ionicons name="information-circle-outline" size={16} color={Colors.errorText} />
              <Text style={[styles.hiddenNoteText, { color: Colors.errorText }]}>
                Builders can&apos;t see these. Tap + to add stock and it goes back on sale.
              </Text>
            </View>
          )}
        </>
      )}
    </View>
  )

  // Product row: name and quantity on top; status, price and − / + share one line
  // at the bottom so the buttons always sit in the same place.
  const renderItem = ({ item }: { item: Product }) => {
    const sub = productSubtitle(item)
    return (
      <Pressable
        onPress={() => router.push(vendorProductHref(item._id))}
        style={({ pressed }) => [styles.row, pressed && styles.rowPressed]}
        accessibilityRole="button"
        accessibilityLabel={tr(`${item.name}. ${formatQty(item.qtyFree)} ${item.unit} available. Opens details`)}
      >
        <View style={styles.rowTop}>
          <View style={styles.rowMain}>
            <Text style={styles.rowName} numberOfLines={2}>
              {rawText(item.name)}
            </Text>
            {!!sub && (
              <Text style={styles.rowSub} numberOfLines={1}>
                {sub}
              </Text>
            )}
          </View>
          <View style={styles.rowQty}>
            <Text style={styles.qty} numberOfLines={1} adjustsFontSizeToFit>
              {formatQty(item.qtyFree)}
            </Text>
            <Text style={styles.qtyUnit} numberOfLines={1}>
              {item.unit}
            </Text>
          </View>
        </View>

        <View style={styles.rowBottom}>
          <View style={styles.rowMeta}>
            <StockStatusChip status={item.status} compact />
            <Text style={[styles.rowPrice, item.price.amount === null && styles.rowPriceMissing]} numberOfLines={1}>
              {item.price.amount === null ? 'Set price' : `${formatPrice(item.price.amount)}/${item.unit}`}
            </Text>
          </View>
          <View style={styles.steppers}>
            <Pressable
              onPress={() => setSheet({ product: item, mode: 'remove' })}
              style={({ pressed }) => [styles.stepper, pressed && styles.stepperPressed]}
              accessibilityRole="button"
              accessibilityLabel={tr(`Remove stock of ${item.name}`)}
              hitSlop={4}
            >
              <Ionicons name="remove" size={20} color={Colors.primaryText} />
            </Pressable>
            <Pressable
              onPress={() => setSheet({ product: item, mode: 'add' })}
              style={({ pressed }) => [styles.stepper, styles.stepperAdd, pressed && styles.stepperAddPressed]}
              accessibilityRole="button"
              accessibilityLabel={tr(`Add stock of ${item.name}`)}
              hitSlop={4}
            >
              <Ionicons name="add" size={20} color={Colors.onPrimary} />
            </Pressable>
          </View>
        </View>
      </Pressable>
    )
  }

  const empty = loading ? (
    <View style={styles.center}>
      <ActivityIndicator color={Colors.primary} />
    </View>
  ) : isEmptyShop ? (
    <View style={styles.emptyCard}>
      <View style={styles.emptyIcon}>
        <Ionicons name="cube-outline" size={30} color={Colors.primaryText} />
      </View>
      <Text style={styles.emptyTitle}>Start your product list</Text>
      <Text style={styles.emptyText}>Builders near you see what you stock. Start from our common items list, or bring your own.</Text>
      <Pressable onPress={confirmCommonItems} style={({ pressed }) => [styles.primaryBtn, pressed && styles.primaryPressed]} accessibilityRole="button">
        <Ionicons name="sparkles-outline" size={18} color={Colors.onPrimary} />
        <Text style={styles.primaryBtnText}>Add the common items</Text>
      </Pressable>
      <Pressable onPress={importCsv} style={({ pressed }) => [styles.secondaryBtn, pressed && styles.pressed]} accessibilityRole="button">
        <Ionicons name="document-text-outline" size={18} color={Colors.primaryText} />
        <Text style={styles.secondaryBtnText}>Import a CSV file</Text>
      </Pressable>
      <Pressable onPress={() => router.push(vendorAddProductHref())} style={({ pressed }) => [styles.secondaryBtn, pressed && styles.pressed]} accessibilityRole="button">
        <Ionicons name="add-circle-outline" size={18} color={Colors.primaryText} />
        <Text style={styles.secondaryBtnText}>Add one product</Text>
      </Pressable>
    </View>
  ) : error && products.length === 0 ? (
    <View style={styles.center}>
      <Text style={styles.emptyText}>{error}</Text>
      <Pressable onPress={() => load(1)} style={styles.retry} accessibilityRole="button">
        <Text style={styles.retryText}>Try again</Text>
      </Pressable>
    </View>
  ) : (
    <View style={styles.center}>
      <Text style={styles.emptyText}>
        {debounced
          ? `Nothing matches "${debounced}".`
          : status === 'out'
            ? 'Nothing is at 0 stock. Everything you list can be ordered.'
            : status === 'in_stock' && outTotal > 0
              ? `All ${outTotal} of your products are at 0 stock, so builders can't see any.`
              : 'Nothing here.'}
      </Text>
      {!debounced && status === 'in_stock' && outTotal > 0 && (
        <Pressable onPress={() => setStatus('out')} style={styles.retry} accessibilityRole="button">
          <Text style={styles.retryText}>Add stock</Text>
        </Pressable>
      )}
      {!!debounced && (
        <Pressable onPress={() => router.push(vendorAddProductHref(category ?? undefined))} style={styles.retry} accessibilityRole="button">
          <Text style={styles.retryText}>Add a product</Text>
        </Pressable>
      )}
    </View>
  )

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'left', 'right']}>
      <FlatList
        data={products}
        keyExtractor={(p) => p._id}
        renderItem={renderItem}
        ListHeaderComponent={header}
        ListEmptyComponent={empty}
        ListFooterComponent={loadingMore ? <ActivityIndicator style={styles.footer} color={Colors.primary} /> : undefined}
        contentContainerStyle={[styles.content, { paddingBottom: tabBarSpace + Spacing.md }]}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        onEndReachedThreshold={0.4}
        onEndReached={() => {
          if (hasMore && !loadingMore && !loading) {
            setLoadingMore(true)
            load(page + 1)
          }
        }}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={Colors.primary} colors={[Colors.primary]} />}
        ItemSeparatorComponent={() => <View style={styles.separator} />}
      />

      <QuantitySheet
        product={sheet?.product ?? null}
        initialMode={sheet?.mode}
        onClose={() => setSheet(null)}
        onSaved={(p) => {
          setSheet(null)
          replaceProduct(p)
        }}
      />

      <AddMenu
        visible={addMenu}
        onClose={() => setAddMenu(false)}
        onOne={() => {
          setAddMenu(false)
          router.push(vendorAddProductHref(category ?? undefined))
        }}
        onCommon={() => afterMenuCloses(confirmCommonItems)}
        onImport={() => afterMenuCloses(importCsv)}
      />

      {!!busy && (
        <Modal transparent visible animationType="fade">
          <View style={styles.busyScrim}>
            <View style={styles.busyCard}>
              <ActivityIndicator color={Colors.primary} />
              <Text style={styles.busyText}>{busy}</Text>
            </View>
          </View>
        </Modal>
      )}
    </SafeAreaView>
  )
}

function AddMenu({
  visible,
  onClose,
  onOne,
  onCommon,
  onImport,
}: {
  visible: boolean
  onClose: () => void
  onOne: () => void
  onCommon: () => void
  onImport: () => void
}) {
  const insets = useSafeAreaInsets()
  const items: { icon: IoniconName; title: string; text: string; onPress: () => void }[] = [
    { icon: 'add-circle-outline', title: 'Add one product', text: 'Pick from our list or type your own', onPress: onOne },
    { icon: 'sparkles-outline', title: 'Add the common items', text: 'Everyday items for your categories, at 0 stock', onPress: onCommon },
    { icon: 'document-text-outline', title: 'Import a CSV file', text: 'Your whole list from Excel, saved as CSV', onPress: onImport },
  ]
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      <View style={styles.menuWrap}>
        <Pressable style={styles.menuScrim} onPress={onClose} accessibilityLabel={tr("Close")} accessibilityRole="button" />
        <View style={[styles.menu, { paddingBottom: insets.bottom + Spacing.md }]}>
          <View style={styles.handle} />
          <Text style={styles.menuTitle}>Add products</Text>
          {items.map((item) => (
            <Pressable
              key={item.title}
              onPress={item.onPress}
              style={({ pressed }) => [styles.menuItem, pressed && styles.rowPressed]}
              accessibilityRole="button"
              accessibilityLabel={tr(`${item.title}. ${item.text}`)}
            >
              <View style={styles.menuIcon}>
                <Ionicons name={item.icon} size={22} color={Colors.primaryText} />
              </View>
              <View style={styles.flex}>
                <Text style={styles.menuItemTitle}>{item.title}</Text>
                <Text style={styles.menuItemText}>{item.text}</Text>
              </View>
              <Ionicons name="chevron-forward" size={18} color={Colors.textTertiary} />
            </Pressable>
          ))}
        </View>
      </View>
    </Modal>
  )
}

const styles = themed(() =>
  StyleSheet.create({
    safe: { flex: 1, backgroundColor: Colors.background },
    flex: { flex: 1 },
    content: { paddingHorizontal: Spacing.md, paddingTop: Spacing.sm },
    // One gap between every header block, so the spacing is even top to bottom
    header: { gap: Spacing.sm, marginBottom: Spacing.xs },
    titleRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: Spacing.sm },
    screenTitle: { ...Type.largeTitle, color: Colors.textPrimary, flexShrink: 1 },
    addButton: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Spacing.xxs,
      backgroundColor: Colors.primary,
      paddingLeft: Spacing.sm,
      paddingRight: Spacing.md - Spacing.xxs,
      minHeight: 44,
      borderRadius: Radius.full,
    },
    addButtonText: { ...Type.subhead, fontWeight: '700', color: Colors.onPrimary },
    pressed: { opacity: 0.75 },

    notice: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Spacing.xs,
      backgroundColor: Colors.fill,
      borderRadius: Radius.md,
      paddingHorizontal: Spacing.sm,
      paddingVertical: Spacing.xs,
    },
    noticeText: { ...Type.footnote, color: Colors.textSecondary, flex: 1 },

    search: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Spacing.xs,
      backgroundColor: Colors.surface,
      borderRadius: Radius.lg,
      borderWidth: 1,
      borderColor: Colors.border,
      paddingHorizontal: Spacing.sm,
      minHeight: 46,
    },
    searchInput: { flex: 1, ...Type.callout, color: Colors.textPrimary, paddingVertical: Spacing.xs },

    // Same segmented control as the vendor Orders tab
    segment: { flexDirection: 'row', backgroundColor: Colors.fill, borderRadius: Radius.md, padding: 3 },
    segmentItem: {
      flex: 1,
      minHeight: 38,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: Spacing.xs,
      borderRadius: Radius.sm,
    },
    segmentActive: { backgroundColor: Colors.surface, ...Shadow.sm },
    hiddenNote: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Spacing.xs,
      minHeight: 40,
      paddingHorizontal: Spacing.sm,
      borderRadius: Radius.md,
      backgroundColor: Colors.fill,
    },
    outNote: { backgroundColor: Colors.errorLight },
    hiddenNoteText: { ...Type.footnote, color: Colors.textSecondary, flex: 1 },
    hiddenNoteLink: { ...Type.footnote, fontWeight: '700', color: Colors.primaryText },
    segmentText: { ...Type.subhead, fontWeight: '600', color: Colors.textSecondary },
    segmentTextActive: { color: Colors.textPrimary },
    count: {
      minWidth: 20,
      height: 20,
      paddingHorizontal: Spacing.xs,
      borderRadius: Radius.full,
      backgroundColor: Colors.fillStrong,
      alignItems: 'center',
      justifyContent: 'center',
    },
    countText: { ...Type.caption2, fontWeight: '700', color: Colors.textSecondary },

    // Category strip runs edge to edge, with its first chip lined up with the content
    chipScroller: { marginHorizontal: -Spacing.md, flexGrow: 0 },
    chipRow: { paddingHorizontal: Spacing.md, gap: Spacing.xs },
    chip: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Spacing.xs,
      minHeight: 36,
      paddingHorizontal: Spacing.sm + Spacing.xxs,
      borderRadius: Radius.full,
      backgroundColor: Colors.surface,
      borderWidth: 1,
      borderColor: Colors.border,
    },
    chipActive: { backgroundColor: Colors.primary, borderColor: Colors.primary },
    chipPressed: { backgroundColor: Colors.fill },
    chipText: { ...Type.footnote, fontWeight: '600', color: Colors.textPrimary, maxWidth: 160 },
    chipTextActive: { color: Colors.onPrimary },
    chipCount: { ...Type.caption1, fontWeight: '600', color: Colors.textTertiary },
    chipCountActive: { color: Colors.onPrimary, opacity: 0.85 },
    dot: { width: 8, height: 8, borderRadius: 4 },

    listHeadingRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: Spacing.sm,
      marginTop: Spacing.xxs,
      paddingHorizontal: Spacing.xxs,
    },
    listHeading: {
      ...Type.footnote,
      fontWeight: '700',
      color: Colors.textSecondary,
      textTransform: 'uppercase',
      letterSpacing: 0.5,
      flexShrink: 1,
    },
    clearText: { ...Type.footnote, fontWeight: '600', color: Colors.primaryText },

    row: {
      backgroundColor: Colors.surface,
      borderRadius: Radius.lg,
      borderWidth: 1,
      borderColor: Colors.border,
      padding: Spacing.sm + Spacing.xxs,
      gap: Spacing.sm,
    },
    rowPressed: { backgroundColor: Colors.fill },
    separator: { height: Spacing.xs },
    rowTop: { flexDirection: 'row', alignItems: 'flex-start', gap: Spacing.sm },
    rowMain: { flex: 1, gap: 2 },
    rowName: { ...Type.callout, fontWeight: '600', color: Colors.textPrimary },
    rowSub: { ...Type.footnote, color: Colors.textSecondary },
    rowQty: { alignItems: 'flex-end', maxWidth: 120 },
    qty: { ...Type.title2, color: Colors.textPrimary },
    qtyUnit: { ...Type.caption1, color: Colors.textSecondary },
    rowBottom: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: Spacing.sm,
      paddingTop: Spacing.sm,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: Colors.separator,
    },
    rowMeta: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: Spacing.xs },
    rowPrice: { ...Type.footnote, fontWeight: '600', color: Colors.textSecondary, flexShrink: 1 },
    rowPriceMissing: { color: Colors.warningText },
    steppers: { flexDirection: 'row', gap: Spacing.xs },
    stepper: {
      width: 40,
      height: 40,
      borderRadius: Radius.md,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: Colors.primaryLight,
    },
    stepperPressed: { backgroundColor: Colors.primaryBorder },
    stepperAdd: { backgroundColor: Colors.primary },
    stepperAddPressed: { backgroundColor: Colors.primaryDark },

    center: { alignItems: 'center', paddingVertical: Spacing.xl, gap: Spacing.sm },
    footer: { marginVertical: Spacing.md },
    retry: { paddingHorizontal: Spacing.md, minHeight: 40, justifyContent: 'center', borderRadius: Radius.full, backgroundColor: Colors.primaryLight },
    retryText: { ...Type.subhead, fontWeight: '700', color: Colors.primaryText },

    emptyCard: {
      backgroundColor: Colors.surface,
      borderRadius: Radius.xl,
      borderWidth: 1,
      borderColor: Colors.border,
      padding: Spacing.lg,
      alignItems: 'center',
      gap: Spacing.sm,
    },
    emptyIcon: { width: 60, height: 60, borderRadius: 30, backgroundColor: Colors.primaryLight, alignItems: 'center', justifyContent: 'center' },
    emptyTitle: { ...Type.title3, color: Colors.textPrimary, textAlign: 'center' },
    emptyText: { ...Type.subhead, color: Colors.textSecondary, textAlign: 'center' },
    primaryBtn: {
      alignSelf: 'stretch',
      minHeight: 50,
      borderRadius: Radius.lg,
      backgroundColor: Colors.primary,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: Spacing.xs,
      marginTop: Spacing.xs,
    },
    primaryPressed: { backgroundColor: Colors.primaryDark },
    primaryBtnText: { ...Type.headline, color: Colors.onPrimary },
    secondaryBtn: {
      alignSelf: 'stretch',
      minHeight: 48,
      borderRadius: Radius.lg,
      backgroundColor: Colors.primaryLight,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: Spacing.xs,
    },
    secondaryBtnText: { ...Type.callout, fontWeight: '600', color: Colors.primaryText },

    menuWrap: { flex: 1, justifyContent: 'flex-end' },
    menuScrim: { ...StyleSheet.absoluteFill, backgroundColor: Colors.overlay },
    menu: {
      backgroundColor: Colors.surfaceElevated,
      borderTopLeftRadius: Radius.xxl,
      borderTopRightRadius: Radius.xxl,
      paddingHorizontal: Spacing.md,
      paddingTop: Spacing.xs,
    },
    handle: { alignSelf: 'center', width: 40, height: 5, borderRadius: 3, backgroundColor: Colors.fillStrong, marginBottom: Spacing.sm },
    menuTitle: { ...Type.title3, color: Colors.textPrimary, marginBottom: Spacing.xs },
    menuItem: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm, paddingVertical: Spacing.sm, borderRadius: Radius.md },
    menuIcon: { width: 44, height: 44, borderRadius: Radius.md, backgroundColor: Colors.primaryLight, alignItems: 'center', justifyContent: 'center' },
    menuItemTitle: { ...Type.callout, fontWeight: '600', color: Colors.textPrimary },
    menuItemText: { ...Type.footnote, color: Colors.textSecondary },

    busyScrim: { flex: 1, backgroundColor: Colors.overlay, alignItems: 'center', justifyContent: 'center' },
    busyCard: { backgroundColor: Colors.surfaceElevated, borderRadius: Radius.xl, padding: Spacing.lg, alignItems: 'center', gap: Spacing.sm, ...Shadow.md, minWidth: 220 },
    busyText: { ...Type.callout, color: Colors.textPrimary },
  })
)
