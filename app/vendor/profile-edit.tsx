import { signalError, signalSuccess } from '@/components/auth/AuthUI'
import CustomTextInput from '@/components/common/CustomTextInput'
import SelectField from '@/components/vendor/SelectField'
import { Colors, Radius, Spacing, Type, themed } from '@/constants/theme'
import { DELIVERY_RADIUS_OPTIONS, INDIAN_STATES, VENDOR_CATEGORIES } from '@/constants/vendor'
import { useAuth } from '@/contexts/AuthContext'
import { getShopLocation, mapsLink, updateVendorProfile, type VendorField, type VendorProfile } from '@/functions/vendor'
import { formatRupees } from '@/functions/vendorStock'
import { enableDeviceLocationServices, openLocationSettings } from '@/utils/locationPhoto'
import { Ionicons } from '@expo/vector-icons'
import { useRouter } from 'expo-router'
import React, { useEffect, useRef, useState } from 'react'
import {
  ActivityIndicator,
  Alert,
  BackHandler,
  KeyboardAvoidingView,
  Linking,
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

// Edit shop details (Xsite-Vendor-Plan.md step 13): shop and owner, address and
// map location, what the shop sells and how far it delivers, minimum order and
// delivery charge, UPI ID and bank details. Only changed fields are sent; the
// API checks them again and runs tryGoLive. The GSTIN is edited on Profile.
// The bank account number is never sent to the app; it shows the last 4 digits.

type SectionKey = 'shop' | 'address' | 'sell' | 'terms' | 'payments'
type Errors = Partial<Record<VendorField | 'form', string>>

const FIELD_SECTION: Record<string, SectionKey> = {
  shopName: 'shop',
  ownerName: 'shop',
  phone: 'shop',
  'address.line': 'address',
  'address.city': 'address',
  'address.state': 'address',
  'address.pincode': 'address',
  location: 'address',
  gstin: 'address',
  categories: 'sell',
  deliveryRadiusKm: 'sell',
  minOrderValue: 'terms',
  deliveryCharge: 'terms',
  upiId: 'payments',
  'bank.name': 'payments',
  'bank.account': 'payments',
  'bank.ifsc': 'payments',
}

const UPI_FORMAT = /^[a-z0-9._-]{2,256}@[a-z][a-z0-9.-]{1,63}$/
const IFSC_FORMAT = /^[A-Z]{4}0[A-Z0-9]{6}$/

const focusInput = (ref: React.RefObject<TextInput | null>) => (ref.current as unknown as { focus?: () => void } | null)?.focus?.()
const rupeesText = (paise: number | undefined | null) => (paise ? String(paise / 100) : '')
const toPaise = (text: string) => (text.trim() === '' ? 0 : Math.round(Number(text) * 100))
const sameList = (a: string[], b: string[]) => [...a].sort().join('|') === [...b].sort().join('|')

export default function EditShopDetails() {
  const router = useRouter()
  const { user: rawUser, forceRefresh } = useAuth()
  const user = rawUser as VendorProfile | null
  const scrollRef = useRef<React.ComponentRef<typeof ScrollView>>(null)
  const sectionY = useRef<Partial<Record<SectionKey, number>>>({})
  const ownerRef = useRef<TextInput>(null)
  const phoneRef = useRef<TextInput>(null)
  const cityRef = useRef<TextInput>(null)
  const pincodeRef = useRef<TextInput>(null)
  const chargeRef = useRef<TextInput>(null)
  const accountRef = useRef<TextInput>(null)
  const ifscRef = useRef<TextInput>(null)

  // Shop
  const [shopName, setShopName] = useState(user?.shopName ?? '')
  const [ownerName, setOwnerName] = useState(user?.ownerName ?? '')
  const [phone, setPhone] = useState(user?.phoneNumber ?? '')
  // Address and location
  const [line, setLine] = useState(user?.address?.line ?? '')
  const [city, setCity] = useState(user?.address?.city ?? '')
  const [stateName, setStateName] = useState<string | null>(user?.address?.state ?? null)
  const [pincode, setPincode] = useState(user?.address?.pincode ?? '')
  const [location, setLocation] = useState(user?.location ?? null)
  const [locationLabel, setLocationLabel] = useState('')
  const [locating, setLocating] = useState(false)
  // What it sells
  const [categories, setCategories] = useState<string[]>(user?.categories ?? [])
  const [radius, setRadius] = useState(user?.deliveryRadiusKm ?? 15)
  // Terms
  const [minOrder, setMinOrder] = useState(rupeesText(user?.minOrderValue))
  const [charge, setCharge] = useState(rupeesText(user?.deliveryCharge))
  // Payments
  const [upi, setUpi] = useState(user?.upiId ?? '')
  const [bankName, setBankName] = useState(user?.bank?.name ?? '')
  const [account, setAccount] = useState('')
  const [changingAccount, setChangingAccount] = useState(!user?.bank)
  const [ifsc, setIfsc] = useState(user?.bank?.ifsc ?? '')
  const [removeBank, setRemoveBank] = useState(false)

  const [errors, setErrors] = useState<Errors>({})
  const [saving, setSaving] = useState(false)

  const clear = (field: VendorField) => setErrors((e) => (e[field] ? { ...e, [field]: undefined } : e))

  // ── What changed ──────────────────────────────────────────────────────────
  const savedAddress = user?.address
  const addressChanged =
    line.trim() !== (savedAddress?.line ?? '') ||
    city.trim() !== (savedAddress?.city ?? '') ||
    (stateName ?? '') !== (savedAddress?.state ?? '') ||
    pincode !== (savedAddress?.pincode ?? '')
  const locationChanged =
    !!location && (location.latitude !== user?.location?.latitude || location.longitude !== user?.location?.longitude)
  const bankTouched =
    !removeBank && (bankName.trim() !== (user?.bank?.name ?? '') || ifsc.trim().toUpperCase() !== (user?.bank?.ifsc ?? '') || account.trim() !== '')
  const changes: Record<string, unknown> = {}
  if (shopName.trim() !== (user?.shopName ?? '')) changes.shopName = shopName.trim()
  if (ownerName.trim() !== (user?.ownerName ?? '')) changes.ownerName = ownerName.trim()
  if (phone !== (user?.phoneNumber ?? '')) changes.phone = phone
  if (addressChanged) changes.address = { line: line.trim(), city: city.trim(), state: stateName ?? '', pincode }
  if (locationChanged && location) changes.location = { latitude: location.latitude, longitude: location.longitude }
  if (!sameList(categories, user?.categories ?? [])) changes.categories = categories
  if (radius !== (user?.deliveryRadiusKm ?? 15)) changes.deliveryRadiusKm = radius
  if (toPaise(minOrder) !== (user?.minOrderValue ?? 0)) changes.minOrderValue = toPaise(minOrder)
  if (toPaise(charge) !== (user?.deliveryCharge ?? 0)) changes.deliveryCharge = toPaise(charge)
  if (upi.trim().toLowerCase() !== (user?.upiId ?? '')) changes.upiId = upi.trim().toLowerCase()
  if (removeBank && user?.bank) changes.bank = null
  else if (bankTouched) {
    changes.bank = {
      name: bankName.trim(),
      ifsc: ifsc.trim().toUpperCase(),
      ...(account.trim() ? { account: account.replace(/\s/g, '') } : {}),
    }
  }
  const dirty = Object.keys(changes).length > 0

  // ── Leaving with unsaved changes ─────────────────────────────────────────
  const leave = () => {
    if (!dirty || saving) {
      router.back()
      return
    }
    Alert.alert('Discard your changes?', 'The changes you made on this screen will not be saved.', [
      { text: 'Keep editing', style: 'cancel' },
      { text: 'Discard', style: 'destructive', onPress: () => router.back() },
    ])
  }
  const leaveRef = useRef(leave)
  useEffect(() => {
    leaveRef.current = leave
  })
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      leaveRef.current()
      return true
    })
    return () => sub.remove()
  }, [])

  // ── Location ──────────────────────────────────────────────────────────────
  const locateShop = async () => {
    setLocating(true)
    clear('location')
    try {
      const result = await getShopLocation()
      if (!result.location) {
        if (result.reason === 'services_disabled') {
          Alert.alert('Location is off', 'Turn on location to set where your shop is.', [
            { text: 'Cancel', style: 'cancel' },
            { text: 'Turn on', onPress: async () => (await enableDeviceLocationServices()) && locateShop() },
          ])
        } else if (result.reason === 'permission_denied' && result.canAskAgain === false) {
          Alert.alert('Location permission is off', 'Allow location for Xsite in Settings to set your shop on the map.', [
            { text: 'Cancel', style: 'cancel' },
            { text: 'Open Settings', onPress: () => openLocationSettings() },
          ])
        } else {
          toast.error("Couldn't get your location. Stand inside the shop and try again.")
        }
        signalError("Couldn't get your location")
        return
      }
      const found = result.location
      setLocation({ latitude: found.latitude, longitude: found.longitude })
      setLocationLabel(found.label)
      signalSuccess('Shop location updated')
    } finally {
      setLocating(false)
    }
  }

  // ── Save ──────────────────────────────────────────────────────────────────
  const showErrors = (next: Errors) => {
    setErrors(next)
    const first = Object.keys(next).find((k) => next[k as VendorField]) as VendorField | undefined
    if (!first) return
    signalError(next[first]!)
    const y = sectionY.current[FIELD_SECTION[first] ?? 'shop']
    if (y !== undefined) scrollRef.current?.scrollTo({ y: Math.max(0, y - Spacing.sm), animated: true })
  }

  const save = async () => {
    if (!dirty || saving) return
    const next: Errors = {}
    if (shopName.trim().length < 2) next.shopName = 'Enter your shop name.'
    if (ownerName.trim().length < 2) next.ownerName = "Enter the owner's name."
    if (!/^\d{10}$/.test(phone)) next.phone = 'Enter a 10-digit mobile number.'
    if (!line.trim()) next['address.line'] = 'Enter the shop address.'
    if (!city.trim()) next['address.city'] = 'Enter the city.'
    if (!stateName) next['address.state'] = 'Choose the state.'
    if (!/^[1-9]\d{5}$/.test(pincode)) next['address.pincode'] = 'Enter the 6-digit pin code.'
    if (categories.length === 0) next.categories = 'Choose at least one thing you sell.'
    for (const [key, text, label] of [
      ['minOrderValue', minOrder, 'minimum order'],
      ['deliveryCharge', charge, 'delivery charge'],
    ] as const) {
      const n = Number(text || '0')
      if (!Number.isFinite(n) || n < 0) next[key] = `Enter the ${label} in rupees, or leave it empty.`
      else if (n > 1_000_000) next[key] = `The ${label} can be at most ₹10,00,000.`
    }
    const upiClean = upi.trim().toLowerCase()
    if (upiClean && !UPI_FORMAT.test(upiClean)) next.upiId = 'Enter a UPI ID like shopname@okhdfcbank, or leave it empty.'
    if (bankTouched) {
      if (bankName.trim().length < 2) next['bank.name'] = "Enter the account holder's name as it is in the bank."
      const acc = account.replace(/\s/g, '')
      if ((acc || !user?.bank) && !/^\d{9,18}$/.test(acc)) next['bank.account'] = 'Enter the account number (9 to 18 digits).'
      if (!IFSC_FORMAT.test(ifsc.trim().toUpperCase())) next['bank.ifsc'] = 'Enter the 11-character IFSC, like HDFC0001234.'
    }
    if (Object.keys(next).length) {
      showErrors(next)
      return
    }

    setSaving(true)
    try {
      const result = await updateVendorProfile(changes as Parameters<typeof updateVendorProfile>[0])
      if (!result.success) {
        if (result.field) showErrors({ [result.field]: result.error })
        else {
          toast.error(result.error)
          signalError(result.error)
        }
        return
      }
      await forceRefresh()
      signalSuccess('Saved')
      toast.success(result.data.wentLive ? 'Saved. Your shop is now live.' : 'Shop details saved')
      router.back()
    } finally {
      setSaving(false)
    }
  }

  const radiusOptions: number[] = DELIVERY_RADIUS_OPTIONS.includes(radius as (typeof DELIVERY_RADIUS_OPTIONS)[number])
    ? [...DELIVERY_RADIUS_OPTIONS]
    : [...DELIVERY_RADIUS_OPTIONS, radius].sort((a, b) => a - b)
  const errorCount = Object.values(errors).filter(Boolean).length

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'left', 'right', 'bottom']}>
      <View style={styles.topBar}>
        <Pressable onPress={leave} style={styles.backButton} accessibilityRole="button" accessibilityLabel="Back">
          <Ionicons name="chevron-back" size={24} color={Colors.textPrimary} />
        </Pressable>
        <Text style={styles.topTitle} accessibilityRole="header">
          Edit shop details
        </Text>
      </View>

      <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView ref={scrollRef} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" keyboardDismissMode="interactive">
          {/* Shop */}
          <Section title="Shop" icon="storefront-outline" onY={(y) => (sectionY.current.shop = y)}>
            <CustomTextInput
              label="Shop name *"
              value={shopName}
              onChangeText={(t) => {
                setShopName(t)
                clear('shopName')
              }}
              error={errors.shopName}
              maxLength={120}
              autoCapitalize="words"
              returnKeyType="next"
              submitBehavior="submit"
              onSubmitEditing={() => focusInput(ownerRef)}
            />
            <CustomTextInput
              ref={ownerRef}
              label="Owner's name *"
              value={ownerName}
              onChangeText={(t) => {
                setOwnerName(t)
                clear('ownerName')
              }}
              error={errors.ownerName}
              maxLength={120}
              autoCapitalize="words"
              returnKeyType="next"
              submitBehavior="submit"
              onSubmitEditing={() => focusInput(phoneRef)}
            />
            <CustomTextInput
              ref={phoneRef}
              label="Mobile number *"
              value={phone}
              onChangeText={(t) => {
                setPhone(t.replace(/\D/g, '').slice(0, 10))
                clear('phone')
              }}
              error={errors.phone}
              keyboardType="phone-pad"
              textContentType="telephoneNumber"
              autoComplete="tel"
              maxLength={10}
            />
            <View style={styles.readOnly}>
              <Ionicons name="mail-outline" size={18} color={Colors.textSecondary} />
              <View style={styles.flex}>
                <Text style={styles.readOnlyLabel}>Email (log in)</Text>
                <Text style={styles.readOnlyValue} numberOfLines={1}>
                  {user?.email}
                </Text>
              </View>
              <Ionicons name="lock-closed-outline" size={16} color={Colors.textTertiary} />
            </View>
            <Text style={styles.hint}>To change the email you log in with, contact Xsite support.</Text>
          </Section>

          {/* Address and location */}
          <Section title="Address and location" icon="location-outline" onY={(y) => (sectionY.current.address = y)}>
            <CustomTextInput
              label="Shop address *"
              placeholder="Shop no., building, street"
              value={line}
              onChangeText={(t) => {
                setLine(t)
                clear('address.line')
              }}
              error={errors['address.line']}
              maxLength={300}
              returnKeyType="next"
              submitBehavior="submit"
              onSubmitEditing={() => focusInput(cityRef)}
            />
            <View style={styles.row}>
              <View style={styles.flex}>
                <CustomTextInput
                  ref={cityRef}
                  label="City *"
                  value={city}
                  onChangeText={(t) => {
                    setCity(t)
                    clear('address.city')
                  }}
                  error={errors['address.city']}
                  maxLength={80}
                  autoCapitalize="words"
                  returnKeyType="next"
                  submitBehavior="submit"
                  onSubmitEditing={() => focusInput(pincodeRef)}
                />
              </View>
              <View style={styles.pinItem}>
                <CustomTextInput
                  ref={pincodeRef}
                  label="Pin code *"
                  value={pincode}
                  onChangeText={(t) => {
                    setPincode(t.replace(/\D/g, '').slice(0, 6))
                    clear('address.pincode')
                  }}
                  error={errors['address.pincode']}
                  keyboardType="number-pad"
                  maxLength={6}
                />
              </View>
            </View>
            <View>
              <View style={styles.row}>
                <SelectField
                  label="State *"
                  value={stateName}
                  allLabel="Choose"
                  options={INDIAN_STATES.map((s) => ({ value: s, label: s }))}
                  onChange={(v) => {
                    setStateName(v)
                    clear('address.state')
                  }}
                />
              </View>
              {!!(errors['address.state'] || errors.gstin) && <Text style={styles.error}>{errors['address.state'] || errors.gstin}</Text>}
            </View>

            {/* Map pin */}
            <View style={[styles.pinCard, !!errors.location && styles.pinCardError]}>
              <View style={styles.pinTop}>
                <Ionicons name="pin" size={20} color={location ? Colors.successText : Colors.textTertiary} />
                <View style={styles.flex}>
                  <Text style={styles.pinTitle}>{location ? (locationChanged ? 'New shop location' : 'Shop location on the map') : 'No location set'}</Text>
                  <Text style={styles.pinText} numberOfLines={2}>
                    {locationLabel || (location ? `${location.latitude.toFixed(5)}, ${location.longitude.toFixed(5)}` : 'Builders find shops by distance from their site.')}
                  </Text>
                </View>
              </View>
              <View style={styles.pinActions}>
                <Pressable
                  onPress={locateShop}
                  disabled={locating}
                  style={({ pressed }) => [styles.pinButton, pressed && styles.pressed, locating && styles.disabled]}
                  accessibilityRole="button"
                  accessibilityState={{ busy: locating }}
                >
                  {locating ? <ActivityIndicator size="small" color={Colors.primary} /> : <Ionicons name="locate" size={18} color={Colors.primaryText} />}
                  <Text style={styles.pinButtonText}>{locating ? 'Finding…' : 'Use my current location'}</Text>
                </Pressable>
                {!!location && (
                  <Pressable
                    onPress={() => Linking.openURL(mapsLink(location.latitude, location.longitude)).catch(() => {})}
                    style={styles.mapLink}
                    accessibilityRole="link"
                    accessibilityLabel="Check the location on the map"
                  >
                    <Text style={styles.link}>Check on map</Text>
                  </Pressable>
                )}
              </View>
              <Text style={styles.hint}>Stand inside your shop when you tap “Use my current location”.</Text>
            </View>
            {!!errors.location && <Text style={styles.error}>{errors.location}</Text>}
          </Section>

          {/* What you sell */}
          <Section title="What you sell" icon="pricetags-outline" onY={(y) => (sectionY.current.sell = y)}>
            <View>
              <Text style={styles.fieldLabel}>Categories *</Text>
              <View style={styles.chips}>
                {VENDOR_CATEGORIES.map((c) => {
                  const on = categories.includes(c)
                  return (
                    <Chip
                      key={c}
                      label={c}
                      selected={on}
                      role="checkbox"
                      onPress={() => {
                        clear('categories')
                        setCategories((prev) => (on ? prev.filter((x) => x !== c) : [...prev, c]))
                      }}
                    />
                  )
                })}
              </View>
              {!!errors.categories && <Text style={styles.error}>{errors.categories}</Text>}
            </View>
            <View>
              <Text style={styles.fieldLabel}>Delivers within</Text>
              <View style={styles.chips}>
                {radiusOptions.map((km) => (
                  <Chip key={km} label={`${km} km`} selected={radius === km} role="radio" onPress={() => setRadius(km)} />
                ))}
              </View>
              <Text style={styles.hint}>Builders whose site is within this distance can find your shop.</Text>
            </View>
          </Section>

          {/* Orders and delivery */}
          <Section title="Orders and delivery" icon="car-outline" onY={(y) => (sectionY.current.terms = y)}>
            <View style={styles.row}>
              <View style={styles.flex}>
                <CustomTextInput
                  label="Minimum order (₹)"
                  placeholder="No minimum"
                  value={minOrder}
                  onChangeText={(t) => {
                    setMinOrder(t.replace(/[^\d.]/g, ''))
                    clear('minOrderValue')
                  }}
                  error={errors.minOrderValue}
                  keyboardType="decimal-pad"
                  returnKeyType="next"
                  submitBehavior="submit"
                  onSubmitEditing={() => focusInput(chargeRef)}
                />
              </View>
              <View style={styles.flex}>
                <CustomTextInput
                  ref={chargeRef}
                  label="Delivery charge (₹)"
                  placeholder="Free"
                  value={charge}
                  onChangeText={(t) => {
                    setCharge(t.replace(/[^\d.]/g, ''))
                    clear('deliveryCharge')
                  }}
                  error={errors.deliveryCharge}
                  keyboardType="decimal-pad"
                />
              </View>
            </View>
            <Text style={styles.hint}>
              Builders see: {toPaise(minOrder) > 0 ? `minimum order ${formatRupees(toPaise(minOrder))}` : 'no minimum order'} ·{' '}
              {toPaise(charge) > 0 ? `delivery ${formatRupees(toPaise(charge))}` : 'free delivery'}
            </Text>
          </Section>

          {/* Payments */}
          <Section title="Payments" icon="wallet-outline" optional onY={(y) => (sectionY.current.payments = y)}>
            <CustomTextInput
              label="UPI ID"
              placeholder="shopname@okhdfcbank"
              value={upi}
              onChangeText={(t) => {
                setUpi(t.replace(/\s/g, ''))
                clear('upiId')
              }}
              error={errors.upiId}
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="email-address"
            />

            <View style={styles.bankHead}>
              <Text style={styles.subTitle}>Bank account</Text>
              {!!user?.bank && !removeBank && (
                <Pressable
                  onPress={() =>
                    Alert.alert('Remove bank details?', 'Your bank account will be removed from Xsite.', [
                      { text: 'Cancel', style: 'cancel' },
                      { text: 'Remove', style: 'destructive', onPress: () => setRemoveBank(true) },
                    ])
                  }
                  style={styles.smallButton}
                  accessibilityRole="button"
                >
                  <Text style={styles.removeText}>Remove</Text>
                </Pressable>
              )}
            </View>

            {removeBank ? (
              <View style={styles.removedBox}>
                <Text style={styles.removedText}>Bank details will be removed when you save.</Text>
                <Pressable onPress={() => setRemoveBank(false)} style={styles.smallButton} accessibilityRole="button">
                  <Text style={styles.link}>Undo</Text>
                </Pressable>
              </View>
            ) : (
              <>
                <CustomTextInput
                  label="Account holder's name"
                  placeholder="As printed in the passbook"
                  value={bankName}
                  onChangeText={(t) => {
                    setBankName(t)
                    clear('bank.name')
                  }}
                  error={errors['bank.name']}
                  autoCapitalize="words"
                  maxLength={120}
                  returnKeyType="next"
                  submitBehavior="submit"
                  onSubmitEditing={() => (changingAccount ? focusInput(accountRef) : focusInput(ifscRef))}
                />
                {changingAccount ? (
                  <CustomTextInput
                    ref={accountRef}
                    label="Account number"
                    placeholder={user?.bank ? 'Enter the new account number' : '9 to 18 digits'}
                    value={account}
                    onChangeText={(t) => {
                      setAccount(t.replace(/\D/g, '').slice(0, 18))
                      clear('bank.account')
                    }}
                    error={errors['bank.account']}
                    keyboardType="number-pad"
                    maxLength={18}
                    returnKeyType="next"
                    submitBehavior="submit"
                    onSubmitEditing={() => focusInput(ifscRef)}
                  />
                ) : (
                  <View style={styles.readOnly}>
                    <Ionicons name="card-outline" size={18} color={Colors.textSecondary} />
                    <View style={styles.flex}>
                      <Text style={styles.readOnlyLabel}>Account number</Text>
                      <Text style={styles.readOnlyValue}>•••• •••• {user?.bank?.accountLast4}</Text>
                    </View>
                    <Pressable
                      onPress={() => {
                        setChangingAccount(true)
                        setTimeout(() => focusInput(accountRef), 100)
                      }}
                      style={styles.smallButton}
                      accessibilityRole="button"
                      accessibilityLabel="Change account number"
                    >
                      <Text style={styles.link}>Change</Text>
                    </Pressable>
                  </View>
                )}
                <CustomTextInput
                  ref={ifscRef}
                  label="IFSC"
                  placeholder="HDFC0001234"
                  value={ifsc}
                  onChangeText={(t) => {
                    setIfsc(t.replace(/\s/g, '').toUpperCase().slice(0, 11))
                    clear('bank.ifsc')
                  }}
                  error={errors['bank.ifsc']}
                  autoCapitalize="characters"
                  autoCorrect={false}
                  maxLength={11}
                />
              </>
            )}
            <View style={styles.secure}>
              <Ionicons name="shield-checkmark-outline" size={16} color={Colors.successText} />
              <Text style={styles.secureText}>The full account number is never shown in the app after you save it.</Text>
            </View>
          </Section>
        </ScrollView>

        <View style={styles.footer}>
          {errorCount > 0 && (
            <Text style={styles.footerError} accessibilityLiveRegion="polite">
              {errorCount === 1 ? '1 thing to fix above' : `${errorCount} things to fix above`}
            </Text>
          )}
          <Pressable
            onPress={save}
            disabled={!dirty || saving}
            style={({ pressed }) => [styles.saveButton, (!dirty || saving) && styles.saveDisabled, pressed && styles.pressed]}
            accessibilityRole="button"
            accessibilityState={{ disabled: !dirty || saving, busy: saving }}
          >
            {saving && <ActivityIndicator color={Colors.onPrimary} />}
            <Text style={styles.saveText}>{saving ? 'Saving…' : dirty ? 'Save changes' : 'No changes'}</Text>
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
  onY,
  children,
}: {
  title: string
  icon: keyof typeof Ionicons.glyphMap
  optional?: boolean
  onY: (y: number) => void
  children: React.ReactNode
}) {
  return (
    <View style={styles.section} onLayout={(e) => onY(e.nativeEvent.layout.y)}>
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

function Chip({ label, selected, role, onPress }: { label: string; selected: boolean; role: 'radio' | 'checkbox'; onPress: () => void }) {
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [styles.chip, selected && styles.chipOn, pressed && !selected && styles.chipPressed]}
      accessibilityRole={role}
      accessibilityState={{ checked: selected }}
    >
      {selected && <Ionicons name="checkmark" size={14} color={Colors.onPrimary} />}
      <Text style={[styles.chipText, selected && styles.chipTextOn]}>{label}</Text>
    </Pressable>
  )
}

const styles = themed(() =>
  StyleSheet.create({
    safe: { flex: 1, backgroundColor: Colors.background },
    flex: { flex: 1 },
    topBar: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: Spacing.xs, minHeight: 48 },
    backButton: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
    topTitle: { ...Type.headline, color: Colors.textPrimary },
    content: { padding: Spacing.md, paddingTop: Spacing.xs, gap: Spacing.md, paddingBottom: Spacing.lg },
    section: { borderRadius: Radius.xl, borderWidth: 1, borderColor: Colors.border, backgroundColor: Colors.surface },
    sectionHead: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm, paddingHorizontal: Spacing.md, paddingTop: Spacing.md },
    sectionIcon: { width: 32, height: 32, borderRadius: Radius.md, alignItems: 'center', justifyContent: 'center', backgroundColor: Colors.primaryLight },
    sectionTitle: { flex: 1, ...Type.headline, color: Colors.textPrimary },
    optional: { ...Type.caption1, fontWeight: '600', color: Colors.textSecondary, paddingHorizontal: 8, paddingVertical: 2, borderRadius: Radius.full, backgroundColor: Colors.fill },
    sectionBody: { padding: Spacing.md, gap: Spacing.md },
    row: { flexDirection: 'row', gap: Spacing.sm },
    pinItem: { width: 120 },
    fieldLabel: { fontSize: 15, fontWeight: '600', color: Colors.textPrimary, marginBottom: 8 },
    subTitle: { ...Type.subhead, fontWeight: '700', color: Colors.textPrimary },
    hint: { ...Type.footnote, color: Colors.textSecondary, marginTop: -Spacing.xs },
    error: { ...Type.footnote, color: Colors.errorText, marginTop: 6 },
    link: { ...Type.subhead, fontWeight: '700', color: Colors.primaryText },
    pressed: { opacity: 0.8 },
    disabled: { opacity: 0.6 },
    readOnly: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Spacing.sm,
      minHeight: 56,
      paddingHorizontal: Spacing.md,
      borderRadius: Radius.md,
      backgroundColor: Colors.fill,
    },
    readOnlyLabel: { ...Type.caption1, color: Colors.textSecondary },
    readOnlyValue: { ...Type.callout, fontWeight: '600', color: Colors.textPrimary, fontVariant: ['tabular-nums'] },
    pinCard: { gap: Spacing.sm, padding: Spacing.md, borderRadius: Radius.lg, borderWidth: 1, borderColor: Colors.border, backgroundColor: Colors.background },
    pinCardError: { borderColor: Colors.errorText },
    pinTop: { flexDirection: 'row', gap: Spacing.sm },
    pinTitle: { ...Type.subhead, fontWeight: '700', color: Colors.textPrimary },
    pinText: { ...Type.footnote, color: Colors.textSecondary, fontVariant: ['tabular-nums'] },
    pinActions: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm, flexWrap: 'wrap' },
    pinButton: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      minHeight: 44,
      paddingHorizontal: Spacing.md,
      borderRadius: Radius.lg,
      borderWidth: 1,
      borderColor: Colors.primaryBorder,
      backgroundColor: Colors.primaryLight,
    },
    pinButtonText: { ...Type.subhead, fontWeight: '700', color: Colors.primaryText },
    mapLink: { minHeight: 44, justifyContent: 'center', paddingHorizontal: Spacing.xs },
    chips: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.xs },
    chip: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      minHeight: 44,
      paddingHorizontal: 14,
      borderRadius: Radius.full,
      borderWidth: 1,
      borderColor: Colors.fillStrong,
      backgroundColor: Colors.surface,
    },
    chipOn: { backgroundColor: Colors.primary, borderColor: Colors.primary },
    chipPressed: { backgroundColor: Colors.fill },
    chipText: { ...Type.subhead, fontWeight: '600', color: Colors.textPrimary },
    chipTextOn: { color: Colors.onPrimary },
    bankHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: -Spacing.xs },
    smallButton: { minHeight: 44, minWidth: 44, alignItems: 'center', justifyContent: 'center', paddingHorizontal: Spacing.xs },
    removeText: { ...Type.subhead, fontWeight: '700', color: Colors.errorText },
    removedBox: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm, paddingLeft: Spacing.md, borderRadius: Radius.md, backgroundColor: Colors.errorLight },
    removedText: { flex: 1, ...Type.footnote, color: Colors.errorText },
    secure: { flexDirection: 'row', alignItems: 'center', gap: 6 },
    secureText: { flex: 1, ...Type.footnote, color: Colors.textSecondary },
    footer: {
      paddingHorizontal: Spacing.md,
      paddingVertical: Spacing.sm,
      gap: Spacing.xs,
      backgroundColor: Colors.surfaceElevated,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: Colors.separator,
    },
    footerError: { ...Type.footnote, fontWeight: '600', color: Colors.errorText, textAlign: 'center' },
    saveButton: { flexDirection: 'row', gap: Spacing.xs, alignItems: 'center', justifyContent: 'center', minHeight: 52, borderRadius: Radius.lg, backgroundColor: Colors.primary },
    saveDisabled: { opacity: 0.5 },
    saveText: { ...Type.headline, color: Colors.onPrimary },
  })
)
