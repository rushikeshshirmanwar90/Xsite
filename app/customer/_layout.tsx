import { schemeScreenLayout } from '@/components/ThemeRoot'
import { useAuth } from '@/contexts/AuthContext'
import { Redirect, Stack } from 'expo-router'
import React from 'react'
import { VENDOR_HOME } from '@/constants/vendorRoutes'

// Customer (flat/house buyer) section: /customer, /customer/updates, /customer/profile,
// and later /customer/property/[id], /customer/project/[id] (customerlogin.md §4.2).
// Lives under a real "/customer" path so its screens never clash with the admin (tabs) routes.
export default function CustomerLayout() {
  const { user, isAuthenticated } = useAuth()

  // Only customers belong here; vendors go to their shop, admin/staff to their own tabs
  if (isAuthenticated && user && user.userType !== 'customer') {
    return <Redirect href={user.userType === 'vendor' ? VENDOR_HOME : '/(tabs)'} />
  }

  return <Stack screenOptions={{ headerShown: false }} screenLayout={schemeScreenLayout} />
}
