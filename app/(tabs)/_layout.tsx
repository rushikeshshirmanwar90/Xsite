import { iconSize } from '@/utils/responsive'
import { Ionicons } from '@expo/vector-icons'
import { Redirect, Tabs } from 'expo-router'
import React from 'react'
import { FloatingTabBar } from '@/components/FloatingTabBar'
import { useAuth } from '@/contexts/AuthContext'
import { LicenseGuard } from '@/components/LicenseGuard'
import { Colors } from '@/constants/theme';
import { CUSTOMER_HOME } from '@/constants/customerRoutes';
import { VENDOR_HOME } from '@/constants/vendorRoutes';

type IoniconName = keyof typeof Ionicons.glyphMap

// Icon for the floating tab bar; the bar supplies the colour for the active state
const TabIcon = ({
  focused,
  color,
  activeIcon,
  inactiveIcon,
  size,
}: {
  focused: boolean
  color: unknown
  activeIcon: IoniconName
  inactiveIcon: IoniconName
  size: number
}) => <Ionicons name={focused ? activeIcon : inactiveIcon} size={size} color={String(color)} />

const TabLayout = () => {
  const { user } = useAuth()
  // Every tab runs to the bottom of the screen, behind the floating bar. Each screen's
  // scroll content adds useTabBarSpace() bottom padding so its last item scrolls clear
  // of the bar, instead of the screen stopping above it and leaving an empty band.
  const sceneFullHeight = { backgroundColor: Colors.background }

  // Check if user is staff - use multiple methods
  const isStaff = user?.userType === 'staff' || ('role' in (user || {}))

  // Customers have their own read-only section and are never license-checked (plan D5)
  if (user?.userType === 'customer') {
    return <Redirect href={CUSTOMER_HOME} />
  }

  // Vendors (shops) have their own section and are never license-checked
  if (user?.userType === 'vendor') {
    return <Redirect href={VENDOR_HOME} />
  }

  return (
    <LicenseGuard>
      <Tabs
        tabBar={(props) => <FloatingTabBar {...props} />}
        screenOptions={{
          headerShown: false,
          sceneStyle: sceneFullHeight,
        }}
      >
        <Tabs.Screen
          name="index"
          options={{
            title: 'Home',
            sceneStyle: { backgroundColor: Colors.background },
            // Always mounted: Home supplies the analytics button shown in the bar on every tab
            lazy: false,
            tabBarIcon: ({ focused, color }) => (
              <TabIcon focused={focused} color={color} activeIcon="home" inactiveIcon="home-outline" size={iconSize(22)} />
            ),
          }}
        />

        <Tabs.Screen
          name="dashboard"
          options={{
            title: 'Activity',
            tabBarAccessibilityLabel: 'Activity dashboard',
            href: isStaff ? null : '/dashboard', // Hide for staff
            tabBarIcon: ({ focused, color }) => (
              <TabIcon focused={focused} color={color} activeIcon="pulse" inactiveIcon="pulse-outline" size={iconSize(22)} />
            ),
          }}
        />

        {/* Add Project */}
        <Tabs.Screen
          name="add-project"
          options={{
            title: 'Add',
            href: isStaff ? null : '/add-project',
            tabBarAccessibilityLabel: 'Add project',
            tabBarIcon: ({ focused, color }) => (
              <TabIcon focused={focused} color={color} activeIcon="add-circle" inactiveIcon="add-circle-outline" size={iconSize(22)} />
            ),
          }}
        />

        <Tabs.Screen
          name="staff"
          options={{
            title: 'Team',
            tabBarAccessibilityLabel: 'Team and staff',
            href: isStaff ? null : '/staff', // Hide for staff
            tabBarIcon: ({ focused, color }) => (
              <TabIcon focused={focused} color={color} activeIcon="people" inactiveIcon="people-outline" size={iconSize(22)} />
            ),
          }}
        />

        <Tabs.Screen
          name="profile"
          options={{
            title: 'Profile',
            // Opened from the avatar on Home. Not `href: null`: expo-router sends hidden
            // tabs back to Home, so the route stays and only its bar button is hidden.
            tabBarItemStyle: { display: 'none' },
            tabBarIcon: ({ focused, color }) => (
              <TabIcon focused={focused} color={color} activeIcon="person-circle" inactiveIcon="person-circle-outline" size={iconSize(22)} />
            ),
          }}
        />

        <Tabs.Screen
          name="reports"
          options={{
            title: 'Reports',
            // FloatingTabBar draws this button itself (last in the bar), and only for
            // users Home marks as having reports. Hidden the same way as Profile.
            tabBarItemStyle: { display: 'none' },
          }}
        />
      </Tabs>
    </LicenseGuard>
  )
}

export default TabLayout
