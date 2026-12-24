import AsyncStorage from '@react-native-async-storage/async-storage';
import React, { createContext, ReactNode, useContext, useEffect, useState } from 'react';
import { AppState, AppStateStatus } from 'react-native';
import apiClient, { clearAuthToken, loadAuthToken, setUnauthorizedHandler } from '@/utils/axiosConfig';
import { domain } from '@/lib/domain';

interface AuthContextType {
  isAuthenticated: boolean;
  isLoading: boolean;
  user: any | null;
  clientId: string | null;
  checkAuthStatus: () => Promise<void>;
  logout: () => Promise<void>;
  forceRefresh: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

// Removes the saved login (user record and token) from this device
const clearStoredSession = async () => {
  await AsyncStorage.multiRemove(['user', 'userType', 'token', 'refreshToken', 'loginTimestamp']);
  await clearAuthToken();
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (context === undefined) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};

interface AuthProviderProps {
  children: ReactNode;
}

export const AuthProvider: React.FC<AuthProviderProps> = ({ children }) => {
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [isLoading, setIsLoading] = useState(true);
  const [user, setUser] = useState<any | null>(null);
  const [clientId, setClientId] = useState<string | null>(null);
  
  // Initialize push token service when user is authenticated
  const initializePushTokens = async (userData: any) => {
    // ✅ FIX: Use AsyncStorage with timestamp instead of ref to persist across app restarts
    try {
      const lastRegistration = await AsyncStorage.getItem('pushTokenRegistrationTime');
      const now = Date.now();
      const ONE_DAY = 24 * 60 * 60 * 1000; // Re-register once per day
      
      if (lastRegistration) {
        const timeSinceRegistration = now - parseInt(lastRegistration);
        if (timeSinceRegistration < ONE_DAY) {
          console.log(`🔔 Push token registered ${Math.round(timeSinceRegistration / 1000 / 60)} minutes ago — skipping`);
          return;
        } else {
          console.log('🔔 Push token registration expired (>24h) — re-registering');
        }
      }
    } catch (storageError) {
      console.warn('⚠️ Error checking push token registration time:', storageError);
      // Continue with registration if storage check fails
    }
    
    try {
      console.log('🔔 Initializing simple push tokens for authenticated user...');
      console.log('👤 User data for push tokens:', {
        id: userData._id,
        email: userData.email,
        role: userData.role,
        userType: userData.userType,
        clientsCount: userData.clients?.length || 0
      });
      
      // ✅ FIX: Use SimpleNotificationService consistently
      const { default: SimpleNotificationService } = await import('@/services/SimpleNotificationService');
      const simpleNotificationService = SimpleNotificationService.getInstance();
      
      // Initialize with simple service
      const initialized = await simpleNotificationService.initialize();
      
      if (initialized) {
        // Register token with user data
        const registered = await simpleNotificationService.registerToken(userData);
        
        if (registered) {
          // ✅ FIX: Save registration time to AsyncStorage
          await AsyncStorage.setItem('pushTokenRegistrationTime', Date.now().toString());
          console.log('✅ Simple push tokens initialized successfully');
        } else {
          console.log('⚠️ Push token registration failed - user may not receive notifications');
        }
      } else {
        console.log('⚠️ Simple push token initialization failed - user may not receive notifications');
      }
    } catch (error) {
      console.error('❌ Error initializing simple push tokens:', error);
    }
  };

  const checkAuthStatus = async () => {
    try {
      console.log('🔍 Checking auth status with validation...');
      
      // PRODUCTION FIX: First validate the authentication state
      const isValid = await validateAuthenticationState();
      if (!isValid) {
        console.log('❌ Authentication state invalid, user not authenticated');
        setIsAuthenticated(false);
        setUser(null);
        setClientId(null);
        setIsLoading(false);
        return;
      }
      
      const userDetails = await AsyncStorage.getItem("user");
      console.log('📱 Raw user data from storage:', userDetails ? 'Found' : 'Not found');
      
      if (userDetails && userDetails.trim() !== '' && userDetails !== 'null' && userDetails !== 'undefined') {
        try {
          const data = JSON.parse(userDetails);
          console.log('📊 Parsed user data:', data ? 'Valid object' : 'Invalid');
          
          // Enhanced validation - check for valid object structure
          if (data && 
              typeof data === 'object' && 
              Object.keys(data).length > 0 &&
              data._id && 
              data.email &&
              data.email.includes('@')) {
            
            // Customers (flat/house buyers): read-only, their clientId is the builder.
            // Handled before staff/admin so they're never treated as an admin.
            if (data.userType === 'customer') {
              console.log('🏠 Customer user detected');
              setIsAuthenticated(true);
              setUser(data);
              setClientId(data.clientId ? data.clientId.toString() : null);
              // Push: "Update to Customer" notifications (customerlogin.md step 9)
              await initializePushTokens(data);
              return;
            }

            // Vendors (shops selling material) belong to no builder company, so no
            // clientId and no license. Push: new orders, cancellations, low stock
            // (Xsite-Vendor-Plan.md step 23).
            if (data.userType === 'vendor') {
              console.log('🏪 Vendor user detected');
              setIsAuthenticated(true);
              setUser(data);
              setClientId(null);
              await initializePushTokens(data);
              return;
            }

            // Check if user is staff
            const isStaff = data.role && ['site-engineer', 'supervisor', 'manager'].includes(data.role);
            
            // For staff users with clients array
            if (isStaff) {
              console.log('👷 Staff user detected');
              
              // Allow staff to login even without clients (they'll see team requests)
              if (!data.clients || data.clients.length === 0) {
                console.log('⚠️ Staff user with no clients - allowing login to show team requests');
                setIsAuthenticated(true);
                setUser(data);
                setClientId(null); // No client assigned yet
                console.log('✅ Auth state updated for staff without clients');
                
                // Initialize push tokens for staff without clients
                await initializePushTokens(data);
                return;
              }
              
              // Staff with clients - use first client's clientId
              const extractedClientId = data.clients[0].clientId;
              console.log('👥 Staff user with clients, using first clientId:', extractedClientId);
              setIsAuthenticated(true);
              setUser(data);
              setClientId(extractedClientId);
              console.log('✅ Auth state updated successfully');
              
              // Initialize push tokens for staff with clients
              await initializePushTokens(data);
              return;
            }
            
            // For non-staff users (admin, client, etc.)
            // ✅ FIX: Extract the real org clientId, not the admin's own _id
            let extractedClientId: string | null = null;
            
            if (data.clients?.length > 0) {
              // Admin is linked to an org via clients array (same shape as staff)
              extractedClientId =
                data.clients[0].clientId?.toString() ||
                data.clients[0]._id?.toString() ||
                null;
              console.log('🏢 Admin clientId from clients[0]:', extractedClientId);
            } else if (data.clientId) {
              // Admin has a direct clientId field
              extractedClientId = data.clientId.toString();
              console.log('🏢 Admin clientId from data.clientId:', extractedClientId);
            } else {
              // Owner/super-admin: their own _id IS the clientId
              extractedClientId = data._id?.toString() || null;
              console.log('⚠️ Admin: falling back to own _id as clientId:', extractedClientId);
            }
            
            if (extractedClientId) {
              console.log('✅ Valid user data found, setting authenticated state');
              console.log('🆔 User ID:', data._id);
              console.log('🏢 Client ID:', extractedClientId);

              setIsAuthenticated(true);
              setUser(data);
              setClientId(extractedClientId);
              
              // Persist so getClientId() reads the right value
              await AsyncStorage.setItem('userId', data._id?.toString() || '');
              await AsyncStorage.setItem('userRole', 'admin');
              
              console.log('✅ Auth state updated successfully');
              
              // Initialize push tokens for non-staff users
              await initializePushTokens(data);
            } else {
              console.warn('⚠️ No client ID found in stored user data');
              await clearCorruptedData();
            }
          } else {
            console.warn('⚠️ Invalid user data structure or missing required fields');
            await clearCorruptedData();
          }
        } catch (parseError) {
          console.error('❌ Error parsing user data:', parseError);
          await clearCorruptedData();
        }
      } else {
        console.log('📭 No valid user data found in storage');
        setIsAuthenticated(false);
        setUser(null);
        setClientId(null);
      }
    } catch (error) {
      console.error('❌ Error checking auth status:', error);
      await clearCorruptedData();
    } finally {
      setIsLoading(false);
    }
  };

  // Helper function to clear corrupted data
  const clearCorruptedData = async () => {
    try {
      console.log('🧹 Clearing corrupted auth data...');
      // Remove specific auth keys instead of clearing everything
      await clearStoredSession();
      setIsAuthenticated(false);
      setUser(null);
      setClientId(null);
    } catch (clearError) {
      console.error('❌ Error clearing corrupted data:', clearError);
      // Force reset state even if storage clear fails
      setIsAuthenticated(false);
      setUser(null);
      setClientId(null);
    }
  };

  // PRODUCTION FIX: Add authentication state validator
  const validateAuthenticationState = async (): Promise<boolean> => {
    try {
      console.log('🔍 Validating authentication state...');
      
      const userDetails = await AsyncStorage.getItem("user");
      
      // Check for empty or invalid data
      if (!userDetails || 
          userDetails.trim() === '' || 
          userDetails === 'null' || 
          userDetails === 'undefined' ||
          userDetails === '{}') {
        console.log('❌ Invalid user data found, clearing...');
        await clearStoredSession();
        return false;
      }
      
      try {
        const data = JSON.parse(userDetails);
        
        // Validate required fields
        if (!data || 
            typeof data !== 'object' || 
            Object.keys(data).length === 0 ||
            !data._id || 
            !data.email ||
            !data.email.includes('@')) {
          console.log('❌ Corrupted user data structure, clearing...');
          await clearStoredSession();
          return false;
        }
        
        // Logins don't expire on the device. Every API call needs the token from
        // sign-in; a saved user without one (e.g. from an older app version) must sign in again.
        const token = await loadAuthToken();
        if (!token) {
          console.log('❌ No login token saved, signing out...');
          await clearStoredSession();
          return false;
        }
        
        console.log('✅ Authentication state is valid');
        return true;
        
      } catch (parseError) {
        console.error('❌ Error parsing user data:', parseError);
        await clearStoredSession();
        return false;
      }
      
    } catch (error) {
      console.error('❌ Error validating auth state:', error);
      await clearStoredSession();
      return false;
    }
  };

  const logout = async () => {
    try {
      console.log('🚪 Starting enhanced logout process...');
      
      // PRODUCTION FIX: Deactivate the device's push token on the backend FIRST.
      // This must run before storage is cleared, because it needs the userId to
      // tell the server to stop delivering notifications to this device. Without
      // it the token stays active in the DB and the user keeps getting pushes
      // after logging out.
      try {
        console.log('🔔 Unregistering push token from backend...');
        const { default: SimpleNotificationService } = await import('@/services/SimpleNotificationService');
        const simpleNotificationService = SimpleNotificationService.getInstance();

        // Pass the current userId while it's still in memory/storage.
        const currentUserId = user?._id?.toString();
        await simpleNotificationService.unregisterToken(currentUserId);

        // Clear any stored notification data
        await AsyncStorage.removeItem('pushTokenRegistered');
        await AsyncStorage.removeItem('registeredClientId');

        console.log('✅ Push token unregistered and notification data cleared');
      } catch (notificationError) {
        console.error('⚠️ Error unregistering push token:', notificationError);
        // Continue with logout even if notification cleanup fails
      }
      
      // Unregister push tokens before clearing storage
      try {
        console.log('🔔 Clearing notification tokens...');
        // Clear notification-related storage items
        await AsyncStorage.removeItem('pushTokenRegistered');
        await AsyncStorage.removeItem('registeredClientId');
        await AsyncStorage.removeItem('pushToken');
        console.log('✅ Notification tokens cleared successfully');
      } catch (tokenError) {
        console.error('⚠️ Error clearing notification tokens:', tokenError);
        // Continue with logout even if token cleanup fails
      }
      
      // ENHANCED: Clear ALL possible storage keys
      console.log('🧹 Clearing all authentication data...');
      
      // Get all keys first
      const allKeys = await AsyncStorage.getAllKeys();
      console.log('📋 Found storage keys:', allKeys);
      
      // Remove specific auth keys instead of clearing everything
      const keysToRemove = [
        'user', 'userType', 'admin', 'staff', 'client',
        'pushToken', 'pushTokenRegistered', 'pushTokenRegistrationTime',
        'notificationSetupChecked', 'notificationSetupResult', 
        'notificationSetupTimestamp', 'local_notifications',
        'authToken', 'sessionId', 'lastLoginTime', 'clientId',
        'isAuthenticated', 'loginTimestamp', 'deviceId', 'token', 'refreshToken',
        'registeredClientId', 'auth_token',
        // Add any other keys your app might use
      ];
      
      // Remove keys with error handling
      await Promise.all(keysToRemove.map(key => 
        AsyncStorage.removeItem(key).catch(err => 
          console.warn(`⚠️ Failed to remove ${key}:`, err)
        )
      ));
      
      await clearAuthToken();
      console.log('✅ All storage data cleared');
      
      // Reset all auth state
      setIsAuthenticated(false);
      setUser(null);
      setClientId(null);
      
      // PRODUCTION FIX: Add small delay to ensure state is updated
      await new Promise(resolve => setTimeout(resolve, 100));
      
      console.log('✅ Enhanced logout completed - all data cleared');
    } catch (error) {
      console.error('❌ Enhanced logout error:', error);
      
      // CRITICAL: Always reset auth state even if storage operations fail
      setIsAuthenticated(false);
      setUser(null);
      setClientId(null);
    }
  };

  // Check authentication status on mount
  useEffect(() => {
    checkAuthStatus();
  }, []);

  // When the API rejects the saved token (password changed, account removed),
  // forget it and sign out so the user lands on the login screen
  useEffect(() => {
    setUnauthorizedHandler(() => {
      clearAuthToken()
        .catch(() => {})
        .finally(() => {
          logout();
        });
    });
    return () => setUnauthorizedHandler(null);
  }, []);

  // Listen for app state changes (when app comes back from background)
  useEffect(() => {
    const handleAppStateChange = (nextAppState: AppStateStatus) => {
      if (nextAppState === 'active') {
        checkAuthStatus();
      }
    };

    const subscription = AppState.addEventListener('change', handleAppStateChange);
    return () => subscription.remove();
  }, []);

  // Set up periodic auth status checks (less aggressive)
  useEffect(() => {
    const checkAuthInterval = setInterval(checkAuthStatus, 30000); // Check every 30 seconds
    return () => clearInterval(checkAuthInterval);
  }, []);

  const fetchFreshUserData = async (userEmail: string, userType: string) => {
    try {
      console.log('🌐 Fetching fresh user data from server...');
      console.log('   Email:', userEmail);
      console.log('   UserType:', userType);

      // Determine the correct endpoint based on userType
      const endpoint = userType === 'customer'
        ? `${domain}/api/customer/me`
        : userType === 'vendor'
        ? `${domain}/api/vendor/me`
        : userType === 'staff'
        ? `${domain}/api/staff?email=${userEmail}`
        : `${domain}/api/${userType}?email=${userEmail}`;

      console.log('   URL:', endpoint);

      const response = await apiClient.get(endpoint);
      console.log('📦 Fresh data response status:', response.status);

      if (response.status === 200) {
        const responseData = response.data as any;
        const freshUserData = responseData?.data;
        console.log('✅ Fresh user data received:', {
          _id: freshUserData?._id,
          email: freshUserData?.email,
          clients: freshUserData?.clients,
          clientsLength: freshUserData?.clients?.length || 0
        });
        return freshUserData;
      }
      return null;
    } catch (error) {
      console.error('❌ Failed to fetch fresh user data:', error);
      return null;
    }
  };

  const forceRefresh = async () => {
    console.log('🔄 Force refresh triggered - fetching fresh data from server...');
    
    try {
      // Get current user data from storage
      const userDetails = await AsyncStorage.getItem("user");
      if (!userDetails) {
        console.log('❌ No user data in storage to refresh');
        return;
      }

      const currentUser = JSON.parse(userDetails);
      if (!currentUser.email) {
        console.log('❌ No email found in current user data');
        return;
      }

      // Determine user type
      const userType = currentUser.role ? 'staff' : (currentUser.userType || 'clients');
      
      // Fetch fresh data from server
      const freshUserData = await fetchFreshUserData(currentUser.email, userType);
      
      if (freshUserData) {
        // Merge fresh data with existing data, preserving important fields
        const updatedUserData = {
          ...currentUser,
          ...freshUserData,
          userType: userType // Ensure userType is preserved
        };

        console.log('💾 Updating storage with fresh data...');
        console.log('   Old clients:', currentUser.clients);
        console.log('   New clients:', freshUserData.clients);

        // Update AsyncStorage with fresh data
        await AsyncStorage.setItem('user', JSON.stringify(updatedUserData));
        
        // Update auth state by calling checkAuthStatus
        await checkAuthStatus();
        
        console.log('✅ Force refresh completed with fresh server data');
      } else {
        console.log('⚠️ Could not fetch fresh data, falling back to local refresh');
        await checkAuthStatus();
      }
    } catch (error) {
      console.error('❌ Error during force refresh:', error);
      // Fallback to local refresh
      await checkAuthStatus();
    }
  };

  const value: AuthContextType = {
    isAuthenticated,
    isLoading,
    user,
    clientId,
    checkAuthStatus,
    logout,
    forceRefresh,
  };

  return (
    <AuthContext.Provider value={value}>
      {children}
    </AuthContext.Provider>
  );
};
