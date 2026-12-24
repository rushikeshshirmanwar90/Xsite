import { Loading, Notice, PercentButtons, ProgressBar, SlideToConfirm, StatusChip, statusLook, type SlabStatus } from '@/components/progress/parts'
import { useCanTrackProgress } from '@/components/progress/useCanTrackProgress'
import VendorScreenHeader from '@/components/vendor/VendorScreenHeader'
import { Colors, Radius, Spacing, Type, themed } from '@/constants/theme'
import { isSectionCompleted } from '@/functions/details'
import { constructionTrackerService } from '@/services/constructionTrackerService'
import type { ConstructionTracker, Phase, PhaseStatus, SubPhase } from '@/types/construction'
import type { Section } from '@/types/details'
import { logPhaseChanged, logPhaseProgressUpdated, logSubPhaseProgressUpdated } from '@/utils/activityLogger'
import apiClient from '@/utils/axiosConfig'
import { currentPhase, isDone, nextStage, skipsAhead, slabPct, stageIndex, stageList } from '@/utils/workProgress'
import { Ionicons } from '@expo/vector-icons'
import { useFocusEffect, useLocalSearchParams } from 'expo-router'
import React, { useCallback, useRef, useState } from 'react'
import { Alert, rawText, Text, TextInput, toast, tr, typedText } from '@/i18n/native';
import { KeyboardAvoidingView, Modal, Platform, Pressable, RefreshControl, ScrollView, StyleSheet, View } from 'react-native'
import { GestureHandlerRootView } from 'react-native-gesture-handler'
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context'

type Data = { slab: Section; tracker: ConstructionTracker | null; locked: boolean }

const statusFor = (pct: number): PhaseStatus => (pct >= 100 ? 'COMPLETED' : pct <= 0 ? 'NOT_STARTED' : 'IN_PROGRESS')

// One slab: the phase being worked on, and every phase it goes through
export default function SlabProgress() {
  const params = useLocalSearchParams()
  const projectId = String(params.projectId ?? '')
  const projectName = String(params.projectName ?? '')
  const sectionId = String(params.sectionId ?? '')
  const sectionName = String(params.sectionName ?? '')
  const slabId = String(params.slabId ?? '')
  const { allowed, checking } = useCanTrackProgress(projectId)
  const insets = useSafeAreaInsets()

  const [data, setData] = useState<Data | null>(null)
  const [failed, setFailed] = useState(false)
  const [refreshing, setRefreshing] = useState(false)
  const [saving, setSaving] = useState(false)
  const savingRef = useRef(false)
  const [target, setTarget] = useState<string | null>(null)
  const [customName, setCustomName] = useState('')

  const load = useCallback(async () => {
    setFailed(false)
    try {
      const [res, tracker, locked] = await Promise.all([
        apiClient.get<any>(`/api/mini-section?id=${slabId}`),
        constructionTrackerService.getTracker(slabId),
        isSectionCompleted(projectId, sectionId),
      ])
      const slab = res.data?.data?.[0]
      if (!slab) throw new Error('Slab not found')
      setData({ slab, tracker, locked })
    } catch (error) {
      console.warn('Could not load slab progress:', error)
      setFailed(true)
    }
  }, [slabId, projectId, sectionId])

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

  // One change at a time; after a failure the screen is reloaded to match the server
  const save = async (work: () => Promise<void>, failure: string) => {
    if (savingRef.current) return
    savingRef.current = true
    setSaving(true)
    try {
      await work()
    } catch (error) {
      console.warn(failure, error)
      toast.error(failure)
      await load()
    } finally {
      savingRef.current = false
      setSaving(false)
    }
  }

  const body = () => {
    if (checking) return <Loading />
    if (!allowed) return <Notice icon="lock-closed-outline" title="No access" text="Ask your admin for the Record Material Use permission." />
    if (!data) {
      return failed ? (
        <Notice icon="cloud-offline-outline" title="Couldn't load" text="Check your connection and try again." action="Retry" onAction={load} />
      ) : (
        <Loading />
      )
    }

    const { slab, tracker, locked } = data
    const phases = tracker?.phases ?? []
    const stages = stageList<Phase>(slab.name, phases)
    const current = currentPhase(slab.name, phases, slab.activePhaseId)
    const currentName = current?.name ?? stages[0].name
    const pct = slabPct(slab.name, phases, slab.isCompleted)
    const doneCount = stages.filter(isDone).length
    const next = !slab.isCompleted && current && current.progress >= 100 ? nextStage(stages, current.name) : null
    const targetStage = target ? stages[stageIndex(stages, target)] : undefined
    const skipping = !!target && skipsAhead(stages, current, target, !!slab.activePhaseId)
    const disabled = saving || locked
    const log = [projectId, projectName, sectionId, sectionName, slab._id, slab.name] as const

    // The phase record with this name, creating the slab's tracker or the phase when needed
    const ensurePhase = async (name: string) => {
      const find = (t: ConstructionTracker) => t.phases.find((p) => p.name.toLowerCase() === name.toLowerCase())
      let t = tracker ?? (await constructionTrackerService.ensureTracker(slab._id, projectId, projectName, slab.name))
      if (!find(t)) t = await constructionTrackerService.addPhase(slab._id, name)
      return { tracker: t, phase: find(t)! }
    }

    const applyPhase = (t: ConstructionTracker, result: { phase: Phase; overallProgress: number }) =>
      setData({
        ...data,
        tracker: { ...t, overallProgress: result.overallProgress, phases: t.phases.map((p) => (p._id === result.phase._id ? result.phase : p)) },
      })

    // Lowering a % is easy to do by mistake, so it asks first
    const confirmLower = (from: number, to: number, what: string, go: () => void) => {
      if (to >= from) return go()
      Alert.alert('Lower progress?', `${what} goes from ${from}% back to ${to}%.`, [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Lower', style: 'destructive', onPress: go },
      ])
    }

    const setPhasePct = (value: number) => {
      const old = current?.progress ?? 0
      if (value === old) return
      confirmLower(old, value, currentName, () =>
        save(async () => {
          const made = await ensurePhase(currentName)
          const result = await constructionTrackerService.updatePhase({
            miniSectionId: slab._id,
            phaseId: made.phase._id,
            progress: value,
            status: statusFor(value),
          })
          applyPhase(made.tracker, result)
          logPhaseProgressUpdated(...log, made.phase.name, old, value).catch(() => {})
          toast.success(`${made.phase.name} updated to ${value}%`)
        }, "Couldn't save the progress")
      )
    }

    const setSubPct = (phase: Phase, sub: SubPhase, value: number) => {
      if (value === sub.progress || !tracker) return
      confirmLower(sub.progress, value, sub.name, () =>
        save(async () => {
          const result = await constructionTrackerService.updatePhase({
            miniSectionId: slab._id,
            phaseId: phase._id,
            subPhases: [{ id: sub._id, progress: value, status: statusFor(value) }],
          })
          applyPhase(tracker, result)
          logSubPhaseProgressUpdated(...log, phase.name, sub.name, sub.progress, value).catch(() => {})
          toast.success(`${sub.name} updated to ${value}%`)
        }, "Couldn't save the progress")
      )
    }

    const switchTo = (name: string) =>
      save(async () => {
        // Already chosen (typed again as a custom phase): nothing to change or log
        if (current && slab.activePhaseId === current._id && current.name.toLowerCase() === name.toLowerCase()) {
          setCustomName('')
          return
        }
        const made = await ensurePhase(name)
        await apiClient.put(`/api/mini-section?id=${slab._id}`, { activePhaseId: made.phase._id })
        setData({ ...data, tracker: made.tracker, slab: { ...slab, activePhaseId: made.phase._id } })
        setCustomName('')
        logPhaseChanged(...log, current?.name ?? null, made.phase.name).catch(() => {})
        toast.success(`Now working on ${made.phase.name}`)
        if (made.phase.status === 'NOT_STARTED') {
          // The switch is already saved, so a failure here isn't reported
          try {
            const result = await constructionTrackerService.updatePhase({ miniSectionId: slab._id, phaseId: made.phase._id, status: 'IN_PROGRESS' })
            setData({
              slab: { ...slab, activePhaseId: made.phase._id },
              locked,
              tracker: { ...made.tracker, overallProgress: result.overallProgress, phases: made.tracker.phases.map((p) => (p._id === result.phase._id ? result.phase : p)) },
            })
          } catch (error) {
            console.warn('Could not mark the phase as started:', error)
          }
        }
      }, "Couldn't change the phase")

    const toggleComplete = () =>
      save(async () => {
        const res = await apiClient.patch<any>('/api/completion', { updateType: 'minisection', id: slab._id, isCompleted: !slab.isCompleted })
        if (!res.data?.success) throw new Error(res.data?.message || 'Not saved')
        const isCompleted = !slab.isCompleted
        setData({ ...data, slab: { ...slab, isCompleted } })
        toast.success(`${slab.name} ${isCompleted ? 'completed' : 'reopened'}`)
      }, "Couldn't update the slab")

    const hasSubPhases = !!current?.subPhases?.length
    // Slab Work's steps exist only once it is started
    const needsStart = !current && currentName === 'Slab Work'
    const currentStatus: SlabStatus = current?.status ?? 'NOT_STARTED'

    return (
      <>
        <ScrollView
          contentContainerStyle={styles.content}
          keyboardShouldPersistTaps="handled"
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} />}
        >
          {locked && (
            <View style={styles.banner}>
              <Ionicons name="lock-closed-outline" size={16} color={Colors.successText} />
              <Text style={styles.bannerText}>This section is completed, so progress can't be changed.</Text>
            </View>
          )}

          <View style={styles.card}>
            <Text style={styles.muted}>{rawText(slab.name)}</Text>
            <Text style={styles.total}>{pct}%</Text>
            <ProgressBar value={pct} status={pct >= 100 ? 'COMPLETED' : 'IN_PROGRESS'} />
            <Text style={styles.muted}>
              {slab.isCompleted ? 'Marked complete' : `${doneCount} of ${stages.length} phases done`}
            </Text>
          </View>

          <View style={styles.card}>
            <Text style={styles.label}>Current phase</Text>
            <Text style={styles.phaseTitle}>{currentName}</Text>
            <StatusChip status={currentStatus} />

            {needsStart ? (
              <Pressable style={[styles.primary, disabled && styles.dim]} disabled={disabled} onPress={() => switchTo(currentName)} accessibilityRole="button">
                <Text style={styles.primaryText}>Start {currentName}</Text>
              </Pressable>
            ) : hasSubPhases ? (
              current!.subPhases.map((sub) => (
                <View key={sub._id} style={styles.sub}>
                  <View style={styles.row}>
                    <Text style={[styles.body, styles.flex]}>{sub.name}</Text>
                    <Text style={styles.label}>{sub.progress}%</Text>
                  </View>
                  <PercentButtons value={sub.progress} name={sub.name} disabled={disabled} onPick={(v) => setSubPct(current!, sub, v)} />
                </View>
              ))
            ) : (
              <>
                <ProgressBar value={current?.progress ?? 0} status={currentStatus} />
                <PercentButtons value={current?.progress ?? 0} name={currentName} disabled={disabled} onPick={setPhasePct} />
              </>
            )}

            {!!next && !locked && (
              <Pressable style={[styles.primary, saving && styles.dim]} disabled={saving} onPress={() => switchTo(next.name)} accessibilityRole="button">
                <Text style={styles.primaryText}>{currentName} done. Start {next.name}</Text>
              </Pressable>
            )}
          </View>

          <View style={styles.card}>
            <Text style={styles.label}>All phases</Text>
            {stages.map((stage, i) => {
              const isCurrent = stage.name.toLowerCase() === currentName.toLowerCase()
              const status: SlabStatus = stage.phase?.status ?? 'NOT_STARTED'
              const look = statusLook(status)
              return (
                <Pressable
                  key={stage.phase?._id ?? `${stage.name}-${i}`}
                  style={[styles.stage, isCurrent && styles.stageCurrent]}
                  disabled={disabled || isCurrent}
                  onPress={() => setTarget(stage.name)}
                  accessibilityRole="button"
                  accessibilityState={{ selected: isCurrent }}
                  accessibilityLabel={tr(`${stage.name}, ${look.label}${isCurrent ? ', current phase' : ''}`)}
                >
                  <Ionicons
                    name={isDone(stage) ? 'checkmark-circle' : isCurrent ? 'radio-button-on' : 'ellipse-outline'}
                    size={22}
                    color={isDone(stage) ? Colors.success : isCurrent ? Colors.primary : Colors.textTertiary}
                  />
                  <Text style={[styles.body, styles.flex]}>{stage.name}</Text>
                  {!!stage.phase && <Text style={[styles.stagePct, { color: look.fg }]}>{stage.phase.progress}%</Text>}
                </Pressable>
              )
            })}

            {!locked && (
              <View style={styles.row}>
                <TextInput
                  style={styles.input}
                  value={customName}
                  onChangeText={setCustomName}
                  placeholder="Add custom phase"
                  placeholderTextColor={Colors.textTertiary}
                  maxLength={60}
                />
                <Pressable
                  style={[styles.add, (!customName.trim() || saving) && styles.dim]}
                  disabled={!customName.trim() || saving}
                  onPress={() => switchTo(customName.trim())}
                  accessibilityRole="button"
                >
                  <Text style={styles.primaryText}>Add</Text>
                </Pressable>
              </View>
            )}
          </View>
        </ScrollView>

        {/* Outside the list, so it stays at the bottom while the phases scroll */}
        <View style={[styles.footer, { paddingBottom: Math.max(insets.bottom, Spacing.md) }]}>
          <Pressable
            style={[styles.complete, disabled && styles.dim]}
            disabled={disabled}
            onPress={toggleComplete}
            accessibilityRole="button"
          >
            <Ionicons name={slab.isCompleted ? 'refresh' : 'checkmark-circle-outline'} size={20} color={Colors.successText} />
            <Text style={styles.completeText}>{slab.isCompleted ? 'Reopen slab' : 'Mark slab complete'}</Text>
          </Pressable>
        </View>

        <Modal visible={!!targetStage} transparent animationType="fade" onRequestClose={() => setTarget(null)}>
          <GestureHandlerRootView style={styles.flex}>
            <View style={styles.overlay}>
              {!!targetStage && (
                <View style={styles.sheet}>
                  <Text style={styles.phaseTitle}>Switch to {targetStage.name}?</Text>
                  {skipping && !!current && (
                    <Text style={styles.warning}>
                      {current.name} is only {current.progress}% complete. Switching now skips ahead before it's finished.
                    </Text>
                  )}
                  <SlideToConfirm
                    label={skipping ? 'Slide to switch anyway' : 'Slide to confirm'}
                    color={skipping ? Colors.warningText : Colors.primary}
                    onConfirm={() => {
                      setTarget(null)
                      switchTo(targetStage.name)
                    }}
                  />
                  <Pressable style={styles.cancel} onPress={() => setTarget(null)} accessibilityRole="button">
                    <Text style={styles.muted}>Cancel</Text>
                  </Pressable>
                </View>
              )}
            </View>
          </GestureHandlerRootView>
        </Modal>
      </>
    )
  }

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <VendorScreenHeader title={typedText(data?.slab.name) ?? 'Slab'} fallback="/(tabs)" />
      <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        {body()}
      </KeyboardAvoidingView>
    </SafeAreaView>
  )
}

const styles = themed(() =>
  StyleSheet.create({
    safe: { flex: 1, backgroundColor: Colors.background },
    flex: { flex: 1 },
    content: { padding: Spacing.md, gap: Spacing.md },
    footer: { paddingHorizontal: Spacing.md, paddingTop: Spacing.sm, borderTopWidth: 1, borderTopColor: Colors.border, backgroundColor: Colors.surface },
    banner: { flexDirection: 'row', alignItems: 'center', gap: Spacing.xs, padding: Spacing.sm, borderRadius: Radius.md, backgroundColor: Colors.successLight },
    bannerText: { ...Type.footnote, color: Colors.successText, flex: 1 },
    card: { backgroundColor: Colors.surface, borderRadius: Radius.lg, padding: Spacing.md, gap: Spacing.sm },
    total: { ...Type.largeTitle, color: Colors.textPrimary, fontVariant: ['tabular-nums'] },
    muted: { ...Type.subhead, color: Colors.textSecondary },
    label: { ...Type.footnote, fontWeight: '600', color: Colors.textSecondary },
    body: { ...Type.callout, color: Colors.textPrimary },
    phaseTitle: { ...Type.title2, color: Colors.textPrimary },
    row: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm },
    sub: { gap: Spacing.xs, paddingTop: Spacing.sm, borderTopWidth: 1, borderTopColor: Colors.borderLight },
    primary: { minHeight: 48, alignItems: 'center', justifyContent: 'center', paddingHorizontal: Spacing.md, borderRadius: Radius.md, backgroundColor: Colors.primary },
    primaryText: { ...Type.subhead, fontWeight: '700', color: Colors.onPrimary, textAlign: 'center' },
    dim: { opacity: 0.5 },
    stage: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm, minHeight: 48, paddingHorizontal: Spacing.xs, borderRadius: Radius.md },
    stageCurrent: { backgroundColor: Colors.primaryLight },
    stagePct: { ...Type.subhead, fontWeight: '700', fontVariant: ['tabular-nums'] },
    input: { ...Type.subhead, flex: 1, minHeight: 48, paddingHorizontal: Spacing.sm, borderRadius: Radius.md, borderWidth: 1, borderColor: Colors.border, color: Colors.textPrimary },
    add: { minHeight: 48, justifyContent: 'center', paddingHorizontal: Spacing.md, borderRadius: Radius.md, backgroundColor: Colors.primary },
    complete: {
      minHeight: 52,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: Spacing.xs,
      borderRadius: Radius.md,
      borderWidth: 1,
      borderColor: Colors.successBorder,
      backgroundColor: Colors.successLight,
    },
    completeText: { ...Type.subhead, fontWeight: '700', color: Colors.successText },
    overlay: { flex: 1, justifyContent: 'center', padding: Spacing.lg, backgroundColor: Colors.overlay },
    sheet: { backgroundColor: Colors.surfaceElevated, borderRadius: Radius.xl, padding: Spacing.md, gap: Spacing.md },
    warning: { ...Type.subhead, color: Colors.warningText, backgroundColor: Colors.warningLight, borderRadius: Radius.md, padding: Spacing.sm },
    cancel: { minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  })
)
