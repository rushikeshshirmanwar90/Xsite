import CustomerEmptyState from '@/components/customer/CustomerEmptyState'
import UpdateCard from '@/components/customer/UpdateCard'
import { Colors, Radius, Spacing, themed } from '@/constants/theme'
import { customerErrorMessage, getMyUpdates } from '@/services/customerService'
import type { CustomerUpdate } from '@/types/customer'
import { Ionicons } from '@expo/vector-icons'
import React, { useEffect, useState } from 'react'
import { Text, tr } from '@/i18n/native';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native'

type IoniconName = keyof typeof Ionicons.glyphMap

// A list of updates inside a page (the property screen): first page, then "Show older updates".
// Change `refreshKey` to reload it (pull-to-refresh on the parent screen).
const UpdatesSection = ({
  sectionId,
  scope,
  unitId,
  refreshKey = 0,
  empty,
}: {
  sectionId: string
  scope: 'mine' | 'building'
  unitId?: string
  refreshKey?: number
  empty: { icon: IoniconName; title: string; message: string }
}) => {
  const [items, setItems] = useState<CustomerUpdate[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [page, setPage] = useState(1)
  const [hasMore, setHasMore] = useState(false)
  const [loadingMore, setLoadingMore] = useState(false)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let alive = true
    getMyUpdates({ sectionId, scope, unitId, page: 1 })
      .then((res) => {
        if (!alive) return
        setItems(res.items)
        setPage(1)
        setHasMore(res.hasMore)
        setError(null)
      })
      .catch((e) => alive && setError(customerErrorMessage(e, "We couldn't load the updates.")))
    return () => {
      alive = false
    }
  }, [sectionId, scope, unitId, refreshKey, attempt])

  const loadMore = async () => {
    if (loadingMore) return
    setLoadingMore(true)
    try {
      const res = await getMyUpdates({ sectionId, scope, unitId, page: page + 1 })
      setItems((prev) => {
        const seen = new Set((prev || []).map((u) => u._id))
        return [...(prev || []), ...res.items.filter((u) => !seen.has(u._id))]
      })
      setPage(res.page)
      setHasMore(res.hasMore)
    } catch (e) {
      setError(customerErrorMessage(e, "We couldn't load older updates."))
    } finally {
      setLoadingMore(false)
    }
  }

  if (items === null) {
    return error ? (
      <View style={styles.errorRow}>
        <Ionicons name="cloud-offline-outline" size={18} color={Colors.textSecondary} />
        <Text style={styles.errorText}>{error}</Text>
        <Pressable
          onPress={() => {
            setError(null)
            setAttempt((n) => n + 1)
          }}
          style={styles.retryBtn}
          accessibilityRole="button"
          accessibilityLabel={tr("Try loading the updates again")}
        >
          <Text style={styles.retryText}>Retry</Text>
        </Pressable>
      </View>
    ) : (
      <ActivityIndicator style={{ marginVertical: Spacing.lg }} color={Colors.primaryText} accessibilityLabel={tr("Loading updates")} />
    )
  }

  if (items.length === 0) return <CustomerEmptyState icon={empty.icon} title={empty.title} message={empty.message} />

  return (
    <View style={{ gap: Spacing.md }}>
      {items.map((u) => (
        <UpdateCard key={u._id} update={u} />
      ))}
      {hasMore && (
        <Pressable
          onPress={loadMore}
          disabled={loadingMore}
          style={({ pressed }) => [styles.moreBtn, pressed && { opacity: 0.8 }]}
          accessibilityRole="button"
          accessibilityState={{ busy: loadingMore }}
        >
          {loadingMore ? <ActivityIndicator color={Colors.primaryText} /> : <Text style={styles.moreText}>Show older updates</Text>}
        </Pressable>
      )}
    </View>
  )
}

const styles = themed(() => StyleSheet.create({
  errorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    backgroundColor: Colors.surface,
    borderRadius: Radius.xl,
    borderWidth: 1,
    borderColor: Colors.border,
    paddingLeft: Spacing.md,
  },
  errorText: { flex: 1, fontSize: 13, color: Colors.textSecondary },
  retryBtn: { minHeight: 44, minWidth: 44, paddingHorizontal: Spacing.md, alignItems: 'center', justifyContent: 'center' },
  retryText: { fontSize: 14, fontWeight: '600', color: Colors.primaryText },
  moreBtn: {
    minHeight: 48,
    borderRadius: Radius.lg,
    borderWidth: 1,
    borderColor: Colors.border,
    backgroundColor: Colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  moreText: { fontSize: 15, fontWeight: '600', color: Colors.primaryText },
}))

export default UpdatesSection
