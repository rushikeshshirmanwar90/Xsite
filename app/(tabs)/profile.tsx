import { useAuth } from '@/contexts/AuthContext';
import { ORDERS } from '@/constants/orderRoutes';
import { InlineSkeleton } from '@/components/common/InlineSkeleton';
import { getClientId } from '@/functions/clientId';
import { fetchMyPartnerships } from '@/functions/partnership';
import { getProjectData } from '@/functions/project';
import { getMyPartnerId } from '@/hooks/useProjectPartnership';
import { useUser, isStaff } from '@/hooks/useUser';
import { domain } from '@/lib/domain';
import { Ionicons } from '@expo/vector-icons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import apiClient from '@/utils/axiosConfig';
import { useFocusEffect, useRouter } from 'expo-router';
import React, { useEffect, useState, useRef } from 'react';
import QRCode from 'react-native-qrcode-svg';
import * as Sharing from 'expo-sharing';
import * as FileSystem from 'expo-file-system';
import ViewShot, { ViewShotRef } from 'react-native-view-shot';
import {
    Alert,
    Linking,
    Modal,
    RefreshControl,
    ScrollView,
    StatusBar,
    StyleSheet,
    Text,
    TouchableOpacity,
    View
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import ReportGenerator from '@/components/profile/ReportGenerator';
import { Colors, themed } from '@/constants/theme';
import { useTabBarSpace } from '@/components/tabBarMetrics';
import { SUPPORT_EMAIL, SUPPORT_PHONE } from '@/constants/support';
import Constants from 'expo-constants';

interface UserData {
    name?: string;
    email?: string;
    clientId?: string;
    phone?: string;
    company?: string;
}

interface ClientData {
    _id?: string;
    name?: string;
    email?: string;
    phone?: string;
    address?: string;
    city?: string;
    state?: string;
    country?: string;
    companyName?: string;
    gstNumber?: string;
    license?: number;
    licenseExpiryDate?: string;
    isLicenseActive?: boolean;
}

interface ProjectStats {
    totalProjects: number;
    totalSpent: number;
}

const CompanyProfile: React.FC = () => {
    // Bottom padding so the last item scrolls clear of the floating tab bar
    const tabBarSpace = useTabBarSpace();
    const { logout } = useAuth();
    const { user, refreshUser } = useUser();
    const router = useRouter();
    const [userData, setUserData] = useState<UserData>({});
    const [clientData, setClientData] = useState<ClientData>({});
    const [stats, setStats] = useState<ProjectStats>({
        totalProjects: 0,
        totalSpent: 0,
    });
    const [loading, setLoading] = useState(true);
    const [loadingClient, setLoadingClient] = useState(true);
    const [refreshing, setRefreshing] = useState(false);
    const [showReportGenerator, setShowReportGenerator] = useState(false);
    const [showQRCode, setShowQRCode] = useState(false);
    const [isSharing, setIsSharing] = useState(false);

    // Refs for capturing QR code views
    const embeddedQRRef = useRef<ViewShotRef | null>(null);
    const modalQRRef = useRef<ViewShotRef | null>(null);

    // Check if current user is staff
    const isCurrentUserStaff = isStaff(user);

    // Admins always get Partnerships; staff only once they're a partner somewhere
    const [isPartnerSomewhere, setIsPartnerSomewhere] = useState(false);
    useEffect(() => {
        if (!isCurrentUserStaff) return;
        let cancelled = false;
        (async () => {
            try {
                const partnerId = await getMyPartnerId();
                const mine = partnerId ? await fetchMyPartnerships(partnerId) : [];
                if (!cancelled) setIsPartnerSomewhere(mine.length > 0);
            } catch {
                // No row is the safe fallback
            }
        })();
        return () => {
            cancelled = true;
        };
    }, [isCurrentUserStaff]);
    const showPartnerships = !isCurrentUserStaff || isPartnerSomewhere;

    // Force refresh data every time the screen is focused (after login/logout)
    useFocusEffect(
        React.useCallback(() => {
            console.log('🔄 Profile page focused - refreshing all data...');
            
            // Clear local state first to ensure fresh data
            setUserData({});
            setClientData({});
            setStats({
                totalProjects: 0,
                totalSpent: 0,
            });
            setLoading(true);
            setLoadingClient(true);
            
            // For staff users, refresh user data first to get latest assignedProjects
            const initializeData = async () => {
                if (user && 'role' in user) {
                    console.log('🔄 Staff user detected - refreshing user data to get latest assignedProjects');
                    try {
                        await refreshUser();
                        console.log('✅ User data refreshed successfully');
                    } catch (error) {
                        console.error('❌ Failed to refresh user data:', error);
                    }
                }
                
                // Then fetch other data
                fetchUserData();
                fetchStats();
            };
            
            initializeData();
        }, [])
    );

    const fetchUserData = async () => {
        try {
            const userDetailsString = await AsyncStorage.getItem("user");
            console.log('🔍 Profile page - raw user data:', userDetailsString);
            
            if (userDetailsString) {
                const data = JSON.parse(userDetailsString);
                console.log('🔍 Profile page - parsed data keys:', Object.keys(data || {}));
                console.log('🔍 Profile page - full user data:', JSON.stringify(data, null, 2));
                
                // ✅ ENHANCED: More robust clientId detection with better fallbacks
                let clientId: string = '';
                
                console.log('🔍 Checking clientId sources:');
                console.log('  - data.clientId:', data.clientId);
                console.log('  - data._id:', data._id);
                console.log('  - data.role:', data.role);
                console.log('  - data.clients:', data.clients);
                console.log('  - data.userType:', data.userType);
                
                // Method 1: Direct clientId field (most common for admin users)
                if (data.clientId && typeof data.clientId === 'string' && data.clientId.trim() !== '' && data.clientId !== 'null' && data.clientId !== 'undefined') {
                    clientId = data.clientId;
                    console.log('✅ Using direct clientId:', clientId);
                }
                // Handle ObjectId objects in clientId field
                else if (data.clientId && typeof data.clientId === 'object' && data.clientId !== null) {
                    clientId = String(data.clientId);
                    console.log('✅ Using direct clientId (converted from object):', clientId);
                }
                // Method 2: For staff users with clients array
                else if (data.clients && Array.isArray(data.clients) && data.clients.length > 0) {
                    const firstClient = data.clients[0];
                    const rawClientId = firstClient.clientId || firstClient._id || '';
                    clientId = typeof rawClientId === 'string' ? rawClientId : String(rawClientId);
                    console.log('✅ Using clientId from clients array:', clientId);
                }
                // Method 3: For admin/client users, their _id IS the clientId
                else if (data._id && (!data.role || data.role === 'admin' || data.userType === 'clients')) {
                    clientId = typeof data._id === 'string' ? data._id : String(data._id);
                    console.log('✅ Using _id as clientId for admin/client user:', clientId);
                }
                // Method 4: Try getClientId function as fallback
                else {
                    console.log('⚠️ No clientId found in user data, trying getClientId function...');
                    try {
                        const fallbackClientId = await getClientId();
                        if (fallbackClientId && fallbackClientId.trim() !== '' && fallbackClientId !== 'null' && fallbackClientId !== 'undefined') {
                            clientId = fallbackClientId;
                            console.log('✅ Using fallback clientId from getClientId():', clientId);
                        }
                    } catch (error) {
                        console.error('❌ getClientId function failed:', error);
                    }
                }
                
                // Final validation
                if (!clientId || clientId.trim() === '' || clientId === 'null' || clientId === 'undefined') {
                    console.warn('⚠️ Final clientId validation failed, setting empty');
                    clientId = '';
                }
                
                console.log('🎯 Final clientId determined:', clientId);
                console.log('🎯 ClientId type:', typeof clientId);
                console.log('🎯 ClientId length:', clientId?.length);
                console.log('🎯 ClientId is valid?', !!(clientId && clientId.trim() !== ''));

                // Build full name from firstName and lastName
                let fullName = 'User';
                if (data.firstName && data.lastName) {
                    fullName = `${data.firstName} ${data.lastName}`;
                } else if (data.firstName) {
                    fullName = data.firstName;
                } else if (data.lastName) {
                    fullName = data.lastName;
                } else if (data.name) {
                    fullName = data.name;
                } else if (data.username) {
                    fullName = data.username;
                }

                const userData = {
                    name: fullName,
                    email: data.email || '',
                    clientId: clientId,
                    phone: data.phone || data.phoneNumber || '',
                    company: data.company || data.companyName || '', // Don't set fallback here
                };
                
                console.log('🎯 Setting userData:', userData);
                setUserData(userData);

                // Fetch client details if clientId exists and is valid
                if (clientId && clientId.trim() !== '') {
                    console.log('🔍 Valid clientId found, fetching client data...');
                    await fetchClientData(clientId);
                } else {
                    console.warn('⚠️ No valid clientId found - skipping client data fetch');
                    console.warn('⚠️ User data structure:', {
                        hasClientId: !!data.clientId,
                        hasClients: !!(data.clients && data.clients.length > 0),
                        hasId: !!data._id,
                        role: data.role,
                        userType: data.userType
                    });
                    setLoadingClient(false);
                }
            } else {
                console.warn('⚠️ No user data found in AsyncStorage');
                setLoadingClient(false);
            }
        } catch (error) {
            console.error('❌ Error fetching user data:', error);
            setLoadingClient(false);
        }
    };

    const fetchClientData = async (clientId: string) => {
        try {
            setLoadingClient(true);
            console.log('🔍 Fetching client data for ID:', clientId);
            
            // Add skipCache parameter to force fresh data from database
            const response = await apiClient.get(`/api/clients?id=${clientId}&skipCache=true`, {
                headers: {
                    'Cache-Control': 'no-cache',
                    'Pragma': 'no-cache'
                }
            });

            console.log('🔍 Client API response status:', response.status);
            console.log('🔍 Client API response data:', JSON.stringify(response.data, null, 2));
            const responseData = response.data as any;
            
            // ✅ ENHANCED: Handle the correct API response format with better validation
            if (responseData && responseData.success === true && responseData.data) {
                const client = responseData.data;
                console.log('✅ Client data found:', client);
                console.log('✅ Client license value:', client.license);
                console.log('✅ Client license type:', typeof client.license);
                console.log('✅ Client isLicenseActive:', client.isLicenseActive);
                console.log('✅ Client licenseExpiryDate:', client.licenseExpiryDate);
                
                // ✅ CRITICAL FIX: Handle license field properly
                // The license field might be missing from cached data, so we need to handle it carefully
                let licenseValue = null;
                
                if (client.license !== undefined && client.license !== null) {
                    // License field exists - use it
                    licenseValue = client.license;
                    console.log('✅ License field found in response:', licenseValue);
                } else if (client.isLicenseActive === true && !client.license) {
                    // Edge case: isLicenseActive is true but license is missing (old cached data)
                    console.warn('⚠️ License field missing but isLicenseActive is true - possible cache issue');
                    console.warn('⚠️ Setting license to null to trigger "No License Data" message');
                    licenseValue = null;
                } else {
                    // No license data at all
                    console.warn('⚠️ No license field in response');
                    licenseValue = null;
                }
                
                // ✅ ENHANCED: Better field mapping with fallbacks
                const clientDataToSet = {
                    _id: client._id,
                    name: client.name || client.companyName,
                    email: client.email,
                    phone: client.phoneNumber || client.phone, // Handle both field names
                    address: client.address,
                    city: client.city,
                    state: client.state,
                    country: client.country,
                    companyName: client.name || client.companyName, // Use name as primary, companyName as fallback
                    gstNumber: client.gstNumber,
                    license: licenseValue, // Use the properly handled license value
                    licenseExpiryDate: client.licenseExpiryDate,
                    isLicenseActive: client.isLicenseActive !== undefined ? client.isLicenseActive : false,
                };
                
                console.log('✅ Setting client data:', clientDataToSet);
                console.log('✅ Final license value being set:', clientDataToSet.license);
                setClientData(clientDataToSet);
                console.log('✅ Client data set successfully');
            } else {
                console.warn('⚠️ No client data found in API response or API failed');
                console.warn('⚠️ Response structure:', responseData);
                console.warn('⚠️ Success field:', responseData?.success);
                console.warn('⚠️ Data field:', responseData?.data);
                
                // Set empty client data to show "No data" message
                setClientData({});
            }
        } catch (error: any) {
            console.error('❌ Error fetching client data:', error);
            console.error('❌ Error response:', error.response?.data);
            console.error('❌ Error status:', error.response?.status);
            console.error('❌ Error message:', error.message);
            
            // Set empty client data on error
            setClientData({});
            
            // Handle specific error cases
            if (error.response?.status === 404) {
                console.warn('⚠️ Client not found (404) - this might be normal for staff users');
            } else if (error.response?.status === 400) {
                console.warn('⚠️ Bad request (400) - invalid clientId format');
            } else if (!error.response) {
                console.warn('⚠️ Network error - server might be unreachable');
            }
        } finally {
            setLoadingClient(false);
        }
    };

    const fetchStats = async () => {
        try {
            // ✅ ENHANCED: Use userData.clientId first, then fallback to getClientId()
            let clientId = userData.clientId;
            if (!clientId || clientId.trim() === '') {
                const fallbackClientId = await getClientId();
                clientId = fallbackClientId || undefined;
            }
            
            console.log('🔍 Profile stats - clientId sources:');
            console.log('  - userData.clientId:', userData.clientId);
            console.log('  - getClientId() result:', clientId);
            console.log('  - Final clientId for stats:', clientId);
            
            if (!clientId || clientId.trim() === '') {
                console.warn('⚠️ No clientId found for stats, cannot fetch project data');
                setStats({
                    totalProjects: 0,
                    totalSpent: 0,
                });
                return;
            }

            console.log('📊 Fetching project data for stats calculation...');
            
            // Check if user is staff and pass staffId for filtering
            const isCurrentUserStaff = isStaff(user);
            
            console.log('🔍 Profile stats - user info:', {
                clientId,
                isStaff: isCurrentUserStaff,
                userId: user?._id,
                userRole: user && 'role' in user ? user.role : 'N/A'
            });
            
            // ✅ ENHANCED: Better project data fetching for different user types
            let projectsArray = [];
            if (isCurrentUserStaff && user) {
                console.log('👤 Staff user - fetching staff-specific project data for stats');
                
                try {
                    // Fetch staff data with populated assignedProjects from ALL clients
                    const response = await apiClient.get(`/api/users/staff?id=${user._id}&getAllProjects=true`);
                    const responseData = response.data as any;
                    
                    console.log('📥 Staff API response for stats:', {
                        status: response.status,
                        success: responseData.success,
                        hasData: !!responseData.data,
                        assignedProjectsCount: responseData.data?.assignedProjects?.length || 0
                    });
                    
                    if (responseData.success && responseData.data) {
                        const staffData = responseData.data;
                        
                        // Extract populated project data from assignedProjects
                        if (staffData.assignedProjects && Array.isArray(staffData.assignedProjects) && staffData.assignedProjects.length > 0) {
                            projectsArray = staffData.assignedProjects
                                .map((assignment: any) => {
                                    const projectData = assignment.projectData || assignment.projectId;
                                    if (projectData && projectData._id) {
                                        // Add client information to the project data for consistency
                                        return {
                                            ...projectData,
                                            clientName: assignment.clientName || 'Unknown Client',
                                            clientId: assignment.clientId
                                        };
                                    }
                                    return null;
                                })
                                .filter((project: any) => project !== null); // Filter out null/invalid projects
                            
                            console.log('📊 Staff projects for stats:', projectsArray.length, 'projects');
                        } else {
                            console.log('⚠️ Staff has no assigned projects for stats');
                            projectsArray = [];
                        }
                    } else {
                        console.log('❌ Failed to fetch staff data for stats');
                        projectsArray = [];
                    }
                } catch (staffError: any) {
                    console.error('❌ Error fetching staff data for stats:', staffError);
                    console.error('❌ Staff API error response:', staffError.response?.data);
                    projectsArray = [];
                }
            } else {
                console.log('👤 Non-staff user - fetching all client projects for stats');
                
                try {
                    // For non-staff users, get all client projects
                    const projectData = await getProjectData(clientId);
                    console.log('📊 Raw project data response:', {
                        type: typeof projectData,
                        isArray: Array.isArray(projectData),
                        length: Array.isArray(projectData) ? projectData.length : 'N/A'
                    });
                    
                    // Handle response format
                    if (Array.isArray(projectData)) {
                        projectsArray = projectData;
                    } else if (projectData && typeof projectData === 'object' && projectData.data && Array.isArray(projectData.data)) {
                        projectsArray = projectData.data;
                    } else {
                        console.warn('⚠️ Unexpected project data format:', projectData);
                        projectsArray = [];
                    }
                } catch (projectError: any) {
                    console.error('❌ Error fetching project data for stats:', projectError);
                    projectsArray = [];
                }
            }
            
            console.log('📊 Final projects array for stats:', {
                count: projectsArray.length,
                firstProject: projectsArray[0] ? {
                    name: projectsArray[0].name,
                    spent: projectsArray[0].spent,
                    hasSpentField: 'spent' in projectsArray[0]
                } : 'No projects'
            });

            // ✅ ENHANCED: Calculate stats with better error handling
            let totalSpent = 0;
            let validProjectsCount = 0;

            projectsArray.forEach((project: any, index: number) => {
                const projectName = project.name || project.title || `Project ${index + 1}`;
                console.log(`📊 Processing project ${index + 1}: ${projectName}`);
                
                // ✅ ENHANCED: Better spent calculation with validation
                let projectSpent = 0;
                if (project.spent !== undefined && project.spent !== null) {
                    projectSpent = Number(project.spent) || 0;
                    console.log(`  - Project spent field: ₹${projectSpent}`);
                } else {
                    console.log(`  - Project has no spent field`);
                }
                
                // Add to total
                totalSpent += projectSpent;
                validProjectsCount++;
                
                // Debug: Also show material counts for reference
                const availableMaterials = project.MaterialAvailable || [];
                const usedMaterials = project.MaterialUsed || [];
                console.log(`  - Materials: ${availableMaterials.length} available, ${usedMaterials.length} used`);
            });

            console.log('📊 Final stats calculated:');
            console.log(`  - Total Projects: ${validProjectsCount}`);
            console.log(`  - Total Spent: ₹${totalSpent} (sum of project.spent fields)`);

            setStats({
                totalProjects: validProjectsCount,
                totalSpent,
            });
        } catch (error: any) {
            console.error('❌ Error fetching stats:', error);
            console.error('❌ Stats error details:', {
                message: error.message,
                response: error.response?.data,
                status: error.response?.status
            });
            
            // Set empty stats on error
            setStats({
                totalProjects: 0,
                totalSpent: 0,
            });
        } finally {
            setLoading(false);
        }
    };

    const handleLogout = async () => {
        Alert.alert(
            'Logout',
            'Are you sure you want to logout?',
            [
                { text: 'Cancel', style: 'cancel' },
                {
                    text: 'Logout',
                    style: 'destructive',
                    onPress: async () => {
                        try {
                            await logout();
                        } catch (error) {
                            console.error('Logout error:', error);
                        }
                    }
                }
            ]
        );
    };

    const getInitials = (name: string) => {
        return name
            .split(' ')
            .map(word => word[0])
            .join('')
            .toUpperCase()
            .slice(0, 2);
    };

    const formatCurrency = (amount: number) => {
        return `₹${amount.toLocaleString('en-IN')}`;
    };

    // Check if current user should have access based on license
    const checkLicenseAccess = () => {
        if (isCurrentUserStaff) {
            // Staff users' access depends on their assigned clients' licenses
            // For now, we'll allow access but could implement more complex logic
            return { hasAccess: true, message: '' };
        }

        // For admin/client users, check their client's license
        // License value meanings:
        // -1 = Lifetime access (always active)
        // 0 = Expired (no access)
        // >0 = Active with N days remaining
        
        if (clientData.license === -1) {
            return { hasAccess: true, message: '' }; // Lifetime access
        }

        if (clientData.license === 0) {
            return { 
                hasAccess: false, 
                message: 'Your license has expired. Please contact support to renew your subscription.' 
            };
        }

        if (typeof clientData.license === 'number' && clientData.license > 0) {
            return { hasAccess: true, message: '' }; // Active license with days remaining
        }

        // Fallback for undefined/null license data
        if (clientData.license === null || clientData.license === undefined) {
            return { 
                hasAccess: false, 
                message: 'License information not available. Please contact support.' 
            };
        }

        return { hasAccess: true, message: '' }; // Default fallback
    };

    // Get license access status
    const licenseAccess = checkLicenseAccess();

    const getLicenseStatus = () => {
        // Handle null, undefined, or missing license data
        if (clientData.license === null || clientData.license === undefined) {
            return {
                status: 'No License Data',
                color: Colors.textTertiary,
                bgColor: Colors.background,
                icon: 'alert-circle-outline'
            };
        }

        // Lifetime access (-1) - Enhanced styling
        if (clientData.license === -1) {
            return {
                status: '♾️ Lifetime',
                color: Colors.successText,
                bgColor: Colors.successLight,
                icon: 'infinite-outline'
            };
        }

        // Expired (0)
        if (clientData.license === 0) {
            return {
                status: 'License Expired',
                color: Colors.errorText,
                bgColor: Colors.errorLight,
                icon: 'close-circle-outline'
            };
        }

        // Active with days remaining (>0)
        if (typeof clientData.license === 'number' && clientData.license > 0) {
            const daysText = clientData.license === 1 ? 'day' : 'days';
            const isExpiringSoon = clientData.license <= 7;
            
            return {
                status: `${clientData.license} ${daysText} left`,
                color: isExpiringSoon ? Colors.warningText : Colors.primaryText,
                bgColor: isExpiringSoon ? Colors.warningBorder : Colors.primaryLight,
                icon: isExpiringSoon ? 'warning-outline' : 'time-outline'
            };
        }

        // Fallback for unexpected values
        return {
            status: 'Unknown Status',
            color: Colors.textTertiary,
            bgColor: Colors.background,
            icon: 'help-circle-outline'
        };
    };

    // Check if current user should have access based on license
    const onRefresh = async () => {
        console.log('🔄 Manual refresh triggered...');
        setRefreshing(true);
        
        // Clear all local state
        setUserData({});
        setClientData({});
        setStats({
            totalProjects: 0,
            totalSpent: 0,
        });
        
        // Refetch everything
        await Promise.all([
            fetchUserData(),
            fetchStats()
        ]);
        
        setRefreshing(false);
        console.log('✅ Manual refresh completed');
    };

    const clearStorageDebug = async () => {
        Alert.alert(
            'Clear Storage',
            'This will clear all stored data. Are you sure?',
            [
                { text: 'Cancel', style: 'cancel' },
                {
                    text: 'Clear',
                    style: 'destructive',
                    onPress: async () => {
                        console.log('🧹 Manual storage clear...');
                        await AsyncStorage.clear();
                        console.log('✅ Storage cleared manually');
                        onRefresh(); // Refresh the page
                    }
                }
            ]
        );
    };

    const shareQRCode = async (viewShotRef: React.RefObject<ViewShotRef | null>) => {
        if (!viewShotRef.current || !user) {
            Alert.alert('Error', 'QR code not ready for sharing. Please try again.');
            return;
        }

        setIsSharing(true);
        try {
            console.log('📱 Starting QR code sharing process...');
            
            // Check if sharing is available
            const isAvailable = await Sharing.isAvailableAsync();
            if (!isAvailable) {
                Alert.alert(
                    'Sharing Not Available',
                    'Sharing is not available on this device. Please take a screenshot instead.',
                    [{ text: 'OK' }]
                );
                return;
            }

            // Capture the QR code view as image
            console.log('📸 Capturing QR code view...');
            const uri = await (viewShotRef.current as any)?.capture({
                format: 'png',
                quality: 1.0,
            });

            if (!uri) {
                throw new Error('Failed to capture QR code image');
            }

            console.log('✅ QR code captured:', uri);

            // Share the QR code image directly
            console.log('🚀 Sharing QR code...');
            await Sharing.shareAsync(uri, {
                mimeType: 'image/png',
                dialogTitle: 'Share Staff QR Code',
                UTI: 'public.png',
            });

            console.log('✅ QR code shared successfully');

        } catch (error) {
            console.error('❌ Error sharing QR code:', error);
            Alert.alert(
                'Sharing Failed',
                'Could not share QR code. Please try taking a screenshot instead.',
                [{ text: 'OK' }]
            );
        } finally {
            setIsSharing(false);
        }
    };

    const testClientFetch = async () => {
        const clientId = await getClientId();
        Alert.alert(
            'Debug Client Fetch',
            `Client ID: ${clientId}\n\nCheck console for detailed logs.`,
            [
                { text: 'OK' },
                {
                    text: 'Retry Fetch',
                    onPress: () => {
                        if (clientId) {
                            fetchClientData(clientId);
                        }
                    }
                }
            ]
        );
    };





    // Opens the phone or mail app for support; the button stays hidden until a contact is set in constants/support.ts
    const hasSupportContact = !!(SUPPORT_PHONE || SUPPORT_EMAIL);
    const contactSupport = async () => {
        const url = SUPPORT_PHONE ? `tel:${SUPPORT_PHONE}` : `mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent('License renewal')}`;
        try {
            await Linking.openURL(url);
        } catch {
            Alert.alert('Contact Support', SUPPORT_PHONE || SUPPORT_EMAIL);
        }
    };
    const appVersion = Constants.expoConfig?.version || '1.0.0';

    return (
        <SafeAreaView style={styles.container}>
            <StatusBar barStyle="dark-content" backgroundColor={Colors.surface} />

            <ScrollView 
                showsVerticalScrollIndicator={false}
                contentContainerStyle={{ paddingBottom: tabBarSpace }}
                refreshControl={
                    <RefreshControl
                        refreshing={refreshing}
                        onRefresh={onRefresh}
                        colors={[Colors.primary]}
                        tintColor={Colors.primaryText}
                    />
                }
            >
                {/* License Expiry Warning - Show at top if license is expired or expiring soon */}
                {!isCurrentUserStaff && !licenseAccess.hasAccess && (
                    <View style={styles.expiredLicenseWarning}>
                        <View style={styles.expiredLicenseHeader}>
                            <Ionicons name="warning" size={24} color={Colors.errorText} />
                            <Text style={styles.expiredLicenseTitle}>License Expired</Text>
                        </View>
                        <Text style={styles.expiredLicenseMessage}>
                            {licenseAccess.message}
                        </Text>
                        {hasSupportContact && (
                            <TouchableOpacity
                                style={styles.contactSupportButton}
                                onPress={contactSupport}
                                accessibilityRole="button"
                                accessibilityHint={SUPPORT_PHONE ? 'Calls support' : 'Opens an email to support'}
                            >
                                <Ionicons name={SUPPORT_PHONE ? 'call' : 'mail'} size={16} color={Colors.onPrimary} />
                                <Text style={styles.contactSupportText}>Contact Support</Text>
                            </TouchableOpacity>
                        )}
                    </View>
                )}

                {/* License Expiring Soon Warning */}
                {!isCurrentUserStaff && licenseAccess.hasAccess && typeof clientData.license === 'number' && clientData.license > 0 && clientData.license <= 7 && (
                    <View style={styles.expiringSoonWarning}>
                        <View style={styles.expiringSoonHeader}>
                            <Ionicons name="time" size={20} color={Colors.warningText} />
                            <Text style={styles.expiringSoonTitle}>License Expiring Soon</Text>
                        </View>
                        <Text style={styles.expiringSoonMessage}>
                            Your license expires in {clientData.license} {clientData.license === 1 ? 'day' : 'days'}. 
                            Please renew to avoid service interruption.
                        </Text>
                    </View>
                )}
                {/* Profile Header */}
                <View style={styles.header}>
                    <View style={styles.avatarContainer}>
                        <View style={styles.avatar}>
                            <Text style={styles.avatarText}>
                                {getInitials(userData.name || 'User')}
                            </Text>
                        </View>
                    </View>
                    <Text style={styles.userName}>{userData.name || 'User'}</Text>
                    <Text style={styles.userEmail}>{userData.email || 'email@example.com'}</Text>
                    {!isCurrentUserStaff && (clientData.companyName || userData.company) && (
                        <View style={styles.companyBadge}>
                            <Ionicons name="business" size={14} color={Colors.primaryText} />
                            <Text style={styles.companyText}>{clientData.companyName || userData.company}</Text>
                        </View>
                    )}
                </View>

                {/* Stats Cards */}
                <View style={styles.statsContainer}>
                    <View style={styles.statsRow}>
                        {/* Only show Total Projects for non-staff users */}
                        {!isCurrentUserStaff && (
                            <View style={[styles.statCard, styles.statCardPrimary]}>
                                <View style={styles.statIconContainer}>
                                    <Ionicons name="folder-open" size={24} color={Colors.primaryText} />
                                </View>
                                {loading ? (
                                    <InlineSkeleton width={40} height={22} />
                                ) : (
                                    <Text style={styles.statValue}>{stats.totalProjects}</Text>
                                )}
                                <Text style={styles.statLabel}>Total Projects</Text>
                            </View>
                        )}

                        {/* Only show Total Spent for non-staff users */}
                        {!isCurrentUserStaff && (
                            <TouchableOpacity 
                                style={[styles.statCard, styles.statCardDanger]}
                                onPress={() => {
                                    console.log('📊 Navigating to dashboard from total spent card');
                                    router.push('/dashboard');
                                }}
                                activeOpacity={0.7}
                            >
                                <View style={styles.statIconContainer}>
                                    <Ionicons name="cash" size={24} color={Colors.errorText} />
                                </View>
                                {loading ? (
                                    <InlineSkeleton width={70} height={22} />
                                ) : (
                                    <Text style={styles.statValue}>{formatCurrency(stats.totalSpent)}</Text>
                                )}
                                <Text style={styles.statLabel}>Total Spent</Text>
                                <View style={styles.cardClickIndicator}>
                                    <Ionicons name="chevron-forward" size={16} color={Colors.errorText} />
                                </View>
                            </TouchableOpacity>
                        )}
                    </View>
                </View>


                {/* License Status Section - Only for non-staff users */}
                {!isCurrentUserStaff && (
                    <View style={styles.section}>
                        <Text style={styles.sectionTitle}>License Status</Text>
                        <View style={[styles.infoCard, styles.licenseCard]}>
                            {loadingClient ? (
                                <View style={styles.infoRow}>
                                    <InlineSkeleton width={40} height={40} radius={10} />
                                    <View style={styles.infoContent}>
                                        <InlineSkeleton width={80} height={11} />
                                        <View style={{ height: 6 }} />
                                        <InlineSkeleton width={140} height={14} />
                                    </View>
                                </View>
                            ) : (
                                <>
                                    <View style={styles.licenseHeader}>
                                        <View style={[styles.licenseIconContainer, { backgroundColor: getLicenseStatus().bgColor }]}>
                                            <Ionicons 
                                                name={getLicenseStatus().icon as any} 
                                                size={24} 
                                                color={getLicenseStatus().color} 
                                            />
                                        </View>
                                        <View style={styles.licenseContent}>
                                            <Text style={styles.licenseTitle}>License Status</Text>
                                            <Text style={[styles.licenseStatus, { color: getLicenseStatus().color }]}>
                                                {getLicenseStatus().status}
                                            </Text>
                                        </View>
                                    </View>

                                    {/* License Details */}
                                    {clientData.license !== undefined && clientData.license !== null && (
                                        <View style={styles.licenseDetails}>
                                            <View style={styles.licenseDetailRow}>
                                                <Text style={styles.licenseDetailLabel}>License Days:</Text>
                                                <Text style={[styles.licenseDetailValue, { 
                                                    color: clientData.license === -1 ? Colors.successText : 
                                                           clientData.license === 0 ? Colors.error : 
                                                           clientData.license <= 7 ? Colors.warning : Colors.primary 
                                                }]}>
                                                    {clientData.license === -1 ? 'Unlimited' : clientData.license}
                                                </Text>
                                            </View>

                                            {clientData.licenseExpiryDate && clientData.license > 0 && (
                                                <View style={styles.licenseDetailRow}>
                                                    <Text style={styles.licenseDetailLabel}>Expires On:</Text>
                                                    <Text style={styles.licenseDetailValue}>
                                                        {new Date(clientData.licenseExpiryDate).toLocaleDateString('en-IN', {
                                                            day: 'numeric',
                                                            month: 'short',
                                                            year: 'numeric'
                                                        })}
                                                    </Text>
                                                </View>
                                            )}

                                            <View style={styles.licenseDetailRow}>
                                                <Text style={styles.licenseDetailLabel}>Status:</Text>
                                                <Text style={[styles.licenseDetailValue, { 
                                                    color: clientData.license === -1 ? Colors.successText : 
                                                           clientData.license > 0 ? Colors.success : Colors.error
                                                }]}>
                                                    {clientData.license === -1 ? 'Active (Lifetime)' : 
                                                     clientData.license > 0 ? 'Active' : 'Inactive'}
                                                </Text>
                                            </View>
                                        </View>
                                    )}

                                    {/* License Warning/Info Messages */}
                                    {clientData.license === 0 && (
                                        <View style={styles.licenseWarning}>
                                            <Ionicons name="warning" size={16} color={Colors.errorText} />
                                            <Text style={styles.licenseWarningText}>
                                                Your license has expired. Please contact support to renew.
                                            </Text>
                                        </View>
                                    )}

                                    {typeof clientData.license === 'number' && clientData.license > 0 && clientData.license <= 7 && (
                                        <View style={styles.licenseWarning}>
                                            <Ionicons name="alert-circle" size={16} color={Colors.warningText} />
                                            <Text style={[styles.licenseWarningText, { color: Colors.warningText }]}>
                                                Your license expires soon. Consider renewing to avoid interruption.
                                            </Text>
                                        </View>
                                    )}

                                    {clientData.license === -1 && (
                                        <View style={[styles.licenseWarning, { backgroundColor: Colors.successLight, borderColor: Colors.success, borderWidth: 2 }]}>
                                            <Ionicons name="shield-checkmark" size={20} color={Colors.successText} />
                                            <View style={{ flex: 1 }}>
                                                <Text style={[styles.licenseWarningText, { color: Colors.successText, fontWeight: '700', fontSize: 14 }]}>
                                                    🎉 Lifetime Access Activated!
                                                </Text>
                                                <Text style={[styles.licenseWarningText, { color: Colors.successText, fontSize: 12, marginTop: 4 }]}>
                                                    You have unlimited access to all features forever. No expiration date!
                                                </Text>
                                            </View>
                                        </View>
                                    )}
                                </>
                            )}
                        </View>
                    </View>
                )}

                {/* QR Code Section - Priority for unassigned staff */}
                {isCurrentUserStaff && user && !userData.clientId && (
                    <View style={styles.section}>  
                        <View style={[styles.infoCard, styles.shareCard]}>
                            <View style={styles.shareHeader}>
                                <View style={styles.shareIconContainer}>
                                    <Ionicons name="qr-code-outline" size={24} color={Colors.primaryText} />
                                </View>
                                <View style={styles.shareContent}>
                                    <Text style={styles.shareTitle}>Get Connected</Text>
                                    <Text style={styles.shareSubtitle}>
                                        Share your QR code with admin to join their organization
                                    </Text>
                                </View>
                            </View>
                            
                            {/* QR Code displayed directly */}
                            <ViewShot ref={embeddedQRRef} options={{ format: 'png', quality: 1.0 }}>
                                <View style={styles.embeddedQrContainer}>
                                    <QRCode
                                        value={JSON.stringify({
                                            staffId: user._id,
                                            firstName: user.firstName || 'Staff',
                                            lastName: user.lastName || 'Member',
                                            email: user.email || '',
                                            phoneNumber: user.phoneNumber || ('phone' in user ? user.phone : '') || '',
                                            role: 'role' in user ? user.role : 'staff',
                                            timestamp: new Date().toISOString()
                                        })}
                                        size={150}
                                        color={Colors.textPrimary}
                                        backgroundColor={Colors.surface}
                                    />
                                    <View style={styles.qrCodeInfo}>
                                        <Text style={styles.qrCodeTitle}>Staff QR Code</Text>
                                        <Text style={styles.qrCodeSubtitle}>
                                            {`${user.firstName || ''} ${user.lastName || ''}`.trim() || 'Staff Member'}
                                        </Text>
                                        <Text style={styles.qrCodeId}>ID: {user._id}</Text>
                                    </View>
                                </View>
                            </ViewShot>
                            
                            <View style={styles.embeddedQrInfo}>
                                <Text style={styles.embeddedQrTitle}>Staff Assignment QR Code</Text>
                                <Text style={styles.embeddedQrId}>{user._id}</Text>
                                <Text style={styles.embeddedQrInstructions}>
                                    Ask your admin to scan this QR code to assign you to their client organization and projects.
                                </Text>
                            </View>

                            {/* Share Button */}
                            <TouchableOpacity
                                style={[styles.shareButton, isSharing && styles.shareButtonDisabled]}
                                onPress={() => shareQRCode(embeddedQRRef)}
                                activeOpacity={0.7}
                                disabled={isSharing}
                            >
                                <Ionicons 
                                    name={isSharing ? "hourglass-outline" : "share-outline"} 
                                    size={20} 
                                    color={Colors.onPrimary} 
                                />
                                <Text style={styles.shareButtonText}>
                                    {isSharing ? 'Sharing...' : 'Share QR Code'}
                                </Text>
                            </TouchableOpacity>
                        </View>
                    </View>
                )}

                {/* Client Details */}
                <View style={styles.section}>
                    <Text style={styles.sectionTitle}>
                        {isCurrentUserStaff ? 'Assigned Clients' : 'Client Information'}
                    </Text>
                    <View style={styles.infoCard}>
                        {loadingClient ? (
                            <View style={styles.infoRow}>
                                <View style={styles.infoIconContainer}>
                                    <Ionicons name="hourglass-outline" size={20} color={Colors.textSecondary} />
                                </View>
                                <View style={styles.infoContent}>
                                    <Text style={styles.infoLabel}>Loading</Text>
                                    <Text style={styles.infoValue}>Fetching client details...</Text>
                                </View>
                            </View>
                        ) : (
                            <>
                                {/* For Staff Users - Show all assigned clients */}
                                {isCurrentUserStaff ? (
                                    <>
                                        {user && 'clients' in user && user.clients && user.clients.length > 0 ? (
                                            <>
                                                <View style={styles.infoRow}>
                                                    <View style={styles.infoIconContainer}>
                                                        <Ionicons name="business-outline" size={20} color={Colors.successText} />
                                                    </View>
                                                    <View style={styles.infoContent}>
                                                        <Text style={styles.infoLabel}>
                                                            Assigned Clients ({user.clients.length})
                                                        </Text>
                                                        <Text style={[styles.infoValue, { color: Colors.successText, fontWeight: '700' }]}>
                                                            Multiple clients assigned
                                                        </Text>
                                                    </View>
                                                </View>
                                                
                                                {/* List all assigned clients */}
                                                {user.clients.map((client: any, index: number) => (
                                                    <View key={client.clientId || index} style={[styles.infoRow, { paddingLeft: 20 }]}>
                                                        <View style={styles.infoIconContainer}>
                                                            <Ionicons name="arrow-forward" size={16} color={Colors.textSecondary} />
                                                        </View>
                                                        <View style={styles.infoContent}>
                                                            <Text style={styles.infoLabel}>
                                                                Client {index + 1}
                                                                {client.assignedAt && (
                                                                    <Text style={{ fontSize: 11, color: Colors.textTertiary }}>
                                                                        {' '}• Assigned {new Date(client.assignedAt).toLocaleDateString()}
                                                                    </Text>
                                                                )}
                                                            </Text>
                                                            <Text style={styles.infoValue}>
                                                                {client.clientName || 'Unknown Client'}
                                                            </Text>
                                                            {client.clientId && (
                                                                <Text style={[styles.infoLabel, { fontSize: 11, marginTop: 2 }]}>
                                                                    ID: {client.clientId}
                                                                </Text>
                                                            )}
                                                        </View>
                                                    </View>
                                                ))}
                                            </>
                                        ) : (
                                            <View style={styles.infoRow}>
                                                <View style={styles.infoIconContainer}>
                                                    <Ionicons name="alert-circle-outline" size={20} color={Colors.warningText} />
                                                </View>
                                                <View style={styles.infoContent}>
                                                    <Text style={styles.infoLabel}>Assignment Status</Text>
                                                    <Text style={[styles.infoValue, { color: Colors.warningText }]}>
                                                        Not assigned to any client yet
                                                    </Text>
                                                </View>
                                            </View>
                                        )}
                                    </>
                                ) : (
                                    /* For Non-Staff Users - Show full client information */
                                    <>
                                        {clientData.companyName && (
                                            <View style={styles.infoRow}>
                                                <View style={styles.infoIconContainer}>
                                                    <Ionicons name="business-outline" size={20} color={Colors.textSecondary} />
                                                </View>
                                                <View style={styles.infoContent}>
                                                    <Text style={styles.infoLabel}>Company Name</Text>
                                                    <Text style={styles.infoValue}>{clientData.companyName}</Text>
                                                </View>
                                            </View>
                                        )}

                                        {clientData.email && (
                                            <View style={styles.infoRow}>
                                                <View style={styles.infoIconContainer}>
                                                    <Ionicons name="mail-outline" size={20} color={Colors.textSecondary} />
                                                </View>
                                                <View style={styles.infoContent}>
                                                    <Text style={styles.infoLabel}>Email</Text>
                                                    <Text style={styles.infoValue}>{clientData.email}</Text>
                                                </View>
                                            </View>
                                        )}

                                        {clientData.phone && (
                                            <View style={styles.infoRow}>
                                                <View style={styles.infoIconContainer}>
                                                    <Ionicons name="call-outline" size={20} color={Colors.textSecondary} />
                                                </View>
                                                <View style={styles.infoContent}>
                                                    <Text style={styles.infoLabel}>Phone</Text>
                                                    <Text style={styles.infoValue}>{clientData.phone}</Text>
                                                </View>
                                            </View>
                                        )}

                                        {clientData.gstNumber && (
                                            <View style={styles.infoRow}>
                                                <View style={styles.infoIconContainer}>
                                                    <Ionicons name="document-text-outline" size={20} color={Colors.textSecondary} />
                                                </View>
                                                <View style={styles.infoContent}>
                                                    <Text style={styles.infoLabel}>GST Number</Text>
                                                    <Text style={styles.infoValue}>{clientData.gstNumber}</Text>
                                                </View>
                                            </View>
                                        )}

                                        {clientData.address && (
                                            <View style={styles.infoRow}>
                                                <View style={styles.infoIconContainer}>
                                                    <Ionicons name="location-outline" size={20} color={Colors.textSecondary} />
                                                </View>
                                                <View style={styles.infoContent}>
                                                    <Text style={styles.infoLabel}>Address</Text>
                                                    <Text style={styles.infoValue}>
                                                        {clientData.address}
                                                        {clientData.city && `, ${clientData.city}`}
                                                        {clientData.state && `, ${clientData.state}`}
                                                        {clientData.country && `, ${clientData.country}`}
                                                    </Text>
                                                </View>
                                            </View>
                                        )}

                                        {!clientData.email && !clientData.phone && (
                                            <View style={styles.infoRow}>
                                                <View style={styles.infoIconContainer}>
                                                    <Ionicons name="alert-circle-outline" size={20} color={Colors.warningText} />
                                                </View>
                                                <View style={styles.infoContent}>
                                                    <Text style={styles.infoLabel}>No Data</Text>
                                                    <Text style={styles.infoValue}>Client information not available</Text>
                                                </View>
                                            </View>
                                        )}
                                    </>
                                )}
                            </>
                        )}
                    </View>
                </View>

                {/* Assigned Projects Section - Only for Staff */}
                {isCurrentUserStaff && (
                    <View style={styles.section}>
                        <Text style={styles.sectionTitle}>Assigned Projects</Text>
                        <View style={styles.infoCard}>
                            {user && 'assignedProjects' in user && user.assignedProjects && user.assignedProjects.length > 0 ? (
                                <>
                                    <View style={styles.infoRow}>
                                        <View style={styles.infoIconContainer}>
                                            <Ionicons name="folder-open-outline" size={20} color={Colors.primaryText} />
                                        </View>
                                        <View style={styles.infoContent}>
                                            <Text style={styles.infoLabel}>
                                                Total Projects ({user.assignedProjects.length})
                                            </Text>
                                            <Text style={[styles.infoValue, { color: Colors.primaryText, fontWeight: '700' }]}>
                                                Working on multiple projects
                                            </Text>
                                        </View>
                                    </View>
                                    
                                    {/* List all assigned projects */}
                                    {user.assignedProjects.map((project: any, index: number) => (
                                        <View key={project.projectId || index} style={[styles.infoRow, { paddingLeft: 20 }]}>
                                            <View style={styles.infoIconContainer}>
                                                <Ionicons 
                                                    name={project.status === 'active' ? 'play-circle' : 
                                                          project.status === 'completed' ? 'checkmark-circle' : 'pause-circle'} 
                                                    size={16} 
                                                    color={project.status === 'active' ? Colors.successText : 
                                                           project.status === 'completed' ? Colors.primary : Colors.warning} 
                                                />
                                            </View>
                                            <View style={styles.infoContent}>
                                                <Text style={styles.infoLabel}>
                                                    Project {index + 1}
                                                    {project.assignedAt && (
                                                        <Text style={{ fontSize: 11, color: Colors.textTertiary }}>
                                                            {' '}• Assigned {new Date(project.assignedAt).toLocaleDateString()}
                                                        </Text>
                                                    )}
                                                    <Text style={{ 
                                                        fontSize: 11, 
                                                        color: project.status === 'active' ? Colors.successText : 
                                                               project.status === 'completed' ? Colors.primary : Colors.warning,
                                                        fontWeight: '600',
                                                        marginLeft: 8
                                                    }}>
                                                        • {project.status?.toUpperCase() || 'ACTIVE'}
                                                    </Text>
                                                </Text>
                                                <Text style={styles.infoValue}>
                                                    {project.projectName || 'Unknown Project'}
                                                </Text>
                                                <Text style={[styles.infoLabel, { fontSize: 11, marginTop: 2 }]}>
                                                    Client: {project.clientName || 'Unknown Client'}
                                                </Text>
                                                {project.projectId && (
                                                    <Text style={[styles.infoLabel, { fontSize: 11, marginTop: 1 }]}>
                                                        ID: {project.projectId}
                                                    </Text>
                                                )}
                                            </View>
                                        </View>
                                    ))}
                                </>
                            ) : (
                                <View style={styles.infoRow}>
                                    <View style={styles.infoIconContainer}>
                                        <Ionicons name="folder-outline" size={20} color={Colors.textTertiary} />
                                    </View>
                                    <View style={styles.infoContent}>
                                        <Text style={styles.infoLabel}>Project Status</Text>
                                        <Text style={[styles.infoValue, { color: Colors.textTertiary }]}>
                                            No projects assigned yet
                                        </Text>
                                    </View>
                                </View>
                            )}
                        </View>
                    </View>
                )}

                {/* QR Code Section - Only for assigned staff */}
                {isCurrentUserStaff && user && userData.clientId && (
                    <View style={styles.section}>
                        <Text style={styles.sectionTitle}>📱 Share Your QR Code</Text>
                        
                        <View style={styles.infoCard}>
                            <TouchableOpacity
                                style={styles.qrCodeButton}
                                onPress={() => setShowQRCode(true)}
                                activeOpacity={0.7}
                            >
                                <View style={styles.qrCodeButtonLeft}>
                                    <View style={styles.qrCodeButtonIcon}>
                                        <Ionicons name="qr-code-outline" size={22} color={Colors.primaryText} />
                                    </View>
                                    <View style={styles.qrCodeButtonContent}>
                                        <Text style={styles.qrCodeButtonTitle}>View QR Code</Text>
                                        <Text style={styles.qrCodeButtonSubtitle}>
                                            Show your QR code for project management
                                        </Text>
                                    </View>
                                </View>
                                <View style={styles.qrCodeButtonBadge}>
                                    <Ionicons name="scan" size={16} color={Colors.primaryText} />
                                </View>
                            </TouchableOpacity>

                            {/* Share Button for assigned staff */}
                            <TouchableOpacity
                                style={[styles.shareButton, styles.shareButtonSecondary, isSharing && styles.shareButtonDisabled]}
                                onPress={() => {
                                    // First show the QR code modal, then allow sharing from there
                                    setShowQRCode(true);
                                }}
                                activeOpacity={0.7}
                                disabled={isSharing}
                            >
                                <Ionicons name="share-outline" size={18} color={Colors.primaryText} />
                                <Text style={styles.shareButtonSecondaryText}>Share QR Code</Text>
                            </TouchableOpacity>
                        </View>
                    </View>
                )}

                {/* Account Info */}
                <View style={styles.section}>
                    <Text style={styles.sectionTitle}>
                        {isCurrentUserStaff ? 'Staff Information' : 'Account Information'}
                    </Text>
                    <View style={styles.infoCard}>
                        <View style={styles.infoRow}>
                            <View style={styles.infoIconContainer}>
                                <Ionicons name="mail-outline" size={20} color={Colors.textSecondary} />
                            </View>
                            <View style={styles.infoContent}>
                                <Text style={styles.infoLabel}>Email</Text>
                                {loading ? (
                                    <InlineSkeleton width={160} height={15} />
                                ) : (
                                    <Text style={styles.infoValue}>{userData.email || 'Not provided'}</Text>
                                )}
                            </View>
                        </View>

                        {!loading && userData.phone && (
                            <View style={styles.infoRow}>
                                <View style={styles.infoIconContainer}>
                                    <Ionicons name="call-outline" size={20} color={Colors.textSecondary} />
                                </View>
                                <View style={styles.infoContent}>
                                    <Text style={styles.infoLabel}>Phone</Text>
                                    <Text style={styles.infoValue}>{userData.phone}</Text>
                                </View>
                            </View>
                        )}



                        {/* Show client ID for non-staff users */}
                        {!isCurrentUserStaff && !loading && userData.clientId && (
                            <View style={styles.infoRow}>
                                <View style={styles.infoIconContainer}>
                                    <Ionicons name="key-outline" size={20} color={Colors.textSecondary} />
                                </View>
                                <View style={styles.infoContent}>
                                    <Text style={styles.infoLabel}>Client ID</Text>
                                    <Text style={styles.infoValue}>{userData.clientId}</Text>
                                </View>
                            </View>
                        )}

                        {loading && (
                            <View style={styles.infoRow}>
                                <View style={styles.infoIconContainer}>
                                    <Ionicons name="hourglass-outline" size={20} color={Colors.textSecondary} />
                                </View>
                                <View style={styles.infoContent}>
                                    <Text style={styles.infoLabel}>Loading</Text>
                                    <Text style={styles.infoValue}>Please wait...</Text>
                                </View>
                            </View>
                        )}
                    </View>
                </View>



                {/* My Activities */}
                <View style={styles.section}>
                    <Text style={styles.sectionTitle}>My Activities</Text>
                    <TouchableOpacity
                        style={styles.activityButton}
                        onPress={async () => {
                            // Get user data to pass to activity page
                            const userDetailsString = await AsyncStorage.getItem("user");
                            if (userDetailsString) {
                                const userData = JSON.parse(userDetailsString);
                                router.push({
                                    pathname: '/my-activities',
                                    params: {
                                        user: JSON.stringify(userData)
                                    }
                                });
                            }
                        }}
                        activeOpacity={0.7}
                    >
                        <View style={styles.activityButtonLeft}>
                            <View style={styles.activityButtonIcon}>
                                <Ionicons name="time-outline" size={22} color={Colors.primaryText} />
                            </View>
                            <View style={styles.activityButtonContent}>
                                <Text style={styles.activityButtonTitle}>View My Activities</Text>
                                <Text style={styles.activityButtonSubtitle}>See your complete activity history</Text>
                            </View>
                        </View>
                        <Ionicons name="chevron-forward" size={20} color={Colors.textTertiary} />
                    </TouchableOpacity>
                </View>

                {/* Customers — owner/admin adds buyers (scan their QR or type details) and links their home */}
                {!isCurrentUserStaff && (
                    <View style={styles.section}>
                        <Text style={styles.sectionTitle}>Customers</Text>
                        <View style={styles.customerActions}>
                            <TouchableOpacity
                                style={[styles.customerActionBtn, styles.customerActionPrimary]}
                                onPress={() => router.push({ pathname: '/customers/add', params: { scan: '1' } } as any)}
                                activeOpacity={0.85}
                                accessibilityRole="button"
                                accessibilityLabel="Scan a customer's QR code and add them"
                            >
                                <Ionicons name="qr-code-outline" size={22} color={Colors.onPrimary} />
                                <Text style={styles.customerActionPrimaryText}>Scan & Add</Text>
                            </TouchableOpacity>
                            <TouchableOpacity
                                style={styles.customerActionBtn}
                                onPress={() => router.push('/customers/add' as any)}
                                activeOpacity={0.85}
                                accessibilityRole="button"
                                accessibilityLabel="Add a customer by entering their details"
                            >
                                <Ionicons name="person-add-outline" size={22} color={Colors.primaryText} />
                                <Text style={styles.customerActionText}>Add Customer</Text>
                            </TouchableOpacity>
                        </View>
                        <TouchableOpacity
                            style={styles.activityButton}
                            onPress={() => router.push('/customers' as any)}
                            activeOpacity={0.7}
                            accessibilityRole="button"
                        >
                            <View style={styles.activityButtonLeft}>
                                <View style={styles.activityButtonIcon}>
                                    <Ionicons name="people-outline" size={22} color={Colors.primaryText} />
                                </View>
                                <View style={styles.activityButtonContent}>
                                    <Text style={styles.activityButtonTitle}>All Customers</Text>
                                    <Text style={styles.activityButtonSubtitle}>Buyers and the flats or houses they own</Text>
                                </View>
                            </View>
                            <Ionicons name="chevron-forward" size={20} color={Colors.textTertiary} />
                        </TouchableOpacity>
                    </View>
                )}

                {/* Suppliers — material orders (step 21) for everyone; favourite, block and
                    invite shops (step 14) for admins */}
                <View style={styles.section}>
                    <Text style={styles.sectionTitle}>Suppliers</Text>
                    <TouchableOpacity
                        style={styles.activityButton}
                        onPress={() => router.push(ORDERS)}
                        activeOpacity={0.7}
                        accessibilityRole="button"
                    >
                        <View style={styles.activityButtonLeft}>
                            <View style={styles.activityButtonIcon}>
                                <Ionicons name="receipt-outline" size={22} color={Colors.primaryText} />
                            </View>
                            <View style={styles.activityButtonContent}>
                                <Text style={styles.activityButtonTitle}>Material Orders</Text>
                                <Text style={styles.activityButtonSubtitle}>Orders to shops: approve, track and receive</Text>
                            </View>
                        </View>
                        <Ionicons name="chevron-forward" size={20} color={Colors.textTertiary} />
                    </TouchableOpacity>
                </View>
                {!isCurrentUserStaff && (
                    <View style={[styles.section, { marginTop: -16 }]}>
                        <TouchableOpacity
                            style={styles.activityButton}
                            onPress={() => router.push('/suppliers' as any)}
                            activeOpacity={0.7}
                            accessibilityRole="button"
                        >
                            <View style={styles.activityButtonLeft}>
                                <View style={styles.activityButtonIcon}>
                                    <Ionicons name="storefront-outline" size={22} color={Colors.primaryText} />
                                </View>
                                <View style={styles.activityButtonContent}>
                                    <Text style={styles.activityButtonTitle}>My Suppliers</Text>
                                    <Text style={styles.activityButtonSubtitle}>Favourite shops, and invite the ones you buy from</Text>
                                </View>
                            </View>
                            <Ionicons name="chevron-forward" size={20} color={Colors.textTertiary} />
                        </TouchableOpacity>
                    </View>
                )}

                {/* Partnerships — partners and money pools per project */}
                {showPartnerships && (
                    <View style={styles.section}>
                        <Text style={styles.sectionTitle}>Partnerships</Text>
                        <TouchableOpacity
                            style={styles.activityButton}
                            onPress={() => router.push('/partnerships')}
                            activeOpacity={0.7}
                            accessibilityRole="button"
                        >
                            <View style={styles.activityButtonLeft}>
                                <View style={styles.activityButtonIcon}>
                                    <Ionicons name="wallet-outline" size={22} color={Colors.primaryText} />
                                </View>
                                <View style={styles.activityButtonContent}>
                                    <Text style={styles.activityButtonTitle}>
                                        {isCurrentUserStaff ? 'My Partnerships' : 'Project Partnerships'}
                                    </Text>
                                    <Text style={styles.activityButtonSubtitle}>
                                        {isCurrentUserStaff
                                            ? 'See what you and your partners have put in'
                                            : 'Partners, money pools and who paid what'}
                                    </Text>
                                </View>
                            </View>
                            <Ionicons name="chevron-forward" size={20} color={Colors.textTertiary} />
                        </TouchableOpacity>
                    </View>
                )}

                {/* Reports Section - Only for non-staff users */}
                {!isCurrentUserStaff && (
                    <View style={styles.section}>
                        <Text style={styles.sectionTitle}>Reports</Text>
                        <TouchableOpacity
                            style={styles.reportButton}
                            onPress={() => setShowReportGenerator(true)}
                            activeOpacity={0.7}
                        >
                            <View style={styles.reportButtonLeft}>
                                <View style={styles.reportButtonIcon}>
                                    <Ionicons name="document-text-outline" size={22} color={Colors.successText} />
                                </View>
                                <View style={styles.reportButtonContent}>
                                    <Text style={styles.reportButtonTitle}>Generate Complete Report</Text>
                                    <Text style={styles.reportButtonSubtitle}>Download PDF report with material usage details, labor & equipment costs</Text>
                                </View>
                            </View>
                            <View style={styles.reportButtonBadge}>
                                <Ionicons name="download" size={16} color={Colors.successText} />
                            </View>
                        </TouchableOpacity>
                    </View>
                )}

                {/* Logout Button */}
                <View style={styles.section}>
                    <TouchableOpacity
                        style={styles.logoutButton}
                        onPress={handleLogout}
                        activeOpacity={0.8}
                    >
                        <Ionicons name="log-out-outline" size={22} color={Colors.errorText} />
                        <Text style={styles.logoutText}>Logout</Text>
                    </TouchableOpacity>
                </View>

                {/* Footer */}
                <View style={styles.footer}>
                    <Text style={styles.footerText}>Construction Manager</Text>
                    <Text style={styles.footerVersion}>Version {appVersion}</Text>
                </View>
            </ScrollView>

            {/* Report Generator Modal - Only for non-staff users */}
            {!isCurrentUserStaff && (
                <ReportGenerator
                    visible={showReportGenerator}
                    onClose={() => setShowReportGenerator(false)}
                    clientData={clientData}
                    userData={userData}
                />
            )}

            {/* QR Code Modal - Only for Staff with clients */}
            {isCurrentUserStaff && user && userData.clientId && (
                <Modal
                    visible={showQRCode}
                    transparent={true}
                    animationType="fade"
                    onRequestClose={() => setShowQRCode(false)}
                >
                    <View style={styles.qrModalOverlay}>
                        <View style={styles.qrModalContainer}>
                            <View style={styles.qrModalHeader}>
                                <Text style={styles.qrModalTitle}>Staff QR Code</Text>
                                <TouchableOpacity
                                    style={styles.qrModalCloseButton}
                                    onPress={() => setShowQRCode(false)}
                                >
                                    <Ionicons name="close" size={24} color={Colors.textSecondary} />
                                </TouchableOpacity>
                            </View>
                            
                            <ViewShot ref={modalQRRef} options={{ format: 'png', quality: 1.0 }}>
                                <View style={styles.qrCodeContainer}>
                                    <QRCode
                                        value={JSON.stringify({
                                            staffId: user._id,
                                            firstName: user.firstName || 'Staff',
                                            lastName: user.lastName || 'Member',
                                            email: user.email || '',
                                            phoneNumber: user.phoneNumber || ('phone' in user ? user.phone : '') || '',
                                            role: 'role' in user ? user.role : 'staff',
                                            timestamp: new Date().toISOString()
                                        })}
                                        size={200}
                                        color={Colors.textPrimary}
                                        backgroundColor={Colors.surface}
                                    />
                                    <View style={styles.modalQrCodeInfo}>
                                        <Text style={styles.modalQrCodeTitle}>Staff QR Code</Text>
                                        <Text style={styles.modalQrCodeSubtitle}>
                                            {`${user.firstName || ''} ${user.lastName || ''}`.trim() || 'Staff Member'}
                                        </Text>
                                        <Text style={styles.modalQrCodeId}>ID: {user._id}</Text>
                                    </View>
                                </View>
                            </ViewShot>
                            
                            {/* Debug: Show QR Data */}
                            <TouchableOpacity
                                style={styles.debugButton}
                                onPress={() => {
                                    const qrData = JSON.stringify({
                                        staffId: user._id,
                                        firstName: user.firstName || 'Staff',
                                        lastName: user.lastName || 'Member',
                                        email: user.email || '',
                                        phoneNumber: user.phoneNumber || ('phone' in user ? user.phone : '') || '',
                                        role: 'role' in user ? user.role : 'staff',
                                        timestamp: new Date().toISOString()
                                    }, null, 2);
                                    Alert.alert('QR Code Data', qrData);
                                }}
                            >
                                <Text style={styles.debugButtonText}>Show QR Data</Text>
                            </TouchableOpacity>
                            
                            <View style={styles.qrInfoContainer}>
                                <Text style={styles.qrInfoTitle}>Staff Information</Text>
                                <View style={styles.qrInfoRow}>
                                    <Text style={styles.qrInfoLabel}>Name:</Text>
                                    <Text style={styles.qrInfoValue}>
                                        {`${user.firstName || ''} ${user.lastName || ''}`.trim() || 'Staff Member'}
                                    </Text>
                                </View>
                                <View style={styles.qrInfoRow}>
                                    <Text style={styles.qrInfoLabel}>Role:</Text>
                                    <Text style={styles.qrInfoValue}>
                                        {'role' in user ? user.role?.replace('-', ' ').replace(/\b\w/g, (l: string) => l.toUpperCase()) || 'Staff' : 'Staff'}
                                    </Text>
                                </View>
                                <View style={styles.qrInfoRow}>
                                    <Text style={styles.qrInfoLabel}>Staff ID:</Text>
                                    <Text style={styles.qrInfoValue}>{user._id}</Text>
                                </View>
                                <View style={styles.qrInfoRow}>
                                    <Text style={styles.qrInfoLabel}>Status:</Text>
                                    <Text style={[styles.qrInfoValue, { 
                                        color: userData.clientId ? Colors.successText : Colors.warningText 
                                    }]}>
                                        {userData.clientId ? 'Assigned to Client' : 'Not Assigned'}
                                    </Text>
                                </View>
                            </View>
                            
                            <Text style={styles.qrInstructions}>
                                This QR code contains your complete staff information. {userData.clientId 
                                    ? "Ask your admin to scan this to manage your project assignments."
                                    : "Ask your admin to scan this to assign you to their client organization and projects."}
                            </Text>

                            {/* Share Button in Modal */}
                            <TouchableOpacity
                                style={[styles.modalShareButton, isSharing && styles.shareButtonDisabled]}
                                onPress={() => shareQRCode(modalQRRef)}
                                activeOpacity={0.7}
                                disabled={isSharing}
                            >
                                <Ionicons 
                                    name={isSharing ? "hourglass-outline" : "share-outline"} 
                                    size={18} 
                                    color={Colors.primaryText} 
                                />
                                <Text style={styles.modalShareButtonText}>
                                    {isSharing ? 'Sharing...' : 'Share This QR Code'}
                                </Text>
                            </TouchableOpacity>
                        </View>
                    </View>
                </Modal>
            )}
        </SafeAreaView>
    );
};

const styles = themed(() => (StyleSheet.create({
    customerActions: {
        flexDirection: 'row',
        gap: 10,
        marginBottom: 10,
    },
    customerActionBtn: {
        flex: 1,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 8,
        minHeight: 52,
        borderRadius: 12,
        backgroundColor: Colors.primaryLight,
        borderWidth: 1,
        borderColor: Colors.primaryBorder,
    },
    customerActionPrimary: {
        backgroundColor: Colors.primary,
        borderColor: Colors.primary,
    },
    customerActionText: {
        fontSize: 15,
        fontWeight: '600',
        color: Colors.primaryText,
    },
    customerActionPrimaryText: {
        fontSize: 15,
        fontWeight: '600',
        color: Colors.onPrimary,
    },
    container: {
        flex: 1,
        backgroundColor: Colors.background,
    },
    header: {
        paddingTop: 32,
        paddingBottom: 32,
        paddingHorizontal: 26,
        alignItems: 'center',
        backgroundColor: Colors.surface,
        borderBottomWidth: 1,
        borderBottomColor: Colors.border,
    },
    avatarContainer: {
        marginBottom: 16,
    },
    avatar: {
        width: 88,
        height: 88,
        borderRadius: 44,
        backgroundColor: Colors.primaryLight,
        justifyContent: 'center',
        alignItems: 'center',
        borderWidth: 3,
        borderColor: Colors.primaryBorder,
    },
    avatarText: {
        fontSize: 28,
        fontWeight: '700',
        color: Colors.primaryText,
    },
    userName: {
        fontSize: 22,
        fontWeight: '700',
        color: Colors.textPrimary,
        marginBottom: 4,
        letterSpacing: -0.4,
    },
    userEmail: {
        fontSize: 14,
        color: Colors.textSecondary,
        marginBottom: 12,
        fontWeight: '500',
    },
    companyBadge: {
        flexDirection: 'row',
        alignItems: 'center',
        backgroundColor: Colors.primaryLight,
        paddingHorizontal: 12,
        paddingVertical: 6,
        borderRadius: 16,
        gap: 6,
        borderWidth: 1,
        borderColor: Colors.primaryBorder,
    },
    companyText: {
        fontSize: 13,
        fontWeight: '600',
        color: Colors.primaryText,
    },
    staffBadge: {
        flexDirection: 'row',
        alignItems: 'center',
        backgroundColor: Colors.successLight,
        paddingHorizontal: 12,
        paddingVertical: 6,
        borderRadius: 16,
        gap: 6,
        borderWidth: 1,
        borderColor: Colors.successBorder,
    },
    staffBadgeText: {
        fontSize: 13,
        fontWeight: '600',
        color: Colors.successText,
    },
    statsContainer: {
        padding: 16,
        marginTop: -20,
    },
    statsRow: {
        flexDirection: 'row',
        gap: 12,
        marginBottom: 12,
    },
    statCard: {
        flex: 1,
        backgroundColor: Colors.surface,
        borderRadius: 16,
        padding: 16,
        alignItems: 'center',
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 2 },
        shadowOpacity: 0.05,
        shadowRadius: 4,
        elevation: 2,
        borderWidth: 1,
    },
    statCardPrimary: {
        borderColor: Colors.primaryBorder,
    },
    statCardSuccess: {
        borderColor: Colors.successBorder,
    },
    statCardWarning: {
        borderColor: Colors.warningBorder,
    },
    statCardDanger: {
        borderColor: Colors.errorBorder,
    },
    cardClickIndicator: {
        position: 'absolute',
        top: 8,
        right: 8,
        opacity: 0.6,
    },
    statIconContainer: {
        marginBottom: 8,
    },
    statValue: {
        fontSize: 19,
        fontWeight: '700',
        color: Colors.textPrimary,
        marginBottom: 4,
    },
    statLabel: {
        fontSize: 12,
        color: Colors.textSecondary,
        fontWeight: '500',
        textAlign: 'center',
    },
    section: {
        paddingHorizontal: 16,
        marginBottom: 26,
    },
    sectionTitle: {
        fontSize: 16,
        fontWeight: '700',
        color: Colors.textPrimary,
        marginBottom: 12,
    },
    infoCard: {
        backgroundColor: Colors.surface,
        borderRadius: 16,
        padding: 16,
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 1 },
        shadowOpacity: 0.05,
        shadowRadius: 2,
        elevation: 1,
        borderWidth: 1,
        borderColor: Colors.borderLight,
    },
    urgentCard: {
        borderColor: Colors.warningBorder,
        backgroundColor: Colors.warningLight,
        shadowColor: '#F59E0B',
        shadowOpacity: 0.1,
    },
    shareCard: {
        borderColor: Colors.primaryBorder,
        backgroundColor: Colors.background,
        shadowColor: '#3A78B5',
        shadowOpacity: 0.1,
    },
    infoRow: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingVertical: 12,
        borderBottomWidth: 1,
        borderBottomColor: Colors.borderLight,
    },
    infoIconContainer: {
        width: 40,
        height: 40,
        borderRadius: 10,
        backgroundColor: Colors.background,
        justifyContent: 'center',
        alignItems: 'center',
        marginRight: 12,
    },
    infoContent: {
        flex: 1,
    },
    infoLabel: {
        fontSize: 12,
        color: Colors.textTertiary,
        fontWeight: '500',
        marginBottom: 2,
    },
    infoValue: {
        fontSize: 15,
        color: Colors.textPrimary,
        fontWeight: '600',
    },
    menuCard: {
        backgroundColor: Colors.surface,
        borderRadius: 16,
        overflow: 'hidden',
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 1 },
        shadowOpacity: 0.05,
        shadowRadius: 2,
        elevation: 1,
        borderWidth: 1,
        borderColor: Colors.borderLight,
    },
    menuItem: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        paddingVertical: 16,
        paddingHorizontal: 16,
    },
    menuItemBorder: {
        borderBottomWidth: 1,
        borderBottomColor: Colors.borderLight,
    },
    menuItemLeft: {
        flexDirection: 'row',
        alignItems: 'center',
        flex: 1,
    },
    menuIconContainer: {
        width: 40,
        height: 40,
        borderRadius: 10,
        backgroundColor: Colors.background,
        justifyContent: 'center',
        alignItems: 'center',
        marginRight: 12,
    },
    menuItemText: {
        fontSize: 15,
        color: Colors.textPrimary,
        fontWeight: '500',
    },
    logoutButton: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: Colors.surface,
        borderRadius: 16,
        paddingVertical: 16,
        gap: 10,
        borderWidth: 2,
        borderColor: Colors.errorBorder,
        shadowColor: '#EF4444',
        shadowOffset: { width: 0, height: 2 },
        shadowOpacity: 0.1,
        shadowRadius: 4,
        elevation: 2,
    },
    logoutText: {
        fontSize: 16,
        fontWeight: '700',
        color: Colors.errorText,
    },
    footer: {
        alignItems: 'center',
        paddingVertical: 26,
        paddingBottom: 42,
    },
    footerText: {
        fontSize: 13,
        color: Colors.textTertiary,
        fontWeight: '500',
        marginBottom: 4,
    },
    footerVersion: {
        fontSize: 12,
        color: Colors.textTertiary,
    },
    // Activity button styles
    activityButton: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        backgroundColor: Colors.surface,
        borderRadius: 16,
        padding: 16,
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 1 },
        shadowOpacity: 0.05,
        shadowRadius: 2,
        elevation: 1,
        borderWidth: 1,
        borderColor: Colors.borderLight,
    },
    activityButtonLeft: {
        flexDirection: 'row',
        alignItems: 'center',
        flex: 1,
    },
    activityButtonIcon: {
        width: 44,
        height: 44,
        borderRadius: 12,
        backgroundColor: Colors.primaryLight,
        justifyContent: 'center',
        alignItems: 'center',
        marginRight: 12,
    },
    activityButtonContent: {
        flex: 1,
    },
    activityButtonTitle: {
        fontSize: 16,
        fontWeight: '600',
        color: Colors.textPrimary,
        marginBottom: 2,
    },
    activityButtonSubtitle: {
        fontSize: 13,
        color: Colors.textSecondary,
    },
    // Report button styles
    reportButton: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        backgroundColor: Colors.surface,
        borderRadius: 16,
        padding: 16,
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 1 },
        shadowOpacity: 0.05,
        shadowRadius: 2,
        elevation: 1,
        borderWidth: 1,
        borderColor: Colors.successBorder,
    },
    reportButtonLeft: {
        flexDirection: 'row',
        alignItems: 'center',
        flex: 1,
    },
    reportButtonIcon: {
        width: 44,
        height: 44,
        borderRadius: 12,
        backgroundColor: Colors.successLight,
        justifyContent: 'center',
        alignItems: 'center',
        marginRight: 12,
    },
    reportButtonContent: {
        flex: 1,
    },
    reportButtonTitle: {
        fontSize: 16,
        fontWeight: '600',
        color: Colors.textPrimary,
        marginBottom: 2,
    },
    reportButtonSubtitle: {
        fontSize: 13,
        color: Colors.textSecondary,
    },
    reportButtonBadge: {
        width: 32,
        height: 32,
        borderRadius: 8,
        backgroundColor: Colors.successLight,
        justifyContent: 'center',
        alignItems: 'center',
    },
    // QR Code button styles
    qrCodeButton: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        backgroundColor: Colors.surface,
        borderRadius: 16,
        padding: 16,
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 1 },
        shadowOpacity: 0.05,
        shadowRadius: 2,
        elevation: 1,
        borderWidth: 1,
        borderColor: Colors.purpleBorder,
    },
    qrCodeButtonLeft: {
        flexDirection: 'row',
        alignItems: 'center',
        flex: 1,
    },
    qrCodeButtonIcon: {
        width: 44,
        height: 44,
        borderRadius: 12,
        backgroundColor: Colors.purpleLight,
        justifyContent: 'center',
        alignItems: 'center',
        marginRight: 12,
    },
    qrCodeButtonContent: {
        flex: 1,
    },
    qrCodeButtonTitle: {
        fontSize: 16,
        fontWeight: '600',
        color: Colors.textPrimary,
        marginBottom: 2,
    },
    qrCodeButtonSubtitle: {
        fontSize: 13,
        color: Colors.textSecondary,
    },
    qrCodeButtonBadge: {
        width: 32,
        height: 32,
        borderRadius: 8,
        backgroundColor: Colors.purpleLight,
        justifyContent: 'center',
        alignItems: 'center',
    },
    // QR Code modal styles
    qrModalOverlay: {
        flex: 1,
        backgroundColor: 'rgba(0, 0, 0, 0.5)',
        justifyContent: 'center',
        alignItems: 'center',
        padding: 20,
    },
    qrModalContainer: {
        backgroundColor: Colors.surface,
        borderRadius: 20,
        padding: 26,
        width: '100%',
        maxWidth: 350,
        alignItems: 'center',
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 10 },
        shadowOpacity: 0.25,
        shadowRadius: 20,
        elevation: 10,
    },
    qrModalHeader: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        width: '100%',
        marginBottom: 26,
    },
    qrModalTitle: {
        fontSize: 19,
        fontWeight: '700',
        color: Colors.textPrimary,
    },
    qrModalCloseButton: {
        width: 32,
        height: 32,
        borderRadius: 16,
        backgroundColor: Colors.background,
        justifyContent: 'center',
        alignItems: 'center',
    },
    qrCodeContainer: {
        padding: 20,
        backgroundColor: Colors.surface,
        borderRadius: 16,
        marginBottom: 26,
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 2 },
        shadowOpacity: 0.1,
        shadowRadius: 4,
        elevation: 3,
    },
    qrInfoContainer: {
        width: '100%',
        backgroundColor: Colors.background,
        borderRadius: 12,
        padding: 16,
        marginBottom: 16,
    },
    qrInfoTitle: {
        fontSize: 14,
        fontWeight: '600',
        color: Colors.textPrimary,
        marginBottom: 12,
        textAlign: 'center',
    },
    qrInfoRow: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        marginBottom: 8,
    },
    qrInfoLabel: {
        fontSize: 13,
        color: Colors.textSecondary,
        fontWeight: '500',
    },
    qrInfoValue: {
        fontSize: 13,
        color: Colors.textPrimary,
        fontWeight: '600',
        flex: 1,
        textAlign: 'right',
        marginLeft: 12,
    },
    qrInstructions: {
        fontSize: 12,
        color: Colors.textSecondary,
        textAlign: 'center',
        lineHeight: 18,
        paddingHorizontal: 8,
    },
    // Debug button styles
    debugButton: {
        backgroundColor: Colors.fill,
        paddingHorizontal: 16,
        paddingVertical: 8,
        borderRadius: 8,
        marginTop: 12,
        borderWidth: 1,
        borderColor: Colors.border,
    },
    debugButtonText: {
        fontSize: 12,
        color: Colors.textSecondary,
        textAlign: 'center',
        fontWeight: '500',
    },
    // Embedded QR code styles for staff
    embeddedQrContainer: {
        alignItems: 'center',
        padding: 20,
        backgroundColor: Colors.background,
        borderRadius: 12,
        marginBottom: 16,
    },
    embeddedQrInfo: {
        alignItems: 'center',
    },
    embeddedQrTitle: {
        fontSize: 14,
        fontWeight: '600',
        color: Colors.textPrimary,
        marginBottom: 4,
    },
    embeddedQrId: {
        fontSize: 12,
        fontFamily: 'monospace',
        color: Colors.textSecondary,
        backgroundColor: Colors.fill,
        paddingHorizontal: 8,
        paddingVertical: 4,
        borderRadius: 6,
        marginBottom: 12,
    },
    embeddedQrInstructions: {
        fontSize: 12,
        color: Colors.textSecondary,
        textAlign: 'center',
        lineHeight: 16,
    },
    // Share functionality styles
    shareHeader: {
        flexDirection: 'row',
        alignItems: 'center',
        marginBottom: 20,
    },
    shareIconContainer: {
        width: 48,
        height: 48,
        borderRadius: 12,
        backgroundColor: Colors.primaryLight,
        justifyContent: 'center',
        alignItems: 'center',
        marginRight: 12,
    },
    shareContent: {
        flex: 1,
    },
    shareTitle: {
        fontSize: 16,
        fontWeight: '600',
        color: Colors.textPrimary,
        marginBottom: 2,
    },
    shareSubtitle: {
        fontSize: 13,
        color: Colors.textSecondary,
    },
    shareButton: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: Colors.primary,
        paddingHorizontal: 20,
        paddingVertical: 12,
        borderRadius: 10,
        marginTop: 16,
        gap: 8,
    },
    shareButtonText: {
        fontSize: 14,
        fontWeight: '600',
        color: Colors.onPrimary,
    },
    shareButtonSecondary: {
        backgroundColor: Colors.purpleLight,
        borderWidth: 1,
        borderColor: Colors.purpleBorder,
        marginTop: 12,
    },
    shareButtonSecondaryText: {
        fontSize: 14,
        fontWeight: '600',
        color: Colors.primaryText,
    },
    shareButtonDisabled: {
        opacity: 0.6,
    },
    // QR Code info styles
    qrCodeInfo: {
        alignItems: 'center',
        marginTop: 16,
        paddingTop: 16,
        borderTopWidth: 1,
        borderTopColor: Colors.border,
    },
    qrCodeTitle: {
        fontSize: 14,
        fontWeight: '600',
        color: Colors.textPrimary,
        marginBottom: 4,
    },
    qrCodeSubtitle: {
        fontSize: 13,
        fontWeight: '500',
        color: Colors.textPrimary,
        marginBottom: 2,
    },
    qrCodeId: {
        fontSize: 11,
        fontFamily: 'monospace',
        color: Colors.textSecondary,
        backgroundColor: Colors.fill,
        paddingHorizontal: 6,
        paddingVertical: 2,
        borderRadius: 4,
    },
    // Modal QR Code info styles
    modalQrCodeInfo: {
        alignItems: 'center',
        marginTop: 16,
        paddingTop: 16,
        borderTopWidth: 1,
        borderTopColor: Colors.border,
    },
    modalQrCodeTitle: {
        fontSize: 16,
        fontWeight: '600',
        color: Colors.textPrimary,
        marginBottom: 4,
    },
    modalQrCodeSubtitle: {
        fontSize: 14,
        fontWeight: '500',
        color: Colors.textPrimary,
        marginBottom: 4,
    },
    modalQrCodeId: {
        fontSize: 12,
        fontFamily: 'monospace',
        color: Colors.textSecondary,
        backgroundColor: Colors.fill,
        paddingHorizontal: 8,
        paddingVertical: 3,
        borderRadius: 4,
    },
    // Modal share button styles
    modalShareButton: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: Colors.primaryLight,
        paddingHorizontal: 16,
        paddingVertical: 10,
        borderRadius: 8,
        marginTop: 16,
        gap: 6,
        borderWidth: 1,
        borderColor: Colors.primaryBorder,
    },
    modalShareButtonText: {
        fontSize: 13,
        fontWeight: '600',
        color: Colors.primaryText,
    },
    // License card styles
    licenseCard: {
        borderColor: Colors.primaryBorder,
        backgroundColor: Colors.background,
    },
    licenseHeader: {
        flexDirection: 'row',
        alignItems: 'center',
        marginBottom: 16,
        paddingBottom: 16,
        borderBottomWidth: 1,
        borderBottomColor: Colors.borderLight,
    },
    licenseIconContainer: {
        width: 48,
        height: 48,
        borderRadius: 12,
        justifyContent: 'center',
        alignItems: 'center',
        marginRight: 12,
    },
    licenseContent: {
        flex: 1,
    },
    licenseTitle: {
        fontSize: 16,
        fontWeight: '600',
        color: Colors.textPrimary,
        marginBottom: 2,
    },
    licenseStatus: {
        fontSize: 14,
        fontWeight: '700',
    },
    licenseDetails: {
        marginBottom: 16,
    },
    licenseDetailRow: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        paddingVertical: 8,
        borderBottomWidth: 1,
        borderBottomColor: Colors.borderLight,
    },
    licenseDetailLabel: {
        fontSize: 13,
        color: Colors.textSecondary,
        fontWeight: '500',
    },
    licenseDetailValue: {
        fontSize: 13,
        fontWeight: '600',
    },
    licenseWarning: {
        flexDirection: 'row',
        alignItems: 'center',
        backgroundColor: Colors.errorLight,
        borderColor: Colors.errorBorder,
        borderWidth: 1,
        borderRadius: 8,
        padding: 12,
        gap: 8,
    },
    licenseWarningText: {
        fontSize: 12,
        color: Colors.errorText,
        flex: 1,
        lineHeight: 16,
    },
    // License expiry warning styles
    expiredLicenseWarning: {
        backgroundColor: Colors.errorLight,
        borderColor: Colors.errorBorder,
        borderWidth: 1,
        borderRadius: 12,
        padding: 16,
        margin: 16,
        marginTop: 8,
    },
    expiredLicenseHeader: {
        flexDirection: 'row',
        alignItems: 'center',
        marginBottom: 8,
    },
    expiredLicenseTitle: {
        fontSize: 16,
        fontWeight: '700',
        color: Colors.errorText,
        marginLeft: 8,
    },
    expiredLicenseMessage: {
        fontSize: 14,
        color: Colors.errorText,
        lineHeight: 20,
        marginBottom: 12,
    },
    contactSupportButton: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: Colors.error,
        paddingHorizontal: 16,
        paddingVertical: 10,
        borderRadius: 8,
        gap: 6,
    },
    contactSupportText: {
        fontSize: 14,
        fontWeight: '600',
        color: Colors.onPrimary,
    },
    // License expiring soon warning styles
    expiringSoonWarning: {
        backgroundColor: Colors.warningLight,
        borderColor: Colors.warningBorder,
        borderWidth: 1,
        borderRadius: 12,
        padding: 16,
        margin: 16,
        marginTop: 8,
    },
    expiringSoonHeader: {
        flexDirection: 'row',
        alignItems: 'center',
        marginBottom: 8,
    },
    expiringSoonTitle: {
        fontSize: 15,
        fontWeight: '600',
        color: Colors.warningText,
        marginLeft: 8,
    },
    expiringSoonMessage: {
        fontSize: 13,
        color: Colors.orangeText,
        lineHeight: 18,
    },
})));

export default CompanyProfile;
