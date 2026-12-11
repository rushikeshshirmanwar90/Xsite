import ComingSoon from '@/components/vendor/ComingSoon'
import React from 'react'

// Vendor Customers tab: placeholder until Xsite-Vendor-Plan.md step 14
export default function VendorCustomers() {
  return (
    <ComingSoon
      title="Customers"
      icon="people-outline"
      heading="Builders who order from you will show here"
      points={[
        'How many orders each builder has placed',
        'What each builder still owes you',
        'Credit limits and payment terms per builder',
      ]}
    />
  )
}
