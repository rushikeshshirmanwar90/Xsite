import { signalError, signalSuccess } from '@/components/auth/AuthUI'
import ProductForm, {
  formFromProduct,
  formToInput,
  serverFieldToForm,
  type ProductFormErrors,
  type ProductFormValues,
} from '@/components/vendor/ProductForm'
import QuantitySheet, { type QuantityMode } from '@/components/vendor/QuantitySheet'
import StockStatusChip from '@/components/vendor/StockStatusChip'
import VendorScreenHeader from '@/components/vendor/VendorScreenHeader'
import { Colors, Radius, Spacing, Type, themed } from '@/constants/theme'
import {
  deleteProduct,
  formatPrice,
  oneUnit,
  formatQty,
  getMovements,
  getProduct,
  updateProduct,
  uploadProductPhoto,
  type Movement,
  type Product,
} from '@/functions/vendorStock'
import { Ionicons } from '@expo/vector-icons'
import { Image } from 'expo-image'
import * as ImagePicker from 'expo-image-picker'
import { useLocalSearchParams, useRouter } from 'expo-router'
import React, { useCallback, useEffect, useState } from 'react'
import { Alert, Text, toast, tr, typedText } from '@/i18n/native';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'

type IoniconName = keyof typeof Ionicons.glyphMap

// One product (Xsite-Vendor-Plan.md step 12): stock with Add / Remove / Set count,
// photos, details and price, and the stock history.

const MAX_PHOTOS = 5

const MOVEMENT_LABEL: Record<Movement['type'], { label: string; icon: IoniconName }> = {
  inward: { label: 'Stock in', icon: 'arrow-down-circle-outline' },
  adjust: { label: 'Correction', icon: 'create-outline' },
  reserve: { label: 'Held for order', icon: 'lock-closed-outline' },
  release: { label: 'Order hold released', icon: 'lock-open-outline' },
  dispatch: { label: 'Dispatched', icon: 'car-outline' },
  return: { label: 'Returned', icon: 'return-down-back-outline' },
}

const formatWhen = (iso: string) =>
  new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })

const sameForm = (a: ProductFormValues, b: ProductFormValues) => JSON.stringify(a) === JSON.stringify(b)

export default function ProductDetail() {
  const router = useRouter()
  const { id } = useLocalSearchParams<{ id: string }>()

  const [product, setProduct] = useState<Product | null>(null)
  const [loadError, setLoadError] = useState('')
  const [refreshing, setRefreshing] = useState(false)

  const [saved, setSaved] = useState<ProductFormValues | null>(null)
  const [values, setValues] = useState<ProductFormValues | null>(null)
  const [errors, setErrors] = useState<ProductFormErrors>({})
  const [saving, setSaving] = useState(false)

  const [movements, setMovements] = useState<Movement[]>([])
  const [historyPage, setHistoryPage] = useState(1)
  const [historyMore, setHistoryMore] = useState(false)
  const [historyLoading, setHistoryLoading] = useState(false)

  const [sheetMode, setSheetMode] = useState<QuantityMode | null>(null)
  const [uploading, setUploading] = useState(false)

  const showProduct = (p: Product) => {
    setProduct(p)
    const form = formFromProduct(p)
    setSaved(form)
    setValues(form)
    setErrors({})
  }

  const loadHistory = useCallback(
    async (page = 1) => {
      if (!id) return
      setHistoryLoading(true)
      const result = await getMovements(id, page)
      setHistoryLoading(false)
      if (!result.success) return
      setMovements((prev) => (page === 1 ? result.data.movements : [...prev, ...result.data.movements]))
      setHistoryPage(page)
      setHistoryMore(result.data.hasMore)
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
    showProduct(result.data)
    loadHistory(1)
  }, [id, loadHistory])

  useEffect(() => {
    load()
  }, [load])

  const onRefresh = async () => {
    setRefreshing(true)
    try {
      await load()
    } finally {
      setRefreshing(false)
    }
  }

  const dirty = !!values && !!saved && !sameForm(values, saved)

  const save = async () => {
    if (!product || !values) return
    const checked = formToInput(values, { adding: false })
    if (!checked.ok) {
      setErrors(checked.errors)
      signalError(Object.values(checked.errors)[0] ?? 'Check the form')
      return
    }
    setSaving(true)
    try {
      const result = await updateProduct(product._id, checked.input)
      if (!result.success) {
        const field = serverFieldToForm(result.field)
        if (field) setErrors({ [field]: result.error })
        signalError(result.error)
        toast.error(result.error)
        return
      }
      showProduct(result.data)
      signalSuccess('Saved')
      toast.success('Saved')
    } finally {
      setSaving(false)
    }
  }

  // ─── Photos ───────────────────────────────────────────────────────────────

  const addPhoto = (source: 'camera' | 'library') => async () => {
    if (!product) return
    let picked: ImagePicker.ImagePickerResult
    if (source === 'camera') {
      const permission = await ImagePicker.requestCameraPermissionsAsync()
      if (!permission.granted) {
        Alert.alert('Camera access needed', 'Allow camera access in Settings to photograph your products.')
        return
      }
      picked = await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 0.7, exif: false })
    } else {
      // System photo picker: needs no media-library permission
      picked = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.7, exif: false })
    }
    if (picked.canceled || !picked.assets?.[0]) return

    setUploading(true)
    try {
      const result = await uploadProductPhoto(product._id, picked.assets[0].uri)
      if (!result.success) {
        toast.error(result.error)
        return
      }
      setProduct(result.data)
      toast.success('Photo added')
    } finally {
      setUploading(false)
    }
  }

  const choosePhotoSource = () =>
    Alert.alert('Add a photo', undefined, [
      { text: 'Take photo', onPress: addPhoto('camera') },
      { text: 'Choose from gallery', onPress: addPhoto('library') },
      { text: 'Cancel', style: 'cancel' },
    ])

  const removePhoto = (url: string) => {
    if (!product) return
    Alert.alert('Remove this photo?', undefined, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Remove',
        style: 'destructive',
        onPress: async () => {
          const result = await updateProduct(product._id, { images: product.images.filter((i) => i.url !== url).map((i) => i.url) })
          if (!result.success) {
            toast.error(result.error)
            return
          }
          setProduct(result.data)
        },
      },
    ])
  }

  // ─── Delete ───────────────────────────────────────────────────────────────

  const confirmDelete = () => {
    if (!product) return
    Alert.alert(
      'Remove this product?',
      `${product.name} will no longer show in your list or to builders. Its stock history is kept.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Remove',
          style: 'destructive',
          onPress: async () => {
            const result = await deleteProduct(product._id)
            if (!result.success) {
              Alert.alert("Couldn't remove it", result.error)
              return
            }
            toast.success(`${product.name} removed`)
            router.back()
          },
        },
      ]
    )
  }

  // ─── Render ───────────────────────────────────────────────────────────────

  if (!product || !values) {
    return (
      <SafeAreaView style={styles.safe} edges={['top', 'left', 'right']}>
        <VendorScreenHeader title="Product" />
        <View style={styles.center}>
          {loadError ? (
            <>
              <Text style={styles.muted}>{loadError}</Text>
              <Pressable onPress={load} style={styles.retry} accessibilityRole="button">
                <Text style={styles.retryText}>Try again</Text>
              </Pressable>
            </>
          ) : (
            <ActivityIndicator color={Colors.primary} />
          )}
        </View>
      </SafeAreaView>
    )
  }

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'left', 'right', 'bottom']}>
      <VendorScreenHeader
        title={typedText(product.name)}
        right={
          <Pressable onPress={confirmDelete} hitSlop={8} accessibilityRole="button" accessibilityLabel={tr("Remove product")} style={styles.headerIcon}>
            <Ionicons name="trash-outline" size={22} color={Colors.errorText} />
          </Pressable>
        }
      />
      <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView
          contentContainerStyle={styles.content}
          keyboardShouldPersistTaps="handled"
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={Colors.primary} colors={[Colors.primary]} />}
        >
          {/* Stock */}
          <View style={styles.card}>
            <View style={styles.stockTop}>
              <View style={styles.flex}>
                <Text style={styles.caption}>Available to sell</Text>
                <Text style={styles.bigQty}>
                  {formatQty(product.qtyFree)} <Text style={styles.bigUnit}>{product.unit}</Text>
                </Text>
              </View>
              <StockStatusChip status={product.status} />
            </View>
            <Text style={styles.muted}>
              In the shop: {formatQty(product.qtyOnHand)} {product.unit}
              {product.qtyReserved > 0 ? ` · Held for orders: ${formatQty(product.qtyReserved)}` : ''}
              {product.reorderLevel > 0 ? ` · Alert at ${formatQty(product.reorderLevel)}` : ''}
            </Text>
            <View style={styles.stockButtons}>
              {(
                [
                  { mode: 'add', label: 'Add stock', icon: 'add' },
                  { mode: 'remove', label: 'Remove', icon: 'remove' },
                  { mode: 'count', label: 'Set count', icon: 'calculator-outline' },
                ] as { mode: QuantityMode; label: string; icon: IoniconName }[]
              ).map((b) => (
                <Pressable
                  key={b.mode}
                  onPress={() => setSheetMode(b.mode)}
                  style={({ pressed }) => [styles.stockBtn, b.mode === 'add' && styles.stockBtnPrimary, pressed && styles.pressed]}
                  accessibilityRole="button"
                >
                  <Ionicons name={b.icon} size={18} color={b.mode === 'add' ? Colors.onPrimary : Colors.primaryText} />
                  <Text style={[styles.stockBtnText, b.mode === 'add' && styles.stockBtnTextPrimary]}>{b.label}</Text>
                </Pressable>
              ))}
            </View>
          </View>

          {/* Photos */}
          <Text style={styles.heading}>Photos</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.photos}>
            {product.images.map((img) => (
              <Pressable key={img.url} onLongPress={() => removePhoto(img.url)} accessibilityLabel={tr("Product photo. Long press to remove")}>
                <Image source={{ uri: img.url }} style={styles.photo} contentFit="cover" />
                <Pressable onPress={() => removePhoto(img.url)} style={styles.photoRemove} hitSlop={6} accessibilityRole="button" accessibilityLabel={tr("Remove photo")}>
                  <Ionicons name="close" size={14} color={Colors.onPrimary} />
                </Pressable>
              </Pressable>
            ))}
            {product.images.length < MAX_PHOTOS && (
              <Pressable
                onPress={choosePhotoSource}
                disabled={uploading}
                style={({ pressed }) => [styles.photo, styles.photoAdd, pressed && styles.pressed]}
                accessibilityRole="button"
                accessibilityLabel={tr("Add a photo")}
              >
                {uploading ? <ActivityIndicator color={Colors.primary} /> : <Ionicons name="camera-outline" size={26} color={Colors.primaryText} />}
              </Pressable>
            )}
          </ScrollView>

          {/* Details */}
          <Text style={styles.heading}>Details and price</Text>
          {product.price.amount === null && (
            <View style={styles.warn}>
              <Ionicons name="pricetag-outline" size={16} color={Colors.warningText} />
              <Text style={styles.warnText}>Builders can&apos;t order this until you set a price.</Text>
            </View>
          )}
          <View style={styles.card}>
            <ProductForm
              values={values}
              errors={errors}
              adding={false}
              onChange={(patch) => {
                setValues((v) => (v ? { ...v, ...patch } : v))
                setErrors((e) => {
                  const next = { ...e }
                  for (const k of Object.keys(patch)) delete next[k as keyof ProductFormErrors]
                  return next
                })
              }}
            />
            {product.price.amount !== null && (
              <Text style={styles.priceNote}>
                Builders see {formatPrice(product.price.amount)} per {product.unit}
                {product.price.inclGst ? ' incl.' : ' + '} {product.price.gstRate}% GST
              </Text>
            )}
          </View>

          {/* History */}
          <Text style={styles.heading}>Stock history</Text>
          <View style={styles.card}>
            {movements.length === 0 && !historyLoading && <Text style={styles.muted}>No stock changes yet.</Text>}
            {movements.map((m, i) => {
              const meta = MOVEMENT_LABEL[m.type]
              const sign = m.qty > 0 ? '+' : '−'
              return (
                <View key={m._id} style={[styles.move, i > 0 && styles.moveDivider]}>
                  <Ionicons name={meta.icon} size={20} color={Colors.textSecondary} />
                  <View style={styles.flex}>
                    <Text style={styles.moveTitle}>{meta.label}</Text>
                    <Text style={styles.moveSub} numberOfLines={2}>
                      {formatWhen(m.at)}
                      {typeof m.unitCost === 'number' ? ` · bought at ${formatPrice(m.unitCost)}/${oneUnit(product.unit)}` : ''}
                      {m.note ? ` · ${m.note}` : ''}
                    </Text>
                  </View>
                  <View style={styles.moveRight}>
                    <Text style={[styles.moveQty, m.qty > 0 ? styles.moveIn : styles.moveOut]}>
                      {sign}
                      {formatQty(Math.abs(m.qty))}
                    </Text>
                    <Text style={styles.moveSub}>→ {formatQty(m.balanceAfter)}</Text>
                  </View>
                </View>
              )
            })}
            {historyLoading && <ActivityIndicator style={styles.historyLoader} color={Colors.primary} />}
            {historyMore && !historyLoading && (
              <Pressable onPress={() => loadHistory(historyPage + 1)} style={styles.more} accessibilityRole="button">
                <Text style={styles.retryText}>Show older</Text>
              </Pressable>
            )}
          </View>
        </ScrollView>

        {dirty && (
          <View style={styles.footer}>
            <Pressable
              onPress={() => {
                if (saved) setValues(saved)
                setErrors({})
              }}
              style={({ pressed }) => [styles.discard, pressed && styles.pressed]}
              accessibilityRole="button"
            >
              <Text style={styles.discardText}>Discard</Text>
            </Pressable>
            <Pressable
              onPress={save}
              disabled={saving}
              style={({ pressed }) => [styles.save, pressed && styles.savePressed, saving && styles.saving]}
              accessibilityRole="button"
              accessibilityLabel={tr("Save changes")}
            >
              {saving ? <ActivityIndicator color={Colors.onPrimary} /> : <Text style={styles.saveText}>Save changes</Text>}
            </Pressable>
          </View>
        )}
      </KeyboardAvoidingView>

      <QuantitySheet
        product={sheetMode ? product : null}
        initialMode={sheetMode ?? 'add'}
        onClose={() => setSheetMode(null)}
        onSaved={(p) => {
          setSheetMode(null)
          setProduct(p)
          loadHistory(1)
        }}
      />
    </SafeAreaView>
  )
}

const styles = themed(() =>
  StyleSheet.create({
    safe: { flex: 1, backgroundColor: Colors.background },
    flex: { flex: 1 },
    pressed: { opacity: 0.75 },
    center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: Spacing.sm, padding: Spacing.lg },
    content: { padding: Spacing.md, paddingBottom: Spacing.xl },
    headerIcon: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
    card: { backgroundColor: Colors.surface, borderRadius: Radius.xl, borderWidth: 1, borderColor: Colors.border, padding: Spacing.md },
    caption: { ...Type.footnote, fontWeight: '600', color: Colors.textSecondary },
    muted: { ...Type.subhead, color: Colors.textSecondary },
    heading: {
      ...Type.footnote,
      fontWeight: '700',
      color: Colors.textSecondary,
      textTransform: 'uppercase',
      letterSpacing: 0.5,
      marginTop: Spacing.lg - 4,
      marginBottom: Spacing.xs + 2,
      marginLeft: Spacing.xxs,
    },

    stockTop: { flexDirection: 'row', alignItems: 'flex-start', gap: Spacing.sm, marginBottom: Spacing.xs },
    bigQty: { ...Type.largeTitle, color: Colors.textPrimary },
    bigUnit: { ...Type.title3, color: Colors.textSecondary },
    stockButtons: { flexDirection: 'row', gap: Spacing.xs, marginTop: Spacing.md },
    stockBtn: {
      flex: 1,
      minHeight: 46,
      borderRadius: Radius.md,
      backgroundColor: Colors.primaryLight,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 4,
    },
    stockBtnPrimary: { backgroundColor: Colors.primary },
    stockBtnText: { ...Type.subhead, fontWeight: '700', color: Colors.primaryText },
    stockBtnTextPrimary: { color: Colors.onPrimary },

    photos: { gap: Spacing.xs },
    photo: { width: 92, height: 92, borderRadius: Radius.md, backgroundColor: Colors.fill },
    photoAdd: { alignItems: 'center', justifyContent: 'center', borderWidth: 1.5, borderStyle: 'dashed', borderColor: Colors.primaryBorder, backgroundColor: Colors.primaryLight },
    photoRemove: {
      position: 'absolute',
      top: 4,
      right: 4,
      width: 22,
      height: 22,
      borderRadius: 11,
      backgroundColor: 'rgba(0,0,0,0.55)',
      alignItems: 'center',
      justifyContent: 'center',
    },

    warn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Spacing.xs,
      backgroundColor: Colors.warningLight,
      borderColor: Colors.warningBorder,
      borderWidth: 1,
      borderRadius: Radius.md,
      padding: Spacing.sm,
      marginBottom: Spacing.sm,
    },
    warnText: { ...Type.footnote, fontWeight: '600', color: Colors.warningText, flex: 1 },
    priceNote: { ...Type.footnote, color: Colors.textSecondary, marginTop: Spacing.md },

    move: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm, paddingVertical: Spacing.sm },
    moveDivider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: Colors.separator },
    moveTitle: { ...Type.subhead, fontWeight: '600', color: Colors.textPrimary },
    moveSub: { ...Type.caption1, color: Colors.textSecondary, marginTop: 1 },
    moveRight: { alignItems: 'flex-end' },
    moveQty: { ...Type.callout, fontWeight: '700' },
    moveIn: { color: Colors.successText },
    moveOut: { color: Colors.errorText },
    historyLoader: { marginVertical: Spacing.sm },
    more: { alignSelf: 'center', marginTop: Spacing.sm, paddingHorizontal: Spacing.md, minHeight: 36, justifyContent: 'center' },
    retry: { paddingHorizontal: Spacing.md, minHeight: 40, justifyContent: 'center', borderRadius: Radius.full, backgroundColor: Colors.primaryLight },
    retryText: { ...Type.subhead, fontWeight: '700', color: Colors.primaryText },

    footer: {
      flexDirection: 'row',
      gap: Spacing.sm,
      padding: Spacing.md,
      paddingTop: Spacing.sm,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: Colors.separator,
      backgroundColor: Colors.background,
    },
    discard: { minHeight: 52, paddingHorizontal: Spacing.md, borderRadius: Radius.lg, backgroundColor: Colors.fill, alignItems: 'center', justifyContent: 'center' },
    discardText: { ...Type.headline, color: Colors.textPrimary },
    save: { flex: 1, minHeight: 52, borderRadius: Radius.lg, backgroundColor: Colors.primary, alignItems: 'center', justifyContent: 'center' },
    savePressed: { backgroundColor: Colors.primaryDark },
    saving: { opacity: 0.7 },
    saveText: { ...Type.headline, color: Colors.onPrimary },
  })
)
