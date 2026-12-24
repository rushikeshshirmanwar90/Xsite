import { schemeScreenLayout } from '@/components/ThemeRoot'
import { useLanguage } from '@/i18n'
import { iconSize } from '@/utils/responsive'
import { Ionicons } from '@expo/vector-icons'
import { Redirect, Tabs } from 'expo-router'
import React from 'react'
import { FloatingTabBar } from '@/components/FloatingTabBar'
import { useAuth } from '@/contexts/AuthContext'
import { LicenseGuard } from '@/components/LicenseGuard'
import { useReportsContext } from '@/components/reports/reportsStore'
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
  const language = useLanguage()
  // Set by Home: non-null when this user may open reports (owners, admins, active partners)
  const reports = useReportsContext()
  // Every tab runs to the bottom of the screen, behind the floating bar. Each screen's
  // scroll content adds useTabBarSpace() bottom padding so its last item scrolls clear
  // of the bar, instead of the screen stopping above it and leaving an empty band.
  const sceneFullHeight = { backgroundColor: Colors.background }

  // Check if user is staff - use multiple methods
  const isStaff = user?.userType === 'staff' || ('role' in (user || {}))
  // Bar for owners and admins: Home · Insights · [Add] · Team · Vendors.
  // Staff see Home and Profile, plus Insights (reports only) when they are a project partner.
  const showInsights = !isStaff || !!reports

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
        tabBar={(props) => <FloatingTabBar key={language} {...props} />}
        screenLayout={schemeScreenLayout}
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
            // Always mounted: Home loads the projects and tells Insights who may see reports
            lazy: false,
            tabBarIcon: ({ focused, color }) => (
              <TabIcon focused={focused} color={color} activeIcon="home" inactiveIcon="home-outline" size={iconSize(22)} />
            ),
          }}
        />

        {/* Analytics and Reports in one tab (app/(tabs)/insights.tsx) */}
        <Tabs.Screen
          name="insights"
          options={{
            title: 'Insights',
            tabBarAccessibilityLabel: 'Insights: analytics and reports',
            href: showInsights ? '/insights' : null,
            tabBarIcon: ({ focused, color }) => (
              <TabIcon focused={focused} color={color} activeIcon="stats-chart" inactiveIcon="stats-chart-outline" size={iconSize(21)} />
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

        {/* Shops you buy from, what you owe, orders and payments (owners and admins) */}
        <Tabs.Screen
          name="vendors"
          options={{
            title: 'Vendors',
            tabBarAccessibilityLabel: 'Vendors and payments',
            href: isStaff ? null : '/vendors',
            tabBarIcon: ({ focused, color }) => (
              <TabIcon focused={focused} color={color} activeIcon="storefront" inactiveIcon="storefront-outline" size={iconSize(22)} />
            ),
          }}
        />

        <Tabs.Screen
          name="profile"
          options={{
            title: 'Profile',
            // In the bar for staff. Owners and admins open it from the avatar on Home. Not
            // `href: null`: expo-router sends hidden tabs back to Home, so only the button is hidden.
            tabBarItemStyle: isStaff ? undefined : { display: 'none' },
            tabBarIcon: ({ focused, color }) => (
              <TabIcon focused={focused} color={color} activeIcon="person-circle" inactiveIcon="person-circle-outline" size={iconSize(22)} />
            ),
          }}
        />

      </Tabs>
    </LicenseGuard>
  )
}

export default TabLayout
