import { ActivityListSkeleton } from '@/components/notification/ActivityCardSkeleton';
import { orderHref } from '@/constants/orderRoutes';
import { useAuth } from '@/contexts/AuthContext';
import { getClientId } from '@/functions/clientId';
import { fetchActivePartnerProjectIds, useMyPartnerProjectIds } from '@/hooks/useProjectPartnership';
import { domain } from '@/lib/domain';
import { Ionicons } from '@expo/vector-icons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import apiClient from '@/utils/axiosConfig';
import { contractAmountsHidden } from '@/utils/contractAccess';
import { useLocalSearchParams, useRouter } from 'expo-router';
import React, { useEffect, useRef, useState } from 'react';
import { rawText, Text, tr } from '@/i18n/native';
import {
    ActivityIndicator,
    Animated,
    Image,
    Modal,
    Platform,
    Pressable,
    RefreshControl,
    ScrollView,
    StyleSheet,
    TouchableOpacity,
    View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import DateTimePicker from '@react-native-community/datetimepicker';
import { PDFReportGenerator } from '@/utils/pdfReportGenerator';
import BillViewerModal from '@/components/common/BillViewerModal';
import { Colors, themed } from '@/constants/theme';

interface Activity {
    _id: string;
    user: {
        userId: string;
        fullName: string;
        email?: string;
    };
    projectName?: string;
    sectionName?: string;
    miniSectionName?: string;
    activityType: string;
    category: string;
    action: string;
    description: string;
    message?: string;
    createdAt: string;
    metadata?: {
        changedData?: Array<{
            field: string;
            oldValue: any;
            newValue: any;
        }>;
        // Material order events (vendor plan step 23): the card opens the order
        kind?: string;
        orderId?: string;
        orderNo?: string;
    };
}

// Vendor bill photo uploaded on the payment step of the Add Material form
interface BillImageRef {
    url: string;
    publicId?: string;
    uploadedAt?: string;
}

interface MaterialActivity {
    _id: string;
    user: {
        userId: string;
        fullName: string;
    };
    projectId: string;
    projectName?: string;
    sectionName?: string;
    miniSectionName?: string;
    materials: {
        name: string;
        unit: string;
        specs?: Record<string, any>;
        qnt: number;
        cost: number;
        contractor_name?: string;
        billImages?: BillImageRef[];
    }[];
    message?: string;
    activity: 'imported' | 'used' | 'transferred';
    createdAt?: string;
    date?: string;
    transferDetails?: {
        fromProject: { id: string; name: string };
        toProject: { id: string; name: string };
    };
    contractor_name?: string;
    // Batch-level bills (mirrored from the materials by the API)
    billImages?: BillImageRef[];
}

interface OtherCostActivity {
    _id: string;
    user: {
        userId: string;
        fullName: string;
    };
    projectId: string;
    projectName?: string;
    sectionName?: string;
    miniSectionName?: string;
    otherCosts: {
        name: string;
        category: string;
        quantity: number;
        unit: string;
        unitCost: number;
        totalCost: number;
        status: string;
    }[];
    message?: string;
    activity: 'added' | 'updated' | 'approved';
    createdAt?: string;
    date?: string;
}

type TabType = 'all' | 'project' | 'material' | 'labor' | 'other_cost' | 'warnings';
type MaterialSubTab = 'all' | 'imported' | 'used' | 'transferred';
type WarningSubFilter = 'all' | 'contractor' | 'material_vendor' | 'labor' | 'equipment';

interface WarningItem {
    id: string;
    title: string;
    category: 'contractor' | 'material_vendor' | 'labor' | 'equipment' | 'other';
    categoryLabel: string;
    vendorName: string;
    projectName: string;
    sectionName?: string;
    amount: number;
    dueDate?: string;
    createdAt?: string;
    priority: 'high' | 'medium' | 'low';
    status: 'pending' | 'overdue' | 'action_required' | 'paid';
    description?: string;
}


const ACTIVITY_FILTERS: { key: TabType; label: string }[] = [
    { key: 'all', label: 'All' },
    { key: 'project', label: 'Projects' },
    { key: 'labor', label: 'Labor' },
    { key: 'material', label: 'Materials' },
    { key: 'other_cost', label: 'Other Costs' },
];

const ACTIVITY_TAB_KEYS: TabType[] = ACTIVITY_FILTERS.map(f => f.key);

const isAllowedTab = (tab: string | undefined, canViewPayments: boolean): tab is TabType =>
    !!tab && (ACTIVITY_TAB_KEYS.includes(tab as TabType) || (canViewPayments && tab === 'warnings'));

const MATERIAL_FILTERS: { key: MaterialSubTab; label: string }[] = [
    { key: 'all', label: 'All' },
    { key: 'imported', label: 'Imported' },
    { key: 'used', label: 'Used' },
    { key: 'transferred', label: 'Transferred' },
];

// Tinted badges — dark label on a light tint keeps every badge ≥4.5:1, where the old
// solid fills with white uppercase text sat around 2–2.5:1.
// Red is kept for payments that are urgent; using material is routine, so it stays neutral.
const BADGE_TONES = themed(() => ({
    imported: { bg: Colors.successLight, fg: Colors.successText },
    used: { bg: Colors.fill, fg: Colors.textPrimary },
    transferred: { bg: Colors.primaryLight, fg: Colors.primaryText },
    labor: { bg: Colors.warningLight, fg: Colors.warningText },
    equipment: { bg: Colors.primaryLight, fg: Colors.primaryText },
    other: { bg: Colors.primaryLight, fg: Colors.primaryText },
    paid: { bg: Colors.successLight, fg: Colors.successText },
    urgent: { bg: Colors.errorLight, fg: Colors.errorText },
    due: { bg: Colors.warningLight, fg: Colors.warningText },
}));

// One wording for a payment's state, shared by the card and the details sheet
const getPaymentStatus = (item: WarningItem): { label: string; icon: string; tone: 'paid' | 'urgent' | 'due' } => {
    if (item.status === 'paid') return { label: 'Paid', icon: 'checkmark-circle', tone: 'paid' };
    if (item.priority === 'high') return { label: 'Urgent', icon: 'alert-circle', tone: 'urgent' };
    return { label: 'Payment Due', icon: 'time', tone: 'due' };
};

const NotificationPage: React.FC = () => {
    console.log('🏗️ NotificationPage component rendering/re-rendering');

    const router = useRouter();
    const { user } = useAuth();
    const isStaff = !!user?.role;
    const { partnerProjectIds } = useMyPartnerProjectIds();
    const canViewPaymentsTab = !isStaff || partnerProjectIds.size > 0;
    const params = useLocalSearchParams<{ tab?: string }>();
    const [selectedTab, setSelectedTab] = useState<TabType>(() =>
        isAllowedTab(params?.tab, canViewPaymentsTab) ? params.tab : 'all'
    );
    const activeTab: TabType = !canViewPaymentsTab && selectedTab === 'warnings' ? 'all' : selectedTab;
    const setActiveTab = (tab: TabType) => {
        if (!canViewPaymentsTab && tab === 'warnings') return;
        setSelectedTab(tab);
    };

    useEffect(() => {
        if (isAllowedTab(params?.tab, canViewPaymentsTab)) {
            setSelectedTab(params.tab);
        }
    }, [params?.tab, canViewPaymentsTab]);
    // Last activity filter, so leaving Payments returns to it
    const lastActivityTabRef = useRef<TabType>(activeTab === 'warnings' ? 'all' : activeTab);
    useEffect(() => {
        if (activeTab !== 'warnings') lastActivityTabRef.current = activeTab;
    }, [activeTab]);
    const [materialSubTab, setMaterialSubTab] = useState<MaterialSubTab>('all');
    const [warningSubFilter, setWarningSubFilter] = useState<WarningSubFilter>('all');
    const [paidWarningIds, setPaidWarningIds] = useState<string[]>([]);
    const [selectedWarningModal, setSelectedWarningModal] = useState<WarningItem | null>(null);
    const [collapsedCategories, setCollapsedCategories] = useState<Record<string, boolean>>({});

    const toggleCategoryCollapse = (categoryKey: string) => {
        setCollapsedCategories(prev => ({
            ...prev,
            [categoryKey]: !prev[categoryKey]
        }));
    };
    const [activitiesRaw, setActivitiesRaw] = useState<Activity[]>(() => {
        console.log('🎬 Initializing activities state to empty array');
        return [];
    });

    // 🧾 Bill viewer — opened from a material activity card so the admin can
    // inspect the vendor bill photo the site user uploaded on the payment step.
    const [billViewer, setBillViewer] = useState<{ images: string[]; index: number } | null>(null);

    // ✅ NEW: Vendor filter state - Changed to array for multiple selection
    const [selectedVendors, setSelectedVendors] = useState<string[]>([]);
    const [showVendorModal, setShowVendorModal] = useState(false);
    const [availableVendors, setAvailableVendors] = useState<string[]>([]);

    // SAFETY: Ensure activities is always an array, even if state gets corrupted
    const activities = React.useMemo(() => {
        console.log('🔍 Processing activities state:', activitiesRaw);
        console.log('   - Type:', typeof activitiesRaw);
        console.log('   - Is array?', Array.isArray(activitiesRaw));

        // If activitiesRaw is already an array, return it
        if (Array.isArray(activitiesRaw)) {
            return activitiesRaw;
        }

        // If activitiesRaw is the API response object (has 'activities' property), extract it
        if (activitiesRaw && typeof activitiesRaw === 'object') {
            const anyActivities = activitiesRaw as any;

            // Try different possible response structures
            if (anyActivities.data?.activities && Array.isArray(anyActivities.data.activities)) {
                console.log('   ⚠️ WARNING: State contains nested API response, extracting activities array');
                return anyActivities.data.activities as Activity[];
            }

            if (anyActivities.activities && Array.isArray(anyActivities.activities)) {
                console.log('   ⚠️ WARNING: State contains API response object, extracting activities array');
                return anyActivities.activities as Activity[];
            }

            if (anyActivities.data && Array.isArray(anyActivities.data)) {
                console.log('   ⚠️ WARNING: State contains data array, extracting it');
                return anyActivities.data as Activity[];
            }
        }

        // Fallback to empty array
        console.log('   ⚠️ WARNING: State is not an array, returning empty array');
        return [];
    }, [activitiesRaw]);
    const [materialActivities, setMaterialActivities] = useState<MaterialActivity[]>([]);
    const [otherCostActivities, setOtherCostActivities] = useState<OtherCostActivity[]>([]);
    const [paymentCommitments, setPaymentCommitments] = useState<any[]>([]);
    const [contractorsList, setContractorsList] = useState<any[]>([]);
    const [loading, setLoading] = useState(true);
    const [refreshing, setRefreshing] = useState(false);
    const [error, setError] = useState<string | null>(null);

    // Performance optimization
    const isLoadingRef = React.useRef(false);
    const lastLoadTimeRef = React.useRef<number>(0);
    const DEBOUNCE_DELAY = 500;
    const [currentUser, setCurrentUser] = useState<{ userId: string; fullName: string } | null>(null);
    const [clientData, setClientData] = useState<any>({});
    const [isGeneratingReport, setIsGeneratingReport] = useState(false);

    // Animation
    const fadeAnim = useRef(new Animated.Value(0)).current;
    const slideAnim = useRef(new Animated.Value(50)).current;

    // ScrollView reference for scroll-to-top functionality
    const scrollViewRef = useRef<ScrollView>(null);

    // Get current user data from AsyncStorage
    const getCurrentUser = async () => {
        try {
            const userDetailsString = await AsyncStorage.getItem("user");
            if (userDetailsString) {
                const userData = JSON.parse(userDetailsString);

                // Build full name from firstName and lastName
                let fullName = 'Unknown User';
                if (userData.firstName && userData.lastName) {
                    fullName = `${userData.firstName} ${userData.lastName}`;
                } else if (userData.firstName) {
                    fullName = userData.firstName;
                } else if (userData.lastName) {
                    fullName = userData.lastName;
                } else if (userData.name) {
                    fullName = userData.name;
                } else if (userData.username) {
                    fullName = userData.username;
                }

                // ✅ FIX: userId must only ever be the user's own _id — never the org clientId
                const user = {
                    userId: userData._id?.toString() || userData.id?.toString() || 'unknown',
                    fullName: fullName,
                };

                console.log('📝 Current User Loaded:', user);
                setCurrentUser(user);
                return user;
            }
        } catch (error) {
            console.error('Error getting user data:', error);
        }
        return null;
    };

    const fetchClientData = async () => {
        try {
            const clientId = await getClientId();
            if (clientId) {
                const res = await apiClient.get(`/api/client/details?clientId=${clientId}`);
                if (res.data && res.data.success) {
                    setClientData(res.data.data);
                }
            }
        } catch (error) {
            console.error('Error fetching client data:', error);
        }
    };

    // Load current user on mount
    useEffect(() => {
        getCurrentUser();
        fetchClientData();
    }, []);

    // State for date-based pagination
    const [dateGroups, setDateGroups] = useState<{ date: string, activities: any[], count: number }[]>([]);
    const [hasMoreDates, setHasMoreDates] = useState(false);
    const [nextDate, setNextDate] = useState<string | null>(null);
    const [loadingMore, setLoadingMore] = useState(false);

    // Date-based navigation state
    const [currentDate, setCurrentDate] = useState<string>(() => {
        // Always start with today's date
        return new Date().toLocaleDateString('en-CA');
    });
    const [availableDates, setAvailableDates] = useState<string[]>([]);
    const [hasNextDate, setHasNextDate] = useState(false);
    const [hasPrevDate, setHasPrevDate] = useState(false);

    // Date picker state
    const [showDatePicker, setShowDatePicker] = useState(false);
    const [selectedDate, setSelectedDate] = useState(new Date());

    const fetchActivities = async (showLoadingState = true, loadMore = false, targetDate?: string) => {
        console.log('🚀 fetchActivities CALLED');
        console.log('   - targetDate:', targetDate);
        console.log('   - currentDate:', currentDate);

        // Prevent duplicate calls
        if (isLoadingRef.current) {
            console.log('⏸️ Skipping fetch - already loading');
            return;
        }

        // Debounce
        const now = Date.now();
        const timeSinceLastLoad = now - lastLoadTimeRef.current;

        if (timeSinceLastLoad < DEBOUNCE_DELAY && lastLoadTimeRef.current > 0 && !loadMore) {
            console.log('⏸️ Skipping fetch - debounced');
            return;
        }
        lastLoadTimeRef.current = now;

        console.log('✅ Proceeding with fetch...');

        try {
            isLoadingRef.current = true;
            if (showLoadingState && !loadMore) {
                setLoading(true);
            }
            if (loadMore) {
                setLoadingMore(true);
            }
            setError(null);

            const clientId = await getClientId();
            console.log('Client ID:', clientId);

            if (!clientId) {
                console.error('❌ CRITICAL: Client ID not found!');
                throw new Error('Client ID not found - user may not be logged in');
            }

            console.log('✅ Client ID is valid, proceeding with API calls...');

            // ✅ FIX: Fetch all available contractors BEFORE the empty-day early return,
            // so the vendor filter list is populated even on dates with no activities.
            apiClient.get(`/api/materialActivity/contractors?clientId=${clientId}`)
                .then(res => {
                    console.log('📋 Fetched all unique contractors:', res.data);
                    if (res.data && res.data.success !== false) {
                        const contractors = res.data.data || [];
                        setAvailableVendors(contractors);
                    }
                })
                .catch(err => {
                    // Handle 404 gracefully - it just means no contractors exist for this client yet
                    if (err.response?.status === 404) {
                        console.log('📝 No contractors found for this client');
                        setAvailableVendors([]);
                    } else {
                        console.error('⚠️ Failed to fetch unique contractors:', err);
                    }
                });

            // Date-based navigation - fetch activities for specific date
            const dateToFetch = targetDate || currentDate;
            // If contractor filter is active, do NOT filter by date on the backend so we fetch all materials!
            const shouldFilterByDate = selectedVendors.length === 0;

            // Simplified API parameters - the API doesn't support date-based pagination
            const activityParams = new URLSearchParams({
                clientId,
                ...(shouldFilterByDate && targetDate && { targetDate: dateToFetch }) // Only add targetDate if specified
            });

            const materialParams = new URLSearchParams({
                clientId,
                ...(shouldFilterByDate && targetDate && { targetDate: dateToFetch }) // Only add targetDate if specified
            });

            const otherCostParams = new URLSearchParams({
                clientId,
                ...(shouldFilterByDate && targetDate && { targetDate: dateToFetch }) // Only add targetDate if specified
            });

            console.log('📅 Date-based navigation - fetching for date:', dateToFetch);

            console.log('API URLs:');
            console.log('  - Activity:', `${domain}/api/activity?${activityParams.toString()}`);
            console.log('  - Material Activity:', `${domain}/api/materialActivity?${materialParams.toString()}`);
            console.log('  - Other Cost Activity:', `${domain}/api/otherCostActivity?${otherCostParams.toString()}`);

            const resolvedPartnerIds = isStaff && user?._id
                ? await fetchActivePartnerProjectIds(String(user._id))
                : null;
            const allowPaymentsFetch = !isStaff || (resolvedPartnerIds ? resolvedPartnerIds.size > 0 : false);

            // Fetch all activities in parallel with enhanced error handling
            const [activityRes, materialActivityRes, otherCostActivityRes, paymentCommitmentRes, contractorRes] = await Promise.all([
                apiClient.get(`/api/activity?${activityParams.toString()}`)
                    .catch((err) => {
                        console.error('❌ Activity API Error Details:', err);
                        return { data: { success: false, data: { dateGroups: [], hasMoreDates: false, nextDate: null } } };
                    }),
                apiClient.get(`/api/materialActivity?${materialParams.toString()}`)
                    .catch((err) => {
                        console.error('❌ Material Activity API Error Details:', err);
                        return { data: { success: false, data: { dateGroups: [], hasMoreDates: false, nextDate: null } } };
                    }),
                apiClient.get(`/api/otherCostActivity?${otherCostParams.toString()}`)
                    .catch((err) => {
                        console.error('❌ Other Cost Activity API Error Details:', err);
                        return { data: { success: false, data: { dateGroups: [], hasMoreDates: false, nextDate: null } } };
                    }),
                !allowPaymentsFetch
                    ? Promise.resolve({ data: { success: true, data: [] } })
                    : apiClient.get(`/api/payment-commitment?clientId=${clientId}`)
                        .catch((err) => {
                            console.log('ℹ️ Payment Commitment API:', err.message);
                            return { data: { success: false, data: [] } };
                        }),
                !allowPaymentsFetch
                    ? Promise.resolve({ data: { success: true, data: [] } })
                    : apiClient.get(`/api/contractor?clientId=${clientId}`)
                        .catch((err) => {
                            console.log('ℹ️ Contractor List API:', err.message);
                            return { data: { success: false, data: [] } };
                        }),
            ]);

            console.log('\n--- API RESPONSES ---');
            console.log('Activity Response Success:', activityRes.data.success !== false);
            console.log('Material Activity Response Success:', materialActivityRes.data.success !== false);

            const activityData = activityRes.data as any;
            const materialData = materialActivityRes.data as any;
            const otherCostData = otherCostActivityRes.data as any;
            const pcmData = paymentCommitmentRes.data as any;
            const contractorApiData = contractorRes.data as any;

            if (pcmData && pcmData.success !== false) {
                const fetchedCommitments = Array.isArray(pcmData.data) ? pcmData.data : (Array.isArray(pcmData) ? pcmData : []);
                setPaymentCommitments(fetchedCommitments);
            }

            if (contractorApiData && contractorApiData.success !== false) {
                const fetchedContractors = Array.isArray(contractorApiData.data) ? contractorApiData.data : (Array.isArray(contractorApiData) ? contractorApiData : []);
                setContractorsList(fetchedContractors);
            }

            // Handle actual API response format - activities are returned directly
            const activityList = (activityData.success !== false)
                ? (activityData.data?.activities || activityData.activities || [])
                : [];
            const materialList = (materialData.success !== false)
                ? (materialData.data?.activities || materialData.activities || [])
                : [];
            const otherCostList = (otherCostData.success !== false)
                ? (otherCostData.data?.activities || otherCostData.activities || [])
                : [];

            console.log('\n--- ACTIVITY DATA ---');
            console.log('Target Date:', targetDate || currentDate);
            console.log('Activity List Length:', activityList.length);
            console.log('Material List Length:', materialList.length);

            // DEBUG: Log the actual activities content
            console.log('\n--- ACTIVITIES CONTENT DEBUG ---');
            console.log('Activity List Sample:');
            activityList.slice(0, 5).forEach((activity: any, index: number) => {
                console.log(`  Activity ${index + 1}: Category=${activity.category}, Action=${activity.action}, Date=${activity.date}, Description=${activity.description?.substring(0, 50)}...`);
            });
            console.log('Material List Sample:');
            materialList.slice(0, 3).forEach((material: any, index: number) => {
                console.log(`  Material ${index + 1}: Activity=${material.activity}, Date=${material.date || material.createdAt}`);
            });

            // DEBUG: Check what categories exist in the activities
            const categories = [...new Set(activityList.map((a: any) => a.category))];
            console.log('📊 Available activity categories:', categories);

            // Get available dates for navigation - extract unique dates from activities
            const activityDates = activityList.map((activity: any) => {
                const rawDate = activity.date || activity.createdAt;
                return rawDate ? new Date(rawDate).toLocaleDateString('en-CA') : null;
            }).filter(Boolean);

            const materialDates = materialList.map((material: any) => {
                const rawDate = material.date || material.createdAt;
                return rawDate ? new Date(rawDate).toLocaleDateString('en-CA') : null;
            }).filter(Boolean);

            const otherCostDates = otherCostList.map((otherCost: any) => {
                const rawDate = otherCost.date || otherCost.createdAt;
                return rawDate ? new Date(rawDate).toLocaleDateString('en-CA') : null;
            }).filter(Boolean);

            // Merge and sort all available dates
            const allAvailableDates = [...new Set([...activityDates, ...materialDates, ...otherCostDates])].sort((a, b) => b.localeCompare(a));
            setAvailableDates(allAvailableDates);

            // Update current date if targetDate was provided
            const finalDateToUse = targetDate || currentDate;
            if (targetDate) {
                setCurrentDate(targetDate);
            }

            // Check if there are previous/next dates available using the actual date being used
            // For navigation, we should allow going to any date, not just dates with activities
            const today = new Date().toLocaleDateString('en-CA');
            const [year, month, day] = finalDateToUse.split('-').map(Number);
            const currentDateObj = new Date(year, month - 1, day);
            const todayObj = new Date(today);

            // Allow navigation to previous dates (older dates)
            setHasPrevDate(true); // Always allow going to previous dates

            // Only allow navigation to future dates if there are activities on future dates, or if we're not on today
            if (finalDateToUse === today) {
                // If we're on today, only allow next if there are future dates with activities
                const futureDatesWithActivities = allAvailableDates.filter(date => date > today);
                setHasNextDate(futureDatesWithActivities.length > 0);
            } else if (finalDateToUse < today) {
                // If we're on a past date, allow going to more recent dates (including today)
                setHasNextDate(true);
            } else {
                // If we're somehow on a future date, allow going back
                setHasNextDate(false);
            }

            console.log('📅 Date Navigation State:');
            console.log('   - Final Date Used:', finalDateToUse);
            console.log('   - Today:', today);
            console.log('   - Available Dates:', allAvailableDates.length);
            console.log('   - Has Previous Date:', true);
            console.log('   - Has Next Date:', finalDateToUse < today);
            console.log('   - Available Dates Array:', allAvailableDates);

            // ✅ FIX: Filter activities for the target date using local timezone
            // Convert stored UTC timestamp to device's local date for comparison
            // If contractor filter is active, skip single-day client-side filtering to show all materials!
            const skipDayFilter = selectedVendors.length > 0;

            const filteredActivities = skipDayFilter
                ? activityList
                : activityList.filter((activity: any) => {
                    const rawDate = activity.date || activity.createdAt;
                    if (!rawDate) return false;
                    // 'en-CA' locale gives YYYY-MM-DD format — works for any timezone
                    const activityLocalDate = new Date(rawDate).toLocaleDateString('en-CA');
                    return activityLocalDate === finalDateToUse;
                });

            const filteredMaterials = skipDayFilter
                ? materialList
                : materialList.filter((material: any) => {
                    const rawDate = material.date || material.createdAt;
                    if (!rawDate) return false;
                    const materialLocalDate = new Date(rawDate).toLocaleDateString('en-CA');
                    return materialLocalDate === finalDateToUse;
                });

            // If contractor filter is active, hide non-material activities (other costs have no vendor)
            const filteredOtherCosts = skipDayFilter
                ? []
                : otherCostList.filter((otherCost: any) => {
                    const rawDate = otherCost.date || otherCost.createdAt;
                    if (!rawDate) return false;
                    const otherCostLocalDate = new Date(rawDate).toLocaleDateString('en-CA');
                    return otherCostLocalDate === finalDateToUse;
                });

            // If no activities found for current date, show empty state but keep navigation
            if (filteredActivities.length === 0 && filteredMaterials.length === 0 && filteredOtherCosts.length === 0) {
                console.log('📭 No activities found for date:', finalDateToUse);
                setDateGroups([]);
                setActivitiesRaw([]);
                setMaterialActivities([]);
                setOtherCostActivities([]);
                return;
            }

            // Create date groups from filtered activities
            const allDateGroups: { [date: string]: any[] } = {};

            // Add filtered activities
            filteredActivities.forEach((activity: any) => {
                const rawDate = activity.date || activity.createdAt;
                const activityDate = new Date(rawDate).toLocaleDateString('en-CA');
                if (!allDateGroups[activityDate]) {
                    allDateGroups[activityDate] = [];
                }
                allDateGroups[activityDate].push({ type: 'activity', data: activity, timestamp: activity.createdAt || activity.date });
            });

            // Add filtered materials
            filteredMaterials.forEach((material: any) => {
                const rawDate = material.date || material.createdAt;
                const materialDate = rawDate ? new Date(rawDate).toLocaleDateString('en-CA') : new Date().toLocaleDateString('en-CA');
                const timestamp = material.date || material.createdAt || new Date().toISOString();
                if (!allDateGroups[materialDate]) {
                    allDateGroups[materialDate] = [];
                }
                allDateGroups[materialDate].push({ type: 'material', data: material, timestamp });
            });

            // Add filtered other costs
            filteredOtherCosts.forEach((otherCost: any) => {
                const rawDate = otherCost.date || otherCost.createdAt;
                const otherCostDate = rawDate ? new Date(rawDate).toLocaleDateString('en-CA') : new Date().toLocaleDateString('en-CA');
                const timestamp = otherCost.date || otherCost.createdAt || new Date().toISOString();
                if (!allDateGroups[otherCostDate]) {
                    allDateGroups[otherCostDate] = [];
                }
                allDateGroups[otherCostDate].push({ type: 'other_cost', data: otherCost, timestamp });
            });

            // Convert to sorted array (should only be one date)
            const sortedDates = Object.keys(allDateGroups).sort((a, b) => b.localeCompare(a));
            const newDateGroups = sortedDates.map(date => ({
                date,
                activities: allDateGroups[date].sort((a, b) =>
                    new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime()
                ),
                count: allDateGroups[date].length
            }));

            // Always replace date groups for single date navigation
            setDateGroups(newDateGroups);

            // Also update legacy state for backward compatibility
            setActivitiesRaw(filteredActivities);
            setMaterialActivities(filteredMaterials);
            setOtherCostActivities(filteredOtherCosts);

            console.log('✅ Date navigation state updated');
            console.log('   - Date Groups:', newDateGroups.length);
            console.log('   - Activities:', filteredActivities.length);
            console.log('   - Materials:', filteredMaterials.length);

            // Update pagination state - handle nested data structure
            const hasMoreFromActivity = activityData.data?.hasMoreDates || activityData.hasMoreDates || false;
            const hasMoreFromMaterial = materialData.data?.hasMoreDates || materialData.hasMoreDates || false;
            const nextFromActivity = activityData.data?.nextDate || activityData.nextDate;
            const nextFromMaterial = materialData.data?.nextDate || materialData.nextDate;

            setHasMoreDates(hasMoreFromActivity || hasMoreFromMaterial);

            // Use the earliest next date
            let earliestNextDate = null;
            if (nextFromActivity && nextFromMaterial) {
                earliestNextDate = nextFromActivity < nextFromMaterial ? nextFromActivity : nextFromMaterial;
            } else if (nextFromActivity) {
                earliestNextDate = nextFromActivity;
            } else if (nextFromMaterial) {
                earliestNextDate = nextFromMaterial;
            }
            setNextDate(earliestNextDate);

            console.log('✅ Date-based pagination state updated');
            console.log('   - Date Groups:', newDateGroups.length);
            console.log('   - Has More:', hasMoreFromActivity || hasMoreFromMaterial);
            console.log('   - Next Date:', earliestNextDate);

        } catch (error) {
            console.error('Error fetching activities:', error);
            setError('Failed to load activities');
            // Ensure arrays are initialized even on error
            if (!loadMore) {
                setActivitiesRaw([]);
                setMaterialActivities([]);
                setOtherCostActivities([]);
                setDateGroups([]);
                setHasMoreDates(false);
                setNextDate(null);
            }
        } finally {
            isLoadingRef.current = false;
            setLoading(false);
            setLoadingMore(false);
        }
    };

    // ✅ FIX: Guard to prevent double useEffect on mount
    const isMountedRef = React.useRef(false);

    // Effect 1 — initial load only
    useEffect(() => {
        console.log('📱 NotificationPage mounted - calling fetchActivities()');
        isMountedRef.current = true;
        // For initial load, don't specify a target date - let the function determine the best starting date
        fetchActivities();
    }, []);

    // Effect 2 — fires on activeTab, materialSubTab, or selectedVendors change
    useEffect(() => {
        if (!isMountedRef.current) return; // ✅ Skip the initial render
        console.log('🔄 Tab or Filters changed - fetching activities');
        // If a contractor filter is active, we don't pass targetDate to fetch everything!
        const targetDateToPass = selectedVendors.length > 0 ? undefined : currentDate;
        fetchActivities(true, false, targetDateToPass);
    }, [activeTab, materialSubTab, selectedVendors]);

    // Date navigation functions
    const handlePreviousDay = async () => {
        if (hasPrevDate && !loading) {
            // Go to previous day (yesterday)
            const [year, month, day] = currentDate.split('-').map(Number);
            const currentDateObj = new Date(year, month - 1, day);
            currentDateObj.setDate(currentDateObj.getDate() - 1);
            const previousDate = currentDateObj.toLocaleDateString('en-CA');

            console.log('📅 Navigating to previous day:', previousDate);

            // Set loading state
            setLoading(true);

            try {
                await fetchActivities(false, false, previousDate);

                // Scroll to top AFTER content has loaded
                setTimeout(() => {
                    scrollViewRef.current?.scrollTo({
                        y: 0,
                        animated: true,
                    });
                }, 100); // Small delay to ensure content is rendered
            } finally {
                // Loading state will be cleared in fetchActivities finally block
            }
        }
    };

    const handleNextDay = async () => {
        if (hasNextDate && !loading) {
            // Go to next day (tomorrow, but not beyond today)
            const [year, month, day] = currentDate.split('-').map(Number);
            const currentDateObj = new Date(year, month - 1, day);
            currentDateObj.setDate(currentDateObj.getDate() + 1);
            const nextDate = currentDateObj.toLocaleDateString('en-CA');

            console.log('📅 Navigating to next day:', nextDate);

            // Set loading state
            setLoading(true);

            try {
                await fetchActivities(false, false, nextDate);

                // Scroll to top AFTER content has loaded
                setTimeout(() => {
                    scrollViewRef.current?.scrollTo({
                        y: 0,
                        animated: true,
                    });
                }, 100); // Small delay to ensure content is rendered
            } finally {
                // Loading state will be cleared in fetchActivities finally block
            }
        }
    };

    // Today in the device's local timezone, in the same YYYY-MM-DD shape as currentDate
    const todayIso = new Date().toLocaleDateString('en-CA');
    const isViewingToday = currentDate === todayIso;

    // The picker may reach today, or further out when activities already exist on a
    // future date (a bill dated ahead, for instance) — otherwise those days would be
    // visible to the next-day arrow but unreachable from the picker.
    const latestAvailableDate = availableDates.length > 0
        ? availableDates.reduce((latest, date) => (date > latest ? date : latest), todayIso)
        : todayIso;
    const pickerMaximumDate = new Date(latestAvailableDate + 'T00:00:00');

    // Jump back to today from wherever the user has navigated to
    const handleGoToToday = async () => {
        if (loading || isViewingToday) return;
        setLoading(true);
        await fetchActivities(false, false, todayIso);
        setTimeout(() => {
            scrollViewRef.current?.scrollTo({ y: 0, animated: true });
        }, 100);
    };

    // Handle date picker
    const handleDatePickerOpen = () => {
        // Set the picker to current viewing date
        const dateObj = new Date(currentDate + 'T00:00:00');
        setSelectedDate(dateObj);
        setShowDatePicker(true);
    };

    const handleDateChange = (event: any, date?: Date) => {
        if (event.type === 'dismissed') {
            setShowDatePicker(false);
            return;
        }

        if (date) {
            setSelectedDate(date);
            // On Android, picker closes automatically after selection
            if (event.type === 'set') {
                const dateString = date.toLocaleDateString('en-CA');
                console.log('📅 Date selected from picker:', dateString);
                setShowDatePicker(false);

                // Fetch activities for selected date
                setLoading(true);
                fetchActivities(false, false, dateString).finally(() => {
                    // Scroll to top after loading
                    setTimeout(() => {
                        scrollViewRef.current?.scrollTo({
                            y: 0,
                            animated: true,
                        });
                    }, 100);
                });
            }
        }
    };

    const handleLoadMore = async () => {
        // In date navigation mode, load more means go to previous day
        await handlePreviousDay();
    };

    const onRefresh = async () => {
        if (refreshing || isLoadingRef.current) {
            return;
        }

        setRefreshing(true);
        try {
            if (isStaff && user?._id) {
                await fetchActivePartnerProjectIds(String(user._id), { force: true });
            }
            // For date mode, refresh current date
            await fetchActivities(false, false, currentDate);
        } finally {
            setRefreshing(false);
        }
    };

    const generateVendorReport = async () => {
        if (selectedVendors.length === 0) return;
        setIsGeneratingReport(true);
        try {
            // Apply exactly the same filters as the UI
            let filtered = materialActivities;
            if (materialSubTab !== 'all') {
                filtered = filtered.filter(m => m.activity === materialSubTab);
            }
            // Vendor filter — keep only imported activities for the selected vendors
            filtered = filtered.filter(m =>
                m.activity === 'imported' &&
                selectedVendors.includes(m.contractor_name || '')
            );

            if (filtered.length === 0) {
                alert('No imported materials found for the selected vendor(s) to generate a report.');
                return;
            }

            const pdfGenerator = new PDFReportGenerator(clientData, currentUser);
            // Use the new vendor-focused PDF generator
            await pdfGenerator.generateVendorPDF(filtered, selectedVendors);

        } catch (error) {
            console.error('Failed to generate vendor report:', error);
            alert('Failed to generate report. Please try again.');
        } finally {
            setIsGeneratingReport(false);
        }
    };

    const getActivityIcon = (type: string, category: string) => {
        if (category === 'project') return { name: 'folder', color: Colors.primaryText };
        if (category === 'section') return { name: 'layers', color: Colors.primaryText };
        if (category === 'mini_section') return { name: 'grid', color: Colors.successText };
        if (category === 'phase') return { name: 'git-branch', color: Colors.textPrimary };
        if (category === 'staff') return { name: 'people', color: Colors.errorText };
        if (category === 'labor') return { name: 'hammer', color: Colors.warningText };
        if (category === 'material') return { name: 'cube', color: Colors.primaryText };
        if (category === 'equipment') return { name: 'construct', color: Colors.primaryText };
        if (category === 'other_cost') return { name: 'briefcase', color: Colors.primaryText };
        return { name: 'information-circle', color: Colors.textSecondary };
    };

    const getMaterialActivityIcon = (activity: 'imported' | 'used' | 'transferred') => {
        if (activity === 'imported') return { name: 'download', color: Colors.successText };
        if (activity === 'used') return { name: 'arrow-forward', color: Colors.errorText };
        return { name: 'swap-horizontal', color: Colors.primaryText }; // For transferred
    };

    const formatTimeAgo = (dateString: string | undefined | null) => {
        try {
            // Handle empty/null/undefined
            if (!dateString) {
                console.warn('Empty date string provided to formatTimeAgo');
                return 'Recently';
            }

            const date = new Date(dateString);

            // Check if date is valid
            if (isNaN(date.getTime())) {
                console.warn('Invalid date string:', dateString, 'Type:', typeof dateString);
                return 'Recently';
            }

            const now = new Date();
            const seconds = Math.floor((now.getTime() - date.getTime()) / 1000);

            // Handle future dates (shouldn't happen, but just in case)
            if (seconds < 0) {
                console.warn('Future date detected:', dateString);
                return 'Just now';
            }

            if (seconds < 60) return 'Just now';
            if (seconds < 3600) return `${Math.floor(seconds / 60)}m ago`;
            if (seconds < 86400) return `${Math.floor(seconds / 3600)}h ago`;
            if (seconds < 604800) return `${Math.floor(seconds / 86400)}d ago`;

            return date.toLocaleDateString('en-US', {
                month: 'short',
                day: 'numeric'
            });
        } catch (error) {
            console.error('Error formatting date:', dateString, error);
            return 'Recently';
        }
    };

    const renderActivityItem = (activity: Activity) => {
        const icon = getActivityIcon(activity.activityType, activity.category);

        const displayUser = activity.user?.fullName && activity.user.fullName !== 'Unknown User'
            ? activity.user
            : currentUser || { userId: 'unknown', fullName: 'Unknown User' };

        // Check if this is a labor or equipment activity
        const isLaborActivity = activity.category === 'labor';
        const isEquipmentActivity = activity.category === 'equipment';
        const isPhaseActivity = activity.category === 'phase';

        // Enhanced message for project updates with change details
        let enhancedMessage = activity.message;
        if (activity.activityType === 'project_updated' && activity.metadata?.changedData) {
            const changes = activity.metadata.changedData;
            if (Array.isArray(changes) && changes.length > 0) {
                const changeDetails = changes.map((change: any) => {
                    switch (change.field) {
                        case 'name':
                            return `Name: "${change.oldValue}" → "${change.newValue}"`;
                        case 'budget':
                            return `Budget: ₹${Number(change.oldValue).toLocaleString('en-IN')} → ₹${Number(change.newValue).toLocaleString('en-IN')}`;
                        case 'address':
                            return `Address updated`;
                        case 'description':
                            return `Description updated`;
                        default:
                            return `${change.field} changed`;
                    }
                }).join(' • ');

                enhancedMessage = `Changes: ${changeDetails}`;
            }
        }

        // Render labor/equipment activities with enhanced card design
        if (isLaborActivity || isEquipmentActivity) {
            const metadata = (activity as any).metadata || {};
            const laborEntries = metadata.laborEntries || [];
            const equipmentEntries = metadata.equipmentEntries || [];
            const entries = isLaborActivity ? laborEntries : equipmentEntries;
            const totalCost = metadata.totalCost || 0;

            return (
                <View key={activity._id} style={styles.materialActivityCard}>
                    <View style={styles.materialActivityGradient}>
                        {/* Header with activity type badge */}
                        <View style={styles.materialActivityHeader}>
                            <View style={[styles.activityBadge, { backgroundColor: BADGE_TONES[isLaborActivity ? 'labor' : 'equipment'].bg }]}>
                                <Ionicons name={icon.name as any} size={15} color={BADGE_TONES[isLaborActivity ? 'labor' : 'equipment'].fg} />
                                <Text style={[styles.activityBadgeText, { color: BADGE_TONES[isLaborActivity ? 'labor' : 'equipment'].fg }]}>
                                    {isLaborActivity ? 'Labor added' : 'Equipment added'}
                                </Text>
                            </View>
                            <Text style={styles.activityTimeNew}>{formatTimeAgo(activity.createdAt)}</Text>
                        </View>

                        {/* Project/Section Info */}
                        {(activity.projectName || activity.sectionName) && (
                            <View style={styles.projectInfo}>
                                {activity.projectName && (
                                    <View style={styles.projectInfoItem}>
                                        <Ionicons name="folder-outline" size={14} color={Colors.textSecondary} />
                                        <Text style={styles.projectInfoText}>{rawText(activity.projectName)}</Text>
                                    </View>
                                )}
                                {activity.sectionName && (
                                    <View style={styles.projectInfoItem}>
                                        <Ionicons name="layers-outline" size={14} color={Colors.textSecondary} />
                                        <Text style={styles.projectInfoText}>{rawText(activity.sectionName)}</Text>
                                    </View>
                                )}
                                {activity.miniSectionName && (
                                    <View style={styles.projectInfoItem}>
                                        <Ionicons name="grid-outline" size={14} color={Colors.textSecondary} />
                                        <Text style={styles.projectInfoText}>{rawText(activity.miniSectionName)}</Text>
                                    </View>
                                )}
                            </View>
                        )}

                        {/* Labor/Equipment Entries List */}
                        {entries.length > 0 && (
                            <View style={styles.materialsList}>
                                {entries.map((entry: any, index: number) => (
                                    <React.Fragment key={index}>
                                        <View style={styles.materialItem}>
                                            <View style={styles.materialIconSmall}>
                                                <Ionicons
                                                    name={isLaborActivity ? 'person-outline' : 'construct-outline'}
                                                    size={18}
                                                    color={Colors.textSecondary}
                                                />
                                            </View>
                                            <View style={styles.materialDetails}>
                                                <Text style={styles.materialName}>
                                                    {entry.type || rawText(entry.name)}
                                                </Text>
                                                <Text style={styles.materialQuantity}>
                                                    {isLaborActivity
                                                        ? `${entry.count} laborers${entry.perLaborCost > 0 ? ` • ₹${entry.perLaborCost.toLocaleString('en-IN')}/laborer` : ''}`
                                                        : `${entry.quantity || 1} ${entry.unit || 'unit'}`
                                                    }
                                                    {entry.totalCost > 0 && (
                                                        <Text style={styles.materialCost}>
                                                            {' '}• ₹{entry.totalCost.toLocaleString('en-IN')}
                                                        </Text>
                                                    )}
                                                </Text>
                                                {entry.category && (
                                                    <Text style={styles.laborCategory}>
                                                        {entry.category}
                                                    </Text>
                                                )}
                                            </View>
                                        </View>
                                        {entry.description ? (
                                            <View style={styles.laborDescriptionCard}>
                                                <View style={styles.laborDescriptionContent}>
                                                    <Ionicons name="document-text-outline" size={14} color={Colors.warningText} style={{ marginTop: 1 }} />
                                                    <View style={{ flex: 1 }}>
                                                        <Text style={styles.laborDescriptionLabel}>Work done</Text>
                                                        <Text style={styles.laborDescriptionText} numberOfLines={3}>{entry.description}</Text>
                                                    </View>
                                                </View>
                                            </View>
                                        ) : null}
                                    </React.Fragment>
                                ))}
                            </View>
                        )}

                        {/* Total Cost */}
                        {totalCost > 0 && (
                            <View style={styles.totalCostContainer}>
                                <Text style={styles.totalCostLabel}>Total Cost</Text>
                                <Text style={styles.totalCostValue}>
                                    ₹{totalCost.toLocaleString('en-IN')}
                                </Text>
                            </View>
                        )}

                        {/* Message - only show for non-labor activities */}
                        {!isLaborActivity && enhancedMessage && (
                            <View style={styles.messageContainer}>
                                <Ionicons name="chatbox-outline" size={14} color={Colors.textSecondary} />
                                <Text style={styles.messageText}>{enhancedMessage}</Text>
                            </View>
                        )}

                        {/* Footer with user info and time ago */}
                        <View style={styles.materialActivityFooter}>
                            <View style={styles.userInfo}>
                                <View style={styles.userAvatar}>
                                    <Text style={styles.userAvatarText}>
                                        {displayUser.fullName.charAt(0).toUpperCase()}
                                    </Text>
                                </View>
                                <Text style={styles.userName}>{rawText(displayUser.fullName)}</Text>
                            </View>
                        </View>
                    </View>
                </View>
            );
        }

        // Render phase activities (active phase switch / phase / sub-phase progress) with an
        // enhanced card, matching the visual treatment material/labor/equipment activities get.
        if (isPhaseActivity) {
            const meta = (activity as any).metadata || {};
            const isPhaseChange = activity.activityType === 'phase_changed';
            const isSubPhaseProgress = activity.activityType === 'sub_phase_progress_updated';
            const badgeIcon = isPhaseChange ? 'git-branch' : 'trending-up';
            const badgeLabel = isPhaseChange
                ? 'Phase changed'
                : isSubPhaseProgress
                    ? 'Sub-phase progress'
                    : 'Phase progress';
            const progressLabel = isSubPhaseProgress && meta.subPhaseName
                ? `${meta.phaseName} → ${meta.subPhaseName}`
                : meta.phaseName;
            const isProgressComplete = meta.newProgress === 100;
            // Light, flat (non-gradient) accent colors per element so the card has variety
            // without looking loud.
            const badgeBg = isPhaseChange ? Colors.purpleLight : Colors.warningBorder;
            const badgeColor = isPhaseChange ? Colors.purpleText : Colors.warningText;
            const fromColor = Colors.textTertiary;
            const toColor = Colors.successText;
            const progressValueColor = isProgressComplete ? Colors.successText : Colors.warningText;
            const progressBarColor = isProgressComplete ? Colors.success : Colors.warning;
            const avatarColor = '#E0E7FF';

            return (
                <View key={activity._id} style={styles.materialActivityCard}>
                    <View style={styles.materialActivityGradient}>
                        <View style={styles.materialActivityHeader}>
                            <View style={[
                                styles.activityBadge,
                                { backgroundColor: badgeBg }
                            ]}>
                                <Ionicons name={badgeIcon as any} size={16} color={badgeColor} />
                                <Text style={[styles.activityBadgeText, { color: badgeColor }]}>
                                    {badgeLabel}
                                </Text>
                            </View>
                            <Text style={styles.activityTimeNew}>{formatTimeAgo(activity.createdAt)}</Text>
                        </View>

                        {(activity.projectName || activity.sectionName || activity.miniSectionName) && (
                            <View style={styles.projectInfo}>
                                {activity.projectName && (
                                    <View style={styles.projectInfoItem}>
                                        <Ionicons name="folder-outline" size={14} color={Colors.textSecondary} />
                                        <Text style={styles.projectInfoText}>{rawText(activity.projectName)}</Text>
                                    </View>
                                )}
                                {activity.sectionName && (
                                    <View style={styles.projectInfoItem}>
                                        <Ionicons name="layers-outline" size={14} color={Colors.textSecondary} />
                                        <Text style={styles.projectInfoText}>{rawText(activity.sectionName)}</Text>
                                    </View>
                                )}
                                {activity.miniSectionName && (
                                    <View style={styles.projectInfoItem}>
                                        <Ionicons name="grid-outline" size={14} color={Colors.textSecondary} />
                                        <Text style={styles.projectInfoText}>{rawText(activity.miniSectionName)}</Text>
                                    </View>
                                )}
                            </View>
                        )}

                        {isPhaseChange ? (
                            <View style={styles.transferDetailsContainer}>
                                <View style={styles.transferRoute}>
                                    <View style={styles.transferProject}>
                                        <Ionicons name="ellipse-outline" size={16} color={fromColor} />
                                        <Text style={styles.transferProjectName}>
                                            {meta.fromPhaseName || 'None'}
                                        </Text>
                                    </View>
                                    <Ionicons name="arrow-forward" size={16} color={Colors.textSecondary} />
                                    <View style={styles.transferProject}>
                                        <Ionicons name="checkmark-circle" size={16} color={toColor} />
                                        <Text style={styles.transferProjectName}>
                                            {meta.toPhaseName || 'Unlinked'}
                                        </Text>
                                    </View>
                                </View>
                            </View>
                        ) : (
                            <>
                                <View style={styles.phaseProgressContainer}>
                                    <Text style={styles.phaseProgressLabel} numberOfLines={1}>
                                        {progressLabel}
                                    </Text>
                                    <Text style={[styles.phaseProgressValue, { color: progressValueColor }]}>
                                        {meta.oldProgress}% → {meta.newProgress}%
                                    </Text>
                                </View>
                                <View style={styles.phaseProgressBarTrack}>
                                    <View style={[
                                        styles.phaseProgressBarFill,
                                        { width: `${meta.newProgress || 0}%` as any, backgroundColor: progressBarColor }
                                    ]} />
                                </View>
                            </>
                        )}

                        {/* Message */}
                        {activity.message && (
                            <View style={styles.messageContainer}>
                                <Ionicons name="chatbox-outline" size={14} color={Colors.textSecondary} />
                                <Text style={styles.messageText}>{activity.message}</Text>
                            </View>
                        )}

                        {/* Footer with user info and time ago */}
                        <View style={styles.materialActivityFooter}>
                            <View style={styles.userInfo}>
                                <View style={[styles.userAvatar, { backgroundColor: avatarColor }]}>
                                    <Text style={[styles.userAvatarText, { color: Colors.primaryText }]}>
                                        {displayUser.fullName.charAt(0).toUpperCase()}
                                    </Text>
                                </View>
                                <Text style={styles.userName}>{rawText(displayUser.fullName)}</Text>
                            </View>
                        </View>
                    </View>
                </View>
            );
        }

        // Regular activity card for other types. A material order event opens its order.
        const orderId = activity.metadata?.kind === 'material_order' ? activity.metadata.orderId : undefined;
        const orderNo = orderId ? activity.metadata?.orderNo : undefined;
        return (
            <Pressable
                key={activity._id}
                disabled={!orderId}
                onPress={orderId ? () => router.push(orderHref(String(orderId))) : undefined}
                style={({ pressed }) => [styles.activityItemNew, pressed && styles.activityItemPressedNew]}
                accessibilityRole={orderId ? 'button' : undefined}
                accessibilityLabel={tr(orderId ? `${activity.description}. Opens order ${orderNo ?? ''}` : undefined)}
            >
                <View style={[styles.iconContainerNew, { backgroundColor: `${icon.color}1A` }]}>
                    <Ionicons name={icon.name as any} size={22} color={icon.color} />
                </View>

                <View style={styles.activityContentNew}>
                    <View style={styles.activityHeaderNew}>
                        <Text style={styles.activityDescriptionNew}>{activity.description}</Text>
                        <View style={styles.categoryBadgeNew}>
                            <Text style={styles.categoryBadgeTextNew}>
                                {activity.category.replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase())}
                            </Text>
                        </View>
                    </View>

                    {enhancedMessage && (
                        <Text style={styles.activityMessageNew}>{enhancedMessage}</Text>
                    )}

                    {!!orderId && (
                        <View style={styles.orderLinkNew}>
                            <Ionicons name="receipt-outline" size={16} color={Colors.primaryText} />
                            <Text style={styles.orderLinkTextNew} numberOfLines={1}>
                                View order{orderNo ? ` ${orderNo}` : ''}
                            </Text>
                            <Ionicons name="chevron-forward" size={16} color={Colors.primaryText} />
                        </View>
                    )}

                    <View style={styles.activityFooterNew}>
                        <View style={styles.userInfoNew}>
                            <View style={[styles.userAvatarNew, { backgroundColor: `${icon.color}1A` }]}>
                                <Text style={[styles.userAvatarTextNew, { color: icon.color }]}>
                                    {displayUser.fullName.charAt(0).toUpperCase()}
                                </Text>
                            </View>
                            <Text style={styles.userNameNew}>{rawText(displayUser.fullName)}</Text>
                        </View>
                        <Text style={styles.activityTimeNew}>{formatTimeAgo(activity.createdAt)}</Text>
                    </View>
                </View>
            </Pressable>
        );
    };

    const getMaterialIcon = (materialName: string) => {
        const materialMap: { [key: string]: { icon: string; color: string } } = {
            'cement': { icon: 'cube-outline', color: Colors.primaryText },
            'brick': { icon: 'square-outline', color: Colors.errorText },
            'steel': { icon: 'barbell-outline', color: Colors.textSecondary },
            'sand': { icon: 'layers-outline', color: Colors.warningText },
            'gravel': { icon: 'diamond-outline', color: Colors.successText },
            'concrete': { icon: 'cube', color: Colors.primaryText },
            'wood': { icon: 'leaf-outline', color: Colors.successText },
            'paint': { icon: 'color-palette-outline', color: Colors.pinkText },
            'tile': { icon: 'grid-outline', color: Colors.tealText },
            'pipe': { icon: 'ellipse-outline', color: Colors.primaryText },
        };

        const lowerName = materialName.toLowerCase();
        for (const [key, value] of Object.entries(materialMap)) {
            if (lowerName.includes(key)) {
                return value;
            }
        }
        return { icon: 'cube-outline', color: Colors.textSecondary };
    };

    const renderMaterialActivityItem = (activity: MaterialActivity) => {
        const icon = getMaterialActivityIcon(activity.activity);
        // Fix: Just sum up the cost field (which should already be the total cost per material)
        // Don't multiply by quantity again since cost field already represents total cost
        const totalCost = activity.materials.reduce((sum, m) => sum + (m.cost || 0), 0);
        const materialCount = activity.materials.length;
        const isImported = activity.activity === 'imported';
        const isUsed = activity.activity === 'used';
        const isTransferred = activity.activity === 'transferred';

        // Use activity user or fallback to current user
        const displayUser = activity.user?.fullName && activity.user.fullName !== 'Unknown User'
            ? activity.user
            : currentUser || { userId: 'unknown', fullName: 'Unknown User' };

        // 🧾 Vendor bill photos. Prefer the batch-level list the API mirrors up;
        // fall back to the materials' own bills for activities written before that.
        const billUrls = Array.from(
            new Set(
                (activity.billImages && activity.billImages.length > 0
                    ? activity.billImages
                    : activity.materials.flatMap((m) => m.billImages || [])
                )
                    .map((b) => b?.url)
                    .filter((url): url is string => typeof url === 'string' && !!url)
            )
        );

        return (
            <View key={activity._id} style={styles.materialActivityCard}>
                <View style={styles.materialActivityGradient}>
                    {/* Header with activity type badge */}
                    <View style={styles.materialActivityHeader}>
                        <View style={[styles.activityBadge, { backgroundColor: BADGE_TONES[isImported ? 'imported' : isUsed ? 'used' : 'transferred'].bg }]}>
                            <Ionicons name={icon.name as any} size={15} color={BADGE_TONES[isImported ? 'imported' : isUsed ? 'used' : 'transferred'].fg} />
                            <Text style={[styles.activityBadgeText, { color: BADGE_TONES[isImported ? 'imported' : isUsed ? 'used' : 'transferred'].fg }]}>
                                {isImported ? 'Imported' : isUsed ? 'Used' : 'Transferred'}
                            </Text>
                        </View>
                        <Text style={styles.activityTimeNew}>{formatTimeAgo(activity.date || activity.createdAt)}</Text>
                    </View>

                    {/* Project/Section Info */}
                    {(activity.projectName || activity.sectionName) && (
                        <View style={styles.projectInfo}>
                            {activity.projectName && (
                                <View style={styles.projectInfoItem}>
                                    <Ionicons name="folder-outline" size={14} color={Colors.textSecondary} />
                                    <Text style={styles.projectInfoText}>{rawText(activity.projectName)}</Text>
                                </View>
                            )}
                            {activity.sectionName && (
                                <View style={styles.projectInfoItem}>
                                    <Ionicons name="layers-outline" size={14} color={Colors.textSecondary} />
                                    <Text style={styles.projectInfoText}>{rawText(activity.sectionName)}</Text>
                                </View>
                            )}
                            {activity.miniSectionName && (
                                <View style={styles.projectInfoItem}>
                                    <Ionicons name="grid-outline" size={14} color={Colors.textSecondary} />
                                    <Text style={styles.projectInfoText}>{rawText(activity.miniSectionName)}</Text>
                                </View>
                            )}
                        </View>
                    )}

                    {/* Transfer Details - Only show for transferred activities */}
                    {isTransferred && activity.transferDetails && (
                        <View style={styles.transferDetailsContainer}>
                            <View style={styles.transferRoute}>
                                <View style={styles.transferProject}>
                                    <Ionicons name="folder" size={16} color={Colors.primaryText} />
                                    <Text style={styles.transferProjectName}>
                                        {rawText(activity.transferDetails.fromProject.name)}
                                    </Text>
                                </View>
                                <Ionicons name="arrow-forward" size={16} color={Colors.textSecondary} />
                                <View style={styles.transferProject}>
                                    <Ionicons name="folder" size={16} color={Colors.successText} />
                                    <Text style={styles.transferProjectName}>
                                        {rawText(activity.transferDetails.toProject.name)}
                                    </Text>
                                </View>
                            </View>
                        </View>
                    )}

                    {/* Contractor Name - Show if available */}
                    {activity.contractor_name && (
                        <View style={styles.contractorInfoContainer}>
                            <View style={styles.contractorInfoItem}>
                                <Ionicons name="person-outline" size={14} color={Colors.primaryText} />
                                <Text style={styles.contractorLabel}>Contractor:</Text>
                                <Text style={styles.contractorName}>{rawText(activity.contractor_name)}</Text>
                            </View>
                        </View>
                    )}

                    {/* Materials List */}
                    <View style={styles.materialsList}>
                        {activity.materials.map((material, index) => {
                            const matIcon = getMaterialIcon(material.name);
                            return (
                                <View key={index} style={styles.materialItem}>
                                    {/* The icon's shape still hints at the material; one neutral
                                        tint keeps colour free to mean status */}
                                    <View style={styles.materialIconSmall}>
                                        <Ionicons
                                            name={matIcon.icon as any}
                                            size={18}
                                            color={Colors.textSecondary}
                                        />
                                    </View>
                                    <View style={styles.materialDetails}>
                                        <Text style={styles.materialName}>{rawText(material.name)}</Text>
                                        <Text style={styles.materialQuantity}>
                                            {material.qnt} {material.unit}
                                            {material.cost > 0 && (
                                                <Text style={styles.materialCost}>
                                                    {' '}• ₹{material.cost.toLocaleString('en-IN')}
                                                </Text>
                                            )}
                                        </Text>
                                    </View>
                                </View>
                            );
                        })}
                    </View>

                    {/* Total Cost */}
                    {totalCost > 0 && (
                        <View style={styles.totalCostContainer}>
                            <Text style={styles.totalCostLabel}>Total Cost</Text>
                            <Text style={styles.totalCostValue}>
                                ₹{totalCost.toLocaleString('en-IN')}
                            </Text>
                        </View>
                    )}

                    {/* Message */}
                    {activity.message && (
                        <View style={styles.messageContainer}>
                            <Ionicons name="chatbox-outline" size={14} color={Colors.textSecondary} />
                            <Text style={styles.messageText}>{activity.message}</Text>
                        </View>
                    )}

                    {/* 🧾 Vendor bill — tap a thumbnail to open it full screen */}
                    {billUrls.length > 0 && (
                        <View style={styles.billContainer}>
                            <View style={styles.billHeaderRow}>
                                <Ionicons name="receipt-outline" size={14} color={Colors.primaryText} />
                                <Text style={styles.billHeaderText}>
                                    Bill{billUrls.length > 1 ? `s (${billUrls.length})` : ''}
                                </Text>
                                <TouchableOpacity
                                    style={styles.billViewAllBtn}
                                    hitSlop={10}
                                    onPress={() => setBillViewer({ images: billUrls, index: 0 })}
                                    activeOpacity={0.7}
                                >
                                    <Text style={styles.billViewAllText}>View bill</Text>
                                    <Ionicons name="chevron-forward" size={13} color={Colors.primaryText} />
                                </TouchableOpacity>
                            </View>
                            <View style={styles.billThumbRow}>
                                {billUrls.map((url, index) => (
                                    <TouchableOpacity
                                        key={url}
                                        onPress={() => setBillViewer({ images: billUrls, index })}
                                        activeOpacity={0.8}
                                    >
                                        <Image
                                            source={{ uri: url }}
                                            style={styles.billThumb}
                                            resizeMode="cover"
                                        />
                                    </TouchableOpacity>
                                ))}
                            </View>
                        </View>
                    )}

                    {/* Footer with user info and time ago */}
                    <View style={styles.materialActivityFooter}>
                        <View style={styles.userInfo}>
                            <View style={styles.userAvatar}>
                                <Text style={styles.userAvatarText}>
                                    {displayUser.fullName.charAt(0).toUpperCase()}
                                </Text>
                            </View>
                            <Text style={styles.userName}>{rawText(displayUser.fullName)}</Text>
                        </View>
                    </View>
                </View>
            </View>
        );
    };

    const renderOtherCostActivityItem = (activity: OtherCostActivity) => {
        const icon = { name: 'briefcase', color: Colors.primaryText };
        const totalCost = activity.otherCosts.reduce((sum, o) => sum + (o.totalCost || 0), 0);
        const costCount = activity.otherCosts.length;

        const displayUser = activity.user?.fullName && activity.user.fullName !== 'Unknown User'
            ? activity.user
            : currentUser || { userId: 'unknown', fullName: 'Unknown User' };

        return (
            <View key={activity._id} style={styles.materialActivityCard}>
                <View style={styles.materialActivityGradient}>
                    {/* Header with activity type badge */}
                    <View style={styles.materialActivityHeader}>
                        <View style={[styles.activityBadge, { backgroundColor: BADGE_TONES.other.bg }]}>
                            <Ionicons name={icon.name as any} size={15} color={BADGE_TONES.other.fg} />
                            <Text style={[styles.activityBadgeText, { color: BADGE_TONES.other.fg }]}>
                                Other cost added
                            </Text>
                        </View>
                        <Text style={styles.activityTimeNew}>{formatTimeAgo(activity.date || activity.createdAt)}</Text>
                    </View>

                    {/* Project/Section Info */}
                    {(activity.projectName || activity.sectionName) && (
                        <View style={styles.projectInfo}>
                            {activity.projectName && (
                                <View style={styles.projectInfoItem}>
                                    <Ionicons name="folder-outline" size={14} color={Colors.textSecondary} />
                                    <Text style={styles.projectInfoText}>{rawText(activity.projectName)}</Text>
                                </View>
                            )}
                            {activity.sectionName && (
                                <View style={styles.projectInfoItem}>
                                    <Ionicons name="layers-outline" size={14} color={Colors.textSecondary} />
                                    <Text style={styles.projectInfoText}>{rawText(activity.sectionName)}</Text>
                                </View>
                            )}
                            {activity.miniSectionName && (
                                <View style={styles.projectInfoItem}>
                                    <Ionicons name="grid-outline" size={14} color={Colors.textSecondary} />
                                    <Text style={styles.projectInfoText}>{rawText(activity.miniSectionName)}</Text>
                                </View>
                            )}
                        </View>
                    )}

                    {/* Other Costs List */}
                    <View style={styles.materialsList}>
                        {activity.otherCosts.map((cost, index) => (
                            <View key={index} style={styles.materialItem}>
                                <View style={styles.materialIconSmall}>
                                    <Ionicons
                                        name="briefcase-outline"
                                        size={18}
                                        color={Colors.textSecondary}
                                    />
                                </View>
                                <View style={styles.materialDetails}>
                                    <Text style={styles.materialName}>{rawText(cost.name)}</Text>
                                    <Text style={styles.materialQuantity}>
                                        {cost.quantity} {cost.unit}
                                        {cost.totalCost > 0 && (
                                            <Text style={styles.materialCost}>
                                                {' '}• ₹{cost.totalCost.toLocaleString('en-IN')}
                                            </Text>
                                        )}
                                    </Text>
                                    {cost.category && (
                                        <Text style={styles.laborCategory}>
                                            {cost.category}
                                        </Text>
                                    )}
                                </View>
                            </View>
                        ))}
                    </View>

                    {/* Total Cost */}
                    {totalCost > 0 && (
                        <View style={styles.totalCostContainer}>
                            <Text style={styles.totalCostLabel}>Total Cost</Text>
                            <Text style={styles.totalCostValue}>
                                ₹{totalCost.toLocaleString('en-IN')}
                            </Text>
                        </View>
                    )}

                    {/* Message */}
                    {activity.message && (
                        <View style={styles.messageContainer}>
                            <Ionicons name="chatbox-outline" size={14} color={Colors.textSecondary} />
                            <Text style={styles.messageText}>{activity.message}</Text>
                        </View>
                    )}

                    {/* Footer with user info and time ago */}
                    <View style={styles.materialActivityFooter}>
                        <View style={styles.userInfo}>
                            <View style={styles.userAvatar}>
                                <Text style={styles.userAvatarText}>
                                    {displayUser.fullName.charAt(0).toUpperCase()}
                                </Text>
                            </View>
                            <Text style={styles.userName}>{rawText(displayUser.fullName)}</Text>
                        </View>
                    </View>
                </View>
            </View>
        );
    };

    const getCombinedActivities = () => {
        const combined: { type: 'activity' | 'material' | 'other_cost'; data: Activity | MaterialActivity | OtherCostActivity; timestamp: string }[] = [];

        // Safely iterate over activities (ensure it's an array)
        if (Array.isArray(activities)) {
            activities.forEach(a => {
                combined.push({ type: 'activity', data: a, timestamp: a.createdAt });
            });
        }

        // Safely iterate over material activities (ensure it's an array)
        if (Array.isArray(materialActivities)) {
            materialActivities.forEach(m => {
                const timestamp: string = m.date || m.createdAt || new Date().toISOString();
                combined.push({ type: 'material' as const, data: m, timestamp });
            });
        }

        // Safely iterate over other cost activities (ensure it's an array)
        if (Array.isArray(otherCostActivities)) {
            otherCostActivities.forEach(o => {
                const timestamp: string = o.date || o.createdAt || new Date().toISOString();
                combined.push({ type: 'other_cost' as const, data: o, timestamp });
            });
        }

        // Sort by timestamp descending
        combined.sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());

        return combined;
    };

    // ⚠️ Warnings & Pending Payments Data Processing
    const warningItems = React.useMemo(() => {
        if (isStaff && partnerProjectIds.size === 0) return [];
        const isAllowedProject = (projectIdValue: unknown) => {
            if (!isStaff) return true;
            const pid =
                projectIdValue && typeof projectIdValue === 'object' && '_id' in (projectIdValue as any)
                    ? String((projectIdValue as any)._id || '')
                    : String(projectIdValue || '');
            return Boolean(pid && partnerProjectIds.has(pid));
        };

        const list: WarningItem[] = [];
        const processedKeys = new Set<string>();

        // 1. Process explicit Payment Commitment records from backend API
        if (Array.isArray(paymentCommitments)) {
            paymentCommitments.forEach((pcm) => {
                if (!isAllowedProject(pcm.projectId)) return;
                if (pcm.status === 'resolved' && !paidWarningIds.includes(`pcm_${pcm._id}`)) return;

                const isContractor = pcm.entityType === 'contractor';
                const category: WarningItem['category'] = isContractor ? 'contractor' : 'material_vendor';
                const categoryLabel = isContractor ? 'Contractor Payment Commitment' : 'Material Vendor Commitment';
                const warnId = `pcm_${pcm._id}`;
                processedKeys.add(warnId);

                const dateStr = pcm.commitmentDate || pcm.dueDate;
                let isUrgent = false;
                let isOverdue = pcm.status === 'overdue';
                let dueTimingText = '';

                if (dateStr) {
                    const dueTime = new Date(dateStr).getTime();
                    if (!isNaN(dueTime)) {
                        const now = new Date();
                        const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
                        const diffMs = dueTime - startOfToday;
                        const diffDays = Math.ceil(diffMs / (1000 * 60 * 60 * 24));

                        if (diffDays < 0) {
                            isOverdue = true;
                            isUrgent = true;
                            dueTimingText = 'overdue';
                        } else if (diffDays === 0) {
                            isUrgent = true;
                            dueTimingText = 'due today';
                        } else if (diffDays <= 3) {
                            isUrgent = true;
                            dueTimingText = `due in ${diffDays} day${diffDays === 1 ? '' : 's'}`;
                        } else {
                            isUrgent = false;
                            dueTimingText = `due in ${diffDays} days`;
                        }
                    } else {
                        isUrgent = true;
                    }
                } else {
                    isUrgent = true;
                }

                const priority: WarningItem['priority'] = isUrgent ? 'high' : 'medium';
                const formattedDueDate = pcm.commitmentDate ? new Date(pcm.commitmentDate).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : undefined;

                list.push({
                    id: warnId,
                    title: pcm.entityLabel || (isContractor ? `Contractor Commitment: ${pcm.vendorName || 'Pending'}` : `Material Bill Commitment: ${pcm.vendorName || 'Pending'}`),
                    category,
                    categoryLabel,
                    vendorName: pcm.vendorName || pcm.entityLabel || 'Vendor / Contractor',
                    projectName: pcm.projectName || 'Project',
                    amount: pcm.amountDue || pcm.totalCost || 0,
                    dueDate: formattedDueDate,
                    createdAt: pcm.createdAt || pcm.commitmentDate,
                    priority,
                    status: paidWarningIds.includes(warnId) ? 'paid' : isOverdue ? 'overdue' : 'pending',
                    description: `Promised payment commitment of ₹${(pcm.amountDue || 0).toLocaleString('en-IN')}${formattedDueDate ? ` (${dueTimingText ? dueTimingText : `due on ${formattedDueDate}`})` : ''}.`
                });
            });
        }

        // 2. Process real Contractor records with unpaid balances from backend API
        if (Array.isArray(contractorsList)) {
            contractorsList.forEach((contractor) => {
                if (!isAllowedProject(contractor.projectId)) return;
                // No amounts for this user: no balance to warn about
                if (contractAmountsHidden(contractor)) return;
                const totalAmt = contractor.totalAmount || contractor.usedAmount || 0;
                const paidAmt = contractor.totalPaid || 0;
                const pendingBal = totalAmt - paidAmt;

                if (pendingBal > 0) {
                    const warnId = `cnt_${contractor._id}`;
                    if (!processedKeys.has(warnId)) {
                        processedKeys.add(warnId);
                        const staffName = contractor.staffId
                            ? `${contractor.staffId.firstName || ''} ${contractor.staffId.lastName || ''}`.trim()
                            : 'Contractor';

                        list.push({
                            id: warnId,
                            title: `Contractor Balance Pending: ${staffName}`,
                            category: 'contractor',
                            categoryLabel: 'Contractor Payment Pending',
                            vendorName: staffName,
                            projectName: 'Project Contractor',
                            amount: pendingBal,
                            createdAt: contractor.createdAt || new Date().toISOString(),
                            priority: pendingBal > 50000 ? 'high' : 'medium',
                            status: paidWarningIds.includes(warnId) ? 'paid' : 'pending',
                            description: `Pending contract balance of ₹${pendingBal.toLocaleString('en-IN')} (Total: ₹${totalAmt.toLocaleString('en-IN')}, Paid: ₹${paidAmt.toLocaleString('en-IN')}).`
                        });
                    }
                }
            });
        }

        // 3. Process otherCostActivities from backend
        if (Array.isArray(otherCostActivities)) {
            otherCostActivities.forEach(oc => {
                if (!isAllowedProject(oc.projectId)) return;
                const pendingCosts = oc.otherCosts?.filter(item =>
                    !item.status || item.status.toLowerCase().includes('pending') || item.status.toLowerCase().includes('unpaid')
                ) || [];

                const costsToProcess = pendingCosts.length > 0 ? pendingCosts : (oc.otherCosts || []);

                costsToProcess.forEach((item, idx) => {
                    const itemCat = (item.category || '').toLowerCase();
                    const itemName = (item.name || '').toLowerCase();
                    let category: WarningItem['category'] = 'other';
                    let categoryLabel = 'Other Cost Pending';

                    if (itemCat.includes('contractor') || itemName.includes('contractor')) {
                        category = 'contractor';
                        categoryLabel = 'Contractor Payment Pending';
                    } else if (itemCat.includes('material') || itemCat.includes('vendor') || itemName.includes('vendor') || itemName.includes('material')) {
                        category = 'material_vendor';
                        categoryLabel = 'Material Vendor Payment Pending';
                    } else if (itemCat.includes('labor') || itemCat.includes('labour') || itemCat.includes('wage') || itemName.includes('labor')) {
                        category = 'labor';
                        categoryLabel = 'Labor Wage Pending';
                    } else if (itemCat.includes('equipment') || itemCat.includes('machinery') || itemCat.includes('tool') || itemName.includes('equipment')) {
                        category = 'equipment';
                        categoryLabel = 'Equipment Charge Pending';
                    }

                    const itemAmount = item.totalCost || (item.quantity * item.unitCost) || 0;
                    const warnId = `oc_${oc._id}_${idx}`;

                    if (!processedKeys.has(warnId)) {
                        processedKeys.add(warnId);
                        list.push({
                            id: warnId,
                            title: item.name ? `${categoryLabel}: ${item.name}` : categoryLabel,
                            category,
                            categoryLabel,
                            vendorName: oc.user?.fullName || item.name || 'Contractor / Vendor',
                            projectName: oc.projectName || 'Project',
                            sectionName: oc.sectionName,
                            amount: itemAmount,
                            createdAt: oc.date || oc.createdAt,
                            priority: itemAmount > 15000 ? 'high' : 'medium',
                            status: paidWarningIds.includes(warnId) ? 'paid' : 'pending',
                            description: `Pending balance for ${item.name || 'work'} (${item.quantity || 1} ${item.unit || 'unit'})`
                        });
                    }
                });
            });
        }

        // 4. Process materialActivities from backend
        if (Array.isArray(materialActivities)) {
            materialActivities.forEach((ma) => {
                if (!isAllowedProject(ma.projectId)) return;
                if (ma.contractor_name || (ma.materials && ma.materials.some(m => m.contractor_name || m.cost > 0))) {
                    const totalMatCost = ma.materials ? ma.materials.reduce((sum, m) => sum + ((m.cost || 0) * (m.qnt || 1)), 0) : 0;
                    const vendor = ma.contractor_name || ma.materials?.find(m => m.contractor_name)?.contractor_name || 'Material Supplier';
                    const matNames = ma.materials?.map(m => m.name).join(', ') || 'Materials';
                    const warnId = `mat_${ma._id}`;

                    if (!processedKeys.has(warnId)) {
                        processedKeys.add(warnId);
                        list.push({
                            id: warnId,
                            title: `Material Vendor Payment Pending: ${vendor}`,
                            category: 'material_vendor',
                            categoryLabel: 'Material Vendor Payment Pending',
                            vendorName: vendor,
                            projectName: ma.projectName || 'Project',
                            sectionName: ma.sectionName,
                            amount: totalMatCost,
                            createdAt: ma.date || ma.createdAt,
                            priority: totalMatCost > 20000 ? 'high' : 'medium',
                            status: paidWarningIds.includes(warnId) ? 'paid' : 'pending',
                            description: `Pending payment for material batch containing: ${matNames}`
                        });
                    }
                }
            });
        }

        // Only add default static placeholders for admins when ZERO backend warning items exist
        if (!isStaff && list.length === 0) {
            const defaultWarnings: WarningItem[] = [
                {
                    id: 'def_contractor_1',
                    title: 'Contractor Milestone Payment Pending',
                    category: 'contractor',
                    categoryLabel: 'Contractor Payment Pending',
                    vendorName: 'Apex Civil Contractors',
                    projectName: 'Site Phase 1',
                    sectionName: 'Slab Construction',
                    amount: 75000,
                    createdAt: new Date().toISOString(),
                    priority: 'high',
                    status: paidWarningIds.includes('def_contractor_1') ? 'paid' : 'pending',
                    description: '2nd Milestone Payment due for Slab 1 concrete pour & reinforcement work.'
                },
                {
                    id: 'def_vendor_1',
                    title: 'Material Vendor Bill Pending - Cement & TMT Steel',
                    category: 'material_vendor',
                    categoryLabel: 'Material Vendor Payment Pending',
                    vendorName: 'Ambika Building Supplies',
                    projectName: 'Main Tower',
                    sectionName: 'Material Depot',
                    amount: 45000,
                    createdAt: new Date(Date.now() - 86400000).toISOString(),
                    priority: 'high',
                    status: paidWarningIds.includes('def_vendor_1') ? 'paid' : 'pending',
                    description: 'Pending invoice #INV-4092 for 200 bags Ambuja Cement and 2 Tons TMT Bars.'
                },
                {
                    id: 'def_labor_1',
                    title: 'Weekly Labor Settlement Pending',
                    category: 'labor',
                    categoryLabel: 'Labor Wages Pending',
                    vendorName: 'Site Supervisor (Ramesh Workers)',
                    projectName: 'Site Phase 1',
                    sectionName: 'Masonry & Plastering',
                    amount: 18500,
                    createdAt: new Date(Date.now() - 172800000).toISOString(),
                    priority: 'medium',
                    status: paidWarningIds.includes('def_labor_1') ? 'paid' : 'pending',
                    description: 'Weekly wage settlement for 14 daily laborers working on Brickwork.'
                },
                {
                    id: 'def_equipment_1',
                    title: 'Equipment Operator Charges Pending',
                    category: 'equipment',
                    categoryLabel: 'Equipment Charge Pending',
                    vendorName: 'Mahalaxmi Earthmovers',
                    projectName: 'Site Phase 1',
                    sectionName: 'Excavation',
                    amount: 12000,
                    createdAt: new Date(Date.now() - 259200000).toISOString(),
                    priority: 'medium',
                    status: paidWarningIds.includes('def_equipment_1') ? 'paid' : 'pending',
                    description: 'JCB Digger rental for 3 full shifts including fuel surcharge.'
                }
            ];

            defaultWarnings.forEach(def => {
                list.push(def);
            });
        }

        return list.sort((a, b) => {
            if (a.status === 'paid' && b.status !== 'paid') return 1;
            if (a.status !== 'paid' && b.status === 'paid') return -1;
            if (a.priority === 'high' && b.priority !== 'high') return -1;
            if (a.priority !== 'high' && b.priority === 'high') return 1;
            return new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime();
        });
    }, [paymentCommitments, contractorsList, otherCostActivities, materialActivities, paidWarningIds, isStaff, partnerProjectIds]);

    const filteredWarningItems = React.useMemo(() => {
        if (warningSubFilter === 'all') return warningItems;
        return warningItems.filter(item => item.category === warningSubFilter);
    }, [warningItems, warningSubFilter]);

    const warningTotals = React.useMemo(() => {
        const activeWarnings = warningItems.filter(item => item.status !== 'paid');
        return {
            totalCount: activeWarnings.length,
            totalPendingAmount: activeWarnings.reduce((sum, item) => sum + (item.amount || 0), 0),
            contractorCount: activeWarnings.filter(item => item.category === 'contractor').length,
            contractorAmount: activeWarnings.filter(item => item.category === 'contractor').reduce((sum, item) => sum + (item.amount || 0), 0),
            vendorCount: activeWarnings.filter(item => item.category === 'material_vendor').length,
            vendorAmount: activeWarnings.filter(item => item.category === 'material_vendor').reduce((sum, item) => sum + (item.amount || 0), 0),
            laborCount: activeWarnings.filter(item => item.category === 'labor').length,
            laborAmount: activeWarnings.filter(item => item.category === 'labor').reduce((sum, item) => sum + (item.amount || 0), 0),
            equipmentCount: activeWarnings.filter(item => item.category === 'equipment').length,
            equipmentAmount: activeWarnings.filter(item => item.category === 'equipment').reduce((sum, item) => sum + (item.amount || 0), 0),
        };
    }, [warningItems]);

    const groupedWarningItems = React.useMemo(() => {
        const categoryMap: Record<string, { label: string; icon: string; items: WarningItem[]; totalAmount: number }> = {
            contractor: { label: 'Contractors', icon: 'people-outline', items: [], totalAmount: 0 },
            material_vendor: { label: 'Material Vendors', icon: 'storefront-outline', items: [], totalAmount: 0 },
            labor: { label: 'Labor & Wages', icon: 'construct-outline', items: [], totalAmount: 0 },
            equipment: { label: 'Equipment & Machinery', icon: 'car-outline', items: [], totalAmount: 0 },
            other: { label: 'Other Pending', icon: 'alert-circle-outline', items: [], totalAmount: 0 },
        };

        filteredWarningItems.forEach(item => {
            const catKey = item.category && categoryMap[item.category] ? item.category : 'other';
            categoryMap[catKey].items.push(item);
            if (item.status !== 'paid') {
                categoryMap[catKey].totalAmount += item.amount || 0;
            }
        });

        return Object.entries(categoryMap)
            .filter(([_, group]) => group.items.length > 0)
            .map(([key, group]) => ({
                key,
                ...group
            }));
    }, [filteredWarningItems]);

    const toggleWarningPaidStatus = async (id: string) => {
        const isCurrentlyPaid = paidWarningIds.includes(id);

        setPaidWarningIds(prev =>
            isCurrentlyPaid ? prev.filter(i => i !== id) : [...prev, id]
        );

        if (id.startsWith('pcm_')) {
            const commitmentId = id.replace('pcm_', '');
            try {
                if (!isCurrentlyPaid) {
                    await apiClient.patch('/api/payment-commitment', {
                        commitmentId,
                        action: 'resolve'
                    });
                    console.log('✅ Resolved PaymentCommitment on backend:', commitmentId);
                }
            } catch (err) {
                console.error('Failed to resolve payment commitment on backend:', err);
            }
        }
    };

    const getFilteredActivities = () => {
        console.log('🔍 getFilteredActivities called with activeTab:', activeTab);
        console.log('🔍 activities array length:', activities.length);
        console.log('🔍 selectedVendors:', selectedVendors);

        if (activeTab === 'all') {
            const combined = getCombinedActivities();
            // ✅ NEW: Filter by vendors if selected (multiple vendors)
            if (selectedVendors.length > 0) {
                return combined.filter(item => {
                    if (item.type === 'material') {
                        const materialActivity = item.data as MaterialActivity;
                        return selectedVendors.includes(materialActivity.contractor_name || '');
                    }
                    return false; // Hide non-material activities when vendor filter is active
                });
            }
            return combined;
        } else if (activeTab === 'project') {
            if (Array.isArray(activities)) {
                const projectActivities = activities.filter(a => {
                    const isProjectCategory = a.category === 'project' || a.category === 'section' || a.category === 'mini_section' || a.category === 'equipment' || a.category === 'phase';
                    if (isProjectCategory) {
                        console.log('✅ Found project activity:', a.category, a.action, a.description?.substring(0, 30));
                    }
                    return isProjectCategory;
                });
                console.log('🎯 Project activities found:', projectActivities.length);
                return projectActivities.map(a => ({ type: 'activity' as const, data: a, timestamp: a.createdAt }));
            }
            return [];
        } else if (activeTab === 'labor') {
            // Filter activities to show only labor activities
            if (Array.isArray(activities)) {
                return activities
                    .filter(a => a.category === 'labor')
                    .map(a => ({ type: 'activity' as const, data: a, timestamp: a.createdAt }));
            }
            return [];
        } else if (activeTab === 'material') {
            // Filter materials based on sub-tab (ensure it's an array)
            if (Array.isArray(materialActivities)) {
                let filtered = materialActivities;

                // ✅ NEW: Filter by vendors if selected (multiple vendors)
                if (selectedVendors.length > 0) {
                    filtered = filtered.filter(m => selectedVendors.includes(m.contractor_name || ''));
                }

                // If 'all' sub-tab is selected, show all material activities
                if (materialSubTab === 'all') {
                    return filtered.map(m => ({
                        type: 'material' as const,
                        data: m,
                        timestamp: m.date || m.createdAt || new Date().toISOString()
                    }));
                }
                // Otherwise filter by specific activity type
                return filtered
                    .filter(m => m.activity === materialSubTab)
                    .map(m => ({
                        type: 'material' as const,
                        data: m,
                        timestamp: m.date || m.createdAt || new Date().toISOString()
                    }));
            }
            return [];
        } else if (activeTab === 'other_cost') {
            // Filter other cost activities (ensure it's an array)
            if (Array.isArray(otherCostActivities)) {
                return otherCostActivities.map(o => ({
                    type: 'other_cost' as const,
                    data: o,
                    timestamp: o.date || o.createdAt || new Date().toISOString()
                }));
            }
            return [];
        } else if (activeTab === 'warnings') {
            return filteredWarningItems.map(item => ({
                type: 'activity' as const,
                data: {
                    _id: item.id,
                    user: { userId: '1', fullName: item.vendorName },
                    projectName: item.projectName,
                    sectionName: item.sectionName,
                    activityType: 'warning',
                    category: item.category,
                    action: item.title,
                    description: item.description || item.title,
                    createdAt: item.createdAt || new Date().toISOString()
                } as Activity,
                timestamp: item.createdAt || new Date().toISOString()
            }));
        }
        return [];
    };

    const filteredActivities = getFilteredActivities();

    // Animate on data load
    useEffect(() => {
        if (!loading && filteredActivities.length > 0) {
            Animated.parallel([
                Animated.timing(fadeAnim, {
                    toValue: 1,
                    duration: 600,
                    useNativeDriver: true,
                }),
                Animated.timing(slideAnim, {
                    toValue: 0,
                    duration: 600,
                    useNativeDriver: true,
                }),
            ]).start();
        }
    }, [loading, filteredActivities.length]);

    // Group activities by date
    const getGroupedByDate = () => {
        // Use the new date groups from API if available
        if (dateGroups.length > 0) {
            return dateGroups.map(group => {
                // Filter activities based on active tab AND vendor filter
                let filteredGroupActivities = group.activities;

                // ✅ FIRST: Apply vendor filter if selected (multiple vendors)
                if (selectedVendors.length > 0) {
                    filteredGroupActivities = filteredGroupActivities.filter(item => {
                        if (item.type === 'material') {
                            const materialActivity = item.data as MaterialActivity;
                            return selectedVendors.includes(materialActivity.contractor_name || '');
                        }
                        return false; // Hide non-material activities when vendor filter is active
                    });
                }

                // ✅ THEN: Apply tab filter
                if (activeTab === 'project') {
                    // Only show regular activities (not material activities) - include project, section, mini-section, and equipment activities
                    filteredGroupActivities = filteredGroupActivities.filter(item =>
                        item.type === 'activity' &&
                        ['project', 'section', 'mini_section', 'equipment'].includes((item.data as Activity).category)
                    );
                } else if (activeTab === 'labor') {
                    // Only show labor activities
                    filteredGroupActivities = filteredGroupActivities.filter(item =>
                        item.type === 'activity' &&
                        (item.data as Activity).category === 'labor'
                    );
                } else if (activeTab === 'material') {
                    // Only show material activities that match the sub-tab
                    if (materialSubTab === 'all') {
                        // Show all material activities
                        filteredGroupActivities = filteredGroupActivities.filter(item =>
                            item.type === 'material'
                        );
                    } else {
                        // Filter by specific activity type
                        filteredGroupActivities = filteredGroupActivities.filter(item =>
                            item.type === 'material' &&
                            (item.data as MaterialActivity).activity === materialSubTab
                        );
                    }
                } else if (activeTab === 'other_cost') {
                    // Only show other cost activities
                    filteredGroupActivities = filteredGroupActivities.filter(item =>
                        item.type === 'other_cost'
                    );
                } else {
                    // 'all' tab - show everything (already filtered by vendor if applicable)
                    filteredGroupActivities = filteredGroupActivities;
                }

                return {
                    date: group.date,
                    activities: filteredGroupActivities
                };
            }).filter(group => group.activities.length > 0); // Remove empty date groups
        }

        // Fallback to client-side grouping for backward compatibility
        const groupedByDate: { [date: string]: typeof filteredActivities } = {};

        filteredActivities.forEach(activity => {
            try {
                // Ensure timestamp exists
                if (!activity.timestamp) {
                    console.warn('Missing timestamp for activity:', activity.data._id);
                    const dateKey = 'unknown-date';
                    if (!groupedByDate[dateKey]) {
                        groupedByDate[dateKey] = [];
                    }
                    groupedByDate[dateKey].push(activity);
                    return;
                }

                const date = new Date(activity.timestamp);

                // Check if date is valid
                if (isNaN(date.getTime())) {
                    console.warn('Invalid timestamp for activity:', activity.data._id, activity.timestamp);
                    // Use a fallback date key
                    const dateKey = 'unknown-date';
                    if (!groupedByDate[dateKey]) {
                        groupedByDate[dateKey] = [];
                    }
                    groupedByDate[dateKey].push(activity);
                    return;
                }

                // Use ISO date string (YYYY-MM-DD) as key for proper sorting
                const dateKey = date.toLocaleDateString('en-CA'); // "2025-12-07"

                if (!groupedByDate[dateKey]) {
                    groupedByDate[dateKey] = [];
                }
                groupedByDate[dateKey].push(activity);
            } catch (error) {
                console.error('Error processing activity date:', activity.data._id, error);
            }
        });

        // Sort dates in descending order (newest first)
        const sortedDates = Object.keys(groupedByDate).sort((a, b) => {
            return b.localeCompare(a); // ISO dates can be sorted alphabetically
        });

        return sortedDates.map(date => ({
            date,
            activities: groupedByDate[date]
        }));
    };

    const formatDateHeader = (dateString: string) => {
        try {
            // Handle unknown date
            if (dateString === 'unknown-date') {
                return 'Unknown Date';
            }

            // dateString is in ISO format: "2025-12-07"
            const date = new Date(dateString + 'T00:00:00'); // Add time to avoid timezone issues

            // Check if date is valid
            if (isNaN(date.getTime())) {
                console.warn('Invalid date string in header:', dateString);
                return 'Unknown Date';
            }

            const today = new Date();
            const yesterday = new Date(today);
            yesterday.setDate(yesterday.getDate() - 1);

            // Compare dates (ignore time)
            const dateOnly = new Date(date.getFullYear(), date.getMonth(), date.getDate());
            const todayOnly = new Date(today.getFullYear(), today.getMonth(), today.getDate());
            const yesterdayOnly = new Date(yesterday.getFullYear(), yesterday.getMonth(), yesterday.getDate());

            if (dateOnly.getTime() === todayOnly.getTime()) return 'Today';
            if (dateOnly.getTime() === yesterdayOnly.getTime()) return 'Yesterday';

            // Format as "Dec 7, 25" (short month, 2-digit year)
            return date.toLocaleDateString('en-US', {
                year: '2-digit',
                month: 'short',
                day: 'numeric'
            });
        } catch (error) {
            console.error('Error formatting date header:', dateString, error);
            return 'Unknown Date';
        }
    };

    const groupedActivities = getGroupedByDate();

    // ✅ DEBUG: Log vendor filter state (multiple vendors)
    if (selectedVendors.length > 0) {
        console.log('🏗️ VENDOR FILTER ACTIVE:', selectedVendors);
        console.log('   - Selected vendors count:', selectedVendors.length);
        console.log('   - Total date groups:', dateGroups.length);
        console.log('   - Filtered date groups:', groupedActivities.length);
        console.log('   - Total activities after filter:', groupedActivities.reduce((sum, group) => sum + group.activities.length, 0));
    }

    // DEBUG: Log rendering state
    console.log('\n🎨 RENDERING STATE:');
    console.log('- Loading:', loading);
    console.log('- Error:', error);
    console.log('- Activities:', activities);
    console.log('- Activities is array?', Array.isArray(activities));
    console.log('- Activities array length:', activities?.length);
    console.log('- Material Activities array length:', materialActivities?.length);
    console.log('- Filtered Activities length:', filteredActivities.length);
    console.log('- Grouped Activities length:', groupedActivities.length);
    console.log('- Active Tab:', activeTab);
    console.log('- Material Sub Tab:', materialSubTab);
    console.log('- Date Groups (raw):', dateGroups.length);
    console.log('- Current Date:', currentDate);
    console.log('- Available Dates:', availableDates.length);
    console.log('- Should show empty state?', !loading && !error && filteredActivities.length === 0);
    console.log('- Should show activities?', !loading && !error && filteredActivities.length > 0);

    // Debug tab filtering
    if (dateGroups.length > 0) {
        console.log('🔍 TAB FILTERING DEBUG:');
        dateGroups.forEach((group, index) => {
            const totalInGroup = group.activities.length;
            const activityCount = group.activities.filter(item => item.type === 'activity').length;
            const laborCount = group.activities.filter(item =>
                item.type === 'activity' && (item.data as Activity).category === 'labor'
            ).length;
            const projectCount = group.activities.filter(item =>
                item.type === 'activity' && ['project', 'section', 'mini_section', 'equipment'].includes((item.data as Activity).category)
            ).length;
            const materialImportedCount = group.activities.filter(item =>
                item.type === 'material' && (item.data as MaterialActivity).activity === 'imported'
            ).length;
            const materialUsedCount = group.activities.filter(item =>
                item.type === 'material' && (item.data as MaterialActivity).activity === 'used'
            ).length;

            console.log(`   Date ${group.date}:`);
            console.log(`     - Total: ${totalInGroup}`);
            console.log(`     - Activities: ${activityCount}`);
            console.log(`     - Labor Activities: ${laborCount}`);
            console.log(`     - Project Activities (includes sections & equipment): ${projectCount}`);
            console.log(`     - Materials (imported): ${materialImportedCount}`);
            console.log(`     - Materials (used): ${materialUsedCount}`);

            // Log individual activities for debugging
            group.activities.forEach((item, actIndex) => {
                if (item.type === 'activity') {
                    const activity = item.data as Activity;
                    console.log(`       Activity ${actIndex + 1}: ${activity.category} - ${activity.activityType} - ${activity.description}`);
                }
            });
        });
    }

    const totalActivityCount = groupedActivities.reduce((sum, group) => sum + group.activities.length, 0);
    const activityCountLabel = `${totalActivityCount} ${totalActivityCount === 1 ? 'activity' : 'activities'}`;

    // Activity (a log to read) and Payments (a list to act on) are separate modes.
    // Switching back to Activity restores the filter that was last in use.
    const isActivityMode = !canViewPaymentsTab || activeTab !== 'warnings';
    const selectMode = (payments: boolean) => {
        if (!canViewPaymentsTab && payments) return;
        if (payments === !isActivityMode) return;
        setActiveTab(payments ? 'warnings' : lastActivityTabRef.current);
    };

    // Several days on screen (vendor filter, or "Show Earlier Days") need their own headings
    const showDateHeaders = selectedVendors.length > 0 || groupedActivities.length > 1;

    // "Today" and "Yesterday" get the date spelled out beneath; other days get the weekday
    const formatDayCaption = (dateString: string) => {
        const date = new Date(dateString + 'T00:00:00');
        if (isNaN(date.getTime())) return '';
        const label = formatDateHeader(dateString);
        return label === 'Today' || label === 'Yesterday'
            ? date.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' })
            : date.toLocaleDateString('en-US', { weekday: 'long' });
    };

    const emptySubject = ({
        all: 'Nothing',
        project: 'No project updates',
        labor: 'No labor',
        material: 'No material activity',
        other_cost: 'No other costs',
        warnings: 'Nothing',
    } as Record<TabType, string>)[activeTab];
    const emptyDay = formatDateHeader(currentDate);
    const emptyTitle = selectedVendors.length > 0
        ? 'No material activity for these vendors'
        : `${emptySubject} logged ${isViewingToday ? 'today' : emptyDay === 'Yesterday' ? 'yesterday' : `on ${emptyDay}`}`;
    const emptyBody = selectedVendors.length > 0
        ? 'Try other vendors, or clear the filter.'
        : isViewingToday
            ? 'Labor, materials and costs added today will show up here.'
            : 'Use the arrows above to check another day.';

    const paymentTiles: { key: Exclude<WarningSubFilter, 'all'>; label: string; amount: number; count: number }[] = [
        { key: 'contractor', label: 'Contractors', amount: warningTotals.contractorAmount, count: warningTotals.contractorCount },
        { key: 'material_vendor', label: 'Vendors', amount: warningTotals.vendorAmount, count: warningTotals.vendorCount },
        { key: 'labor', label: 'Labor', amount: warningTotals.laborAmount, count: warningTotals.laborCount },
        { key: 'equipment', label: 'Equipment', amount: warningTotals.equipmentAmount, count: warningTotals.equipmentCount },
    ];

    return (
        <SafeAreaView style={styles.container}>
            {/* Header */}
            <View style={styles.header}>
                <TouchableOpacity onPress={() => router.back()} style={styles.backButton} accessibilityRole="button" accessibilityLabel={tr("Back")}>
                    <Ionicons name="arrow-back" size={22} color={Colors.textPrimary} />
                </TouchableOpacity>
                <View style={styles.headerContent}>
                    <Text style={styles.headerTitle} accessibilityRole="header">Activity</Text>
                    {isActivityMode && selectedVendors.length > 0 && (
                        <Text style={styles.headerSubtitle} numberOfLines={1}>
                            {selectedVendors.length} vendor{selectedVendors.length > 1 ? 's' : ''} · {activityCountLabel}
                        </Text>
                    )}
                </View>

                {/* Vendor filter and report only apply to the activity log, not to payments */}
                {isActivityMode && (
                    <View style={styles.headerActions}>
                        {selectedVendors.length > 0 && (activeTab === 'material' || activeTab === 'all') && (
                            <TouchableOpacity
                                onPress={generateVendorReport}
                                disabled={isGeneratingReport}
                                style={styles.vendorFilterButton}
                                accessibilityRole="button"
                                accessibilityLabel={tr("Generate vendor report")}
                                accessibilityState={{ busy: isGeneratingReport }}
                            >
                                {isGeneratingReport ? (
                                    <ActivityIndicator size="small" color={Colors.primaryText} />
                                ) : (
                                    <Ionicons name="document-text-outline" size={20} color={Colors.primaryText} />
                                )}
                            </TouchableOpacity>
                        )}

                        <TouchableOpacity
                            onPress={() => setShowVendorModal(true)}
                            style={[styles.vendorFilterButton, selectedVendors.length > 0 && styles.vendorFilterButtonActive]}
                            accessibilityRole="button"
                            accessibilityLabel={tr(selectedVendors.length > 0 ? `Vendor filter, ${selectedVendors.length} selected` : 'Filter by vendor')}
                        >
                            <Ionicons
                                name={selectedVendors.length > 0 ? 'funnel' : 'funnel-outline'}
                                size={20}
                                color={selectedVendors.length > 0 ? '#FFFFFF' : Colors.primaryText}
                            />
                            {selectedVendors.length > 0 && (
                                <View style={styles.vendorFilterBadge}>
                                    <Text style={styles.vendorFilterBadgeText}>{selectedVendors.length}</Text>
                                </View>
                            )}
                        </TouchableOpacity>
                    </View>
                )}
            </View>

            {/* Activity / Payments switch, then the filters for whichever is showing.
                Activity is a log to read; Payments is a list to act on, so they get a
                switch of their own instead of sharing one strip of tabs. Non-partner staff
                only see Activity; active staff partners see Payments for partnered projects only. */}
            <View style={styles.filterBar}>
                {canViewPaymentsTab && (
                    <View style={styles.segmented} accessibilityRole="tablist">
                        {[
                            { key: 'activity', label: 'Activity', payments: false, count: 0 },
                            { key: 'payments', label: 'Payments', payments: true, count: warningTotals.totalCount },
                        ].map(seg => {
                            const selected = isActivityMode !== seg.payments;
                            return (
                                <Pressable
                                    key={seg.key}
                                    style={[styles.segment, selected && styles.segmentSelected]}
                                    onPress={() => selectMode(seg.payments)}
                                    accessibilityRole="tab"
                                    accessibilityState={{ selected }}
                                    accessibilityLabel={tr(seg.count > 0 ? `${seg.label}, ${seg.count} pending` : seg.label)}
                                >
                                    <Text style={[styles.segmentText, selected && styles.segmentTextSelected]}>{seg.label}</Text>
                                    {seg.count > 0 && (
                                        <View style={styles.segmentBadge}>
                                            <Text style={styles.segmentBadgeText}>{seg.count > 99 ? '99+' : seg.count}</Text>
                                        </View>
                                    )}
                                </Pressable>
                            );
                        })}
                    </View>
                )}

                {isActivityMode && (
                    <ScrollView
                        horizontal
                        showsHorizontalScrollIndicator={false}
                        contentContainerStyle={styles.chipRow}
                        style={styles.chipScroll}
                    >
                        {ACTIVITY_FILTERS.map(filter => {
                            const selected = activeTab === filter.key;
                            return (
                                <Pressable
                                    key={filter.key}
                                    style={[styles.chip, selected && styles.chipSelected]}
                                    onPress={() => setActiveTab(filter.key)}
                                    accessibilityRole="button"
                                    accessibilityState={{ selected }}
                                >
                                    <Text style={[styles.chipText, selected && styles.chipTextSelected]}>{filter.label}</Text>
                                </Pressable>
                            );
                        })}
                    </ScrollView>
                )}

                {/* Materials narrow further — shown only once Materials is chosen */}
                {activeTab === 'material' && (
                    <ScrollView
                        horizontal
                        showsHorizontalScrollIndicator={false}
                        contentContainerStyle={styles.subChipRow}
                        style={styles.chipScroll}
                    >
                        {MATERIAL_FILTERS.map(filter => {
                            const selected = materialSubTab === filter.key;
                            return (
                                <Pressable
                                    key={filter.key}
                                    style={[styles.subChip, selected && styles.subChipSelected]}
                                    onPress={() => setMaterialSubTab(filter.key)}
                                    hitSlop={{ top: 6, bottom: 6 }}
                                    accessibilityRole="button"
                                    accessibilityState={{ selected }}
                                    accessibilityLabel={tr(`Materials, ${filter.label}`)}
                                >
                                    <Text style={[styles.subChipText, selected && styles.subChipTextSelected]}>{filter.label}</Text>
                                </Pressable>
                            );
                        })}
                    </ScrollView>
                )}
            </View>

            {/* Content */}
            <ScrollView
                ref={scrollViewRef}
                style={styles.scrollView}
                refreshControl={
                    <RefreshControl
                        refreshing={refreshing}
                        onRefresh={onRefresh}
                        colors={[Colors.primary]}
                        tintColor={Colors.primaryText}
                    />
                }
            >
                {/* Day stepper — the feed is read one site day at a time, so the day is the
                    page heading. It stays put while the next day loads; vendor filters span
                    every date, so it hides for them. */}
                {isActivityMode && selectedVendors.length === 0 && (
                    <View style={styles.dayStepper}>
                        <View style={styles.dayStepperRow}>
                            <TouchableOpacity
                                style={styles.dayStepButton}
                                onPress={handlePreviousDay}
                                disabled={!hasPrevDate || loading}
                                accessibilityRole="button"
                                accessibilityLabel={tr("Previous day")}
                                accessibilityState={{ disabled: !hasPrevDate || loading }}
                            >
                                <Ionicons name="chevron-back" size={22} color={(!hasPrevDate || loading) ? Colors.textTertiary : Colors.textPrimary} />
                            </TouchableOpacity>

                            <TouchableOpacity
                                style={styles.dayStepTitleButton}
                                onPress={handleDatePickerOpen}
                                activeOpacity={0.6}
                                accessibilityRole="button"
                                accessibilityLabel={tr(`${formatDateHeader(currentDate)}, ${loading ? 'loading' : activityCountLabel}`)}
                                accessibilityHint={tr("Choose another day")}
                            >
                                <View style={styles.dayStepTitleRow}>
                                    <Text style={styles.dayStepTitle} numberOfLines={1}>{formatDateHeader(currentDate)}</Text>
                                    <Ionicons name="chevron-down" size={16} color={Colors.textSecondary} />
                                </View>
                                <Text style={styles.dayStepCaption} numberOfLines={1}>
                                    {formatDayCaption(currentDate)} · {loading ? 'Loading…' : activityCountLabel}
                                </Text>
                            </TouchableOpacity>

                            <TouchableOpacity
                                style={styles.dayStepButton}
                                onPress={handleNextDay}
                                disabled={!hasNextDate || loading}
                                accessibilityRole="button"
                                accessibilityLabel={tr("Next day")}
                                accessibilityState={{ disabled: !hasNextDate || loading }}
                            >
                                <Ionicons name="chevron-forward" size={22} color={(!hasNextDate || loading) ? Colors.textTertiary : Colors.textPrimary} />
                            </TouchableOpacity>
                        </View>

                        {/* One tap back to today — a far-off date otherwise means stepping
                            back through the arrows one day at a time */}
                        {!isViewingToday && (
                            <TouchableOpacity
                                style={styles.backToTodayButton}
                                onPress={handleGoToToday}
                                disabled={loading}
                                accessibilityRole="button"
                            >
                                <Ionicons name="arrow-undo-outline" size={15} color={Colors.primaryText} />
                                <Text style={styles.backToTodayText}>Back to Today</Text>
                            </TouchableOpacity>
                        )}
                    </View>
                )}
                {loading ? (
                    <View style={styles.loadingContainer}>
                        <ActivityListSkeleton count={4} />
                    </View>
                ) : error ? (
                    <>
                        <View style={styles.centerContainer}>
                            <Ionicons name="cloud-offline-outline" size={48} color={Colors.errorText} />
                            <Text style={styles.errorText}>{error}</Text>
                            <Text style={styles.errorHint}>
                                This could be due to network issues or server problems.{'\n'}
                                Try refreshing or check your connection.
                            </Text>
                            <View style={styles.errorActions}>
                                <TouchableOpacity style={styles.retryButton} onPress={() => fetchActivities()}>
                                    <Ionicons name="refresh" size={16} color={Colors.onPrimary} />
                                    <Text style={styles.retryButtonText}>Retry</Text>
                                </TouchableOpacity>
                            </View>
                        </View>
                    </>
                ) : canViewPaymentsTab && activeTab === 'warnings' ? (
                    <View style={styles.warningsContentContainer}>
                        <TouchableOpacity
                            style={styles.openPaymentsLink}
                            onPress={() => router.push('/payments' as any)}
                            accessibilityRole="button"
                            accessibilityLabel={tr("Open Payments")}
                        >
                            <Ionicons name="wallet-outline" size={16} color={Colors.primaryText} />
                            <Text style={styles.openPaymentsLinkText}>Open Payments: what you owe, what was paid</Text>
                            <Ionicons name="chevron-forward" size={16} color={Colors.primaryText} />
                        </TouchableOpacity>
                        {/* Total due, with one tile per category. The tiles are the only
                            filter for this list — tap one to narrow, tap it again for all. */}
                        <View style={styles.warningSummaryCard}>
                            <Text style={styles.warningTotalLabel}>Total Due</Text>
                            <Text style={styles.warningTotalAmount} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6}>
                                ₹{warningTotals.totalPendingAmount.toLocaleString('en-IN')}
                            </Text>
                            <Text style={styles.warningSummarySubtitle}>
                                {warningTotals.totalCount} pending payment{warningTotals.totalCount === 1 ? '' : 's'}
                            </Text>

                            <View style={styles.warningGrid}>
                                {paymentTiles.map(tile => {
                                    const selected = warningSubFilter === tile.key;
                                    return (
                                        <TouchableOpacity
                                            key={tile.key}
                                            style={[styles.warningGridItem, selected && styles.warningGridItemActive]}
                                            onPress={() => setWarningSubFilter(selected ? 'all' : tile.key)}
                                            activeOpacity={0.8}
                                            accessibilityRole="button"
                                            accessibilityState={{ selected }}
                                            accessibilityLabel={tr(`${tile.label}, ₹${tile.amount.toLocaleString('en-IN')}, ${tile.count} pending`)}
                                            accessibilityHint={tr(selected ? 'Shows all payments' : `Shows only ${tile.label.toLowerCase()}`)}
                                        >
                                            <View style={styles.warningGridLabelRow}>
                                                <Text style={[styles.warningGridLabel, selected && styles.warningGridLabelActive]}>{tile.label}</Text>
                                                {selected && <Ionicons name="checkmark-circle" size={16} color={Colors.primaryText} />}
                                            </View>
                                            <Text style={styles.warningGridValue} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>
                                                ₹{tile.amount.toLocaleString('en-IN')}
                                            </Text>
                                            <Text style={styles.warningGridCount}>{tile.count} pending</Text>
                                        </TouchableOpacity>
                                    );
                                })}
                            </View>
                        </View>

                        {filteredWarningItems.length === 0 ? (
                            <View style={styles.emptyWarningContainer}>
                                <View style={[styles.emptyIconBadge, { backgroundColor: Colors.successLight }]}>
                                    <Ionicons name="checkmark-done-outline" size={30} color={Colors.successText} />
                                </View>
                                <Text style={styles.emptyWarningTitle}>All Paid Up</Text>
                                <Text style={styles.emptyWarningSubtitle}>
                                    {warningSubFilter === 'all'
                                        ? 'No contractor, vendor, labor or equipment payments are waiting.'
                                        : `Nothing is owed to ${paymentTiles.find(t => t.key === warningSubFilter)?.label.toLowerCase() ?? 'this category'}.`}
                                </Text>
                            </View>
                        ) : (
                            groupedWarningItems.map((group) => {
                                const isCollapsed = !!collapsedCategories[group.key];
                                return (
                                    <View key={group.key} style={styles.warningCategorySection}>
                                        <TouchableOpacity
                                            style={styles.warningCategoryHeader}
                                            onPress={() => toggleCategoryCollapse(group.key)}
                                            activeOpacity={0.7}
                                            accessibilityRole="button"
                                            accessibilityState={{ expanded: !isCollapsed }}
                                            accessibilityLabel={tr(`${group.label}, ${group.items.length} ${group.items.length === 1 ? 'item' : 'items'}${group.totalAmount > 0 ? `, ₹${group.totalAmount.toLocaleString('en-IN')} due` : ''}`)}
                                        >
                                            <View style={styles.warningCategoryHeaderTitleRow}>
                                                <View style={styles.warningCategoryIconBg}>
                                                    <Ionicons name={group.icon as any} size={18} color={Colors.primaryText} />
                                                </View>
                                                <Text style={styles.warningCategoryTitleText} numberOfLines={1}>{group.label}</Text>
                                                <View style={styles.warningCategoryBadge}>
                                                    <Text style={styles.warningCategoryBadgeText}>{group.items.length}</Text>
                                                </View>
                                            </View>
                                            <View style={styles.warningCategoryHeaderRight}>
                                                {group.totalAmount > 0 && (
                                                    <Text style={styles.warningCategoryAmountText} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>
                                                        ₹{group.totalAmount.toLocaleString('en-IN')}
                                                    </Text>
                                                )}
                                                <Ionicons
                                                    name={isCollapsed ? 'chevron-down' : 'chevron-up'}
                                                    size={18}
                                                    color={Colors.textSecondary}
                                                />
                                            </View>
                                        </TouchableOpacity>

                                        {!isCollapsed && (
                                            <View style={styles.warningCardsGroup}>
                                                {group.items.map((item) => {
                                                    const isPaid = item.status === 'paid';
                                                    const status = getPaymentStatus(item);
                                                    const statusTone = BADGE_TONES[status.tone];
                                                    const vendorInitial = (item.vendorName || '?').trim().charAt(0).toUpperCase() || '?';
                                                    return (
                                                        <View key={item.id} style={[styles.materialActivityCard, isPaid && styles.pendingCardPaid]}>
                                                            <View style={styles.materialActivityGradient}>
                                                                {/* Status and when it was raised */}
                                                                <View style={styles.materialActivityHeader}>
                                                                    <View style={[styles.activityBadge, { backgroundColor: statusTone.bg }]}>
                                                                        <Ionicons name={status.icon as any} size={15} color={statusTone.fg} />
                                                                        <Text style={[styles.activityBadgeText, { color: statusTone.fg }]}>{status.label}</Text>
                                                                    </View>
                                                                    {item.createdAt ? (
                                                                        <Text style={styles.activityTimeNew}>{formatTimeAgo(item.createdAt)}</Text>
                                                                    ) : null}
                                                                </View>

                                                                {/* What it's for, and who gets paid */}
                                                                <Text style={styles.paymentTitle}>{item.title}</Text>
                                                                <View style={styles.paymentPayee}>
                                                                    <View style={styles.paymentPayeeAvatar}>
                                                                        <Text style={styles.paymentPayeeAvatarText}>{vendorInitial}</Text>
                                                                    </View>
                                                                    <Text style={styles.paymentPayeeName} numberOfLines={1}>{rawText(item.vendorName)}</Text>
                                                                </View>

                                                                {(item.projectName || item.sectionName || item.dueDate) && (
                                                                    <View style={styles.projectInfo}>
                                                                        {item.projectName ? (
                                                                            <View style={styles.projectInfoItem}>
                                                                                <Ionicons name="folder-outline" size={14} color={Colors.textSecondary} />
                                                                                <Text style={styles.projectInfoText}>{rawText(item.projectName)}</Text>
                                                                            </View>
                                                                        ) : null}
                                                                        {item.sectionName ? (
                                                                            <View style={styles.projectInfoItem}>
                                                                                <Ionicons name="layers-outline" size={14} color={Colors.textSecondary} />
                                                                                <Text style={styles.projectInfoText}>{rawText(item.sectionName)}</Text>
                                                                            </View>
                                                                        ) : null}
                                                                        {item.dueDate ? (
                                                                            <View style={[styles.projectInfoItem, !isPaid && styles.pendingDueChip]}>
                                                                                <Ionicons name="calendar-outline" size={14} color={isPaid ? Colors.textSecondary : Colors.warningText} />
                                                                                <Text style={[styles.projectInfoText, !isPaid && styles.pendingDueChipText]}>Due {item.dueDate}</Text>
                                                                            </View>
                                                                        ) : null}
                                                                    </View>
                                                                )}

                                                                {item.amount > 0 && (
                                                                    <View style={[styles.pendingAmountContainer, isPaid && styles.totalCostContainer]}>
                                                                        <Text style={[styles.pendingAmountLabel, isPaid && styles.totalCostLabel]}>
                                                                            {isPaid ? 'Amount Paid' : 'Amount Due'}
                                                                        </Text>
                                                                        <Text
                                                                            style={[styles.pendingAmountValue, isPaid && styles.totalCostValue]}
                                                                            numberOfLines={1}
                                                                            adjustsFontSizeToFit
                                                                            minimumFontScale={0.75}
                                                                        >
                                                                            ₹{item.amount.toLocaleString('en-IN')}
                                                                        </Text>
                                                                    </View>
                                                                )}

                                                                {item.description ? (
                                                                    <View style={styles.pendingNote}>
                                                                        <Ionicons name="chatbox-outline" size={14} color={Colors.textSecondary} />
                                                                        <Text style={styles.messageText}>{item.description}</Text>
                                                                    </View>
                                                                ) : null}

                                                                <View style={styles.warningActionsRow}>
                                                                    <TouchableOpacity
                                                                        style={[styles.warningActionBtn, isPaid ? styles.warningActionPaidBtn : styles.warningActionPrimaryBtn]}
                                                                        onPress={() => toggleWarningPaidStatus(item.id)}
                                                                        activeOpacity={0.8}
                                                                        accessibilityRole="button"
                                                                    >
                                                                        <Ionicons
                                                                            name={isPaid ? 'arrow-undo-outline' : 'checkmark'}
                                                                            size={17}
                                                                            color={isPaid ? Colors.textPrimary : '#FFFFFF'}
                                                                        />
                                                                        <Text style={[styles.warningActionBtnText, isPaid && { color: Colors.textPrimary }]}>
                                                                            {isPaid ? 'Mark as Unpaid' : 'Mark as Paid'}
                                                                        </Text>
                                                                    </TouchableOpacity>

                                                                    <TouchableOpacity
                                                                        style={styles.warningActionSecondaryBtn}
                                                                        onPress={() => setSelectedWarningModal(item)}
                                                                        activeOpacity={0.8}
                                                                        accessibilityRole="button"
                                                                        accessibilityLabel={tr(`Details for ${item.title}`)}
                                                                    >
                                                                        <Text style={styles.warningActionSecondaryBtnText}>Details</Text>
                                                                    </TouchableOpacity>
                                                                </View>
                                                            </View>
                                                        </View>
                                                    );
                                                })}
                                            </View>
                                        )}
                                    </View>
                                );
                            })
                        )}
                    </View>
                ) : totalActivityCount === 0 ? (
                    <View style={styles.simpleEmptyState}>
                        {selectedVendors.length > 0 && (activeTab === 'project' || activeTab === 'labor') ? (
                            <View style={styles.simpleEmptyContainer}>
                                <View style={styles.emptyIconBadge}>
                                    <Ionicons name="funnel-outline" size={30} color={Colors.primaryText} />
                                </View>
                                <Text style={styles.simpleEmptyTitle}>Vendor filter is on</Text>
                                <Text style={styles.simpleEmptyBody}>
                                    Vendors only apply to materials. Clear the filter to see {activeTab === 'project' ? 'project' : 'labor'} activity.
                                </Text>
                                <TouchableOpacity
                                    style={styles.removeFilterButton}
                                    onPress={() => setSelectedVendors([])}
                                    activeOpacity={0.8}
                                    accessibilityRole="button"
                                >
                                    <Text style={styles.removeFilterButtonText}>Clear Vendor Filter</Text>
                                </TouchableOpacity>
                            </View>
                        ) : (
                            <View style={styles.simpleEmptyContainer}>
                                <View style={styles.emptyIconBadge}>
                                    <Ionicons name="calendar-clear-outline" size={30} color={Colors.primaryText} />
                                </View>
                                <Text style={styles.simpleEmptyTitle}>{emptyTitle}</Text>
                                <Text style={styles.simpleEmptyBody}>{emptyBody}</Text>
                            </View>
                        )}
                    </View>
                ) : (
                    <Animated.View
                        style={[
                            styles.activitiesList,
                            {
                                opacity: fadeAnim,
                                transform: [{ translateY: slideAnim }],
                            }
                        ]}
                    >
                        {groupedActivities.map((dateGroup) => (
                            <View key={dateGroup.date} style={styles.dateGroupContainer}>
                                {/* The day stepper already names a single day; headers only
                                    help once several days are on screen */}
                                {showDateHeaders && (
                                    <View style={styles.dateHeader}>
                                        <Text style={styles.dateHeaderText} accessibilityRole="header">
                                            {formatDateHeader(dateGroup.date)}
                                        </Text>
                                        <Text style={styles.activityCountText}>
                                            {dateGroup.activities.length} {dateGroup.activities.length === 1 ? 'activity' : 'activities'}
                                        </Text>
                                    </View>
                                )}

                                {dateGroup.activities.map((item) => (
                                    <React.Fragment key={`${dateGroup.date}-${item.type}-${item.data._id}`}>
                                        {item.type === 'activity'
                                            ? renderActivityItem(item.data as Activity)
                                            : item.type === 'material'
                                                ? renderMaterialActivityItem(item.data as MaterialActivity)
                                                : renderOtherCostActivityItem(item.data as OtherCostActivity)
                                        }
                                    </React.Fragment>
                                ))}
                            </View>
                        ))}

                        {hasMoreDates && (
                            <View style={styles.loadMoreContainer}>
                                <TouchableOpacity
                                    style={[styles.loadMoreButton, loadingMore && styles.loadMoreButtonDisabled]}
                                    onPress={handleLoadMore}
                                    disabled={loadingMore}
                                    activeOpacity={0.7}
                                    accessibilityRole="button"
                                    accessibilityState={{ busy: loadingMore }}
                                >
                                    {loadingMore ? (
                                        <ActivityIndicator size="small" color={Colors.primaryText} />
                                    ) : (
                                        <Ionicons name="chevron-down" size={18} color={Colors.primaryText} />
                                    )}
                                    <Text style={styles.loadMoreText}>{loadingMore ? 'Loading…' : 'Show Earlier Days'}</Text>
                                </TouchableOpacity>
                            </View>
                        )}
                    </Animated.View>
                )}
            </ScrollView>

            {/* Date Picker — Android shows its own dialog, so the picker is rendered
                bare. iOS renders the picker inline, so it gets a sheet of its own with
                an explicit Done button (an inline picker at the end of the screen would
                otherwise be all but unusable). */}
            {showDatePicker && Platform.OS === 'android' && (
                <DateTimePicker
                    value={selectedDate}
                    mode="date"
                    display="default"
                    onChange={handleDateChange}
                    // Today, or the newest date that already has activity (see above)
                    maximumDate={pickerMaximumDate}
                />
            )}

            {Platform.OS === 'ios' && (
                <Modal
                    visible={showDatePicker}
                    transparent
                    animationType="fade"
                    onRequestClose={() => setShowDatePicker(false)}
                >
                    <View style={styles.datePickerBackdrop}>
                        <View style={styles.datePickerSheet}>
                            <Text style={styles.datePickerTitle}>Select Date</Text>
                            <DateTimePicker
                                value={selectedDate}
                                mode="date"
                                display="spinner"
                                onChange={(_event, date) => date && setSelectedDate(date)}
                                maximumDate={pickerMaximumDate}
                            />
                            <View style={styles.datePickerActions}>
                                <TouchableOpacity
                                    style={styles.datePickerCancel}
                                    onPress={() => setShowDatePicker(false)}
                                >
                                    <Text style={styles.datePickerCancelText}>Cancel</Text>
                                </TouchableOpacity>
                                <TouchableOpacity
                                    style={styles.datePickerConfirm}
                                    onPress={() => handleDateChange({ type: 'set' }, selectedDate)}
                                >
                                    <Text style={styles.datePickerConfirmText}>Show Activity</Text>
                                </TouchableOpacity>
                            </View>
                        </View>
                    </View>
                </Modal>
            )}

            {/* ✅ NEW: Vendor Filter Modal */}
            <Modal
                visible={showVendorModal}
                transparent={true}
                animationType="slide"
                onRequestClose={() => setShowVendorModal(false)}
            >
                <View style={styles.modalOverlay}>
                    <View style={styles.vendorModalContainer}>
                        {/* Modal Header */}
                        <View style={styles.vendorModalHeader}>
                            <View>
                                <Text style={styles.vendorModalTitle}>Filter by Vendors</Text>
                                {selectedVendors.length > 0 && (
                                    <Text style={styles.vendorModalSubtitle}>
                                        {selectedVendors.length} vendor{selectedVendors.length > 1 ? 's' : ''} selected
                                    </Text>
                                )}
                            </View>
                            <TouchableOpacity
                                onPress={() => setShowVendorModal(false)}
                                style={styles.sheetCloseButton}
                                accessibilityRole="button"
                                accessibilityLabel={tr("Close")}
                            >
                                <Ionicons name="close" size={24} color={Colors.textSecondary} />
                            </TouchableOpacity>
                        </View>

                        {/* Vendor List */}
                        <ScrollView style={styles.vendorList}>
                            {/* All Vendors Option */}
                            <TouchableOpacity
                                style={[
                                    styles.vendorItem,
                                    selectedVendors.length === 0 && styles.vendorItemActive
                                ]}
                                accessibilityRole="checkbox"
                                accessibilityState={{ checked: selectedVendors.length === 0 }}
                                onPress={() => {
                                    setSelectedVendors([]);
                                }}
                            >
                                <View style={styles.vendorItemLeft}>
                                    <View style={[
                                        styles.checkbox,
                                        selectedVendors.length === 0 && styles.checkboxChecked
                                    ]}>
                                        {selectedVendors.length === 0 && (
                                            <Ionicons name="checkmark" size={16} color={Colors.onPrimary} />
                                        )}
                                    </View>
                                    <Ionicons
                                        name="apps-outline"
                                        size={20}
                                        color={selectedVendors.length === 0 ? Colors.primaryText : Colors.textSecondary}
                                    />
                                    <Text style={[
                                        styles.vendorItemText,
                                        selectedVendors.length === 0 && styles.vendorItemTextActive
                                    ]}>
                                        All Vendors
                                    </Text>
                                </View>
                            </TouchableOpacity>

                            {/* Divider */}
                            {availableVendors.length > 0 && (
                                <View style={styles.vendorDivider} />
                            )}

                            {/* Individual Vendors */}
                            {availableVendors.length > 0 ? (
                                availableVendors.map((vendor, index) => {
                                    const isSelected = selectedVendors.includes(vendor);
                                    return (
                                        <TouchableOpacity
                                            key={index}
                                            style={[
                                                styles.vendorItem,
                                                isSelected && styles.vendorItemActive
                                            ]}
                                            accessibilityRole="checkbox"
                                            accessibilityState={{ checked: isSelected }}
                                            onPress={() => {
                                                if (isSelected) {
                                                    // Remove vendor from selection
                                                    setSelectedVendors(selectedVendors.filter(v => v !== vendor));
                                                } else {
                                                    // Add vendor to selection
                                                    setSelectedVendors([...selectedVendors, vendor]);
                                                }
                                            }}
                                        >
                                            <View style={styles.vendorItemLeft}>
                                                <View style={[
                                                    styles.checkbox,
                                                    isSelected && styles.checkboxChecked
                                                ]}>
                                                    {isSelected && (
                                                        <Ionicons name="checkmark" size={16} color={Colors.onPrimary} />
                                                    )}
                                                </View>
                                                <Ionicons
                                                    name="person-outline"
                                                    size={20}
                                                    color={isSelected ? Colors.primaryText : Colors.textSecondary}
                                                />
                                                <Text style={[
                                                    styles.vendorItemText,
                                                    isSelected && styles.vendorItemTextActive
                                                ]}>
                                                    {vendor}
                                                </Text>
                                            </View>
                                        </TouchableOpacity>
                                    );
                                })
                            ) : (
                                <View style={styles.noVendorsContainer}>
                                    <Ionicons name="business-outline" size={48} color={Colors.textTertiary} />
                                    <Text style={styles.noVendorsText}>No vendors found</Text>
                                    <Text style={styles.noVendorsHint}>
                                        Add materials with contractor names to see vendors here
                                    </Text>
                                </View>
                            )}
                        </ScrollView>

                        {/* Modal Footer */}
                        <View style={styles.vendorModalFooter}>
                            {selectedVendors.length > 0 && (
                                <TouchableOpacity
                                    style={styles.clearFilterButton}
                                    onPress={() => {
                                        setSelectedVendors([]);
                                    }}
                                >
                                    <Ionicons name="close-circle-outline" size={18} color={Colors.errorText} />
                                    <Text style={styles.clearFilterButtonText}>Clear All Filters</Text>
                                </TouchableOpacity>
                            )}
                            <TouchableOpacity
                                style={styles.applyFilterButton}
                                onPress={() => setShowVendorModal(false)}
                            >
                                <Ionicons name="checkmark-circle" size={18} color={Colors.onPrimary} />
                                <Text style={styles.applyFilterButtonText}>
                                    Apply {selectedVendors.length > 0 ? `(${selectedVendors.length})` : ''}
                                </Text>
                            </TouchableOpacity>
                        </View>
                    </View>
                </View>
            </Modal>

            {/* 🧾 Full-screen vendor bill viewer */}
            <BillViewerModal
                visible={billViewer !== null}
                images={billViewer?.images || []}
                initialIndex={billViewer?.index || 0}
                onClose={() => setBillViewer(null)}
            />

            {/* ⚠️ Warning Detail Modal */}
            <Modal
                visible={!!selectedWarningModal}
                transparent={true}
                animationType="slide"
                onRequestClose={() => setSelectedWarningModal(null)}
            >
                <View style={styles.modalOverlay}>
                    <View style={styles.warningModalContent}>
                        <View style={styles.warningModalHeader}>
                            <Text style={styles.warningModalTitle} accessibilityRole="header">Payment Details</Text>
                            <TouchableOpacity
                                onPress={() => setSelectedWarningModal(null)}
                                style={styles.sheetCloseButton}
                                accessibilityRole="button"
                                accessibilityLabel={tr("Close")}
                            >
                                <Ionicons name="close" size={20} color={Colors.textSecondary} />
                            </TouchableOpacity>
                        </View>

                        {selectedWarningModal && (() => {
                            const modalStatus = getPaymentStatus(selectedWarningModal);
                            const modalTone = BADGE_TONES[modalStatus.tone];
                            const modalPaid = selectedWarningModal.status === 'paid';
                            return (
                            <View style={styles.warningModalBody}>
                                <View style={styles.warningModalBadgeRow}>
                                    <View style={[styles.activityBadge, { backgroundColor: modalTone.bg }]}>
                                        <Ionicons name={modalStatus.icon as any} size={15} color={modalTone.fg} />
                                        <Text style={[styles.activityBadgeText, { color: modalTone.fg }]}>{modalStatus.label}</Text>
                                    </View>
                                </View>

                                <Text style={styles.warningModalItemTitle}>{selectedWarningModal.title}</Text>

                                <View style={styles.warningModalDetailBox}>
                                    <View style={styles.warningModalDetailRow}>
                                        <Text style={styles.warningModalDetailLabel}>Pay To</Text>
                                        <Text style={styles.warningModalDetailVal}>{rawText(selectedWarningModal.vendorName)}</Text>
                                    </View>
                                    <View style={styles.warningModalDetailRow}>
                                        <Text style={styles.warningModalDetailLabel}>Project</Text>
                                        <Text style={styles.warningModalDetailVal}>{rawText(selectedWarningModal.projectName)}</Text>
                                    </View>
                                    {selectedWarningModal.sectionName && (
                                        <View style={styles.warningModalDetailRow}>
                                            <Text style={styles.warningModalDetailLabel}>Section</Text>
                                            <Text style={styles.warningModalDetailVal}>{rawText(selectedWarningModal.sectionName)}</Text>
                                        </View>
                                    )}
                                    {selectedWarningModal.dueDate && (
                                        <View style={styles.warningModalDetailRow}>
                                            <Text style={styles.warningModalDetailLabel}>Due</Text>
                                            <Text style={[styles.warningModalDetailVal, !modalPaid && { color: Colors.warningText, fontWeight: '700' }]}>{selectedWarningModal.dueDate}</Text>
                                        </View>
                                    )}
                                    <View style={styles.warningModalDetailRow}>
                                        <Text style={styles.warningModalDetailLabel}>{modalPaid ? 'Amount Paid' : 'Amount Due'}</Text>
                                        <Text style={styles.warningModalDetailAmount}>₹{selectedWarningModal.amount.toLocaleString('en-IN')}</Text>
                                    </View>
                                </View>

                                {selectedWarningModal.description ? (
                                    <View style={styles.warningModalDescBox}>
                                        <Text style={styles.warningModalDescTitle}>Notes</Text>
                                        <Text style={styles.warningModalDescText}>{selectedWarningModal.description}</Text>
                                    </View>
                                ) : null}

                                <View style={styles.warningModalActions}>
                                    <TouchableOpacity
                                        style={[styles.warningModalPrimaryBtn, modalPaid && styles.warningActionPaidBtn]}
                                        onPress={() => {
                                            toggleWarningPaidStatus(selectedWarningModal.id);
                                            setSelectedWarningModal(prev => prev ? { ...prev, status: prev.status === 'paid' ? 'pending' : 'paid' } : null);
                                        }}
                                        accessibilityRole="button"
                                    >
                                        <Ionicons name={modalPaid ? 'arrow-undo-outline' : 'checkmark'} size={18} color={modalPaid ? Colors.textPrimary : '#FFFFFF'} />
                                        <Text style={[styles.warningModalPrimaryBtnText, modalPaid && { color: Colors.textPrimary }]}>
                                            {modalPaid ? 'Mark as Unpaid' : 'Mark as Paid'}
                                        </Text>
                                    </TouchableOpacity>
                                </View>
                            </View>
                            );
                        })()}
                    </View>
                </View>
            </Modal>
        </SafeAreaView>
    );
};

const styles = themed(() => (StyleSheet.create({
    container: {
        flex: 1,
        backgroundColor: Colors.background,
    },
    header: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: 16,
        paddingVertical: 10,
        minHeight: 64,
        backgroundColor: Colors.surface,
    },
    backButton: {
        width: 44,
        height: 44,
        borderRadius: 22,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: Colors.fill,
        marginRight: 12,
    },
    headerContent: {
        flex: 1,
    },
    headerTitle: {
        fontSize: 22,
        fontWeight: '700',
        color: Colors.textPrimary,
        letterSpacing: -0.5,
    },
    headerSubtitle: {
        fontSize: 13,
        color: Colors.textSecondary,
        marginTop: 1,
        fontWeight: '500',
    },
    // ✅ NEW: Vendor Filter Button Styles
    vendorFilterButton: {
        width: 44,
        height: 44,
        borderRadius: 22,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: Colors.primaryLight,
        position: 'relative',
    },
    vendorFilterButtonActive: {
        backgroundColor: Colors.primary,
    },
    vendorFilterBadge: {
        position: 'absolute',
        top: -2,
        right: -2,
        backgroundColor: Colors.errorText,
        borderRadius: 10,
        minWidth: 20,
        height: 20,
        paddingHorizontal: 4,
        justifyContent: 'center',
        alignItems: 'center',
        borderWidth: 2,
        borderColor: Colors.surface,
    },
    vendorFilterBadgeText: {
        fontSize: 11,
        fontWeight: '700',
        color: Colors.onPrimary,
    },
    // ✅ NEW: Vendor Modal Styles
    modalOverlay: {
        flex: 1,
        backgroundColor: 'rgba(0, 0, 0, 0.5)',
        justifyContent: 'flex-end',
    },
    vendorModalContainer: {
        backgroundColor: Colors.surface,
        borderTopLeftRadius: 24,
        borderTopRightRadius: 24,
        maxHeight: '70%',
        shadowColor: '#000',
        shadowOffset: { width: 0, height: -4 },
        shadowOpacity: 0.15,
        shadowRadius: 12,
        elevation: 10,
    },
    vendorModalHeader: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        paddingHorizontal: 20,
        paddingVertical: 16,
        borderBottomWidth: 1,
        borderBottomColor: Colors.borderLight,
    },
    vendorModalTitle: {
        fontSize: 19,
        fontWeight: '700',
        color: Colors.textPrimary,
    },
    vendorModalSubtitle: {
        fontSize: 13,
        color: Colors.textSecondary,
        marginTop: 2,
    },
    vendorList: {
        maxHeight: 400,
    },
    vendorItem: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        paddingHorizontal: 20,
        paddingVertical: 16,
        borderBottomWidth: 1,
        borderBottomColor: Colors.borderLight,
    },
    vendorItemActive: {
        backgroundColor: Colors.background,
    },
    vendorItemLeft: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
        flex: 1,
    },
    // ✅ NEW: Checkbox styles
    checkbox: {
        width: 22,
        height: 22,
        borderRadius: 6,
        borderWidth: 2,
        borderColor: Colors.border,
        justifyContent: 'center',
        alignItems: 'center',
        backgroundColor: Colors.surface,
    },
    checkboxChecked: {
        backgroundColor: Colors.primary,
        borderColor: Colors.primary,
    },
    vendorItemText: {
        fontSize: 15,
        fontWeight: '500',
        color: Colors.textSecondary,
        flex: 1,
    },
    vendorItemTextActive: {
        color: Colors.textPrimary,
        fontWeight: '600',
    },
    vendorDivider: {
        height: 8,
        backgroundColor: Colors.background,
    },
    noVendorsContainer: {
        alignItems: 'center',
        justifyContent: 'center',
        paddingVertical: 48,
        paddingHorizontal: 32,
    },
    noVendorsText: {
        fontSize: 16,
        fontWeight: '600',
        color: Colors.textSecondary,
        marginTop: 16,
        marginBottom: 8,
    },
    noVendorsHint: {
        fontSize: 13,
        color: Colors.textTertiary,
        textAlign: 'center',
        lineHeight: 18,
    },
    vendorModalFooter: {
        paddingHorizontal: 20,
        paddingVertical: 16,
        borderTopWidth: 1,
        borderTopColor: Colors.borderLight,
        flexDirection: 'row',
        gap: 12,
    },
    clearFilterButton: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 8,
        paddingVertical: 12,
        paddingHorizontal: 20,
        borderRadius: 12,
        backgroundColor: Colors.errorLight,
        borderWidth: 1,
        borderColor: Colors.errorBorder,
        flex: 1,
    },
    clearFilterButtonText: {
        fontSize: 14,
        fontWeight: '600',
        color: Colors.errorText,
    },
    // ✅ NEW: Apply button styles
    applyFilterButton: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 8,
        paddingVertical: 12,
        paddingHorizontal: 20,
        borderRadius: 12,
        backgroundColor: Colors.primary,
        flex: 1,
    },
    applyFilterButtonText: {
        fontSize: 14,
        fontWeight: '600',
        color: Colors.onPrimary,
    },
    scrollView: {
        flex: 1,
    },
    activitiesList: {
        padding: 16,
    },
    activityItem: {
        marginBottom: 12,
        borderRadius: 20,
        overflow: 'hidden',
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 4 },
        shadowOpacity: 0.1,
        shadowRadius: 12,
        elevation: 5,
    },
    activityGradient: {
        flexDirection: 'row',
        padding: 16,
        borderRadius: 20,
    },
    iconContainer: {
        width: 52,
        height: 52,
        borderRadius: 16,
        justifyContent: 'center',
        alignItems: 'center',
        marginRight: 16,
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 2 },
        shadowOpacity: 0.2,
        shadowRadius: 4,
        elevation: 3,
    },
    activityHeader: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'flex-start',
        marginBottom: 8,
        gap: 8,
    },
    categoryBadge: {
        paddingHorizontal: 8,
        paddingVertical: 4,
        borderRadius: 6,
    },
    categoryBadgeText: {
        fontSize: 11,
        fontWeight: '700',
        textTransform: 'uppercase',
        letterSpacing: 0.5,
    },
    userBadge: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
    },
    userAvatarSmall: {
        width: 24,
        height: 24,
        borderRadius: 12,
        justifyContent: 'center',
        alignItems: 'center',
    },
    userAvatarSmallText: {
        fontSize: 11,
        fontWeight: '700',
        color: Colors.onPrimary,
    },
    activityContent: {
        flex: 1,
    },
    activityDescription: {
        fontSize: 15,
        fontWeight: '600',
        color: Colors.textPrimary,
        marginBottom: 4,
        flex: 1,
        lineHeight: 20,
    },
    activityMessage: {
        fontSize: 13,
        color: Colors.textSecondary,
        marginBottom: 8,
        lineHeight: 18,
    },
    activityCost: {
        fontSize: 16,
        fontWeight: '700',
        color: Colors.successText,
        marginBottom: 4,
    },
    activityMeta: {
        flexDirection: 'row',
        alignItems: 'center',
    },
    activityUser: {
        fontSize: 12,
        color: Colors.textSecondary,
        fontWeight: '500',
    },
    activityDot: {
        fontSize: 12,
        color: Colors.textTertiary,
        marginHorizontal: 6,
    },
    activityTime: {
        fontSize: 12,
        color: Colors.textTertiary,
    },
    // Material Activity Card Styles
    materialActivityCard: {
        marginBottom: 16,
        borderRadius: 20,
        backgroundColor: Colors.surface,
        borderWidth: 1,
        borderColor: Colors.border,
        shadowColor: '#0F172A',
        shadowOffset: { width: 0, height: 4 },
        shadowOpacity: 0.05,
        shadowRadius: 12,
        elevation: 2,
    },
    materialActivityGradient: {
        padding: 16,
        borderRadius: 20,
        overflow: 'hidden',
        backgroundColor: Colors.surface,
    },
    materialActivityHeader: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        marginBottom: 12,
    },
    activityBadge: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingHorizontal: 10,
        paddingVertical: 5,
        borderRadius: 20,
        gap: 6,
    },
    activityBadgeText: {
        fontSize: 13,
        fontWeight: '700',
    },
    materialActivityTime: {
        fontSize: 12,
        color: Colors.textTertiary,
        fontWeight: '500',
    },
    materialActivityTimeFooter: {
        fontSize: 12,
        color: Colors.textTertiary,
    },
    projectInfo: {
        flexDirection: 'row',
        flexWrap: 'wrap',
        gap: 6,
        marginBottom: 12,
    },
    projectInfoItem: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 5,
        backgroundColor: Colors.background,
        paddingHorizontal: 8,
        paddingVertical: 4,
        borderRadius: 8,
    },
    projectInfoText: {
        fontSize: 13,
        color: Colors.textSecondary,
        fontWeight: '500',
    },
    materialsList: {
        gap: 10,
        marginBottom: 12,
    },
    materialItem: {
        flexDirection: 'row',
        alignItems: 'center',
        backgroundColor: Colors.background,
        paddingVertical: 10,
        paddingHorizontal: 12,
        borderRadius: 14,
    },
    materialIconSmall: {
        width: 38,
        height: 38,
        borderRadius: 11,
        justifyContent: 'center',
        alignItems: 'center',
        marginRight: 12,
        backgroundColor: Colors.fill,
    },
    materialDetails: {
        flex: 1,
    },
    materialName: {
        fontSize: 15,
        fontWeight: '600',
        color: Colors.textPrimary,
        marginBottom: 2,
    },
    materialQuantity: {
        fontSize: 13,
        color: Colors.textSecondary,
        fontWeight: '500',
        fontVariant: ['tabular-nums'],
    },
    materialCost: {
        fontSize: 13,
        color: Colors.successText,
        fontWeight: '700',
    },
    laborCategory: {
        fontSize: 12,
        color: Colors.textSecondary,
        marginTop: 2,
    },
    laborDescriptionCard: {
        backgroundColor: Colors.warningLight,
        borderRadius: 12,
        marginTop: 6,
        overflow: 'hidden',
        flexDirection: 'row',
    },
    laborDescriptionContent: {
        flex: 1,
        flexDirection: 'row',
        alignItems: 'flex-start',
        paddingVertical: 10,
        paddingHorizontal: 12,
        gap: 8,
    },
    laborDescriptionLabel: {
        fontSize: 12,
        fontWeight: '700',
        color: Colors.warningText,
        marginBottom: 2,
    },
    laborDescriptionText: {
        fontSize: 13,
        color: Colors.orangeText,
        lineHeight: 18,
        fontWeight: '500',
    },
    totalCostContainer: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        backgroundColor: Colors.fill,
        paddingVertical: 12,
        paddingHorizontal: 16,
        borderRadius: 14,
        marginBottom: 12,
    },
    totalCostLabel: {
        fontSize: 14,
        fontWeight: '600',
        color: Colors.textSecondary,
    },
    totalCostValue: {
        fontSize: 19,
        fontWeight: '700',
        color: Colors.textPrimary,
        letterSpacing: -0.3,
        fontVariant: ['tabular-nums'],
    },
    phaseProgressContainer: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        marginBottom: 8,
    },
    phaseProgressLabel: {
        flex: 1,
        fontSize: 14,
        fontWeight: '600',
        color: Colors.textPrimary,
        marginRight: 8,
    },
    phaseProgressValue: {
        fontSize: 14,
        fontWeight: '700',
        color: Colors.textPrimary,
        fontVariant: ['tabular-nums'],
    },
    phaseProgressBarTrack: {
        height: 6,
        backgroundColor: Colors.fill,
        borderRadius: 3,
        overflow: 'hidden',
        marginBottom: 12,
    },
    phaseProgressBarFill: {
        height: '100%',
        borderRadius: 3,
    },
    messageContainer: {
        flexDirection: 'row',
        alignItems: 'flex-start',
        gap: 8,
        backgroundColor: Colors.background,
        paddingVertical: 10,
        paddingHorizontal: 12,
        borderRadius: 12,
        marginBottom: 12,
    },
    messageText: {
        flex: 1,
        fontSize: 14,
        color: Colors.textSecondary,
        lineHeight: 19,
    },
    // 🧾 Vendor bill block on material activity cards
    billContainer: {
        backgroundColor: Colors.background,
        borderRadius: 14,
        padding: 12,
        marginBottom: 12,
        gap: 10,
    },
    billHeaderRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
    },
    billHeaderText: {
        flex: 1,
        fontSize: 14,
        fontWeight: '700',
        color: Colors.textPrimary,
    },
    billViewAllBtn: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 2,
    },
    billViewAllText: {
        fontSize: 14,
        fontWeight: '600',
        color: Colors.primaryText,
    },
    billThumbRow: {
        flexDirection: 'row',
        flexWrap: 'wrap',
        gap: 8,
    },
    billThumb: {
        width: 60,
        height: 60,
        borderRadius: 10,
        borderWidth: 1,
        borderColor: Colors.border,
        backgroundColor: Colors.fill,
    },
    materialActivityFooter: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        paddingTop: 12,
        borderTopWidth: StyleSheet.hairlineWidth,
        borderTopColor: Colors.border,
    },
    userInfo: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
    },
    userAvatar: {
        width: 30,
        height: 30,
        borderRadius: 15,
        backgroundColor: Colors.primaryLight,
        justifyContent: 'center',
        alignItems: 'center',
    },
    userAvatarText: {
        fontSize: 13,
        fontWeight: '700',
        color: Colors.primaryText,
    },
    userName: {
        flexShrink: 1,
        fontSize: 14,
        fontWeight: '600',
        color: Colors.textPrimary,
    },
    materialCountBadge: {
        backgroundColor: Colors.fill,
        paddingHorizontal: 10,
        paddingVertical: 5,
        borderRadius: 6,
    },
    materialCountText: {
        fontSize: 12,
        fontWeight: '600',
        color: Colors.textSecondary,
    },
    centerContainer: {
        flex: 1,
        justifyContent: 'center',
        alignItems: 'center',
        paddingVertical: 100,
        paddingHorizontal: 42,
    },
    loadingContainer: {
        padding: 20,
    },
    loadingHeader: {
        alignItems: 'center',
        marginBottom: 30,
    },
    loadingText: {
        marginTop: 16,
        fontSize: 16,
        color: Colors.textSecondary,
        fontWeight: '600',
    },
    skeletonCard: {
        flexDirection: 'row',
        backgroundColor: Colors.background,
        borderRadius: 16,
        padding: 16,
        marginBottom: 12,
        alignItems: 'center',
    },
    skeletonIcon: {
        width: 52,
        height: 52,
        borderRadius: 16,
        backgroundColor: Colors.fillStrong,
        marginRight: 16,
    },
    skeletonContent: {
        flex: 1,
    },
    skeletonLine: {
        height: 16,
        backgroundColor: Colors.fillStrong,
        borderRadius: 8,
        marginBottom: 8,
        width: '80%',
    },
    skeletonLineSmall: {
        height: 12,
        backgroundColor: Colors.fillStrong,
        borderRadius: 6,
        marginBottom: 6,
        width: '60%',
    },
    skeletonLineTiny: {
        height: 10,
        backgroundColor: Colors.fillStrong,
        borderRadius: 5,
        width: '40%',
    },
    errorText: {
        marginTop: 16,
        fontSize: 17,
        color: Colors.textPrimary,
        fontWeight: '700',
        textAlign: 'center',
    },
    retryButton: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
        marginTop: 20,
        backgroundColor: Colors.primary,
        paddingHorizontal: 26,
        minHeight: 46,
        borderRadius: 23,
    },
    retryButtonText: {
        color: Colors.onPrimary,
        fontSize: 15,
        fontWeight: '700',
    },
    errorHint: {
        marginTop: 8,
        fontSize: 14,
        color: Colors.textSecondary,
        textAlign: 'center',
        lineHeight: 20,
    },
    errorActions: {
        flexDirection: 'row',
        gap: 12,
        marginTop: 20,
    },
    debugButton: {
        backgroundColor: Colors.warning,
    },
    emptyStateGradient: {
        padding: 42,
        borderRadius: 24,
        alignItems: 'center',
        margin: 20,
    },
    emptyIconContainer: {
        width: 120,
        height: 120,
        borderRadius: 60,
        backgroundColor: Colors.surface,
        justifyContent: 'center',
        alignItems: 'center',
        marginBottom: 20,
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 4 },
        shadowOpacity: 0.1,
        shadowRadius: 12,
        elevation: 5,
    },
    emptyTitle: {
        fontSize: 22,
        fontWeight: '700',
        color: Colors.textPrimary,
        marginBottom: 8,
    },
    emptySubtitle: {
        fontSize: 15,
        color: Colors.textSecondary,
        textAlign: 'center',
        lineHeight: 22,
        marginBottom: 26,
    },
    emptyActionButton: {
        flexDirection: 'row',
        alignItems: 'center',
        backgroundColor: Colors.primary,
        paddingHorizontal: 26,
        paddingVertical: 12,
        borderRadius: 12,
        gap: 8,
        shadowColor: '#3A78B5',
        shadowOffset: { width: 0, height: 4 },
        shadowOpacity: 0.3,
        shadowRadius: 8,
        elevation: 4,
    },
    emptyActionText: {
        color: Colors.onPrimary,
        fontSize: 16,
        fontWeight: '600',
    },
    // Date Group Styles
    dateGroupContainer: {
        marginBottom: 20,
    },
    dateHeader: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'baseline',
        paddingHorizontal: 4,
        marginBottom: 10,
    },
    activityCountText: {
        fontSize: 13,
        fontWeight: '500',
        color: Colors.textSecondary,
    },
    dateHeaderText: {
        fontSize: 17,
        fontWeight: '700',
        color: Colors.textPrimary,
        letterSpacing: -0.3,
    },
    // New simplified activity card styles
    activityItemNew: {
        flexDirection: 'row',
        backgroundColor: Colors.surface,
        borderRadius: 20,
        padding: 16,
        marginBottom: 16,
        borderWidth: 1,
        borderColor: Colors.border,
        shadowColor: '#0F172A',
        shadowOffset: { width: 0, height: 4 },
        shadowOpacity: 0.05,
        shadowRadius: 12,
        elevation: 2,
    },
    activityItemPressedNew: {
        backgroundColor: Colors.fill,
    },
    orderLinkNew: {
        flexDirection: 'row',
        alignItems: 'center',
        alignSelf: 'flex-start',
        gap: 6,
        backgroundColor: Colors.primaryLight,
        paddingHorizontal: 10,
        paddingVertical: 6,
        borderRadius: 999,
        marginBottom: 12,
    },
    orderLinkTextNew: {
        fontSize: 13,
        fontWeight: '600',
        color: Colors.primaryText,
    },
    iconContainerNew: {
        width: 44,
        height: 44,
        borderRadius: 13,
        justifyContent: 'center',
        alignItems: 'center',
        marginRight: 12,
    },
    activityContentNew: {
        flex: 1,
    },
    activityHeaderNew: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'flex-start',
        marginBottom: 8,
    },
    activityDescriptionNew: {
        flex: 1,
        fontSize: 15,
        fontWeight: '600',
        color: Colors.textPrimary,
        lineHeight: 20,
        marginRight: 8,
    },
    categoryBadgeNew: {
        backgroundColor: Colors.fill,
        paddingHorizontal: 8,
        paddingVertical: 3,
        borderRadius: 8,
    },
    categoryBadgeTextNew: {
        fontSize: 12,
        fontWeight: '600',
        color: Colors.textSecondary,
    },
    activityMessageNew: {
        fontSize: 14,
        color: Colors.textSecondary,
        marginBottom: 12,
        lineHeight: 19,
    },
    activityFooterNew: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
    },
    userInfoNew: {
        flexDirection: 'row',
        alignItems: 'center',
    },
    userAvatarNew: {
        width: 28,
        height: 28,
        borderRadius: 14,
        justifyContent: 'center',
        alignItems: 'center',
        marginRight: 8,
    },
    userAvatarTextNew: {
        fontSize: 12,
        fontWeight: '700',
        color: Colors.onPrimary,
    },
    userNameNew: {
        fontSize: 14,
        fontWeight: '600',
        color: Colors.textPrimary,
    },
    activityTimeNew: {
        fontSize: 13,
        color: Colors.textSecondary,
        fontWeight: '500',
    },
    // Load More Button Styles
    loadMoreContainer: {
        alignItems: 'center',
        paddingVertical: 26,
        paddingHorizontal: 16,
    },
    loadMoreButton: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 8,
        backgroundColor: Colors.primaryLight,
        paddingHorizontal: 22,
        minHeight: 46,
        borderRadius: 23,
    },
    loadMoreButtonSecondary: {
        backgroundColor: Colors.surface,
        borderWidth: 2,
        borderColor: Colors.primary,
        shadowColor: '#000',
        shadowOpacity: 0.1,
    },
    loadMoreButtonDisabled: {
        opacity: 0.6,
    },
    loadMoreText: {
        color: Colors.primaryText,
        fontSize: 15,
        fontWeight: '700',
    },
    loadMoreTextSecondary: {
        color: Colors.primaryText,
    },
    // Traditional Pagination Styles
    paginationContainer: {
        marginTop: 26,
        paddingTop: 20,
        borderTopWidth: 1,
        borderTopColor: Colors.border,
        alignItems: 'center',
        gap: 16,
    },
    paginationLoadingContainer: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
        marginBottom: 12,
    },
    paginationLoadingText: {
        fontSize: 14,
        color: Colors.textSecondary,
        fontStyle: 'italic',
    },
    paginationControls: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 16,
    },
    paginationButton: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingVertical: 10,
        paddingHorizontal: 16,
        borderRadius: 10,
        backgroundColor: Colors.background,
        borderWidth: 1,
        borderColor: Colors.border,
        gap: 6,
        minWidth: 100,
        justifyContent: 'center',
    },
    paginationButtonDisabled: {
        backgroundColor: Colors.fill,
        borderColor: Colors.border,
    },
    paginationButtonText: {
        fontSize: 14,
        color: Colors.primaryText,
        fontWeight: '500',
    },
    paginationButtonTextDisabled: {
        color: Colors.textTertiary,
    },
    pageNumbersContainer: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
    },
    pageNumberButton: {
        width: 40,
        height: 40,
        borderRadius: 10,
        backgroundColor: Colors.background,
        borderWidth: 1,
        borderColor: Colors.border,
        alignItems: 'center',
        justifyContent: 'center',
    },
    pageNumberButtonActive: {
        backgroundColor: Colors.primary,
        borderColor: Colors.primary,
    },
    pageNumberText: {
        fontSize: 14,
        color: Colors.textSecondary,
        fontWeight: '500',
    },
    pageNumberTextActive: {
        color: Colors.onPrimary,
        fontWeight: '600',
    },
    paginationInfo: {
        alignItems: 'center',
        gap: 4,
    },
    paginationInfoText: {
        fontSize: 13,
        color: Colors.textSecondary,
        fontWeight: '500',
    },
    paginationTotalText: {
        fontSize: 12,
        color: Colors.textTertiary,
        fontStyle: 'italic',
    },
    paginationStatusContainer: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: Colors.primaryLight,
        paddingVertical: 8,
        paddingHorizontal: 16,
        borderRadius: 8,
        marginBottom: 12,
        gap: 8,
    },
    paginationStatusText: {
        fontSize: 13,
        color: Colors.primaryText,
        fontWeight: '500',
    },
    singlePageHint: {
        fontSize: 11,
        color: Colors.warningText,
        fontStyle: 'italic',
        textAlign: 'center',
        marginTop: 4,
    },
    // Pagination Banner Styles
    paginationBanner: {
        backgroundColor: Colors.primaryLight,
        borderBottomWidth: 1,
        borderBottomColor: Colors.primaryBorder,
        paddingHorizontal: 16,
        paddingVertical: 12,
    },
    paginationBannerContent: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 8,
    },
    paginationBannerText: {
        fontSize: 13,
        color: Colors.primaryText,
        fontWeight: '500',
        flex: 1,
        textAlign: 'center',
    },
    paginationBannerBadge: {
        backgroundColor: Colors.primary,
        paddingHorizontal: 8,
        paddingVertical: 4,
        borderRadius: 6,
    },
    paginationBannerBadgeText: {
        fontSize: 11,
        color: Colors.onPrimary,
        fontWeight: '600',
    },
    // Date Navigation Styles
    dateNavigationButton: {
        backgroundColor: Colors.successLight,
        borderColor: Colors.successBorder,
        minWidth: 120,
    },
    dateNavigationButtonText: {
        color: Colors.successText,
    },
    currentDateContainer: {
        alignItems: 'center',
        paddingHorizontal: 20,
        paddingVertical: 12,
    },
    currentDateBadge: {
        flexDirection: 'row',
        alignItems: 'center',
        backgroundColor: Colors.successLight,
        paddingHorizontal: 16,
        paddingVertical: 8,
        borderRadius: 12,
        borderWidth: 1,
        borderColor: Colors.successBorder,
        gap: 8,
        marginBottom: 4,
    },
    currentDateText: {
        fontSize: 16,
        fontWeight: '600',
        color: Colors.successText,
    },
    currentDateSubtext: {
        fontSize: 12,
        color: Colors.textSecondary,
        fontStyle: 'italic',
    },
    // Compact Date Navigation Styles
    navButtonTextDisabled: {
        color: Colors.textTertiary,
    },
    // iOS date picker sheet (Android uses the OS dialog instead)
    datePickerBackdrop: {
        flex: 1,
        backgroundColor: 'rgba(15, 23, 42, 0.55)',
        justifyContent: 'center',
        paddingHorizontal: 26,
    },
    datePickerSheet: {
        backgroundColor: Colors.surface,
        borderRadius: 18,
        padding: 16,
    },
    datePickerTitle: {
        fontSize: 16,
        fontWeight: '700',
        color: Colors.textPrimary,
        textAlign: 'center',
        marginBottom: 4,
    },
    datePickerActions: {
        flexDirection: 'row',
        gap: 10,
        marginTop: 8,
    },
    datePickerCancel: {
        flex: 1,
        paddingVertical: 12,
        borderRadius: 10,
        borderWidth: 1,
        borderColor: Colors.border,
        alignItems: 'center',
    },
    datePickerCancelText: {
        fontSize: 14,
        fontWeight: '600',
        color: Colors.textSecondary,
    },
    datePickerConfirm: {
        flex: 1.4,
        paddingVertical: 12,
        borderRadius: 10,
        backgroundColor: Colors.primary,
        alignItems: 'center',
    },
    datePickerConfirmText: {
        fontSize: 14,
        fontWeight: '700',
        color: Colors.onPrimary,
    },
    // Simple Empty State Styles (keeps all UI elements visible)
    simpleEmptyState: {
        padding: 42,
        alignItems: 'center',
        justifyContent: 'center',
        minHeight: 200,
    },
    simpleEmptyContainer: {
        alignItems: 'center',
        justifyContent: 'center',
    },
    simpleEmptyTitle: {
        fontSize: 19,
        fontWeight: '700',
        color: Colors.textPrimary,
        letterSpacing: -0.2,
        textAlign: 'center',
    },
    removeFilterButton: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: Colors.primary,
        minHeight: 46,
        paddingHorizontal: 22,
        borderRadius: 23,
        marginTop: 20,
    },
    removeFilterButtonText: {
        color: Colors.onPrimary,
        fontSize: 14,
        fontWeight: '600',
    },
    // Loading Animation Styles
    navigationBarLoading: {
        opacity: 0.8,
    },
    navButtonLoading: {
        backgroundColor: Colors.successLight,
        borderColor: Colors.successBorder,
    },
    dateBadgeLoading: {
        opacity: 0.9,
    },
    // Transfer details styles
    transferDetailsContainer: {
        backgroundColor: Colors.background,
        borderRadius: 14,
        padding: 12,
        marginBottom: 12,
    },
    transferRoute: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
    },
    transferProject: {
        flexDirection: 'row',
        alignItems: 'center',
        flex: 1,
        paddingHorizontal: 8,
    },
    transferProjectName: {
        fontSize: 13,
        fontWeight: '600',
        color: Colors.textPrimary,
        marginLeft: 6,
        flex: 1,
    },
    // ✅ NEW: Contractor info styles
    contractorInfoContainer: {
        backgroundColor: Colors.background,
        borderRadius: 12,
        paddingVertical: 10,
        paddingHorizontal: 12,
        marginBottom: 12,
    },
    contractorInfoItem: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
    },
    contractorLabel: {
        fontSize: 13,
        fontWeight: '500',
        color: Colors.textSecondary,
    },
    contractorName: {
        fontSize: 14,
        fontWeight: '700',
        color: Colors.primaryText,
        flex: 1,
    },
    // ⚠️ Warning Tab Styles
    warningTabHeaderRow: {
        flexDirection: 'row',
        alignItems: 'center',
    },
    warningsContentContainer: {
        padding: 16,
    },
    openPaymentsLink: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
        borderWidth: 1,
        borderColor: Colors.primaryText,
        borderRadius: 12,
        paddingVertical: 10,
        paddingHorizontal: 12,
        marginBottom: 12,
    },
    openPaymentsLinkText: {
        flex: 1,
        fontSize: 13,
        fontWeight: '700',
        color: Colors.primaryText,
    },
    warningSummaryCard: {
        backgroundColor: Colors.surface,
        borderRadius: 20,
        padding: 16,
        marginBottom: 16,
        borderWidth: 1,
        borderColor: Colors.border,
        shadowColor: '#0F172A',
        shadowOffset: { width: 0, height: 4 },
        shadowOpacity: 0.05,
        shadowRadius: 12,
        elevation: 2,
    },
    warningSummarySubtitle: {
        fontSize: 13,
        color: Colors.textSecondary,
        marginTop: 2,
    },
    warningTotalLabel: {
        fontSize: 13,
        color: Colors.textSecondary,
        fontWeight: '600',
    },
    warningTotalAmount: {
        fontSize: 34,
        fontWeight: '700',
        color: Colors.textPrimary,
        letterSpacing: -0.8,
        marginTop: 2,
        fontVariant: ['tabular-nums'],
    },
    warningGrid: {
        flexDirection: 'row',
        flexWrap: 'wrap',
        marginTop: 16,
        gap: 8,
    },
    warningGridItem: {
        flex: 1,
        minWidth: '45%',
        backgroundColor: Colors.background,
        borderRadius: 14,
        paddingVertical: 12,
        paddingHorizontal: 12,
        borderWidth: 1,
        borderColor: Colors.background,
    },
    warningGridItemActive: {
        backgroundColor: Colors.primaryLight,
        borderColor: Colors.primary,
    },
    warningGridLabel: {
        flexShrink: 1,
        fontSize: 13,
        color: Colors.textSecondary,
        fontWeight: '600',
    },
    warningGridValue: {
        fontSize: 16,
        fontWeight: '700',
        color: Colors.textPrimary,
        marginTop: 3,
        fontVariant: ['tabular-nums'],
    },
    warningGridCount: {
        fontSize: 13,
        color: Colors.primaryText,
        marginTop: 2,
        fontWeight: '600',
    },
    warningCategorySection: {
        marginBottom: 16,
    },
    warningCategoryHeader: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        backgroundColor: Colors.surface,
        borderRadius: 16,
        paddingHorizontal: 16,
        minHeight: 56,
        borderWidth: 1,
        borderColor: Colors.border,
    },
    warningCategoryHeaderTitleRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
        flex: 1,
        marginRight: 8,
    },
    warningCategoryIconBg: {
        width: 34,
        height: 34,
        borderRadius: 10,
        backgroundColor: Colors.primaryLight,
        justifyContent: 'center',
        alignItems: 'center',
    },
    warningCategoryTitleText: {
        fontSize: 15,
        fontWeight: '700',
        color: Colors.textPrimary,
    },
    warningCategoryBadge: {
        backgroundColor: Colors.fill,
        borderRadius: 12,
        paddingHorizontal: 8,
        paddingVertical: 2,
    },
    warningCategoryBadgeText: {
        fontSize: 12,
        fontWeight: '600',
        color: Colors.textSecondary,
    },
    warningCategoryAmountText: {
        fontSize: 15,
        fontWeight: '700',
        color: Colors.textPrimary,
        flexShrink: 0,
        fontVariant: ['tabular-nums'],
    },
    warningCardsGroup: {
        marginTop: 12,
    },
    // Pending payment cards reuse the Material tab's card styles; these are the extras.
    pendingCardPaid: {
        opacity: 0.85,
    },
    pendingDueChip: {
        backgroundColor: Colors.warningLight,
    },
    pendingDueChipText: {
        color: Colors.orangeText,
        fontWeight: '600',
    },
    pendingAmountContainer: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        backgroundColor: Colors.warningLight,
        paddingVertical: 12,
        paddingHorizontal: 16,
        borderRadius: 14,
        marginBottom: 12,
    },
    pendingAmountLabel: {
        fontSize: 14,
        fontWeight: '600',
        color: Colors.orangeText,
    },
    pendingAmountValue: {
        fontSize: 19,
        fontWeight: '700',
        color: Colors.warningText,
        letterSpacing: -0.3,
        flexShrink: 1,
        marginLeft: 12,
        fontVariant: ['tabular-nums'],
    },
    pendingNote: {
        flexDirection: 'row',
        alignItems: 'flex-start',
        gap: 8,
        backgroundColor: Colors.background,
        paddingVertical: 10,
        paddingHorizontal: 12,
        borderRadius: 12,
        marginBottom: 12,
    },
    warningCard: {
        backgroundColor: Colors.surface,
        borderRadius: 14,
        padding: 16,
        marginBottom: 10,
        borderWidth: 1,
        borderColor: Colors.border,
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 2 },
        shadowOpacity: 0.04,
        shadowRadius: 6,
        elevation: 2,
    },
    warningCardPaid: {
        backgroundColor: Colors.background,
        borderColor: Colors.border,
        opacity: 0.8,
    },
    warningCardHeader: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        marginBottom: 8,
    },
    warningBadgeRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
        flexWrap: 'wrap',
        flex: 1,
        marginRight: 8,
    },
    warningCategoryBadgeTag: {
        backgroundColor: Colors.fill,
        paddingHorizontal: 8,
        paddingVertical: 3,
        borderRadius: 6,
    },
    warningCategoryTagText: {
        fontSize: 11,
        color: Colors.textSecondary,
        fontWeight: '600',
    },
    warningAmountText: {
        fontSize: 16,
        fontWeight: '700',
        color: Colors.textPrimary,
        flexShrink: 0,
    },
    warningAmountTextPaid: {
        color: Colors.successText,
        textDecorationLine: 'line-through',
    },
    warningTitle: {
        fontSize: 15,
        fontWeight: '700',
        color: Colors.textPrimary,
        marginBottom: 6,
    },
    warningMetaRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
        flexWrap: 'wrap',
        marginBottom: 8,
    },
    warningMetaItem: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 4,
    },
    warningMetaItemDue: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 4,
        backgroundColor: Colors.warningLight,
        paddingHorizontal: 6,
        paddingVertical: 2,
        borderRadius: 4,
    },
    warningMetaText: {
        fontSize: 12,
        color: Colors.textSecondary,
        fontWeight: '500',
    },
    warningMetaTextDue: {
        fontSize: 11,
        color: Colors.orangeText,
        fontWeight: '600',
    },
    warningDescription: {
        fontSize: 12,
        color: Colors.textSecondary,
        backgroundColor: Colors.background,
        padding: 8,
        borderRadius: 6,
        marginBottom: 10,
        lineHeight: 16,
    },
    warningActionsRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
        marginTop: 2,
    },
    warningActionBtn: {
        flex: 1,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 6,
        minHeight: 44,
        borderRadius: 22,
    },
    warningActionPrimaryBtn: {
        backgroundColor: Colors.primary,
    },
    warningActionPaidBtn: {
        backgroundColor: Colors.fill,
    },
    warningActionBtnText: {
        color: Colors.onPrimary,
        fontSize: 14,
        fontWeight: '700',
    },
    warningActionSecondaryBtn: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 5,
        minHeight: 44,
        paddingHorizontal: 16,
        borderRadius: 22,
        backgroundColor: Colors.primaryLight,
    },
    warningActionSecondaryBtnText: {
        color: Colors.primaryText,
        fontSize: 14,
        fontWeight: '700',
    },
    emptyWarningContainer: {
        alignItems: 'center',
        justifyContent: 'center',
        paddingVertical: 36,
        paddingHorizontal: 26,
        backgroundColor: Colors.surface,
        borderRadius: 20,
        borderWidth: 1,
        borderColor: Colors.border,
    },
    emptyWarningTitle: {
        fontSize: 17,
        fontWeight: '700',
        color: Colors.textPrimary,
    },
    emptyWarningSubtitle: {
        fontSize: 14,
        color: Colors.textSecondary,
        textAlign: 'center',
        marginTop: 6,
        lineHeight: 20,
    },
    warningModalContent: {
        backgroundColor: Colors.surface,
        borderTopLeftRadius: 20,
        borderTopRightRadius: 20,
        padding: 20,
        maxHeight: '85%',
        width: '100%',
    },
    warningModalHeader: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        paddingBottom: 16,
        borderBottomWidth: 1,
        borderBottomColor: Colors.borderLight,
    },
    warningModalTitle: {
        fontSize: 19,
        fontWeight: '700',
        color: Colors.textPrimary,
    },
    warningModalBody: {
        marginTop: 16,
    },
    warningModalBadgeRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
        marginBottom: 10,
    },
    warningModalItemTitle: {
        fontSize: 17,
        fontWeight: '700',
        color: Colors.textPrimary,
        marginBottom: 16,
    },
    warningModalDetailBox: {
        backgroundColor: Colors.background,
        borderRadius: 12,
        padding: 16,
        borderWidth: 1,
        borderColor: Colors.border,
        gap: 10,
        marginBottom: 16,
    },
    warningModalDetailRow: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
    },
    warningModalDetailLabel: {
        fontSize: 13,
        color: Colors.textSecondary,
        fontWeight: '500',
    },
    warningModalDetailVal: {
        fontSize: 13,
        color: Colors.textPrimary,
        fontWeight: '600',
    },
    warningModalDetailAmount: {
        fontSize: 16,
        color: Colors.textPrimary,
        fontWeight: '700',
    },
    warningModalDescBox: {
        marginBottom: 16,
    },
    warningModalDescTitle: {
        fontSize: 13,
        fontWeight: '600',
        color: Colors.textPrimary,
        marginBottom: 4,
    },
    warningModalDescText: {
        fontSize: 13,
        color: Colors.textSecondary,
        lineHeight: 18,
    },
    warningModalActions: {
        marginTop: 8,
    },
    warningModalPrimaryBtn: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 8,
        backgroundColor: Colors.primary,
        minHeight: 48,
        borderRadius: 24,
    },
    warningModalPrimaryBtnText: {
        color: Colors.onPrimary,
        fontSize: 15,
        fontWeight: '700',
    },
    // Header actions
    headerActions: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
    },
    sheetCloseButton: {
        width: 44,
        height: 44,
        borderRadius: 22,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: Colors.fill,
    },

    // Activity / Payments switch and filter chips
    filterBar: {
        backgroundColor: Colors.surface,
        paddingHorizontal: 16,
        paddingBottom: 12,
        borderBottomWidth: StyleSheet.hairlineWidth,
        borderBottomColor: Colors.border,
    },
    segmented: {
        flexDirection: 'row',
        backgroundColor: Colors.fill,
        borderRadius: 14,
        padding: 4,
        gap: 4,
    },
    segment: {
        flex: 1,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 8,
        minHeight: 40,
        borderRadius: 10,
    },
    segmentSelected: {
        backgroundColor: Colors.surface,
        shadowColor: Colors.textPrimary,
        shadowOffset: { width: 0, height: 1 },
        shadowOpacity: 0.08,
        shadowRadius: 3,
        elevation: 2,
    },
    segmentText: {
        fontSize: 15,
        fontWeight: '600',
        color: Colors.textSecondary,
    },
    segmentTextSelected: {
        color: Colors.textPrimary,
    },
    segmentBadge: {
        minWidth: 20,
        height: 20,
        paddingHorizontal: 6,
        borderRadius: 10,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: Colors.errorText,
    },
    segmentBadgeText: {
        fontSize: 12,
        fontWeight: '700',
        color: Colors.onPrimary,
        fontVariant: ['tabular-nums'],
    },
    chipScroll: {
        marginHorizontal: -16,
        flexGrow: 0,
    },
    chipRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
        paddingHorizontal: 16,
        paddingTop: 12,
    },
    chip: {
        minHeight: 36,
        paddingHorizontal: 16,
        borderRadius: 18,
        justifyContent: 'center',
        backgroundColor: Colors.surface,
        borderWidth: 1,
        borderColor: Colors.border,
    },
    chipSelected: {
        backgroundColor: Colors.textPrimary,
        borderColor: Colors.textPrimary,
    },
    chipText: {
        fontSize: 14,
        fontWeight: '600',
        color: Colors.textPrimary,
    },
    chipTextSelected: {
        color: Colors.onPrimary,
    },
    subChipRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 4,
        paddingHorizontal: 16,
        paddingTop: 8,
    },
    subChip: {
        minHeight: 32,
        paddingHorizontal: 12,
        borderRadius: 16,
        justifyContent: 'center',
    },
    subChipSelected: {
        backgroundColor: Colors.primaryLight,
    },
    subChipText: {
        fontSize: 14,
        fontWeight: '600',
        color: Colors.textSecondary,
    },
    subChipTextSelected: {
        color: Colors.primaryText,
    },

    // Day stepper — the heading of the feed
    dayStepper: {
        marginHorizontal: 16,
        marginTop: 16,
        alignItems: 'center',
    },
    dayStepperRow: {
        flexDirection: 'row',
        alignItems: 'center',
        alignSelf: 'stretch',
    },
    dayStepButton: {
        width: 44,
        height: 44,
        borderRadius: 22,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: Colors.surface,
        borderWidth: 1,
        borderColor: Colors.border,
    },
    dayStepTitleButton: {
        flex: 1,
        alignItems: 'center',
        paddingHorizontal: 8,
        minHeight: 44,
        justifyContent: 'center',
    },
    dayStepTitleRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 4,
    },
    dayStepTitle: {
        flexShrink: 1,
        fontSize: 22,
        fontWeight: '700',
        color: Colors.textPrimary,
        letterSpacing: -0.5,
    },
    dayStepCaption: {
        fontSize: 13,
        fontWeight: '500',
        color: Colors.textSecondary,
        marginTop: 2,
        fontVariant: ['tabular-nums'],
    },
    backToTodayButton: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
        minHeight: 36,
        paddingHorizontal: 16,
        borderRadius: 18,
        marginTop: 10,
        backgroundColor: Colors.primaryLight,
    },
    backToTodayText: {
        fontSize: 14,
        fontWeight: '700',
        color: Colors.primaryText,
    },

    // Empty states
    emptyIconBadge: {
        width: 64,
        height: 64,
        borderRadius: 20,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: Colors.primaryLight,
        marginBottom: 16,
    },
    simpleEmptyBody: {
        fontSize: 15,
        lineHeight: 21,
        color: Colors.textSecondary,
        textAlign: 'center',
        marginTop: 6,
        maxWidth: 300,
    },

    // Payment cards
    paymentTitle: {
        fontSize: 16,
        fontWeight: '700',
        color: Colors.textPrimary,
        lineHeight: 22,
    },
    paymentPayee: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
        marginTop: 8,
        marginBottom: 12,
    },
    paymentPayeeAvatar: {
        width: 24,
        height: 24,
        borderRadius: 12,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: Colors.primaryLight,
    },
    paymentPayeeAvatarText: {
        fontSize: 12,
        fontWeight: '700',
        color: Colors.primaryText,
    },
    paymentPayeeName: {
        flexShrink: 1,
        fontSize: 14,
        fontWeight: '600',
        color: Colors.textPrimary,
    },
    warningGridLabelRow: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: 4,
    },
    warningGridLabelActive: {
        color: Colors.primaryText,
    },
    warningCategoryHeaderRight: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
        flexShrink: 0,
    },
})));

export default NotificationPage;
