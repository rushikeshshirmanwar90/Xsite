import { FloatingTabBar } from '@/components/FloatingTabBar'
import { Colors } from '@/constants/theme'
import { iconSize } from '@/utils/responsive'
import { Ionicons } from '@expo/vector-icons'
import { Tabs } from 'expo-router'
import React from 'react'

// Tabs for vendors (shops): Home, Orders, Stock, Customers, Profile.
// Same floating bar as the builder tabs; it has no Add button or Reports here.
// The vendor-only guard lives in app/vendor/_layout.tsx.

type IoniconName = keyof typeof Ionicons.glyphMap

const icon = (active: IoniconName, inactive: IoniconName) => {
  const TabIcon = ({ focused, color }: { focused: boolean; color: string | import('react-native').ColorValue }) => (
    <Ionicons name={focused ? active : inactive} size={iconSize(22)} color={String(color)} />
  )
  return TabIcon
}

export default function VendorTabLayout() {
  return (
    <Tabs
      tabBar={(props) => <FloatingTabBar {...props} />}
      screenOptions={{
        headerShown: false,
        // Screens run behind the floating bar; each adds useTabBarSpace() bottom padding
        sceneStyle: { backgroundColor: Colors.background },
      }}
    >
      <Tabs.Screen name="index" options={{ title: 'Home', tabBarIcon: icon('storefront', 'storefront-outline') }} />
      <Tabs.Screen name="orders" options={{ title: 'Orders', tabBarIcon: icon('receipt', 'receipt-outline') }} />
      <Tabs.Screen name="stock" options={{ title: 'Stock', tabBarIcon: icon('cube', 'cube-outline') }} />
      <Tabs.Screen
        name="customers"
        options={{ title: 'Customers', tabBarAccessibilityLabel: 'Builder customers', tabBarIcon: icon('people', 'people-outline') }}
      />
      <Tabs.Screen name="profile" options={{ title: 'Profile', tabBarIcon: icon('person-circle', 'person-circle-outline') }} />
    </Tabs>
  )
}
