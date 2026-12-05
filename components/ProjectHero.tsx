import { Colors, themed } from '@/constants/theme';
import { Ionicons } from '@expo/vector-icons';
import { Image, type ImageLoadEventData } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import React, { useEffect, useRef, useState } from 'react';
import { Animated, FlatList, PixelRatio, Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';

// Golden ratio. Sizes below follow its steps: 6 · 10 · 16 · 26 · 42 · 68, radii 13 · 21.
const PHI = 1.618;
/** Time each photo stays before the slider moves on */
const AUTO_SLIDE_MS = 4200;

/** How far the summary card below the hero overlaps the hero's bottom edge. */
export const HERO_OVERLAP = 26;
/** How far the user pulls down before letting go opens the photos. */
export const PULL_TO_VIEW = 89;
/** Height of the top bar (buttons row) below the status bar. */
export const TOP_BAR_HEIGHT = 58;

/** A scroll position: a plain value or one derived from it */
export type ScrollValue = Animated.Value | Animated.AnimatedInterpolation<number>;

export type HeroStatus = 'ongoing' | 'upcoming' | 'completed';

const STATUS_TONE: Record<HeroStatus, { bg: string; dot?: string; icon?: React.ComponentProps<typeof Ionicons>['name']; label: string }> = {
  ongoing: { bg: 'rgba(6, 95, 70, 0.92)', dot: '#4ADE80', label: 'In progress' },
  upcoming: { bg: 'rgba(194, 126, 5, 0.94)', icon: 'time-outline', label: 'Upcoming' },
  completed: { bg: 'rgba(36, 87, 138, 0.94)', icon: 'checkmark-circle', label: 'Completed' },
};

/**
 * Hero height. With a photo the visual area is a golden rectangle (width / φ);
 * without one it is the next step down (width / φ²) plus room for the title.
 */
export const heroHeight = (hasCover: boolean, width: number, insetTop: number) =>
  insetTop +
  HERO_OVERLAP +
  (hasCover ? Math.max(Math.round(width / PHI), 210) : Math.max(Math.round(width / (PHI * PHI)) + 68, 190));

interface ProjectHeroProps {
  title: string;
  /** Small line above the title, e.g. "Row house · Project" */
  eyebrow?: string;
  address?: string;
  status?: HeroStatus;
  /** Project photos; the first is the cover. Empty = no photo. */
  photos: string[];
  scrollY: ScrollValue;
  insetTop: number;
  /** Tap on a photo: opens the full-screen viewer at that photo */
  onPressPhoto?: (index: number) => void;
  /** Reports the photo in view, so pull-down can open the viewer there */
  onIndexChange?: (index: number) => void;
  /** Pull-down distance (≥ 0) from the screen's pull-to-view gesture */
  pull?: ScrollValue;
  /** True once the pull has passed PULL_TO_VIEW */
  pullArmed?: boolean;
}

/**
 * One photo of the hero slider, sized to the hero.
 * - Close to the hero's shape: fills it (cover).
 * - Far off (a wide panorama or a tall portrait), or too small to fill it sharply:
 *   shown whole (contain) over a blurred, darkened copy of itself, so nothing
 *   important is cropped and nothing looks pixelated.
 */
const HeroSlide: React.FC<{ uri: string; width: number; height: number; insetTop: number; onFail: () => void }> = ({ uri, width, height, insetTop, onFail }) => {
  const [fit, setFit] = useState<'cover' | 'contain'>('cover');

  const onLoad = (e: ImageLoadEventData) => {
    const w = e.source?.width;
    const h = e.source?.height;
    if (!w || !h) return;
    const mismatch = Math.max((w / h) / (width / height), (width / height) / (w / h));
    const tooSmall = w < width * PixelRatio.get() * 0.45;
    setFit(mismatch > 1.8 || tooSmall ? 'contain' : 'cover');
  };

  return (
    <View style={{ width, height }}>
      {fit === 'contain' && (
        <>
          <Image source={{ uri }} style={StyleSheet.absoluteFill} contentFit="cover" blurRadius={28} cachePolicy="memory-disk" accessible={false} />
          <View style={[StyleSheet.absoluteFill, styles.blurTint]} />
        </>
      )}
      <Image
        source={{ uri }}
        style={fit === 'contain' ? [StyleSheet.absoluteFill, { top: insetTop + 10, bottom: HERO_OVERLAP }] : StyleSheet.absoluteFill}
        contentFit={fit}
        contentPosition="center"
        transition={250}
        cachePolicy="memory-disk"
        recyclingKey={uri}
        onLoad={onLoad}
        onError={onFail}
        accessibilityIgnoresInvertColors
        accessible={false}
      />
    </View>
  );
};

/**
 * Full-bleed project header that sits at the top of the scroll view.
 * One photo: a still cover. Several: a slider that moves on by itself and can be swiped.
 * No photo: a navy brand gradient with a faint building mark.
 * A scrim keeps the white text readable on any image.
 */
const NO_PULL = new Animated.Value(0);

const ProjectHero: React.FC<ProjectHeroProps> = ({ title, eyebrow, address, status, photos: allPhotos, scrollY, insetTop, onPressPhoto, onIndexChange, pull = NO_PULL, pullArmed = false }) => {
  const { width } = useWindowDimensions();
  const [failed, setFailed] = useState<Record<string, boolean>>({});
  const photos = allPhotos.filter((u) => !failed[u]);
  const height = heroHeight(photos.length > 0, width, insetTop);
  const [index, setIndex] = useState(0);
  const listRef = useRef<FlatList<string>>(null);
  const [dragging, setDragging] = useState(false);

  // Auto-advance every few seconds; pauses while the user is swiping, loops back to the first
  useEffect(() => {
    if (photos.length < 2 || dragging) return;
    const t = setTimeout(() => {
      const next = (index + 1) % photos.length;
      listRef.current?.scrollToOffset({ offset: next * width, animated: true });
      setIndex(next);
      onIndexChange?.(next);
    }, AUTO_SLIDE_MS);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [index, photos.length, dragging, width]);

  // Scrolling up moves the picture at half speed (parallax). Pulling down (negative
  // offset) stretches it to keep filling the top as the page slides down.
  const offset = Animated.subtract(scrollY, pull);
  const translateY = offset.interpolate({
    inputRange: [-height, 0, height],
    outputRange: [-height / 2, 0, height * 0.45],
    extrapolateRight: 'clamp',
  });
  const scale = offset.interpolate({
    inputRange: [-height, 0],
    outputRange: [2, 1],
    extrapolateRight: 'clamp',
  });
  // Text fades as it scrolls under the top bar, and as the photo is pulled open
  const textOpacity = Animated.multiply(
    (scrollY as Animated.Value).interpolate({ inputRange: [0, height * 0.45], outputRange: [1, 0], extrapolate: 'clamp' }),
    (pull as Animated.Value).interpolate({ inputRange: [0, PULL_TO_VIEW * 0.6], outputRange: [1, 0], extrapolate: 'clamp' })
  );
  const hintOpacity = (pull as Animated.Value).interpolate({ inputRange: [13, PULL_TO_VIEW * 0.7], outputRange: [0, 1], extrapolate: 'clamp' });

  const tone = status ? STATUS_TONE[status] : null;

  return (
    <View style={[styles.hero, { height }]}>
      {/* Clips only at the bottom, so a pulled-down photo can grow up into the space above */}
      <View style={styles.clip} pointerEvents="box-none">
      <Animated.View style={[styles.layer, { height, transform: [{ translateY }, { scale }] }]}>
        {photos.length > 0 ? (
          <FlatList
            ref={listRef}
            data={photos}
            horizontal
            pagingEnabled
            scrollEnabled={photos.length > 1}
            showsHorizontalScrollIndicator={false}
            keyExtractor={(u, i) => `${u}-${i}`}
            getItemLayout={(_, i) => ({ length: width, offset: width * i, index: i })}
            onScrollBeginDrag={() => setDragging(true)}
            onScrollEndDrag={() => setDragging(false)}
            onMomentumScrollEnd={(e) => {
              const i = Math.round(e.nativeEvent.contentOffset.x / width);
              setDragging(false);
              if (i !== index) {
                setIndex(i);
                onIndexChange?.(i);
              }
            }}
            renderItem={({ item, index: i }) => (
              <Pressable
                onPress={() => onPressPhoto?.(i)}
                disabled={!onPressPhoto}
                accessibilityRole="imagebutton"
                accessibilityLabel={`Project photo ${i + 1} of ${photos.length}. Opens full screen`}
              >
                <HeroSlide uri={item} width={width} height={height} insetTop={insetTop} onFail={() => setFailed((f) => ({ ...f, [item]: true }))} />
              </Pressable>
            )}
          />
        ) : (
          <LinearGradient colors={['#24578A', '#14202E']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill}>
            <Ionicons name="business" size={144} color="rgba(255,255,255,0.07)" style={styles.mark} />
            <Ionicons name="construct-outline" size={55} color="rgba(255,255,255,0.06)" style={styles.markSmall} />
          </LinearGradient>
        )}

        {/* Scrim: dark at the top for the status bar and buttons, darker at the bottom for the title */}
        <LinearGradient
          pointerEvents="none"
          colors={['rgba(8,12,18,0.55)', 'rgba(8,12,18,0)', 'rgba(8,12,18,0.12)', 'rgba(8,12,18,0.82)']}
          locations={[0, 0.3, 0.5, 1]}
          style={StyleSheet.absoluteFill}
        />
      </Animated.View>
      </View>

      {/* Pull-to-view hint */}
      {photos.length > 0 && (
        <Animated.View style={[styles.hint, { top: insetTop + TOP_BAR_HEIGHT + 6, opacity: hintOpacity }]} pointerEvents="none">
          <Ionicons name={pullArmed ? 'expand-outline' : 'arrow-down'} size={15} color="#FFFFFF" />
          <Text style={styles.hintText}>{pullArmed ? 'Release to view photos' : 'Pull to view photos'}</Text>
        </Animated.View>
      )}

      <Animated.View style={[styles.textBlock, { opacity: textOpacity }]} pointerEvents="none">
        <View style={styles.chipRow}>
          {tone && (
            <View style={[styles.statusChip, { backgroundColor: tone.bg }]}>
              {tone.dot ? <View style={[styles.statusDot, { backgroundColor: tone.dot }]} /> : tone.icon ? <Ionicons name={tone.icon} size={13} color="#FFFFFF" /> : null}
              <Text style={styles.statusText}>{tone.label}</Text>
            </View>
          )}
        </View>
        {!!eyebrow && <Text style={styles.eyebrow} numberOfLines={1}>{eyebrow}</Text>}
        <Text style={styles.title} numberOfLines={2} accessibilityRole="header">{title}</Text>
        {!!address && (
          <View style={styles.addressRow}>
            <Ionicons name="location-outline" size={16} color="rgba(255,255,255,0.88)" />
            <Text style={styles.address} numberOfLines={1}>{address}</Text>
          </View>
        )}
      </Animated.View>
    </View>
  );
};

export default ProjectHero;

interface ProjectTopBarProps {
  title: string;
  scrollY: ScrollValue;
  /** Scroll offset at which the bar is fully solid */
  solidAt: number;
  insetTop: number;
  onBack: () => void;
  onAdd?: () => void;
  addLabel?: string;
}

/**
 * Buttons that float over the hero, and a solid bar with the title that fades in
 * once the hero has scrolled away. White round buttons read on both the photo and the bar.
 */
export const ProjectTopBar: React.FC<ProjectTopBarProps> = ({ title, scrollY, solidAt, insetTop, onBack, onAdd, addLabel }) => {
  const solid = (scrollY as Animated.Value).interpolate({
    inputRange: [solidAt - 42, solidAt],
    outputRange: [0, 1],
    extrapolate: 'clamp',
  });

  return (
    <View style={[styles.topBar, { paddingTop: insetTop, height: insetTop + TOP_BAR_HEIGHT }]} pointerEvents="box-none">
      <Animated.View style={[StyleSheet.absoluteFill, styles.topBarSolid, { opacity: solid }]} pointerEvents="none" />

      <Pressable onPress={onBack} style={({ pressed }) => [styles.roundBtn, pressed && styles.roundBtnPressed]} hitSlop={6} accessibilityRole="button" accessibilityLabel="Back">
        <Ionicons name="arrow-back" size={22} color="#14202E" />
      </Pressable>

      <Animated.Text style={[styles.topBarTitle, { opacity: solid }]} numberOfLines={1}>
        {title}
      </Animated.Text>

      {onAdd ? (
        <Pressable onPress={onAdd} style={({ pressed }) => [styles.roundBtn, styles.addBtn, pressed && styles.roundBtnPressed]} hitSlop={6} accessibilityRole="button" accessibilityLabel={addLabel ?? 'Add'}>
          <Ionicons name="add" size={24} color="#FFFFFF" />
        </Pressable>
      ) : (
        <View style={styles.roundBtnSpacer} />
      )}
    </View>
  );
};

const styles = themed(() =>
  StyleSheet.create({
    hero: {
      backgroundColor: '#14202E',
    },
    clip: {
      position: 'absolute',
      top: -2000,
      left: 0,
      right: 0,
      bottom: 0,
      overflow: 'hidden',
    },
    layer: {
      position: 'absolute',
      top: 2000,
      left: 0,
      right: 0,
      overflow: 'hidden',
    },
    hint: {
      position: 'absolute',
      alignSelf: 'center',
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      height: 34,
      paddingHorizontal: 16,
      borderRadius: 17,
      backgroundColor: 'rgba(8,12,18,0.55)',
    },
    hintText: {
      color: '#FFFFFF',
      fontSize: 13,
      fontWeight: '700',
    },
    blurTint: {
      backgroundColor: 'rgba(8, 12, 18, 0.28)',
    },
    mark: {
      position: 'absolute',
      right: -26,
      bottom: HERO_OVERLAP + 10,
    },
    markSmall: {
      position: 'absolute',
      left: 26,
      top: '38%',
    },
    textBlock: {
      position: 'absolute',
      left: 16,
      right: 16,
      bottom: HERO_OVERLAP + 16,
      gap: 6,
    },
    chipRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      marginBottom: 4,
    },
    statusChip: {
      flexDirection: 'row',
      alignItems: 'center',
      alignSelf: 'flex-start',
      gap: 6,
      height: 29,
      paddingHorizontal: 13,
      borderRadius: 15,
    },
    statusDot: {
      width: 8,
      height: 8,
      borderRadius: 4,
    },
    statusText: {
      color: '#FFFFFF',
      fontSize: 13,
      fontWeight: '700',
    },
    eyebrow: {
      color: 'rgba(255,255,255,0.78)',
      fontSize: 13,
      fontWeight: '600',
      letterSpacing: 0.6,
      textTransform: 'uppercase',
    },
    title: {
      color: '#FFFFFF',
      fontSize: 28,
      lineHeight: 34,
      fontWeight: '800',
      letterSpacing: -0.4,
      textShadowColor: 'rgba(0,0,0,0.25)',
      textShadowOffset: { width: 0, height: 1 },
      textShadowRadius: 6,
    },
    addressRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
    },
    address: {
      flex: 1,
      color: 'rgba(255,255,255,0.88)',
      fontSize: 15,
      fontWeight: '500',
    },

    // Top bar
    topBar: {
      position: 'absolute',
      top: 0,
      left: 0,
      right: 0,
      flexDirection: 'row',
      alignItems: 'center',
      paddingHorizontal: 16,
      gap: 10,
      zIndex: 10,
    },
    topBarSolid: {
      backgroundColor: Colors.surface,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: Colors.border,
    },
    topBarTitle: {
      flex: 1,
      fontSize: 17,
      fontWeight: '700',
      color: Colors.textPrimary,
      letterSpacing: -0.3,
    },
    roundBtn: {
      width: 42,
      height: 42,
      borderRadius: 21,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: 'rgba(255,255,255,0.94)',
      shadowColor: '#000000',
      shadowOffset: { width: 0, height: 2 },
      shadowOpacity: 0.16,
      shadowRadius: 6,
      elevation: 3,
    },
    addBtn: {
      backgroundColor: '#14202E',
    },
    roundBtnPressed: {
      transform: [{ scale: 0.94 }],
    },
    roundBtnSpacer: {
      width: 42,
    },
  })
);
