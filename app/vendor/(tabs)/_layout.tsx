import { FloatingTabBar } from '@/components/FloatingTabBar'
import { Colors } from '@/constants/theme'
import { listVendorOrders } from '@/functions/orders'
import { iconSize } from '@/utils/responsive'
import { Ionicons } from '@expo/vector-icons'
import { Tabs } from 'expo-router'
import React, { useEffect, useState } from 'react'
import { AppState } from 'react-native'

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

/** New orders waiting for an answer, for the Orders tab badge (step 22). Refreshed every minute while the app is open. */
function useNewOrderCount() {
  const [count, setCount] = useState(0)
  useEffect(() => {
    let alive = true
    const check = () =>
      listVendorOrders('new').then((res) => {
        if (alive && res.success) setCount(res.data.counts.new)
      })
    check()
    const timer = setInterval(() => {
      if (AppState.currentState === 'active') check()
    }, 60_000)
    const sub = AppState.addEventListener('change', (s) => s === 'active' && check())
    return () => {
      alive = false
      clearInterval(timer)
      sub.remove()
    }
  }, [])
  return count
}

export default function VendorTabLayout() {
  const newOrders = useNewOrderCount()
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
      <Tabs.Screen
        name="orders"
        options={{
          title: 'Orders',
          tabBarIcon: icon('receipt', 'receipt-outline'),
          tabBarBadge: newOrders > 0 ? (newOrders > 99 ? '99+' : newOrders) : undefined,
        }}
      />
      <Tabs.Screen name="stock" options={{ title: 'Stock', tabBarIcon: icon('cube', 'cube-outline') }} />
      <Tabs.Screen
        name="customers"
        options={{ title: 'Customers', tabBarAccessibilityLabel: 'Builder customers', tabBarIcon: icon('people', 'people-outline') }}
      />
      <Tabs.Screen name="profile" options={{ title: 'Profile', tabBarIcon: icon('person-circle', 'person-circle-outline') }} />
    </Tabs>
  )
}
