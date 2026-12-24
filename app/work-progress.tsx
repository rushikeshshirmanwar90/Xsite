import { Loading, Notice, ProgressBar, StatusChip, type SlabStatus } from '@/components/progress/parts'
import { useCanTrackProgress } from '@/components/progress/useCanTrackProgress'
import VendorScreenHeader from '@/components/vendor/VendorScreenHeader'
import { Colors, Radius, Spacing, Type, themed } from '@/constants/theme'
import { getSlabs } from '@/functions/details'
import { constructionTrackerService } from '@/services/constructionTrackerService'
import type { ConstructionTracker } from '@/types/construction'
import type { Section } from '@/types/details'
import { currentPhase, sectionPct, slabPct } from '@/utils/workProgress'
import { Ionicons } from '@expo/vector-icons'
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router'
import React, { useCallback, useState } from 'react'
import { rawText, Text, toast, tr } from '@/i18n/native';
import { Pressable, RefreshControl, ScrollView, StyleSheet, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'

type Row = { slab: Section; tracker: ConstructionTracker | null }

const describe = ({ slab, tracker }: Row) => {
  const phases = tracker?.phases ?? []
  const pct = slabPct(slab.name, phases, slab.isCompleted)
  const current = currentPhase(slab.name, phases, slab.activePhaseId)
  const status: SlabStatus =
    pct >= 100 ? 'COMPLETED' : current?.status === 'ON_HOLD' ? 'ON_HOLD' : pct > 0 || phases.some((p) => p.status === 'IN_PROGRESS') ? 'IN_PROGRESS' : 'NOT_STARTED'
  return { pct, status, phaseName: status === 'COMPLETED' ? 'All work done' : current?.name ?? 'No phase started' }
}

// One section's slabs and how far each one is
export default function WorkProgress() {
  const router = useRouter()
  const params = useLocalSearchParams()
  const projectId = String(params.projectId ?? '')
  const projectName = String(params.projectName ?? '')
  const sectionId = String(params.sectionId ?? '')
  const sectionName = String(params.sectionName ?? '')
  const { allowed, checking } = useCanTrackProgress(projectId)

  const [rows, setRows] = useState<Row[] | null>(null)
  const [failed, setFailed] = useState(false)
  const [refreshing, setRefreshing] = useState(false)

  const load = useCallback(async () => {
    setFailed(false)
    try {
      const slabs = await getSlabs(projectId, sectionId)
      setRows(await Promise.all(slabs.map(async (slab) => ({ slab, tracker: await constructionTrackerService.getTracker(slab._id) }))))
    } catch (error) {
      console.warn('Could not load work progress:', error)
      setFailed(true)
      // Old figures stay on screen if there are any
      setRows((old) => {
        if (old) toast.error("Couldn't refresh. Pull down to try again.")
        return old
      })
    }
  }, [projectId, sectionId])

  useFocusEffect(
    useCallback(() => {
      if (allowed) load()
    }, [allowed, load])
  )

  const onRefresh = async () => {
    setRefreshing(true)
    await load()
    setRefreshing(false)
  }

  const summaries = rows?.map((row) => ({ row, ...describe(row) })) ?? []
  const total = sectionPct(summaries.map((s) => s.pct))
  const completed = summaries.filter((s) => s.pct >= 100).length

  const body = () => {
    if (checking) return <Loading />
    if (!allowed) return <Notice icon="lock-closed-outline" title="No access" text="Ask your admin for the Record Material Use permission." />
    if (!rows) {
      return failed ? (
        <Notice icon="cloud-offline-outline" title="Couldn't load" text="Check your connection and try again." action="Retry" onAction={load} />
      ) : (
        <Loading />
      )
    }
    if (rows.length === 0) {
      return (
        <Notice
          icon="layers-outline"
          title="No slabs yet"
          text="Add slabs from Material Used, then track their progress here."
          action="Open Material Used"
          onAction={() => router.push({ pathname: '/material-used', params: { projectId, projectName, sectionId, sectionName } })}
        />
      )
    }
    return (
      <ScrollView contentContainerStyle={styles.content} refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}>
        <View style={styles.summary}>
          <Text style={styles.sectionName}>{rawText(sectionName)}</Text>
          <Text style={styles.total}>{total}%</Text>
          <ProgressBar value={total} status={total >= 100 ? 'COMPLETED' : 'IN_PROGRESS'} />
          <Text style={styles.muted}>
            {completed} of {rows.length} {rows.length === 1 ? 'slab' : 'slabs'} completed
          </Text>
        </View>

        {summaries.map(({ row, pct, status, phaseName }) => (
          <Pressable
            key={row.slab._id}
            style={({ pressed }) => [styles.card, pressed && styles.pressed]}
            onPress={() =>
              router.push({ pathname: '/slab-progress', params: { projectId, projectName, sectionId, sectionName, slabId: row.slab._id } })
            }
            accessibilityRole="button"
            accessibilityLabel={tr(`${row.slab.name}, ${phaseName}, ${pct} percent`)}
          >
            <View style={styles.cardTop}>
              <View style={styles.cardText}>
                <Text style={styles.slabName} numberOfLines={1}>{rawText(row.slab.name)}</Text>
                <Text style={styles.muted} numberOfLines={1}>{phaseName}</Text>
              </View>
              <Text style={styles.pct}>{pct}%</Text>
              <Ionicons name="chevron-forward" size={18} color={Colors.textTertiary} />
            </View>
            <ProgressBar value={pct} status={status} />
            <StatusChip status={status} />
          </Pressable>
        ))}
      </ScrollView>
    )
  }

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <VendorScreenHeader title="Work Progress" fallback="/(tabs)" />
      {body()}
    </SafeAreaView>
  )
}

const styles = themed(() =>
  StyleSheet.create({
    safe: { flex: 1, backgroundColor: Colors.background },
    content: { padding: Spacing.md, paddingBottom: Spacing.xxl, gap: Spacing.sm },
    summary: { backgroundColor: Colors.surface, borderRadius: Radius.lg, padding: Spacing.md, gap: Spacing.sm },
    sectionName: { ...Type.headline, color: Colors.textPrimary },
    total: { ...Type.largeTitle, color: Colors.textPrimary, fontVariant: ['tabular-nums'] },
    muted: { ...Type.subhead, color: Colors.textSecondary },
    card: { backgroundColor: Colors.surface, borderRadius: Radius.lg, padding: Spacing.md, gap: Spacing.sm },
    pressed: { opacity: 0.7 },
    cardTop: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm },
    cardText: { flex: 1, gap: 2 },
    slabName: { ...Type.headline, color: Colors.textPrimary },
    pct: { ...Type.title3, color: Colors.textPrimary, fontVariant: ['tabular-nums'] },
  })
)
