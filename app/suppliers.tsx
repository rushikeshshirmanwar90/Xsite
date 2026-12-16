import React from 'react'
import { Redirect } from 'expo-router'
import { SUPPLIERS } from '@/constants/orderRoutes'

// Old address of "My suppliers": it is now the Vendors tab
export default function SuppliersRedirect() {
  return <Redirect href={SUPPLIERS} />
}
