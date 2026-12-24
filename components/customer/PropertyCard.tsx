import { Colors, Radius, Shadow, Spacing, themed } from '@/constants/theme'
import { propertySubtitle, propertyTitle, relativeTime } from '@/services/customerService'
import type { OwnedProperty } from '@/types/customer'
import { Ionicons } from '@expo/vector-icons'
import { Image } from 'expo-image'
import React from 'react'
import { rawText, Text, tr } from '@/i18n/native';
import { Pressable, StyleSheet, View } from 'react-native'
import ProgressRing from './ProgressRing'

type Tone = { label: string; fg: string; bg: string; icon: keyof typeof Ionicons.glyphMap }

/** Build stage of a home, as a short coloured status */
const statusTone = (p: OwnedProperty['buildingProgress']): Tone => {
  if (p.overallProgress == null)
    return { label: 'Not started yet', fg: Colors.textSecondary, bg: Colors.fill, icon: 'time-outline' }
  if (p.overallProgress >= 100)
    return { label: 'Construction complete', fg: Colors.successText, bg: Colors.successLight, icon: 'checkmark-circle' }
  return { label: 'Under construction', fg: Colors.primaryText, bg: Colors.primaryLight, icon: 'construct' }
}

// One owned flat or house on My Home: cover photo, what it is, and how far the building is.
const PropertyCard = ({ property, onPress }: { property: OwnedProperty; onPress: () => void }) => {
  const cover = property.section.images[0]
  const progress = property.buildingProgress
  const updated = relativeTime(progress.lastUpdatedAt)
  const title = propertyTitle(property)
  const tone = statusTone(progress)
  const stages =
    progress.overallProgress != null && progress.stagesTotal > 0
      ? `${progress.stagesCompleted} of ${progress.stagesTotal} stages done`
      : progress.overallProgress == null
        ? 'Progress appears once work stages are added'
        : null

  return (
    <Pressable
      onPress={onPress}
      android_ripple={{ color: Colors.primaryLight }}
      style={({ pressed }) => [styles.card, pressed && styles.pressed]}
      accessibilityRole="button"
      accessibilityLabel={tr(`${title}, ${property.project.name}. ${tone.label}${
        progress.overallProgress != null ? `, ${progress.overallProgress} percent` : ''
      }${stages ? `. ${stages}` : ''}`)}
      accessibilityHint={tr("Opens construction progress and updates")}
    >
      <View style={styles.coverWrap}>
        {cover ? (
          <Image source={{ uri: cover }} style={styles.cover} contentFit="cover" transition={200} cachePolicy="memory-disk" />
        ) : (
          <View style={[styles.cover, styles.coverPlaceholder]}>
            <Ionicons name={property.kind === 'flat' ? 'business-outline' : 'home-outline'} size={40} color={Colors.primaryText} />
            <Text style={styles.placeholderText} numberOfLines={1}>{rawText(property.project.name)}</Text>
          </View>
        )}
        <View style={styles.chipRow} pointerEvents="none">
          <View style={styles.kindChip}>
            <Ionicons name={property.kind === 'flat' ? 'business' : 'home'} size={12} color={Colors.onPrimary} />
            <Text style={styles.kindChipText}>{property.kind === 'flat' ? 'Flat' : 'House'}</Text>
          </View>
        </View>
      </View>

      <View style={styles.body}>
        <View style={styles.textCol}>
          <Text style={styles.project} numberOfLines={1}>{rawText(property.project.name)}</Text>
          <Text style={styles.title} numberOfLines={1}>{title}</Text>
          <Text style={styles.subtitle} numberOfLines={2}>{propertySubtitle(property)}</Text>
        </View>
        <ProgressRing value={progress.overallProgress} size={64} />
      </View>

      <View style={styles.footer}>
        <View style={[styles.statusPill, { backgroundColor: tone.bg }]}>
          <Ionicons name={tone.icon} size={13} color={tone.fg} />
          <Text style={[styles.statusText, { color: tone.fg }]}>{tone.label}</Text>
        </View>
        <Text style={styles.meta} numberOfLines={1}>
          {stages || ''}
          {updated ? `${stages ? ' · ' : ''}updated ${updated}` : ''}
        </Text>
        <Ionicons name="chevron-forward" size={18} color={Colors.textTertiary} />
      </View>
    </Pressable>
  )
}

/** Placeholder with the card's shape, shown while homes load (no layout jump) */
export const PropertyCardSkeleton = () => (
  <View style={[styles.card, { marginBottom: Spacing.md }]} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
    <View style={[styles.cover, { backgroundColor: Colors.fill }]} />
    <View style={styles.body}>
      <View style={[styles.textCol, { gap: 8 }]}>
        <View style={[styles.bone, { width: '40%', height: 10 }]} />
        <View style={[styles.bone, { width: '60%', height: 18 }]} />
        <View style={[styles.bone, { width: '80%', height: 12 }]} />
      </View>
      <View style={[styles.bone, { width: 64, height: 64, borderRadius: 32 }]} />
    </View>
    <View style={styles.footer}>
      <View style={[styles.bone, { width: 120, height: 22, borderRadius: Radius.full }]} />
    </View>
  </View>
)

const styles = themed(() => StyleSheet.create({
  card: {
    backgroundColor: Colors.surface,
    borderRadius: Radius.xl,
    borderWidth: 1,
    borderColor: Colors.border,
    overflow: 'hidden',
    ...Shadow.sm,
  },
  pressed: { opacity: 0.92, transform: [{ scale: 0.99 }] },
  coverWrap: { position: 'relative' },
  cover: { width: '100%', aspectRatio: 16 / 8, backgroundColor: Colors.fill },
  coverPlaceholder: { alignItems: 'center', justifyContent: 'center', backgroundColor: Colors.primaryLight, gap: 6, paddingHorizontal: Spacing.lg },
  placeholderText: { fontSize: 13, fontWeight: '600', color: Colors.primaryText },
  chipRow: { position: 'absolute', top: Spacing.sm + 4, left: Spacing.sm + 4, flexDirection: 'row', gap: 6 },
  kindChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: 'rgba(15, 23, 42, 0.72)',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: Radius.full,
  },
  kindChipText: { color: Colors.onPrimary, fontSize: 12, fontWeight: '600' },
  body: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: Spacing.md, paddingTop: Spacing.md, gap: Spacing.md },
  textCol: { flex: 1, minWidth: 0 },
  project: { fontSize: 12, fontWeight: '600', color: Colors.primaryText, textTransform: 'uppercase', letterSpacing: 0.4 },
  title: { fontSize: 20, fontWeight: '700', color: Colors.textPrimary, marginTop: 2 },
  subtitle: { fontSize: 14, color: Colors.textSecondary, marginTop: 2, lineHeight: 20 },
  footer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.md,
    marginTop: Spacing.md,
    borderTopWidth: 1,
    borderTopColor: Colors.borderLight,
  },
  statusPill: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 10, paddingVertical: 4, borderRadius: Radius.full },
  statusText: { fontSize: 12, fontWeight: '600' },
  meta: { flex: 1, fontSize: 12, color: Colors.textSecondary },
  bone: { backgroundColor: Colors.fill, borderRadius: 6 },
}))

export default PropertyCard
