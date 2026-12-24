import { EquipmentListSkeleton } from '@/components/EquipmentCardSkeleton';
import React, { useEffect, useState, useRef } from 'react';
import { Alert, rawText, Text, toast } from '@/i18n/native';
import {
    View,
    ScrollView,
    TouchableOpacity,
    StyleSheet,
    Animated,
    RefreshControl,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import apiClient from '@/utils/axiosConfig';
import { domain } from '@/lib/domain';
import { getClientId } from '@/functions/clientId';
import { PaidBy, reportLedgerResult } from '@/functions/partnership';
import { invalidateProjectPartnership } from '@/hooks/useProjectPartnership';
import Header from '@/components/details/Header';
import EquipmentFormModal from '@/components/details/EquipmentFormModal';
import { styles } from '@/style/details';
import { useSimpleNotifications } from '@/hooks/useSimpleNotifications';
import { useAuth } from '@/contexts/AuthContext';
import { Colors, themed } from '@/constants/theme';

interface Equipment {
    _id: string;
    type: string;
    category: string;
    quantity: number;
    perUnitCost: number;
    totalCost: number;
    costType?: 'rental' | 'purchase' | 'lease';
    rentalPeriod?: 'hourly' | 'daily' | 'weekly' | 'monthly';
    rentalDuration?: number;
    specifications?: {
        model?: string;
        brand?: string;
        capacity?: string;
        fuelType?: 'diesel' | 'petrol' | 'electric' | 'hybrid';
        operatorRequired?: boolean;
    };
    status: 'active' | 'completed' | 'cancelled' | 'maintenance';
    notes?: string;
    usageDate?: string;
    createdAt: string;
    miniSectionId?: string;
}

interface EquipmentCategory {
    name: string;
    description: string;
    equipment: Array<{
        type: string;
        description: string;
        defaultCost: number;
        unit: string;
    }>;
}

// API Response Types
interface ApiResponse<T = any> {
    success: boolean;
    message: string;
    data: T;
}

// Function to get equipment icon and color based on category and type
const getEquipmentIconAndColor = (category: string, type: string) => {
    const categoryMap: { [key: string]: { icon: keyof typeof Ionicons.glyphMap, color: string } } = {
        'Earthmoving & Excavation Equipment': { icon: 'construct-outline', color: Colors.primaryText },
        'Material Handling & Lifting': { icon: 'arrow-up-outline', color: Colors.successText },
        'Concrete & Paving Equipment': { icon: 'cube-outline', color: Colors.warningText },
        'Hauling & Transport Vehicles': { icon: 'car-outline', color: Colors.errorText },
        'Specialty & Finishing Equipment': { icon: 'settings-outline', color: Colors.primaryText },
    };

    // Specific equipment type overrides
    const typeMap: { [key: string]: { icon: keyof typeof Ionicons.glyphMap, color: string } } = {
        'Excavator': { icon: 'construct', color: Colors.primaryText },
        'Tower Crane': { icon: 'arrow-up', color: Colors.successText },
        'Concrete Mixer Truck': { icon: 'cube', color: Colors.warningText },
        'Dump Truck': { icon: 'car', color: Colors.errorText },
        'Generator': { icon: 'flash', color: Colors.primaryText },
        'Compressor': { icon: 'radio', color: Colors.tealText },
        'Welding Machine': { icon: 'flame', color: Colors.orangeText },
    };

    return typeMap[type] || categoryMap[category] || { icon: 'construct-outline', color: Colors.textSecondary };
};

// Equipment Card Component
interface EquipmentCardProps {
    equipment: Equipment;
    animation: Animated.Value;
    onDelete: () => void;
}

const EquipmentCard: React.FC<EquipmentCardProps> = ({ 
    equipment, 
    animation, 
    onDelete 
}) => {
    const { icon, color } = getEquipmentIconAndColor(equipment.category, equipment.type);
    
    const formatCurrency = (amount: number) => {
        return `₹${amount.toLocaleString('en-IN')}`;
    };

    const getCostTypeDisplay = (equipment: Equipment) => {
        if (equipment.costType === 'rental' && equipment.rentalPeriod && equipment.rentalDuration) {
            return `${equipment.costType} - ${equipment.rentalDuration} ${equipment.rentalPeriod}`;
        }
        return equipment.costType;
    };

    return (
        <Animated.View style={[equipmentCardStyles.equipmentCard, { opacity: animation }]}>
            <View style={equipmentCardStyles.equipmentHeader}>
                <View style={[equipmentCardStyles.equipmentIcon, { backgroundColor: `${color}20` }]}>
                    <Ionicons name={icon} size={24} color={color} />
                </View>
                <View style={equipmentCardStyles.equipmentInfo}>
                    <Text style={equipmentCardStyles.equipmentName}>{equipment.type}</Text>
                    <Text style={equipmentCardStyles.equipmentCategory}>{equipment.category}</Text>
                </View>
                <TouchableOpacity 
                    style={equipmentCardStyles.deleteButton}
                    onPress={onDelete}
                >
                    <Ionicons name="trash-outline" size={20} color={Colors.errorText} />
                </TouchableOpacity>
            </View>

            <View style={equipmentCardStyles.equipmentDetails}>
                <View style={equipmentCardStyles.detailRow}>
                    <Text style={equipmentCardStyles.detailLabel}>Quantity:</Text>
                    <Text style={equipmentCardStyles.detailValue}>{equipment.quantity}</Text>
                </View>
                <View style={equipmentCardStyles.detailRow}>
                    <Text style={equipmentCardStyles.detailLabel}>Per Unit Cost:</Text>
                    <Text style={equipmentCardStyles.detailValue}>{formatCurrency(equipment.perUnitCost)}</Text>
                </View>
                <View style={equipmentCardStyles.detailRow}>
                    <Text style={equipmentCardStyles.detailLabel}>Total Cost:</Text>
                    <Text style={[equipmentCardStyles.detailValue, equipmentCardStyles.totalCost]}>
                        {formatCurrency(equipment.totalCost)}
                    </Text>
                </View>
                <View style={equipmentCardStyles.detailRow}>
                    <Text style={equipmentCardStyles.detailLabel}>Type:</Text>
                    <Text style={equipmentCardStyles.detailValue}>{getCostTypeDisplay(equipment)}</Text>
                </View>
                
                {equipment.specifications && (
                    <>
                        {equipment.specifications.model && (
                            <View style={equipmentCardStyles.detailRow}>
                                <Text style={equipmentCardStyles.detailLabel}>Model:</Text>
                                <Text style={equipmentCardStyles.detailValue}>{rawText(equipment.specifications.model)}</Text>
                            </View>
                        )}
                        {equipment.specifications.brand && (
                            <View style={equipmentCardStyles.detailRow}>
                                <Text style={equipmentCardStyles.detailLabel}>Brand:</Text>
                                <Text style={equipmentCardStyles.detailValue}>{rawText(equipment.specifications.brand)}</Text>
                            </View>
                        )}
                        {equipment.specifications.capacity && (
                            <View style={equipmentCardStyles.detailRow}>
                                <Text style={equipmentCardStyles.detailLabel}>Capacity:</Text>
                                <Text style={equipmentCardStyles.detailValue}>{equipment.specifications.capacity}</Text>
                            </View>
                        )}
                    </>
                )}
                
                {equipment.notes && (
                    <View style={equipmentCardStyles.notesContainer}>
                        <Text style={equipmentCardStyles.detailLabel}>Notes:</Text>
                        <Text style={equipmentCardStyles.notesText}>{rawText(equipment.notes)}</Text>
                    </View>
                )}
            </View>

            <View style={equipmentCardStyles.equipmentFooter}>
                <View style={[equipmentCardStyles.statusBadge, { 
                    backgroundColor: equipment.status === 'active' ? Colors.success : Colors.textSecondary 
                }]}>
                    <Text style={equipmentCardStyles.statusText}>
                        {equipment.status.toUpperCase()}
                    </Text>
                </View>
                <Text style={equipmentCardStyles.dateText}>
                    {new Date(equipment.createdAt).toLocaleDateString()}
                </Text>
            </View>
        </Animated.View>
    );
};

const EquipmentManagement = () => {
    const params = useLocalSearchParams();
    const router = useRouter();
    const { user } = useAuth();
    const { sendProjectNotification } = useSimpleNotifications();
    
    const projectId = params.projectId as string;
    const projectName = params.projectName as string;
    const sectionId = params.sectionId as string;
    const sectionName = params.sectionName as string;

    const [equipment, setEquipment] = useState<Equipment[]>([]);
    const [categories, setCategories] = useState<{[key: string]: EquipmentCategory}>({});
    const [loading, setLoading] = useState(false);
    const [refreshing, setRefreshing] = useState(false);
    const [showEquipmentForm, setShowEquipmentForm] = useState(false);
    const [isAddingEquipment, setIsAddingEquipment] = useState(false);
    
    const cardAnimations = useRef<Animated.Value[]>([]).current;
    const scrollViewRef = useRef<ScrollView>(null);
    const fadeAnim = useRef(new Animated.Value(0)).current;
    const loadingAnimation = useRef(new Animated.Value(0)).current;

    // Pagination state
    const [currentPage, setCurrentPage] = useState(1);
    const [itemsPerPage] = useState(10);
    const [totalCount, setTotalCount] = useState(0);

    // Animation for equipment cards
    useEffect(() => {
        Animated.timing(fadeAnim, {
            toValue: 1,
            duration: 500,
            useNativeDriver: true,
        }).start();
    }, [equipment]);
    // Function to get equipment icon and color based on category and type
    const getEquipmentIconAndColor = (category: string, type: string) => {
        const categoryMap: { [key: string]: { icon: keyof typeof Ionicons.glyphMap, color: string } } = {
            'Earthmoving & Excavation Equipment': { icon: 'construct-outline', color: Colors.primaryText },
            'Material Handling & Lifting': { icon: 'arrow-up-outline', color: Colors.successText },
            'Concrete & Paving Equipment': { icon: 'cube-outline', color: Colors.warningText },
            'Hauling & Transport Vehicles': { icon: 'car-outline', color: Colors.errorText },
            'Specialty & Finishing Equipment': { icon: 'settings-outline', color: Colors.primaryText },
        };

        // Specific equipment type overrides
        const typeMap: { [key: string]: { icon: keyof typeof Ionicons.glyphMap, color: string } } = {
            'Excavator': { icon: 'construct', color: Colors.primaryText },
            'Tower Crane': { icon: 'arrow-up', color: Colors.successText },
            'Concrete Mixer Truck': { icon: 'cube', color: Colors.warningText },
            'Dump Truck': { icon: 'car', color: Colors.errorText },
            'Generator': { icon: 'flash', color: Colors.primaryText },
            'Compressor': { icon: 'radio', color: Colors.tealText },
            'Welding Machine': { icon: 'flame', color: Colors.orangeText },
        };

        return typeMap[type] || categoryMap[category] || { icon: 'construct-outline', color: Colors.textSecondary };
    };

    // Function to fetch mini-sections from API (removed - not used for equipment)

    // Load equipment data
    const loadEquipment = async () => {
        if (!projectId) return;
        
        setLoading(true);
        try {
            const clientId = await getClientId();
            if (!clientId) {
                toast.error('Client ID not found');
                return;
            }

            const response = await apiClient.get<ApiResponse<Equipment[]>>(`/api/equipment`, {
                params: {
                    projectId,
                    projectSectionId: sectionId,
                    status: 'active'
                }
            });

            if (response.data && response.data.success) {
                const equipmentData = response.data.data || [];
                setEquipment(equipmentData);
                setTotalCount(equipmentData.length);

                // Initialize animations
                cardAnimations.splice(0);
                for (let i = 0; i < equipmentData.length; i++) {
                    cardAnimations.push(new Animated.Value(0));
                }

                Animated.stagger(100,
                    cardAnimations.map((anim: Animated.Value) =>
                        Animated.timing(anim, {
                            toValue: 1,
                            duration: 300,
                            useNativeDriver: false,
                        })
                    )
                ).start();
            } else {
                setEquipment([]);
                setTotalCount(0);
            }
        } catch (error: any) {
            console.error('Error loading equipment:', error);
            toast.error('Failed to load equipment');
            setEquipment([]);
            setTotalCount(0);
        } finally {
            setLoading(false);
        }
    };

    // Load equipment categories
    const loadCategories = async () => {
        try {
            const response = await apiClient.get<ApiResponse<{[key: string]: EquipmentCategory}>>(`/api/equipment/categories`);
            if (response.data && response.data.success) {
                setCategories(response.data.data);
            }
        } catch (error: any) {
            console.error('Error loading categories:', error);
        }
    };

    // Function to load data
    const loadData = async () => {
        setLoading(true);
        
        try {
            // Load equipment entries from API
            await loadEquipment();
            
            // Load categories
            await loadCategories();
        } catch (error) {
            console.error('Error loading data:', error);
        } finally {
            setLoading(false);
        }
    };

    // Function to start loading animation
    const startLoadingAnimation = () => {
        setIsAddingEquipment(true);
        Animated.loop(
            Animated.timing(loadingAnimation, {
                toValue: 1,
                duration: 1000,
                useNativeDriver: true,
            })
        ).start();
    };

    // Function to stop loading animation
    const stopLoadingAnimation = () => {
        setIsAddingEquipment(false);
        loadingAnimation.stopAnimation();
        loadingAnimation.setValue(0);
    };

    // Function to handle adding equipment entries (simplified like labor)
    const handleAddEquipmentEntries = async (equipmentEntries: any[], message: string, paidBy?: PaidBy | null) => {
        try {
            console.log('Adding equipment entries:', equipmentEntries);

            // Start loading animation and disable form
            setIsAddingEquipment(true);
            startLoadingAnimation();
            toast.loading(`Adding ${equipmentEntries.length} equipment ${equipmentEntries.length === 1 ? 'entry' : 'entries'}...`);

            const clientId = await getClientId();
            if (!clientId) {
                throw new Error('Client ID not found');
            }

            // Prepare data for the bulk equipment API
            const requestData = {
                operation: 'create',
                // Who paid, on projects with a partnership
                ...(paidBy ? { paidBy } : {}),
                data: equipmentEntries.map(entry => {
                    // Create clean equipment entry with only the required fields
                    const mappedEntry = {
                        // Required equipment fields
                        type: entry.type,
                        category: entry.category,
                        quantity: Number(entry.quantity),
                        perUnitCost: Number(entry.perUnitCost),
                        totalCost: Number(entry.quantity) * Number(entry.perUnitCost),
                        
                        // Required project tracking fields
                        projectId: projectId,
                        projectName: projectName,
                        projectSectionId: sectionId,
                        projectSectionName: sectionName,
                        
                        // Optional fields
                        costType: entry.costType || 'purchase',
                        rentalPeriod: entry.costType === 'rental' ? entry.rentalPeriod : undefined,
                        rentalDuration: entry.costType === 'rental' ? Number(entry.rentalDuration) : undefined,
                        status: 'active',
                        notes: message || '',
                        usageDate: new Date(),
                        
                        // Audit fields
                        addedBy: clientId
                    };
                    
                    // Remove undefined fields to avoid validation issues
                    Object.keys(mappedEntry).forEach(key => {
                        if (mappedEntry[key as keyof typeof mappedEntry] === undefined) {
                            delete mappedEntry[key as keyof typeof mappedEntry];
                        }
                    });
                    
                    // Debug: Log each mapped entry
                    console.log('Mapped equipment entry:', mappedEntry);
                    
                    // Validate required fields
                    const requiredFields = ['type', 'category', 'quantity', 'perUnitCost', 'projectId', 'projectName', 'projectSectionId', 'projectSectionName'];
                    for (const field of requiredFields) {
                        if (!(mappedEntry as any)[field]) {
                            console.error(`Missing required field: ${field}`, mappedEntry);
                            throw new Error(`Missing required field: ${field}`);
                        }
                    }
                    
                    return mappedEntry;
                })
            };

            console.log('Sending equipment data to bulk API:', requestData);

            // Call the bulk equipment API using apiClient (includes Bearer token)
            const response = await apiClient.post(`/api/equipment/bulk`, requestData);

            const result = response.data;
            console.log('Equipment API response:', result);

            if (result.success) {
                reportLedgerResult(result.partnershipLedger);
                if (paidBy) invalidateProjectPartnership(projectId);
                // Log activity for equipment addition (without loading toast)
                try {
                    console.log('🚀 Starting equipment activity logging...');
                    
                    // Import the activity logger
                    const { logEquipmentAdded } = await import('@/utils/activityLogger');
                    
                    // Get client ID for activity logging
                    const clientId = await getClientId();
                    
                    // Send equipment activity notification
                    const staffName = user?.firstName ? `${user.firstName} ${user.lastName || ''}`.trim() : 'Staff Member';
                    const equipmentCount = equipmentEntries.length;
                    const totalValue = equipmentEntries.reduce((sum, entry) => sum + (entry.quantity * entry.perUnitCost), 0);
                    
                    // Log the equipment addition activity to database
                    console.log('🚀 Calling logEquipmentAdded function...');
                    await logEquipmentAdded(
                        projectId,
                        projectName,
                        sectionId,
                        sectionName,
                        undefined, // miniSectionId - equipment doesn't use mini-sections in this implementation
                        undefined, // miniSectionName
                        equipmentEntries.map(entry => ({
                            type: entry.type,
                            category: entry.category,
                            quantity: entry.quantity,
                            perUnitCost: entry.perUnitCost,
                            totalCost: entry.quantity * entry.perUnitCost,
                            costType: entry.costType,
                            rentalPeriod: entry.rentalPeriod,
                            rentalDuration: entry.rentalDuration
                        })),
                        message || `Added ${equipmentCount} equipment ${equipmentCount === 1 ? 'entry' : 'entries'}`
                    );
                    
                    console.log('✅ Equipment activity logged to database successfully');
                    
                    // Prepare equipment data for notification (similar to materials format)
                    const equipmentData = equipmentEntries.map(entry => ({
                        name: entry.type,
                        unit: entry.unit || 'units',
                        qnt: entry.quantity,
                        cost: entry.totalCost,
                        costType: entry.costType,
                        rentalPeriod: entry.rentalPeriod,
                        rentalDuration: entry.rentalDuration
                    }));
                    
                    const notificationDetails = `Added ${equipmentCount} equipment ${equipmentCount === 1 ? 'entry' : 'entries'} worth ₹${totalValue.toLocaleString()}`;
                    
                    const notificationSent = await sendProjectNotification({
                        projectId: projectId,
                        clientId: clientId || undefined,
                        activityType: 'equipment_added',
                        category: 'equipment',
                        staffName: staffName,
                        projectName: projectName,
                        sectionName: sectionName,
                        details: notificationDetails,
                        materials: equipmentData, // Use materials field for equipment data
                        message: `Equipment added: ${equipmentEntries.map(e => e.type).join(', ')}`
                    });
                    
                    if (notificationSent) {
                        console.log('✅ Equipment notification sent successfully');
                    }
                } catch (activityError: any) {
                    console.error('❌ Failed to log equipment activity:', activityError);
                }

                // Refresh the equipment list (without loading toast)
                await loadEquipment();

                // Stop loading animation and show success
                stopLoadingAnimation();
                setIsAddingEquipment(false);
                toast.dismiss();
                toast.success(`🎉 Successfully added ${equipmentEntries.length} equipment ${equipmentEntries.length === 1 ? 'entry' : 'entries'} to your project!`);
                
                // Close the form modal
                setShowEquipmentForm(false);
            } else {
                throw new Error(result.message || 'Failed to add equipment entries');
            }
            
        } catch (error: any) {
            console.error('Error adding equipment entries:', error);
            stopLoadingAnimation();
            setIsAddingEquipment(false);
            toast.dismiss();
            toast.error(error.message || 'Failed to add equipment entries');
        }
    };

    // Function to format date for grouping
    const formatDateHeader = (dateString: string): string => {
        const date = new Date(dateString);
        const today = new Date();
        const yesterday = new Date(today);
        yesterday.setDate(yesterday.getDate() - 1);

        if (date.toDateString() === today.toDateString()) {
            return 'Today';
        } else if (date.toDateString() === yesterday.toDateString()) {
            return 'Yesterday';
        } else {
            return date.toLocaleDateString('en-IN', {
                day: 'numeric',
                month: 'short',
                year: 'numeric'
            });
        }
    };

    // Function to group equipment entries by date
    const getGroupedByDate = () => {
        const grouped: { [date: string]: Equipment[] } = {};
        
        equipment.forEach(item => {
            const dateKey = new Date(item.createdAt).toDateString();
            if (!grouped[dateKey]) {
                grouped[dateKey] = [];
            }
            grouped[dateKey].push(item);
        });

        return Object.keys(grouped)
            .sort((a, b) => new Date(b).getTime() - new Date(a).getTime())
            .map(date => ({
                date,
                equipment: grouped[date]
            }));
    };

    // Delete equipment
    const deleteEquipment = (equipmentId: string) => {
        Alert.alert(
            'Delete Equipment',
            'Are you sure you want to delete this equipment entry?',
            [
                { text: 'Cancel', style: 'cancel' },
                {
                    text: 'Delete',
                    style: 'destructive',
                    onPress: async () => {
                        try {
                            const response = await apiClient.delete<ApiResponse<Equipment>>(`/api/equipment?id=${equipmentId}`);
                            if (response.data.success) {
                                toast.success('Equipment deleted successfully');
                                loadEquipment();
                            } else {
                                toast.error('Failed to delete equipment');
                            }
                        } catch (error: any) {
                            console.error('Error deleting equipment:', error);
                            toast.error('Failed to delete equipment');
                        }
                    }
                }
            ]
        );
    };

    // Refresh data
    const onRefresh = async () => {
        setRefreshing(true);
        await loadEquipment();
        setRefreshing(false);
    };

    // Load data on component mount
    useEffect(() => {
        loadData();
    }, [projectId, sectionId]);

    // Handle pagination
    const handlePageChange = (page: number) => {
        setCurrentPage(page);
        console.log('Page changed to:', page);
    };

    // Calculate total cost
    const totalCost = equipment.reduce((sum, item) => sum + item.totalCost, 0);

    const formatPrice = (price: number): string => {
        return `₹${price.toLocaleString('en-IN')}`;
    };

    const getSectionName = (sectionId: string | undefined): string => {
        return sectionName || 'Unknown Section';
    };



    const totalPages = Math.ceil(totalCount / itemsPerPage);
    return (
        <SafeAreaView style={styles.container}>
            <Header
                selectedSection={null}
                onSectionSelect={() => { }}
                totalCost={totalCost}
                formatPrice={formatPrice}
                getSectionName={getSectionName}
                projectName={projectName}
                sectionName={sectionName}
                projectId={projectId}
                sectionId={sectionId}
                onShowSectionPrompt={() => { }}
                hideSection={true}
            />

            <EquipmentFormModal
                visible={showEquipmentForm}
                onClose={() => setShowEquipmentForm(false)}
                onSubmit={handleAddEquipmentEntries}
                projectId={projectId}
                projectName={projectName}
                sectionId={sectionId}
                sectionName={sectionName}
            />

            {/* Page heading row — fixed above the scroll area so it never scrolls away */}
            <View style={pageBannerStyles.headingRow}>
                <View style={{ flex: 1 }}>
                    <Text style={pageBannerStyles.headingTitle}>Equipment Cost</Text>
                </View>
                <TouchableOpacity
                    style={pageBannerStyles.addBtn}
                    activeOpacity={0.75}
                    disabled={isAddingEquipment}
                    onPress={() => setShowEquipmentForm(true)}
                >
                    {isAddingEquipment
                        ? <Ionicons name="sync" size={16} color={Colors.onPrimary} />
                        : <Ionicons name="add" size={17} color={Colors.onPrimary} />}
                    <Text style={pageBannerStyles.addBtnText}>Add Equipment</Text>
                </TouchableOpacity>
            </View>

            <ScrollView
                ref={scrollViewRef}
                style={styles.scrollContainer}
                showsVerticalScrollIndicator={false}
                contentContainerStyle={styles.scrollContent}
                refreshControl={
                    <RefreshControl
                        refreshing={refreshing}
                        onRefresh={onRefresh}
                        colors={[Colors.warning]}
                        tintColor={Colors.warningText}
                    />
                }
            >
                {/* Equipment Entries Display */}
                {loading ? (
                    <EquipmentListSkeleton count={4} />
                ) : equipment.length > 0 ? (
                    // Display equipment entries grouped by date
                    (() => {
                        const groupedByDate = getGroupedByDate();
                        
                        return groupedByDate.map((dateGroup, dateIndex) => (
                            <View key={dateGroup.date} style={dateGroupStyles.dateGroupContainer}>
                                {/* Date Header */}
                                <View style={dateGroupStyles.dateHeader}>
                                    <View style={dateGroupStyles.dateHeaderLeft}>
                                        <Ionicons name="construct-outline" size={16} color={Colors.textSecondary} />
                                        <Text style={dateGroupStyles.materialCountText}>
                                            {dateGroup.equipment.length} {dateGroup.equipment.length === 1 ? 'Entry' : 'Entries'}
                                        </Text>
                                    </View>
                                    <View style={dateGroupStyles.dateHeaderRight}>
                                        <Text style={dateGroupStyles.dateHeaderText}>
                                            {formatDateHeader(dateGroup.date)}
                                        </Text>
                                        <Ionicons name="calendar-outline" size={16} color={Colors.textSecondary} />
                                    </View>
                                </View>

                                {/* Equipment entries for this date */}
                                {dateGroup.equipment.map((item: Equipment, index: number) => (
                                    <EquipmentCard
                                        key={`${dateGroup.date}-${item._id}-${index}`}
                                        equipment={item}
                                        animation={cardAnimations[dateIndex * 10 + index] || new Animated.Value(1)}
                                        onDelete={() => deleteEquipment(item._id)}
                                    />
                                ))}
                            </View>
                        ));
                    })()
                ) : (
                    <View style={styles.noMaterialsContainer}>
                        <Ionicons name="construct-outline" size={64} color={Colors.textTertiary} />
                        <Text style={styles.noMaterialsTitle}>No Equipment Found</Text>
                        <Text style={styles.noMaterialsDescription}>
                            No equipment entries found for this section. Add some equipment to get started.
                        </Text>
                    </View>
                )}

                {/* Pagination */}
                {totalPages > 1 && (
                    <View style={paginationStyles.paginationContainer}>
                        <TouchableOpacity
                            style={[paginationStyles.paginationButton, currentPage === 1 && paginationStyles.paginationButtonDisabled]}
                            onPress={() => handlePageChange(currentPage - 1)}
                            disabled={currentPage === 1}
                        >
                            <Ionicons name="chevron-back" size={16} color={currentPage === 1 ? Colors.textTertiary : Colors.warning} />
                        </TouchableOpacity>

                        <View style={paginationStyles.pageNumbers}>
                            {Array.from({ length: Math.min(5, totalPages) }, (_, i) => {
                                let page;
                                if (totalPages <= 5) {
                                    page = i + 1;
                                } else if (currentPage <= 3) {
                                    page = i + 1;
                                } else if (currentPage >= totalPages - 2) {
                                    page = totalPages - 4 + i;
                                } else {
                                    page = currentPage - 2 + i;
                                }

                                return (
                                    <TouchableOpacity
                                        key={page}
                                        style={[
                                            paginationStyles.pageNumber,
                                            currentPage === page && paginationStyles.pageNumberActive
                                        ]}
                                        onPress={() => handlePageChange(page)}
                                    >
                                        <Text style={[
                                            paginationStyles.pageNumberText,
                                            currentPage === page && paginationStyles.pageNumberTextActive
                                        ]}>
                                            {page}
                                        </Text>
                                    </TouchableOpacity>
                                );
                            })}
                        </View>

                        <TouchableOpacity
                            style={[paginationStyles.paginationButton, currentPage === totalPages && paginationStyles.paginationButtonDisabled]}
                            onPress={() => handlePageChange(currentPage + 1)}
                            disabled={currentPage === totalPages}
                        >
                            <Ionicons name="chevron-forward" size={16} color={currentPage === totalPages ? Colors.textTertiary : Colors.warning} />
                        </TouchableOpacity>
                    </View>
                )}
            </ScrollView>

            {/* Loading Overlay */}
            {isAddingEquipment && (
                <View style={loadingStyles.loadingOverlay}>
                    <View style={loadingStyles.loadingContainer}>
                        <Animated.View
                            style={[
                                loadingStyles.loadingSpinner,
                                {
                                    transform: [
                                        {
                                            rotate: loadingAnimation.interpolate({
                                                inputRange: [0, 1],
                                                outputRange: ['0deg', '360deg'],
                                            }),
                                        },
                                    ],
                                },
                            ]}
                        >
                            <Ionicons name="construct" size={48} color={Colors.warningText} />
                        </Animated.View>
                        <Text style={loadingStyles.loadingTitle}>Adding Equipment</Text>
                        <Text style={loadingStyles.loadingSubtitle}>Please wait while we process your request...</Text>
                        
                        {/* Progress dots animation */}
                        <View style={loadingStyles.dotsContainer}>
                            <Animated.View
                                style={[
                                    loadingStyles.dot,
                                    {
                                        opacity: loadingAnimation.interpolate({
                                            inputRange: [0, 0.33, 0.66, 1],
                                            outputRange: [0.3, 1, 0.3, 0.3],
                                        }),
                                    },
                                ]}
                            />
                            <Animated.View
                                style={[
                                    loadingStyles.dot,
                                    {
                                        opacity: loadingAnimation.interpolate({
                                            inputRange: [0, 0.33, 0.66, 1],
                                            outputRange: [0.3, 0.3, 1, 0.3],
                                        }),
                                    },
                                ]}
                            />
                            <Animated.View
                                style={[
                                    loadingStyles.dot,
                                    {
                                        opacity: loadingAnimation.interpolate({
                                            inputRange: [0, 0.33, 0.66, 1],
                                            outputRange: [0.3, 0.3, 0.3, 1],
                                        }),
                                    },
                                ]}
                            />
                        </View>
                    </View>
                </View>
            )}
        </SafeAreaView>
    );
};

export default EquipmentManagement;

// Styles
const actionStyles = themed(() => (StyleSheet.create({
    stickyActionButtonsContainer: {
        flexDirection: 'row',
        justifyContent: 'center',
        paddingHorizontal: 20,
        paddingVertical: 12,
        backgroundColor: Colors.surface,
        borderBottomWidth: 1,
        borderBottomColor: Colors.borderLight,
        gap: 8,
        flexWrap: 'wrap',
    },
    addEquipmentButton: {
        flexDirection: 'row',
        alignItems: 'center',
        backgroundColor: Colors.warningBorder,
        paddingVertical: 16,
        paddingHorizontal: 32,
        borderRadius: 12,
        borderWidth: 1,
        borderColor: Colors.warning,
        gap: 8,
        justifyContent: 'center',
        minWidth: 180,
        flex: 0.8,
    },
    addEquipmentButtonText: {
        fontSize: 16,
        fontWeight: '600',
        color: Colors.warningText,
    },
    addEquipmentButtonDisabled: {
        backgroundColor: Colors.fill,
        borderColor: Colors.border,
        opacity: 0.7,
    },
    addEquipmentButtonTextDisabled: {
        color: Colors.textTertiary,
    },
})));

const dateGroupStyles = themed(() => (StyleSheet.create({
    dateGroupContainer: {
        marginBottom: 16,
    },
    dateHeader: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        paddingHorizontal: 20,
        paddingVertical: 12,
        backgroundColor: Colors.background,
        borderBottomWidth: 1,
        borderBottomColor: Colors.border,
    },
    dateHeaderLeft: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
    },
    dateHeaderRight: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
    },
    materialCountText: {
        fontSize: 13,
        color: Colors.textSecondary,
        fontWeight: '600',
    },
    dateHeaderText: {
        fontSize: 13,
        color: Colors.textPrimary,
        fontWeight: '600',
    },
})));

const equipmentCardStyles = themed(() => (StyleSheet.create({
    equipmentCard: {
        backgroundColor: Colors.surface,
        marginHorizontal: 20,
        marginVertical: 8,
        borderRadius: 12,
        padding: 16,
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 2 },
        shadowOpacity: 0.1,
        shadowRadius: 4,
        elevation: 3,
        borderWidth: 1,
        borderColor: Colors.borderLight,
    },
    equipmentHeader: {
        flexDirection: 'row',
        alignItems: 'center',
        marginBottom: 12,
    },
    equipmentIcon: {
        width: 48,
        height: 48,
        borderRadius: 12,
        justifyContent: 'center',
        alignItems: 'center',
        marginRight: 12,
    },
    equipmentInfo: {
        flex: 1,
    },
    equipmentName: {
        fontSize: 16,
        fontWeight: '600',
        color: Colors.textPrimary,
        marginBottom: 2,
    },
    equipmentCategory: {
        fontSize: 12,
        color: Colors.textSecondary,
        marginBottom: 4,
    },
    deleteButton: {
        padding: 8,
    },
    equipmentDetails: {
        gap: 8,
    },
    detailRow: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
    },
    detailLabel: {
        fontSize: 14,
        color: Colors.textSecondary,
        fontWeight: '500',
    },
    detailValue: {
        fontSize: 14,
        color: Colors.textPrimary,
        fontWeight: '600',
    },
    totalCost: {
        color: Colors.warningText,
        fontSize: 16,
    },
    notesContainer: {
        marginTop: 8,
        paddingTop: 8,
        borderTopWidth: 1,
        borderTopColor: Colors.borderLight,
    },
    notesText: {
        fontSize: 14,
        color: Colors.textSecondary,
        marginTop: 4,
        lineHeight: 20,
    },
    equipmentFooter: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        marginTop: 12,
        paddingTop: 12,
        borderTopWidth: 1,
        borderTopColor: Colors.borderLight,
    },
    statusBadge: {
        paddingHorizontal: 8,
        paddingVertical: 4,
        borderRadius: 6,
    },
    statusText: {
        fontSize: 12,
        fontWeight: '600',
        color: Colors.onPrimary,
    },
    dateText: {
        fontSize: 12,
        color: Colors.textTertiary,
    },
})));

const paginationStyles = themed(() => (StyleSheet.create({
    paginationContainer: {
        flexDirection: 'row',
        justifyContent: 'center',
        alignItems: 'center',
        paddingVertical: 20,
        paddingHorizontal: 20,
        gap: 12,
    },
    paginationButton: {
        width: 36,
        height: 36,
        borderRadius: 8,
        backgroundColor: Colors.background,
        borderWidth: 1,
        borderColor: Colors.border,
        justifyContent: 'center',
        alignItems: 'center',
    },
    paginationButtonDisabled: {
        backgroundColor: Colors.fill,
        borderColor: Colors.border,
    },
    pageNumbers: {
        flexDirection: 'row',
        gap: 4,
    },
    pageNumber: {
        width: 36,
        height: 36,
        borderRadius: 8,
        backgroundColor: Colors.background,
        borderWidth: 1,
        borderColor: Colors.border,
        justifyContent: 'center',
        alignItems: 'center',
    },
    pageNumberActive: {
        backgroundColor: Colors.warning,
        borderColor: Colors.warning,
    },
    pageNumberText: {
        fontSize: 14,
        fontWeight: '600',
        color: Colors.textSecondary,
    },
    pageNumberTextActive: {
        color: Colors.onPrimary,
    },
})));

const loadingStyles = themed(() => (StyleSheet.create({
    loadingOverlay: {
        position: 'absolute',
        top: 0,
        left: 0,
        right: 0,
        bottom: 0,
        backgroundColor: 'rgba(0, 0, 0, 0.5)',
        justifyContent: 'center',
        alignItems: 'center',
        zIndex: 1000,
    },
    loadingContainer: {
        backgroundColor: Colors.surface,
        borderRadius: 20,
        padding: 32,
        alignItems: 'center',
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 8 },
        shadowOpacity: 0.25,
        shadowRadius: 16,
        elevation: 8,
        minWidth: 280,
    },
    loadingSpinner: {
        marginBottom: 20,
    },
    loadingTitle: {
        fontSize: 19,
        fontWeight: '700',
        color: Colors.textPrimary,
        marginBottom: 8,
        textAlign: 'center',
    },
    loadingSubtitle: {
        fontSize: 14,
        color: Colors.textSecondary,
        textAlign: 'center',
        marginBottom: 26,
        lineHeight: 20,
    },
    dotsContainer: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
    },
    dot: {
        width: 8,
        height: 8,
        borderRadius: 4,
        backgroundColor: Colors.warning,
    },
})));

const pageBannerStyles = themed(() => (StyleSheet.create({
    headingRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
        marginHorizontal: 16,
        marginTop: 16,
        marginBottom: 4,
    },
    headingTitle: {
        fontSize: 19,
        fontWeight: '700',
        color: Colors.textPrimary,
    },
    addBtn: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
        backgroundColor: Colors.primary,
        borderRadius: 12,
        paddingVertical: 9,
        paddingHorizontal: 16,
        flexShrink: 0,
        shadowColor: '#3A78B5',
        shadowOffset: { width: 0, height: 3 },
        shadowOpacity: 0.25,
        shadowRadius: 6,
        elevation: 4,
    },
    addBtnText: {
        color: Colors.onPrimary,
        fontSize: 13,
        fontWeight: '700',
    },
})));
