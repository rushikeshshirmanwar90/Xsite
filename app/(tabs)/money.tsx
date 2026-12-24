import PaymentsView from '@/components/payments/PaymentsView';
import React from 'react';

// Payments tab (owners and admins). The same screen opens on its own at /payments, for a partner
// or for one project.
export default function PaymentsTab() {
    return <PaymentsView inTab />;
}
