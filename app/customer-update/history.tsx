// Updates already sent to the buyers of one building or house (customerlogin.md §4.3).
// The sender or the owner can delete a mistaken update; customers then stop seeing it.
import CustomerEmptyState from '@/components/customer/CustomerEmptyState'
import CustomerHeader from '@/components/customer/CustomerHeader'
import PhotoViewer from '@/components/customer/PhotoViewer'
import { UpdateCardSkeleton } from '@/components/customer/UpdateCard'
import { customerUpdateNewHref } from '@/constants/customerRoutes'
import { Colors, Radius, Spacing, themed } from '@/constants/theme'
import { relativeTime } from '@/services/customerService'
import {
  deleteCustomerUpdate,
  listSectionUpdates,
  roleLabel,
  updateErrorMessage,
} from '@/services/customerUpdateService'
import type { StaffCustomerUpdate } from '@/types/customerUpdate'
import { Ionicons } from '@expo/vector-icons'
import { Image } from 'expo-image'
import { type Href, router, useFocusEffect, useLocalSearchParams } from 'expo-router'
import React, { useCallback, useRef, useState } from 'react'
import { Alert, rawText, Text, toast, tr } from '@/i18n/native';
import {
  AccessibilityInfo,
  ActivityIndicator,
  FlatList,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'

const STAFF_HOME = '/(tabs)' as Href
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) || ''

const audienceLine = (u: StaffCustomerUpdate) => {
  if (u.audience === 'unit') {
    return `Flat ${u.unitNumber ?? ''}${u.recipientNames[0] ? ` · ${u.recipientNames[0]}` : ''}`
  }
  if (u.sectionKind === 'house') return u.recipientNames[0] ? `Owner · ${u.recipientNames[0]}` : 'House owner'
  return `All owners · ${u.recipientCount}`
}

const UpdateItem = ({
  item,
  deleting,
  onDelete,
}: {
  item: StaffCustomerUpdate
  deleting: boolean
  onDelete: () => void
}) => {
  const [viewer, setViewer] = useState<number | null>(null)
  return (
  <View style={[styles.card, deleting && { opacity: 0.5 }]}>
    <View style={styles.badgeRow}>
      <View style={[styles.badge, item.audience === 'unit' ? styles.badgeUnit : styles.badgeAll]}>
        <Ionicons
          name={item.audience === 'unit' ? 'key-outline' : item.sectionKind === 'house' ? 'home-outline' : 'people-outline'}
          size={12}
          color={item.audience === 'unit' ? Colors.successText : Colors.primaryDark}
        />
        <Text style={[styles.badgeText, { color: item.audience === 'unit' ? Colors.successText : Colors.primaryDark }]} numberOfLines={1}>
          {audienceLine(item)}
        </Text>
      </View>
      {!!item.phaseName && (
        <View style={[styles.badge, styles.badgePhase]}>
          <Text style={[styles.badgeText, { color: Colors.textSecondary }]} numberOfLines={1}>{item.phaseName}</Text>
        </View>
      )}
    </View>

    <Text style={styles.title}>{item.title}</Text>
    {!!item.message && <Text style={styles.message}>{item.message}</Text>}

    {item.images.length > 0 && (
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.photos}>
        {item.images.map((img, i) => (
          <Pressable
            key={`${img.url}-${i}`}
            onPress={() => setViewer(i)}
            accessibilityRole="imagebutton"
            accessibilityLabel={tr(`Photo ${i + 1} of ${item.images.length}. Opens full screen`)}
          >
            <Image source={{ uri: img.url }} style={styles.photo} contentFit="cover" transition={120} cachePolicy="memory-disk" />
          </Pressable>
        ))}
      </ScrollView>
    )}

    <View style={styles.footerRow}>
      <Text style={styles.meta} numberOfLines={1}>
        {rawText(item.postedBy.name) || 'Someone'} ({roleLabel(item.postedBy.role)}) · {relativeTime(item.createdAt) || ''}
      </Text>
      {item.canDelete && (
        <Pressable
          onPress={onDelete}
          disabled={deleting}
          style={({ pressed }) => [styles.deleteBtn, pressed && { opacity: 0.7 }]}
          accessibilityRole="button"
          accessibilityLabel={tr(`Delete update ${item.title}`)}
          accessibilityState={{ busy: deleting }}
        >
          {deleting ? <ActivityIndicator size="small" color={Colors.errorText} /> : <Ionicons name="trash-outline" size={18} color={Colors.errorText} />}
        </Pressable>
      )}
    </View>

    {item.images.length > 0 && (
      <PhotoViewer
        images={item.images}
        startIndex={viewer ?? 0}
        visible={viewer !== null}
        onClose={() => setViewer(null)}
        caption={item.title}
      />
    )}
  </View>
  )
}

export default function CustomerUpdateHistoryScreen() {
  const params = useLocalSearchParams<{ sectionId: string; sectionName?: string }>()
  const sectionId = one(params.sectionId)
  const sectionName = one(params.sectionName)

  const [items, setItems] = useState<StaffCustomerUpdate[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [refreshing, setRefreshing] = useState(false)
  const [page, setPage] = useState(1)
  const [hasMore, setHasMore] = useState(false)
  const [total, setTotal] = useState(0)
  const [loadingMore, setLoadingMore] = useState(false)
  const [deletingId, setDeletingId] = useState<string | null>(null)
  const loadingMoreRef = useRef(false)

  const load = useCallback(async () => {
    if (!sectionId) return
    try {
      const res = await listSectionUpdates(sectionId, 1)
      setItems(res.items)
      setPage(1)
      setHasMore(res.hasMore)
      setTotal(res.total)
      setError(null)
    } catch (e) {
      setError(updateErrorMessage(e, "Couldn't load sent updates. Pull down to try again."))
    }
  }, [sectionId])

  // Reload when coming back from the compose screen
  useFocusEffect(
    useCallback(() => {
      load()
    }, [load])
  )

  const onRefresh = async () => {
    setRefreshing(true)
    await load()
    setRefreshing(false)
  }

  const loadMore = async () => {
    if (!hasMore || loadingMoreRef.current) return
    loadingMoreRef.current = true
    setLoadingMore(true)
    try {
      const res = await listSectionUpdates(sectionId, page + 1)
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

  const confirmDelete = (u: StaffCustomerUpdate) => {
    Alert.alert('Delete this update?', `"${u.title}" will be removed for the customers it was sent to.`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          setDeletingId(u._id)
          try {
            const msg = await deleteCustomerUpdate(u._id)
            setItems((prev) => (prev || []).filter((x) => x._id !== u._id))
            setTotal((t) => Math.max(0, t - 1))
            toast.success(msg)
            AccessibilityInfo.announceForAccessibility?.(tr('Update deleted'))
          } catch (e) {
            toast.error(updateErrorMessage(e, "Couldn't delete the update"))
          } finally {
            setDeletingId(null)
          }
        },
      },
    ])
  }

  const newButton = (
    <Pressable
      onPress={() => router.push(customerUpdateNewHref({ sectionId, sectionName }))}
      style={styles.headerBtn}
      hitSlop={8}
      accessibilityRole="button"
      accessibilityLabel={tr("New update")}
    >
      <Ionicons name="add" size={26} color={Colors.primaryText} />
    </Pressable>
  )

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <CustomerHeader title={sectionName ? `Sent · ${sectionName}` : 'Sent updates'} fallback={STAFF_HOME} right={newButton} />
      {items === null && !error ? (
        <View style={[styles.list, { gap: Spacing.md }]} accessible accessibilityLabel={tr("Loading sent updates")} accessibilityState={{ busy: true }}>
          <UpdateCardSkeleton />
          <UpdateCardSkeleton />
        </View>
      ) : (
        <FlatList
          data={items || []}
          keyExtractor={(u) => u._id}
          contentContainerStyle={styles.list}
          renderItem={({ item }) => (
            <UpdateItem item={item} deleting={deletingId === item._id} onDelete={() => confirmDelete(item)} />
          )}
          ItemSeparatorComponent={() => <View style={{ height: Spacing.md }} />}
          ListHeaderComponent={
            items && items.length > 0 ? (
              <Text style={styles.total} accessibilityLiveRegion="polite">
                {total} update{total === 1 ? '' : 's'} sent{sectionName ? ` for ${sectionName}` : ''}
              </Text>
            ) : undefined
          }
          onEndReached={loadMore}
          onEndReachedThreshold={0.4}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={Colors.primary} colors={[Colors.primary]} />}
          ListFooterComponent={loadingMore ? <ActivityIndicator style={{ marginVertical: Spacing.lg }} color={Colors.primaryText} /> : undefined}
          ListEmptyComponent={
            error ? (
              <CustomerEmptyState
                icon="cloud-offline-outline"
                title="Couldn't load"
                message={error}
                action={{ label: 'Try again', onPress: () => { setError(null); setItems(null); load() } }}
              />
            ) : (
              <View>
                <CustomerEmptyState
                  icon="paper-plane-outline"
                  title="Nothing sent yet"
                  message="Photos and notes you send to buyers will be listed here."
                />
                <Pressable
                  style={({ pressed }) => [styles.primaryBtn, pressed && { opacity: 0.85 }]}
                  onPress={() => router.push(customerUpdateNewHref({ sectionId, sectionName }))}
                  accessibilityRole="button"
                >
                  <Ionicons name="paper-plane" size={18} color={Colors.onPrimary} />
                  <Text style={styles.primaryBtnText}>Send an update</Text>
                </Pressable>
              </View>
            )
          }
        />
      )}
    </SafeAreaView>
  )
}

const styles = themed(() => StyleSheet.create({
  safe: { flex: 1, backgroundColor: Colors.background },
  headerBtn: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  list: { padding: Spacing.md, paddingBottom: Spacing.xxl, flexGrow: 1 },
  total: { fontSize: 13, color: Colors.textSecondary, marginBottom: Spacing.sm + 4 },
  card: { backgroundColor: Colors.surface, borderRadius: Radius.xl, borderWidth: 1, borderColor: Colors.border, padding: Spacing.md },
  badgeRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: Spacing.sm },
  badge: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 8, paddingVertical: 3, borderRadius: Radius.full, maxWidth: '100%' },
  badgeAll: { backgroundColor: Colors.primaryLight },
  badgeUnit: { backgroundColor: Colors.successLight },
  badgePhase: { backgroundColor: Colors.fill },
  badgeText: { fontSize: 12, fontWeight: '600', flexShrink: 1 },
  title: { fontSize: 16, fontWeight: '700', color: Colors.textPrimary },
  message: { fontSize: 14, color: Colors.textSecondary, marginTop: 4, lineHeight: 20 },
  photos: { gap: 8, marginTop: Spacing.sm },
  photo: { width: 88, height: 88, borderRadius: Radius.md, backgroundColor: Colors.fill },
  footerRow: { flexDirection: 'row', alignItems: 'center', marginTop: Spacing.sm, gap: Spacing.sm },
  meta: { flex: 1, fontSize: 12, color: Colors.textSecondary },
  deleteBtn: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', marginRight: -Spacing.sm, marginBottom: -Spacing.sm },
  primaryBtn: {
    marginTop: Spacing.md,
    minHeight: 52,
    borderRadius: Radius.lg,
    backgroundColor: Colors.primary,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.sm,
  },
  primaryBtnText: { color: Colors.onPrimary, fontSize: 16, fontWeight: '700' },
}))
