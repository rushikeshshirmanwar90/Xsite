import CustomerEmptyState from '@/components/customer/CustomerEmptyState'
import CustomerHeader from '@/components/customer/CustomerHeader'
import PhaseTimeline, { stageStatus } from '@/components/customer/PhaseTimeline'
import PhotoHero, { heroText } from '@/components/customer/PhotoHero'
import ProgressRing from '@/components/customer/ProgressRing'
import UpdatesSection from '@/components/customer/UpdatesSection'
import { CUSTOMER_HOME, customerProjectHref } from '@/constants/customerRoutes'
import { Colors, Radius, Shadow, Spacing, themed } from '@/constants/theme'
import {
  customerErrorMessage,
  floorLabel,
  getMyProgress,
  getMyProperty,
  placeLine,
  propertySubtitle,
  propertyTitle,
  relativeTime,
} from '@/services/customerService'
import type { OwnedProperty, SectionProgress } from '@/types/customer'
import { Ionicons } from '@expo/vector-icons'
import { router, useLocalSearchParams } from 'expo-router'
import React, { useCallback, useEffect, useState } from 'react'
import { rawText, Text, tr } from '@/i18n/native';
import { Pressable, RefreshControl, ScrollView, StyleSheet, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'

type IoniconName = keyof typeof Ionicons.glyphMap

const Fact = ({ icon, label, value }: { icon: IoniconName; label: string; value: string }) => (
  <View style={styles.fact} accessible accessibilityLabel={tr(`${label}: ${value}`)}>
    <Ionicons name={icon} size={18} color={Colors.primaryText} />
    <Text style={styles.factValue} numberOfLines={1}>{value}</Text>
    <Text style={styles.factLabel}>{label}</Text>
  </View>
)

const Bone = ({ w, h, r = 6, style }: { w: number | `${number}%`; h: number; r?: number; style?: object }) => (
  <View style={[{ width: w, height: h, borderRadius: r, backgroundColor: Colors.fill }, style]} />
)

// One owned flat/house: photos, key facts, building progress with work stages, updates, and the project.
export default function CustomerPropertyScreen() {
  const params = useLocalSearchParams<{ id: string }>()
  const id = Array.isArray(params.id) ? params.id[0] : params.id
  const [property, setProperty] = useState<OwnedProperty | null>(null)
  const [error, setError] = useState<string | null>(null)
  // 403/404: the home was unlinked or isn't theirs, so retrying won't help
  const [notMine, setNotMine] = useState(false)
  const [refreshing, setRefreshing] = useState(false)
  // Bumped on pull-to-refresh so the update lists reload too
  const [refreshKey, setRefreshKey] = useState(0)
  // Stage-by-stage progress loads after the home, so the page shows as soon as possible
  const [stages, setStages] = useState<SectionProgress | null>(null)
  const [stagesError, setStagesError] = useState<string | null>(null)

  const loadStages = useCallback(async (sectionId: string) => {
    try {
      setStages(await getMyProgress(sectionId))
      setStagesError(null)
    } catch (e) {
      setStagesError(customerErrorMessage(e, "We couldn't load the work stages."))
    }
  }, [])

  const load = useCallback(async () => {
    if (!id) return
    try {
      const home = await getMyProperty(id)
      setProperty(home)
      setError(null)
      await loadStages(home.section.id)
    } catch (e) {
      setNotMine([403, 404].includes((e as any)?.response?.status))
      setError(customerErrorMessage(e, "We couldn't load this home. Check your connection and try again."))
    }
  }, [id, loadStages])

  useEffect(() => {
    load()
  }, [load])

  const onRefresh = useCallback(async () => {
    setRefreshing(true)
    setRefreshKey((k) => k + 1)
    try {
      await load()
    } finally {
      setRefreshing(false)
    }
  }, [load])

  const title = property ? propertyTitle(property) : 'My home'
  // The progress call is newer than the home's summary, so prefer it once it arrives
  const progress = stages ?? property?.buildingProgress
  const isFlat = property?.kind === 'flat'
  const buildingWord = isFlat ? 'building' : 'house'
  const photos = property?.section.images || []
  const txt = heroText(photos.length > 0)

  // "Now: 3rd slab · Shuttering" from the first unfinished stage
  const current = stages?.stages.find((s) => stageStatus(s) !== 'COMPLETED' && stageStatus(s) !== 'NOT_STARTED')
  const nowLine = current ? [current.name, current.currentPhase].filter(Boolean).join(' · ') : null

  const facts: { icon: IoniconName; label: string; value: string }[] = []
  if (property?.kind === 'flat') {
    if (property.unit?.type) facts.push({ icon: 'bed-outline', label: 'Type', value: property.unit.type })
    if (property.unit?.area) facts.push({ icon: 'resize-outline', label: 'Area', value: `${property.unit.area.toLocaleString('en-IN')} sq ft` })
    if (property.floor) facts.push({ icon: 'layers-outline', label: 'Floor', value: property.floor.name || floorLabel(property.floor.number).replace(' floor', '') })
    facts.push({ icon: 'business-outline', label: 'Building', value: property.section.name })
  } else if (property) {
    if (property.rowHouse) facts.push({ icon: 'home-outline', label: 'Row house', value: property.rowHouse.name })
    facts.push({ icon: 'key-outline', label: 'Ownership', value: 'Whole house' })
  }

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <CustomerHeader title={title} />
      <ScrollView
        contentContainerStyle={styles.scroll}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={Colors.primary} colors={[Colors.primary]} />
        }
      >
        {!property && !error ? (
          /* Page-shaped skeleton */
          <View accessible accessibilityLabel={tr("Loading your home")} accessibilityState={{ busy: true }}>
            <Bone w="100%" h={240} r={0} />
            <View style={styles.inner}>
              <View style={[styles.factsRow, { marginTop: Spacing.md }]}>
                {[0, 1, 2].map((i) => <Bone key={i} w="31%" h={72} r={Radius.lg} />)}
              </View>
              <Bone w="45%" h={16} style={{ marginTop: Spacing.lg }} />
              <Bone w="100%" h={140} r={Radius.xl} style={{ marginTop: Spacing.sm }} />
            </View>
          </View>
        ) : !property ? (
          <View style={styles.inner}>
            <View style={{ marginTop: Spacing.lg }}>
              <CustomerEmptyState
                icon={notMine ? 'lock-closed-outline' : 'cloud-offline-outline'}
                title="Couldn't open this home"
                message={error || ''}
                action={
                  notMine
                    ? { label: 'Back to My Home', onPress: () => router.replace(CUSTOMER_HOME) }
                    : { label: 'Try again', onPress: () => { setError(null); load() } }
                }
              />
            </View>
          </View>
        ) : (
          <>
            {/* Hero */}
            <PhotoHero images={photos} height={240} fallbackIcon={isFlat ? 'business-outline' : 'home-outline'}>
              <Text style={[styles.heroOverline, { color: txt.sub }]} numberOfLines={1}>{rawText(property.project.name)}</Text>
              <Text style={[styles.heroTitle, { color: txt.title }]} numberOfLines={1} accessibilityRole="header">{title}</Text>
              <Text style={[styles.heroSub, { color: txt.sub }]} numberOfLines={2}>{propertySubtitle(property)}</Text>
            </PhotoHero>

            <View style={styles.inner}>
              {/* Key facts */}
              {facts.length > 0 && (
                <View style={styles.factsRow}>
                  {facts.slice(0, 3).map((f) => <Fact key={f.label} {...f} />)}
                </View>
              )}

              {/* 1. Building progress */}
              <Text style={styles.sectionHeading} accessibilityRole="header">
                {isFlat ? `${property.section.name} progress` : 'Construction progress'}
              </Text>
              <View style={styles.card}>
                <View style={styles.progressRow}>
                  <ProgressRing value={progress!.overallProgress} size={96} stroke={10} label="complete" />
                  <View style={{ flex: 1, minWidth: 0 }}>
                    {progress!.overallProgress == null ? (
                      <>
                        <Text style={styles.progressTitle}>Not started yet</Text>
                        <Text style={styles.progressText}>
                          Progress shows here once your builder adds the {buildingWord}&apos;s work stages.
                        </Text>
                      </>
                    ) : (
                      <>
                        <Text style={styles.progressTitle}>
                          {progress!.overallProgress >= 100
                            ? 'Construction complete'
                            : `${progress!.stagesCompleted} of ${progress!.stagesTotal} stages done`}
                        </Text>
                        {!!nowLine && (
                          <View style={styles.nowRow}>
                            <View style={styles.liveDot} />
                            <Text style={styles.nowText} numberOfLines={2}>Now: {nowLine}</Text>
                          </View>
                        )}
                        {!!relativeTime(progress!.lastUpdatedAt) && (
                          <Text style={styles.progressText}>Updated {relativeTime(progress!.lastUpdatedAt)}</Text>
                        )}
                      </>
                    )}
                  </View>
                </View>

                {/* Stage-by-stage timeline */}
                {stages && stages.stages.length > 0 ? (
                  <View style={styles.timelineWrap}>
                    <Text style={styles.timelineHeading}>Work stages · tap one for details</Text>
                    <PhaseTimeline key={stages.sectionId} stages={stages.stages} />
                  </View>
                ) : !stages && !stagesError ? (
                  <View style={[styles.timelineWrap, { gap: Spacing.md }]} accessible accessibilityLabel={tr("Loading work stages")}>
                    {[0, 1, 2].map((i) => (
                      <View key={i} style={{ flexDirection: 'row', gap: Spacing.md, alignItems: 'center' }}>
                        <Bone w={24} h={24} r={12} />
                        <View style={{ flex: 1, gap: 6 }}>
                          <Bone w="50%" h={12} />
                          <Bone w="100%" h={6} />
                        </View>
                      </View>
                    ))}
                  </View>
                ) : stagesError && !stages ? (
                  <View style={[styles.timelineWrap, styles.stagesErrorRow]}>
                    <Ionicons name="cloud-offline-outline" size={18} color={Colors.textSecondary} />
                    <Text style={styles.stagesErrorText}>{stagesError}</Text>
                    <Pressable
                      onPress={() => {
                        setStagesError(null)
                        loadStages(property.section.id)
                      }}
                      style={({ pressed }) => [styles.retryBtn, pressed && { opacity: 0.7 }]}
                      accessibilityRole="button"
                      accessibilityLabel={tr("Try loading the work stages again")}
                    >
                      <Text style={styles.retryText}>Retry</Text>
                    </Pressable>
                  </View>
                ) : null}
              </View>

              {/* 2. Updates for this flat only (D1: empty until interior work) */}
              {isFlat && (
                <>
                  <View style={styles.headingRow}>
                    <Ionicons name="key-outline" size={16} color={Colors.successText} />
                    <Text style={styles.sectionHeadingInline} accessibilityRole="header">Updates for your flat</Text>
                  </View>
                  <UpdatesSection
                    sectionId={property.section.id}
                    scope="mine"
                    unitId={property.unit?.id}
                    refreshKey={refreshKey}
                    empty={{
                      icon: 'images-outline',
                      title: 'No flat updates yet',
                      message: "Your flat's own updates will appear here once interior work begins. Until then, follow the building's progress above.",
                    }}
                  />
                </>
              )}

              {/* 3. Updates for the whole building / house */}
              <View style={styles.headingRow}>
                <Ionicons name={isFlat ? 'people-outline' : 'home-outline'} size={16} color={Colors.primaryText} />
                <Text style={styles.sectionHeadingInline} accessibilityRole="header">
                  {isFlat ? 'Building updates' : 'House updates'}
                </Text>
              </View>
              <UpdatesSection
                sectionId={property.section.id}
                scope="building"
                refreshKey={refreshKey}
                empty={{
                  icon: 'camera-outline',
                  title: 'No updates yet',
                  message: `Photos and notes from the site team about the ${buildingWord} will appear here.`,
                }}
              />

              {/* About the project */}
              <Pressable
                style={({ pressed }) => [styles.card, styles.linkRow, pressed && { opacity: 0.85 }]}
                android_ripple={{ color: Colors.primaryLight }}
                onPress={() => router.push(customerProjectHref(property.project.id))}
                accessibilityRole="button"
                accessibilityLabel={tr(`About ${property.project.name}`)}
                accessibilityHint={tr("Opens project details and builder contact")}
              >
                <View style={styles.linkIcon}>
                  <Ionicons name="business" size={20} color={Colors.primaryText} />
                </View>
                <View style={{ flex: 1, minWidth: 0 }}>
                  <Text style={styles.linkTitle} numberOfLines={1}>About {rawText(property.project.name)}</Text>
                  <Text style={styles.linkText} numberOfLines={1}>
                    {placeLine(property.project) || 'Project details and builder contact'}
                  </Text>
                </View>
                <Ionicons name="chevron-forward" size={18} color={Colors.textTertiary} />
              </Pressable>
            </View>
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  )
}

const styles = themed(() => StyleSheet.create({
  safe: { flex: 1, backgroundColor: Colors.background },
  scroll: { paddingBottom: Spacing.xxl },
  inner: { paddingHorizontal: Spacing.md },
  heroOverline: { fontSize: 12, fontWeight: '700', textTransform: 'uppercase', letterSpacing: 0.5 },
  heroTitle: { fontSize: 28, fontWeight: '700', marginTop: 2 },
  heroSub: { fontSize: 14, marginTop: 2, lineHeight: 20 },
  factsRow: { flexDirection: 'row', gap: Spacing.sm, marginTop: Spacing.md },
  fact: {
    flex: 1,
    minWidth: 0,
    backgroundColor: Colors.surface,
    borderRadius: Radius.lg,
    borderWidth: 1,
    borderColor: Colors.border,
    paddingVertical: Spacing.sm + 2,
    paddingHorizontal: Spacing.sm,
    alignItems: 'center',
    gap: 2,
  },
  factValue: { fontSize: 14, fontWeight: '700', color: Colors.textPrimary, marginTop: 2 },
  factLabel: { fontSize: 12, color: Colors.textSecondary },
  sectionHeading: { fontSize: 17, fontWeight: '700', color: Colors.textPrimary, marginTop: Spacing.lg, marginBottom: Spacing.sm },
  headingRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: Spacing.lg, marginBottom: Spacing.sm },
  sectionHeadingInline: { fontSize: 17, fontWeight: '700', color: Colors.textPrimary },
  card: {
    backgroundColor: Colors.surface,
    borderRadius: Radius.xl,
    borderWidth: 1,
    borderColor: Colors.border,
    padding: Spacing.md,
    ...Shadow.sm,
  },
  progressRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md },
  progressTitle: { fontSize: 17, fontWeight: '700', color: Colors.textPrimary },
  progressText: { fontSize: 13, color: Colors.textSecondary, marginTop: 4, lineHeight: 18 },
  nowRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 6 },
  liveDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: Colors.primary },
  nowText: { flex: 1, fontSize: 14, fontWeight: '600', color: Colors.primaryText },
  timelineWrap: {
    marginTop: Spacing.md,
    paddingTop: Spacing.md,
    borderTopWidth: 1,
    borderTopColor: Colors.borderLight,
  },
  timelineHeading: {
    fontSize: 12,
    fontWeight: '700',
    color: Colors.textSecondary,
    textTransform: 'uppercase',
    letterSpacing: 0.4,
    marginBottom: Spacing.xs,
  },
  stagesErrorRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm },
  stagesErrorText: { flex: 1, fontSize: 13, color: Colors.textSecondary },
  retryBtn: { minHeight: 44, minWidth: 44, paddingHorizontal: Spacing.md, alignItems: 'center', justifyContent: 'center' },
  retryText: { fontSize: 14, fontWeight: '600', color: Colors.primaryText },
  linkRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md, marginTop: Spacing.xl, overflow: 'hidden' },
  linkIcon: {
    width: 44,
    height: 44,
    borderRadius: Radius.md,
    backgroundColor: Colors.primaryLight,
    alignItems: 'center',
    justifyContent: 'center',
  },
  linkTitle: { fontSize: 16, fontWeight: '600', color: Colors.textPrimary },
  linkText: { fontSize: 13, color: Colors.textSecondary, marginTop: 2 },
}))
