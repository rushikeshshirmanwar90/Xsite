import CustomerEmptyState from '@/components/customer/CustomerEmptyState'
import CustomerHeader from '@/components/customer/CustomerHeader'
import PhotoHero, { heroText } from '@/components/customer/PhotoHero'
import ProgressRing from '@/components/customer/ProgressRing'
import { CUSTOMER_HOME } from '@/constants/customerRoutes'
import { Colors, Radius, Shadow, Spacing, themed } from '@/constants/theme'
import { customerErrorMessage, getMyProject, placeLine } from '@/services/customerService'
import type { CustomerProject } from '@/types/customer'
import { Ionicons } from '@expo/vector-icons'
import { Image } from 'expo-image'
import { router, useLocalSearchParams } from 'expo-router'
import React, { useCallback, useEffect, useState } from 'react'
import { rawText, Text, toast, tr, typedText } from '@/i18n/native';
import { Linking, Platform, Pressable, RefreshControl, ScrollView, StyleSheet, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'

type IoniconName = keyof typeof Ionicons.glyphMap

const STATUS: Record<string, { label: string; fg: string; bg: string; icon: IoniconName }> = themed(() => ({
  ongoing: { label: 'Under construction', fg: Colors.primaryText, bg: Colors.primaryLight, icon: 'construct' },
  upcoming: { label: 'Starting soon', fg: Colors.warningText, bg: Colors.warningLight, icon: 'time' },
  completed: { label: 'Completed', fg: Colors.successText, bg: Colors.successLight, icon: 'checkmark-circle' },
}))

const ABOUT_LINES = 5

const openLink = async (url: string, fallback: string) => {
  try {
    await Linking.openURL(url)
  } catch {
    toast.error(fallback)
  }
}

const sectionIcon = (type: string): IoniconName =>
  type === 'row house' ? 'home-outline' : type === 'building' ? 'business-outline' : 'layers-outline'

const Bone = ({ w, h, r = 6, style }: { w: number | `${number}%`; h: number; r?: number; style?: object }) => (
  <View style={[{ width: w, height: h, borderRadius: r, backgroundColor: Colors.fill }, style]} />
)

// Project info for a buyer: photos, status, location, progress, description, what's being built, builder.
// No budgets, costs, materials or staff (the API doesn't send them).
export default function CustomerProjectScreen() {
  const params = useLocalSearchParams<{ id: string }>()
  const id = Array.isArray(params.id) ? params.id[0] : params.id
  const [project, setProject] = useState<CustomerProject | null>(null)
  const [error, setError] = useState<string | null>(null)
  // 403/404: the home was unlinked or isn't theirs, so retrying won't help
  const [notMine, setNotMine] = useState(false)
  const [refreshing, setRefreshing] = useState(false)
  const [aboutOpen, setAboutOpen] = useState(false)
  const [aboutLong, setAboutLong] = useState(false)

  const load = useCallback(async () => {
    if (!id) return
    try {
      setProject(await getMyProject(id))
      setError(null)
    } catch (e) {
      setNotMine([403, 404].includes((e as any)?.response?.status))
      setError(customerErrorMessage(e, "We couldn't load this project. Check your connection and try again."))
    }
  }, [id])

  useEffect(() => {
    load()
  }, [load])

  const onRefresh = useCallback(async () => {
    setRefreshing(true)
    try {
      await load()
    } finally {
      setRefreshing(false)
    }
  }, [load])

  const status = STATUS[project?.projectType || 'ongoing'] || STATUS.ongoing
  const place = project
    ? placeLine({ address: [project.address, project.area].filter(Boolean).join(', '), city: project.city, state: project.state })
    : ''
  const txt = heroText((project?.images.length ?? 0) > 0)

  const openMaps = () => {
    const q = encodeURIComponent([project?.name, place].filter(Boolean).join(', '))
    const url = Platform.OS === 'ios' ? `http://maps.apple.com/?q=${q}` : `https://www.google.com/maps/search/?api=1&query=${q}`
    openLink(url, "Couldn't open maps")
  }

  const buildings = project?.sections.filter((s) => s.type === 'building').length ?? 0
  const rowHouses = project?.sections.filter((s) => s.type === 'row house').length ?? 0

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <CustomerHeader title={typedText(project?.name) || 'Project'} />
      <ScrollView
        contentContainerStyle={styles.scroll}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={Colors.primary} colors={[Colors.primary]} />
        }
      >
        {!project && !error ? (
          <View accessible accessibilityLabel={tr("Loading the project")} accessibilityState={{ busy: true }}>
            <Bone w="100%" h={260} r={0} />
            <View style={styles.inner}>
              <Bone w="100%" h={96} r={Radius.xl} style={{ marginTop: Spacing.md }} />
              <Bone w="30%" h={16} style={{ marginTop: Spacing.lg }} />
              <Bone w="100%" h={12} style={{ marginTop: Spacing.sm }} />
              <Bone w="85%" h={12} style={{ marginTop: 6 }} />
            </View>
          </View>
        ) : !project ? (
          <View style={[styles.inner, { marginTop: Spacing.lg }]}>
            <CustomerEmptyState
              icon={notMine ? 'lock-closed-outline' : 'cloud-offline-outline'}
              title="Couldn't open this project"
              message={error || ''}
              action={
                notMine
                  ? { label: 'Back to My Home', onPress: () => router.replace(CUSTOMER_HOME) }
                  : { label: 'Try again', onPress: () => { setError(null); load() } }
              }
            />
          </View>
        ) : (
          <>
            {/* Hero */}
            <PhotoHero images={project.images} height={260} fallbackIcon="business-outline">
              <View style={[styles.statusPill, { backgroundColor: status.bg }]}>
                <Ionicons name={status.icon} size={12} color={status.fg} />
                <Text style={[styles.statusText, { color: status.fg }]}>{status.label}</Text>
              </View>
              <Text style={[styles.heroTitle, { color: txt.title }]} numberOfLines={2} accessibilityRole="header">
                {rawText(project.name)}
              </Text>
            </PhotoHero>

            <View style={styles.inner}>
              {/* Location */}
              {!!place && (
                <Pressable
                  onPress={openMaps}
                  style={({ pressed }) => [styles.card, styles.placeRow, pressed && { opacity: 0.85 }]}
                  android_ripple={{ color: Colors.primaryLight }}
                  accessibilityRole="link"
                  accessibilityLabel={tr(`Location: ${place}`)}
                  accessibilityHint={tr("Opens maps")}
                >
                  <View style={styles.iconTile}>
                    <Ionicons name="location" size={20} color={Colors.primaryText} />
                  </View>
                  <Text style={styles.place} numberOfLines={3}>{place}</Text>
                  <View style={styles.mapsChip}>
                    <Ionicons name="navigate-outline" size={14} color={Colors.primaryText} />
                    <Text style={styles.mapsText}>Map</Text>
                  </View>
                </Pressable>
              )}

              {/* Progress + quick numbers */}
              <View style={[styles.card, styles.statsCard]}>
                <ProgressRing value={project.overallProgress} size={84} stroke={9} label="done" />
                <View style={{ flex: 1, minWidth: 0, gap: Spacing.sm }}>
                  <Text style={styles.cardTitle}>
                    {project.overallProgress == null ? 'Progress not tracked yet' : 'Overall project progress'}
                  </Text>
                  <View style={styles.statRow}>
                    {buildings > 0 && (
                      <View style={styles.stat}>
                        <Text style={styles.statValue}>{buildings}</Text>
                        <Text style={styles.statLabel}>{buildings === 1 ? 'Building' : 'Buildings'}</Text>
                      </View>
                    )}
                    {rowHouses > 0 && (
                      <View style={styles.stat}>
                        <Text style={styles.statValue}>{rowHouses}</Text>
                        <Text style={styles.statLabel}>{rowHouses === 1 ? 'Row house' : 'Row houses'}</Text>
                      </View>
                    )}
                    {buildings === 0 && rowHouses === 0 && (
                      <Text style={styles.cardText}>Across every stage of {rawText(project.name)}.</Text>
                    )}
                  </View>
                </View>
              </View>

              {/* About */}
              {!!project.description && (
                <>
                  <Text style={styles.heading} accessibilityRole="header">About the project</Text>
                  <View style={styles.card}>
                    <Text
                      style={styles.body}
                      numberOfLines={aboutOpen ? undefined : ABOUT_LINES}
                      onTextLayout={(e) => {
                        if (!aboutOpen && !aboutLong && e.nativeEvent.lines.length >= ABOUT_LINES) setAboutLong(true)
                      }}
                    >
                      {rawText(project.description)}
                    </Text>
                    {aboutLong && (
                      <Pressable onPress={() => setAboutOpen((v) => !v)} style={styles.moreBtn} hitSlop={8} accessibilityRole="button">
                        <Text style={styles.moreText}>{aboutOpen ? 'Show less' : 'Read more'}</Text>
                        <Ionicons name={aboutOpen ? 'chevron-up' : 'chevron-down'} size={16} color={Colors.primaryText} />
                      </Pressable>
                    )}
                  </View>
                </>
              )}

              {/* What's being built */}
              {project.sections.length > 0 && (
                <>
                  <Text style={styles.heading} accessibilityRole="header">
                    What&apos;s being built ({project.sections.length})
                  </Text>
                  <View style={[styles.card, { paddingVertical: Spacing.xs }]}>
                    {project.sections.map((s, i) => (
                      <View
                        key={`${s.name}-${i}`}
                        style={[styles.sectionRow, i > 0 && styles.sectionDivider]}
                        accessible
                        accessibilityLabel={tr(`${s.name}, ${s.kindLabel}`)}
                      >
                        <View style={styles.iconTileSm}>
                          <Ionicons name={sectionIcon(s.type)} size={16} color={Colors.primaryText} />
                        </View>
                        <Text style={styles.sectionName} numberOfLines={1}>{rawText(s.name)}</Text>
                        <View style={styles.kindChip}>
                          <Text style={styles.kindText}>{s.kindLabel}</Text>
                        </View>
                      </View>
                    ))}
                  </View>
                </>
              )}

              {/* Builder */}
              {!!project.builder?.name && (
                <>
                  <Text style={styles.heading} accessibilityRole="header">Your builder</Text>
                  <View style={styles.card}>
                    <View style={styles.builderRow}>
                      {project.builder.logo ? (
                        <Image source={{ uri: project.builder.logo }} style={styles.logo} contentFit="contain" accessibilityLabel={tr(`${project.builder.name} logo`)} />
                      ) : (
                        <View style={[styles.logo, styles.logoFallback]}>
                          <Text style={styles.logoInitial}>{project.builder.name.charAt(0).toUpperCase()}</Text>
                        </View>
                      )}
                      <View style={{ flex: 1, minWidth: 0 }}>
                        <Text style={styles.cardTitle} numberOfLines={1}>{rawText(project.builder.name)}</Text>
                        <Text style={styles.cardText}>Questions about your home, payments or documents? Get in touch.</Text>
                      </View>
                    </View>
                    {(!!project.builder.phoneNumber || !!project.builder.email) && (
                      <View style={styles.contactRow}>
                        {!!project.builder.phoneNumber && (
                          <Pressable
                            style={({ pressed }) => [styles.contactBtn, styles.contactPrimary, pressed && { opacity: 0.85 }]}
                            onPress={() => openLink(`tel:${project.builder!.phoneNumber}`, "Couldn't open the phone app")}
                            accessibilityRole="button"
                            accessibilityLabel={tr(`Call ${project.builder.name}`)}
                          >
                            <Ionicons name="call" size={16} color={Colors.onPrimary} />
                            <Text style={[styles.contactText, { color: Colors.onPrimary }]}>Call</Text>
                          </Pressable>
                        )}
                        {!!project.builder.email && (
                          <Pressable
                            style={({ pressed }) => [styles.contactBtn, pressed && { opacity: 0.85 }]}
                            onPress={() => openLink(`mailto:${project.builder!.email}`, "Couldn't open the mail app")}
                            accessibilityRole="button"
                            accessibilityLabel={tr(`Email ${project.builder.name}`)}
                          >
                            <Ionicons name="mail-outline" size={16} color={Colors.primaryText} />
                            <Text style={styles.contactText}>Email</Text>
                          </Pressable>
                        )}
                      </View>
                    )}
                  </View>
                </>
              )}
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
  statusPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    alignSelf: 'flex-start',
    borderRadius: Radius.full,
    paddingHorizontal: 10,
    paddingVertical: 4,
  },
  statusText: { fontSize: 12, fontWeight: '700' },
  heroTitle: { fontSize: 28, fontWeight: '700', marginTop: Spacing.sm },
  card: {
    backgroundColor: Colors.surface,
    borderRadius: Radius.xl,
    borderWidth: 1,
    borderColor: Colors.border,
    padding: Spacing.md,
    ...Shadow.sm,
  },
  placeRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md, marginTop: Spacing.md, overflow: 'hidden' },
  iconTile: { width: 44, height: 44, borderRadius: Radius.md, backgroundColor: Colors.primaryLight, alignItems: 'center', justifyContent: 'center' },
  iconTileSm: { width: 32, height: 32, borderRadius: Radius.sm, backgroundColor: Colors.primaryLight, alignItems: 'center', justifyContent: 'center' },
  place: { flex: 1, fontSize: 14, color: Colors.textPrimary, lineHeight: 20 },
  mapsChip: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 10, paddingVertical: 6, borderRadius: Radius.full, borderWidth: 1, borderColor: Colors.primary },
  mapsText: { fontSize: 13, fontWeight: '600', color: Colors.primaryText },
  statsCard: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md, marginTop: Spacing.md },
  statRow: { flexDirection: 'row', gap: Spacing.lg, flexWrap: 'wrap' },
  stat: {},
  statValue: { fontSize: 20, fontWeight: '700', color: Colors.textPrimary, fontVariant: ['tabular-nums'] },
  statLabel: { fontSize: 12, color: Colors.textSecondary },
  heading: { fontSize: 17, fontWeight: '700', color: Colors.textPrimary, marginTop: Spacing.lg, marginBottom: Spacing.sm },
  body: { fontSize: 15, lineHeight: 23, color: Colors.textPrimary },
  moreBtn: { flexDirection: 'row', alignItems: 'center', gap: 2, alignSelf: 'flex-start', minHeight: 36, marginTop: 4 },
  moreText: { fontSize: 14, fontWeight: '600', color: Colors.primaryText },
  cardTitle: { fontSize: 16, fontWeight: '600', color: Colors.textPrimary },
  cardText: { fontSize: 13, color: Colors.textSecondary, marginTop: 2, lineHeight: 18 },
  sectionRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm + 4, minHeight: 52 },
  sectionDivider: { borderTopWidth: 1, borderTopColor: Colors.borderLight },
  sectionName: { flex: 1, fontSize: 15, fontWeight: '500', color: Colors.textPrimary },
  kindChip: { paddingHorizontal: 8, paddingVertical: 3, borderRadius: Radius.full, backgroundColor: Colors.fill },
  kindText: { fontSize: 12, fontWeight: '600', color: Colors.textSecondary },
  builderRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md },
  logo: { width: 52, height: 52, borderRadius: Radius.md, backgroundColor: Colors.fill },
  logoFallback: { alignItems: 'center', justifyContent: 'center', backgroundColor: Colors.primary },
  logoInitial: { fontSize: 22, fontWeight: '700', color: Colors.onPrimary },
  contactRow: { flexDirection: 'row', gap: Spacing.sm, marginTop: Spacing.md },
  contactBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    minHeight: 48,
    borderRadius: Radius.lg,
    borderWidth: 1,
    borderColor: Colors.primary,
    backgroundColor: Colors.surface,
  },
  contactPrimary: { backgroundColor: Colors.primary },
  contactText: { fontSize: 15, fontWeight: '600', color: Colors.primaryText },
}))
