import { schemeScreenLayout } from '@/components/ThemeRoot'
import { Colors, themed } from '@/constants/theme'
import { translateTo, useLanguage } from '@/i18n'
import { iconSize, isTablet } from '@/utils/responsive'
import { Ionicons } from '@expo/vector-icons'
import { Tabs } from 'expo-router'
import React from 'react'
import { StyleSheet, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

// Tabs for customers (flat/house buyers): /customer, /customer/updates, /customer/profile.
// Read-only; no LicenseGuard (plan D5).


type IoniconName = keyof typeof Ionicons.glyphMap

const TabIcon = ({
  focused,
  activeIcon,
  inactiveIcon,
}: {
  focused: boolean
  activeIcon: IoniconName
  inactiveIcon: IoniconName
}) => (
  <View style={[styles.iconPill, focused && styles.iconPillActive]}>
    <Ionicons
      name={focused ? activeIcon : inactiveIcon}
      size={iconSize(22)}
      color={focused ? Colors.primaryText : Colors.textSecondary}
    />
  </View>
)

const CustomerTabLayout = () => {
  const insets = useSafeAreaInsets()
  const language = useLanguage()
  const tabBarHeight = isTablet() ? 72 : 64
  // The customer-only guard lives in app/customer/_layout.tsx

  return (
    <Tabs
      screenLayout={schemeScreenLayout}
      screenOptions={{
        headerShown: false,
        tabBarActiveTintColor: Colors.primaryText,
        tabBarInactiveTintColor: Colors.textSecondary,
        tabBarLabelStyle: styles.label,
        tabBarStyle: {
          backgroundColor: Colors.surface,
          borderTopWidth: StyleSheet.hairlineWidth,
          borderTopColor: Colors.border,
          height: tabBarHeight + insets.bottom,
          paddingBottom: insets.bottom + 6,
          paddingTop: 8,
          shadowColor: Colors.shadow,
          shadowOffset: { width: 0, height: -2 },
          shadowOpacity: 0.04,
          shadowRadius: 12,
          elevation: 8,
        },
      }}
    >
      <Tabs.Screen
        name="index"
        options={{
          title: translateTo('My Home', language),
          tabBarIcon: ({ focused }) => (
            <TabIcon focused={focused} activeIcon="home" inactiveIcon="home-outline" />
          ),
        }}
      />
      <Tabs.Screen
        name="updates"
        options={{
          title: translateTo('Updates', language),
          tabBarIcon: ({ focused }) => (
            <TabIcon focused={focused} activeIcon="images" inactiveIcon="images-outline" />
          ),
        }}
      />
      <Tabs.Screen
        name="profile"
        options={{
          title: translateTo('Profile', language),
          tabBarIcon: ({ focused }) => (
            <TabIcon focused={focused} activeIcon="person-circle" inactiveIcon="person-circle-outline" />
          ),
        }}
      />
    </Tabs>
  )
}

const styles = themed(() => StyleSheet.create({
  label: {
    fontSize: 12,
    fontWeight: '600',
    marginTop: 2,
  },
  iconPill: {
    width: 52,
    height: 28,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'transparent',
  },
  iconPillActive: {
    backgroundColor: Colors.primaryLight,
  },
}))

export default CustomerTabLayout
