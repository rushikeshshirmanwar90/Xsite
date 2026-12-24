import PhotoViewer from '@/components/customer/PhotoViewer'
import { Colors, Radius, Spacing, themed } from '@/constants/theme'
import { Ionicons } from '@expo/vector-icons'
import { Image } from 'expo-image'
import { LinearGradient } from 'expo-linear-gradient'
import React, { useState } from 'react'
import { Text, tr } from '@/i18n/native';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  useWindowDimensions,
  View,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from 'react-native'

type IoniconName = keyof typeof Ionicons.glyphMap

// Swipeable cover photos for the customer detail screens, with a dark fade at the bottom so the
// title on top stays readable. Tap opens the full-screen viewer. With no photos it shows a
// branded placeholder at the same height (so nothing jumps).
const PhotoHero = ({
  images,
  height = 240,
  fallbackIcon = 'business-outline',
  children,
}: {
  images: string[]
  height?: number
  fallbackIcon?: IoniconName
  /** Overlay content shown at the bottom of the photo (title, chips…) */
  children?: React.ReactNode
}) => {
  const { width } = useWindowDimensions()
  const [index, setIndex] = useState(0)
  const [viewer, setViewer] = useState<number | null>(null)
  const has = images.length > 0

  const onScrollEnd = (e: NativeSyntheticEvent<NativeScrollEvent>) =>
    setIndex(Math.max(0, Math.min(images.length - 1, Math.round(e.nativeEvent.contentOffset.x / width))))

  return (
    <View style={{ height, width }}>
      {has ? (
        <ScrollView
          horizontal
          pagingEnabled
          showsHorizontalScrollIndicator={false}
          onMomentumScrollEnd={onScrollEnd}
          accessibilityLabel={tr(`${images.length} photo${images.length === 1 ? '' : 's'}`)}
        >
          {images.map((uri, i) => (
            <Pressable
              key={`${uri}-${i}`}
              onPress={() => setViewer(i)}
              accessibilityRole="imagebutton"
              accessibilityLabel={tr(`Photo ${i + 1} of ${images.length}. Opens full screen`)}
            >
              <Image source={{ uri }} style={{ width, height, backgroundColor: Colors.fill }} contentFit="cover" transition={200} cachePolicy="memory-disk" />
            </Pressable>
          ))}
        </ScrollView>
      ) : (
        <View style={[styles.placeholder, { width, height }]}>
          <Ionicons name={fallbackIcon} size={56} color={Colors.primaryText} style={{ opacity: 0.5 }} />
        </View>
      )}

      {/* Fade + overlay content (doesn't block swipes/taps on the photo) */}
      <LinearGradient
        colors={has ? ['transparent', 'rgba(15,23,42,0.78)'] : ['transparent', 'rgba(15,23,42,0.0)']}
        style={styles.fade}
        pointerEvents="none"
      />
      {!!children && (
        <View style={styles.overlay} pointerEvents="box-none">
          {children}
        </View>
      )}

      {images.length > 1 && (
        <View style={styles.counter} pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          <Ionicons name="images-outline" size={12} color={Colors.onPrimary} />
          <Text style={styles.counterText}>{index + 1}/{images.length}</Text>
        </View>
      )}

      {has && (
        <PhotoViewer images={images.map((url) => ({ url }))} startIndex={viewer ?? 0} visible={viewer !== null} onClose={() => setViewer(null)} />
      )}
    </View>
  )
}

/** Text colours to use inside the overlay: white on a photo, dark on the placeholder */
export const heroText = (hasPhoto: boolean) => ({
  title: hasPhoto ? '#FFFFFF' : Colors.textPrimary,
  sub: hasPhoto ? 'rgba(255,255,255,0.88)' : Colors.textSecondary,
})

const styles = themed(() => StyleSheet.create({
  placeholder: { alignItems: 'center', justifyContent: 'center', backgroundColor: Colors.primaryLight },
  fade: { position: 'absolute', left: 0, right: 0, bottom: 0, height: '70%' },
  overlay: { position: 'absolute', left: Spacing.md, right: Spacing.md, bottom: Spacing.md },
  counter: {
    position: 'absolute',
    top: Spacing.md,
    right: Spacing.md,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: Radius.full,
    backgroundColor: 'rgba(15,23,42,0.6)',
  },
  counterText: { color: Colors.onPrimary, fontSize: 12, fontWeight: '600', fontVariant: ['tabular-nums'] },
}))

export default PhotoHero
