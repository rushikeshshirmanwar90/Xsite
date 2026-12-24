import PaymentsView from '@/components/payments/PaymentsView';
import React from 'react';

// Payments on its own screen, with a back button. Owners and admins also have it as a tab (app/(tabs)/money.tsx).
export default function PaymentsScreen() {
    return <PaymentsView />;
}
