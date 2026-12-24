import CustomerEmptyState from '@/components/customer/CustomerEmptyState'
import UpdateCard, { UpdateCardSkeleton } from '@/components/customer/UpdateCard'
import { customerPropertyHref } from '@/constants/customerRoutes'
import { Colors, Radius, Spacing, themed } from '@/constants/theme'
import { customerErrorMessage, getMyProperties, getMyUpdates, propertyTitle } from '@/services/customerService'
import type { CustomerUpdate } from '@/types/customer'
import { Ionicons } from '@expo/vector-icons'
import { router, useFocusEffect } from 'expo-router'
import React, { useCallback, useMemo, useRef, useState } from 'react'
import { Text, toast, tr } from '@/i18n/native';
import {
  ActivityIndicator,
  Pressable,
  RefreshControl,
  ScrollView,
  SectionList,
  StyleSheet,
  View,
} from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'

type HomeFilter = { sectionId: string; label: string }

const DAY = 86_400_000

/** "Today", "Yesterday", "This week", "This month", or "March 2026" */
const dateGroup = (iso: string | null): string => {
  if (!iso) return 'Earlier'
  const d = new Date(iso)
  const start = new Date()
  start.setHours(0, 0, 0, 0)
  const diff = start.getTime() - new Date(d).setHours(0, 0, 0, 0)
  if (diff <= 0) return 'Today'
  if (diff <= DAY) return 'Yesterday'
  if (diff < 7 * DAY) return 'This week'
  if (d.getMonth() === start.getMonth() && d.getFullYear() === start.getFullYear()) return 'This month'
  return d.toLocaleDateString('en-IN', { month: 'long', year: 'numeric' })
}

// Every update the site team sent this customer, newest first, grouped by date.
// With more than one home, chips filter the feed to one building or house.
export default function CustomerUpdates() {
  const [items, setItems] = useState<CustomerUpdate[] | null>(null)
  const [homes, setHomes] = useState<HomeFilter[]>([])
  const [filter, setFilter] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [refreshing, setRefreshing] = useState(false)
  const [page, setPage] = useState(1)
  const [hasMore, setHasMore] = useState(false)
  const [loadingMore, setLoadingMore] = useState(false)
  const loadingMoreRef = useRef(false)
  const filterRef = useRef<string | null>(null)

  const load = useCallback(async (sectionId: string | null) => {
    try {
      const res = await getMyUpdates({ page: 1, sectionId: sectionId || undefined })
      if (filterRef.current !== sectionId) return // the filter changed while this was loading
      setItems(res.items)
      setPage(1)
      setHasMore(res.hasMore)
      setError(null)
    } catch (e) {
      if (filterRef.current !== sectionId) return
      setError(customerErrorMessage(e, "We couldn't load your updates. Check your connection and try again."))
    }
  }, [])

  // One chip per building/house the customer owns (only shown when there's more than one)
  const loadHomes = useCallback(async () => {
    try {
      const props = await getMyProperties()
      const seen = new Map<string, HomeFilter>()
      for (const p of props) {
        if (!seen.has(p.section.id)) {
          seen.set(p.section.id, { sectionId: p.section.id, label: p.kind === 'house' ? propertyTitle(p) : p.section.name })
        }
      }
      setHomes([...seen.values()])
    } catch {
      // Chips are optional; the feed still works without them
    }
  }, [])

  // Refresh whenever the tab is opened, so new updates show without pulling
  useFocusEffect(
    useCallback(() => {
      load(filterRef.current)
      loadHomes()
    }, [load, loadHomes])
  )

  const selectFilter = (sectionId: string | null) => {
    if (sectionId === filterRef.current) return
    filterRef.current = sectionId
    setFilter(sectionId)
    setItems(null)
    setError(null)
    load(sectionId)
  }

  const onRefresh = async () => {
    setRefreshing(true)
    try {
      await Promise.all([load(filterRef.current), loadHomes()])
    } finally {
      setRefreshing(false)
    }
  }

  const loadMore = async () => {
    if (!hasMore || loadingMoreRef.current) return
    loadingMoreRef.current = true
    setLoadingMore(true)
    const forFilter = filterRef.current
    try {
      const res = await getMyUpdates({ page: page + 1, sectionId: forFilter || undefined })
      if (filterRef.current !== forFilter) return
      setItems((prev) => {
        const seen = new Set((prev || []).map((u) => u._id))
        return [...(prev || []), ...res.items.filter((u) => !seen.has(u._id))]
      })
      setPage(res.page)
      setHasMore(res.hasMore)
    } catch {
      toast.error("Couldn't load older updates")
    } finally {
      loadingMoreRef.current = false
      setLoadingMore(false)
    }
  }

  const sections = useMemo(() => {
    const groups: { title: string; data: CustomerUpdate[] }[] = []
    for (const u of items || []) {
      const title = dateGroup(u.createdAt)
      const last = groups[groups.length - 1]
      if (last && last.title === title) last.data.push(u)
      else groups.push({ title, data: [u] })
    }
    return groups
  }, [items])

  const activeLabel = homes.find((h) => h.sectionId === filter)?.label

  const header = (
    <View>
      <Text style={styles.title} accessibilityRole="header">Updates</Text>
      <Text style={styles.subtitle}>Photos and notes from your site team.</Text>

      {homes.length > 1 && (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.chips}
          style={styles.chipsScroll}
          accessibilityRole="tablist"
        >
          {[{ sectionId: null as string | null, label: 'All homes' }, ...homes].map((h) => {
            const selected = filter === h.sectionId
            return (
              <Pressable
                key={h.sectionId || 'all'}
                onPress={() => selectFilter(h.sectionId)}
                style={[styles.chip, selected && styles.chipSelected]}
                accessibilityRole="tab"
                accessibilityState={{ selected }}
              >
                {selected && <Ionicons name="checkmark" size={14} color={Colors.onPrimary} />}
                <Text style={[styles.chipText, selected && styles.chipTextSelected]} numberOfLines={1}>{h.label}</Text>
              </Pressable>
            )
          })}
        </ScrollView>
      )}

      {/* Refresh failed but the list is still there */}
      {!!error && items && items.length > 0 && (
        <View style={styles.banner} accessibilityLiveRegion="polite">
          <Ionicons name="cloud-offline-outline" size={18} color={Colors.warningText} />
          <Text style={styles.bannerText}>{"Couldn't refresh. Pull down to try again."}</Text>
        </View>
      )}
    </View>
  )

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      {items === null && !error ? (
        <ScrollView contentContainerStyle={styles.content} scrollEnabled={false}>
          {header}
          <View style={{ gap: Spacing.md, marginTop: Spacing.lg }} accessible accessibilityLabel={tr("Loading updates")} accessibilityState={{ busy: true }}>
            <UpdateCardSkeleton />
            <UpdateCardSkeleton />
          </View>
        </ScrollView>
      ) : (
        <SectionList
          sections={sections}
          keyExtractor={(u) => u._id}
          contentContainerStyle={styles.content}
          ListHeaderComponent={header}
          stickySectionHeadersEnabled={false}
          renderSectionHeader={({ section }) => (
            <Text style={styles.groupHeading} accessibilityRole="header">{section.title}</Text>
          )}
          renderItem={({ item }) => (
            <UpdateCard
              update={item}
              showProperty
              onPressProperty={item.property ? () => router.push(customerPropertyHref(item.property!.id)) : undefined}
            />
          )}
          ItemSeparatorComponent={() => <View style={{ height: Spacing.md }} />}
          onEndReached={loadMore}
          onEndReachedThreshold={0.4}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={Colors.primary} colors={[Colors.primary]} />}
          ListFooterComponent={
            loadingMore ? (
              <ActivityIndicator style={{ marginVertical: Spacing.lg }} color={Colors.primaryText} accessibilityLabel={tr("Loading older updates")} />
            ) : items && items.length > 0 && !hasMore ? (
              <Text style={styles.endText}>{"You're all caught up"}</Text>
            ) : undefined
          }
          ListEmptyComponent={
            <View style={{ marginTop: Spacing.lg }}>
              {error ? (
                <CustomerEmptyState
                  icon="cloud-offline-outline"
                  title="Couldn't load updates"
                  message={error}
                  action={{ label: 'Try again', onPress: () => { setError(null); setItems(null); load(filterRef.current) } }}
                />
              ) : (
                <CustomerEmptyState
                  icon="images-outline"
                  title={activeLabel ? `No updates for ${activeLabel} yet` : 'No updates yet'}
                  message="When the site team sends photos of your building or your flat, you'll see them here. Pull down to check again."
                />
              )}
            </View>
          }
        />
      )}
    </SafeAreaView>
  )
}

const styles = themed(() => StyleSheet.create({
  safe: { flex: 1, backgroundColor: Colors.background },
  content: { padding: Spacing.md, paddingTop: Spacing.lg, paddingBottom: Spacing.xxl, flexGrow: 1 },
  title: { fontSize: 28, fontWeight: '700', color: Colors.textPrimary },
  subtitle: { fontSize: 14, color: Colors.textSecondary, marginTop: Spacing.xs },
  chipsScroll: { marginTop: Spacing.md, marginHorizontal: -Spacing.md },
  chips: { gap: Spacing.sm, paddingHorizontal: Spacing.md },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    minHeight: 40,
    paddingHorizontal: 14,
    borderRadius: Radius.full,
    borderWidth: 1,
    borderColor: Colors.border,
    backgroundColor: Colors.surface,
    maxWidth: 220,
  },
  chipSelected: { backgroundColor: Colors.primary, borderColor: Colors.primary },
  chipText: { fontSize: 14, fontWeight: '500', color: Colors.textPrimary },
  chipTextSelected: { color: Colors.onPrimary, fontWeight: '600' },
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    marginTop: Spacing.md,
    padding: Spacing.sm + 4,
    borderRadius: Radius.lg,
    backgroundColor: Colors.warningLight,
    borderWidth: 1,
    borderColor: Colors.warning,
  },
  bannerText: { flex: 1, fontSize: 13, color: Colors.warningText },
  groupHeading: {
    fontSize: 13,
    fontWeight: '700',
    color: Colors.textSecondary,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
    marginTop: Spacing.lg,
    marginBottom: Spacing.sm,
  },
  endText: { textAlign: 'center', fontSize: 13, color: Colors.textTertiary, marginVertical: Spacing.lg },
}))
