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
import { Colors, Radius, Spacing, Type, themed } from '@/constants/theme'
import { vendorProductHref } from '@/constants/vendorRoutes'
import { createProduct, searchMasterItems, type MasterItem } from '@/functions/vendorStock'
import { Ionicons } from '@expo/vector-icons'
import { useLocalSearchParams, useRouter } from 'expo-router'
import React, { useEffect, useRef, useState } from 'react'
import {
  ActivityIndicator,
  FlatList,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { toast } from 'sonner-native'

// "Add product" (Xsite-Vendor-Plan.md step 12). First pick from the materials
// master list (so names, units and search words match what builders search for),
// or add your own item; then fill in price and stock.

export default function AddProduct() {
  const router = useRouter()
  const params = useLocalSearchParams<{ category?: string }>()
  const [form, setForm] = useState<ProductFormValues | null>(null)

  if (!form) {
    return (
      <PickMasterItem
        category={params.category}
        onPick={(item) => setForm(formFromMaster(item))}
        onOpenExisting={(id) => router.replace(vendorProductHref(id))}
        onCustom={(name) => setForm({ ...emptyForm(params.category ?? ''), name })}
      />
    )
  }
  return <AddForm initial={form} onBack={() => setForm(null)} />
}

function PickMasterItem({
  category,
  onPick,
  onOpenExisting,
  onCustom,
}: {
  category?: string
  onPick: (item: MasterItem) => void
  onOpenExisting: (productId: string) => void
  onCustom: (name: string) => void
}) {
  const [query, setQuery] = useState('')
  const [items, setItems] = useState<MasterItem[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const requestId = useRef(0)

  useEffect(() => {
    const t = setTimeout(async () => {
      const id = ++requestId.current
      setLoading(true)
      const result = await searchMasterItems({ q: query.trim() || undefined, category })
      if (id !== requestId.current) return
      setLoading(false)
      if (!result.success) {
        setError(result.error)
        return
      }
      setError('')
      setItems(result.data.items)
    }, 250)
    return () => clearTimeout(t)
  }, [query, category])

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
            autoFocus
            autoCorrect={false}
            returnKeyType="search"
            accessibilityLabel="Search the item list"
          />
        </View>
        {!!category && <Text style={styles.hint}>Showing {category}</Text>}
      </View>

      <FlatList
        data={items}
        keyExtractor={(i) => i.masterSku}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        contentContainerStyle={styles.pickList}
        ListHeaderComponent={
          <Pressable
            onPress={() => onCustom(query.trim())}
            style={({ pressed }) => [styles.custom, pressed && styles.pressed]}
            accessibilityRole="button"
            accessibilityLabel="Not in the list? Add your own item"
          >
            <Ionicons name="create-outline" size={22} color={Colors.primaryText} />
            <View style={styles.flex}>
              <Text style={styles.customTitle}>{query.trim() ? `Add "${query.trim()}" as your own item` : 'Add your own item'}</Text>
              <Text style={styles.customText}>For things not in the list below</Text>
            </View>
            <Ionicons name="chevron-forward" size={18} color={Colors.textTertiary} />
          </Pressable>
        }
        ListEmptyComponent={
          loading ? (
            <ActivityIndicator style={styles.loader} color={Colors.primary} />
          ) : (
            <Text style={styles.empty}>{error || 'Nothing in the list matches. Add it as your own item.'}</Text>
          )
        }
        renderItem={({ item }) => {
          const sub = [item.size, item.brand, item.grade].filter(Boolean).join(' · ')
          return (
            <Pressable
              onPress={() => (item.inList && item.productId ? onOpenExisting(item.productId) : onPick(item))}
              style={({ pressed }) => [styles.item, pressed && styles.itemPressed]}
              accessibilityRole="button"
              accessibilityLabel={`${item.name}${item.inList ? ', already in your list' : ''}`}
            >
              <View style={styles.flex}>
                <Text style={styles.itemName} numberOfLines={2}>
                  {item.name}
                </Text>
                <Text style={styles.itemSub} numberOfLines={1}>
                  {[item.category, sub, item.unit].filter(Boolean).join(' · ')}
                </Text>
              </View>
              {item.inList ? (
                <View style={styles.inList}>
                  <Text style={styles.inListText}>In your list</Text>
                </View>
              ) : (
                <Ionicons name="add-circle" size={26} color={Colors.primary} />
              )}
            </Pressable>
          )
        }}
        ItemSeparatorComponent={() => <View style={styles.sep} />}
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
            accessibilityLabel="Add product"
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
    hint: { ...Type.footnote, color: Colors.textSecondary, marginTop: Spacing.xs, marginLeft: Spacing.xxs },
    pickList: { paddingHorizontal: Spacing.md, paddingBottom: Spacing.xl },
    custom: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Spacing.sm,
      padding: Spacing.sm + 2,
      borderRadius: Radius.lg,
      backgroundColor: Colors.primaryLight,
      borderWidth: 1,
      borderColor: Colors.primaryBorder,
      marginVertical: Spacing.sm,
    },
    customTitle: { ...Type.callout, fontWeight: '600', color: Colors.primaryText },
    customText: { ...Type.footnote, color: Colors.textSecondary },
    item: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Spacing.sm,
      padding: Spacing.sm + 2,
      backgroundColor: Colors.surface,
      borderRadius: Radius.lg,
      borderWidth: 1,
      borderColor: Colors.border,
    },
    itemPressed: { backgroundColor: Colors.fill },
    itemName: { ...Type.callout, fontWeight: '600', color: Colors.textPrimary },
    itemSub: { ...Type.footnote, color: Colors.textSecondary, marginTop: 2 },
    inList: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: Radius.full, backgroundColor: Colors.successLight },
    inListText: { ...Type.caption1, fontWeight: '700', color: Colors.successText },
    sep: { height: Spacing.xs },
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
