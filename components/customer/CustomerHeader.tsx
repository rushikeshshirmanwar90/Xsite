import { CUSTOMER_HOME } from '@/constants/customerRoutes'
import { Colors, Spacing, themed } from '@/constants/theme'
import { Ionicons } from '@expo/vector-icons'
import { type Href, router } from 'expo-router'
import React from 'react'
import { Text, tr } from '@/i18n/native';
import { Pressable, StyleSheet, View } from 'react-native'

// Back button + title for pushed screens (customer property/project; admin Customers).
// `fallback` is where Back goes when there's no history (e.g. opened from a notification).
const CustomerHeader = ({
  title,
  fallback = CUSTOMER_HOME,
  right,
}: {
  title: string
  fallback?: Href
  /** Optional action on the right, e.g. an add button */
  right?: React.ReactNode
}) => (
  <View style={styles.bar}>
    <Pressable
      onPress={() => (router.canGoBack() ? router.back() : router.replace(fallback))}
      style={styles.back}
      hitSlop={8}
      accessibilityRole="button"
      accessibilityLabel={tr("Back")}
    >
      <Ionicons name="chevron-back" size={24} color={Colors.textPrimary} />
    </Pressable>
    <Text style={styles.title} numberOfLines={1} accessibilityRole="header">{title}</Text>
    <View style={styles.back}>{right}</View>
  </View>
)

const styles = themed(() => StyleSheet.create({
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: Spacing.sm,
    paddingVertical: Spacing.sm,
    backgroundColor: Colors.surface,
    borderBottomWidth: 1,
    borderBottomColor: Colors.borderLight,
  },
  back: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  title: { flex: 1, textAlign: 'center', fontSize: 17, fontWeight: '600', color: Colors.textPrimary },
}))

export default CustomerHeader
