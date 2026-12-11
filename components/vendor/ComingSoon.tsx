import { useTabBarSpace } from '@/components/tabBarMetrics'
import { Colors, Radius, Spacing, Type, themed } from '@/constants/theme'
import { Ionicons } from '@expo/vector-icons'
import React from 'react'
import { ScrollView, StyleSheet, Text, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'

type IoniconName = keyof typeof Ionicons.glyphMap

// Placeholder for vendor tabs that arrive in later phases of Xsite-Vendor-Plan.md
// (Orders: step 22, Stock: step 12, Customers: step 14).
export default function ComingSoon({
  title,
  icon,
  heading,
  points,
}: {
  title: string
  icon: IoniconName
  heading: string
  points: string[]
}) {
  const tabBarSpace = useTabBarSpace()

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'left', 'right']}>
      <ScrollView contentContainerStyle={[styles.content, { paddingBottom: tabBarSpace + Spacing.md }]}>
        <Text style={styles.screenTitle} accessibilityRole="header">
          {title}
        </Text>

        <View style={styles.card}>
          <View style={styles.iconWrap}>
            <Ionicons name={icon} size={30} color={Colors.primaryText} />
          </View>
          <Text style={styles.badge}>Coming soon</Text>
          <Text style={styles.heading}>{heading}</Text>
          <View style={styles.points}>
            {points.map((point) => (
              <View key={point} style={styles.point}>
                <Ionicons name="checkmark-circle" size={18} color={Colors.primaryText} />
                <Text style={styles.pointText}>{point}</Text>
              </View>
            ))}
          </View>
        </View>
      </ScrollView>
    </SafeAreaView>
  )
}

const styles = themed(() =>
  StyleSheet.create({
    safe: { flex: 1, backgroundColor: Colors.background },
    content: { padding: Spacing.md, paddingTop: Spacing.sm },
    screenTitle: { ...Type.title1, color: Colors.textPrimary, marginBottom: Spacing.md },
    card: {
      alignItems: 'center',
      padding: Spacing.lg,
      borderRadius: Radius.xl,
      borderWidth: 1,
      borderColor: Colors.border,
      backgroundColor: Colors.surface,
    },
    iconWrap: {
      width: 64,
      height: 64,
      borderRadius: 32,
      backgroundColor: Colors.primaryLight,
      alignItems: 'center',
      justifyContent: 'center',
    },
    badge: {
      ...Type.caption1,
      fontWeight: '700',
      color: Colors.primaryText,
      textTransform: 'uppercase',
      letterSpacing: 0.6,
      marginTop: Spacing.md,
    },
    heading: { ...Type.title3, color: Colors.textPrimary, textAlign: 'center', marginTop: Spacing.xxs },
    points: { alignSelf: 'stretch', gap: Spacing.sm, marginTop: Spacing.md },
    point: { flexDirection: 'row', gap: Spacing.xs + 2, alignItems: 'flex-start' },
    pointText: { ...Type.subhead, color: Colors.textSecondary, flex: 1 },
  })
)
