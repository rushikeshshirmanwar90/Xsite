import { Colors, Radius, Type, themed } from '@/constants/theme'
import type { StockStatus } from '@/functions/vendorStock'
import { Ionicons } from '@expo/vector-icons'
import React from 'react'
import { Text } from '@/i18n/native';
import { StyleSheet, View } from 'react-native'

type IoniconName = keyof typeof Ionicons.glyphMap

// Green / amber / red stock label. Icon and text carry the meaning, not just colour.
export const STATUS_META: Record<StockStatus, { label: string; icon: IoniconName; tone: 'success' | 'warning' | 'error' }> = {
  available: { label: 'In stock', icon: 'checkmark-circle', tone: 'success' },
  low: { label: 'Low', icon: 'alert-circle', tone: 'warning' },
  out: { label: 'Out', icon: 'close-circle', tone: 'error' },
}

export const toneColors = (tone: 'success' | 'warning' | 'error') => ({
  text: Colors[`${tone}Text`],
  bg: Colors[`${tone}Light`],
  border: Colors[`${tone}Border`],
  solid: Colors[tone],
})

export default function StockStatusChip({ status, compact }: { status: StockStatus; compact?: boolean }) {
  const meta = STATUS_META[status] ?? STATUS_META.out
  const c = toneColors(meta.tone)
  return (
    <View style={[styles.chip, { backgroundColor: c.bg, borderColor: c.border }]}>
      <Ionicons name={meta.icon} size={compact ? 12 : 14} color={c.text} />
      <Text style={[styles.text, compact && styles.textCompact, { color: c.text }]}>{meta.label}</Text>
    </View>
  )
}

const styles = themed(() =>
  StyleSheet.create({
    chip: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      paddingHorizontal: 8,
      paddingVertical: 3,
      borderRadius: Radius.full,
      borderWidth: 1,
      alignSelf: 'flex-start',
    },
    text: { ...Type.caption1, fontWeight: '700' },
    textCompact: { fontSize: 11 },
  })
)
