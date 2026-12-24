import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import * as ScreenOrientation from 'expo-screen-orientation';
import React, { useEffect, useRef, useState } from 'react';
import { Text, tr } from '@/i18n/native';
import {
  ActivityIndicator,
  FlatList,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StatusBar,
  StyleSheet,
  View,
  useWindowDimensions,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

interface PhotoViewerProps {
  visible: boolean;
  images: string[];
  initialIndex?: number;
  onClose: () => void;
  title?: string;
}

/**
 * Full-screen project photo viewer.
 * - Follows the phone's rotation while open (when auto-rotate is on), so wide
 *   photos can be seen in landscape. The rest of the app stays portrait.
 * - Swipe between photos; tap to hide / show the controls.
 * - Pinch to zoom on iOS.
 */
const PhotoViewer: React.FC<PhotoViewerProps> = ({ visible, images, initialIndex = 0, onClose, title = 'Photos' }) => {
  const { width, height } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const [index, setIndex] = useState(initialIndex);
  const [chrome, setChrome] = useState(true);
  const [loaded, setLoaded] = useState<Record<string, boolean>>({});
  const listRef = useRef<FlatList<string>>(null);

  useEffect(() => {
    if (visible) {
      setIndex(initialIndex);
      setChrome(true);
    }
  }, [visible, initialIndex]);

  // Let the viewer rotate while it is open; back to portrait when it closes
  useEffect(() => {
    if (!visible) return;
    ScreenOrientation.unlockAsync().catch(() => {});
    return () => {
      ScreenOrientation.lockAsync(ScreenOrientation.OrientationLock.PORTRAIT_UP).catch(() => {});
    };
  }, [visible]);

  // Keep the same photo in view after a rotation changes the page width
  useEffect(() => {
    if (!visible) return;
    const t = setTimeout(() => listRef.current?.scrollToOffset({ offset: index * width, animated: false }), 0);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [width]);

  if (!images.length) return null;

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={onClose}
      statusBarTranslucent
      supportedOrientations={['portrait', 'landscape', 'landscape-left', 'landscape-right']}
    >
      <StatusBar hidden={!chrome} barStyle="light-content" />
      <View style={styles.backdrop}>
        <FlatList
          ref={listRef}
          data={images}
          horizontal
          pagingEnabled
          initialScrollIndex={Math.min(initialIndex, images.length - 1)}
          getItemLayout={(_, i) => ({ length: width, offset: width * i, index: i })}
          extraData={`${width}x${height}`}
          keyExtractor={(uri, i) => `${uri}-${i}`}
          showsHorizontalScrollIndicator={false}
          onMomentumScrollEnd={(e) => setIndex(Math.round(e.nativeEvent.contentOffset.x / width))}
          renderItem={({ item }) => (
            <ScrollView
              style={{ width, height }}
              contentContainerStyle={styles.page}
              maximumZoomScale={Platform.OS === 'ios' ? 4 : 1}
              minimumZoomScale={1}
              centerContent
              showsHorizontalScrollIndicator={false}
              showsVerticalScrollIndicator={false}
              bouncesZoom
            >
              <Pressable onPress={() => setChrome((c) => !c)} style={{ width, height }} accessibilityRole="image" accessibilityLabel={tr("Project photo")}>
                <Image
                  source={{ uri: item }}
                  style={{ width, height }}
                  contentFit="contain"
                  transition={200}
                  cachePolicy="memory-disk"
                  onLoad={() => setLoaded((p) => ({ ...p, [item]: true }))}
                />
                {!loaded[item] && (
                  <View style={styles.loader} pointerEvents="none">
                    <ActivityIndicator size="large" color="#FFFFFF" />
                  </View>
                )}
              </Pressable>
            </ScrollView>
          )}
        />

        {chrome && (
          <View
            style={[styles.header, { paddingTop: insets.top + 10, paddingLeft: insets.left + 16, paddingRight: insets.right + 16 }]}
            pointerEvents="box-none"
          >
            <View style={styles.titlePill}>
              <Ionicons name="images-outline" size={16} color="#FFFFFF" />
              <Text style={styles.title}>
                {title}
                {images.length > 1 ? `  ${index + 1} / ${images.length}` : ''}
              </Text>
            </View>
            <Pressable onPress={onClose} style={styles.closeBtn} hitSlop={10} accessibilityRole="button" accessibilityLabel={tr("Close photos")}>
              <Ionicons name="close" size={24} color="#FFFFFF" />
            </Pressable>
          </View>
        )}

        {chrome && images.length > 1 && (
          <View style={[styles.dots, { bottom: insets.bottom + 26 }]} pointerEvents="none">
            {images.map((uri, i) => (
              <View key={`${uri}-dot-${i}`} style={[styles.dot, i === index && styles.dotActive]} />
            ))}
          </View>
        )}
      </View>
    </Modal>
  );
};

export default PhotoViewer;

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: '#000000',
  },
  page: {
    flexGrow: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  loader: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: 'center',
    justifyContent: 'center',
  },
  header: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  titlePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    height: 34,
    paddingHorizontal: 13,
    borderRadius: 17,
    backgroundColor: 'rgba(255,255,255,0.16)',
  },
  title: {
    color: '#FFFFFF',
    fontSize: 15,
    fontWeight: '700',
    fontVariant: ['tabular-nums'],
  },
  closeBtn: {
    width: 42,
    height: 42,
    borderRadius: 21,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.16)',
  },
  dots: {
    position: 'absolute',
    left: 0,
    right: 0,
    flexDirection: 'row',
    justifyContent: 'center',
    gap: 6,
  },
  dot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: 'rgba(255,255,255,0.4)',
  },
  dotActive: {
    width: 16,
    backgroundColor: '#FFFFFF',
  },
});
