import { Colors, Spacing, Type, themed } from '@/constants/theme'
import { useKeyboardOverlap } from '@/hooks/useKeyboardOverlap'
import { Ionicons } from '@expo/vector-icons'
import React from 'react'
import { Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

// A bottom sheet with a header (icon, title, subtitle, close) that rises above
// the keyboard. Same look as the stock sheet (StockChangeSheet). Used by the
// supplier and customer screens (Xsite-Vendor-Plan.md step 14).

export default function BottomSheet({
  visible,
  onClose,
  icon,
  iconColor = Colors.primaryText,
  iconBackground = Colors.primaryLight,
  title,
  subtitle,
  footer,
  children,
}: {
  visible: boolean
  onClose: () => void
  icon: keyof typeof Ionicons.glyphMap
  iconColor?: string
  iconBackground?: string
  title: string
  subtitle?: string
  /** Stays under the scrolling content, e.g. the main button */
  footer?: React.ReactNode
  children: React.ReactNode
}) {
  const insets = useSafeAreaInsets()
  const { overlap, onRootLayout } = useKeyboardOverlap(visible)

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      <View style={styles.root} onLayout={(e) => onRootLayout(e.nativeEvent.layout.height)}>
        <Pressable style={styles.backdrop} onPress={onClose} accessibilityRole="button" accessibilityLabel="Close" />
        <View style={[styles.sheet, { paddingBottom: overlap > 0 ? overlap + Spacing.sm : Math.max(insets.bottom, 16) + 8 }]}>
          <View style={styles.handle} />
          <View style={styles.header}>
            <View style={[styles.headerIcon, { backgroundColor: iconBackground }]}>
              <Ionicons name={icon} size={22} color={iconColor} />
            </View>
            <View style={styles.headerText}>
              <Text style={styles.title} accessibilityRole="header" numberOfLines={1}>
                {title}
              </Text>
              {!!subtitle && (
                <Text style={styles.subtitle} numberOfLines={1}>
                  {subtitle}
                </Text>
              )}
            </View>
            <Pressable onPress={onClose} style={styles.close} accessibilityRole="button" accessibilityLabel="Close">
              <Ionicons name="close" size={22} color={Colors.textSecondary} />
            </Pressable>
          </View>
          <ScrollView style={styles.body} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false} bounces={false}>
            {children}
          </ScrollView>
          {footer}
        </View>
      </View>
    </Modal>
  )
}

const styles = themed(() =>
  StyleSheet.create({
    root: { flex: 1, justifyContent: 'flex-end' },
    backdrop: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(15, 23, 42, 0.45)' },
    sheet: {
      maxHeight: '92%',
      backgroundColor: Colors.surfaceElevated,
      borderTopLeftRadius: 26,
      borderTopRightRadius: 26,
      paddingHorizontal: Spacing.md,
      paddingTop: Spacing.sm,
    },
    handle: { alignSelf: 'center', width: 36, height: 5, borderRadius: 3, backgroundColor: Colors.fillStrong, marginBottom: Spacing.sm },
    header: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm },
    headerIcon: { width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center' },
    headerText: { flex: 1, minWidth: 0 },
    title: { ...Type.headline, color: Colors.textPrimary },
    subtitle: { ...Type.footnote, color: Colors.textSecondary },
    close: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', marginRight: -Spacing.xs },
    body: { flexGrow: 0 },
  })
)
