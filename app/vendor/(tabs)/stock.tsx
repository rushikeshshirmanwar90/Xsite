import ComingSoon from '@/components/vendor/ComingSoon'
import React from 'react'

// Vendor Stock tab: placeholder until Xsite-Vendor-Plan.md steps 8-12
export default function VendorStock() {
  return (
    <ComingSoon
      title="Stock"
      icon="cube-outline"
      heading="Your products and stock will show here"
      points={[
        'Add products with prices, or import your whole list at once',
        'Update stock in two taps when material comes in',
        'See what is running low before builders ask',
      ]}
    />
  )
}
