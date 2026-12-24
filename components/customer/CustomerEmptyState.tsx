import { Colors, Radius, Spacing, themed } from '@/constants/theme'
import { Ionicons } from '@expo/vector-icons'
import React from 'react'
import { Text } from '@/i18n/native';
import { Pressable, StyleSheet, View } from 'react-native'

type IoniconName = keyof typeof Ionicons.glyphMap

// Friendly "nothing here yet" card used across the customer screens
const CustomerEmptyState = ({
  icon,
  title,
  message,
  action,
}: {
  icon: IoniconName
  title: string
  message: string
  /** Optional button under the message, e.g. "Try again" */
  action?: { label: string; onPress: () => void }
}) => (
  <View style={styles.card} accessibilityRole="summary">
    <View style={styles.iconCircle}>
      <Ionicons name={icon} size={28} color={Colors.primaryText} />
    </View>
    <Text style={styles.title}>{title}</Text>
    <Text style={styles.message}>{message}</Text>
    {!!action && (
      <Pressable
        onPress={action.onPress}
        style={({ pressed }) => [styles.action, pressed && { opacity: 0.8 }]}
        accessibilityRole="button"
      >
        <Text style={styles.actionText}>{action.label}</Text>
      </Pressable>
    )}
  </View>
)

const styles = themed(() => StyleSheet.create({
  card: {
    backgroundColor: Colors.surface,
    borderRadius: Radius.xl,
    borderWidth: 1,
    borderColor: Colors.border,
    paddingVertical: Spacing.xl,
    paddingHorizontal: Spacing.lg,
    alignItems: 'center',
  },
  iconCircle: {
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: Colors.primaryLight,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: Spacing.md,
  },
  title: {
    fontSize: 16,
    fontWeight: '700',
    color: Colors.textPrimary,
    textAlign: 'center',
    marginBottom: Spacing.xs,
  },
  message: {
    fontSize: 14,
    lineHeight: 20,
    color: Colors.textSecondary,
    textAlign: 'center',
  },
  action: {
    marginTop: Spacing.md,
    minHeight: 44,
    paddingHorizontal: Spacing.lg,
    borderRadius: Radius.lg,
    borderWidth: 1,
    borderColor: Colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  actionText: { fontSize: 15, fontWeight: '600', color: Colors.primaryText },
}))

export default CustomerEmptyState
