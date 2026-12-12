import { signalError, signalSuccess } from '@/components/auth/AuthUI'
import PhotoViewer from '@/components/customer/PhotoViewer'
import { StatusChip } from '@/components/vendor/ProductRow'
import StockChangeSheet, { type StockMode } from '@/components/vendor/StockChangeSheet'
import { Colors, Radius, Spacing, Type, themed } from '@/constants/theme'
import { GST_RATES } from '@/constants/vendor'
import {
  addProductImage,
  formatQty,
  formatRupees,
  getMovements,
  getProduct,
  removeProduct,
  removeProductImage,
  unitLabel,
  updateProduct,
  type Movement,
  type VendorProductRow,
} from '@/functions/vendorStock'
import { Ionicons } from '@expo/vector-icons'
import { Image } from 'expo-image'
import * as ImagePicker from 'expo-image-picker'
import { useLocalSearchParams, useRouter } from 'expo-router'
import React, { useCallback, useEffect, useState } from 'react'
import {
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { toast } from 'sonner-native'

// One vendor product (Xsite-Vendor-Plan.md step 12): stock with add / reduce,
// price and GST, low-stock level, photos, stock history, remove.

const MAX_PHOTOS = 6
const HISTORY_PAGE = 20

const rupeesText = (paise: number | null) => (paise === null ? '' : String(paise / 100))

export default function VendorProductScreen() {
  const router = useRouter()
  const { id } = useLocalSearchParams<{ id: string }>()

  const [product, setProduct] = useState<VendorProductRow | null>(null)
  const [loadError, setLoadError] = useState('')
  const [refreshing, setRefreshing] = useState(false)
  const [sheetMode, setSheetMode] = useState<StockMode | null>(null)

  // Price form
  const [priceText, setPriceText] = useState('')
  const [inclGst, setInclGst] = useState(false)
  const [gstRate, setGstRate] = useState(18)
  const [reorderText, setReorderText] = useState('')
  const [formError, setFormError] = useState<{ field?: string; message: string } | null>(null)
  const [saving, setSaving] = useState(false)

  const [history, setHistory] = useState<Movement[]>([])
  const [historyTotal, setHistoryTotal] = useState(0)
  const [historyLoading, setHistoryLoading] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [viewer, setViewer] = useState<number | null>(null)

  const fillForm = (p: VendorProductRow) => {
    setPriceText(rupeesText(p.price.amount))
    setInclGst(p.price.inclGst)
    setGstRate(p.price.gstRate)
    setReorderText(formatQty(p.reorderLevel).replace(/,/g, ''))
  }

  const loadHistory = useCallback(
    async (page = 1) => {
      if (!id) return
      setHistoryLoading(true)
      const result = await getMovements({ productId: id, page, limit: HISTORY_PAGE })
      setHistoryLoading(false)
      if (!result.success) return
      setHistoryTotal(result.data.total)
      setHistory((prev) => (page === 1 ? result.data.movements : [...prev, ...result.data.movements]))
    },
    [id]
  )

  const load = useCallback(async () => {
    if (!id) return
    const result = await getProduct(id)
    if (!result.success) {
      setLoadError(result.error)
      return
    }
    setLoadError('')
    setProduct(result.data)
    fillForm(result.data)
  }, [id])

  useEffect(() => {
    const t = setTimeout(() => {
      load()
      loadHistory(1)
    }, 0)
    return () => clearTimeout(t)
  }, [load, loadHistory])

  const onRefresh = async () => {
    setRefreshing(true)
    await Promise.all([load(), loadHistory(1)])
    setRefreshing(false)
  }

  if (!product) {
    return (
      <SafeAreaView style={styles.safe}>
        <TopBar title="" onBack={() => router.back()} />
        <View style={styles.center}>
          {loadError ? (
            <>
              <Text style={styles.muted}>{loadError}</Text>
              <Pressable onPress={load} accessibilityRole="button" hitSlop={8}>
                <Text style={styles.link}>Try again</Text>
              </Pressable>
            </>
          ) : (
            <ActivityIndicator color={Colors.primary} />
          )}
        </View>
      </SafeAreaView>
    )
  }

  const unit = product.unit

  const savePrice = async () => {
    const amount = priceText.trim() === '' ? null : Math.round(Number(priceText.replace(/,/g, '')) * 100)
    if (amount !== null && (!Number.isFinite(amount) || amount < 0)) {
      setFormError({ field: 'price', message: 'Enter the price in rupees, like 410 or 410.50.' })
      return
    }
    const reorder = Number(reorderText.replace(/,/g, '') || '0')
    if (!Number.isFinite(reorder) || reorder < 0) {
      setFormError({ field: 'reorderLevel', message: 'Enter the low-stock level (0 or more).' })
      return
    }
    setSaving(true)
    setFormError(null)
    const result = await updateProduct(product._id, { price: { amount, gstRate, inclGst }, reorderLevel: reorder })
    setSaving(false)
    if (!result.success) {
      setFormError({ field: result.field, message: result.error })
      signalError(result.error)
      return
    }
    setProduct(result.data)
    fillForm(result.data)
    signalSuccess('Saved')
    toast.success('Price and low-stock level saved')
  }

  const formDirty =
    priceText !== rupeesText(product.price.amount) ||
    inclGst !== product.price.inclGst ||
    gstRate !== product.price.gstRate ||
    reorderText !== formatQty(product.reorderLevel).replace(/,/g, '')

  const addPhoto = async (from: 'camera' | 'library') => {
    if (product.images.length >= MAX_PHOTOS) {
      toast.info(`A product can have up to ${MAX_PHOTOS} photos.`)
      return
    }
    if (from === 'camera') {
      const perm = await ImagePicker.requestCameraPermissionsAsync()
      if (!perm.granted) {
        toast.error('Camera access is needed to take a photo. You can turn it on in Settings.')
        return
      }
    }
    const picked =
      from === 'camera'
        ? await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 0.85, exif: false })
        : await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.85, exif: false })
    if (picked.canceled || !picked.assets?.length) return
    setUploading(true)
    const result = await addProductImage(product._id, picked.assets[0].uri, picked.assets[0].width)
    setUploading(false)
    if (!result.success) {
      toast.error(result.error)
      return
    }
    setProduct(result.data)
  }

  const removePhoto = (url: string) => {
    Alert.alert('Remove this photo?', undefined, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Remove',
        style: 'destructive',
        onPress: async () => {
          const result = await removeProductImage(product._id, url)
          if (result.success) setProduct(result.data)
          else toast.error(result.error)
        },
      },
    ])
  }

  const confirmRemove = () => {
    Alert.alert(
      'Remove from your products?',
      `${product.name} will no longer show to builders. Its stock history is kept, and you can add it back from the catalogue.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Remove',
          style: 'destructive',
          onPress: async () => {
            const result = await removeProduct(product._id)
            if (!result.success) {
              toast.error(result.error)
              return
            }
            toast.success(`${product.name} removed`)
            router.back()
          },
        },
      ]
    )
  }

  const details = [product.brand, product.grade, product.size].filter(Boolean).join(' · ')

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'left', 'right', 'bottom']}>
      <TopBar title={product.name} onBack={() => router.back()} />
      <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView
          contentContainerStyle={styles.content}
          keyboardShouldPersistTaps="handled"
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={Colors.primary} colors={[Colors.primary]} />}
        >
          {/* What it is */}
          <Text style={styles.name} accessibilityRole="header">
            {product.name}
          </Text>
          {!!details && <Text style={styles.meta}>{details}</Text>}
          <Text style={styles.meta}>
            {product.category}
            {product.subcategory ? ` › ${product.subcategory}` : ''}
          </Text>

          {/* Stock */}
          <View style={[styles.card, styles.stockCard]}>
            <View style={styles.stockTop}>
              <View>
                <Text style={styles.cardLabel}>In stock</Text>
                <Text style={styles.stockQty}>
                  {formatQty(product.qtyOnHand)} <Text style={styles.stockUnit}>{unitLabel(unit, product.qtyOnHand)}</Text>
                </Text>
              </View>
              <StatusChip status={product.status} />
            </View>
            <View style={styles.stockFacts}>
              <Fact label="Reserved for orders" value={`${formatQty(product.qtyReserved)} ${unit}`} />
              <Fact label="Free to sell" value={`${formatQty(product.freeQty)} ${unit}`} />
              <Fact label="Low below" value={`${formatQty(product.reorderLevel)} ${unit}`} />
            </View>
            <View style={styles.stockButtons}>
              {(
                [
                  { mode: 'in', icon: 'add', label: 'Add stock' },
                  { mode: 'out', icon: 'remove', label: 'Reduce stock' },
                ] as const
              ).map((b) => (
                <Pressable
                  key={b.mode}
                  onPress={() => setSheetMode(b.mode)}
                  style={({ pressed }) => [styles.stockButton, b.mode === 'in' && styles.stockButtonPrimary, pressed && styles.pressed]}
                  accessibilityRole="button"
                >
                  <Ionicons name={b.icon} size={18} color={b.mode === 'in' ? Colors.onPrimary : Colors.primaryText} />
                  <Text style={[styles.stockButtonText, b.mode === 'in' && styles.stockButtonTextPrimary]}>{b.label}</Text>
                </Pressable>
              ))}
            </View>
          </View>

          {/* Price */}
          <Text style={styles.section} accessibilityRole="header">Price</Text>
          <View style={[styles.card, styles.padded]}>
            <Text style={styles.cardLabel}>Price per {unitLabel(unit, 1)} (₹)</Text>
            <View style={[styles.inputBox, formError?.field?.startsWith('price') && styles.inputBoxError]}>
              <Text style={styles.rupee}>₹</Text>
              <TextInput
                value={priceText}
                onChangeText={(t) => {
                  setPriceText(t.replace(/[^\d.]/g, ''))
                  setFormError(null)
                }}
                keyboardType="decimal-pad"
                placeholder="Not set yet"
                placeholderTextColor={Colors.textTertiary}
                style={styles.input}
                accessibilityLabel={`Price per ${unitLabel(unit, 1)} in rupees`}
              />
            </View>
            <View style={styles.toggleRow}>
              {([false, true] as const).map((v) => (
                <Pressable
                  key={String(v)}
                  onPress={() => setInclGst(v)}
                  style={[styles.toggle, inclGst === v && styles.toggleSelected]}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: inclGst === v }}
                >
                  <Text style={[styles.toggleText, inclGst === v && styles.toggleTextSelected]}>{v ? 'GST included' : 'Plus GST'}</Text>
                </Pressable>
              ))}
            </View>

            <Text style={[styles.cardLabel, styles.gap]}>GST rate</Text>
            <View style={styles.chips}>
              {GST_RATES.map((r) => (
                <Pressable
                  key={r}
                  onPress={() => setGstRate(r)}
                  style={[styles.chip, gstRate === r && styles.chipSelected]}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: gstRate === r }}
                >
                  <Text style={[styles.chipText, gstRate === r && styles.chipTextSelected]}>{r}%</Text>
                </Pressable>
              ))}
            </View>
            {!!priceText && Number(priceText) > 0 && (
              <Text style={styles.hint}>
                Builders pay{' '}
                {formatRupees(inclGst ? Math.round(Number(priceText) * 100) : Math.round(Number(priceText) * 100 * (1 + gstRate / 100)))} per{' '}
                {unitLabel(unit, 1)} including GST
              </Text>
            )}

            <Text style={[styles.cardLabel, styles.gap]}>Show as Low when stock is at or below</Text>
            <View style={[styles.inputBox, formError?.field === 'reorderLevel' && styles.inputBoxError]}>
              <TextInput
                value={reorderText}
                onChangeText={(t) => {
                  setReorderText(t.replace(/[^\d.]/g, ''))
                  setFormError(null)
                }}
                keyboardType="decimal-pad"
                style={styles.input}
                accessibilityLabel="Low-stock level"
              />
              <Text style={styles.rupee}>{unit}</Text>
            </View>

            {!!formError && <Text style={styles.error}>{formError.message}</Text>}
            <Pressable
              onPress={savePrice}
              disabled={saving || !formDirty}
              style={({ pressed }) => [styles.saveButton, (!formDirty || saving) && styles.disabled, pressed && styles.pressed]}
              accessibilityRole="button"
              accessibilityState={{ disabled: saving || !formDirty, busy: saving }}
            >
              {saving && <ActivityIndicator color={Colors.onPrimary} />}
              <Text style={styles.saveButtonText}>{saving ? 'Saving…' : 'Save'}</Text>
            </Pressable>
          </View>

          {/* Photos */}
          <Text style={styles.section} accessibilityRole="header">Photos</Text>
          <View style={styles.photos}>
            {product.images.map((img, i) => (
              <Pressable
                key={img.url}
                onPress={() => setViewer(i)}
                onLongPress={() => removePhoto(img.url)}
                accessibilityRole="imagebutton"
                accessibilityLabel={`Photo ${i + 1}. Long press to remove`}
              >
                <Image source={{ uri: img.url }} style={styles.photo} contentFit="cover" />
              </Pressable>
            ))}
            {product.images.length < MAX_PHOTOS && (
              <Pressable
                onPress={() =>
                  Alert.alert('Add a photo', undefined, [
                    { text: 'Take photo', onPress: () => addPhoto('camera') },
                    { text: 'Choose from gallery', onPress: () => addPhoto('library') },
                    { text: 'Cancel', style: 'cancel' },
                  ])
                }
                disabled={uploading}
                style={({ pressed }) => [styles.photo, styles.addPhoto, pressed && styles.pressed]}
                accessibilityRole="button"
                accessibilityLabel="Add a photo"
              >
                {uploading ? <ActivityIndicator color={Colors.primary} /> : <Ionicons name="camera-outline" size={24} color={Colors.primaryText} />}
              </Pressable>
            )}
          </View>
          {product.images.length > 0 && <Text style={styles.hint}>Long-press a photo to remove it.</Text>}

          {/* History */}
          <Text style={styles.section} accessibilityRole="header">Stock history</Text>
          <View style={styles.card}>
            {history.length === 0 ? (
              <Text style={[styles.muted, styles.padded]}>{historyLoading ? 'Loading…' : 'No stock changes yet.'}</Text>
            ) : (
              history.map((m, i) => (
                <View key={m._id} style={[styles.historyRow, i < history.length - 1 && styles.historyDivider]}>
                  <View style={styles.historyText}>
                    <Text style={styles.historyLabel}>{m.label}</Text>
                    <Text style={styles.historyMeta} numberOfLines={2}>
                      {m.at ? new Date(m.at).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : ''}
                      {m.note ? ` · ${m.note}` : ''}
                    </Text>
                  </View>
                  <View style={styles.historyRight}>
                    {m.onHandChange !== 0 && (
                      <Text style={[styles.historyChange, { color: m.onHandChange > 0 ? Colors.successText : Colors.errorText }]}>
                        {m.onHandChange > 0 ? '+' : '−'}
                        {formatQty(Math.abs(m.onHandChange))}
                      </Text>
                    )}
                    <Text style={styles.historyMeta}>
                      {formatQty(m.balanceAfter)} {unit}
                    </Text>
                  </View>
                </View>
              ))
            )}
            {history.length < historyTotal && (
              <Pressable onPress={() => loadHistory(Math.floor(history.length / HISTORY_PAGE) + 1)} style={styles.moreButton} accessibilityRole="button">
                <Text style={styles.link}>{historyLoading ? 'Loading…' : 'Show more'}</Text>
              </Pressable>
            )}
          </View>

          <Pressable onPress={confirmRemove} style={({ pressed }) => [styles.removeButton, pressed && styles.pressed]} accessibilityRole="button">
            <Ionicons name="trash-outline" size={18} color={Colors.errorText} />
            <Text style={styles.removeText}>Remove from my products</Text>
          </Pressable>
        </ScrollView>
      </KeyboardAvoidingView>

      <StockChangeSheet
        visible={sheetMode !== null}
        product={product}
        mode={sheetMode ?? 'in'}
        onClose={() => setSheetMode(null)}
        onDone={(updated, message) => {
          setSheetMode(null)
          setProduct(updated)
          if (message) toast.success(message)
          loadHistory(1)
        }}
      />
      {product.images.length > 0 && (
        <PhotoViewer images={product.images.map((i) => ({ url: i.url }))} startIndex={viewer ?? 0} visible={viewer !== null} onClose={() => setViewer(null)} />
      )}
    </SafeAreaView>
  )
}

function TopBar({ title, onBack }: { title: string; onBack: () => void }) {
  return (
    <View style={styles.topBar}>
      <Pressable onPress={onBack} hitSlop={8} style={styles.backButton} accessibilityRole="button" accessibilityLabel="Back">
        <Ionicons name="chevron-back" size={24} color={Colors.textPrimary} />
      </Pressable>
      <Text style={styles.topTitle} numberOfLines={1}>
        {title}
      </Text>
    </View>
  )
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.fact}>
      <Text style={styles.factLabel}>{label}</Text>
      <Text style={styles.factValue}>{value}</Text>
    </View>
  )
}

const styles = themed(() =>
  StyleSheet.create({
    safe: { flex: 1, backgroundColor: Colors.background },
    flex: { flex: 1 },
    center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: Spacing.sm },
    topBar: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: Spacing.xs, minHeight: 48 },
    backButton: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
    topTitle: { ...Type.headline, color: Colors.textPrimary, flex: 1 },
    content: { padding: Spacing.md, paddingTop: Spacing.xs, paddingBottom: Spacing.xl },
    pressed: { opacity: 0.75 },
    disabled: { opacity: 0.5 },
    name: { ...Type.title2, color: Colors.textPrimary },
    meta: { ...Type.subhead, color: Colors.textSecondary, marginTop: 2 },
    section: {
      ...Type.footnote,
      fontWeight: '700',
      color: Colors.textSecondary,
      textTransform: 'uppercase',
      letterSpacing: 0.5,
      marginTop: Spacing.lg,
      marginBottom: Spacing.xs + 2,
      marginLeft: Spacing.xxs,
    },
    card: { backgroundColor: Colors.surface, borderRadius: Radius.xl, borderWidth: 1, borderColor: Colors.border },
    padded: { padding: Spacing.md },
    stockCard: { padding: Spacing.md, marginTop: Spacing.md, gap: Spacing.md },
    stockTop: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between' },
    cardLabel: { ...Type.footnote, fontWeight: '600', color: Colors.textSecondary, marginBottom: 6 },
    stockQty: { ...Type.largeTitle, color: Colors.textPrimary, fontVariant: ['tabular-nums'] },
    stockUnit: { ...Type.callout, fontWeight: '400', color: Colors.textSecondary },
    stockFacts: { flexDirection: 'row', gap: Spacing.sm },
    fact: { flex: 1, padding: Spacing.sm, borderRadius: Radius.md, backgroundColor: Colors.fill },
    factLabel: { ...Type.caption1, color: Colors.textSecondary },
    factValue: { ...Type.subhead, fontWeight: '600', color: Colors.textPrimary, marginTop: 2, fontVariant: ['tabular-nums'] },
    stockButtons: { flexDirection: 'row', gap: Spacing.xs },
    stockButton: {
      flex: 1,
      minHeight: 48,
      flexDirection: 'row',
      gap: 4,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: Radius.lg,
      borderWidth: 1,
      borderColor: Colors.primaryBorder,
      backgroundColor: Colors.primaryLight,
    },
    stockButtonPrimary: { backgroundColor: Colors.primary, borderColor: Colors.primary },
    stockButtonText: { ...Type.subhead, fontWeight: '700', color: Colors.primaryText },
    stockButtonTextPrimary: { color: Colors.onPrimary },
    inputBox: {
      flexDirection: 'row',
      alignItems: 'center',
      minHeight: 50,
      paddingHorizontal: Spacing.md,
      borderRadius: Radius.md,
      borderWidth: 1,
      borderColor: Colors.fillStrong,
      backgroundColor: Colors.surface,
      gap: 6,
    },
    inputBoxError: { borderColor: Colors.errorText },
    input: { flex: 1, ...Type.body, color: Colors.textPrimary, paddingVertical: 8, fontVariant: ['tabular-nums'] },
    rupee: { ...Type.callout, color: Colors.textSecondary },
    toggleRow: { flexDirection: 'row', gap: 6, marginTop: Spacing.sm },
    toggle: { flex: 1, minHeight: 38, alignItems: 'center', justifyContent: 'center', borderRadius: Radius.md, borderWidth: 1, borderColor: Colors.fillStrong },
    toggleSelected: { backgroundColor: Colors.primaryLight, borderColor: Colors.primaryBorder },
    toggleText: { ...Type.footnote, fontWeight: '600', color: Colors.textPrimary },
    toggleTextSelected: { color: Colors.primaryText },
    gap: { marginTop: Spacing.md },
    chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
    chip: { minWidth: 56, minHeight: 38, alignItems: 'center', justifyContent: 'center', borderRadius: Radius.full, borderWidth: 1, borderColor: Colors.fillStrong },
    chipSelected: { backgroundColor: Colors.primary, borderColor: Colors.primary },
    chipText: { ...Type.subhead, fontWeight: '600', color: Colors.textPrimary },
    chipTextSelected: { color: Colors.onPrimary },
    hint: { ...Type.footnote, color: Colors.textSecondary, marginTop: Spacing.xs },
    error: { ...Type.footnote, color: Colors.errorText, marginTop: Spacing.sm },
    saveButton: {
      flexDirection: 'row',
      gap: Spacing.xs,
      alignItems: 'center',
      justifyContent: 'center',
      minHeight: 48,
      marginTop: Spacing.md,
      borderRadius: Radius.lg,
      backgroundColor: Colors.primary,
    },
    saveButtonText: { ...Type.headline, color: Colors.onPrimary },
    photos: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.xs },
    photo: { width: 96, height: 96, borderRadius: Radius.md, backgroundColor: Colors.fill },
    addPhoto: { alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderStyle: 'dashed', borderColor: Colors.primaryBorder, backgroundColor: Colors.primaryLight },
    historyRow: { flexDirection: 'row', gap: Spacing.sm, padding: Spacing.md },
    historyDivider: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: Colors.separator },
    historyText: { flex: 1, minWidth: 0 },
    historyLabel: { ...Type.subhead, fontWeight: '600', color: Colors.textPrimary },
    historyMeta: { ...Type.footnote, color: Colors.textSecondary, fontVariant: ['tabular-nums'] },
    historyRight: { alignItems: 'flex-end' },
    historyChange: { ...Type.subhead, fontWeight: '700', fontVariant: ['tabular-nums'] },
    moreButton: { minHeight: 44, alignItems: 'center', justifyContent: 'center' },
    link: { ...Type.subhead, fontWeight: '700', color: Colors.primaryText },
    muted: { ...Type.subhead, color: Colors.textSecondary, textAlign: 'center' },
    removeButton: { flexDirection: 'row', gap: Spacing.xs, alignItems: 'center', justifyContent: 'center', minHeight: 48, marginTop: Spacing.xl },
    removeText: { ...Type.callout, fontWeight: '600', color: Colors.errorText },
  })
)
