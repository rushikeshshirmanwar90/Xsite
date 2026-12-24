import { Colors, themed } from '@/constants/theme'
import React from 'react'
import { Text, tr } from '@/i18n/native';
import { StyleSheet, View } from 'react-native'
import Svg, { Circle } from 'react-native-svg'

// Circular construction progress. `value` null → "not started" dash.
const ProgressRing = ({
  value,
  size = 64,
  stroke = 7,
  color = Colors.primary,
  label,
}: {
  value: number | null
  size?: number
  stroke?: number
  color?: string
  /** Small caption under the number, e.g. "done" */
  label?: string
}) => {
  const pct = value == null ? 0 : Math.max(0, Math.min(100, value))
  const r = (size - stroke) / 2
  const c = 2 * Math.PI * r
  const done = pct >= 100
  const ringColor = done ? Colors.success : color

  return (
    <View
      style={{ width: size, height: size }}
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel={tr(value == null ? 'Progress not started' : `${pct} percent complete`)}
      accessibilityValue={{ min: 0, max: 100, now: pct }}
    >
      <Svg width={size} height={size}>
        <Circle cx={size / 2} cy={size / 2} r={r} stroke={Colors.fill} strokeWidth={stroke} fill="none" />
        {pct > 0 && (
          <Circle
            cx={size / 2}
            cy={size / 2}
            r={r}
            stroke={ringColor}
            strokeWidth={stroke}
            fill="none"
            strokeLinecap="round"
            strokeDasharray={`${c} ${c}`}
            strokeDashoffset={c * (1 - pct / 100)}
            transform={`rotate(-90 ${size / 2} ${size / 2})`}
          />
        )}
      </Svg>
      <View style={StyleSheet.absoluteFill} pointerEvents="none">
        <View style={styles.center}>
          <Text style={[styles.value, { fontSize: Math.round(size * 0.24) }]}>
            {value == null ? '–' : `${pct}%`}
          </Text>
          {!!label && size >= 80 && <Text style={styles.label}>{label}</Text>}
        </View>
      </View>
    </View>
  )
}

const styles = themed(() => StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  value: { fontWeight: '700', color: Colors.textPrimary, fontVariant: ['tabular-nums'] },
  label: { fontSize: 11, color: Colors.textSecondary, marginTop: 1 },
}))

export default ProgressRing
