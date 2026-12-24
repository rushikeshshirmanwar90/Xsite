import { signalError, signalSuccess } from '@/components/auth/AuthUI'
import CustomTextInput from '@/components/common/CustomTextInput'
import StatePicker from '@/components/vendor/StatePicker'
import VendorScreenHeader from '@/components/vendor/VendorScreenHeader'
import { Colors, Radius, Spacing, Type, themed } from '@/constants/theme'
import { DELIVERY_RADIUS_OPTIONS, VENDOR_CATEGORIES } from '@/constants/vendor'
import { useAuth } from '@/contexts/AuthContext'
import { getShopLocation, mapsLink, updateVendorProfile, type VendorField } from '@/functions/vendor'
import { fromPaise, toPaise } from '@/functions/vendorStock'
import { Ionicons } from '@expo/vector-icons'
import { useRouter } from 'expo-router'
import React, { useMemo, useState } from 'react'
import { Alert, Text, toast, tr } from '@/i18n/native';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Linking,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'

// Edit shop details (Xsite-Vendor-Plan.md step 13): name, contact, address and map
// location, what the shop sells, delivery radius, minimum order, delivery charge,
// UPI and bank. GSTIN stays on Profile. Only changed fields are sent, so the
// server's GSTIN-and-state check runs only when the address changes.

type Errors = Partial<Record<VendorField, string>>

const sameList = (a: string[], b: string[]) => a.length === b.length && a.every((x) => b.includes(x))

export default function EditShop() {
  const router = useRouter()
  const { user, forceRefresh } = useAuth()

  const initial = useMemo(
    () => ({
      shopName: user?.shopName ?? '',
      ownerName: user?.ownerName ?? '',
      phone: user?.phoneNumber ?? '',
      line: user?.address?.line ?? '',
      city: user?.address?.city ?? '',
      state: user?.address?.state ?? '',
      pincode: user?.address?.pincode ?? '',
      location: user?.location as { latitude: number; longitude: number } | null,
      categories: (Array.isArray(user?.categories) ? user.categories : []) as string[],
      deliveryRadiusKm: Number(user?.deliveryRadiusKm ?? 15),
      minOrder: fromPaise(user?.minOrderValue || null),
      deliveryCharge: fromPaise(user?.deliveryCharge || null),
      upiId: user?.upiId ?? '',
    }),
    // Only the first render's values: they are what "changed" is measured against
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  )
  const savedBank: { name: string; ifsc: string; accountLast4: string } | null = user?.bank ?? null

  const [v, setV] = useState(initial)
  const [bankName, setBankName] = useState(savedBank?.name ?? '')
  const [bankAccount, setBankAccount] = useState('')
  const [bankIfsc, setBankIfsc] = useState(savedBank?.ifsc ?? '')
  const [removeBank, setRemoveBank] = useState(false)

  const [errors, setErrors] = useState<Errors>({})
  const [statePicker, setStatePicker] = useState(false)
  const [locating, setLocating] = useState(false)
  const [saving, setSaving] = useState(false)

  const set = (patch: Partial<typeof v>, ...clear: VendorField[]) => {
    setV((prev) => ({ ...prev, ...patch }))
    if (clear.length) {
      setErrors((e) => {
        const next = { ...e }
        for (const f of clear) delete next[f]
        return next
      })
    }
  }

  const radiusOptions = useMemo(() => {
    const list: number[] = [...DELIVERY_RADIUS_OPTIONS]
    if (!list.includes(v.deliveryRadiusKm)) list.push(v.deliveryRadiusKm)
    return list.sort((a, b) => a - b)
  }, [v.deliveryRadiusKm])

  const locate = async () => {
    setLocating(true)
    try {
      const result = await getShopLocation()
      if (!result.location) {
        const msg =
          result.reason === 'permission_denied'
            ? 'Allow location access in Settings to set the shop on the map.'
            : result.reason === 'services_disabled'
              ? 'Turn on location (GPS) and try again.'
              : "Couldn't get your location. Try again in the open."
        setErrors((e) => ({ ...e, location: msg }))
        signalError(msg)
        return
      }
      const found = result.location
      set({ location: { latitude: found.latitude, longitude: found.longitude } }, 'location')
      signalSuccess('Shop location updated')
      toast.success('Location updated. Stand at the shop when you do this.')
    } finally {
      setLocating(false)
    }
  }

  // ─── Building the change ──────────────────────────────────────────────────

  const buildChanges = (): { changes: Record<string, unknown>; errors: Errors } => {
    const errs: Errors = {}
    const changes: Record<string, unknown> = {}

    if (v.shopName.trim() !== initial.shopName) {
      if (v.shopName.trim().length < 2) errs.shopName = 'Enter your shop name.'
      changes.shopName = v.shopName.trim()
    }
    if (v.ownerName.trim() !== initial.ownerName) {
      if (v.ownerName.trim().length < 2) errs.ownerName = "Enter the owner's name."
      changes.ownerName = v.ownerName.trim()
    }
    if (v.phone !== initial.phone) {
      if (!/^\d{10}$/.test(v.phone)) errs.phone = 'Enter a 10-digit mobile number.'
      changes.phone = v.phone
    }

    const addressChanged =
      v.line.trim() !== initial.line || v.city.trim() !== initial.city || v.state !== initial.state || v.pincode !== initial.pincode
    if (addressChanged) {
      if (!v.line.trim()) errs['address.line'] = 'Enter the shop address.'
      if (!v.city.trim()) errs['address.city'] = 'Enter the city.'
      if (!v.state) errs['address.state'] = 'Choose the state.'
      if (!/^[1-9]\d{5}$/.test(v.pincode)) errs['address.pincode'] = 'Enter the 6-digit pin code.'
      changes.address = { line: v.line.trim(), city: v.city.trim(), state: v.state, pincode: v.pincode }
    }
    if (
      v.location &&
      (v.location.latitude !== initial.location?.latitude || v.location.longitude !== initial.location?.longitude)
    ) {
      changes.location = v.location
    }

    if (!sameList(v.categories, initial.categories)) {
      if (v.categories.length === 0) errs.categories = 'Choose at least one thing you sell.'
      changes.categories = v.categories
    }
    if (v.deliveryRadiusKm !== initial.deliveryRadiusKm) changes.deliveryRadiusKm = v.deliveryRadiusKm

    for (const [field, text, before] of [
      ['minOrderValue', v.minOrder, initial.minOrder],
      ['deliveryCharge', v.deliveryCharge, initial.deliveryCharge],
    ] as const) {
      if (text === before) continue
      const paise = toPaise(text)
      if (Number.isNaN(paise)) errs[field] = 'Enter an amount in rupees, like 500.'
      else changes[field] = paise ?? 0
    }

    const upi = v.upiId.trim().toLowerCase()
    if (upi !== initial.upiId) {
      if (upi && !/^[a-z0-9._-]{2,256}@[a-z][a-z0-9]{1,63}$/.test(upi)) errs.upiId = 'Enter a UPI ID like shopname@okhdfcbank.'
      changes.upiId = upi || null
    }

    // The app never has the full saved account number, so bank details are only
    // sent when a new number is typed, or when the vendor removes them
    if (removeBank) {
      changes.bank = null
    } else if (bankAccount.trim()) {
      const account = bankAccount.replace(/\s/g, '')
      const ifsc = bankIfsc.replace(/\s/g, '').toUpperCase()
      if (!bankName.trim()) errs['bank.name'] = 'Enter the account holder name.'
      if (!/^\d{9,18}$/.test(account)) errs['bank.account'] = 'Account number must be 9 to 18 digits.'
      if (!/^[A-Z]{4}0[A-Z0-9]{6}$/.test(ifsc)) errs['bank.ifsc'] = 'Enter the 11-character IFSC, like HDFC0001234.'
      changes.bank = { name: bankName.trim(), account, ifsc }
    } else if (!savedBank && (bankName.trim() || bankIfsc.trim())) {
      errs['bank.account'] = 'Enter the account number too.'
    } else if (savedBank && (bankName.trim() !== savedBank.name || bankIfsc.trim().toUpperCase() !== savedBank.ifsc)) {
      errs['bank.account'] = 'To change bank details, type the account number again.'
    }

    return { changes, errors: errs }
  }

  const save = async () => {
    const { changes, errors: errs } = buildChanges()
    if (Object.keys(errs).length) {
      setErrors(errs)
      signalError(Object.values(errs)[0] ?? 'Check the form')
      return
    }
    if (Object.keys(changes).length === 0) {
      router.back()
      return
    }
    setSaving(true)
    try {
      const result = await updateVendorProfile(changes as Parameters<typeof updateVendorProfile>[0])
      if (!result.success) {
        if (result.field) setErrors({ [result.field]: result.error })
        signalError(result.error)
        toast.error(result.error)
        return
      }
      await forceRefresh()
      signalSuccess('Shop details saved')
      toast.success(result.data.wentLive ? 'Saved. Your shop is now live.' : 'Shop details saved')
      router.back()
    } finally {
      setSaving(false)
    }
  }

  const confirmRemoveBank = () =>
    Alert.alert('Remove bank details?', 'Builders will no longer see your bank account for payments.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Remove',
        style: 'destructive',
        onPress: () => {
          setRemoveBank(true)
          setBankName('')
          setBankAccount('')
          setBankIfsc('')
        },
      },
    ])

  // ─── Render ───────────────────────────────────────────────────────────────

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'left', 'right', 'bottom']}>
      <VendorScreenHeader title="Edit shop details" />
      <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          <Text style={styles.heading}>Shop</Text>
          <View style={styles.card}>
            <CustomTextInput label="Shop name" value={v.shopName} onChangeText={(t) => set({ shopName: t }, 'shopName')} error={errors.shopName} maxLength={120} />
            <CustomTextInput label="Owner name" value={v.ownerName} onChangeText={(t) => set({ ownerName: t }, 'ownerName')} error={errors.ownerName} maxLength={120} />
            <CustomTextInput
              label="Mobile number"
              value={v.phone}
              onChangeText={(t) => set({ phone: t.replace(/\D/g, '').slice(-10) }, 'phone')}
              error={errors.phone}
              keyboardType="phone-pad"
              maxLength={10}
            />
          </View>

          <Text style={styles.heading}>Address and map location</Text>
          <View style={styles.card}>
            <CustomTextInput label="Address" value={v.line} onChangeText={(t) => set({ line: t }, 'address.line')} error={errors['address.line']} maxLength={300} />
            <View style={styles.row}>
              <View style={styles.flex}>
                <CustomTextInput label="City" value={v.city} onChangeText={(t) => set({ city: t }, 'address.city')} error={errors['address.city']} maxLength={80} />
              </View>
              <View style={styles.flex}>
                <CustomTextInput
                  label="Pin code"
                  value={v.pincode}
                  onChangeText={(t) => set({ pincode: t.replace(/\D/g, '').slice(0, 6) }, 'address.pincode')}
                  error={errors['address.pincode']}
                  keyboardType="number-pad"
                  maxLength={6}
                />
              </View>
            </View>
            <View>
              <Text style={styles.label}>State</Text>
              <Pressable
                onPress={() => setStatePicker(true)}
                style={({ pressed }) => [styles.select, !!errors['address.state'] && styles.selectError, pressed && styles.pressed]}
                accessibilityRole="button"
                accessibilityLabel={tr(`State: ${v.state || 'not chosen'}. Tap to change`)}
              >
                <Text style={[styles.selectText, !v.state && styles.placeholder]}>{v.state || 'Choose state'}</Text>
                <Ionicons name="chevron-down" size={18} color={Colors.textSecondary} />
              </Pressable>
              {!!errors['address.state'] && <Text style={styles.error}>{errors['address.state']}</Text>}
            </View>

            <View style={styles.locationBox}>
              <Ionicons name={v.location ? 'location' : 'location-outline'} size={20} color={v.location ? Colors.successText : Colors.textSecondary} />
              <View style={styles.flex}>
                <Text style={styles.locationTitle}>{v.location ? 'Shop pinned on the map' : 'No map location'}</Text>
                <Text style={styles.locationText}>Builders find shops by distance from their site.</Text>
                {!!v.location && (
                  <Pressable
                    onPress={() => v.location && Linking.openURL(mapsLink(v.location.latitude, v.location.longitude)).catch(() => {})}
                    hitSlop={6}
                    accessibilityRole="link"
                  >
                    <Text style={styles.link}>Check on the map</Text>
                  </Pressable>
                )}
              </View>
            </View>
            <Pressable
              onPress={locate}
              disabled={locating}
              style={({ pressed }) => [styles.secondaryBtn, pressed && styles.pressed]}
              accessibilityRole="button"
            >
              {locating ? <ActivityIndicator color={Colors.primaryText} /> : <Ionicons name="navigate-outline" size={18} color={Colors.primaryText} />}
              <Text style={styles.secondaryBtnText}>{locating ? 'Finding you…' : 'Use my current location'}</Text>
            </Pressable>
            {!!errors.location && <Text style={styles.error}>{errors.location}</Text>}
          </View>

          <Text style={styles.heading}>What you sell</Text>
          <View style={styles.card}>
            <View style={styles.chips}>
              {VENDOR_CATEGORIES.map((c) => {
                const on = v.categories.includes(c)
                return (
                  <Pressable
                    key={c}
                    onPress={() => set({ categories: on ? v.categories.filter((x) => x !== c) : [...v.categories, c] }, 'categories')}
                    style={[styles.chip, on && styles.chipOn]}
                    accessibilityRole="checkbox"
                    accessibilityState={{ checked: on }}
                  >
                    {on && <Ionicons name="checkmark" size={14} color={Colors.onPrimary} />}
                    <Text style={[styles.chipText, on && styles.chipTextOn]}>{c}</Text>
                  </Pressable>
                )
              })}
            </View>
            {!!errors.categories && <Text style={styles.error}>{errors.categories}</Text>}
          </View>

          <Text style={styles.heading}>Delivery and orders</Text>
          <View style={styles.card}>
            <View>
              <Text style={styles.label}>Deliver within</Text>
              <View style={styles.chips}>
                {radiusOptions.map((km) => {
                  const on = km === v.deliveryRadiusKm
                  return (
                    <Pressable
                      key={km}
                      onPress={() => set({ deliveryRadiusKm: km }, 'deliveryRadiusKm')}
                      style={[styles.chip, on && styles.chipOn]}
                      accessibilityRole="radio"
                      accessibilityState={{ selected: on }}
                    >
                      <Text style={[styles.chipText, on && styles.chipTextOn]}>{km} km</Text>
                    </Pressable>
                  )
                })}
              </View>
            </View>
            <View style={styles.row}>
              <View style={styles.flex}>
                <CustomTextInput
                  label="Minimum order (₹)"
                  hint="Leave empty for none"
                  value={v.minOrder}
                  onChangeText={(t) => set({ minOrder: t.replace(/[^0-9.]/g, '') }, 'minOrderValue')}
                  error={errors.minOrderValue}
                  keyboardType="decimal-pad"
                  placeholder="None"
                />
              </View>
              <View style={styles.flex}>
                <CustomTextInput
                  label="Delivery charge (₹)"
                  hint="Leave empty for free"
                  value={v.deliveryCharge}
                  onChangeText={(t) => set({ deliveryCharge: t.replace(/[^0-9.]/g, '') }, 'deliveryCharge')}
                  error={errors.deliveryCharge}
                  keyboardType="decimal-pad"
                  placeholder="Free"
                />
              </View>
            </View>
          </View>

          <Text style={styles.heading}>Getting paid</Text>
          <View style={styles.card}>
            <CustomTextInput
              label="UPI ID"
              value={v.upiId}
              onChangeText={(t) => set({ upiId: t.trim() }, 'upiId')}
              error={errors.upiId}
              placeholder="shopname@okhdfcbank"
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="email-address"
            />
            <Text style={styles.subheading}>Bank account</Text>
            {removeBank && <Text style={styles.muted}>Bank details will be removed when you save.</Text>}
            <CustomTextInput
              label="Account holder name"
              value={bankName}
              onChangeText={(t) => {
                setBankName(t)
                setRemoveBank(false)
                setErrors((e) => ({ ...e, 'bank.name': undefined, 'bank.account': undefined }))
              }}
              error={errors['bank.name']}
              maxLength={80}
            />
            <CustomTextInput
              label="Account number"
              hint={savedBank && !removeBank ? `Saved: ••••${savedBank.accountLast4}. Type the full number only to change it.` : undefined}
              value={bankAccount}
              onChangeText={(t) => {
                setBankAccount(t.replace(/\D/g, '').slice(0, 18))
                setRemoveBank(false)
                setErrors((e) => ({ ...e, 'bank.account': undefined }))
              }}
              error={errors['bank.account']}
              keyboardType="number-pad"
              placeholder={savedBank && !removeBank ? `••••${savedBank.accountLast4}` : '9 to 18 digits'}
              secureTextEntry={false}
            />
            <CustomTextInput
              label="IFSC"
              value={bankIfsc}
              onChangeText={(t) => {
                setBankIfsc(t.replace(/\s/g, '').toUpperCase().slice(0, 11))
                setRemoveBank(false)
                setErrors((e) => ({ ...e, 'bank.ifsc': undefined, 'bank.account': undefined }))
              }}
              error={errors['bank.ifsc']}
              autoCapitalize="characters"
              autoCorrect={false}
              placeholder="HDFC0001234"
              maxLength={11}
            />
            {!!savedBank && !removeBank && (
              <Pressable onPress={confirmRemoveBank} hitSlop={6} accessibilityRole="button" style={styles.removeLink}>
                <Text style={styles.removeText}>Remove bank details</Text>
              </Pressable>
            )}
          </View>
        </ScrollView>

        <View style={styles.footer}>
          <Pressable
            onPress={save}
            disabled={saving}
            style={({ pressed }) => [styles.save, pressed && styles.savePressed, saving && styles.saving]}
            accessibilityRole="button"
            accessibilityLabel={tr("Save shop details")}
          >
            {saving ? <ActivityIndicator color={Colors.onPrimary} /> : <Text style={styles.saveText}>Save</Text>}
          </Pressable>
        </View>
      </KeyboardAvoidingView>

      <StatePicker
        visible={statePicker}
        selected={v.state}
        onClose={() => setStatePicker(false)}
        onSelect={(state) => {
          set({ state }, 'address.state')
          setStatePicker(false)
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
    content: { padding: Spacing.md, paddingBottom: Spacing.xl },
    heading: {
      ...Type.footnote,
      fontWeight: '700',
      color: Colors.textSecondary,
      textTransform: 'uppercase',
      letterSpacing: 0.5,
      marginTop: Spacing.md,
      marginBottom: Spacing.xs + 2,
      marginLeft: Spacing.xxs,
    },
    subheading: { ...Type.subhead, fontWeight: '700', color: Colors.textPrimary, marginTop: Spacing.xs },
    card: { backgroundColor: Colors.surface, borderRadius: Radius.xl, borderWidth: 1, borderColor: Colors.border, padding: Spacing.md, gap: Spacing.md },
    row: { flexDirection: 'row', gap: Spacing.sm },
    label: { ...Type.footnote, fontWeight: '600', color: Colors.textSecondary, marginBottom: Spacing.xs },
    muted: { ...Type.footnote, color: Colors.textSecondary },
    error: { ...Type.footnote, color: Colors.errorText, marginTop: Spacing.xxs },
    select: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      minHeight: 50,
      paddingHorizontal: Spacing.md,
      borderRadius: Radius.md,
      borderWidth: 1,
      borderColor: Colors.border,
      backgroundColor: Colors.surface,
    },
    selectError: { borderColor: Colors.error },
    selectText: { ...Type.callout, color: Colors.textPrimary },
    placeholder: { color: Colors.textTertiary },
    locationBox: { flexDirection: 'row', gap: Spacing.sm, alignItems: 'flex-start' },
    locationTitle: { ...Type.callout, fontWeight: '600', color: Colors.textPrimary },
    locationText: { ...Type.footnote, color: Colors.textSecondary, marginTop: 2 },
    link: { ...Type.subhead, fontWeight: '600', color: Colors.primaryText, marginTop: Spacing.xxs },
    secondaryBtn: {
      minHeight: 46,
      borderRadius: Radius.md,
      backgroundColor: Colors.primaryLight,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: Spacing.xs,
    },
    secondaryBtnText: { ...Type.callout, fontWeight: '600', color: Colors.primaryText },
    chips: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.xs },
    chip: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      paddingHorizontal: 12,
      minHeight: 36,
      borderRadius: Radius.full,
      borderWidth: 1,
      borderColor: Colors.border,
      backgroundColor: Colors.surface,
    },
    chipOn: { backgroundColor: Colors.primary, borderColor: Colors.primary },
    chipText: { ...Type.footnote, fontWeight: '600', color: Colors.textSecondary },
    chipTextOn: { color: Colors.onPrimary },
    removeLink: { alignSelf: 'flex-start', minHeight: 32, justifyContent: 'center' },
    removeText: { ...Type.subhead, fontWeight: '600', color: Colors.errorText },
    footer: { padding: Spacing.md, paddingTop: Spacing.sm, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: Colors.separator, backgroundColor: Colors.background },
    save: { minHeight: 52, borderRadius: Radius.lg, backgroundColor: Colors.primary, alignItems: 'center', justifyContent: 'center' },
    savePressed: { backgroundColor: Colors.primaryDark },
    saving: { opacity: 0.7 },
    saveText: { ...Type.headline, color: Colors.onPrimary },
  })
)
