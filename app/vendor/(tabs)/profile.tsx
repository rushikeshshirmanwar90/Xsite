import { signalError, signalSuccess } from '@/components/auth/AuthUI'
import CustomTextInput from '@/components/common/CustomTextInput'
import GoLiveBanner from '@/components/vendor/GoLiveBanner'
import { useTabBarSpace } from '@/components/tabBarMetrics'
import { Colors, Radius, Spacing, Type, themed } from '@/constants/theme'
import { GSTIN_FORMAT } from '@/constants/vendor'
import { useAuth } from '@/contexts/AuthContext'
import { updateVendorProfile } from '@/functions/vendor'
import { formatRupees } from '@/functions/vendorStock'
import { VENDOR_PROFILE_EDIT } from '@/constants/vendorRoutes'
import { Ionicons } from '@expo/vector-icons'
import Constants from 'expo-constants'
import { useLocalSearchParams, useRouter } from 'expo-router'
import React, { useEffect, useRef, useState } from 'react'
import { ActivityIndicator, Alert, Pressable, RefreshControl, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { toast } from 'sonner-native'

type IoniconName = keyof typeof Ionicons.glyphMap

// The TextInput ref type in these typings has no focus(); the instance does
const focusField = (ref: React.RefObject<TextInput | null>) =>
  (ref.current as unknown as { focus?: () => void } | null)?.focus?.()

const STATUS_CHIP: Record<string, { label: string; icon: IoniconName; tone: 'success' | 'warning' | 'error' }> = {
  active: { label: 'Live', icon: 'checkmark-circle', tone: 'success' },
  setup: { label: 'Not live yet', icon: 'time-outline', tone: 'warning' },
  suspended: { label: 'Suspended', icon: 'ban-outline', tone: 'error' },
}

const Row = ({ icon, label, value }: { icon: IoniconName; label: string; value?: string | null }) => (
  <View style={styles.row} accessible accessibilityLabel={`${label}: ${value || 'not set'}`}>
    <View style={styles.rowIcon}>
      <Ionicons name={icon} size={18} color={Colors.primaryText} />
    </View>
    <View style={styles.rowText}>
      <Text style={styles.rowLabel}>{label}</Text>
      <Text style={styles.rowValue}>{value || '—'}</Text>
    </View>
  </View>
)

// Vendor Profile (Xsite-Vendor-Plan.md steps 6 and 13): whether the shop is live
// and what's left to do, the GSTIN that takes it live, what builders see, shop
// details, payment and delivery terms, and Log out. Everything except the GSTIN
// is edited on /vendor/profile-edit.
export default function VendorProfile() {
  const router = useRouter()
  const { user, logout, forceRefresh } = useAuth()
  const { focus } = useLocalSearchParams<{ focus?: string }>()
  const tabBarSpace = useTabBarSpace()
  const gstinRef = useRef<TextInput>(null)
  const scrollRef = useRef<React.ComponentRef<typeof ScrollView>>(null)
  const gstinY = useRef(0)

  const [refreshing, setRefreshing] = useState(false)
  const [editingGstin, setEditingGstin] = useState(!user?.gstin)
  const [gstin, setGstin] = useState('')
  const [gstinError, setGstinError] = useState('')
  const [saving, setSaving] = useState(false)
  const [loggingOut, setLoggingOut] = useState(false)

  const status: string = user?.status ?? 'setup'
  const chip = STATUS_CHIP[status] ?? STATUS_CHIP.setup
  const version = Constants.expoConfig?.version
  const address = user?.address
  const categories: string[] = Array.isArray(user?.categories) ? user.categories : []
  const isLive = status === 'active'
  const minOrder = Number(user?.minOrderValue ?? 0)
  const deliveryCharge = Number(user?.deliveryCharge ?? 0)

  const checklist: { label: string; done: boolean; icon: IoniconName }[] = [
    { label: 'Shop details added', done: true, icon: 'storefront-outline' },
    { label: 'Shop location set', done: !!user?.location, icon: 'location-outline' },
    { label: 'Email verified', done: user?.emailVerified !== false, icon: 'mail-outline' },
    { label: 'GSTIN added', done: !!user?.gstin, icon: 'document-text-outline' },
  ]

  // "Add your GSTIN to go live": open the GSTIN box on this screen
  const startGstinEdit = () => {
    setEditingGstin(true)
    scrollRef.current?.scrollTo({ y: Math.max(0, gstinY.current - Spacing.sm), animated: true })
    setTimeout(() => focusField(gstinRef), 250)
  }

  // Opened from the Home banner: go straight to the GSTIN field
  useEffect(() => {
    if (focus !== 'gstin') return
    let focusTimer: ReturnType<typeof setTimeout> | undefined
    // After the screen has settled: show the field, then focus it once it renders
    const showTimer = setTimeout(() => {
      setEditingGstin(true)
      focusTimer = setTimeout(() => focusField(gstinRef), 60)
    }, 300)
    return () => {
      clearTimeout(showTimer)
      if (focusTimer) clearTimeout(focusTimer)
    }
  }, [focus])

  const onRefresh = async () => {
    setRefreshing(true)
    try {
      await forceRefresh()
    } finally {
      setRefreshing(false)
    }
  }

  const saveGstin = async () => {
    const value = gstin.trim().toUpperCase()
    if (!GSTIN_FORMAT.test(value)) {
      const message = 'A GSTIN has 15 characters, like 27ABCDE1234F1Z5. Check it against your GST certificate.'
      setGstinError(message)
      signalError(message)
      return
    }

    setSaving(true)
    try {
      const result = await updateVendorProfile({ gstin: value })
      if (!result.success) {
        // GSTIN problems (typo, another state, already used) belong under the field
        if (result.field === 'gstin' || result.field === 'address.state') {
          setGstinError(result.error)
          signalError(result.error)
        } else {
          toast.error(result.error)
        }
        return
      }
      // Re-read the shop so Home and the banner update too
      await forceRefresh()
      setGstin('')
      setEditingGstin(false)
      if (result.data.wentLive) {
        signalSuccess('Your shop is now live')
        toast.success('Your shop is live. Builders near you can find it now.')
      } else {
        signalSuccess('GSTIN saved')
        toast.success(result.message || 'GSTIN saved')
      }
    } finally {
      setSaving(false)
    }
  }

  const confirmLogout = () => {
    Alert.alert('Log out?', 'You will need your email and password to log in again.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Log out',
        style: 'destructive',
        onPress: async () => {
          setLoggingOut(true)
          try {
            await logout()
          } catch (error) {
            console.error('Vendor logout error:', error)
            toast.error("Couldn't log out. Please try again.")
            setLoggingOut(false)
          }
        },
      },
    ])
  }

  const initials =
    String(user?.shopName || '?')
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((w: string) => w[0])
      .join('')
      .toUpperCase() || '?'

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'left', 'right']}>
      <ScrollView
        ref={scrollRef}
        contentContainerStyle={[styles.content, { paddingBottom: tabBarSpace + Spacing.md }]}
        keyboardShouldPersistTaps="handled"
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={Colors.primary} colors={[Colors.primary]} />}
      >
        <Text style={styles.screenTitle} accessibilityRole="header">Profile</Text>

        {/* Identity */}
        <View style={[styles.card, styles.identity]}>
          <View style={styles.avatar} importantForAccessibility="no-hide-descendants" accessibilityElementsHidden>
            <Text style={styles.avatarText}>{initials}</Text>
          </View>
          <View style={styles.identityText}>
            <Text style={styles.shopName} numberOfLines={2}>{user?.shopName || 'My Shop'}</Text>
            {!!user?.ownerName && <Text style={styles.ownerName}>{user.ownerName}</Text>}
            <View style={[styles.statusChip, styles[`chip_${chip.tone}`]]}>
              <Ionicons name={chip.icon} size={13} color={chipColor(chip.tone)} />
              <Text style={[styles.statusText, { color: chipColor(chip.tone) }]}>{chip.label}</Text>
            </View>
          </View>
        </View>

        {/* Live or not, and what's left (moved from Home) */}
        <View style={styles.bannerWrap}>
          <GoLiveBanner
            status={status}
            blocker={user?.goLiveBlocker}
            deliveryRadiusKm={user?.deliveryRadiusKm}
            onPress={() => {
              if (!user?.gstin) startGstinEdit()
            }}
          />
        </View>

        {!isLive && (
          <>
            <Text style={styles.sectionHeading} accessibilityRole="header">Getting ready</Text>
            <View style={styles.card}>
              {checklist.map((item, i) => (
                <View
                  key={item.label}
                  style={[styles.checkRow, i < checklist.length - 1 && styles.checkRowDivider]}
                  accessible
                  accessibilityLabel={`${item.label}: ${item.done ? 'done' : 'not done yet'}`}
                >
                  <Ionicons name={item.icon} size={20} color={Colors.textSecondary} />
                  <Text style={[styles.checkLabel, !item.done && styles.checkLabelTodo]}>{item.label}</Text>
                  <Ionicons
                    name={item.done ? 'checkmark-circle' : 'ellipse-outline'}
                    size={22}
                    color={item.done ? Colors.successText : Colors.textTertiary}
                  />
                </View>
              ))}
            </View>
          </>
        )}

        {/* GSTIN: what takes the shop live (plan D3) */}
        <Text
          style={styles.sectionHeading}
          accessibilityRole="header"
          onLayout={(e) => {
            gstinY.current = e.nativeEvent.layout.y
          }}
        >
          GST registration
        </Text>
        <View style={[styles.card, styles.padded]}>
          {editingGstin ? (
            <>
              <CustomTextInput
                ref={gstinRef}
                label="GSTIN"
                placeholder="27ABCDE1234F1Z5"
                hint={
                  user?.gstin
                    ? 'Enter the new GSTIN. It must be registered in your shop\'s state.'
                    : 'Builders can see your shop once a valid GSTIN is saved.'
                }
                value={gstin}
                onChangeText={(t) => {
                  setGstin(t.replace(/\s/g, '').toUpperCase().slice(0, 15))
                  setGstinError('')
                }}
                error={gstinError}
                autoCapitalize="characters"
                autoCorrect={false}
                maxLength={15}
                returnKeyType="done"
                onSubmitEditing={saving ? undefined : saveGstin}
                inputStyle={styles.gstinInput}
              />
              <View style={styles.gstinActions}>
                {!!user?.gstin && (
                  <Pressable
                    onPress={() => {
                      setEditingGstin(false)
                      setGstin('')
                      setGstinError('')
                    }}
                    style={({ pressed }) => [styles.secondaryButton, pressed && styles.pressed]}
                    accessibilityRole="button"
                    disabled={saving}
                  >
                    <Text style={styles.secondaryButtonText}>Cancel</Text>
                  </Pressable>
                )}
                <Pressable
                  onPress={saveGstin}
                  disabled={saving}
                  style={({ pressed }) => [styles.primaryButton, pressed && styles.pressed, saving && styles.disabled]}
                  accessibilityRole="button"
                  accessibilityState={{ busy: saving, disabled: saving }}
                >
                  {saving && <ActivityIndicator size="small" color={Colors.onPrimary} />}
                  <Text style={styles.primaryButtonText}>{saving ? 'Saving…' : 'Save GSTIN'}</Text>
                </Pressable>
              </View>
            </>
          ) : (
            <View style={styles.gstinSaved}>
              <View style={styles.rowText}>
                <Text style={styles.rowLabel}>GSTIN</Text>
                <Text style={[styles.rowValue, styles.gstinValue]}>{user?.gstin}</Text>
              </View>
              <Pressable
                onPress={() => {
                  setEditingGstin(true)
                  setTimeout(() => focusField(gstinRef), 100)
                }}
                hitSlop={8}
                style={({ pressed }) => [styles.linkButton, pressed && styles.pressed]}
                accessibilityRole="button"
                accessibilityLabel="Change GSTIN"
              >
                <Text style={styles.linkText}>Change</Text>
              </Pressable>
            </View>
          )}
        </View>

        {/* What builders see (moved from Home) */}
        <View style={styles.headingRow}>
          <Text style={[styles.sectionHeading, styles.headingInRow]} accessibilityRole="header">What builders see</Text>
          <Pressable
            onPress={() => router.push(VENDOR_PROFILE_EDIT)}
            style={styles.headingLink}
            accessibilityRole="button"
            accessibilityLabel="Edit what builders see"
          >
            <Text style={styles.linkText}>Edit</Text>
            <Ionicons name="chevron-forward" size={16} color={Colors.primaryText} />
          </Pressable>
        </View>
        <View style={[styles.card, styles.builderCard]}>
          <View style={styles.builderRow}>
            <Ionicons name="navigate-outline" size={18} color={Colors.primaryText} />
            <Text style={styles.builderText}>
              Delivers within {user?.deliveryRadiusKm ?? 15} km
              {user?.address?.city ? ` of ${user.address.city}` : ''}
            </Text>
          </View>
          <View style={styles.builderRow}>
            <Ionicons name="bag-check-outline" size={18} color={Colors.primaryText} />
            <Text style={styles.builderText}>{minOrder > 0 ? `Minimum order ${formatRupees(minOrder)}` : 'No minimum order'}</Text>
          </View>
          <View style={styles.builderRow}>
            <Ionicons name="car-outline" size={18} color={Colors.primaryText} />
            <Text style={styles.builderText}>{deliveryCharge > 0 ? `Delivery ${formatRupees(deliveryCharge)}` : 'Free delivery'}</Text>
          </View>
          {categories.length > 0 ? (
            <View style={styles.catChips}>
              {categories.map((c) => (
                <View key={c} style={styles.catChip}>
                  <Text style={styles.catChipText}>{c}</Text>
                </View>
              ))}
            </View>
          ) : (
            <Text style={styles.builderMuted}>No categories chosen yet.</Text>
          )}
        </View>

        {/* Shop details */}
        <Text style={styles.sectionHeading} accessibilityRole="header">Shop details</Text>
        <View style={[styles.card, styles.rows]}>
          <Row icon="call-outline" label="Mobile" value={user?.phoneNumber} />
          <View style={styles.divider} />
          <Row icon="mail-outline" label="Email (log in)" value={user?.email} />
          <View style={styles.divider} />
          <Row
            icon="location-outline"
            label="Address"
            value={address ? [address.line, address.city, `${address.state ?? ''} ${address.pincode ?? ''}`.trim()].filter(Boolean).join(', ') : null}
          />
          <View style={styles.divider} />
          <Row icon="navigate-outline" label="Delivers within" value={`${user?.deliveryRadiusKm ?? 15} km`} />
          <View style={styles.divider} />
          <Row icon="pricetags-outline" label="Sells" value={categories.join(', ')} />
        </View>

        {/* Orders and payments (step 13) */}
        <Text style={styles.sectionHeading} accessibilityRole="header">Orders and payments</Text>
        <View style={[styles.card, styles.rows]}>
          <Row
            icon="bag-check-outline"
            label="Minimum order"
            value={Number(user?.minOrderValue ?? 0) > 0 ? formatRupees(Number(user.minOrderValue)) : 'No minimum'}
          />
          <View style={styles.divider} />
          <Row
            icon="car-outline"
            label="Delivery charge"
            value={Number(user?.deliveryCharge ?? 0) > 0 ? formatRupees(Number(user.deliveryCharge)) : 'Free delivery'}
          />
          <View style={styles.divider} />
          <Row icon="qr-code-outline" label="UPI ID" value={user?.upiId || 'Not added'} />
          <View style={styles.divider} />
          <Row
            icon="card-outline"
            label="Bank account"
            value={user?.bank ? `•••• ${user.bank.accountLast4}${user.bank.ifsc ? ` · ${user.bank.ifsc}` : ''}` : 'Not added'}
          />
        </View>

        <Pressable
          onPress={() => router.push(VENDOR_PROFILE_EDIT)}
          style={({ pressed }) => [styles.editButton, pressed && styles.pressed]}
          accessibilityRole="button"
        >
          <Ionicons name="create-outline" size={20} color={Colors.primaryText} />
          <Text style={styles.editText}>Edit shop details</Text>
        </Pressable>

        <Pressable
          style={({ pressed }) => [styles.logoutButton, pressed && styles.pressed]}
          onPress={confirmLogout}
          disabled={loggingOut}
          accessibilityRole="button"
          accessibilityLabel="Log out"
          accessibilityState={{ busy: loggingOut, disabled: loggingOut }}
        >
          {loggingOut ? <ActivityIndicator color={Colors.errorText} /> : <Ionicons name="log-out-outline" size={20} color={Colors.errorText} />}
          <Text style={styles.logoutText}>{loggingOut ? 'Logging out…' : 'Log out'}</Text>
        </Pressable>

        {!!version && <Text style={styles.version}>xsite v{version}</Text>}
      </ScrollView>
    </SafeAreaView>
  )
}

const chipColor = (tone: 'success' | 'warning' | 'error') =>
  tone === 'success' ? Colors.successText : tone === 'warning' ? Colors.warningText : Colors.errorText

const styles = themed(() =>
  StyleSheet.create({
    safe: { flex: 1, backgroundColor: Colors.background },
    content: { padding: Spacing.md, paddingTop: Spacing.sm },
    screenTitle: { ...Type.title1, color: Colors.textPrimary, marginBottom: Spacing.md },
    card: {
      backgroundColor: Colors.surface,
      borderRadius: Radius.xl,
      borderWidth: 1,
      borderColor: Colors.border,
    },
    padded: { padding: Spacing.md },
    identity: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md, padding: Spacing.md },
    avatar: {
      width: 60,
      height: 60,
      borderRadius: Radius.lg,
      backgroundColor: Colors.primary,
      alignItems: 'center',
      justifyContent: 'center',
    },
    avatarText: { fontSize: 22, fontWeight: '700', color: Colors.onPrimary },
    identityText: { flex: 1, minWidth: 0 },
    shopName: { ...Type.title3, color: Colors.textPrimary },
    ownerName: { ...Type.subhead, color: Colors.textSecondary, marginTop: 2 },
    statusChip: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      alignSelf: 'flex-start',
      marginTop: Spacing.xs,
      paddingHorizontal: 8,
      paddingVertical: 3,
      borderRadius: Radius.full,
      borderWidth: 1,
    },
    chip_success: { backgroundColor: Colors.successLight, borderColor: Colors.successBorder },
    chip_warning: { backgroundColor: Colors.warningLight, borderColor: Colors.warningBorder },
    chip_error: { backgroundColor: Colors.errorLight, borderColor: Colors.errorBorder },
    statusText: { ...Type.caption1, fontWeight: '700' },
    bannerWrap: { marginTop: Spacing.md },
    checkRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm, minHeight: 52, paddingHorizontal: Spacing.md },
    checkRowDivider: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: Colors.separator },
    checkLabel: { ...Type.callout, color: Colors.textPrimary, flex: 1 },
    checkLabelTodo: { fontWeight: '600' },
    headingRow: { flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between' },
    headingInRow: { flex: 1 },
    headingLink: { flexDirection: 'row', alignItems: 'center', minHeight: 44, paddingLeft: Spacing.sm },
    builderCard: { padding: Spacing.md, gap: Spacing.sm },
    builderRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.xs + 2 },
    builderText: { ...Type.callout, color: Colors.textPrimary, flex: 1 },
    builderMuted: { ...Type.subhead, color: Colors.textSecondary },
    catChips: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.xs },
    catChip: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: Radius.full, backgroundColor: Colors.primaryLight },
    catChipText: { ...Type.footnote, fontWeight: '600', color: Colors.primaryText },
    sectionHeading: {
      ...Type.footnote,
      fontWeight: '700',
      color: Colors.textSecondary,
      textTransform: 'uppercase',
      letterSpacing: 0.5,
      marginTop: Spacing.lg,
      marginBottom: Spacing.xs + 2,
      marginLeft: Spacing.xxs,
    },
    gstinInput: { letterSpacing: 1, fontVariant: ['tabular-nums'] },
    gstinActions: { flexDirection: 'row', justifyContent: 'flex-end', gap: Spacing.sm, marginTop: Spacing.md },
    primaryButton: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: Spacing.xs,
      minHeight: 48,
      paddingHorizontal: Spacing.md + 4,
      borderRadius: Radius.lg,
      backgroundColor: Colors.primary,
    },
    primaryButtonText: { ...Type.callout, fontWeight: '700', color: Colors.onPrimary },
    secondaryButton: {
      minHeight: 48,
      paddingHorizontal: Spacing.md,
      borderRadius: Radius.lg,
      alignItems: 'center',
      justifyContent: 'center',
    },
    secondaryButtonText: { ...Type.callout, fontWeight: '600', color: Colors.primaryText },
    disabled: { opacity: 0.7 },
    gstinSaved: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm },
    gstinValue: { letterSpacing: 1, fontVariant: ['tabular-nums'] },
    linkButton: { minHeight: 44, minWidth: 44, alignItems: 'center', justifyContent: 'center', paddingHorizontal: Spacing.xs },
    linkText: { ...Type.callout, fontWeight: '600', color: Colors.primaryText },
    rows: { paddingHorizontal: Spacing.md },
    row: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md, minHeight: 60, paddingVertical: Spacing.sm },
    rowIcon: {
      width: 36,
      height: 36,
      borderRadius: Radius.md,
      backgroundColor: Colors.primaryLight,
      alignItems: 'center',
      justifyContent: 'center',
    },
    rowText: { flex: 1, minWidth: 0 },
    rowLabel: { ...Type.caption1, color: Colors.textSecondary },
    rowValue: { ...Type.callout, fontWeight: '500', color: Colors.textPrimary, marginTop: 2 },
    divider: { height: StyleSheet.hairlineWidth, backgroundColor: Colors.separator, marginLeft: 36 + Spacing.md },
    hint: { ...Type.footnote, color: Colors.textSecondary, marginTop: Spacing.sm, marginHorizontal: Spacing.xxs },
    pressed: { opacity: 0.8 },
    editButton: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: Spacing.sm,
      minHeight: 52,
      marginTop: Spacing.md,
      borderRadius: Radius.lg,
      backgroundColor: Colors.primaryLight,
      borderWidth: 1,
      borderColor: Colors.primaryBorder,
    },
    editText: { ...Type.callout, fontWeight: '700', color: Colors.primaryText },
    logoutButton: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: Spacing.sm,
      minHeight: 52,
      marginTop: Spacing.xl,
      borderRadius: Radius.lg,
      backgroundColor: Colors.errorLight,
      borderWidth: 1,
      borderColor: Colors.errorBorder,
    },
    logoutText: { ...Type.callout, fontWeight: '600', color: Colors.errorText },
    version: { textAlign: 'center', ...Type.caption1, color: Colors.textTertiary, marginTop: Spacing.md },
  })
)
