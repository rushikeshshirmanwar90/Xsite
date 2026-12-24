import { Colors, Spacing, Type, themed } from '@/constants/theme'
import { VENDOR_HOME } from '@/constants/vendorRoutes'
import { Ionicons } from '@expo/vector-icons'
import { useRouter, type Href } from 'expo-router'
import React from 'react'
import { Text, tr } from '@/i18n/native';
import { Pressable, StyleSheet, View } from 'react-native'

// Back button + title for screens opened on top of the tabs. fallback is where
// Back goes when there is nothing to go back to (the vendor Home by default).
export default function VendorScreenHeader({
  title,
  right,
  fallback = VENDOR_HOME,
}: {
  title: string
  right?: React.ReactNode
  fallback?: Href
}) {
  const router = useRouter()
  return (
    <View style={styles.bar}>
      <Pressable
        onPress={() => (router.canGoBack() ? router.back() : router.replace(fallback))}
        style={({ pressed }) => [styles.back, pressed && styles.pressed]}
        accessibilityRole="button"
        accessibilityLabel={tr("Back")}
        hitSlop={8}
      >
        <Ionicons name="chevron-back" size={26} color={Colors.primaryText} />
      </Pressable>
      <Text style={styles.title} numberOfLines={1} accessibilityRole="header">
        {title}
      </Text>
      <View style={styles.right}>{right}</View>
    </View>
  )
}

const styles = themed(() =>
  StyleSheet.create({
    bar: { flexDirection: 'row', alignItems: 'center', minHeight: 48, paddingHorizontal: Spacing.xs },
    back: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
    pressed: { opacity: 0.6 },
    title: { ...Type.headline, color: Colors.textPrimary, flex: 1, textAlign: 'center' },
    right: { minWidth: 44, alignItems: 'flex-end', justifyContent: 'center' },
  })
)
