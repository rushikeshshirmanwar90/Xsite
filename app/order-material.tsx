import { signalError, signalSuccess } from '@/components/auth/AuthUI'
import CommitmentDateModal from '@/components/common/CommitmentDateModal'
import AddToCartSheet, { qtyWithUnit } from '@/components/orders/AddToCartSheet'
import { Button, orderStyles, ReasonSheet } from '@/components/orders/OrderParts'
import PinSiteLocationSheet from '@/components/orders/PinSiteLocationSheet'
import { ConnectionPill, ConnectSheet, useConnect } from '@/components/suppliers/Connection'
import StockStatusChip from '@/components/vendor/StockStatusChip'
import VendorScreenHeader from '@/components/vendor/VendorScreenHeader'
import { FIND_SHOPS, orderHref, ordersHref } from '@/constants/orderRoutes'
import { VENDOR_CATEGORIES } from '@/constants/vendor'
import { Colors, Radius, Spacing, Type, themed } from '@/constants/theme'
import {
  comparePrices,
  getNearbyVendors,
  isNeedsLocation,
  searchMarketplace,
  type MarketplaceProduct,
  type MarketplaceSite,
  type NearbyVendor,
} from '@/functions/marketplace'
import { placeOrder, reportShop } from '@/functions/orders'
import { useAuth } from '@/contexts/AuthContext'
import { getClientId } from '@/functions/clientId'
import { isStaff } from '@/hooks/useUser'
import { formatPrice } from '@/functions/vendorStock'
import { Ionicons } from '@expo/vector-icons'
import { useFocusEffect, useLocalSearchParams, useRouter, type Href } from 'expo-router'
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { rawText, Text, TextInput, toast, tr } from '@/i18n/native';
import {
  ActivityIndicator,
  FlatList,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native'
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context'

// Order material for a project (Xsite-Vendor-Plan.md step 21): find products
// from shops that deliver to the site, compare one item across shops, fill a
// cart from one shop, then review and place the order. Add opens a sheet with
// the product's details that asks how much; tapping a product in the cart
// opens it again to change the quantity. Staff without the
// "Place orders" permission send it to their admin for approval instead (step 24).

type CartLine = { product: MarketplaceProduct; qty: string }
type Cart = { vendorId: string; shopName: string; minOrderValue: number; deliveryCharge: number; lines: CartLine[] }

const qtyNumber = (q: string) => {
  const n = Number(q.replace(',', '.'))
  return Number.isFinite(n) && n > 0 ? Math.round(n * 1000) / 1000 : 0
}

const distanceLabel = (km: number | null) => (km === null ? null : km < 1 ? 'under 1 km' : `${Math.round(km)} km`)

export default function OrderMaterialScreen() {
  const router = useRouter()
  const params = useLocalSearchParams<{ projectId: string; projectName?: string; sectionId?: string; sectionName?: string; miniSectionId?: string; vendorId?: string; shopName?: string; q?: string }>()
  const projectId = params.projectId
  const [tab, setTab] = useState<'products' | 'shops'>('products')
  const [query, setQuery] = useState(params.q ?? '')
  const [debounced, setDebounced] = useState(params.q ?? '')
  // Starts filtered to one shop when opened for a supplier
  const [shopFilter, setShopFilter] = useState<{ vendorId: string; shopName: string } | null>(
    params.vendorId ? { vendorId: params.vendorId, shopName: params.shopName || 'This shop' } : null
  )
  const [site, setSite] = useState<MarketplaceSite | null>(null)
  const [products, setProducts] = useState<MarketplaceProduct[] | null>(null)
  const [vendors, setVendors] = useState<NearbyVendor[] | null>(null)
  const [page, setPage] = useState(1)
  const [hasMore, setHasMore] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [needsPin, setNeedsPin] = useState(false)
  const [cart, setCart] = useState<Cart | null>(null)
  const [reviewing, setReviewing] = useState(false)
  const [comparing, setComparing] = useState<MarketplaceProduct | null>(null)
  // The product whose details and quantity sheet is open
  const [picking, setPicking] = useState<MarketplaceProduct | null>(null)
  const [category, setCategory] = useState<string | null>(null)
  const [reporting, setReporting] = useState<NearbyVendor | null>(null)
  // Orders go only to connected shops; owners and admins can ask the others to connect
  const { user } = useAuth()
  const canConnect = !isStaff(user as never)
  const [clientId, setClientId] = useState<string | null>(null)
  useEffect(() => {
    getClientId().then((id) => setClientId(id ?? null))
  }, [])
  const connect = useConnect(clientId)
  const [asking, setAsking] = useState<NearbyVendor | null>(null)
  const requestId = useRef(0)

  useEffect(() => {
    const t = setTimeout(() => setDebounced(query.trim()), 350)
    return () => clearTimeout(t)
  }, [query])

  const loadProducts = useCallback(
    async (nextPage = 1) => {
      if (!projectId) return
      const id = ++requestId.current
      const res = await searchMarketplace({ projectId, q: debounced || undefined, category: category ?? undefined, vendorId: shopFilter?.vendorId, page: nextPage, limit: 20 })
      if (id !== requestId.current) return
      if (isNeedsLocation(res)) {
        setNeedsPin(true)
        setProducts([])
        return
      }
      if (!res.success) {
        setError(res.error)
        return
      }
      setError(null)
      setSite(res.data.site)
      setHasMore(res.data.hasMore)
      setPage(nextPage)
      setProducts((prev) => (nextPage === 1 ? res.data.products : [...(prev ?? []), ...res.data.products]))
    },
    [projectId, debounced, category, shopFilter]
  )

  const loadVendors = useCallback(async () => {
    if (!projectId) return
    const res = await getNearbyVendors(projectId, category ?? undefined)
    if (isNeedsLocation(res)) {
      setNeedsPin(true)
      setVendors([])
      return
    }
    if (!res.success) {
      setError(res.error)
      return
    }
    setSite(res.data.site)
    setVendors(res.data.vendors)
  }, [projectId, category])

  // Runs again whenever the search or shop filter changes
  useFocusEffect(
    useCallback(() => {
      loadProducts(1)
    }, [loadProducts])
  )

  const showTab = (t: 'products' | 'shops') => {
    setTab(t)
    if (t === 'shops' && vendors === null) loadVendors()
  }

  // Products reload through the focus effect; the shop list reloads on next view
  const chooseCategory = (c: string | null) => {
    setCategory(c)
    setVendors(null)
    if (tab === 'shops') {
      getNearbyVendors(projectId, c ?? undefined).then((res) => {
        if (res.success) setVendors(res.data.vendors)
      })
    }
  }

  const qtyIn = (productId: string) => cart?.lines.find((l) => l.product.productId === productId)?.qty

  /** Puts the quantity chosen in the sheet in the cart; a product from another shop starts a new cart (the sheet says so first) */
  const addToCart = (p: MarketplaceProduct, qty: string) => {
    const already = !!qtyIn(p.productId)
    setCart((c) => {
      const base: Cart =
        c && c.vendorId === p.vendorId
          ? c
          : { vendorId: p.vendorId, shopName: p.shopName, minOrderValue: p.minOrderValue, deliveryCharge: p.deliveryCharge, lines: [] }
      return base.lines.some((l) => l.product.productId === p.productId)
        ? { ...base, lines: base.lines.map((l) => (l.product.productId === p.productId ? { product: p, qty } : l)) }
        : { ...base, lines: [...base.lines, { product: p, qty }] }
    })
    setPicking(null)
    const amount = qtyWithUnit(qtyNumber(qty), p.unit)
    signalSuccess(already ? `${p.name}: now ${amount}` : `${amount} of ${p.name} added`)
  }

  const setQty = (productId: string, qty: string) =>
    setCart((c) => (c ? { ...c, lines: c.lines.map((l) => (l.product.productId === productId ? { ...l, qty } : l)) } : c))

  const removeLine = (productId: string) =>
    setCart((c) => {
      if (!c) return c
      const lines = c.lines.filter((l) => l.product.productId !== productId)
      return lines.length ? { ...c, lines } : null
    })

  const goods = useMemo(() => (cart ? cart.lines.reduce((sum, l) => sum + Math.round(l.product.price.withGst * qtyNumber(l.qty)), 0) : 0), [cart])

  const pickShop = (v: NearbyVendor) => {
    if (v.connection !== 'connected') {
      if (v.connection === 'requested') {
        toast.info(`Connection pending: waiting for ${v.shopName} to accept`)
      } else if (canConnect) {
        setAsking(v)
      } else {
        toast.info('Ask your owner or an admin to connect with this shop first')
      }
      return
    }
    setShopFilter({ vendorId: v.vendorId, shopName: v.shopName })
    setTab('products')
  }

  const sendRequest = async (note: string) => {
    if (!asking) return
    const next = await connect.request(asking.vendorId, note || undefined)
    if (next) {
      setVendors((list) => list?.map((v) => (v.vendorId === asking.vendorId ? { ...v, connection: next } : v)) ?? list)
      setAsking(null)
    }
  }

  if (!projectId) {
    return (
      <SafeAreaView style={styles.safe}>
        <VendorScreenHeader title="Order material" fallback={'/(tabs)' as Href} />
        <Text style={[orderStyles.muted, styles.pad]}>Open this from a project.</Text>
      </SafeAreaView>
    )
  }

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <VendorScreenHeader
        title="Order material"
        fallback={'/(tabs)' as Href}
        right={
          <Pressable onPress={() => router.push(ordersHref(projectId))} hitSlop={8} accessibilityRole="button" accessibilityLabel={tr("My orders")}>
            <Ionicons name="receipt-outline" size={24} color={Colors.primaryText} />
          </Pressable>
        }
      />
      <View style={styles.top}>
        <Text style={orderStyles.muted} numberOfLines={1}>
          {rawText(params.projectName) ?? rawText(site?.name) ?? 'Project'}
          {site ? (site.pinned ? ' · shops that deliver to the site' : ` · shops in ${site.city ?? 'your city'}`) : ''}
        </Text>
        {site && !site.pinned && (
          <Pressable onPress={() => setNeedsPin(true)} accessibilityRole="button">
            <Text style={styles.link}>Pin the site for shops that deliver there</Text>
          </Pressable>
        )}
        <View style={styles.search}>
          <Ionicons name="search" size={18} color={Colors.textTertiary} />
          <TextInput
            value={query}
            onChangeText={setQuery}
            placeholder="Cement, TMT 12 mm, sand…"
            placeholderTextColor={Colors.textTertiary}
            style={styles.searchInput}
            returnKeyType="search"
            accessibilityLabel={tr("Search materials")}
          />
          {!!query && (
            <Pressable onPress={() => setQuery('')} hitSlop={8} accessibilityLabel={tr("Clear search")}>
              <Ionicons name="close-circle" size={18} color={Colors.textTertiary} />
            </Pressable>
          )}
        </View>
        <View style={styles.tabs}>
          {(['products', 'shops'] as const).map((t) => (
            <Pressable
              key={t}
              onPress={() => showTab(t)}
              style={[styles.tab, tab === t && styles.tabActive]}
              accessibilityRole="tab"
              accessibilityState={{ selected: tab === t }}
            >
              <Text style={[styles.tabText, tab === t && styles.tabTextActive]}>{t === 'products' ? 'Products' : 'Shops'}</Text>
            </Pressable>
          ))}
          {!!shopFilter && tab === 'products' && (
            <Pressable onPress={() => setShopFilter(null)} style={styles.shopChip} accessibilityRole="button" accessibilityLabel={tr(`Showing ${shopFilter.shopName} only. Tap to show all shops`)}>
              <Text style={styles.shopChipText} numberOfLines={1}>
                {rawText(shopFilter.shopName)}
              </Text>
              <Ionicons name="close" size={14} color={Colors.onPrimary} />
            </Pressable>
          )}
        </View>
      </View>

      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.categoryBar} contentContainerStyle={styles.categories}>
        {[null, ...VENDOR_CATEGORIES].map((c) => {
          const active = category === c
          return (
            <Pressable
              key={c ?? 'all'}
              onPress={() => chooseCategory(c)}
              style={[styles.category, active && styles.categoryActive]}
              accessibilityRole="button"
              accessibilityState={{ selected: active }}
            >
              <Text style={[styles.categoryText, active && styles.categoryTextActive]}>{c ?? 'All'}</Text>
            </Pressable>
          )
        })}
      </ScrollView>

      {error && (
        <Pressable onPress={() => (tab === 'products' ? loadProducts(1) : loadVendors())} style={styles.errorBox} accessibilityRole="button">
          <Text style={orderStyles.error}>{error} Tap to try again.</Text>
        </Pressable>
      )}

      {tab === 'products' ? (
        products === null ? (
          <ActivityIndicator style={styles.loading} color={Colors.primary} />
        ) : (
          <FlatList
            data={products}
            keyExtractor={(p) => p.productId}
            contentContainerStyle={[styles.list, cart && styles.listWithCart]}
            keyboardShouldPersistTaps="handled"
            onEndReachedThreshold={0.4}
            onEndReached={() => hasMore && loadProducts(page + 1)}
            ListEmptyComponent={
              <View style={styles.empty}>
                <Ionicons name="storefront-outline" size={40} color={Colors.textTertiary} />
                <Text style={styles.emptyTitle}>{debounced ? `Nothing found for “${debounced}”` : 'No products to order yet'}</Text>
                <Text style={styles.emptyText}>
                  You can order from shops you’re connected with. See the shops near this site, or find yours by name, and send
                  them a request.
                </Text>
                <View style={styles.emptyActions}>
                  <Button label="Shops near the site" icon="storefront-outline" onPress={() => setTab('shops')} />
                  <Button label="Find a shop by name" kind="secondary" icon="search" onPress={() => router.push(FIND_SHOPS)} />
                </View>
              </View>
            }
            renderItem={({ item }) => (
              <ProductCard
                product={item}
                inCart={qtyIn(item.productId)}
                onOpen={() => setPicking(item)}
                onCompare={item.masterSku ? () => setComparing(item) : undefined}
              />
            )}
          />
        )
      ) : vendors === null ? (
        <ActivityIndicator style={styles.loading} color={Colors.primary} />
      ) : (
        <FlatList
          data={vendors}
          keyExtractor={(v) => v.vendorId}
          contentContainerStyle={[styles.list, cart && styles.listWithCart]}
          ListEmptyComponent={
            <View style={styles.empty}>
              <Ionicons name="storefront-outline" size={40} color={Colors.textTertiary} />
              <Text style={styles.emptyText}>No shops deliver to this site yet. Find yours by name, or invite them from the Vendors tab.</Text>
              <View style={styles.emptyActions}>
                <Button label="Find a shop by name" kind="secondary" icon="search" onPress={() => router.push(FIND_SHOPS)} />
              </View>
            </View>
          }
          renderItem={({ item }) => <ShopCard vendor={item} onPress={() => pickShop(item)} onReport={() => setReporting(item)} />}
        />
      )}

      <ConnectSheet
        visible={!!asking}
        shopName={asking?.shopName ?? ''}
        address={asking?.city ?? undefined}
        busy={!!connect.busy}
        onClose={() => setAsking(null)}
        onSend={sendRequest}
      />

      {cart && (
        <CartBar
          count={cart.lines.length}
          shopName={cart.shopName}
          total={goods + cart.deliveryCharge}
          onPress={() => setReviewing(true)}
        />
      )}

      <PinSiteLocationSheet
        project={needsPin ? { _id: projectId, name: params.projectName ?? site?.name ?? 'Project', city: site?.city } : null}
        onClose={() => setNeedsPin(false)}
        onPinned={() => {
          setNeedsPin(false)
          setVendors(null)
          setProducts(null)
          loadProducts(1)
        }}
      />

      {comparing && (
        <CompareSheet
          projectId={projectId}
          product={comparing}
          onClose={() => setComparing(null)}
          onAdd={(p) => {
            setComparing(null)
            setPicking(p)
          }}
        />
      )}

      <AddToCartSheet
        product={picking}
        inCart={picking ? qtyIn(picking.productId) : undefined}
        otherShopInCart={picking && cart && cart.vendorId !== picking.vendorId ? cart.shopName : null}
        onClose={() => setPicking(null)}
        onConfirm={addToCart}
        onRemove={(p) => {
          removeLine(p.productId)
          setPicking(null)
          toast.info(`${p.name} removed from the cart`)
        }}
      />

      <ReasonSheet
        visible={!!reporting}
        title={`Report ${reporting?.shopName ?? 'this shop'}`}
        hint="Tell us what went wrong: wrong material, short weight, fake listing, rude behaviour… Our team reviews every report."
        confirmLabel="Send report"
        minLength={10}
        onClose={() => setReporting(null)}
        onConfirm={async (reason) => {
          if (!reporting) return null
          const res = await reportShop({ vendorId: reporting.vendorId, reason })
          if (!res.success) return res.error
          toast.success(res.message ?? 'Report sent')
          setReporting(null)
          return null
        }}
      />

      {reviewing && cart && (
        <ReviewSheet
          cart={cart}
          forLabel={[params.projectName ?? site?.name, params.sectionName].filter(Boolean).join(' · ')}
          goods={goods}
          onClose={() => setReviewing(false)}
          onQty={setQty}
          onRemove={(id) => {
            removeLine(id)
            if (cart.lines.length === 1) setReviewing(false)
          }}
          onPlace={async (requiredBy, note) => {
            const items = cart.lines.map((l) => ({ productId: l.product.productId, qty: qtyNumber(l.qty) }))
            if (items.some((i) => i.qty <= 0)) return 'Enter a quantity for every item'
            const res = await placeOrder({
              projectId,
              vendorId: cart.vendorId,
              items,
              ...(requiredBy ? { requiredBy } : {}),
              ...(note ? { note } : {}),
              ...(params.sectionId ? { sectionId: params.sectionId } : {}),
              ...(params.miniSectionId ? { miniSectionId: params.miniSectionId } : {}),
            })
            if (!res.success) {
              signalError(res.error)
              if (res.code === 'short' || res.code === 'product_gone' || res.code === 'unpriced') loadProducts(1)
              return res.error
            }
            signalSuccess(res.message)
            toast.success(res.message ?? 'Order placed')
            setReviewing(false)
            setCart(null)
            router.replace(orderHref(res.data.order._id))
            return null
          }}
        />
      )}
    </SafeAreaView>
  )
}

function ProductCard({
  product: p,
  inCart,
  onOpen,
  onCompare,
}: {
  product: MarketplaceProduct
  inCart?: string
  /** Opens the details and quantity sheet */
  onOpen: () => void
  onCompare?: () => void
}) {
  const detail = [p.brand, p.grade, p.size].filter(Boolean).join(' · ')
  const distance = distanceLabel(p.distanceKm)
  const out = p.availability === 'out'
  const inCartLabel = inCart ? qtyWithUnit(qtyNumber(inCart), p.unit) : null
  return (
    <Pressable
      onPress={onOpen}
      style={({ pressed }) => [styles.card, !!inCart && styles.cardInCart, pressed && styles.pressed]}
      accessibilityRole="button"
      accessibilityLabel={tr(`${p.name}, ${formatPrice(p.price.withGst)} per ${p.unit}, from ${p.shopName}. ${inCartLabel ? `${inCartLabel} in the cart. Change quantity` : 'See details'}`)}
    >
      <View style={styles.cardTop}>
        <View style={styles.flex}>
          <Text style={styles.name}>{rawText(p.name)}</Text>
          {!!detail && <Text style={orderStyles.muted}>{detail}</Text>}
        </View>
        <StockStatusChip status={p.availability} compact />
      </View>
      <Text style={styles.price}>
        {formatPrice(p.price.withGst)}
        <Text style={orderStyles.muted}> / {p.unit} incl. {p.price.gstRate}% GST</Text>
      </Text>
      <View style={styles.shopRow}>
        {p.isFavourite && <Ionicons name="star" size={14} color={Colors.warning} />}
        <Text style={styles.shopName} numberOfLines={1}>
          {rawText(p.shopName)}
        </Text>
        {p.ratingCount > 0 && <Text style={orderStyles.muted}>★ {p.ratingAvg.toFixed(1)}</Text>}
        {!!distance && <Text style={orderStyles.muted}>· {distance}</Text>}
      </View>
      <View style={styles.cardButtons}>
        {!!onCompare && (
          <Pressable onPress={onCompare} style={styles.ghost} accessibilityRole="button" accessibilityLabel={tr(`Compare ${p.name} across shops`)}>
            <Ionicons name="swap-horizontal" size={16} color={Colors.primaryText} />
            <Text style={styles.ghostText}>Compare</Text>
          </Pressable>
        )}
        {inCartLabel ? (
          <Pressable onPress={onOpen} style={styles.inCart} accessibilityRole="button" accessibilityLabel={tr(`${inCartLabel} in the cart. Change quantity`)}>
            <Ionicons name="checkmark-circle" size={16} color={Colors.successText} />
            <Text style={styles.inCartText}>{inCartLabel}</Text>
            <Ionicons name="pencil" size={13} color={Colors.successText} />
          </Pressable>
        ) : (
          <Pressable
            onPress={onOpen}
            disabled={out}
            style={[styles.add, out && styles.addDone]}
            accessibilityRole="button"
            accessibilityLabel={tr(out ? `${p.name} is out of stock` : `Add ${p.name}. Choose quantity`)}
          >
            <Ionicons name={out ? 'close-circle-outline' : 'add'} size={16} color={out ? Colors.textSecondary : Colors.onPrimary} />
            <Text style={[styles.addText, out && styles.addTextDone]}>{out ? 'Out of stock' : 'Add'}</Text>
          </Pressable>
        )}
      </View>
    </Pressable>
  )
}

function ShopCard({ vendor: v, onPress, onReport }: { vendor: NearbyVendor; onPress: () => void; onReport: () => void }) {
  const distance = distanceLabel(v.distanceKm)
  const terms = [
    v.minOrderValue > 0 ? `Min order ${formatPrice(v.minOrderValue)}` : null,
    v.deliveryCharge > 0 ? `Delivery ${formatPrice(v.deliveryCharge)}` : 'Free delivery',
  ]
    .filter(Boolean)
    .join(' · ')
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [styles.card, v.connection !== 'connected' && styles.cardMuted, pressed && styles.pressed]}
      accessibilityRole="button"
      accessibilityLabel={tr(`${v.shopName}. ${v.connection === 'connected' ? 'Show its products' : v.connection === 'requested' ? 'Connection pending, waiting for the shop' : 'Not connected. Send a request to order'}`)}
    >
      <View style={styles.cardTop}>
        <Text style={[styles.name, styles.flex]}>{rawText(v.shopName)}</Text>
        <ConnectionPill connection={v.connection} />
        {v.isFavourite && <Ionicons name="star" size={16} color={Colors.warning} accessibilityLabel={tr("Favourite")} />}
        <Pressable onPress={onReport} hitSlop={10} accessibilityRole="button" accessibilityLabel={tr(`Report ${v.shopName}`)}>
          <Ionicons name="flag-outline" size={18} color={Colors.textTertiary} />
        </Pressable>
      </View>
      <Text style={orderStyles.muted}>
        {[v.city, distance, v.ratingCount > 0 ? `★ ${v.ratingAvg.toFixed(1)} (${v.ratingCount})` : null].filter(Boolean).join(' · ')}
      </Text>
      <View style={styles.badges}>
        {v.isNew && <Badge label="New on Xsite" />}
        {v.gstRegistered && <Badge label="GST registered" />}
        {v.completedOrders > 0 && <Badge label={`${v.completedOrders} orders delivered`} />}
      </View>
      {!!v.categories.length && (
        <Text style={orderStyles.muted} numberOfLines={1}>
          {v.categories.join(', ')}
        </Text>
      )}
      <Text style={styles.terms}>{terms}</Text>
      {v.connection !== 'connected' && (
        <View style={styles.connectHint}>
          <Ionicons name={v.connection === 'requested' ? 'time-outline' : 'paper-plane-outline'} size={14} color={Colors.primaryText} />
          <Text style={styles.connectHintText}>
            {v.connection === 'requested'
              ? 'Connection pending · you can order once they accept'
              : v.connection === 'declined'
                ? 'Not accepted · tap to ask again'
                : 'Tap to send a request, then order once they accept'}
          </Text>
        </View>
      )}
    </Pressable>
  )
}

function Badge({ label }: { label: string }) {
  return (
    <View style={styles.badge}>
      <Text style={styles.badgeText}>{label}</Text>
    </View>
  )
}

function CartBar({ count, shopName, total, onPress }: { count: number; shopName: string; total: number; onPress: () => void }) {
  const insets = useSafeAreaInsets()
  return (
    <View style={[styles.cartBar, { paddingBottom: insets.bottom + Spacing.sm }]}>
      <Pressable onPress={onPress} style={({ pressed }) => [styles.cartButton, pressed && styles.pressed]} accessibilityRole="button" accessibilityLabel={tr(`Review order: ${count} items from ${shopName}, about ${formatPrice(total)}`)}>
        <View style={styles.flex}>
          <Text style={styles.cartTitle}>
            {count} {count === 1 ? 'item' : 'items'} · {formatPrice(total)}
          </Text>
          <Text style={styles.cartShop} numberOfLines={1}>
            from {rawText(shopName)}
          </Text>
        </View>
        <Text style={styles.cartTitle}>Review</Text>
        <Ionicons name="chevron-forward" size={18} color={Colors.onPrimary} />
      </Pressable>
    </View>
  )
}

function CompareSheet({
  projectId,
  product,
  onClose,
  onAdd,
}: {
  projectId: string
  product: MarketplaceProduct
  onClose: () => void
  onAdd: (p: MarketplaceProduct) => void
}) {
  const insets = useSafeAreaInsets()
  const [offers, setOffers] = useState<MarketplaceProduct[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    comparePrices(projectId, product.masterSku!).then((res) => {
      if (res.success) setOffers(res.data.offers)
      else setError(res.error)
    })
  }, [projectId, product.masterSku])
  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
      <View style={styles.sheetWrap}>
        <Pressable style={styles.scrim} onPress={onClose} accessibilityLabel={tr("Close")} />
        <View style={[styles.sheet, { paddingBottom: insets.bottom + Spacing.md }]}>
          <Text style={styles.sheetTitle}>{rawText(product.name)}</Text>
          <Text style={orderStyles.muted}>Price per {product.unit} with GST at shops that deliver here. Cheapest first.</Text>
          {error ? (
            <Text style={orderStyles.error}>{error}</Text>
          ) : offers === null ? (
            <ActivityIndicator style={styles.loading} color={Colors.primary} />
          ) : (
            <ScrollView style={styles.sheetScroll}>
              {offers.map((o) => (
                <View key={o.productId} style={styles.offer}>
                  <View style={styles.flex}>
                    <Text style={styles.shopName}>{rawText(o.shopName)}</Text>
                    <Text style={orderStyles.muted}>
                      {[distanceLabel(o.distanceKm), o.deliveryCharge > 0 ? `delivery ${formatPrice(o.deliveryCharge)}` : 'free delivery'].filter(Boolean).join(' · ')}
                    </Text>
                  </View>
                  <View style={styles.offerRight}>
                    <Text style={styles.name}>{formatPrice(o.price.withGst)}</Text>
                    <StockStatusChip status={o.availability} compact />
                  </View>
                  <Pressable
                    onPress={() => onAdd(o)}
                    disabled={o.availability === 'out'}
                    style={[styles.add, o.availability === 'out' && styles.addDone]}
                    accessibilityRole="button"
                    accessibilityLabel={tr(`Add from ${o.shopName}`)}
                  >
                    <Ionicons name="add" size={16} color={o.availability === 'out' ? Colors.textSecondary : Colors.onPrimary} />
                  </Pressable>
                </View>
              ))}
            </ScrollView>
          )}
        </View>
      </View>
    </Modal>
  )
}

const dateOnly = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
const inDays = (n: number) => {
  const d = new Date()
  d.setDate(d.getDate() + n)
  return d
}

function ReviewSheet({
  cart,
  forLabel,
  goods,
  onClose,
  onQty,
  onRemove,
  onPlace,
}: {
  cart: Cart
  forLabel: string
  goods: number
  onClose: () => void
  onQty: (productId: string, qty: string) => void
  onRemove: (productId: string) => void
  onPlace: (requiredBy: string | null, note: string) => Promise<string | null>
}) {
  const insets = useSafeAreaInsets()
  const [requiredBy, setRequiredBy] = useState<string | null>(null)
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [pickingDate, setPickingDate] = useState(false)
  const short = cart.minOrderValue > 0 && goods < cart.minOrderValue ? cart.minOrderValue - goods : 0
  const dates = [
    { label: 'Today', value: dateOnly(inDays(0)) },
    { label: 'Tomorrow', value: dateOnly(inDays(1)) },
    { label: 'In 3 days', value: dateOnly(inDays(3)) },
    { label: 'In a week', value: dateOnly(inDays(7)) },
  ]

  const place = async () => {
    setBusy(true)
    setError(null)
    const err = await onPlace(requiredBy, note.trim())
    setBusy(false)
    if (err) setError(err)
  }

  return (
    <Modal visible animationType="slide" onRequestClose={onClose} presentationStyle="pageSheet">
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={[styles.safe, { paddingTop: Platform.OS === 'android' ? insets.top : 0 }]}>
        <View style={styles.reviewHead}>
          <Text style={styles.sheetTitle}>Review order</Text>
          <Pressable onPress={onClose} hitSlop={8} accessibilityRole="button" accessibilityLabel={tr("Close")}>
            <Ionicons name="close" size={26} color={Colors.textSecondary} />
          </Pressable>
        </View>
        <ScrollView contentContainerStyle={styles.reviewBody} keyboardShouldPersistTaps="handled">
          <Text style={orderStyles.muted}>
            From {rawText(cart.shopName)}
            {forLabel ? ` · for ${forLabel}` : ''}
          </Text>
          {cart.lines.map((l) => (
            <View key={l.product.productId} style={styles.line}>
              <View style={styles.flex}>
                <Text style={styles.name}>{rawText(l.product.name)}</Text>
                <Text style={orderStyles.muted}>
                  {formatPrice(l.product.price.withGst)} / {l.product.unit} incl. GST
                </Text>
                <Text style={styles.lineTotal}>
                  {qtyNumber(l.qty) > 0 ? `${qtyWithUnit(qtyNumber(l.qty), l.product.unit)} · ` : ''}
                  {formatPrice(Math.round(l.product.price.withGst * qtyNumber(l.qty)))}
                </Text>
              </View>
              <View style={styles.qtyBox}>
                <TextInput
                  value={l.qty}
                  onChangeText={(t) => onQty(l.product.productId, t.replace(/[^0-9.,]/g, ''))}
                  keyboardType="decimal-pad"
                  style={styles.qtyInput}
                  maxLength={8}
                  accessibilityLabel={tr(`Quantity of ${l.product.name} in ${l.product.unit}`)}
                />
                <Text style={orderStyles.muted}>{l.product.unit}</Text>
              </View>
              <Pressable onPress={() => onRemove(l.product.productId)} hitSlop={8} accessibilityRole="button" accessibilityLabel={tr(`Remove ${l.product.name}`)}>
                <Ionicons name="trash-outline" size={20} color={Colors.errorText} />
              </Pressable>
            </View>
          ))}

          <View style={styles.sum}>
            <View style={styles.sumRow}>
              <Text style={orderStyles.muted}>Goods with GST</Text>
              <Text style={styles.sumValue}>{formatPrice(goods)}</Text>
            </View>
            <View style={styles.sumRow}>
              <Text style={orderStyles.muted}>Delivery</Text>
              <Text style={styles.sumValue}>{cart.deliveryCharge ? formatPrice(cart.deliveryCharge) : 'Free'}</Text>
            </View>
            <View style={styles.sumRow}>
              <Text style={styles.name}>About</Text>
              <Text style={styles.name}>{formatPrice(goods + cart.deliveryCharge)}</Text>
            </View>
            <Text style={orderStyles.muted}>The shop&apos;s current prices are used when you place the order.</Text>
          </View>
          {short > 0 && (
            <Text style={styles.warn}>
              {rawText(cart.shopName)} takes orders from {formatPrice(cart.minOrderValue)}. Add {formatPrice(short)} more.
            </Text>
          )}

          <Text style={orderStyles.label}>Needed by</Text>
          <View style={styles.dates}>
            {dates.map((d) => (
              <Pressable
                key={d.value}
                onPress={() => setRequiredBy(requiredBy === d.value ? null : d.value)}
                style={[styles.dateChip, requiredBy === d.value && styles.dateChipActive]}
                accessibilityRole="button"
                accessibilityState={{ selected: requiredBy === d.value }}
              >
                <Text style={[styles.dateText, requiredBy === d.value && styles.dateTextActive]}>{d.label}</Text>
              </Pressable>
            ))}
            {(() => {
              const custom = !!requiredBy && !dates.some((d) => d.value === requiredBy)
              return (
                <Pressable
                  onPress={() => setPickingDate(true)}
                  style={[styles.dateChip, custom && styles.dateChipActive]}
                  accessibilityRole="button"
                  accessibilityLabel={tr(custom ? `Needed by ${requiredBy}. Change date` : 'Pick a date')}
                >
                  <Text style={[styles.dateText, custom && styles.dateTextActive]}>
                    {custom ? new Date(`${requiredBy}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' }) : 'Pick a date'}
                  </Text>
                </Pressable>
              )
            })()}
          </View>
          <CommitmentDateModal
            visible={pickingDate}
            value={requiredBy ?? ''}
            title="Needed by"
            subtitle="The shop sees this date. Leave it empty if any day works."
            onConfirm={(iso) => {
              setRequiredBy(iso)
              setPickingDate(false)
            }}
            onClose={() => setPickingDate(false)}
          />
          <Text style={orderStyles.label}>Note for the shop</Text>
          <TextInput
            value={note}
            onChangeText={setNote}
            placeholder="Unloading point, timing… (optional)"
            placeholderTextColor={Colors.textTertiary}
            style={[orderStyles.input, styles.noteInput]}
            multiline
            maxLength={500}
            accessibilityLabel={tr("Note for the shop")}
          />
          {!!error && <Text style={orderStyles.error}>{error}</Text>}
        </ScrollView>
        <View style={[styles.reviewFoot, { paddingBottom: insets.bottom + Spacing.sm }]}>
          <Button label="Place order" icon="send" onPress={place} busy={busy} disabled={short > 0} />
        </View>
      </KeyboardAvoidingView>
    </Modal>
  )
}

const styles = themed(() =>
  StyleSheet.create({
    safe: { flex: 1, backgroundColor: Colors.background },
    flex: { flex: 1 },
    pad: { padding: Spacing.md },
    pressed: { opacity: 0.75 },
    loading: { marginTop: Spacing.xl },
    top: { paddingHorizontal: Spacing.md, gap: Spacing.xs },
    link: { ...Type.footnote, fontWeight: '700', color: Colors.primaryText },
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
      marginTop: Spacing.xs,
    },
    searchInput: { flex: 1, ...Type.callout, color: Colors.textPrimary, paddingVertical: Spacing.xs },
    tabs: { flexDirection: 'row', alignItems: 'center', gap: Spacing.xs, marginTop: Spacing.xs },
    tab: { paddingHorizontal: 14, minHeight: 34, justifyContent: 'center', borderRadius: Radius.full, backgroundColor: Colors.surface, borderWidth: 1, borderColor: Colors.border },
    tabActive: { backgroundColor: Colors.textPrimary, borderColor: Colors.textPrimary },
    tabText: { ...Type.footnote, fontWeight: '600', color: Colors.textSecondary },
    tabTextActive: { color: Colors.textInverse },
    shopChip: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      paddingHorizontal: 12,
      minHeight: 34,
      borderRadius: Radius.full,
      backgroundColor: Colors.primary,
      flexShrink: 1,
    },
    shopChipText: { ...Type.footnote, fontWeight: '600', color: Colors.onPrimary, flexShrink: 1 },
    categoryBar: { flexGrow: 0, marginTop: Spacing.xs },
    categories: { paddingHorizontal: Spacing.md, gap: Spacing.xs },
    category: { paddingHorizontal: 12, minHeight: 32, justifyContent: 'center', borderRadius: Radius.full, backgroundColor: Colors.fill },
    categoryActive: { backgroundColor: Colors.primary },
    categoryText: { ...Type.footnote, fontWeight: '600', color: Colors.textSecondary },
    categoryTextActive: { color: Colors.onPrimary },
    errorBox: { marginHorizontal: Spacing.md, marginTop: Spacing.sm, padding: Spacing.sm, borderRadius: Radius.md, backgroundColor: Colors.errorLight },
    list: { padding: Spacing.md, gap: Spacing.sm },
    listWithCart: { paddingBottom: 120 },
    empty: { alignItems: 'center', gap: Spacing.sm, paddingTop: Spacing.xxl, paddingHorizontal: Spacing.lg },
    emptyText: { ...Type.callout, color: Colors.textSecondary, textAlign: 'center' },
    emptyTitle: { ...Type.headline, color: Colors.textPrimary, textAlign: 'center' },
    emptyActions: { alignSelf: 'stretch', gap: Spacing.xs, marginTop: Spacing.xs },
    cardMuted: { backgroundColor: Colors.background },
    connectHint: { flexDirection: 'row', alignItems: 'center', gap: Spacing.xxs, marginTop: 2 },
    connectHintText: { ...Type.footnote, fontWeight: '600', color: Colors.primaryText },

    card: { backgroundColor: Colors.surface, borderRadius: Radius.lg, borderWidth: 1, borderColor: Colors.border, padding: Spacing.md, gap: 4 },
    cardTop: { flexDirection: 'row', alignItems: 'flex-start', gap: Spacing.sm },
    name: { ...Type.headline, color: Colors.textPrimary },
    price: { ...Type.headline, color: Colors.textPrimary, marginTop: 2 },
    shopRow: { flexDirection: 'row', alignItems: 'center', gap: 4 },
    shopName: { ...Type.subhead, fontWeight: '600', color: Colors.textPrimary, flexShrink: 1 },
    cardButtons: { flexDirection: 'row', justifyContent: 'flex-end', gap: Spacing.xs, marginTop: Spacing.xs },
    ghost: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 12, minHeight: 38, borderRadius: Radius.full, backgroundColor: Colors.primaryLight },
    ghostText: { ...Type.footnote, fontWeight: '700', color: Colors.primaryText },
    add: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 14, minHeight: 38, borderRadius: Radius.full, backgroundColor: Colors.primary },
    addDone: { backgroundColor: Colors.fill },
    addText: { ...Type.footnote, fontWeight: '700', color: Colors.onPrimary },
    addTextDone: { color: Colors.textSecondary },
    cardInCart: { borderColor: Colors.success, borderWidth: 1.5 },
    inCart: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 12, minHeight: 38, borderRadius: Radius.full, backgroundColor: Colors.successLight },
    inCartText: { ...Type.footnote, fontWeight: '700', color: Colors.successText },
    badges: { flexDirection: 'row', flexWrap: 'wrap', gap: 4, marginTop: 2 },
    badge: { paddingHorizontal: 8, paddingVertical: 2, borderRadius: Radius.full, backgroundColor: Colors.successLight },
    badgeText: { ...Type.caption1, fontWeight: '700', color: Colors.successText },
    terms: { ...Type.footnote, fontWeight: '600', color: Colors.textPrimary },

    cartBar: { position: 'absolute', left: 0, right: 0, bottom: 0, paddingHorizontal: Spacing.md, paddingTop: Spacing.sm, backgroundColor: Colors.background },
    cartButton: { flexDirection: 'row', alignItems: 'center', gap: Spacing.xs, backgroundColor: Colors.primary, borderRadius: Radius.lg, padding: Spacing.md },
    cartTitle: { ...Type.headline, color: Colors.onPrimary },
    cartShop: { ...Type.footnote, color: Colors.onPrimary, opacity: 0.85 },

    sheetWrap: { flex: 1, justifyContent: 'flex-end' },
    scrim: { ...StyleSheet.absoluteFill, backgroundColor: Colors.overlay },
    sheet: { backgroundColor: Colors.surfaceElevated, borderTopLeftRadius: Radius.xl, borderTopRightRadius: Radius.xl, padding: Spacing.md, gap: Spacing.xs, maxHeight: '80%' },
    sheetScroll: { marginTop: Spacing.xs },
    sheetTitle: { ...Type.title3, color: Colors.textPrimary },
    offer: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm, paddingVertical: Spacing.sm, borderBottomWidth: 1, borderBottomColor: Colors.separator },
    offerRight: { alignItems: 'flex-end', gap: 2 },

    reviewHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: Spacing.md },
    reviewBody: { paddingHorizontal: Spacing.md, paddingBottom: Spacing.xl, gap: Spacing.xs },
    line: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm, backgroundColor: Colors.surface, borderRadius: Radius.lg, borderWidth: 1, borderColor: Colors.border, padding: Spacing.sm },
    lineTotal: { ...Type.subhead, fontWeight: '700', color: Colors.textPrimary, marginTop: 2 },
    qtyBox: { alignItems: 'center', gap: 2 },
    qtyInput: { width: 76, minHeight: 42, borderWidth: 1, borderColor: Colors.border, borderRadius: Radius.md, textAlign: 'center', ...Type.headline, color: Colors.textPrimary, backgroundColor: Colors.background },
    sum: { backgroundColor: Colors.surface, borderRadius: Radius.lg, borderWidth: 1, borderColor: Colors.border, padding: Spacing.md, gap: 4, marginTop: Spacing.xs },
    sumRow: { flexDirection: 'row', justifyContent: 'space-between' },
    sumValue: { ...Type.subhead, color: Colors.textPrimary },
    warn: { ...Type.footnote, fontWeight: '600', color: Colors.warningText },
    dates: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.xs },
    dateChip: { paddingHorizontal: 14, minHeight: 36, justifyContent: 'center', borderRadius: Radius.full, backgroundColor: Colors.surface, borderWidth: 1, borderColor: Colors.border },
    dateChipActive: { backgroundColor: Colors.primary, borderColor: Colors.primary },
    dateText: { ...Type.footnote, fontWeight: '600', color: Colors.textSecondary },
    dateTextActive: { color: Colors.onPrimary },
    noteInput: { minHeight: 70, textAlignVertical: 'top', paddingTop: Spacing.sm },
    reviewFoot: { paddingHorizontal: Spacing.md, paddingTop: Spacing.sm, borderTopWidth: 1, borderTopColor: Colors.separator, backgroundColor: Colors.background },
  })
)
