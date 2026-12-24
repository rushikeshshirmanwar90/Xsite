import { Colors, Radius, Spacing, Type, themed } from '@/constants/theme'
import { Ionicons } from '@expo/vector-icons'
import React from 'react'
import { Text, tr } from '@/i18n/native';
import { Pressable, StyleSheet, View } from 'react-native'

// Vendor Home: whether builders can see the shop (Xsite-Vendor-Plan.md step 6).
// A shop goes live the moment its owner logs in; the GSTIN is optional. "setup"
// is rare now (a saved GSTIN that doesn't check out) and opens Profile; "active"
// confirms builders can find the shop and send it requests.
export default function GoLiveBanner({
  status,
  blocker,
  deliveryRadiusKm,
  onPress,
}: {
  status: string | undefined
  blocker?: string | null
  deliveryRadiusKm?: number
  onPress: () => void
}) {
  if (status === 'active') {
    return (
      <View style={[styles.card, styles.live]} accessible accessibilityLabel={tr("Your shop is live")}>
        <View style={[styles.icon, styles.liveIcon]}>
          <Ionicons name="checkmark" size={20} color={Colors.onPrimary} />
        </View>
        <View style={styles.text}>
          <Text style={styles.title}>Your shop is live</Text>
          <Text style={styles.body}>
            Builders can find your shop by name or area, and see it for sites within {deliveryRadiusKm ?? 15} km. Accept
            their requests in Customers to take orders.
          </Text>
        </View>
      </View>
    )
  }

  const title = blocker || 'Finishing your shop set-up'
  const aboutGstin = /gstin|state/i.test(title)

  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [styles.card, styles.setup, pressed && styles.pressed]}
      accessibilityRole="button"
      accessibilityLabel={tr(`${title}. Builders can't see your shop until it's live.`)}
      accessibilityHint={tr("Opens your profile")}
    >
      <View style={[styles.icon, styles.setupIcon]}>
        <Ionicons name="alert" size={20} color={Colors.onPrimary} />
      </View>
      <View style={styles.text}>
        <Text style={styles.title}>{title}</Text>
        <Text style={styles.body}>Builders can&apos;t see your shop until this is fixed. Pull down to check again.</Text>
        <View style={styles.action}>
          <Text style={styles.actionText}>{aboutGstin ? 'Add GSTIN' : 'Open profile'}</Text>
          <Ionicons name="chevron-forward" size={16} color={Colors.warningText} />
        </View>
      </View>
    </Pressable>
  )
}

const styles = themed(() =>
  StyleSheet.create({
    card: {
      flexDirection: 'row',
      gap: Spacing.sm + 2,
      padding: Spacing.md,
      borderRadius: Radius.xl,
      borderWidth: 1,
    },
    setup: { backgroundColor: Colors.warningLight, borderColor: Colors.warningBorder },
    live: { backgroundColor: Colors.successLight, borderColor: Colors.successBorder },
    pressed: { opacity: 0.85 },
    icon: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
    setupIcon: { backgroundColor: Colors.warning },
    liveIcon: { backgroundColor: Colors.success },
    text: { flex: 1, minWidth: 0 },
    title: { ...Type.headline, color: Colors.textPrimary },
    body: { ...Type.subhead, color: Colors.textSecondary, marginTop: 2 },
    action: { flexDirection: 'row', alignItems: 'center', gap: 2, marginTop: Spacing.xs + 2, minHeight: 24 },
    actionText: { ...Type.subhead, fontWeight: '700', color: Colors.warningText },
  })
)
