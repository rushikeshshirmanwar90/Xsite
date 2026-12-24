import CustomerEmptyState from '@/components/customer/CustomerEmptyState'
import PropertyCard, { PropertyCardSkeleton } from '@/components/customer/PropertyCard'
import { CUSTOMER_UPDATES, customerPropertyHref } from '@/constants/customerRoutes'
import { Colors, Radius, Spacing, themed } from '@/constants/theme'
import { useAuth } from '@/contexts/AuthContext'
import { customerErrorMessage, getMyProperties, getMyUpdates, relativeTime } from '@/services/customerService'
import type { CustomerUpdate, OwnedProperty } from '@/types/customer'
import { Ionicons } from '@expo/vector-icons'
import { Image } from 'expo-image'
import { type Href, router, useFocusEffect } from 'expo-router'
import React, { useCallback, useState } from 'react'
import { rawText, Text, tr } from '@/i18n/native';
import { Pressable, RefreshControl, ScrollView, StyleSheet, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'

const PROFILE_HREF = '/customer/profile' as Href

const greetingFor = (d = new Date()) => {
  const h = d.getHours()
  return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening'
}

// "My Home" for customers: the latest site update, then every flat/house they own with its progress.
export default function CustomerHome() {
  const { user, forceRefresh } = useAuth()
  const [properties, setProperties] = useState<OwnedProperty[] | null>(null)
  const [latest, setLatest] = useState<CustomerUpdate | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [refreshing, setRefreshing] = useState(false)

  const load = useCallback(async () => {
    try {
      const [homes, updates] = await Promise.all([
        getMyProperties(),
        // The teaser is a nice-to-have: never fail the screen because of it
        getMyUpdates({ page: 1 }).catch(() => null),
      ])
      setProperties(homes)
      setLatest(updates?.items[0] ?? null)
      setError(null)
    } catch (e) {
      setError(customerErrorMessage(e, "We couldn't load your homes. Check your connection and try again."))
    }
  }, [])

  // Reload each time the tab is opened, so a newly linked home or update shows up
  useFocusEffect(
    useCallback(() => {
      load()
    }, [load])
  )

  const onRefresh = useCallback(async () => {
    setRefreshing(true)
    try {
      await Promise.all([load(), forceRefresh()])
    } finally {
      setRefreshing(false)
    }
  }, [load, forceRefresh])

  const retry = () => {
    setError(null)
    setProperties(null)
    load()
  }

  const builder = user?.builderName || 'your builder'
  const count = properties?.length ?? 0
  const loading = properties === null && !error

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={Colors.primary} colors={[Colors.primary]} />
        }
      >
        {/* Header */}
        <Text style={styles.overline}>{greetingFor()}</Text>
        <Text style={styles.greeting} accessibilityRole="header" numberOfLines={1}>
          {rawText(user?.firstName) || 'Welcome'}
        </Text>
        {!!user?.builderName && (
          <View style={styles.builderRow}>
            <Ionicons name="business-outline" size={14} color={Colors.textSecondary} />
            <Text style={styles.builderText} numberOfLines={1}>Built by {rawText(user.builderName)}</Text>
          </View>
        )}

        {/* Refresh failed but we still have data: say so without hiding it */}
        {!!error && properties && (
          <View style={styles.banner} accessibilityLiveRegion="polite">
            <Ionicons name="cloud-offline-outline" size={18} color={Colors.warningText} />
            <Text style={styles.bannerText}>{"Couldn't refresh. Showing what we had."}</Text>
            <Pressable onPress={retry} hitSlop={8} style={styles.bannerBtn} accessibilityRole="button" accessibilityLabel={tr("Try refreshing again")}>
              <Text style={styles.bannerBtnText}>Retry</Text>
            </Pressable>
          </View>
        )}

        {/* Latest from the site */}
        {latest && count > 0 && (
          <Pressable
            onPress={() => router.push(latest.property ? customerPropertyHref(latest.property.id) : CUSTOMER_UPDATES)}
            android_ripple={{ color: Colors.primaryLight }}
            style={({ pressed }) => [styles.latest, pressed && { opacity: 0.9 }]}
            accessibilityRole="button"
            accessibilityLabel={tr(`Latest update: ${latest.title}${latest.property ? `, ${latest.property.label}` : ''}`)}
            accessibilityHint={tr("Opens the update")}
          >
            {latest.images[0] ? (
              <Image source={{ uri: latest.images[0].url }} style={styles.latestThumb} contentFit="cover" transition={150} cachePolicy="memory-disk" />
            ) : (
              <View style={[styles.latestThumb, styles.latestThumbEmpty]}>
                <Ionicons name="megaphone-outline" size={22} color={Colors.primaryText} />
              </View>
            )}
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={styles.latestLabel}>Latest from the site</Text>
              <Text style={styles.latestTitle} numberOfLines={2}>{rawText(latest.title)}</Text>
              <Text style={styles.latestMeta} numberOfLines={1}>
                {[latest.property?.label, relativeTime(latest.createdAt)].filter(Boolean).join(' · ')}
              </Text>
            </View>
            <Ionicons name="chevron-forward" size={18} color={Colors.textTertiary} />
          </Pressable>
        )}

        {/* Homes */}
        {(loading || count > 0) && (
          <Text style={styles.sectionHeading} accessibilityRole="header">
            {count > 1 ? `Your homes (${count})` : 'Your home'}
          </Text>
        )}

        {loading ? (
          <View accessible accessibilityLabel={tr("Loading your homes")} accessibilityState={{ busy: true }}>
            <PropertyCardSkeleton />
          </View>
        ) : error && !properties ? (
          <CustomerEmptyState
            icon="cloud-offline-outline"
            title="Couldn't load your homes"
            message={error}
            action={{ label: 'Try again', onPress: retry }}
          />
        ) : count === 0 ? (
          <CustomerEmptyState
            icon="home-outline"
            title="No home linked yet"
            message={`Once ${builder} links your flat or house to this account, it will show up here with its construction progress. You can show them your QR code to speed this up.`}
            action={{ label: 'Show my QR code', onPress: () => router.push(PROFILE_HREF) }}
          />
        ) : (
          <View style={{ gap: Spacing.md }}>
            {properties!.map((p) => (
              <PropertyCard key={`${p.kind}-${p.id}`} property={p} onPress={() => router.push(customerPropertyHref(p.id))} />
            ))}
          </View>
        )}
      </ScrollView>
    </SafeAreaView>
  )
}

const styles = themed(() => StyleSheet.create({
  safe: { flex: 1, backgroundColor: Colors.background },
  content: { padding: Spacing.md, paddingTop: Spacing.lg, paddingBottom: Spacing.xxl, flexGrow: 1 },
  overline: { fontSize: 14, color: Colors.textSecondary, fontWeight: '500' },
  greeting: { fontSize: 28, fontWeight: '700', color: Colors.textPrimary, marginTop: 2 },
  builderRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: Spacing.xs },
  builderText: { flexShrink: 1, fontSize: 14, color: Colors.textSecondary },
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    marginTop: Spacing.md,
    paddingLeft: Spacing.md,
    borderRadius: Radius.lg,
    backgroundColor: Colors.warningLight,
    borderWidth: 1,
    borderColor: Colors.warning,
  },
  bannerText: { flex: 1, fontSize: 13, color: Colors.warningText },
  bannerBtn: { minHeight: 44, minWidth: 44, paddingHorizontal: Spacing.md, alignItems: 'center', justifyContent: 'center' },
  bannerBtnText: { fontSize: 14, fontWeight: '700', color: Colors.warningText },
  latest: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
    marginTop: Spacing.lg,
    padding: Spacing.sm + 4,
    borderRadius: Radius.xl,
    backgroundColor: Colors.surface,
    borderWidth: 1,
    borderColor: Colors.border,
    overflow: 'hidden',
  },
  latestThumb: { width: 64, height: 64, borderRadius: Radius.lg, backgroundColor: Colors.fill },
  latestThumbEmpty: { alignItems: 'center', justifyContent: 'center', backgroundColor: Colors.primaryLight },
  latestLabel: { fontSize: 12, fontWeight: '600', color: Colors.primaryText, textTransform: 'uppercase', letterSpacing: 0.4 },
  latestTitle: { fontSize: 15, fontWeight: '600', color: Colors.textPrimary, marginTop: 2, lineHeight: 20 },
  latestMeta: { fontSize: 12, color: Colors.textSecondary, marginTop: 2 },
  sectionHeading: { fontSize: 17, fontWeight: '700', color: Colors.textPrimary, marginTop: Spacing.lg, marginBottom: Spacing.sm },
}))
