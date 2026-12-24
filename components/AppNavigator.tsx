import React, { useEffect } from 'react';
import { useAuth } from '@/contexts/AuthContext';
import { Stack, useRouter, useSegments } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { Toaster } from "sonner-native";
import Constants, { ExecutionEnvironment } from 'expo-constants';
import { schemeScreenLayout, useScheme } from '@/components/ThemeRoot';
import { CUSTOMER_HOME, CUSTOMER_UPDATES, customerPropertyHref } from '@/constants/customerRoutes';
import { VENDOR_CUSTOMERS, VENDOR_HOME, VENDOR_ORDERS, VENDOR_STOCK, vendorOrderHref } from '@/constants/vendorRoutes';
import { orderHref, supplierHref } from '@/constants/orderRoutes';

// ✅ Check if we're running in Expo Go (which doesn't support push notifications in SDK 53+)
const isExpoGo = Constants.appOwnership === 'expo' || Constants.executionEnvironment === ExecutionEnvironment.StoreClient;

let Notifications: typeof import('expo-notifications') | null = null;
if (!isExpoGo) {
  try {
    Notifications = require('expo-notifications');
  } catch (error) {
    console.log('⚠️ Could not load expo-notifications:', error);
  }
}

// ✅ Configure notification behavior (only if not in Expo Go)
if (!isExpoGo && Notifications) {
  try {
    Notifications.setNotificationHandler({
      handleNotification: async () => ({
        shouldShowAlert: true,
        shouldPlaySound: true, // Enable default sound
        shouldSetBadge: true,
        shouldShowBanner: true, // Show banner notification
        shouldShowList: true,   // Show in notification list
      }),
    });
  } catch (error) {
    console.log('⚠️ Notification handler setup skipped (Expo Go limitation)');
  }
}

// Define protected routes that require authentication
const PROTECTED_ROUTES = ['(tabs)', 'details'];

const AppNavigator: React.FC = () => {
  const { isAuthenticated, isLoading, user } = useAuth();
  const router = useRouter();
  const segments = useSegments();
  const scheme = useScheme();

  // Notification responses already navigated for — prevents the cold-start check
  // and the live tap listener from handling the same tap twice.
  const handledNotificationIds = React.useRef<Set<string>>(new Set());
  // Set when the app was launched (cold start) by a notification tap; navigation
  // is deferred until auth has finished loading so the login/tabs redirect
  // doesn't immediately override it. Holds the tapped notification's data
  // payload so the deferred navigation below can still route by category.
  const [pendingNotificationNav, setPendingNotificationNav] = React.useState(false);
  const pendingNotificationDataRef = React.useRef<any>(null);

  const navigateToNotifications = React.useCallback(() => {
    try {
      router.push('/notification');
    } catch (error) {
      console.error('❌ Navigation error from notification:', error);
      // Fallback navigation
      router.replace('/(tabs)');
    }
  }, [router]);

  // Routes a tapped notification by its data payload. Payment-commitment
  // notifications deep-link straight to the relevant screen instead of the
  // generic notifications list — overdue ones go to the re-commit screen so
  // the admin can set a new date in one tap; everything else falls through
  // to the existing generic behavior.
  const navigateForNotification = React.useCallback((data: any) => {
    try {
      // Vendors have only their own section: order alerts open the order, low-stock
      // the Stock tab, a new builder the Customers tab (vendor plan step 23)
      if (user?.userType === 'vendor') {
        if (data?.category === 'material_order' && data.orderId) {
          router.replace(VENDOR_ORDERS);
          router.push(vendorOrderHref(String(data.orderId)));
        } else if (data?.category === 'vendor_stock') {
          router.replace(VENDOR_STOCK);
        } else if (data?.category === 'vendor_customer') {
          router.replace(VENDOR_CUSTOMERS);
        } else {
          router.replace(VENDOR_HOME);
        }
        return;
      }
      // Customers have no admin/staff screens; open their own section instead
      if (user?.userType === 'customer') {
        // "Update to Customer": open the home it's for, or the Updates tab for building-wide ones
        if (data?.type === 'customer_update') {
          router.replace(CUSTOMER_HOME);
          if (data.propertyId) router.push(customerPropertyHref(String(data.propertyId)));
          else router.push(CUSTOMER_UPDATES);
          return;
        }
        router.replace(CUSTOMER_HOME);
        return;
      }
      // Team requests: staff answer on their first screen, the company sees its Team tab
      if (data?.category === 'staff_request') {
        router.replace(data.action === 'received' ? '/' : '/(tabs)/staff');
        return;
      }
      // Material orders: open the order (vendor plan step 23)
      if (data?.category === 'material_order' && data.orderId) {
        router.push(orderHref(String(data.orderId)));
        return;
      }
      // A shop accepted or declined the company's request: open that shop
      if (data?.category === 'vendor_link' && data.vendorId) {
        router.push(supplierHref(String(data.vendorId)));
        return;
      }
      if (data?.category === 'payment_commitment') {
        if (data.action === 'overdue') {
          router.push({ pathname: '/payment-commitment-recommit', params: data });
          return;
        }
        router.push({
          pathname: data.entityType === 'contractor' ? '/contractor' : '/details',
          params: {
            projectId: data.projectId,
            clientId: data.clientId,
            projectName: data.projectName,
          },
        });
        return;
      }
      navigateToNotifications();
    } catch (error) {
      console.error('❌ Navigation error from notification:', error);
      router.replace('/(tabs)');
    }
  }, [router, navigateToNotifications, user]);

  // ✅ Handle notification tap while the app is running (skip in Expo Go)
  useEffect(() => {
    if (isExpoGo || !Notifications) {
      console.log('⚠️ Push notifications not available in Expo Go - use development build for full functionality');
      return;
    }

    try {
      const subscription = Notifications.addNotificationResponseReceivedListener(response => {
        console.log('🔔 Notification tapped:', response);

        const id = response?.notification?.request?.identifier;
        if (id) {
          if (handledNotificationIds.current.has(id)) return;
          handledNotificationIds.current.add(id);
        }

        navigateForNotification(response?.notification?.request?.content?.data);
      });

      return () => subscription.remove();
    } catch (error) {
      console.log('⚠️ Notification listener setup skipped');
    }
  }, [navigateForNotification]);

  // ✅ Handle cold start: app was killed and opened BY tapping a notification.
  // The live listener above doesn't reliably fire in that case, so check the
  // last notification response once on mount.
  useEffect(() => {
    if (isExpoGo || !Notifications) return;

    try {
      Notifications.getLastNotificationResponseAsync()
        .then((response: any) => {
          if (!response) return;

          const id = response.notification?.request?.identifier;
          if (id) {
            if (handledNotificationIds.current.has(id)) return;
            handledNotificationIds.current.add(id);
          }

          console.log('🔔 App opened from notification (cold start)');
          pendingNotificationDataRef.current = response.notification?.request?.content?.data;
          setPendingNotificationNav(true);
        })
        .catch((error: unknown) => {
          console.log('⚠️ Could not read last notification response:', error);
        });
    } catch (error) {
      console.log('⚠️ Cold start notification check skipped');
    }
  }, []);

  // Complete the cold-start navigation once auth state is known. Waits out the
  // auth redirect below (which uses a 100ms timeout) so /notification wins.
  useEffect(() => {
    if (!pendingNotificationNav || isLoading) return;

    setPendingNotificationNav(false);

    if (!isAuthenticated) {
      // Not logged in — let the normal login flow take over.
      console.log('🔔 Skipping notification navigation - user not authenticated');
      return;
    }

    const timeout = setTimeout(() => {
      console.log('🔔 Navigating from cold start notification tap');
      navigateForNotification(pendingNotificationDataRef.current);
    }, 300);

    return () => clearTimeout(timeout);
  }, [pendingNotificationNav, isLoading, isAuthenticated, navigateForNotification]);

  // ✅ Handle notification received while app is in foreground (skip in Expo Go)
  useEffect(() => {
    if (isExpoGo || !Notifications) return;

    try {
      const subscription = Notifications.addNotificationReceivedListener(notification => {
        console.log('🔔 Notification received in foreground:', notification);
        // Notification will be shown automatically with sound
      });

      return () => subscription.remove();
    } catch (error) {
      console.log('⚠️ Foreground notification listener setup skipped');
    }
  }, []);

  // Handle navigation based on auth status
  useEffect(() => {
    // Don't do anything while loading
    if (isLoading) return;

    const currentRoute = segments.join('/') || 'index';
    const currentSegment = String(segments[0]);
    // Customer-only screens all live under app/customer (/customer/...)
    const inCustomerArea = currentSegment === 'customer';
    // Vendor-only screens all live under app/vendor (/vendor/...)
    const inVendorArea = currentSegment === 'vendor';
    const inAuthGroup = segments[0] === '(tabs)' || segments[0] === 'details' || inCustomerArea || inVendorArea;
    const isCustomer = user?.userType === 'customer';
    const isVendor = user?.userType === 'vendor';

    console.log('🧭 Navigation check:', {
      isAuthenticated,
      currentRoute,
      inAuthGroup,
      segments,
      hasUser: !!user,
      userRole: user?.role,
      userClients: user?.clients
    });

    // Check if user is staff without clients
    const isStaffWithoutClients = user && 
      user.role && 
      ['site-engineer', 'supervisor', 'manager'].includes(user.role) &&
      (!user.clients || user.clients.length === 0);

    console.log('🔍 Staff check in layout:', { isStaffWithoutClients });

    // Use setTimeout to ensure navigation happens after render
    const navigationTimeout = setTimeout(() => {
      try {
        if (!isAuthenticated && inAuthGroup) {
          // User is not authenticated but trying to access protected route
          console.log('🚫 Redirecting to login - not authenticated in protected route');
          router.replace('/login');
        } else if (isAuthenticated && isVendor) {
          // Vendors only ever see their own shop screens; this also catches deep
          // links or notification taps into builder or customer screens
          if (!inVendorArea) {
            router.replace(VENDOR_HOME);
          }
        } else if (isAuthenticated && inVendorArea) {
          // Builders, staff and customers never land in the vendor section
          router.replace(isCustomer ? CUSTOMER_HOME : '/(tabs)');
        } else if (isAuthenticated && isCustomer) {
          // Customers only ever see their own read-only section; this also catches
          // deep links or notification taps into admin/staff screens
          if (!inCustomerArea) {
            router.replace(CUSTOMER_HOME);
          }
        } else if (isAuthenticated && inCustomerArea) {
          // Admin/staff never land in the customer section
          router.replace('/(tabs)');
        } else if (isAuthenticated && isStaffWithoutClients && currentSegment !== 'index') {
          // Staff without clients should stay on index page (which shows team requests)
          console.log('⚠️ Staff without clients - redirecting to index for team requests');
          router.replace('/');
        } else if (isAuthenticated && !isStaffWithoutClients && (currentSegment === 'login' || currentSegment === 'index' || currentSegment === 'register')) {
          // User is authenticated with clients but on login, index, or register page
          console.log('✅ Redirecting to tabs - authenticated user with clients on public page');
          router.replace('/(tabs)');
        }
        // Don't redirect if user is on login, index, or register pages while not authenticated
        // This allows them to navigate freely between these pages
      } catch (error) {
        console.error('❌ Navigation error:', error);
      }
    }, 100); // Small delay to ensure state is settled

    return () => clearTimeout(navigationTimeout);
  }, [isAuthenticated, segments, isLoading, user]);

  // Show nothing while loading to prevent flash
  if (isLoading) {
    return null;
  }

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <Stack screenOptions={{ headerShown: false }} screenLayout={schemeScreenLayout}>
        <Stack.Screen name="index" options={{ headerShown: false }} />
        <Stack.Screen name="login" options={{ headerShown: false }} />
        <Stack.Screen name="register" options={{ headerShown: false }} />
        <Stack.Screen name="vendor-register" options={{ headerShown: false }} />
        <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
        <Stack.Screen name="customer" options={{ headerShown: false }} />
        <Stack.Screen name="vendor" options={{ headerShown: false }} />
        <Stack.Screen name="details" options={{ headerShown: false }} />
        <Stack.Screen name="notification" options={{ headerShown: false }} />
      </Stack>
      <Toaster position="bottom-center" theme={scheme} />
      <StatusBar style="dark" />
    </GestureHandlerRootView>
  );
};

export default AppNavigator;