import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import React, { useEffect, useRef, useState } from 'react';
import {
    Animated,
    Dimensions,
    Easing,
    Modal,
    PanResponder,
    ScrollView,
    StyleSheet,
    Text,
    TextInput,
    TouchableOpacity,
    View
} from 'react-native';
import apiClient from '@/utils/axiosConfig';
import { getClientId } from '@/functions/clientId';
import { domain } from '@/lib/domain';
import { Colors, themed } from '@/constants/theme';
import { hasStockLeft } from '@/utils/materialCost';
import UsageWorkPicker, { useWorkChoices } from '@/components/details/UsageWorkPicker';
import { usagesWithWork, type WorkInput, type WorkPick } from '@/utils/usageWork';

interface Material {
    _id?: string;
    id: number;
    name: string;
    unit: string;
    specs?: Record<string, any>;
    quantity: number;
    price: number;
    date: string;
    icon: any;
    color: string;
    sectionId?: string;
}

interface MaterialUsage {
    materialId: string;
    quantity: number;
    /** Optional: what work this is for (Step 19). Left out when nothing is chosen, so an old server is not surprised */
    work?: WorkInput;
}

interface MaterialUsageFormProps {
    visible: boolean;
    onClose: () => void;
    onSubmit: (miniSectionId: string, materialUsages: MaterialUsage[]) => void;
    availableMaterials: Material[]; // This will be used as fallback only
    miniSections: { _id: string; name: string }[];
    projectId: string; // Add projectId to fetch all materials
    sectionId: string; // Add sectionId for filtering
    miniSectionCompletions?: { [key: string]: boolean }; // Add completion status tracking
    /** Names of works typed earlier on this project, to suggest under "Other work" */
    pastWorks?: string[];
    /** Name of the section, shown over the contractor works */
    sectionName?: string;
}

const MaterialUsageForm: React.FC<MaterialUsageFormProps> = ({
    visible,
    onClose,
    onSubmit,
    availableMaterials,
    miniSections,
    projectId,
    sectionId,
    miniSectionCompletions = {}, // Default to empty object if not provided
    pastWorks = [],
    sectionName,
}) => {
    const [selectedMiniSectionId, setSelectedMiniSectionId] = useState<string>('');
    const [selectedMaterials, setSelectedMaterials] = useState<{ [materialId: string]: string }>({});
    const [searchQuery, setSearchQuery] = useState<string>('');
    const [currentStep, setCurrentStep] = useState<'workArea' | 'materialSelection' | 'quantity' | 'work'>('workArea');
    // Step 4 (optional): what work the materials are for
    const [workAll, setWorkAll] = useState<WorkPick>(null);
    const [workEach, setWorkEach] = useState<Record<string, WorkPick>>({});
    const [workMode, setWorkMode] = useState<'all' | 'each'>('all');
    const workChoices = useWorkChoices(projectId, [sectionId], visible && currentStep === 'work');
    
    // State for fetching all materials
    const [allAvailableMaterials, setAllAvailableMaterials] = useState<Material[]>([]);
    const [isLoadingMaterials, setIsLoadingMaterials] = useState<boolean>(false);
    const [materialsError, setMaterialsError] = useState<string>('');
    
    // Refs for tracking current state in swipe handlers
    const selectedMaterialsRef = useRef<{ [materialId: string]: string }>({});
    const selectedMiniSectionIdRef = useRef<string>('');
    
    // Refs for quantity inputs to enable keyboard navigation
    const quantityInputRefs = useRef<{ [materialId: string]: TextInput | null }>({});

    // Animation values for swipe to submit
    const swipeAnimation = useRef(new Animated.Value(0)).current;
    const [isSwipeComplete, setIsSwipeComplete] = useState(false);
    const [swipeProgress, setSwipeProgress] = useState(0);
    const pulseAnim = useRef(new Animated.Value(0)).current;
    const shimmerAnim = useRef(new Animated.Value(0)).current;

    // Calculate max swipe distance based on screen width
    // Track has 20px padding on each side (footer paddingHorizontal) + 4px button inset on each side
    const BUTTON_SIZE = 48;
    const TRACK_HORIZONTAL_PADDING = 40; // 20px footer padding on each side
    const BUTTON_INSET = 4;
    const maxSwipeDistance = Dimensions.get('window').width - TRACK_HORIZONTAL_PADDING - BUTTON_SIZE - (BUTTON_INSET * 2);

    // Loading animation states
    const [isSubmittingUsage, setIsSubmittingUsage] = useState(false);
    const loadingAnimation = useRef(new Animated.Value(0)).current;

    // Function to fetch ALL available materials (with proper pagination)
    const fetchAllAvailableMaterials = async () => {
        if (!projectId) {
            console.error('❌ No projectId provided to fetch materials');
            return;
        }

        setIsLoadingMaterials(true);
        setMaterialsError('');

        try {
            console.log('\n========================================');
            console.log('🔄 FETCHING ALL MATERIALS FOR USAGE FORM');
            console.log('========================================');
            console.log('Project ID:', projectId);
            console.log('Section ID:', sectionId);

            const clientId = await getClientId();
            if (!clientId) {
                throw new Error('Client ID not found');
            }

            let allMaterials: any[] = [];
            let currentPage = 1;
            const maxLimit = 100; // API maximum limit
            let hasMorePages = true;

            // Fetch all pages of materials
            while (hasMorePages) {
                const params = new URLSearchParams({
                    projectId: projectId,
                    clientId: clientId,
                    page: currentPage.toString(),
                    limit: maxLimit.toString(),
                    sortBy: 'name',
                    sortOrder: 'asc'
                });

                const apiUrl = `${domain}/api/material?${params.toString()}`;
                console.log(`🌐 Fetching page ${currentPage}: ${apiUrl}`);

                const response = await apiClient.get(apiUrl, {
                    timeout: 15000, // 15 second timeout
                });

                console.log(`📦 Page ${currentPage} Response:`, response.status);
                const data = response.data as any;

                if (data.success && data.MaterialAvailable) {
                    allMaterials = allMaterials.concat(data.MaterialAvailable);
                    
                    console.log(`✅ Page ${currentPage}:`, data.MaterialAvailable.length, 'materials');
                    console.log('  - Pagination info:', data.pagination);
                    
                    // Check if there are more pages
                    if (data.pagination && data.pagination.hasNextPage) {
                        currentPage++;
                        hasMorePages = true;
                    } else {
                        hasMorePages = false;
                    }
                } else {
                    console.warn(`⚠️ Page ${currentPage} returned no materials or unsuccessful response`);
                    hasMorePages = false;
                }

                // Safety check to prevent infinite loops
                if (currentPage > 50) {
                    console.warn('⚠️ Reached maximum page limit (50), stopping fetch');
                    break;
                }
            }

            console.log(`🎉 Fetched ${allMaterials.length} materials across ${currentPage} pages`);

            if (allMaterials.length > 0) {
                // Transform materials to match the expected format
                const transformedMaterials = allMaterials.map((material: any) => {
                    const { icon, color } = getMaterialIconAndColor(material.name);
                    return {
                        _id: material._id,
                        id: material.id || Math.random(),
                        name: material.name,
                        unit: material.unit,
                        specs: material.specs || {},
                        quantity: material.qnt || 0,
                        price: material.perUnitCost || 0,
                        date: material.createdAt || new Date().toISOString(),
                        icon: icon,
                        color: color,
                        sectionId: material.sectionId,
                    };
                });

                // Filter materials for current section (same logic as parent component)
                const filteredMaterials = transformedMaterials.filter((m: Material) => {
                    // A batch at 0 can't be used (the server leaves them out of this list too)
                    if (!hasStockLeft(m)) return false;
                    const isAvailable = !m.sectionId || m.sectionId === sectionId;
                    if (!isAvailable) {
                        console.log(`🚫 Filtering out material: ${m.name} (sectionId: ${m.sectionId}, current: ${sectionId})`);
                    }
                    return isAvailable;
                });

                console.log('✅ Materials processed successfully:');
                console.log('  - Total fetched:', transformedMaterials.length);
                console.log('  - After section filtering:', filteredMaterials.length);

                setAllAvailableMaterials(filteredMaterials);
                setMaterialsError('');
            } else {
                console.warn('⚠️ No materials found across all pages');
                setAllAvailableMaterials([]);
                setMaterialsError('No materials found');
            }

        } catch (error) {
            console.error('❌ Error fetching all materials:', error);
            let errorMessage = 'Failed to fetch materials';
            
            if (error && typeof error === 'object' && 'response' in error) {
                const axiosError = error as any;
                if (axiosError.response?.status === 400) {
                    errorMessage = 'Invalid request parameters';
                } else if (axiosError.response?.status === 404) {
                    errorMessage = 'Project not found';
                } else if (axiosError.response?.status === 500) {
                    errorMessage = 'Server error';
                } else {
                    errorMessage = `API Error: ${axiosError.response?.status || 'Unknown'}`;
                }
                console.error('API Error Details:', axiosError.response?.data);
            } else if (error instanceof Error) {
                errorMessage = error.message;
            }
            
            setMaterialsError(errorMessage);
            
            // Fallback to provided materials if fetch fails
            console.log('🔄 Using fallback materials from props:', availableMaterials.length);
            setAllAvailableMaterials(availableMaterials.filter(m => hasStockLeft(m)));
        } finally {
            setIsLoadingMaterials(false);
            console.log('========================================\n');
        }
    };

    // Function to get material icon and color based on material name
    const getMaterialIconAndColor = (materialName: string) => {
        const materialMap: { [key: string]: { icon: keyof typeof import('@expo/vector-icons').Ionicons.glyphMap, color: string } } = {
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
        return { icon: 'cube-outline' as keyof typeof import('@expo/vector-icons').Ionicons.glyphMap, color: Colors.textSecondary };
    };

    // Loading animation functions
    const startLoadingAnimation = () => {
        setIsSubmittingUsage(true);
        Animated.loop(
            Animated.timing(loadingAnimation, {
                toValue: 1,
                duration: 1000,
                useNativeDriver: true,
            })
        ).start();
    };

    const stopLoadingAnimation = () => {
        setIsSubmittingUsage(false);
        loadingAnimation.stopAnimation();
        loadingAnimation.setValue(0);
    };

    // Filter out completed mini-sections from the selection
    const availableMiniSections = miniSections.filter(section => {
        const isCompleted = miniSectionCompletions[section._id] || false;
        if (isCompleted) {
            console.log(`🚫 Filtering out completed mini-section: ${section.name} (${section._id})`);
        }
        return !isCompleted; // Only show incomplete mini-sections
    });

    // Log when form opens and fetch all materials
    useEffect(() => {
        if (visible) {
            console.log('\n========================================');
            console.log('📝 MATERIAL USAGE FORM OPENED');
            console.log('========================================');
            console.log('Available Materials Count (from props):', availableMaterials.length);
            console.log('Total Mini Sections Count:', miniSections.length);
            console.log('Available (Incomplete) Mini Sections Count:', availableMiniSections.length);
            console.log('Project ID:', projectId);
            console.log('Section ID:', sectionId);
            console.log('\n--- All Mini Sections ---');
            miniSections.forEach((s, idx) => {
                const isCompleted = miniSectionCompletions[s._id] || false;
                console.log(`  ${idx + 1}. ${s.name} (_id: ${s._id}) - ${isCompleted ? '✅ COMPLETED (HIDDEN)' : '⏳ INCOMPLETE (AVAILABLE)'}`);
            });
            console.log('\n--- Available Mini Sections (for selection) ---');
            availableMiniSections.forEach((s, idx) => {
                console.log(`  ${idx + 1}. ${s.name} (_id: ${s._id})`);
            });
            console.log('========================================\n');

            // Fetch all available materials when form opens
            fetchAllAvailableMaterials();
        } else {
            // Reset state when form closes
            setAllAvailableMaterials([]);
            setIsLoadingMaterials(false);
            setMaterialsError('');
        }
    }, [visible, projectId, sectionId, miniSections.length, availableMiniSections.length]);

    const handleSubmit = async () => {
        // Use refs for current values to avoid stale state
        const currentSelectedMiniSectionId = selectedMiniSectionIdRef.current;
        const currentSelectedMaterials = selectedMaterialsRef.current;
        
        console.log('🚀 handleSubmit called with refs:');
        console.log('  - currentSelectedMiniSectionId:', currentSelectedMiniSectionId);
        console.log('  - currentSelectedMaterials keys:', Object.keys(currentSelectedMaterials));
        
        if (!currentSelectedMiniSectionId) {
            alert('Please select a slab');
            return;
        }

        const materialUsages: MaterialUsage[] = [];
        let hasErrors = false;

        // Validate all selected materials using ref
        Object.entries(currentSelectedMaterials).forEach(([materialId, quantity]) => {
            const material = allAvailableMaterials.find(m => m._id === materialId);
            const quantityNum = parseFloat(quantity);

            if (!quantity || quantity.trim() === '' || quantityNum <= 0) {
                alert(`Please enter a valid quantity for ${material?.name || 'selected material'}`);
                hasErrors = true;
                return;
            }

            if (material && quantityNum > material.quantity) {
                alert(`Quantity exceeds available amount for ${material.name}!\n\nYou entered: ${quantityNum} ${material.unit}\nAvailable: ${material.quantity} ${material.unit}`);
                hasErrors = true;
                return;
            }

            materialUsages.push({
                materialId,
                quantity: quantityNum
            });
        });

        if (hasErrors) return;

        if (materialUsages.length === 0) {
            alert('Please select at least one material and enter quantities');
            return;
        }

        console.log('\n========================================');
        console.log('📋 MATERIAL USAGE FORM - BATCH SUBMISSION');
        console.log('========================================');
        console.log('Form Values:');
        console.log('  - Selected Mini-Section ID:', currentSelectedMiniSectionId, '(type:', typeof currentSelectedMiniSectionId, ')');
        console.log('  - Number of materials:', materialUsages.length);
        console.log('\n--- Material Usages ---');
        materialUsages.forEach((usage, index) => {
            const material = allAvailableMaterials.find(m => m._id === usage.materialId);
            console.log(`  ${index + 1}. ${material?.name || 'Unknown'}:`);
            console.log(`     Material ID: ${usage.materialId}`);
            console.log(`     Quantity: ${usage.quantity} ${material?.unit || ''}`);
            console.log(`     Available: ${material?.quantity || 0} ${material?.unit || ''}`);
        });
        console.log('========================================');
        console.log('🚀 Calling onSubmit with:', {
            miniSectionId: currentSelectedMiniSectionId,
            materialUsages: materialUsages
        });
        console.log('========================================\n');

        // Start loading animation
        startLoadingAnimation();

        try {
            await onSubmit(currentSelectedMiniSectionId, usagesWithWork(materialUsages, { mode: workMode, all: workAll, each: workEach }));
            handleClose();
        } catch (error) {
            console.error('Error submitting material usage:', error);
            // Handle error if needed
        } finally {
            stopLoadingAnimation();
        }
    };

    // Always points at the latest handleSubmit (see handleSwipeEnd).
    const handleSubmitRef = useRef(handleSubmit);
    handleSubmitRef.current = handleSubmit;

    const handleClose = () => {
        setSelectedMiniSectionId('');
        setSelectedMaterials({});
        setSearchQuery('');
        setCurrentStep('workArea');
        setWorkAll(null);
        setWorkEach({});
        setWorkMode('all');
        // Clear input refs
        quantityInputRefs.current = {};
        // Reset swipe animation
        swipeAnimation.setValue(0);
        setIsSwipeComplete(false);
        // Reset state refs
        selectedMaterialsRef.current = {};
        selectedMiniSectionIdRef.current = '';
        onClose();
    };

    // Add listener to swipe animation for dynamic text updates
    useEffect(() => {
        const listenerId = swipeAnimation.addListener(({ value }) => {
            setSwipeProgress(value);
        });

        return () => {
            swipeAnimation.removeListener(listenerId);
        };
    }, [swipeAnimation]);

    // Start pulse animation when on step 3 (quantity)
    useEffect(() => {
        if (currentStep === 'quantity') {
            // Pulse animation for the chevrons
            const pulse = Animated.loop(
                Animated.sequence([
                    Animated.timing(pulseAnim, {
                        toValue: 1,
                        duration: 1200,
                        easing: Easing.inOut(Easing.ease),
                        useNativeDriver: true,
                    }),
                    Animated.timing(pulseAnim, {
                        toValue: 0,
                        duration: 1200,
                        easing: Easing.inOut(Easing.ease),
                        useNativeDriver: true,
                    }),
                ])
            );

            // Shimmer animation for the arrow hints
            const shimmer = Animated.loop(
                Animated.timing(shimmerAnim, {
                    toValue: 1,
                    duration: 2000,
                    easing: Easing.linear,
                    useNativeDriver: true,
                })
            );

            pulse.start();
            shimmer.start();

            return () => {
                pulse.stop();
                shimmer.stop();
            };
        }
    }, [currentStep]);

    // Swipe gesture handlers
    const handleSwipeStart = () => {
        // Reset swipe state
        setIsSwipeComplete(false);
        
        // Light haptic feedback when starting to swipe
        try {
            Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
        } catch (error) {
            console.log('Haptic feedback not available:', error);
        }
    };

    const handleSwipeMove = (gestureState: any) => {
        const { dx } = gestureState;
        const progress = Math.max(0, Math.min(dx / maxSwipeDistance, 1));
        
        swipeAnimation.setValue(progress);
        
        // Check if swipe is complete (70% of the way)
        if (progress >= 0.7 && !isSwipeComplete) {
            setIsSwipeComplete(true);
            // Haptic feedback when reaching the completion threshold
            try {
                Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
            } catch (error) {
                console.log('Haptic feedback not available:', error);
            }
        } else if (progress < 0.7 && isSwipeComplete) {
            setIsSwipeComplete(false);
            // Light haptic feedback when leaving the completion zone
            try {
                Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
            } catch (error) {
                console.log('Haptic feedback not available:', error);
            }
        }
    };

    const handleSwipeEnd = async (gestureState: any) => {
        const { dx } = gestureState;
        const progress = dx / maxSwipeDistance;
        
        // Use refs for current values to avoid stale state
        const currentSelectedMaterials = selectedMaterialsRef.current;
        const currentSelectedMiniSectionId = selectedMiniSectionIdRef.current;
        
        console.log('Swipe ended, progress:', progress);
        console.log('currentSelectedMaterials keys:', Object.keys(currentSelectedMaterials));
        console.log('currentSelectedMiniSectionId:', currentSelectedMiniSectionId);
        
        if (progress >= 0.7) {
            // Success haptic feedback
            try {
                Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
            } catch (error) {
                console.log('Haptic feedback not available:', error);
            }
            
            // Complete the swipe — snap to end
            Animated.spring(swipeAnimation, {
                toValue: 1,
                speed: 20,
                bounciness: 2,
                useNativeDriver: false,
            }).start(async () => {
                console.log('Animation completed, calling handleSubmit');
                // Call through the ref: this handler is captured once by the PanResponder,
                // so calling `handleSubmit` directly would run the FIRST render's copy —
                // with an empty material list and the parent's first-render onSubmit.
                await handleSubmitRef.current();
            });
        } else {
            // Light haptic feedback for incomplete swipe
            try {
                Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
            } catch (error) {
                console.log('Haptic feedback not available:', error);
            }
            
            // Animate back to start with spring physics
            Animated.spring(swipeAnimation, {
                toValue: 0,
                speed: 12,
                bounciness: 8,
                useNativeDriver: false,
            }).start();
            setIsSwipeComplete(false);
        }
    };

    // Pan responder for swipe gesture
    const panResponder = useRef(
        PanResponder.create({
            onStartShouldSetPanResponder: () => true,
            onMoveShouldSetPanResponder: (_, gestureState) => {
                // Only capture horizontal swipes
                return Math.abs(gestureState.dx) > Math.abs(gestureState.dy * 2);
            },
            onPanResponderGrant: handleSwipeStart,
            onPanResponderMove: (_, gestureState) => handleSwipeMove(gestureState),
            onPanResponderRelease: (_, gestureState) => handleSwipeEnd(gestureState),
        })
    ).current;

    // Filter materials based on search query
    const filteredMaterials = allAvailableMaterials.filter(material => {
        if (!searchQuery) return true;
        const query = searchQuery.toLowerCase();
        return material.name.toLowerCase().includes(query) ||
            material.unit.toLowerCase().includes(query);
    });

    // Function to get differing specifications for materials with same name
    const getDifferingSpecs = (material: Material) => {
        // Find all materials with the same name and unit
        const sameMaterials = filteredMaterials.filter(m => 
            m.name === material.name && m.unit === material.unit
        );
        
        // If only one material with this name, no need to show specs
        if (sameMaterials.length <= 1) {
            return null;
        }
        
        // Get all unique spec keys across all materials with same name
        const allSpecKeys = new Set<string>();
        sameMaterials.forEach(m => {
            if (m.specs) {
                Object.keys(m.specs).forEach(key => allSpecKeys.add(key));
            }
        });
        
        // Find specs that differ between materials
        const differingSpecs: Record<string, any> = {};
        
        Array.from(allSpecKeys).forEach(specKey => {
            const values = sameMaterials.map(m => m.specs?.[specKey]).filter(v => v !== undefined);
            const uniqueValues = [...new Set(values)];
            
            // If there are different values for this spec key, it's a differing spec
            if (uniqueValues.length > 1) {
                differingSpecs[specKey] = material.specs?.[specKey];
            }
        });
        
        return Object.keys(differingSpecs).length > 0 ? differingSpecs : null;
    };

    // Function to format differing specs for display
    const formatDifferingSpecs = (specs: Record<string, any> | null) => {
        if (!specs || Object.keys(specs).length === 0) return '';
        
        return Object.entries(specs)
            .map(([key, value]) => `${key}: ${value}`)
            .join(', ');
    };

    // Helper functions for material selection
    const toggleMaterialSelection = (materialId: string) => {
        console.log(`🔄 Toggle called for material: ${materialId}`);
        console.log(`Current selectedMaterials:`, Object.keys(selectedMaterials));
        
        setSelectedMaterials(prev => {
            const newSelection = { ...prev };
            const isCurrentlySelected = materialId in newSelection;
            
            console.log(`Material ${materialId} is currently selected: ${isCurrentlySelected}`);
            
            if (isCurrentlySelected) {
                // Material is currently selected, deselect it
                delete newSelection[materialId];
                console.log(`🔄 Material deselected: ${materialId}`);
                console.log(`New selection after deselect:`, Object.keys(newSelection));
            } else {
                // Material is not selected, select it with empty quantity
                newSelection[materialId] = '';
                console.log(`✅ Material selected: ${materialId}`);
                console.log(`New selection after select:`, Object.keys(newSelection));
            }
            
            // Update ref to keep it in sync
            selectedMaterialsRef.current = newSelection;
            
            return newSelection;
        });
    };

    const updateMaterialQuantity = (materialId: string, quantity: string) => {
        setSelectedMaterials(prev => {
            const newSelection = {
                ...prev,
                [materialId]: quantity
            };
            // Update ref to keep it in sync
            selectedMaterialsRef.current = newSelection;
            return newSelection;
        });
    };

    const isMaterialSelected = (materialId: string) => {
        return materialId in selectedMaterials;
    };

    const getSelectedMaterialsCount = () => {
        return Object.keys(selectedMaterials).length;
    };

    const canProceedToQuantity = () => {
        return selectedMiniSectionId && getSelectedMaterialsCount() > 0;
    };

    const canSubmitForm = () => {
        if (!selectedMiniSectionId || getSelectedMaterialsCount() === 0) {
            return false;
        }
        
        // Check if all selected materials have valid quantities
        return Object.entries(selectedMaterials).every(([materialId, quantity]) => {
            const material = allAvailableMaterials.find(m => m._id === materialId);
            const quantityNum = parseFloat(quantity);
            return quantity && quantity.trim() !== '' && quantityNum > 0 && (!material || quantityNum <= material.quantity);
        });
    };

    const handleNextStep = () => {
        if (currentStep === 'quantity' && canSubmitForm()) {
            setCurrentStep('work');
        } else if (currentStep === 'workArea' && selectedMiniSectionId) {
            setCurrentStep('materialSelection');
        } else if (currentStep === 'materialSelection' && getSelectedMaterialsCount() > 0) {
            setCurrentStep('quantity');
            // Focus on first quantity input after a short delay
            setTimeout(() => {
                const firstMaterialId = Object.keys(selectedMaterials)[0];
                if (firstMaterialId && quantityInputRefs.current[firstMaterialId]) {
                    quantityInputRefs.current[firstMaterialId]?.focus();
                }
            }, 300);
        }
    };

    const handlePreviousStep = () => {
        if (currentStep === 'work') {
            setCurrentStep('quantity');
        } else if (currentStep === 'quantity') {
            setCurrentStep('materialSelection');
        } else if (currentStep === 'materialSelection') {
            setCurrentStep('workArea');
        }
    };

    return (
        <Modal
            visible={visible}
            animationType="slide"
            transparent={true}
            onRequestClose={handleClose}
        >
            <View style={styles.modalOverlay}>
                <View style={styles.modalContent}>
                    {/* Header */}
                    <View style={styles.header}>
                        <View style={styles.headerLeft}>
                            <View style={styles.iconContainer}>
                                <Ionicons name="arrow-forward-circle" size={24} color={Colors.primaryText} />
                            </View>
                            <View>
                                <Text style={styles.title}>Record Material Usage</Text>
                                <Text style={styles.subtitle}>
                                    {currentStep === 'workArea' 
                                        ? 'Step 1: Select work area' 
                                        : currentStep === 'materialSelection'
                                        ? 'Step 2: Select materials'
                                        : currentStep === 'quantity'
                                        ? 'Step 3: Enter quantities'
                                        : 'Step 4: What work is this for? (optional)'
                                    }
                                </Text>
                            </View>
                        </View>
                        <TouchableOpacity onPress={handleClose} style={styles.closeButton}>
                            <Ionicons name="close" size={24} color={Colors.textSecondary} />
                        </TouchableOpacity>
                    </View>

                    {/* Step Indicator */}
                    <View style={styles.stepIndicator}>
                        <TouchableOpacity 
                            style={styles.stepContainer}
                            onPress={() => setCurrentStep('workArea')}
                            activeOpacity={0.7}
                        >
                            <View style={[
                                styles.stepCircle, 
                                currentStep === 'workArea' ? styles.stepCircleActive : styles.stepCircleCompleted
                            ]}>
                                <Text style={[
                                    styles.stepNumber,
                                    currentStep === 'workArea' ? styles.stepNumberActive : styles.stepNumberCompleted
                                ]}>1</Text>
                            </View>
                            <Text style={[
                                styles.stepLabel,
                                currentStep === 'workArea' ? styles.stepLabelActive : styles.stepLabelCompleted
                            ]}>Work Area</Text>
                        </TouchableOpacity>
                        
                        <View style={[
                            styles.stepConnector,
                            (currentStep === 'materialSelection' || currentStep === 'quantity') ? styles.stepConnectorActive : styles.stepConnectorInactive
                        ]} />
                        
                        <TouchableOpacity 
                            style={styles.stepContainer}
                            onPress={() => {
                                if (selectedMiniSectionId) {
                                    setCurrentStep('materialSelection');
                                }
                            }}
                            disabled={!selectedMiniSectionId}
                            activeOpacity={0.7}
                        >
                            <View style={[
                                styles.stepCircle,
                                currentStep === 'materialSelection' ? styles.stepCircleActive : 
                                currentStep === 'quantity' ? styles.stepCircleCompleted : styles.stepCircleInactive
                            ]}>
                                <Text style={[
                                    styles.stepNumber,
                                    currentStep === 'materialSelection' ? styles.stepNumberActive : 
                                    currentStep === 'quantity' ? styles.stepNumberCompleted : styles.stepNumberInactive
                                ]}>2</Text>
                            </View>
                            <Text style={[
                                styles.stepLabel,
                                currentStep === 'materialSelection' ? styles.stepLabelActive : 
                                currentStep === 'quantity' ? styles.stepLabelCompleted : styles.stepLabelInactive
                            ]}>Materials</Text>
                        </TouchableOpacity>

                        <View style={[
                            styles.stepConnector,
                            currentStep === 'quantity' ? styles.stepConnectorActive : styles.stepConnectorInactive
                        ]} />
                        
                        <TouchableOpacity 
                            style={styles.stepContainer}
                            onPress={() => {
                                if (selectedMiniSectionId && getSelectedMaterialsCount() > 0) {
                                    setCurrentStep('quantity');
                                }
                            }}
                            disabled={!selectedMiniSectionId || getSelectedMaterialsCount() === 0}
                            activeOpacity={0.7}
                        >
                            <View style={[
                                styles.stepCircle,
                                currentStep === 'quantity' ? styles.stepCircleActive : styles.stepCircleInactive
                            ]}>
                                <Text style={[
                                    styles.stepNumber,
                                    currentStep === 'quantity' ? styles.stepNumberActive : styles.stepNumberInactive
                                ]}>3</Text>
                            </View>
                            <Text style={[
                                styles.stepLabel,
                                currentStep === 'quantity' ? styles.stepLabelActive : styles.stepLabelInactive
                            ]}>Quantities</Text>
                        </TouchableOpacity>

                        <View style={[
                            styles.stepConnector,
                            currentStep === 'work' ? styles.stepConnectorActive : styles.stepConnectorInactive
                        ]} />

                        <TouchableOpacity
                            style={styles.stepContainer}
                            onPress={() => { if (canSubmitForm()) setCurrentStep('work'); }}
                            disabled={!canSubmitForm()}
                            activeOpacity={0.7}
                        >
                            <View style={[
                                styles.stepCircle,
                                currentStep === 'work' ? styles.stepCircleActive : styles.stepCircleInactive
                            ]}>
                                <Text style={[
                                    styles.stepNumber,
                                    currentStep === 'work' ? styles.stepNumberActive : styles.stepNumberInactive
                                ]}>4</Text>
                            </View>
                            <Text style={[
                                styles.stepLabel,
                                currentStep === 'work' ? styles.stepLabelActive : styles.stepLabelInactive
                            ]}>Work</Text>
                        </TouchableOpacity>
                    </View>

                    <ScrollView style={styles.formContainer} showsVerticalScrollIndicator={false}>
                        {currentStep === 'workArea' ? (
                            // STEP 1: WORK AREA SELECTION
                            <>
                                <View style={styles.fieldContainer}>
                                    <View style={styles.labelWithHelper}>
                                        <Text style={styles.label}>
                                            Select Work Area <Text style={styles.required}>*</Text>
                                        </Text>
                                        <Text style={styles.labelHelper}>
                                            Choose ONE work area where materials will be used
                                            {miniSections.length > availableMiniSections.length && 
                                                ` (${miniSections.length - availableMiniSections.length} completed section${miniSections.length - availableMiniSections.length > 1 ? 's' : ''} hidden)`
                                            }
                                        </Text>
                                    </View>
                                    {availableMiniSections.length > 0 ? (
                                        <View style={styles.sectionList}>
                                            {availableMiniSections.map((section) => {
                                                const isSelected = selectedMiniSectionId === section._id;
                                                return (
                                                    <TouchableOpacity
                                                        key={section._id}
                                                        style={[
                                                            styles.sectionItem,
                                                            isSelected && styles.sectionItemSelected
                                                        ]}
                                                        onPress={() => {
                                                            console.log(`🎯 Mini-section selected: ${section.name} (${section._id})`);
                                                            setSelectedMiniSectionId(section._id);
                                                            selectedMiniSectionIdRef.current = section._id;
                                                            // Remove auto-advance to prevent laggy interface
                                                        }}
                                                        activeOpacity={0.7}
                                                    >
                                                        <View style={styles.sectionItemLeft}>
                                                            <View style={[
                                                                styles.sectionIconBadge,
                                                                isSelected && styles.sectionIconBadgeSelected
                                                            ]}>
                                                                <Ionicons 
                                                                    name={isSelected ? "radio-button-on" : "radio-button-off"} 
                                                                    size={20} 
                                                                    color={isSelected ? Colors.primaryText : Colors.textTertiary} 
                                                                />
                                                            </View>
                                                            <View style={styles.sectionItemInfo}>
                                                                <Text style={[
                                                                    styles.sectionItemName,
                                                                    isSelected && styles.sectionItemNameSelected
                                                                ]}>{section.name}</Text>
                                                                <Text style={styles.sectionItemHelper}>
                                                                    {isSelected ? 'Selected work area' : 'Tap to select this area'}
                                                                </Text>
                                                            </View>
                                                        </View>
                                                        {isSelected && (
                                                            <View style={styles.selectedIndicator}>
                                                                <Ionicons name="checkmark-circle" size={24} color={Colors.successText} />
                                                            </View>
                                                        )}
                                                    </TouchableOpacity>
                                                );
                                            })}
                                        </View>
                                    ) : (
                                        <View style={styles.noSectionsWarning}>
                                            <Ionicons name="alert-circle" size={20} color={Colors.warningText} />
                                            <Text style={styles.helperText}>
                                                {miniSections.length === 0 
                                                    ? 'No slabs available. Please create one first.'
                                                    : 'All slabs are completed. No materials can be added to completed slabs.'
                                                }
                                            </Text>
                                        </View>
                                    )}
                                </View>
                            </>
                        ) : currentStep === 'materialSelection' ? (
                            // STEP 2: MATERIAL SELECTION
                            <>
                                {/* Header Row: Label Only (Back Button removed, use breadcrumbs) */}
                                <View style={styles.step2HeaderRow}>
                                    <View style={styles.headerLabelContainer}>
                                        <Text style={styles.labelCompact}>
                                            Select Materials <Text style={styles.required}>*</Text>
                                        </Text>
                                        <Text style={styles.currentAreaText} numberOfLines={1}>
                                            Area: {availableMiniSections.find(s => s._id === selectedMiniSectionId)?.name || 
                                                  miniSections.find(s => s._id === selectedMiniSectionId)?.name || 'None'}
                                        </Text>
                                        <Text style={styles.multiSelectHelper}>
                                            Tap multiple materials to select them
                                        </Text>
                                    </View>
                                </View>

                                {/* Search Section */}
                                <View style={styles.fieldContainerCompact}>
                                    <View style={styles.searchContainer}>
                                        <Ionicons name="search" size={20} color={Colors.textTertiary} style={styles.searchIcon} />
                                        <TextInput
                                            style={styles.searchInput}
                                            value={searchQuery}
                                            onChangeText={setSearchQuery}
                                            placeholder="Search by name or unit..."
                                            placeholderTextColor={Colors.textTertiary}
                                        />
                                        {searchQuery.length > 0 && (
                                            <TouchableOpacity onPress={() => setSearchQuery('')} style={styles.clearButton}>
                                                <Ionicons name="close-circle" size={20} color={Colors.textTertiary} />
                                            </TouchableOpacity>
                                        )}
                                    </View>

                                    {/* Material List - Selection Only */}
                                    <ScrollView
                                        style={styles.materialList}
                                        nestedScrollEnabled={true}
                                        showsVerticalScrollIndicator={true}
                                    >
                                        {isLoadingMaterials ? (
                                            <View style={styles.loadingState}>
                                                <Text style={styles.loadingText}>Loading all materials...</Text>
                                                <Text style={styles.loadingSubtext}>Fetching from all pages</Text>
                                            </View>
                                        ) : materialsError ? (
                                            <View style={styles.errorState}>
                                                <Text style={styles.loadingErrorText}>
                                                    {materialsError}
                                                </Text>
                                                <Text style={styles.errorSubtext}>
                                                    Using materials from current page only
                                                </Text>
                                            </View>
                                        ) : filteredMaterials.length > 0 ? (
                                            filteredMaterials.map((material) => {
                                                const isSelected = isMaterialSelected(material._id!);
                                                
                                                return (
                                                    <TouchableOpacity
                                                        key={material._id || material.id}
                                                        style={[
                                                            styles.materialItem,
                                                            isSelected && styles.materialItemSelected
                                                        ]}
                                                        onPress={() => {
                                                            if (!material._id) {
                                                                alert('Error: Material ID not found. Please refresh and try again.');
                                                                return;
                                                            }
                                                            console.log(`🔄 Toggling material selection for: ${material.name} (ID: ${material._id})`);
                                                            console.log(`Current selection state: ${isMaterialSelected(material._id) ? 'SELECTED' : 'NOT SELECTED'}`);
                                                            toggleMaterialSelection(material._id);
                                                        }}
                                                        activeOpacity={0.7}
                                                    >
                                                        <View style={styles.materialItemLeft}>
                                                            <View style={[styles.materialIconBadge, { backgroundColor: material.color + '20' }]}>
                                                                <Ionicons name={material.icon} size={20} color={material.color} />
                                                            </View>
                                                            <View style={styles.materialItemInfo}>
                                                                <View style={styles.materialNameRow}>
                                                                    <Text style={styles.materialItemName}>{material.name}</Text>
                                                                    {(() => {
                                                                        const differingSpecs = getDifferingSpecs(material);
                                                                        if (differingSpecs) {
                                                                            return (
                                                                                <View style={styles.specsBadgeInline}>
                                                                                    <Text style={styles.specsBadgeText}>
                                                                                        {formatDifferingSpecs(differingSpecs)}
                                                                                    </Text>
                                                                                </View>
                                                                            );
                                                                        }
                                                                        return null;
                                                                    })()}
                                                                </View>
                                                                <Text style={styles.materialItemQuantity}>
                                                                    {material.quantity} {material.unit} available
                                                                </Text>
                                                            </View>
                                                        </View>
                                                        
                                                        {/* Selection Checkbox */}
                                                        <View style={styles.checkboxContainer}>
                                                            <View style={[
                                                                styles.materialCheckbox,
                                                                isSelected && styles.materialCheckboxSelected
                                                            ]}>
                                                                <Ionicons 
                                                                    name={isSelected ? "checkmark" : "add"} 
                                                                    size={20} 
                                                                    color={isSelected ? Colors.onPrimary : Colors.textTertiary} 
                                                                />
                                                            </View>
                                                        </View>
                                                    </TouchableOpacity>
                                                );
                                            })
                                        ) : (
                                            <View style={styles.emptyState}>
                                                <Ionicons name="search-outline" size={48} color={Colors.textTertiary} />
                                                <Text style={styles.emptyStateText}>
                                                    {searchQuery ? 'No materials match your search' : 'No materials available'}
                                                </Text>
                                            </View>
                                        )}
                                    </ScrollView>
                                </View>

                                {/* Selected Materials Preview */}
                                {getSelectedMaterialsCount() > 0 && (
                                    <View style={styles.selectionPreview}>
                                        <Text style={styles.previewTitle}>
                                            Selected Materials
                                        </Text>
                                        <Text style={styles.previewSubtitle}>
                                            Tap materials above to add or remove from selection
                                        </Text>
                                        <View style={styles.previewList}>
                                            {Object.keys(selectedMaterials).map((materialId) => {
                                                const material = allAvailableMaterials.find(m => m._id === materialId);
                                                if (!material) return null;
                                                
                                                return (
                                                    <TouchableOpacity
                                                        key={materialId} 
                                                        style={styles.previewItem}
                                                        onPress={() => toggleMaterialSelection(materialId)}
                                                        activeOpacity={0.7}
                                                    >
                                                        <View style={[styles.previewIconBadge, { backgroundColor: material.color + '20' }]}>
                                                            <Ionicons name={material.icon} size={14} color={material.color} />
                                                        </View>
                                                        <Text style={styles.previewItemName}>{material.name}</Text>
                                                        <Text style={styles.previewItemUnit}>({material.unit})</Text>
                                                        <Ionicons name="close-circle" size={16} color={Colors.errorText} style={styles.previewRemoveIcon} />
                                                    </TouchableOpacity>
                                                );
                                            })}
                                        </View>
                                    </View>
                                )}
                            </>
                        ) : currentStep === 'quantity' ? (
                            // STEP 3: QUANTITY INPUT
                            <>

                                {/* Selected Section Info with Back Button */}
                                <View style={styles.sectionInfo}>
                                    <View style={styles.sectionInfoHeader}>
                                        <TouchableOpacity
                                            style={styles.backButtonInline}
                                            onPress={handlePreviousStep}
                                        >
                                            <Ionicons name="arrow-back" size={16} color={Colors.primaryText} />
                                        </TouchableOpacity>
                                        <Ionicons name="layers" size={20} color={Colors.primaryText} />
                                        <Text style={styles.sectionInfoTitle}>Using materials in:</Text>
                                    </View>
                                    <Text style={styles.sectionInfoName}>
                                        {availableMiniSections.find(s => s._id === selectedMiniSectionId)?.name || 
                                         miniSections.find(s => s._id === selectedMiniSectionId)?.name || 
                                         'Unknown Section'}
                                    </Text>
                                </View>

                                {/* Quantity Input Section */}
                                <View style={styles.fieldContainer}>
                                    <View style={styles.labelWithHelper}>
                                        <Text style={styles.label}>
                                            Enter quantities for each material <Text style={styles.required}>*</Text>
                                        </Text>
                                        <Text style={styles.labelHelper}>
                                            Specify how much of each material you're using
                                        </Text>
                                    </View>

                                    {/* Progress indicator */}
                                    <View style={styles.quantityProgress}>
                                        <View style={styles.quantityProgressHeader}>
                                            <Text style={styles.quantityProgressText}>
                                                Progress: {Object.values(selectedMaterials).filter(q => q && parseFloat(q) > 0).length} of {getSelectedMaterialsCount()} materials
                                            </Text>
                                            <View style={styles.quantityProgressBar}>
                                                <View 
                                                    style={[
                                                        styles.quantityProgressFill,
                                                        { 
                                                            width: `${(Object.values(selectedMaterials).filter(q => q && parseFloat(q) > 0).length / getSelectedMaterialsCount()) * 100}%` 
                                                        }
                                                    ]} 
                                                />
                                            </View>
                                        </View>
                                    </View>

                                    <View style={styles.quantitySection}>
                                        {Object.keys(selectedMaterials).map((materialId, index) => {
                                            const material = allAvailableMaterials.find(m => m._id === materialId);
                                            if (!material) return null;
                                            
                                            const currentQuantity = selectedMaterials[materialId] || '';
                                            const quantityNum = parseFloat(currentQuantity);
                                            // Only show error if user has interacted with the field (not empty by default)
                                            const hasError = currentQuantity !== '' && (quantityNum <= 0 || quantityNum > material.quantity);
                                            const materialIds = Object.keys(selectedMaterials);
                                            const isLastInput = index === materialIds.length - 1;
                                            
                                            return (
                                                <View key={materialId} style={styles.quantityCard}>
                                                    <View style={styles.quantityCardHeader}>
                                                        <View style={styles.quantityCardLeft}>
                                                            <View style={[styles.quantityIconBadge, { backgroundColor: material.color + '20' }]}>
                                                                <Ionicons name={material.icon} size={20} color={material.color} />
                                                            </View>
                                                            <View style={styles.quantityCardInfo}>
                                                                <Text style={styles.quantityCardName}>{material.name}</Text>
                                                                <Text style={styles.quantityCardAvailable}>
                                                                    {material.quantity} {material.unit} available
                                                                </Text>
                                                            </View>
                                                        </View>
                                                    </View>
                                                    
                                                    <View style={styles.quantityInputSection}>
                                                        <Text style={styles.quantityInputLabel}>Quantity to use:</Text>
                                                        <View style={styles.quantityInputWrapper}>
                                                            <TextInput
                                                                ref={(ref) => {
                                                                    quantityInputRefs.current[materialId] = ref;
                                                                }}
                                                                style={[
                                                                    styles.quantityInputLarge,
                                                                    hasError && styles.quantityInputError
                                                                ]}
                                                                value={currentQuantity}
                                                                onChangeText={(text) => updateMaterialQuantity(materialId, text)}
                                                                placeholder={`Enter quantity (Max: ${material.quantity})`}
                                                                keyboardType="numeric"
                                                                returnKeyType={isLastInput ? "done" : "next"}
                                                                placeholderTextColor={Colors.textTertiary}
                                                                onSubmitEditing={() => {
                                                                    if (!isLastInput) {
                                                                        // Focus next input
                                                                        const nextMaterialId = materialIds[index + 1];
                                                                        if (nextMaterialId && quantityInputRefs.current[nextMaterialId]) {
                                                                            quantityInputRefs.current[nextMaterialId]?.focus();
                                                                        }
                                                                    } else {
                                                                        // Last input, blur to hide keyboard
                                                                        quantityInputRefs.current[materialId]?.blur();
                                                                    }
                                                                }}
                                                                blurOnSubmit={isLastInput}
                                                                autoCorrect={false}
                                                                autoCapitalize="none"
                                                            />
                                                            <Text style={styles.quantityUnitLarge}>{material.unit}</Text>
                                                        </View>
                                                        
                                                        {hasError && (
                                                            <View style={styles.quantityError}>
                                                                <Ionicons name="warning" size={16} color={Colors.errorText} />
                                                                <Text style={styles.quantityErrorText}>
                                                                    {quantityNum <= 0 
                                                                        ? 'Please enter a valid quantity'
                                                                        : `Exceeds available amount (${material.quantity} ${material.unit})`
                                                                    }
                                                                </Text>
                                                            </View>
                                                        )}
                                                        
                                                        {/* Helpful info when no error and no input */}
                                                        {!hasError && currentQuantity === '' && (
                                                            <View style={styles.quantityHint}>
                                                                <Ionicons name="information-circle-outline" size={16} color={Colors.primaryText} />
                                                                <Text style={styles.quantityHintText}>
                                                                    Enter the amount you want to use
                                                                </Text>
                                                            </View>
                                                        )}
                                                        
                                                        {/* Quick action buttons for common quantities */}
                                                        {currentQuantity === '' && (
                                                            <View style={styles.quickActionsContainer}>
                                                                <Text style={styles.quickActionsLabel}>Quick fill:</Text>
                                                                <View style={styles.quickActionButtons}>
                                                                    <TouchableOpacity
                                                                        style={styles.quickActionButton}
                                                                        onPress={() => updateMaterialQuantity(materialId, '1')}
                                                                    >
                                                                        <Text style={styles.quickActionButtonText}>1</Text>
                                                                    </TouchableOpacity>
                                                                    <TouchableOpacity
                                                                        style={styles.quickActionButton}
                                                                        onPress={() => updateMaterialQuantity(materialId, Math.floor(material.quantity / 2).toString())}
                                                                    >
                                                                        <Text style={styles.quickActionButtonText}>Half</Text>
                                                                    </TouchableOpacity>
                                                                    <TouchableOpacity
                                                                        style={styles.quickActionButton}
                                                                        onPress={() => updateMaterialQuantity(materialId, material.quantity.toString())}
                                                                    >
                                                                        <Text style={styles.quickActionButtonText}>All</Text>
                                                                    </TouchableOpacity>
                                                                </View>
                                                            </View>
                                                        )}
                                                    </View>
                                                </View>
                                            );
                                        })}
                                    </View>
                                </View>
                            </>
                        ) : (
                            // STEP 4: WHAT WORK IS THIS FOR? (optional; the Record button always works)
                            <View style={{ gap: 8, paddingBottom: 24 }}>
                                <Text style={styles.label}>What work is this for? <Text style={styles.labelHelper}>Optional</Text></Text>
                                <Text style={styles.labelHelper}>
                                    {(miniSections.find(m => m._id === selectedMiniSectionId)?.name ?? '')} | {getSelectedMaterialsCount()} material{getSelectedMaterialsCount() > 1 ? 's' : ''}
                                </Text>
                                {workMode === 'all' ? (
                                    <UsageWorkPicker
                                        works={workChoices.works}
                                        state={workChoices.state}
                                        value={workAll}
                                        onChange={setWorkAll}
                                        pastNames={pastWorks}
                                        placeName={sectionName}
                                    />
                                ) : (
                                    Object.keys(selectedMaterials).map((materialId) => (
                                        <View key={materialId} style={{ gap: 6, marginBottom: 12 }}>
                                            <Text style={styles.label}>{allAvailableMaterials.find(m => m._id === materialId)?.name ?? 'Material'}</Text>
                                            <UsageWorkPicker
                                                works={workChoices.works}
                                                state={workChoices.state}
                                                value={workEach[materialId] ?? null}
                                                onChange={(w) => setWorkEach((prev) => ({ ...prev, [materialId]: w }))}
                                                pastNames={pastWorks}
                                                placeName={sectionName}
                                            />
                                        </View>
                                    ))
                                )}
                                {getSelectedMaterialsCount() >= 2 && (
                                    <TouchableOpacity
                                        onPress={() => setWorkMode(workMode === 'all' ? 'each' : 'all')}
                                        accessibilityRole="button"
                                        style={{ paddingVertical: 10 }}
                                    >
                                        <Text style={[styles.labelHelper, { color: Colors.primaryText, fontWeight: '700' }]}>
                                            {workMode === 'all' ? 'Use different work for each material  >' : 'Use one work for all materials  >'}
                                        </Text>
                                    </TouchableOpacity>
                                )}
                            </View>
                        )}
                    </ScrollView>

                    {/* Footer Buttons */}
                    <View style={styles.footer}>
                        {currentStep === 'workArea' ? (
                            // Step 1 Footer (Work Area)
                            <>
                                <TouchableOpacity
                                    style={styles.cancelButtonIcon}
                                    onPress={handleClose}
                                >
                                    <Ionicons name="close" size={24} color={Colors.textSecondary} />
                                </TouchableOpacity>
                                <TouchableOpacity
                                    style={[
                                        styles.nextButtonLarge,
                                        !selectedMiniSectionId && styles.nextButtonDisabled
                                    ]}
                                    onPress={handleNextStep}
                                    disabled={!selectedMiniSectionId}
                                >
                                    <Text style={styles.nextButtonText}>
                                        {selectedMiniSectionId ? 'Continue to Materials' : 'Select Work Area First'}
                                    </Text>
                                    <Ionicons name="arrow-forward" size={20} color={Colors.onPrimary} />
                                </TouchableOpacity>
                            </>
                        ) : currentStep === 'materialSelection' ? (
                            // Step 2 Footer (Material Selection)
                            <>
                                <TouchableOpacity
                                    style={styles.backButtonIcon}
                                    onPress={handlePreviousStep}
                                >
                                    <Ionicons name="arrow-back" size={24} color={Colors.textSecondary} />
                                </TouchableOpacity>
                                <TouchableOpacity
                                    style={[
                                        styles.nextButtonLarge,
                                        getSelectedMaterialsCount() === 0 && styles.nextButtonDisabled
                                    ]}
                                    onPress={handleNextStep}
                                    disabled={getSelectedMaterialsCount() === 0}
                                >
                                    <Text style={styles.nextButtonText}>
                                        {getSelectedMaterialsCount() > 0 
                                            ? `Continue with ${getSelectedMaterialsCount()} Material${getSelectedMaterialsCount() > 1 ? 's' : ''}` 
                                            : 'Select Materials First'
                                        }
                                    </Text>
                                    <Ionicons name="arrow-forward" size={20} color={Colors.onPrimary} />
                                </TouchableOpacity>
                            </>
                        ) : currentStep === 'quantity' ? (
                            // Step 3 Footer (Continue to the work step)
                            <>
                                <TouchableOpacity
                                    style={styles.backButtonIcon}
                                    onPress={handlePreviousStep}
                                >
                                    <Ionicons name="arrow-back" size={24} color={Colors.textSecondary} />
                                </TouchableOpacity>
                                <TouchableOpacity
                                    style={[
                                        styles.nextButtonLarge,
                                        !canSubmitForm() && styles.nextButtonDisabled
                                    ]}
                                    onPress={handleNextStep}
                                    disabled={!canSubmitForm()}
                                    activeOpacity={0.8}
                                >
                                    <Text style={styles.nextButtonText}>Continue</Text>
                                    <Ionicons name="arrow-forward" size={20} color={Colors.onPrimary} />
                                </TouchableOpacity>
                            </>
                        ) : (
                            // Step 4 Footer (Submit; the work is optional)
                            <>
                                <TouchableOpacity
                                    style={styles.backButtonIcon}
                                    onPress={handlePreviousStep}
                                >
                                    <Ionicons name="arrow-back" size={24} color={Colors.textSecondary} />
                                </TouchableOpacity>
                                <TouchableOpacity
                                    style={[
                                        styles.nextButtonLarge,
                                        (!canSubmitForm() || isSubmittingUsage) && styles.nextButtonDisabled
                                    ]}
                                    onPress={handleSubmit}
                                    disabled={!canSubmitForm() || isSubmittingUsage}
                                    activeOpacity={0.8}
                                >
                                    <Text style={styles.nextButtonText}>Record Material Usage</Text>
                                    <Ionicons name="checkmark-circle" size={20} color={Colors.onPrimary} />
                                </TouchableOpacity>
                            </>
                        )}
                    </View>
                </View>
            </View>

            {/* Loading Overlay */}
            {isSubmittingUsage && (
                <View style={styles.loadingOverlay}>
                    <View style={styles.loadingContainer}>
                        <Animated.View
                            style={[
                                styles.loadingIconContainer,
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
                            <Ionicons name="arrow-forward-circle" size={48} color={Colors.primaryText} />
                        </Animated.View>
                        <Text style={styles.loadingTitle}>Recording Material Usage</Text>
                        <Text style={styles.loadingSubtitle}>Please wait while we process your usage data</Text>
                        <View style={styles.loadingDots}>
                            <Animated.View style={[styles.loadingDot, { opacity: loadingAnimation }]} />
                            <Animated.View
                                style={[
                                    styles.loadingDot,
                                    {
                                        opacity: loadingAnimation.interpolate({
                                            inputRange: [0, 0.5, 1],
                                            outputRange: [0.3, 1, 0.3],
                                        }),
                                    },
                                ]}
                            />
                            <Animated.View
                                style={[
                                    styles.loadingDot,
                                    {
                                        opacity: loadingAnimation.interpolate({
                                            inputRange: [0, 1],
                                            outputRange: [1, 0.3],
                                        }),
                                    },
                                ]}
                            />
                        </View>
                    </View>
                </View>
            )}
        </Modal>
    );
};

const styles = themed(() => (StyleSheet.create({
    modalOverlay: {
        flex: 1,
        backgroundColor: 'rgba(0, 0, 0, 0.5)',
        justifyContent: 'flex-end',
    },
    modalContent: {
        backgroundColor: Colors.surface,
        borderTopLeftRadius: 24,
        borderTopRightRadius: 24,
        height: '95%', // Increased height to 95% as requested
        paddingBottom: 20,
    },
    header: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'flex-start',
        padding: 20,
        borderBottomWidth: 1,
        borderBottomColor: Colors.borderLight,
    },
    headerLeft: {
        flexDirection: 'row',
        alignItems: 'center',
        flex: 1,
    },
    iconContainer: {
        width: 48,
        height: 48,
        borderRadius: 12,
        backgroundColor: Colors.primaryLight,
        justifyContent: 'center',
        alignItems: 'center',
        marginRight: 12,
    },
    title: {
        fontSize: 19,
        fontWeight: '700',
        color: Colors.textPrimary,
    },
    subtitle: {
        fontSize: 14,
        color: Colors.textSecondary,
        marginTop: 2,
    },
    closeButton: {
        padding: 4,
    },
    formContainer: {
        flex: 1, // Use flex to take up available space
        padding: 20,
    },
    fieldContainer: {
        marginBottom: 20,
    },
    labelWithHelper: {
        marginBottom: 8,
    },
    label: {
        fontSize: 15,
        fontWeight: '600',
        color: Colors.textPrimary,
        marginBottom: 4,
    },
    labelHelper: {
        fontSize: 13,
        color: Colors.textSecondary,
        fontWeight: '400',
    },
    required: {
        color: Colors.errorText,
    },
    pickerContainer: {
        backgroundColor: Colors.background,
        borderRadius: 12,
        borderWidth: 1,
        borderColor: Colors.border,
        overflow: 'hidden',
    },
    picker: {
        height: 50,
    },
    input: {
        backgroundColor: Colors.background,
        borderRadius: 12,
        borderWidth: 1,
        borderColor: Colors.border,
        padding: 16,
        fontSize: 16,
        color: Colors.textPrimary,
    },
    searchContainer: {
        flexDirection: 'row',
        alignItems: 'center',
        backgroundColor: Colors.background,
        borderRadius: 12,
        borderWidth: 1,
        borderColor: Colors.border,
        paddingHorizontal: 12,
    },
    searchIcon: {
        marginRight: 8,
    },
    searchInput: {
        flex: 1,
        paddingVertical: 16,
        fontSize: 16,
        color: Colors.textPrimary,
    },
    clearButton: {
        padding: 4,
    },
    searchResultText: {
        fontSize: 12,
        color: Colors.primaryText,
        marginTop: 6,
        fontWeight: '500',
    },
    materialList: {
        flex: 1, // Use flex to take available space
        marginTop: 12,
        borderRadius: 12,
        borderWidth: 1,
        borderColor: Colors.border,
        backgroundColor: Colors.surface,
        minHeight: 200, // Minimum height to ensure usability
    },
    materialItem: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        padding: 12,
        borderBottomWidth: 1,
        borderBottomColor: Colors.borderLight,
        backgroundColor: Colors.surface,
    },
    materialItemSelected: {
        backgroundColor: Colors.fill,
        borderLeftWidth: 4,
        borderLeftColor: Colors.success,
        shadowColor: '#10B981',
        shadowOffset: { width: 0, height: 1 },
        shadowOpacity: 0.1,
        shadowRadius: 2,
        elevation: 2,
    },
    materialItemLeft: {
        flexDirection: 'row',
        alignItems: 'center',
        flex: 1,
    },
    materialIconBadge: {
        width: 40,
        height: 40,
        borderRadius: 10,
        justifyContent: 'center',
        alignItems: 'center',
        marginRight: 12,
    },
    materialItemInfo: {
        flex: 1,
    },
    materialNameRow: {
        flexDirection: 'row',
        alignItems: 'center',
        flexWrap: 'wrap',
        marginBottom: 2,
        gap: 8,
    },
    materialItemName: {
        fontSize: 15,
        fontWeight: '600',
        color: Colors.textPrimary,
    },
    specsBadgeInline: {
        backgroundColor: Colors.warningBorder,
        paddingHorizontal: 6,
        paddingVertical: 2,
        borderRadius: 4,
        borderWidth: 1,
        borderColor: Colors.warning,
    },
    specsBadgeText: {
        fontSize: 11,
        color: Colors.orangeText,
        fontWeight: '600',
    },
    materialItemQuantity: {
        fontSize: 13,
        color: Colors.textSecondary,
    },
    emptyState: {
        alignItems: 'center',
        justifyContent: 'center',
        paddingVertical: 42,
    },
    emptyStateText: {
        fontSize: 14,
        color: Colors.textTertiary,
        marginTop: 12,
    },
    sectionList: {
        borderRadius: 12,
        borderWidth: 1,
        borderColor: Colors.border,
        backgroundColor: Colors.surface,
        overflow: 'hidden',
    },
    sectionItem: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        padding: 12,
        borderBottomWidth: 1,
        borderBottomColor: Colors.borderLight,
    },
    sectionItemSelected: {
        backgroundColor: Colors.primaryLight,
        borderLeftWidth: 3,
        borderLeftColor: Colors.primary,
    },
    sectionItemLeft: {
        flexDirection: 'row',
        alignItems: 'center',
        flex: 1,
    },
    sectionIconBadge: {
        width: 36,
        height: 36,
        borderRadius: 8,
        backgroundColor: Colors.primaryLight,
        justifyContent: 'center',
        alignItems: 'center',
        marginRight: 12,
    },
    sectionIconBadgeSelected: {
        backgroundColor: Colors.primaryBorder,
        borderWidth: 2,
        borderColor: Colors.primary,
    },
    sectionItemInfo: {
        flex: 1,
    },
    sectionItemName: {
        fontSize: 15,
        fontWeight: '600',
        color: Colors.textPrimary,
        marginBottom: 2,
    },
    sectionItemNameSelected: {
        color: Colors.primaryText,
    },
    sectionItemHelper: {
        fontSize: 12,
        color: Colors.textSecondary,
        fontStyle: 'italic',
    },
    selectedIndicator: {
        marginLeft: 8,
    },
    noSectionsWarning: {
        flexDirection: 'row',
        alignItems: 'center',
        backgroundColor: Colors.warningBorder,
        padding: 12,
        borderRadius: 12,
        borderWidth: 1,
        borderColor: Colors.warning,
        gap: 8,
    },
    helperText: {
        fontSize: 12,
        color: Colors.orangeText,
        flex: 1,
    },
    step2HeaderRow: {
        flexDirection: 'row',
        alignItems: 'center',
        marginBottom: 16,
        gap: 12,
        paddingRight: 8,
    },
    compactBackButton: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingVertical: 8,
        paddingHorizontal: 12,
        backgroundColor: Colors.primaryLight,
        borderRadius: 8,
        borderWidth: 1,
        borderColor: Colors.primaryBorder,
        gap: 4,
    },
    compactBackText: {
        fontSize: 13,
        fontWeight: '600',
        color: Colors.primaryText,
    },
    headerLabelContainer: {
        flex: 1,
    },
    labelCompact: {
        fontSize: 15,
        fontWeight: '700',
        color: Colors.textPrimary,
    },
    currentAreaText: {
        fontSize: 12,
        color: Colors.textSecondary,
        marginTop: 1,
    },
    multiSelectHelper: {
        fontSize: 11,
        color: Colors.primaryText,
        marginTop: 2,
        fontWeight: '500',
    },
    fieldContainerCompact: {
        marginBottom: 16,
    },
    stepBackHeader: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingVertical: 12,
        paddingHorizontal: 16,
        backgroundColor: Colors.background,
        borderRadius: 12,
        marginBottom: 20,
        borderWidth: 1,
        borderColor: Colors.border,
        gap: 10,
    },
    errorText: {
        fontSize: 12,
        color: Colors.errorText,
        marginTop: 6,
    },
    materialDetails: {
        backgroundColor: Colors.fill,
        borderRadius: 12,
        padding: 16,
        marginBottom: 20,
        borderWidth: 1,
        borderColor: Colors.primaryBorder,
    },
    detailRow: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        marginBottom: 8,
    },
    detailLabel: {
        fontSize: 14,
        color: Colors.primaryText,
        fontWeight: '500',
    },
    detailValue: {
        fontSize: 14,
        color: Colors.primaryText,
        fontWeight: '700',
    },
    specsContainer: {
        marginTop: 8,
        paddingTop: 8,
        borderTopWidth: 1,
        borderTopColor: Colors.primaryBorder,
    },
    specsTitle: {
        fontSize: 13,
        color: Colors.primaryText,
        fontWeight: '600',
        marginBottom: 4,
    },
    specItem: {
        fontSize: 12,
        color: Colors.primaryText,
        marginLeft: 8,
        marginTop: 2,
    },
    footer: {
        flexDirection: 'row',
        paddingHorizontal: 20,
        paddingTop: 16,
        paddingBottom: 8,
        gap: 12,
        borderTopWidth: 1,
        borderTopColor: Colors.borderLight,
    },
    cancelButton: {
        flex: 1,
        paddingVertical: 16,
        borderRadius: 12,
        backgroundColor: Colors.fill,
        alignItems: 'center',
        justifyContent: 'center',
    },
    cancelButtonSmall: {
        flex: 0.4, // Smaller cancel button for Step 1
        paddingVertical: 16,
        borderRadius: 12,
        backgroundColor: Colors.fill,
        alignItems: 'center',
        justifyContent: 'center',
    },
    cancelButtonIcon: {
        width: 48, // Fixed width for icon-only button
        height: 48, // Fixed height for icon-only button
        borderRadius: 12,
        backgroundColor: Colors.fill,
        alignItems: 'center',
        justifyContent: 'center',
    },
    cancelButtonText: {
        fontSize: 16,
        fontWeight: '600',
        color: Colors.textSecondary,
    },
    submitButton: {
        flex: 1,
        paddingVertical: 16,
        borderRadius: 12,
        backgroundColor: Colors.primary,
        alignItems: 'center',
        justifyContent: 'center',
        flexDirection: 'row',
        gap: 8,
    },
    submitButtonDisabled: {
        backgroundColor: Colors.fillStrong,
    },
    submitButtonText: {
        fontSize: 16,
        fontWeight: '600',
        color: Colors.onPrimary,
    },
    checkboxContainer: {
        padding: 0,
    },
    materialCheckbox: {
        width: 32,
        height: 32,
        borderRadius: 8,
        backgroundColor: Colors.fill,
        borderWidth: 2,
        borderColor: Colors.border,
        justifyContent: 'center',
        alignItems: 'center',
    },
    materialCheckboxSelected: {
        backgroundColor: Colors.success,
        borderColor: Colors.success,
    },
    quantityInputContainer: {
        flexDirection: 'row',
        alignItems: 'center',
        marginLeft: 12,
        backgroundColor: Colors.background,
        borderRadius: 8,
        borderWidth: 1,
        borderColor: Colors.border,
        paddingHorizontal: 8,
        minWidth: 80,
    },
    quantityInput: {
        flex: 1,
        paddingVertical: 8,
        fontSize: 14,
        color: Colors.textPrimary,
        textAlign: 'center',
        minWidth: 40,
    },
    quantityInputError: {
        borderColor: Colors.error,
        backgroundColor: Colors.errorLight,
    },
    quantityUnit: {
        fontSize: 12,
        color: Colors.textSecondary,
        marginLeft: 4,
    },
    errorIndicator: {
        marginLeft: 8,
    },
    selectedSummary: {
        backgroundColor: Colors.fill,
        borderRadius: 12,
        padding: 16,
        marginBottom: 20,
        borderWidth: 1,
        borderColor: Colors.primaryBorder,
    },
    summaryTitle: {
        fontSize: 15,
        fontWeight: '600',
        color: Colors.primaryText,
        marginBottom: 12,
    },
    summaryItem: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        paddingVertical: 8,
        borderBottomWidth: 1,
        borderBottomColor: Colors.primaryBorder,
    },
    summaryItemLeft: {
        flexDirection: 'row',
        alignItems: 'center',
        flex: 1,
    },
    summaryIconBadge: {
        width: 24,
        height: 24,
        borderRadius: 6,
        justifyContent: 'center',
        alignItems: 'center',
        marginRight: 8,
    },
    summaryItemName: {
        fontSize: 14,
        fontWeight: '500',
        color: Colors.primaryText,
        flex: 1,
    },
    summaryItemRight: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 4,
    },
    summaryQuantity: {
        fontSize: 14,
        fontWeight: '600',
        color: Colors.primaryText,
    },
    summaryQuantityError: {
        color: Colors.errorText,
    },
    // Step Indicator Styles
    stepIndicator: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        paddingHorizontal: 20,
        paddingVertical: 16,
        backgroundColor: Colors.background,
        borderBottomWidth: 1,
        borderBottomColor: Colors.border,
    },
    stepContainer: {
        alignItems: 'center',
        flex: 1,
    },
    stepCircle: {
        width: 32,
        height: 32,
        borderRadius: 16,
        justifyContent: 'center',
        alignItems: 'center',
        marginBottom: 8,
    },
    stepCircleActive: {
        backgroundColor: Colors.primary,
    },
    stepCircleCompleted: {
        backgroundColor: Colors.success,
    },
    stepCircleInactive: {
        backgroundColor: Colors.fillStrong,
    },
    stepNumber: {
        fontSize: 14,
        fontWeight: '600',
    },
    stepNumberActive: {
        color: Colors.onPrimary,
    },
    stepNumberCompleted: {
        color: Colors.onPrimary,
    },
    stepNumberInactive: {
        color: Colors.textTertiary,
    },
    stepLabel: {
        fontSize: 12,
        fontWeight: '500',
        textAlign: 'center',
    },
    stepLabelActive: {
        color: Colors.primaryText,
    },
    stepLabelCompleted: {
        color: Colors.successText,
    },
    stepLabelInactive: {
        color: Colors.textTertiary,
    },
    stepConnector: {
        height: 2,
        flex: 0.5,
        marginHorizontal: 8,
        marginBottom: 26,
    },
    stepConnectorActive: {
        backgroundColor: Colors.success,
    },
    stepConnectorInactive: {
        backgroundColor: Colors.fillStrong,
    },
    // Selection Preview Styles
    selectionPreview: {
        backgroundColor: Colors.fill,
        borderRadius: 12,
        padding: 16,
        marginBottom: 20,
        borderWidth: 1,
        borderColor: Colors.primaryBorder,
    },
    previewTitle: {
        fontSize: 15,
        fontWeight: '600',
        color: Colors.primaryText,
        marginBottom: 4,
    },
    previewSubtitle: {
        fontSize: 12,
        color: Colors.textSecondary,
        marginBottom: 12,
        fontStyle: 'italic',
    },
    previewList: {
        flexDirection: 'row',
        flexWrap: 'wrap',
        gap: 8,
    },
    previewItem: {
        flexDirection: 'row',
        alignItems: 'center',
        backgroundColor: Colors.surface,
        paddingHorizontal: 8,
        paddingVertical: 4,
        borderRadius: 6,
        borderWidth: 1,
        borderColor: Colors.primaryBorder,
    },
    previewIconBadge: {
        width: 20,
        height: 20,
        borderRadius: 4,
        justifyContent: 'center',
        alignItems: 'center',
        marginRight: 6,
    },
    previewItemName: {
        fontSize: 12,
        fontWeight: '500',
        color: Colors.primaryText,
    },
    previewItemUnit: {
        fontSize: 11,
        color: Colors.textSecondary,
        marginLeft: 4,
    },
    previewRemoveIcon: {
        marginLeft: 6,
    },
    // Section Info Styles
    sectionInfo: {
        backgroundColor: Colors.primaryLight,
        borderRadius: 12,
        padding: 16,
        marginBottom: 20,
        borderWidth: 1,
        borderColor: Colors.primaryBorder,
    },
    sectionInfoHeader: {
        flexDirection: 'row',
        alignItems: 'center',
        marginBottom: 8,
        gap: 8,
    },
    backButtonInline: {
        padding: 4,
        borderRadius: 6,
        backgroundColor: 'rgba(59, 130, 246, 0.1)',
        borderWidth: 1,
        borderColor: 'rgba(59, 130, 246, 0.2)',
    },
    sectionInfoTitle: {
        fontSize: 14,
        color: Colors.primaryText,
        fontWeight: '500',
        marginLeft: 8,
    },
    sectionInfoName: {
        fontSize: 16,
        fontWeight: '600',
        color: Colors.primaryText,
    },
    // Quantity Section Styles
    quantitySection: {
        gap: 16,
    },
    quantityCard: {
        backgroundColor: Colors.surface,
        borderRadius: 12,
        padding: 16,
        borderWidth: 1,
        borderColor: Colors.border,
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 1 },
        shadowOpacity: 0.05,
        shadowRadius: 2,
        elevation: 1,
    },
    quantityCardHeader: {
        marginBottom: 12,
    },
    quantityCardLeft: {
        flexDirection: 'row',
        alignItems: 'center',
    },
    quantityIconBadge: {
        width: 40,
        height: 40,
        borderRadius: 10,
        justifyContent: 'center',
        alignItems: 'center',
        marginRight: 12,
    },
    quantityCardInfo: {
        flex: 1,
    },
    quantityCardName: {
        fontSize: 16,
        fontWeight: '600',
        color: Colors.textPrimary,
        marginBottom: 2,
    },
    quantityCardAvailable: {
        fontSize: 13,
        color: Colors.textSecondary,
    },
    quantityInputSection: {
        gap: 8,
    },
    quantityInputLabel: {
        fontSize: 14,
        fontWeight: '500',
        color: Colors.textPrimary,
    },
    quantityInputWrapper: {
        flexDirection: 'row',
        alignItems: 'center',
        backgroundColor: Colors.background,
        borderRadius: 8,
        borderWidth: 1,
        borderColor: Colors.border,
        paddingHorizontal: 12,
    },
    quantityInputLarge: {
        flex: 1,
        paddingVertical: 12,
        fontSize: 16,
        color: Colors.textPrimary,
        fontWeight: '500',
    },
    quantityUnitLarge: {
        fontSize: 14,
        color: Colors.textSecondary,
        fontWeight: '500',
        marginLeft: 8,
    },
    quantityError: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
        marginTop: 4,
    },
    quantityErrorText: {
        fontSize: 12,
        color: Colors.errorText,
        flex: 1,
    },
    // Button Styles
    nextButton: {
        flex: 1,
        paddingVertical: 16,
        borderRadius: 12,
        backgroundColor: Colors.primary,
        alignItems: 'center',
        justifyContent: 'center',
        flexDirection: 'row',
        gap: 8,
    },
    nextButtonLarge: {
        flex: 1.6, // Larger "Enter Quantities" button for Step 1
        paddingVertical: 16, // Slightly larger padding
        borderRadius: 12,
        backgroundColor: Colors.primary,
        alignItems: 'center',
        justifyContent: 'center',
        flexDirection: 'row',
        gap: 8,
    },
    nextButtonDisabled: {
        backgroundColor: Colors.fillStrong,
    },
    nextButtonText: {
        fontSize: 16,
        fontWeight: '600',
        color: Colors.onPrimary,
    },
    backButton: {
        flex: 0.4, // Reduced from flex: 1 to make it smaller
        paddingVertical: 16,
        borderRadius: 12,
        backgroundColor: Colors.fill,
        alignItems: 'center',
        justifyContent: 'center',
        flexDirection: 'row',
        gap: 8,
    },
    backButtonIcon: {
        width: 48, // Fixed width for icon-only button
        height: 48, // Fixed height for icon-only button
        borderRadius: 12,
        backgroundColor: Colors.fill,
        alignItems: 'center',
        justifyContent: 'center',
    },
    backButtonCompact: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingVertical: 6,
        paddingHorizontal: 10,
        backgroundColor: Colors.background,
        borderRadius: 8,
        borderWidth: 1,
        borderColor: Colors.border,
        gap: 4,
        marginBottom: 8,
        alignSelf: 'flex-start',
    },
    backButtonCompactText: {
        fontSize: 13,
        fontWeight: '500',
        color: Colors.textSecondary,
    },
    backButtonText: {
        fontSize: 16,
        fontWeight: '600',
        color: Colors.textSecondary,
    },
    // Large Submit Button for Step 2
    submitButtonLarge: {
        flex: 1.6, // Larger than the back button
        paddingVertical: 16, // Slightly larger padding
        borderRadius: 12,
        backgroundColor: Colors.primary,
        alignItems: 'center',
        justifyContent: 'center',
        flexDirection: 'row',
        gap: 8,
    },
    // Quantity Hint
    quantityHint: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
        marginTop: 4,
        paddingHorizontal: 8,
        paddingVertical: 6,
        backgroundColor: Colors.primaryLight,
        borderRadius: 6,
        borderWidth: 1,
        borderColor: Colors.primaryBorder,
    },
    quantityHintText: {
        fontSize: 12,
        color: Colors.primaryText,
        flex: 1,
    },
    // Quantity Progress Styles
    quantityProgress: {
        backgroundColor: Colors.background,
        borderRadius: 8,
        padding: 12,
        marginBottom: 16,
        borderWidth: 1,
        borderColor: Colors.border,
    },
    quantityProgressHeader: {
        gap: 8,
    },
    quantityProgressText: {
        fontSize: 13,
        fontWeight: '500',
        color: Colors.textSecondary,
    },
    quantityProgressBar: {
        height: 4,
        backgroundColor: Colors.fillStrong,
        borderRadius: 2,
        overflow: 'hidden',
    },
    quantityProgressFill: {
        height: '100%',
        backgroundColor: Colors.success,
        borderRadius: 2,
    },
    // Quick Actions Styles
    quickActionsContainer: {
        marginTop: 8,
        paddingTop: 8,
        borderTopWidth: 1,
        borderTopColor: Colors.borderLight,
    },
    quickActionsLabel: {
        fontSize: 12,
        fontWeight: '500',
        color: Colors.textSecondary,
        marginBottom: 6,
    },
    quickActionButtons: {
        flexDirection: 'row',
        gap: 8,
    },
    quickActionButton: {
        paddingHorizontal: 12,
        paddingVertical: 6,
        backgroundColor: Colors.background,
        borderRadius: 6,
        borderWidth: 1,
        borderColor: Colors.border,
        minWidth: 50,
        alignItems: 'center',
    },
    quickActionButtonText: {
        fontSize: 12,
        fontWeight: '500',
        color: Colors.primaryText,
    },
    // Step 2 Footer Styles
    step2Footer: {
        flexDirection: 'column',
        paddingHorizontal: 20,
        paddingTop: 16,
        paddingBottom: 20, // Reduced padding since we have proper header now
        borderTopWidth: 1,
        borderTopColor: Colors.borderLight,
        gap: 12,
    },
    step2FooterSimple: {
        paddingHorizontal: 20,
        paddingTop: 8,
        paddingBottom: 12,
        borderTopWidth: 1,
        borderTopColor: Colors.borderLight,
        width: '100%',
    },
    step3FooterFullWidth: {
        paddingHorizontal: 20,
        paddingTop: 8,
        paddingBottom: 12,
        borderTopWidth: 1,
        borderTopColor: Colors.borderLight,
        width: '100%',
    },
    step2BackHeader: {
        flexDirection: 'row',
        alignItems: 'center',
        marginBottom: 16,
        paddingBottom: 12,
        borderBottomWidth: 1,
        borderBottomColor: Colors.borderLight,
        gap: 12,
    },
    backToEditText: {
        fontSize: 14,
        fontWeight: '500',
        color: Colors.textSecondary,
    },
    swipeContainer: {
        width: '100%',
    },
    // Grand Total Styles
    grandTotalContainer: {
        paddingVertical: 12,
        marginBottom: 8,
    },
    grandTotalContent: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 12,
    },
    grandTotalLabel: {
        fontSize: 19,
        color: Colors.textPrimary,
        fontWeight: '600',
        fontFamily: 'System',
        letterSpacing: 0.3,
        textTransform: 'uppercase',
    },
    grandTotalDivider: {
        width: 2,
        height: 24,
        backgroundColor: Colors.fillStrong,
        borderRadius: 1,
    },
    grandTotalValue: {
        fontSize: 28,
        color: Colors.textPrimary,
        fontWeight: '700',
        fontFamily: 'System',
        letterSpacing: 0.8,
        textShadowColor: 'rgba(0, 0, 0, 0.1)',
        textShadowOffset: { width: 0, height: 1 },
        textShadowRadius: 2,
    },
    // Enhanced Swipe to Submit Styles
    swipeToSubmitContainer: {
        width: '100%',
    },
    swipeProgressContainer: {
        marginBottom: 8,
        alignItems: 'center',
    },
    swipeProgressTrack: {
        width: '100%',
        height: 4,
        backgroundColor: Colors.fillStrong,
        borderRadius: 2,
        overflow: 'hidden',
        marginBottom: 6,
    },
    swipeProgressFill: {
        height: '100%',
        borderRadius: 2,
    },
    swipeProgressText: {
        fontSize: 12,
        fontWeight: '600',
        textAlign: 'center',
        letterSpacing: 0.5,
    },
    swipeTrack: {
        backgroundColor: '#1E293B',
        borderRadius: 28,
        height: 56,
        position: 'relative',
        justifyContent: 'center',
        alignItems: 'flex-start',
        overflow: 'hidden',
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 4 },
        shadowOpacity: 0.25,
        shadowRadius: 8,
        elevation: 8,
    },
    swipeFill: {
        position: 'absolute',
        left: 0,
        top: 0,
        bottom: 0,
        borderRadius: 28,
        backgroundColor: 'rgba(59, 130, 246, 0.2)',
    },
    shimmerContainer: {
        position: 'absolute',
        left: 70,
        top: 0,
        bottom: 0,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 4,
        zIndex: 1,
    },
    shimmerArrow: {
        marginHorizontal: 2,
    },
    swipeButton: {
        position: 'absolute',
        left: 4,
        top: 4,
        width: 48,
        height: 48,
        borderRadius: 24,
        justifyContent: 'center',
        alignItems: 'center',
        zIndex: 3,
        shadowColor: '#3A78B5',
        shadowOffset: { width: 0, height: 3 },
        shadowRadius: 8,
        elevation: 6,
        overflow: 'hidden',
    },
    pulseRing: {
        position: 'absolute',
        width: 48,
        height: 48,
        borderRadius: 24,
        borderWidth: 2,
        borderColor: Colors.surface,
        top: 0,
        left: 0,
    },
    tripleChevron: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
    },
    doubleChevron: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
    },
    chevronFirst: {
        marginRight: -6,
    },
    chevronSecond: {
        marginLeft: -6,
        marginRight: -6,
    },
    chevronThird: {
        marginLeft: -6,
    },
    checkmarkOverlay: {
        position: 'absolute',
        top: 0,
        left: 0,
        right: 0,
        bottom: 0,
        justifyContent: 'center',
        alignItems: 'center',
    },
    swipeTextContainer: {
        position: 'absolute',
        left: 0,
        right: 0,
        top: 0,
        bottom: 0,
        justifyContent: 'center',
        alignItems: 'center',
        zIndex: 1,
    },
    swipeText: {
        fontSize: 13,
        fontWeight: '700',
        color: 'rgba(255, 255, 255, 0.8)',
        letterSpacing: 1,
        textTransform: 'uppercase',
        position: 'absolute',
    },
    swipeSuccessText: {
        fontSize: 14,
        fontWeight: '700',
        color: 'rgba(255, 255, 255, 0.95)',
        letterSpacing: 1.2,
        textTransform: 'uppercase',
        position: 'absolute',
    },
    hapticIndicator: {
        position: 'absolute',
        right: 20,
        top: '50%',
        marginTop: -10,
        width: 20,
        height: 20,
        borderRadius: 10,
        backgroundColor: 'rgba(255, 255, 255, 0.3)',
        zIndex: 2,
    },
    // Loading and Error States
    loadingState: {
        alignItems: 'center',
        justifyContent: 'center',
        paddingVertical: 42,
    },
    loadingText: {
        fontSize: 14,
        color: Colors.textSecondary,
        marginTop: 12,
    },
    loadingSubtext: {
        fontSize: 12,
        color: Colors.textTertiary,
        marginTop: 4,
    },
    errorState: {
        alignItems: 'center',
        justifyContent: 'center',
        paddingVertical: 42,
        backgroundColor: Colors.errorLight,
        borderRadius: 8,
        margin: 8,
        borderWidth: 1,
        borderColor: Colors.errorBorder,
    },
    loadingErrorText: {
        fontSize: 14,
        color: Colors.errorText,
        fontWeight: '600',
        textAlign: 'center',
    },
    errorSubtext: {
        fontSize: 12,
        color: Colors.errorText,
        marginTop: 4,
        textAlign: 'center',
    },
    // Loading Overlay Styles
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
        borderRadius: 16,
        padding: 32,
        alignItems: 'center',
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 8 },
        shadowOpacity: 0.3,
        shadowRadius: 16,
        elevation: 8,
        minWidth: 200,
    },
    loadingIconContainer: {
        marginBottom: 16,
    },
    loadingTitle: {
        fontSize: 19,
        fontWeight: '600',
        color: Colors.textPrimary,
        marginBottom: 8,
        textAlign: 'center',
    },
    loadingSubtitle: {
        fontSize: 14,
        color: Colors.textSecondary,
        textAlign: 'center',
        marginBottom: 20,
    },
    loadingDots: {
        flexDirection: 'row',
        gap: 8,
    },
    loadingDot: {
        width: 8,
        height: 8,
        borderRadius: 4,
        backgroundColor: Colors.primary,
    },
})));

export default MaterialUsageForm;
