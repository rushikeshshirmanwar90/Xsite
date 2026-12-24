import { Colors, Radius, Spacing, Type, themed } from '@/constants/theme'
import { Ionicons } from '@expo/vector-icons'
import React, { useRef, useState } from 'react'
import { Text, tr } from '@/i18n/native';
import { ActivityIndicator, Animated, Pressable, StyleSheet, View } from 'react-native'
import { PanGestureHandler, State } from 'react-native-gesture-handler'

export type SlabStatus = 'NOT_STARTED' | 'IN_PROGRESS' | 'ON_HOLD' | 'COMPLETED'

export const statusLook = (status: SlabStatus) =>
  ({
    NOT_STARTED: { label: 'Not started', fg: Colors.textSecondary, bg: Colors.fill, bar: Colors.textTertiary },
    IN_PROGRESS: { label: 'In progress', fg: Colors.primaryText, bg: Colors.primaryLight, bar: Colors.primary },
    ON_HOLD: { label: 'On hold', fg: Colors.warningText, bg: Colors.warningLight, bar: Colors.warning },
    COMPLETED: { label: 'Completed', fg: Colors.successText, bg: Colors.successLight, bar: Colors.success },
  })[status]

export const StatusChip = ({ status }: { status: SlabStatus }) => {
  const look = statusLook(status)
  return (
    <View style={[styles.chip, { backgroundColor: look.bg }]}>
      <Text style={[styles.chipText, { color: look.fg }]}>{look.label}</Text>
    </View>
  )
}

export const ProgressBar = ({ value, status }: { value: number; status: SlabStatus }) => (
  <View
    style={styles.track}
    accessibilityRole="progressbar"
    accessibilityValue={{ min: 0, max: 100, now: value }}
  >
    <View style={[styles.fill, { width: `${value}%`, backgroundColor: statusLook(status).bar }]} />
  </View>
)

export const PercentButtons = ({
  value,
  name,
  disabled,
  onPick,
}: {
  value: number
  name: string
  disabled: boolean
  onPick: (pct: number) => void
}) => (
  <View style={styles.percentRow}>
    {[0, 25, 50, 75, 100].map((pct) => {
      const selected = value === pct
      return (
        <Pressable
          key={pct}
          style={[styles.percent, selected && styles.percentSelected, disabled && styles.dim]}
          onPress={() => onPick(pct)}
          disabled={disabled}
          accessibilityRole="button"
          accessibilityState={{ selected, disabled }}
          accessibilityLabel={tr(`Set ${name} to ${pct} percent`)}
        >
          <Text style={[styles.percentText, selected && styles.percentTextSelected]}>{pct}%</Text>
        </Pressable>
      )
    })}
  </View>
)

export const Loading = () => (
  <View style={styles.center}>
    <ActivityIndicator size="large" color={Colors.primary} />
  </View>
)

/** A full-screen note: an error with Retry, an empty list, or no access */
export const Notice = ({
  icon,
  title,
  text,
  action,
  onAction,
}: {
  icon: keyof typeof Ionicons.glyphMap
  title: string
  text?: string
  action?: string
  onAction?: () => void
}) => (
  <View style={styles.center}>
    <Ionicons name={icon} size={48} color={Colors.textTertiary} />
    <Text style={styles.noticeTitle}>{title}</Text>
    {!!text && <Text style={styles.noticeText}>{text}</Text>}
    {!!action && (
      <Pressable style={styles.noticeButton} onPress={onAction} accessibilityRole="button">
        <Text style={styles.noticeButtonText}>{action}</Text>
      </Pressable>
    )}
  </View>
)

const THUMB = 44
const PAD = 4

/** Dragging the thumb to the end confirms */
export const SlideToConfirm = ({ label, color, onConfirm }: { label: string; color: string; onConfirm: () => void }) => {
  const [width, setWidth] = useState(0)
  const dragX = useRef(new Animated.Value(0)).current
  const max = Math.max(width - THUMB - PAD * 2, 1)
  const x = dragX.interpolate({ inputRange: [0, max], outputRange: [0, max], extrapolate: 'clamp' })

  const onStateChange = (event: { nativeEvent: { state: number; translationX: number } }) => {
    const { state, translationX } = event.nativeEvent
    if (state !== State.END) return
    if (translationX >= max * 0.7) {
      Animated.timing(dragX, { toValue: max, duration: 120, useNativeDriver: false }).start(() => {
        onConfirm()
        dragX.setValue(0)
      })
    } else {
      Animated.spring(dragX, { toValue: 0, useNativeDriver: false }).start()
    }
  }

  return (
    <View
      style={styles.slide}
      onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
      accessible
      accessibilityRole="button"
      accessibilityLabel={tr(label)}
      // Screen readers can't drag, so activating the control confirms
      onAccessibilityTap={onConfirm}
    >
      <Text style={styles.slideText}>{label}</Text>
      <PanGestureHandler
        onGestureEvent={Animated.event([{ nativeEvent: { translationX: dragX } }], { useNativeDriver: false })}
        onHandlerStateChange={onStateChange}
        activeOffsetX={[-10, 10]}
      >
        <Animated.View style={[styles.thumb, { backgroundColor: color, transform: [{ translateX: x }] }]}>
          <Ionicons name="chevron-forward" size={22} color={Colors.onPrimary} />
        </Animated.View>
      </PanGestureHandler>
    </View>
  )
}

const styles = themed(() =>
  StyleSheet.create({
    chip: { alignSelf: 'flex-start', paddingHorizontal: Spacing.sm, paddingVertical: Spacing.xxs, borderRadius: Radius.full },
    chipText: { ...Type.caption1, fontWeight: '600' },
    track: { height: 8, borderRadius: Radius.full, backgroundColor: Colors.fill, overflow: 'hidden' },
    fill: { height: '100%', borderRadius: Radius.full },
    percentRow: { flexDirection: 'row', gap: Spacing.xs },
    percent: {
      flex: 1,
      minHeight: 48,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: Radius.md,
      borderWidth: 1,
      borderColor: Colors.border,
    },
    percentSelected: { borderColor: Colors.primary, backgroundColor: Colors.primaryLight },
    percentText: { ...Type.subhead, fontWeight: '700', color: Colors.textSecondary },
    percentTextSelected: { color: Colors.primaryText },
    dim: { opacity: 0.5 },
    center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: Spacing.lg, gap: Spacing.sm },
    noticeTitle: { ...Type.title3, color: Colors.textPrimary, textAlign: 'center' },
    noticeText: { ...Type.subhead, color: Colors.textSecondary, textAlign: 'center' },
    noticeButton: {
      minHeight: 48,
      justifyContent: 'center',
      paddingHorizontal: Spacing.lg,
      borderRadius: Radius.md,
      backgroundColor: Colors.primary,
    },
    noticeButtonText: { ...Type.subhead, fontWeight: '700', color: Colors.onPrimary },
    slide: {
      height: 52,
      borderRadius: Radius.full,
      backgroundColor: Colors.fill,
      borderWidth: 1,
      borderColor: Colors.border,
      justifyContent: 'center',
      overflow: 'hidden',
    },
    slideText: { ...Type.footnote, fontWeight: '700', color: Colors.textSecondary, alignSelf: 'center' },
    thumb: {
      position: 'absolute',
      left: PAD,
      width: THUMB,
      height: THUMB,
      borderRadius: THUMB / 2,
      alignItems: 'center',
      justifyContent: 'center',
    },
  })
)
