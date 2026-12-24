import PhotoViewer from '@/components/customer/PhotoViewer'
import { Colors, Radius, Spacing, themed } from '@/constants/theme'
import { relativeTime } from '@/services/customerService'
import type { CustomerUpdate } from '@/types/customer'
import { Ionicons } from '@expo/vector-icons'
import { Image } from 'expo-image'
import React, { useState } from 'react'
import { rawText, Text, tr, typedText } from '@/i18n/native';
import { Pressable, StyleSheet, View } from 'react-native'

const MESSAGE_LINES = 4

// One update from the site team: badges, title, note, photos, "by Site Engineer · 2 days ago".
// Photos open full screen. `showProperty` adds which home it's for (the Updates tab feed).
const UpdateCard = ({
  update,
  showProperty = false,
  onPressProperty,
}: {
  update: CustomerUpdate
  showProperty?: boolean
  onPressProperty?: () => void
}) => {
  const [viewerIndex, setViewerIndex] = useState<number | null>(null)
  const [expanded, setExpanded] = useState(false)
  const [truncated, setTruncated] = useState(false)
  const imgs = update.images
  const when = relativeTime(update.createdAt)
  const forFlat = update.audience === 'unit'

  // Up to 3 tiles; the last shows "+N" when there are more
  const tiles = imgs.slice(0, 3)
  const extra = imgs.length - tiles.length

  return (
    <View style={styles.card}>
      {showProperty && update.property && (
        <Pressable
          onPress={onPressProperty}
          disabled={!onPressProperty}
          style={({ pressed }) => [styles.propertyRow, pressed && { opacity: 0.7 }]}
          accessibilityRole={onPressProperty ? 'link' : 'text'}
          accessibilityLabel={tr(`${update.property.label}, ${update.projectName}`)}
        >
          <Ionicons name={update.sectionKind === 'house' ? 'home-outline' : 'business-outline'} size={14} color={Colors.textSecondary} />
          <Text style={styles.propertyText} numberOfLines={1}>
            {update.property.label} · {rawText(update.projectName)}
          </Text>
          {!!onPressProperty && <Ionicons name="chevron-forward" size={14} color={Colors.textTertiary} />}
        </Pressable>
      )}

      {(forFlat || !!update.phaseName) && (
        <View style={styles.badges}>
          {forFlat && (
            <View style={[styles.badge, { backgroundColor: Colors.successLight }]}>
              <Ionicons name="key-outline" size={12} color={Colors.successText} />
              <Text style={[styles.badgeText, { color: Colors.successText }]}>For your flat</Text>
            </View>
          )}
          {!!update.phaseName && (
            <View style={[styles.badge, { backgroundColor: Colors.fill }]}>
              <Text style={[styles.badgeText, { color: Colors.textSecondary }]} numberOfLines={1}>{update.phaseName}</Text>
            </View>
          )}
        </View>
      )}

      <Text style={styles.title}>{rawText(update.title)}</Text>

      {!!update.message && (
        <>
          <Text
            style={styles.message}
            numberOfLines={expanded ? undefined : MESSAGE_LINES}
            onTextLayout={(e) => {
              if (!expanded && !truncated && e.nativeEvent.lines.length >= MESSAGE_LINES) setTruncated(true)
            }}
          >
            {update.message}
          </Text>
          {truncated && (
            <Pressable onPress={() => setExpanded((v) => !v)} hitSlop={8} style={styles.moreBtn} accessibilityRole="button">
              <Text style={styles.moreText}>{expanded ? 'Show less' : 'Read more'}</Text>
            </Pressable>
          )}
        </>
      )}

      {tiles.length > 0 && (
        <View style={styles.photoRow}>
          {tiles.map((img, i) => {
            const isLast = i === tiles.length - 1 && extra > 0
            return (
              <Pressable
                key={`${img.url}-${i}`}
                onPress={() => setViewerIndex(i)}
                style={[styles.photoWrap, tiles.length === 1 && styles.photoSingle]}
                accessibilityRole="imagebutton"
                accessibilityLabel={tr(isLast ? `Photo ${i + 1}, and ${extra} more. Open photos` : `Open photo ${i + 1} of ${imgs.length}`)}
              >
                <Image source={{ uri: img.url }} style={StyleSheet.absoluteFill} contentFit="cover" transition={150} />
                {isLast && (
                  <View style={styles.moreOverlay}>
                    <Text style={styles.moreOverlayText}>+{extra}</Text>
                  </View>
                )}
              </Pressable>
            )
          })}
        </View>
      )}

      <Text style={styles.meta}>
        By {update.postedByRole}
        {when ? ` · ${when}` : ''}
      </Text>

      {imgs.length > 0 && (
        <PhotoViewer
          images={imgs}
          startIndex={viewerIndex ?? 0}
          visible={viewerIndex !== null}
          onClose={() => setViewerIndex(null)}
          caption={typedText(update.title)}
        />
      )}
    </View>
  )
}

const styles = themed(() => StyleSheet.create({
  card: { backgroundColor: Colors.surface, borderRadius: Radius.xl, borderWidth: 1, borderColor: Colors.border, padding: Spacing.md },
  propertyRow: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 28, marginBottom: Spacing.xs },
  propertyText: { flex: 1, fontSize: 13, fontWeight: '600', color: Colors.textSecondary },
  badges: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: Spacing.sm },
  badge: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 8, paddingVertical: 3, borderRadius: Radius.full },
  badgeText: { fontSize: 12, fontWeight: '600' },
  title: { fontSize: 16, fontWeight: '700', color: Colors.textPrimary, lineHeight: 22 },
  message: { fontSize: 14, color: Colors.textSecondary, lineHeight: 20, marginTop: 4 },
  moreBtn: { alignSelf: 'flex-start', minHeight: 32, justifyContent: 'center' },
  moreText: { fontSize: 14, fontWeight: '600', color: Colors.primaryText },
  photoRow: { flexDirection: 'row', gap: 6, marginTop: Spacing.sm },
  photoWrap: { flex: 1, aspectRatio: 1, borderRadius: Radius.md, overflow: 'hidden', backgroundColor: Colors.fill },
  photoSingle: { aspectRatio: 16 / 10 },
  moreOverlay: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, backgroundColor: 'rgba(15,23,42,0.5)', alignItems: 'center', justifyContent: 'center' },
  moreOverlayText: { color: Colors.onPrimary, fontSize: 20, fontWeight: '700' },
  meta: { fontSize: 12, color: Colors.textTertiary, marginTop: Spacing.sm },
}))

export default UpdateCard

/** Placeholder with an update card's shape while the feed loads */
export const UpdateCardSkeleton = () => (
  <View style={styles.card} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
    <View style={{ width: '35%', height: 10, borderRadius: 5, backgroundColor: Colors.fill }} />
    <View style={{ width: '70%', height: 16, borderRadius: 6, backgroundColor: Colors.fill, marginTop: 10 }} />
    <View style={{ width: '90%', height: 12, borderRadius: 6, backgroundColor: Colors.fill, marginTop: 8 }} />
    <View style={{ flexDirection: 'row', gap: 6, marginTop: Spacing.sm }}>
      {[0, 1, 2].map((i) => (
        <View key={i} style={{ flex: 1, aspectRatio: 1, borderRadius: Radius.md, backgroundColor: Colors.fill }} />
      ))}
    </View>
  </View>
)
