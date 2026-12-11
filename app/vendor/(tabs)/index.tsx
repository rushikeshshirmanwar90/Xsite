import { useTabBarSpace } from '@/components/tabBarMetrics'
import GoLiveBanner from '@/components/vendor/GoLiveBanner'
import { Colors, Radius, Spacing, Type, themed } from '@/constants/theme'
import { vendorProfileHref } from '@/constants/vendorRoutes'
import { useAuth } from '@/contexts/AuthContext'
import { Ionicons } from '@expo/vector-icons'
import { useRouter } from 'expo-router'
import React, { useState } from 'react'
import { RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'

type IoniconName = keyof typeof Ionicons.glyphMap

// Vendor Home (Xsite-Vendor-Plan.md step 6). Phase 1 shows whether builders can
// see the shop and what's left to go live; order and stock counts come in step 13.
export default function VendorHome() {
  const router = useRouter()
  const { user, forceRefresh } = useAuth()
  const tabBarSpace = useTabBarSpace()
  const [refreshing, setRefreshing] = useState(false)

  const status: string | undefined = user?.status
  const isLive = status === 'active'
  const categories: string[] = Array.isArray(user?.categories) ? user.categories : []

  // Re-reads /api/vendor/me, e.g. after going live
  const onRefresh = async () => {
    setRefreshing(true)
    try {
      await forceRefresh()
    } finally {
      setRefreshing(false)
    }
  }

  const checklist: { label: string; done: boolean; icon: IoniconName }[] = [
    { label: 'Shop details added', done: true, icon: 'storefront-outline' },
    { label: 'Shop location set', done: !!user?.location, icon: 'location-outline' },
    { label: 'Email verified', done: user?.emailVerified !== false, icon: 'mail-outline' },
    { label: 'GSTIN added', done: !!user?.gstin, icon: 'document-text-outline' },
  ]

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'left', 'right']}>
      <ScrollView
        contentContainerStyle={[styles.content, { paddingBottom: tabBarSpace + Spacing.md }]}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={Colors.primary} colors={[Colors.primary]} />}
      >
        <Text style={styles.caption}>Your shop</Text>
        <Text style={styles.shopName} accessibilityRole="header" numberOfLines={2}>
          {user?.shopName || 'My Shop'}
        </Text>
        {!!user?.ownerName && <Text style={styles.owner}>{user.ownerName}</Text>}

        <View style={styles.section}>
          <GoLiveBanner
            status={status}
            blocker={user?.goLiveBlocker}
            deliveryRadiusKm={user?.deliveryRadiusKm}
            onPress={() => router.push(vendorProfileHref('gstin'))}
          />
        </View>

        {/* What's left before going live */}
        {!isLive && (
          <View style={styles.section}>
            <Text style={styles.heading} accessibilityRole="header">Getting ready</Text>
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
          </View>
        )}

        {/* What builders see */}
        <View style={styles.section}>
          <Text style={styles.heading} accessibilityRole="header">What builders see</Text>
          <View style={[styles.card, styles.summary]}>
            <View style={styles.summaryRow}>
              <Ionicons name="navigate-outline" size={18} color={Colors.primaryText} />
              <Text style={styles.summaryText}>
                Delivers within {user?.deliveryRadiusKm ?? 15} km
                {user?.address?.city ? ` of ${user.address.city}` : ''}
              </Text>
            </View>
            {categories.length > 0 ? (
              <View style={styles.chips}>
                {categories.map((c) => (
                  <View key={c} style={styles.chip}>
                    <Text style={styles.chipText}>{c}</Text>
                  </View>
                ))}
              </View>
            ) : (
              <Text style={styles.muted}>No categories chosen yet.</Text>
            )}
          </View>
        </View>

        <View style={styles.section}>
          <View style={[styles.card, styles.next]}>
            <Ionicons name="sparkles-outline" size={20} color={Colors.primaryText} />
            <Text style={styles.nextText}>
              Products, stock and builder orders arrive in the next updates of Xsite for shops.
            </Text>
          </View>
        </View>
      </ScrollView>
    </SafeAreaView>
  )
}

const styles = themed(() =>
  StyleSheet.create({
    safe: { flex: 1, backgroundColor: Colors.background },
    content: { padding: Spacing.md, paddingTop: Spacing.sm },
    caption: { ...Type.footnote, fontWeight: '600', color: Colors.textSecondary, textTransform: 'uppercase', letterSpacing: 0.5 },
    shopName: { ...Type.title1, color: Colors.textPrimary, marginTop: 2 },
    owner: { ...Type.subhead, color: Colors.textSecondary, marginTop: 2 },
    section: { marginTop: Spacing.lg - 4 },
    heading: {
      ...Type.footnote,
      fontWeight: '700',
      color: Colors.textSecondary,
      textTransform: 'uppercase',
      letterSpacing: 0.5,
      marginBottom: Spacing.xs + 2,
      marginLeft: Spacing.xxs,
    },
    card: {
      backgroundColor: Colors.surface,
      borderRadius: Radius.xl,
      borderWidth: 1,
      borderColor: Colors.border,
    },
    checkRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Spacing.sm,
      minHeight: 52,
      paddingHorizontal: Spacing.md,
    },
    checkRowDivider: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: Colors.separator },
    checkLabel: { ...Type.callout, color: Colors.textPrimary, flex: 1 },
    checkLabelTodo: { fontWeight: '600' },
    summary: { padding: Spacing.md, gap: Spacing.sm },
    summaryRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.xs + 2 },
    summaryText: { ...Type.callout, color: Colors.textPrimary, flex: 1 },
    chips: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.xs },
    chip: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: Radius.full, backgroundColor: Colors.primaryLight },
    chipText: { ...Type.footnote, fontWeight: '600', color: Colors.primaryText },
    muted: { ...Type.subhead, color: Colors.textSecondary },
    next: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm, padding: Spacing.md, backgroundColor: Colors.fill, borderColor: Colors.fill },
    nextText: { ...Type.subhead, color: Colors.textSecondary, flex: 1 },
  })
)
