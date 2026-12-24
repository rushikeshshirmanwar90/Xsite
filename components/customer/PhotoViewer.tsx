import { Colors, Spacing, themed } from '@/constants/theme'
import { Ionicons } from '@expo/vector-icons'
import { Image } from 'expo-image'
import React, { useEffect, useRef, useState } from 'react'
import { Text, tr } from '@/i18n/native';
import {
  FlatList,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StatusBar,
  StyleSheet,
  useWindowDimensions,
  View,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
} from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

// Full-screen, swipeable photo viewer for customer updates.
// iOS also gets pinch-to-zoom through ScrollView's zoom; Android shows the photo fitted.
const PhotoViewer = ({
  images,
  startIndex,
  visible,
  onClose,
  caption,
}: {
  images: { url: string }[]
  startIndex: number
  visible: boolean
  onClose: () => void
  /** Shown under the counter, e.g. the update title */
  caption?: string
}) => {
  const { width, height } = useWindowDimensions()
  const insets = useSafeAreaInsets()
  const [index, setIndex] = useState(startIndex)
  const listRef = useRef<FlatList<{ url: string }>>(null)

  // Reset to the tapped photo each time the viewer opens
  useEffect(() => {
    if (!visible) return
    const id = setTimeout(() => {
      setIndex(startIndex)
      listRef.current?.scrollToOffset({ offset: startIndex * width, animated: false })
    }, 0)
    return () => clearTimeout(id)
  }, [visible, startIndex, width])

  const onMomentumEnd = (e: NativeSyntheticEvent<NativeScrollEvent>) => {
    const i = Math.round(e.nativeEvent.contentOffset.x / width)
    if (i !== index) setIndex(Math.max(0, Math.min(images.length - 1, i)))
  }

  return (
    <Modal visible={visible} transparent={false} animationType="fade" onRequestClose={onClose} statusBarTranslucent>
      <StatusBar barStyle="light-content" />
      <View style={styles.root} accessibilityViewIsModal>
        <FlatList
          ref={listRef}
          data={images}
          keyExtractor={(img, i) => `${img.url}-${i}`}
          horizontal
          pagingEnabled
          showsHorizontalScrollIndicator={false}
          initialScrollIndex={Math.min(startIndex, Math.max(0, images.length - 1))}
          getItemLayout={(_, i) => ({ length: width, offset: width * i, index: i })}
          onMomentumScrollEnd={onMomentumEnd}
          renderItem={({ item, index: i }) =>
            Platform.OS === 'ios' ? (
              <ScrollView
                style={{ width, height }}
                contentContainerStyle={styles.center}
                maximumZoomScale={4}
                minimumZoomScale={1}
                centerContent
                showsHorizontalScrollIndicator={false}
                showsVerticalScrollIndicator={false}
              >
                <Image source={{ uri: item.url }} style={{ width, height }} contentFit="contain" accessibilityLabel={tr(`Photo ${i + 1} of ${images.length}`)} />
              </ScrollView>
            ) : (
              <View style={[styles.center, { width, height }]}>
                <Image source={{ uri: item.url }} style={{ width, height }} contentFit="contain" accessibilityLabel={tr(`Photo ${i + 1} of ${images.length}`)} />
              </View>
            )
          }
        />

        {/* Top bar */}
        <View style={[styles.topBar, { paddingTop: insets.top + Spacing.sm }]} pointerEvents="box-none">
          <View style={{ flex: 1 }}>
            {images.length > 1 && (
              <Text style={styles.counter} accessibilityLiveRegion="polite">
                {index + 1} / {images.length}
              </Text>
            )}
            {!!caption && <Text style={styles.caption} numberOfLines={2}>{caption}</Text>}
          </View>
          <Pressable onPress={onClose} style={styles.closeBtn} hitSlop={8} accessibilityRole="button" accessibilityLabel={tr("Close photos")}>
            <Ionicons name="close" size={26} color={Colors.onPrimary} />
          </Pressable>
        </View>

        {/* Dots */}
        {images.length > 1 && images.length <= 10 && (
          <View style={[styles.dots, { bottom: insets.bottom + Spacing.lg }]} pointerEvents="none">
            {images.map((_, i) => (
              <View key={i} style={[styles.dot, i === index && styles.dotActive]} />
            ))}
          </View>
        )}
      </View>
    </Modal>
  )
}

const styles = themed(() => StyleSheet.create({
  root: { flex: 1, backgroundColor: '#000000' },
  center: { alignItems: 'center', justifyContent: 'center' },
  topBar: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    flexDirection: 'row',
    alignItems: 'flex-start',
    paddingHorizontal: Spacing.md,
    paddingBottom: Spacing.sm,
    backgroundColor: 'rgba(0,0,0,0.35)',
  },
  counter: { color: Colors.onPrimary, fontSize: 15, fontWeight: '600', fontVariant: ['tabular-nums'] },
  caption: { color: 'rgba(255,255,255,0.85)', fontSize: 13, marginTop: 2 },
  closeBtn: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.15)' },
  dots: { position: 'absolute', left: 0, right: 0, flexDirection: 'row', justifyContent: 'center', gap: 6 },
  dot: { width: 6, height: 6, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.4)' },
  dotActive: { backgroundColor: Colors.surface, width: 16 },
}))

export default PhotoViewer
