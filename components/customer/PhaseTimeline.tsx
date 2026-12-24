import { Colors, Radius, Spacing, themed } from '@/constants/theme'
import { relativeTime } from '@/services/customerService'
import type { CustomerStage, PhaseStatus } from '@/types/customer'
import { Ionicons } from '@expo/vector-icons'
import React, { useState } from 'react'
import { rawText, Text, tr } from '@/i18n/native';
import { LayoutAnimation, Platform, Pressable, StyleSheet, UIManager, View } from 'react-native'

if (Platform.OS === 'android' && UIManager.setLayoutAnimationEnabledExperimental) {
  UIManager.setLayoutAnimationEnabledExperimental(true)
}

type IoniconName = keyof typeof Ionicons.glyphMap

// Look of each status. Text colours are the dark "…Text" tokens so they pass contrast on light chips.
const STATUS: Record<PhaseStatus, { label: string; fg: string; bg: string; bar: string; icon: IoniconName }> = themed(() => ({
  COMPLETED: { label: 'Done', fg: Colors.successText, bg: Colors.successLight, bar: Colors.success, icon: 'checkmark' },
  IN_PROGRESS: { label: 'In progress', fg: Colors.primaryText, bg: Colors.primaryLight, bar: Colors.primary, icon: 'construct' },
  ON_HOLD: { label: 'On hold', fg: Colors.warningText, bg: Colors.warningLight, bar: Colors.warning, icon: 'pause' },
  NOT_STARTED: { label: 'Not started', fg: Colors.textSecondary, bg: Colors.fill, bar: Colors.border, icon: 'ellipse-outline' },
}))

/** A stage's overall status, from its own flag, % and its phases */
export const stageStatus = (s: CustomerStage): PhaseStatus => {
  if (s.isCompleted || s.progress >= 100) return 'COMPLETED'
  if (s.phases.some((p) => p.status === 'IN_PROGRESS') || (s.progress > 0 && !s.phases.some((p) => p.status === 'ON_HOLD')))
    return 'IN_PROGRESS'
  if (s.phases.some((p) => p.status === 'ON_HOLD')) return 'ON_HOLD'
  return 'NOT_STARTED'
}

const Bar = ({ value, color, height = 6 }: { value: number; color: string; height?: number }) => (
  <View style={[styles.barTrack, { height, borderRadius: height / 2 }]}>
    {value > 0 && <View style={{ width: `${Math.min(100, value)}%`, height, borderRadius: height / 2, backgroundColor: color }} />}
  </View>
)

const Chip = ({ status }: { status: PhaseStatus }) => {
  const s = STATUS[status]
  return (
    <View style={[styles.chip, { backgroundColor: s.bg }]}>
      <Text style={[styles.chipText, { color: s.fg }]}>{s.label}</Text>
    </View>
  )
}

const StageRow = ({
  stage,
  isLast,
  expanded,
  onToggle,
}: {
  stage: CustomerStage
  isLast: boolean
  expanded: boolean
  onToggle: () => void
}) => {
  const status = stageStatus(stage)
  const look = STATUS[status]
  const hasPhases = stage.phases.length > 0
  const updated = relativeTime(stage.lastUpdatedAt)

  return (
    <View style={styles.stageWrap}>
      {/* Rail: status dot + connecting line */}
      <View style={styles.rail}>
        <View
          style={[
            styles.dot,
            status === 'NOT_STARTED'
              ? { backgroundColor: Colors.surface, borderColor: Colors.border }
              : { backgroundColor: look.bar, borderColor: look.bar },
          ]}
        >
          {status !== 'NOT_STARTED' && <Ionicons name={look.icon} size={12} color={Colors.onPrimary} />}
        </View>
        {!isLast && <View style={[styles.line, status === 'COMPLETED' && { backgroundColor: Colors.successBorder }]} />}
      </View>

      <View style={styles.stageBody}>
        <Pressable
          onPress={hasPhases ? onToggle : undefined}
          disabled={!hasPhases}
          style={({ pressed }) => [styles.stageHeader, pressed && { opacity: 0.7 }]}
          accessibilityRole={hasPhases ? 'button' : 'text'}
          accessibilityState={hasPhases ? { expanded } : undefined}
          accessibilityLabel={tr(`${stage.name}, ${look.label}, ${stage.progress} percent${
            stage.currentPhase ? `, now ${stage.currentPhase}` : ''
          }`)}
          accessibilityHint={tr(hasPhases ? (expanded ? 'Hides the work steps' : 'Shows the work steps') : undefined)}
        >
          <View style={styles.stageTitleRow}>
            <Text style={styles.stageName} numberOfLines={2}>{stage.name}</Text>
            <Text style={[styles.stagePct, { color: status === 'NOT_STARTED' ? Colors.textTertiary : Colors.textPrimary }]}>
              {stage.progress}%
            </Text>
            {hasPhases && (
              <Ionicons name={expanded ? 'chevron-up' : 'chevron-down'} size={18} color={Colors.textTertiary} />
            )}
          </View>
          <Bar value={stage.progress} color={look.bar} />
          <View style={styles.metaRow}>
            <Chip status={status} />
            {!!stage.currentPhase && (
              <Text style={styles.metaText} numberOfLines={1}>Now: {stage.currentPhase}</Text>
            )}
            {!stage.currentPhase && !!updated && status !== 'NOT_STARTED' && (
              <Text style={styles.metaText} numberOfLines={1}>Updated {updated}</Text>
            )}
          </View>
        </Pressable>

        {expanded && hasPhases && (
          <View style={styles.phaseList}>
            {stage.phases.map((p, i) => {
              const pl = STATUS[p.status]
              return (
                <View
                  key={`${p.order}-${p.name}-${i}`}
                  style={[styles.phase, i > 0 && styles.phaseDivider]}
                  accessible
                  accessibilityLabel={tr(`${p.name}, ${pl.label}, ${p.progress} percent`)}
                >
                  <View style={styles.phaseTop}>
                    <Text style={styles.phaseName} numberOfLines={2}>{rawText(p.name)}</Text>
                    <Text style={styles.phasePct}>{p.progress}%</Text>
                  </View>
                  <Bar value={p.progress} color={pl.bar} height={4} />
                  <View style={styles.phaseChipRow}>
                    <Chip status={p.status} />
                  </View>
                  {p.subPhases.length > 0 && (
                    <View style={styles.subList}>
                      {p.subPhases.map((sp, j) => (
                        <View key={`${sp.name}-${j}`} style={styles.subRow}>
                          <Ionicons
                            name={sp.status === 'COMPLETED' ? 'checkmark-circle' : sp.status === 'NOT_STARTED' ? 'ellipse-outline' : 'time-outline'}
                            size={14}
                            color={STATUS[sp.status].fg}
                          />
                          <Text style={styles.subName} numberOfLines={1}>{sp.name}</Text>
                          <Text style={styles.subPct}>{sp.progress}%</Text>
                        </View>
                      ))}
                    </View>
                  )}
                </View>
              )
            })}
          </View>
        )}
      </View>
    </View>
  )
}

// Building work stages as a vertical timeline. Tapping a stage shows its phases and sub-steps.
// The first unfinished stage starts open, so the customer sees what's happening now.
const PhaseTimeline = ({ stages }: { stages: CustomerStage[] }) => {
  const [open, setOpen] = useState<Set<string>>(() => {
    const current = stages.find((s) => stageStatus(s) !== 'COMPLETED' && s.phases.length > 0)
    return new Set(current ? [current.id] : [])
  })

  const toggle = (id: string) => {
    LayoutAnimation.configureNext(LayoutAnimation.create(200, 'easeInEaseOut', 'opacity'))
    setOpen((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  return (
    <View>
      {stages.map((s, i) => (
        <StageRow key={s.id} stage={s} isLast={i === stages.length - 1} expanded={open.has(s.id)} onToggle={() => toggle(s.id)} />
      ))}
    </View>
  )
}

const DOT = 24

const styles = themed(() => StyleSheet.create({
  stageWrap: { flexDirection: 'row' },
  rail: { width: DOT, alignItems: 'center' },
  dot: {
    width: DOT,
    height: DOT,
    borderRadius: DOT / 2,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 12,
  },
  line: { flex: 1, width: 2, backgroundColor: Colors.border, marginTop: 2 },
  stageBody: { flex: 1, marginLeft: Spacing.md, paddingBottom: Spacing.md },
  stageHeader: { minHeight: 44, paddingVertical: Spacing.sm, gap: Spacing.sm },
  stageTitleRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm },
  stageName: { flex: 1, fontSize: 15, fontWeight: '600', color: Colors.textPrimary },
  stagePct: { fontSize: 14, fontWeight: '700', fontVariant: ['tabular-nums'] },
  barTrack: { width: '100%', backgroundColor: Colors.fill, overflow: 'hidden' },
  metaRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm, flexWrap: 'wrap' },
  metaText: { flexShrink: 1, fontSize: 13, color: Colors.textSecondary },
  chip: { paddingHorizontal: Spacing.sm, paddingVertical: 2, borderRadius: Radius.full },
  chipText: { fontSize: 12, fontWeight: '600' },
  phaseList: {
    backgroundColor: Colors.background,
    borderRadius: Radius.lg,
    borderWidth: 1,
    borderColor: Colors.borderLight,
    paddingHorizontal: Spacing.md,
    marginTop: Spacing.xs,
  },
  phase: { paddingVertical: Spacing.md, gap: 6 },
  phaseDivider: { borderTopWidth: 1, borderTopColor: Colors.border },
  phaseTop: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm },
  phaseName: { flex: 1, fontSize: 14, fontWeight: '600', color: Colors.textPrimary },
  phasePct: { fontSize: 13, fontWeight: '600', color: Colors.textSecondary, fontVariant: ['tabular-nums'] },
  phaseChipRow: { flexDirection: 'row' },
  subList: { marginTop: 2, gap: 4 },
  subRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  subName: { flex: 1, fontSize: 13, color: Colors.textSecondary },
  subPct: { fontSize: 12, color: Colors.textTertiary, fontVariant: ['tabular-nums'] },
}))

export default PhaseTimeline
