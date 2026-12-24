import { schemeScreenLayout } from '@/components/ThemeRoot'
import { CUSTOMER_HOME } from '@/constants/customerRoutes'
import { useAuth } from '@/contexts/AuthContext'
import { Redirect, Stack } from 'expo-router'
import React from 'react'

// Vendor (shop) section: /vendor, /vendor/orders, /vendor/stock, /vendor/customers,
// /vendor/profile (Xsite-Vendor-Plan.md step 6). Lives under a real "/vendor" path
// so its screens never clash with the builder (tabs) routes. No LicenseGuard:
// vendors are not builder companies.
export default function VendorLayout() {
  const { user, isAuthenticated } = useAuth()

  // Only vendors belong here; everyone else goes back to their own section
  if (isAuthenticated && user && user.userType !== 'vendor') {
    return <Redirect href={user.userType === 'customer' ? CUSTOMER_HOME : '/(tabs)'} />
  }
  // Signed-out visitors are sent to log in by AppNavigator (after auth finishes loading)

  return <Stack screenOptions={{ headerShown: false }} screenLayout={schemeScreenLayout} />
}
