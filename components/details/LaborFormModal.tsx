import { isCountOnly } from '@/utils/countOnly';
import { Ionicons } from '@expo/vector-icons';
import React, { useEffect, useRef, useState } from 'react';
import { useAuth } from '@/contexts/AuthContext';
import PaidByPicker from '@/components/partnership/PaidByPicker';
import { PaidBy } from '@/functions/partnership';
import { useProjectPartnership } from '@/hooks/useProjectPartnership';
import { Alert, rawText, Text, TextInput } from '@/i18n/native';
import {
  Animated,
  Dimensions,
  Easing,
  Modal,
  PanResponder,
  Platform,
  ScrollView,
  StyleSheet,
  TouchableOpacity,
  View,
} from 'react-native';
import * as Haptics from 'expo-haptics';
import { Colors, themed } from '@/constants/theme';

interface LaborFormModalProps {
  visible: boolean;
  onClose: () => void;
  // paidBy is set on projects with a partnership (never for contractor-logged labor)
  onSubmit: (laborEntries: any[], message: string, miniSectionId?: string, paidBy?: PaidBy | null) => void;
  sectionId?: string;
  miniSectionId?: string;
  projectId?: string;
  projectName?: string;
  sectionName?: string;
  miniSections?: any[];
  contractorId?: string;
  contractorType?: string;
  contractorContracts?: any[];
}

interface LaborCategory {
  id: string;
  name: string;
  icon: keyof typeof Ionicons.glyphMap;
  color: string;
  types: string[];
}

const laborCategories: LaborCategory[] = themed(() => ([
  {
    id: 'civil',
    name: 'Civil / Structural Works',
    icon: 'hammer-outline',
    color: Colors.errorText,
    types: [
      'Mason (Raj Mistri)',
      'Helper / Unskilled Labour',
      'Shuttering Carpenter',
      'Steel Fixer / Bar Bender',
      'Concrete Labour',
      'Tile Fixer',
      'Stone Mason',
      'Waterproofing Labour'
    ]
  },
  {
    id: 'electrical',
    name: 'Electrical Works',
    icon: 'flash-outline',
    color: Colors.warningText,
    types: [
      'Electrical Engineer / Supervisor',
      'Electrician',
      'Electrician Helper',
      'Panel Technician',
      'Earthing Technician'
    ]
  },
  {
    id: 'plumbing',
    name: 'Plumbing & Sanitary Works',
    icon: 'water-outline',
    color: Colors.primaryText,
    types: [
      'Plumbing Engineer / Supervisor',
      'Plumber',
      'Plumber Helper',
      'Sanitary Fitter',
      'Drainage Labour'
    ]
  },
  {
    id: 'finishing',
    name: 'Finishing Works',
    icon: 'brush-outline',
    color: Colors.pinkText,
    types: [
      'Painter',
      'Polish Worker',
      'Gypsum / POP Worker',
      'Carpenter (Finishing)',
      'Glass Fitter',
      'Aluminium Fabricator'
    ]
  },
  {
    id: 'hvac',
    name: 'Mechanical & HVAC Works',
    icon: 'thermometer-outline',
    color: Colors.orangeText,
    types: [
      'HVAC Engineer',
      'AC Technician',
      'Duct Fabricator',
      'Ventilation Technician'
    ]
  },
  {
    id: 'firefighting',
    name: 'Fire Fighting & Safety Works',
    icon: 'flame-outline',
    color: Colors.errorText,
    types: [
      'Fire Fighting Engineer',
      'Fire Pipe Fitter',
      'Sprinkler Technician',
      'Fire Alarm Technician'
    ]
  },
  {
    id: 'external',
    name: 'External & Infrastructure Works',
    icon: 'leaf-outline',
    color: Colors.successText,
    types: [
      'Paver Block Labour',
      'Road Work Labour',
      'Compound Wall Mason',
      'Landscaping Labour / Gardener',
      'Rainwater Harvesting Technician'
    ]
  },
  {
    id: 'waterproofing',
    name: 'Waterproofing & Treatment Works',
    icon: 'shield-outline',
    color: Colors.successText,
    types: [
      'Waterproofing Applicator',
      'Chemical Treatment Technician',
      'Basement Treatment Labour'
    ]
  },
  {
    id: 'management',
    name: 'Site Management & Support Staff',
    icon: 'people-outline',
    color: Colors.primaryText,
    types: [
      'Site Engineer',
      'Junior Engineer',
      'Site Supervisor / Foreman',
      'Safety Officer',
      'Store Keeper',
      'Quantity Surveyor (QS)',
      'Time Keeper'
    ]
  },
  {
    id: 'equipment',
    name: 'Equipment Operators',
    icon: 'car-outline',
    color: Colors.orangeText,
    types: [
      'Excavator / JCB Operator',
      'Crane Operator',
      'Concrete Mixer Operator',
      'Lift Operator (Material/Passenger)'
    ]
  },
  {
    id: 'security',
    name: 'Security & Housekeeping',
    icon: 'shield-checkmark-outline',
    color: Colors.textPrimary,
    types: [
      'Security Guard',
      'Watchman',
      'Housekeeping Labour'
    ]
  },
  {
    id: 'rcc',
    name: 'RCC contractor',
    icon: 'grid-outline',
    color: Colors.textSecondary,
    types: [
      'RCC Mason',
      'RCC Helper',
      'RCC Shuttering Worker',
      'Bar Bender (RCC)',
      'Concrete Mixer (RCC)'
    ]
  },
  {
    id: 'other',
    name: 'Other Works',
    icon: 'ellipsis-horizontal-outline',
    color: Colors.textSecondary,
    types: [
      'Custom Labor Type',
      'Specialized Worker',
      'Temporary Worker',
      'Consultant',
      'Other'
    ]
  }
]));

const getBasicTypesForCategory = (catId: string, types: string[]): string[] => {
  switch (catId) {
    case 'civil':
      return ['Mason (Raj Mistri)', 'Helper / Unskilled Labour'];
    case 'electrical':
      return ['Electrician', 'Electrician Helper'];
    case 'plumbing':
      return ['Plumber', 'Plumber Helper'];
    case 'finishing':
      return ['Painter', 'Polish Worker'];
    case 'hvac':
      return ['AC Technician', 'Duct Fabricator'];
    case 'firefighting':
      return ['Fire Pipe Fitter', 'Sprinkler Technician'];
    case 'external':
      return ['Compound Wall Mason', 'Paver Block Labour'];
    case 'waterproofing':
      return ['Waterproofing Applicator', 'Basement Treatment Labour'];
    case 'management':
      return ['Site Engineer', 'Site Supervisor / Foreman'];
    case 'equipment':
      return ['Excavator / JCB Operator', 'Concrete Mixer Operator'];
    case 'security':
      return ['Security Guard', 'Housekeeping Labour'];
    case 'rcc':
      return ['RCC Mason', 'RCC Helper'];
    case 'other':
      return ['Custom Labor Type', 'Other'];
    default:
      const filtered = types.filter(t => !t.toLowerCase().includes('engineer') && !t.toLowerCase().includes('supervisor'));
      if (filtered.length >= 2) {
        return [filtered[0], filtered[1]];
      }
      return types.slice(0, 2);
  }
};

const LaborFormModal: React.FC<LaborFormModalProps> = ({
  visible,
  onClose,
  onSubmit,
  miniSections = [],
  contractorId,
  contractorType,
  contractorContracts,
  projectId,
}) => {
  const allowedCategories = React.useMemo(() => {
    if (contractorContracts && contractorContracts.length > 0) {
      // Filter out completed contracts - only show active contracts
      const activeContracts = contractorContracts.filter((c: any) => c.status !== 'completed');
      const allowedNames = activeContracts.map((c: any) => c.contractType.toLowerCase());
      
      // Find matching categories for predefined contract types
      const matchingCategories = laborCategories.filter(cat => allowedNames.includes(cat.name.toLowerCase()));
      
      // Check if there are any custom contract types (not in predefined categories)
      const hasCustomContractTypes = activeContracts.some((c: any) => {
        const contractType = c.contractType.toLowerCase();
        return !laborCategories.some(cat => cat.name.toLowerCase() === contractType);
      });
      
      // If there are custom contract types, include "Other Works" category
      if (hasCustomContractTypes) {
        const otherWorksCategory = laborCategories.find(cat => cat.id === 'other');
        if (otherWorksCategory && !matchingCategories.some(cat => cat.id === 'other')) {
          matchingCategories.push(otherWorksCategory);
        }
      }
      
      return matchingCategories;
    }
    return laborCategories;
  }, [contractorContracts]);

  // Get screen dimensions and calculate safe bottom padding
  const { height: screenHeight } = Dimensions.get('window');
  const safeBottomPadding = Platform.OS === 'ios' ? 34 : 20; // iOS has home indicator, Android has navigation bar

  const { user } = useAuth();
  // Active partners on THIS project get full admin labor controls; non-partner
  // staff keep regular contractor/staff category scoping.
  const projectPartnership = useProjectPartnership(projectId);
  const partnershipInfo = contractorId ? { activePartnership: null, myPartnerId: null, defaultPaidBy: null, summary: null } : projectPartnership;
  const isStaffLogin = !!user?.role && !projectPartnership.myPartner;

  // Who paid this labor, on projects with a partnership. A contractor's labor is
  // paid through their contract, so it's never asked for them.
  // The state holds an explicit choice; until one is made, the recorder is assumed.
  const [paidByChoice, setPaidBy] = useState<PaidBy | null>(null);
  const [paidByError, setPaidByError] = useState('');
  const paidBy = paidByChoice ?? partnershipInfo.defaultPaidBy;

  const [selectedCategory, setSelectedCategory] = useState<string>('');
  // A contractor with works logs attendance only: no cost is asked, the money comes from work bills
  const countOnly = isCountOnly(laborCategories.find(cat => cat.id === selectedCategory)?.name ?? '', contractorContracts ?? []);
  // Labor is entered as two tiers per work area: skilled (main worker) + unskilled (helper).
  const [skilledCount, setSkilledCount] = useState<string>('');
  const [skilledCost, setSkilledCost] = useState<string>('');
  const [unskilledCount, setUnskilledCount] = useState<string>('');
  const [unskilledCost, setUnskilledCost] = useState<string>('');
  const [description, setDescription] = useState<string>('');
  const [selectedMiniSection, setSelectedMiniSection] = useState<string>('');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [laborEntries, setLaborEntries] = useState<any[]>([]);
  const [showAddForm, setShowAddForm] = useState<boolean>(false);
  const [editingEntry, setEditingEntry] = useState<any | null>(null);
  const laborEntriesRef = useRef<any[]>([]);

  // State for showing advanced options
  const [showAdvancedOptions, setShowAdvancedOptions] = useState<boolean>(false);

  // Animation values for swipe to submit
  const swipeAnimation = useRef(new Animated.Value(0)).current;
  const [isSwipeComplete, setIsSwipeComplete] = useState(false);
  const [swipeProgress, setSwipeProgress] = useState(0);
  const [progressText, setProgressText] = useState('Swipe to Submit All');
  const pulseAnim = useRef(new Animated.Value(0)).current;
  const shimmerAnim = useRef(new Animated.Value(0)).current;

  // If contractorType is passed, find and set the category (only if there are not multiple contracts)
  useEffect(() => {
    // Filter out completed contracts when checking for multiple contracts
    const activeContracts = contractorContracts ? contractorContracts.filter((c: any) => c.status !== 'completed') : [];
    const hasMultipleContracts = activeContracts && activeContracts.length > 1;
    if (visible && contractorType && !hasMultipleContracts) {
      const matchingCat = laborCategories.find(
        cat => cat.name.toLowerCase() === contractorType.toLowerCase()
      );
      if (matchingCat) {
        setSelectedCategory(matchingCat.id);
        setShowAdvancedOptions(false);
        // Show types section with animation
        typesSectionOpacity.setValue(1);
        typesSectionHeight.setValue(1);
      }
    }
  }, [visible, contractorType, contractorContracts]);

  // If contractorContracts has active contracts, handle auto-selection and advanced options
  useEffect(() => {
    if (visible && contractorContracts && contractorContracts.length > 0) {
      // Filter out completed contracts - only consider active contracts
      const activeContracts = contractorContracts.filter((c: any) => c.status !== 'completed');
      
      if (activeContracts.length === 1) {
        const firstContractType = activeContracts[0].contractType;
        const matchingCat = laborCategories.find(
          cat => cat.name.toLowerCase() === firstContractType.toLowerCase()
        );
        if (matchingCat) {
          setSelectedCategory(matchingCat.id);
          setShowAdvancedOptions(false);
          typesSectionOpacity.setValue(1);
          typesSectionHeight.setValue(1);
        }
      } else if (activeContracts.length > 1) {
        setSelectedCategory('');
        setShowAdvancedOptions(false);
      }
    }
  }, [visible, contractorContracts]);

  // Calculate max swipe distance based on screen width
  const BUTTON_SIZE = 54;
  const TRACK_HORIZONTAL_PADDING = 40; // 20px padding on each side
  const BUTTON_INSET = 5;
  const maxSwipeDistance = Dimensions.get('window').width - TRACK_HORIZONTAL_PADDING - BUTTON_SIZE - (BUTTON_INSET * 2);

  // Animation values
  const scrollViewRef = useRef<ScrollView>(null);

  // Animation values for types section
  const typesSectionOpacity = useRef(new Animated.Value(0)).current;
  const typesSectionHeight = useRef(new Animated.Value(0)).current;

  // Start pulse animation when swipe area is visible
  useEffect(() => {
    if (laborEntries.length > 0 && !showAddForm) {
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
  }, [laborEntries.length, showAddForm]);

  // Swipe gesture handlers
  const handleSwipeStart = () => {
    // Reset swipe state
    setIsSwipeComplete(false);
    setSwipeProgress(0);
    setProgressText('Swipe to Submit All');
    // Light haptic feedback on start
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
  };

  const handleSwipeMove = (gestureState: any) => {
    const { dx } = gestureState;
    const progress = Math.max(0, Math.min(dx / maxSwipeDistance, 1));

    setSwipeProgress(progress);
    swipeAnimation.setValue(progress);

    // Update progress text based on swipe progress
    if (progress < 0.3) {
      setProgressText('Swipe to Submit All');
    } else if (progress < 0.6) {
      setProgressText('Keep Swiping...');
      // Medium haptic feedback at 30% progress
      if (progress >= 0.3 && swipeProgress < 0.3) {
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
      }
    } else if (progress < 0.7) {
      setProgressText('Almost There!');
    } else {
      setProgressText('Release to Submit!');
      // Success haptic feedback at 70% progress
      if (progress >= 0.7 && !isSwipeComplete) {
        setIsSwipeComplete(true);
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      }
    }
  };

  const handleSwipeEnd = (gestureState: any) => {
    const { dx } = gestureState;
    const progress = dx / maxSwipeDistance;

    console.log('Swipe ended, progress:', progress, 'laborEntries.length:', laborEntries.length);

    if (progress >= 0.7) {
      // Success haptic feedback on completion
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);

      // Complete the swipe — snap to end
      Animated.spring(swipeAnimation, {
        toValue: 1,
        speed: 20,
        bounciness: 2,
        useNativeDriver: false,
      }).start(() => {
        console.log('Animation completed, calling handleFinalSubmit');
        handleFinalSubmit();
      });
    } else {
      // Light haptic feedback on reset
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);

      // Animate back to start with spring physics
      Animated.spring(swipeAnimation, {
        toValue: 0,
        speed: 12,
        bounciness: 8,
        useNativeDriver: false,
      }).start();
      setIsSwipeComplete(false);
      setSwipeProgress(0);
      setProgressText('Swipe to Submit All');
    }
  };

  // Pan responder for swipe gesture
  const panResponder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: (_, gestureState) => {
        return Math.abs(gestureState.dx) > Math.abs(gestureState.dy * 2);
      },
      onPanResponderGrant: handleSwipeStart,
      onPanResponderMove: (_, gestureState) => handleSwipeMove(gestureState),
      onPanResponderRelease: (_, gestureState) => handleSwipeEnd(gestureState),
    })
  ).current;

  const resetForm = () => {
    setSelectedCategory('');
    setSkilledCount('');
    setSkilledCost('');
    setUnskilledCount('');
    setUnskilledCost('');
    setDescription('');
    setSelectedMiniSection('');
    setSearchQuery('');
    setLaborEntries([]);
    laborEntriesRef.current = []; // Reset ref too
    setShowAddForm(false);
    setEditingEntry(null);
    setPaidBy(null);
    setPaidByError('');
    setIsSwipeComplete(false);
    setSwipeProgress(0);
    setProgressText('Swipe to Submit All');
    swipeAnimation.setValue(0);
    setShowAdvancedOptions(false); // Reset advanced options

    // Reset types section animations
    typesSectionOpacity.setValue(0);
    typesSectionHeight.setValue(0);
  };

  const handleCategorySelect = (category: LaborCategory) => {
    setSelectedCategory(category.id);
    setShowAdvancedOptions(false);

    // Show types section with animation
    const showTypesAnimations = [
      Animated.timing(typesSectionOpacity, {
        toValue: 1,
        duration: 400,
        useNativeDriver: false,
      }),
      Animated.timing(typesSectionHeight, {
        toValue: 1,
        duration: 400,
        useNativeDriver: false,
      })
    ];

    Animated.parallel(showTypesAnimations).start(() => {
      // Auto scroll to types section
      setTimeout(() => {
        scrollViewRef.current?.scrollTo({ y: 200, animated: true });
      }, 100);
    });
  };

  const handleMiniSectionSelect = (sectionId: string) => {
    setSelectedMiniSection(sectionId);
    // Auto scroll to labor details form
    setTimeout(() => {
      scrollViewRef.current?.scrollToEnd({ animated: true });
    }, 100);
  };

  const resetCurrentEntry = () => {
    setSelectedCategory('');
    setSkilledCount('');
    setSkilledCost('');
    setUnskilledCount('');
    setUnskilledCost('');
    setDescription('');
    setSelectedMiniSection('');
    setSearchQuery('');
    setEditingEntry(null);
    setShowAdvancedOptions(false); // Reset advanced options

    // Reset types section animations
    typesSectionOpacity.setValue(0);
    typesSectionHeight.setValue(0);

    // Scroll back to top
    scrollViewRef.current?.scrollTo({ y: 0, animated: true });
  };

  // Resolve the skilled (main worker) + unskilled (helper) type names for a category.
  const getSkillTypes = (categoryId: string) => {
    const catData = laborCategories.find(cat => cat.id === categoryId);
    const basics = getBasicTypesForCategory(categoryId, catData?.types || []);
    return {
      catData,
      skilledType: basics[0] || 'Multitask Labor',
      unskilledType: basics[1] || basics[0] || 'Helper / Unskilled Labour',
    };
  };

  const handleAddLabor = () => {
    if (!selectedCategory) {
      Alert.alert('Error', 'Please select a category');
      return;
    }
    if (!selectedMiniSection) {
      Alert.alert('Error', 'Please select a work area');
      return;
    }

    const num = (v: string) => (v.trim() === '' ? NaN : Number(v));
    const sc = num(skilledCount);
    const scost = countOnly ? 0 : num(skilledCost);
    const uc = num(unskilledCount);
    const ucost = countOnly ? 0 : num(unskilledCost);

    const hasSkilled = skilledCount.trim() !== '' || (!countOnly && skilledCost.trim() !== '');
    const hasUnskilled = unskilledCount.trim() !== '' || (!countOnly && unskilledCost.trim() !== '');

    if (!hasSkilled && !hasUnskilled) {
      Alert.alert('Error', 'Enter skilled and/or unskilled labor details');
      return;
    }
    if (hasSkilled && (isNaN(sc) || sc <= 0 || (!countOnly && (isNaN(scost) || scost <= 0)))) {
      Alert.alert('Error', countOnly ? 'Enter a valid number of skilled laborers' : 'Enter a valid number and cost for skilled labor (main worker)');
      return;
    }
    if (hasUnskilled && (isNaN(uc) || uc <= 0 || (!countOnly && (isNaN(ucost) || ucost <= 0)))) {
      Alert.alert('Error', countOnly ? 'Enter a valid number of unskilled laborers' : 'Enter a valid number and cost for unskilled labor (helper)');
      return;
    }

    const { catData, skilledType, unskilledType } = getSkillTypes(selectedCategory);
    const miniSectionName =
      selectedMiniSection === 'no-mini-section'
        ? 'General Building Labor'
        : (miniSections.find(s => s._id === selectedMiniSection)?.name || '');

    const newEntries: any[] = [];
    if (hasSkilled) {
      newEntries.push({
        type: skilledType,
        category: catData?.name || '',
        skillLevel: 'skilled',
        count: sc,
        perLaborCost: scost,
        totalCost: sc * scost,
        miniSectionId: selectedMiniSection,
        miniSectionName,
        icon: catData?.icon || 'people',
        color: Colors.successText,
        description: description || '',
      });
    }
    if (hasUnskilled) {
      newEntries.push({
        type: unskilledType,
        category: catData?.name || '',
        skillLevel: 'unskilled',
        count: uc,
        perLaborCost: ucost,
        totalCost: uc * ucost,
        miniSectionId: selectedMiniSection,
        miniSectionName,
        icon: catData?.icon || 'people',
        color: Colors.textSecondary,
        description: description || '',
      });
    }

    setLaborEntries(prev => {
      const updated = [...prev, ...newEntries];
      laborEntriesRef.current = updated; // Keep ref in sync
      return updated;
    });

    resetCurrentEntry();
    setShowAddForm(false);
    scrollViewRef.current?.scrollTo({ y: 0, animated: true });
  };

  const handleClose = () => {
    resetForm();
    onClose();
  };

  const goBackToCategories = () => {
    // Filter out completed contracts when checking for multiple contracts
    const activeContracts = contractorContracts ? contractorContracts.filter((c: any) => c.status !== 'completed') : [];
    const hasMultipleContracts = activeContracts && activeContracts.length > 1;
    if (contractorType && !hasMultipleContracts) {
      setShowAdvancedOptions(false);
      return;
    }
    if (isStaffLogin && (!activeContracts || activeContracts.length <= 1)) return; // Prevent clearing for regular staff unless they have multiple active contracts
    setSelectedCategory('');
    setSkilledCount('');
    setSkilledCost('');
    setUnskilledCount('');
    setUnskilledCost('');
    setSelectedMiniSection('');
    setSearchQuery('');

    // Hide types section
    Animated.parallel([
      Animated.timing(typesSectionOpacity, {
        toValue: 0,
        duration: 300,
        useNativeDriver: false,
      }),
      Animated.timing(typesSectionHeight, {
        toValue: 0,
        duration: 300,
        useNativeDriver: false,
      })
    ]).start();

    // Scroll back to top
    scrollViewRef.current?.scrollTo({ y: 0, animated: true });
  };

  const goBackToMiniSections = () => {
    setSelectedMiniSection('');
    // Scroll to mini-sections
    setTimeout(() => {
      scrollViewRef.current?.scrollToEnd({ animated: true });
    }, 100);
  };

  const handleFinalSubmit = () => {
    const currentEntries = laborEntriesRef.current; // Use ref instead of state
    console.log('handleFinalSubmit called, currentEntries.length:', currentEntries.length);
    console.log('currentEntries:', currentEntries);
    console.log('laborEntries state:', laborEntries.length); // Compare with state

    if (currentEntries.length === 0) {
      Alert.alert('Error', 'Please add at least one labor entry');
      return;
    }

    if (partnershipInfo.activePartnership && !paidBy) {
      setPaidByError('Choose who paid for this labour.');
      Alert.alert('Who Paid?', 'Choose who paid for this labour so it counts toward the right partner.');
      // The swipe already snapped to the end; put it back so it can be tried again
      swipeAnimation.setValue(0);
      setIsSwipeComplete(false);
      return;
    }

    // Submit all entries as one group
    const message = `Labor added successfully`;
    onSubmit(currentEntries, message, undefined, partnershipInfo.activePartnership ? paidBy : undefined);

    resetForm();
    onClose();
  };

  const removeLaborEntry = (index: number) => {
    setLaborEntries(prev => {
      const newEntries = prev.filter((_, i) => i !== index);
      laborEntriesRef.current = newEntries; // Keep ref in sync
      return newEntries;
    });
  };

  const confirmRemoveLaborEntry = (index: number, laborType: string) => {
    Alert.alert(
      'Delete Labor Entry',
      `Are you sure you want to delete this ${laborType} entry? This action cannot be undone.`,
      [
        {
          text: 'Cancel',
          style: 'cancel',
        },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: () => removeLaborEntry(index),
        },
      ]
    );
  };

  const editLaborEntry = (index: number) => {
    const entry = laborEntries[index];

    // Set editing entry for display
    setEditingEntry(entry);

    // Set form values to the entry being edited
    const categoryData = laborCategories.find(cat => cat.name === entry.category);
    if (categoryData) {
      setSelectedCategory(categoryData.id);
    }
    setSelectedMiniSection(entry.miniSectionId);
    setDescription(entry.description || '');
    // Load the entry into its matching tier (skilled/unskilled)
    if (entry.skillLevel === 'unskilled') {
      setUnskilledCount(entry.count.toString());
      setUnskilledCost(entry.perLaborCost.toString());
      setSkilledCount('');
      setSkilledCost('');
    } else {
      setSkilledCount(entry.count.toString());
      setSkilledCost(entry.perLaborCost.toString());
      setUnskilledCount('');
      setUnskilledCost('');
    }

    // Remove the entry being edited
    removeLaborEntry(index);

    // Show the add form
    setShowAddForm(true);

    // Show the form sections
    typesSectionOpacity.setValue(1);
    typesSectionHeight.setValue(1);

    // Scroll to the form
    setTimeout(() => {
      scrollViewRef.current?.scrollToEnd({ animated: true });
    }, 100);
  };

  const selectedCategoryData = laborCategories.find(cat => cat.id === selectedCategory);

  return (
    <Modal visible={visible} animationType="slide" transparent>
      <View style={styles.modalOverlay}>
        <View style={styles.modalContent}>
          {/* Header */}
          <View style={styles.modalHeader}>
            <View style={styles.headerLeft}>
              {selectedCategory && (!isStaffLogin || contractorType || (contractorContracts && contractorContracts.filter((c: any) => c.status !== 'completed').length > 1)) && (
                <TouchableOpacity
                  onPress={goBackToCategories}
                  style={styles.backButton}
                >
                  <Ionicons name="arrow-back" size={24} color={Colors.textPrimary} />
                </TouchableOpacity>
              )}
              <Text style={styles.modalTitle}>Enter Labor Details</Text>
            </View>
            <TouchableOpacity onPress={handleClose}>
              <Ionicons name="close" size={24} color={Colors.textPrimary} />
            </TouchableOpacity>
          </View>

          <ScrollView
            ref={scrollViewRef}
            style={styles.scrollContent}
            showsVerticalScrollIndicator={false}
            contentContainerStyle={[
              styles.scrollContentContainer,
              { paddingBottom: safeBottomPadding + 100 } // Add safe area + extra padding for buttons
            ]}
          >
            {/* Compact Labor Entries Summary - Shown at Top */}
            {laborEntries.length > 0 && (
              <View style={[styles.sectionContainer, styles.firstSectionContainer]}>
                <Text style={styles.sectionTitle}>Added Labor Entries ({laborEntries.length})</Text>

                <View style={styles.compactLaborEntriesList}>
                  {laborEntries.map((entry, index) => (
                    <View key={index} style={styles.compactLaborEntryCard}>
                      <View style={styles.compactLaborEntryHeader}>
                        <View style={styles.compactLaborEntryLeft}>
                          <View style={[styles.compactLaborIcon, { backgroundColor: `${entry.color || Colors.primaryText}20` }]}>
                            <Ionicons name={entry.icon || 'people'} size={18} color={entry.color || Colors.primaryText} />
                          </View>
                          <View style={styles.compactLaborInfo}>
                            <Text style={styles.compactLaborType}>{entry.type}</Text>
                            <Text style={styles.compactLaborCategory}>{entry.category}</Text>
                            <View style={styles.compactAreaInfo}>
                              <Ionicons name="location" size={12} color={Colors.primaryText} />
                              <Text style={styles.compactAreaText}>{rawText(entry.miniSectionName)}</Text>
                            </View>
                          </View>
                        </View>
                        <View style={styles.compactCardActions}>
                          <TouchableOpacity
                            style={styles.compactEditButton}
                            onPress={() => editLaborEntry(index)}
                            activeOpacity={0.7}
                          >
                            <Ionicons name="pencil" size={14} color={Colors.primaryText} />
                          </TouchableOpacity>
                          <TouchableOpacity
                            style={styles.compactRemoveButton}
                            onPress={() => confirmRemoveLaborEntry(index, entry.type)}
                            activeOpacity={0.7}
                          >
                            <Ionicons name="trash" size={14} color={Colors.errorText} />
                          </TouchableOpacity>
                        </View>
                      </View>

                      <View style={styles.compactLaborMetrics}>
                        <View style={styles.compactMetricItem}>
                          <Ionicons name="people" size={14} color={Colors.textSecondary} />
                          <Text style={styles.compactMetricValue}>{entry.count}</Text>
                        </View>
                        {entry.totalCost > 0 && (
                          <>
                            <View style={styles.compactMetricDivider} />
                            <View style={styles.compactMetricItem}>
                              <Ionicons name="cash" size={14} color={Colors.textSecondary} />
                              <Text style={styles.compactMetricValue}>₹{entry.perLaborCost.toLocaleString()}</Text>
                            </View>
                            <View style={styles.compactMetricDivider} />
                            <View style={styles.compactTotalMetric}>
                              <Text style={styles.compactTotalLabel}>Total:</Text>
                              <Text style={styles.compactTotalValue}>₹{entry.totalCost.toLocaleString()}</Text>
                            </View>
                          </>
                        )}
                      </View>

                      {entry.description ? (
                        <View style={styles.compactDescriptionContainer}>
                          <Ionicons name="document-text-outline" size={14} color={Colors.textSecondary} style={{ marginRight: 4 }} />
                          <Text style={styles.compactDescriptionText} numberOfLines={2}>{entry.description}</Text>
                        </View>
                      ) : null}
                    </View>
                  ))}
                </View>
              </View>
            )}

            {/* Add Labor Button - Only show when there are existing entries */}
            {laborEntries.length > 0 && !showAddForm && (
              <View style={styles.addLaborButtonContainer}>
                <TouchableOpacity
                  style={styles.addLaborButton}
                  onPress={() => {
                    setShowAddForm(true);
                    // Calculate scroll position based on number of labor entries
                    // 150px per labor entry
                    const scrollY = laborEntries.length * 150;
                    setTimeout(() => {
                      scrollViewRef.current?.scrollTo({ y: scrollY, animated: true });
                    }, 100);
                  }}
                  activeOpacity={0.7}
                >
                  <View style={styles.addLaborButtonContent}>
                    <Ionicons name="add-circle" size={20} color={Colors.successText} />
                    <Text style={styles.addLaborButtonText}>Add Labor Entry</Text>
                  </View>
                </TouchableOpacity>
              </View>
            )}

            {/* Who paid — partnership projects only, once entries are ready to submit */}
            {laborEntries.length > 0 && !showAddForm && (
              <PaidByPicker
                partnership={partnershipInfo.activePartnership}
                value={paidBy}
                onChange={(value) => {
                  setPaidBy(value);
                  setPaidByError('');
                }}
                myPartnerId={partnershipInfo.myPartnerId}
                poolBalance={partnershipInfo.summary?.pool.balance}
                error={paidByError}
                style={{ marginHorizontal: 4, marginBottom: 20 }}
              />
            )}

            {/* Labor Adding Form - Show by default when no entries, or when showAddForm is true */}
            {(laborEntries.length === 0 || showAddForm) && (
              <>
                {/* Editing Entry Banner - Show when editing */}
                {editingEntry && (
                  <View style={styles.editingBannerContainer}>
                    <View style={styles.editingBanner}>
                      <View style={styles.editingBannerHeader}>
                        <View style={styles.editingBannerLeft}>
                          <View style={[styles.editingBannerIcon, { backgroundColor: `${editingEntry.color || Colors.primaryText}20` }]}>
                            <Ionicons name="pencil" size={16} color={editingEntry.color || Colors.primaryText} />
                          </View>
                          <View style={styles.editingBannerInfo}>
                            <Text style={styles.editingBannerTitle}>Editing Labor Entry</Text>
                            <Text style={styles.editingBannerSubtitle}>
                              {editingEntry.type} • {rawText(editingEntry.miniSectionName)}
                            </Text>
                          </View>
                        </View>
                        <TouchableOpacity
                          style={styles.editingBannerClose}
                          onPress={() => {
                            // Restore the entry back to the list
                            setLaborEntries(prev => {
                              const newEntries = [...prev, editingEntry];
                              laborEntriesRef.current = newEntries;
                              return newEntries;
                            });
                            resetCurrentEntry();
                            setShowAddForm(false);
                          }}
                          activeOpacity={0.7}
                        >
                          <Ionicons name="close" size={18} color={Colors.textSecondary} />
                        </TouchableOpacity>
                      </View>

                      <View style={styles.editingBannerDetails}>
                        <View style={styles.editingBannerMetric}>
                          <Ionicons name="people" size={14} color={Colors.textSecondary} />
                          <Text style={styles.editingBannerMetricText}>{editingEntry.count} laborers</Text>
                        </View>
                        {editingEntry.totalCost > 0 && (
                          <>
                            <View style={styles.editingBannerDivider} />
                            <View style={styles.editingBannerMetric}>
                              <Ionicons name="cash" size={14} color={Colors.textSecondary} />
                              <Text style={styles.editingBannerMetricText}>₹{editingEntry.perLaborCost.toLocaleString()}/each</Text>
                            </View>
                            <View style={styles.editingBannerDivider} />
                            <View style={styles.editingBannerMetric}>
                              <Text style={styles.editingBannerTotalLabel}>Total:</Text>
                              <Text style={styles.editingBannerTotalValue}>₹{editingEntry.totalCost.toLocaleString()}</Text>
                            </View>
                          </>
                        )}
                      </View>
                    </View>
                  </View>
                )}

                {/* Step 1: Category Selection */}
                <View style={[styles.sectionContainer, styles.firstSectionContainer]}>
                  {!selectedCategory ? (
                    <>
                      <View style={styles.searchContainer}>
                        <View style={styles.searchInputWrapper}>
                          <Ionicons name="search" size={20} color={Colors.textTertiary} />
                          <TextInput
                            style={styles.searchInput}
                            value={searchQuery}
                            onChangeText={setSearchQuery}
                            placeholder="Search labor categories..."
                            placeholderTextColor={Colors.textTertiary}
                            returnKeyType="search"
                          />
                          {searchQuery.length > 0 && (
                            <TouchableOpacity onPress={() => setSearchQuery('')}>
                              <Ionicons name="close-circle" size={20} color={Colors.textTertiary} />
                            </TouchableOpacity>
                          )}
                        </View>
                      </View>
                    </>
                  ) : (
                    <View style={styles.sectionHeader}>
                      <Text style={styles.sectionTitle}>Selected Category</Text>
                      {(!isStaffLogin || (contractorContracts && contractorContracts.filter((c: any) => c.status !== 'completed').length > 1)) && (
                        <TouchableOpacity
                          style={styles.undoButton}
                          onPress={goBackToCategories}
                          activeOpacity={0.7}
                        >
                          <Ionicons name="arrow-undo-outline" size={16} color={Colors.orangeText} />
                          <Text style={styles.undoButtonText}>Undo</Text>
                        </TouchableOpacity>
                      )}
                    </View>
                  )}

                  <View style={styles.categoriesContainer}>
                    {!selectedCategory && (() => {
                      const filteredCategories = allowedCategories.filter(category =>
                        category.name.toLowerCase().includes(searchQuery.toLowerCase())
                      );

                      return filteredCategories.map((category) => (
                        <TouchableOpacity
                          key={category.id}
                          style={styles.categoryCard}
                          onPress={() => handleCategorySelect(category)}
                          activeOpacity={0.7}
                        >
                          <View style={[styles.categoryIcon, { backgroundColor: category.color + '20' }]}>
                            <Ionicons name={category.icon} size={24} color={category.color} />
                          </View>
                          <View style={styles.categoryInfo}>
                            <Text style={styles.categoryName}>{category.name}</Text>
                          </View>
                        </TouchableOpacity>
                      ));
                    })()}

                    {selectedCategory && (() => {
                      const category = laborCategories.find(cat => cat.id === selectedCategory);
                      return category ? (
                        <View style={styles.selectedCategoryWrapper}>
                          <View style={styles.selectedCategoryContainer}>
                            <View style={[styles.categoryCard, styles.categoryCardSelected]}>
                              <View style={[styles.categoryIcon, { backgroundColor: category.color + '20' }]}>
                                <Ionicons name={category.icon} size={24} color={category.color} />
                              </View>
                              <View style={styles.categoryInfo}>
                                <Text style={[styles.categoryName, styles.categoryNameSelected]}>
                                  {category.name}
                                </Text>
                              </View>
                            </View>
                          </View>
                        </View>
                      ) : null;
                    })()}
                  </View>
                </View>

                {/* Step 2: Mini-Section (Work Area) Selection */}
                {selectedCategory && (
                  <View style={styles.sectionContainer}>
                    <View style={styles.sectionHeader}>
                      <Text style={styles.sectionTitle}>Select Work Area</Text>
                      {selectedMiniSection && (
                        <TouchableOpacity
                          style={styles.undoButton}
                          onPress={goBackToMiniSections}
                          activeOpacity={0.7}
                        >
                          <Ionicons name="arrow-undo-outline" size={16} color={Colors.orangeText} />
                          <Text style={styles.undoButtonText}>Undo</Text>
                        </TouchableOpacity>
                      )}
                    </View>

                    {/* Mini-Section Selection */}
                    <View style={styles.miniSectionFieldContainer}>
                      <View style={styles.labelWithHelper}>
                        <Text style={styles.miniSectionLabel}>
                          Where is this labor being used? <Text style={styles.required}>*</Text>
                        </Text>
                        <Text style={styles.labelHelper}>Select the specific work area or choose general labor</Text>
                      </View>

                      {!selectedMiniSection && (
                        <View style={styles.workAreaContainer}>
                          {/* No Mini-Section Option */}
                          <TouchableOpacity
                            style={styles.noMiniSectionCard}
                            onPress={() => handleMiniSectionSelect('no-mini-section')}
                            activeOpacity={0.7}
                          >
                            <View style={styles.noMiniSectionContent}>
                              <View style={styles.noMiniSectionIconContainer}>
                                <View style={styles.noMiniSectionIconBadge}>
                                  <Ionicons name="business-outline" size={24} color={Colors.purpleText} />
                                </View>
                                <View style={styles.noMiniSectionIconOverlay}>
                                  <Ionicons name="globe-outline" size={16} color={Colors.purpleText} />
                                </View>
                              </View>
                              <View style={styles.noMiniSectionInfo}>
                                <Text style={styles.noMiniSectionTitle}>General Building Labor</Text>
                                <Text style={styles.noMiniSectionSubtitle}>
                                  For labor that works across the entire building
                                </Text>
                                <View style={styles.noMiniSectionBadge}>
                                  <Ionicons name="checkmark-circle" size={14} color={Colors.purpleText} />
                                  <Text style={styles.noMiniSectionBadgeText}>No specific area</Text>
                                </View>
                              </View>
                              <View style={styles.noMiniSectionArrow}>
                                <Ionicons name="chevron-forward" size={20} color={Colors.purpleText} />
                              </View>
                            </View>
                          </TouchableOpacity>

                          {/* Mini-Sections List */}
                          {miniSections.length > 0 && (
                            <View style={styles.miniSectionsGroup}>
                              <View style={styles.miniSectionsHeader}>
                                <View style={styles.miniSectionsHeaderLine} />
                                <Text style={styles.miniSectionsHeaderText}>Specific Work Areas</Text>
                                <View style={styles.miniSectionsHeaderLine} />
                              </View>

                              <View style={styles.miniSectionsList}>
                                {miniSections.map((section: any, index: number) => (
                                  <TouchableOpacity
                                    key={section._id}
                                    style={[
                                      styles.miniSectionCard,
                                      index === miniSections.length - 1 && styles.miniSectionCardLast
                                    ]}
                                    onPress={() => handleMiniSectionSelect(section._id)}
                                    activeOpacity={0.7}
                                  >
                                    <View style={styles.miniSectionCardContent}>
                                      <View style={styles.miniSectionIconBadge}>
                                        <Ionicons name="layers-outline" size={20} color={Colors.primaryText} />
                                      </View>
                                      <View style={styles.miniSectionInfo}>
                                        <Text style={styles.miniSectionName}>{rawText(section.name)}</Text>
                                        <Text style={styles.miniSectionDescription}>Specific area work</Text>
                                      </View>
                                      <View style={styles.miniSectionArrow}>
                                        <Ionicons name="chevron-forward" size={18} color={Colors.textTertiary} />
                                      </View>
                                    </View>
                                  </TouchableOpacity>
                                ))}
                              </View>
                            </View>
                          )}

                          {miniSections.length === 0 && (
                            <View style={styles.noSectionsInfo}>
                              <View style={styles.noSectionsIconContainer}>
                                <Ionicons name="information-circle-outline" size={24} color={Colors.textSecondary} />
                              </View>
                              <Text style={styles.noSectionsInfoText}>
                                No specific work areas available. You can still add general building labor above.
                              </Text>
                            </View>
                          )}
                        </View>
                      )}

                      {selectedMiniSection && (() => {
                        if (selectedMiniSection === 'no-mini-section') {
                          return (
                            <View style={styles.selectedWorkAreaWrapper}>
                              <View style={styles.selectedNoMiniSectionContainer}>
                                <View style={styles.selectedNoMiniSectionCard}>
                                  <View style={styles.selectedNoMiniSectionContent}>
                                    <View style={styles.selectedNoMiniSectionIconContainer}>
                                      <View style={styles.selectedNoMiniSectionIconBadge}>
                                        <Ionicons name="business" size={24} color={Colors.purpleText} />
                                      </View>
                                      <View style={styles.selectedNoMiniSectionIconOverlay}>
                                        <Ionicons name="globe" size={16} color={Colors.purpleText} />
                                      </View>
                                    </View>
                                    <View style={styles.selectedNoMiniSectionInfo}>
                                      <Text style={styles.selectedNoMiniSectionTitle}>General Building Labor</Text>
                                      <Text style={styles.selectedNoMiniSectionSubtitle}>
                                        Works across the entire building
                                      </Text>
                                    </View>
                                    <Ionicons name="checkmark-circle" size={24} color={Colors.purpleText} />
                                  </View>
                                </View>
                              </View>
                            </View>
                          );
                        } else {
                          const section = miniSections.find(s => s._id === selectedMiniSection);
                          return section ? (
                            <View style={styles.selectedWorkAreaWrapper}>
                              <View style={styles.selectedMiniSectionContainer}>
                                <View style={styles.selectedMiniSectionCard}>
                                  <View style={styles.selectedMiniSectionContent}>
                                    <View style={styles.selectedMiniSectionIconBadge}>
                                      <Ionicons name="layers" size={20} color={Colors.primaryText} />
                                    </View>
                                    <View style={styles.selectedMiniSectionInfo}>
                                      <Text style={styles.selectedMiniSectionTitle}>{rawText(section.name)}</Text>
                                      <Text style={styles.selectedMiniSectionSubtitle}>Specific work area</Text>
                                    </View>
                                    <Ionicons name="checkmark-circle" size={22} color={Colors.primaryText} />
                                  </View>
                                </View>
                              </View>
                            </View>
                          ) : null;
                        }
                      })()}
                    </View>
                  </View>
                )}

                {/* Step 3: Skilled + Unskilled Labor Details */}
                {selectedCategory && selectedMiniSection && (() => {
                  const { skilledType, unskilledType } = getSkillTypes(selectedCategory);
                  return (
                  <View style={styles.sectionContainer}>
                    <Text style={styles.sectionTitle}>Enter Labor Details</Text>

                    {/* Labor Details Card */}
                    <View style={styles.laborDetailsCard}>
                      <View style={styles.laborDetailsHeader}>
                        <Text style={styles.laborDetailsTitle}>Labor Information</Text>
                        <Text style={styles.laborDetailsSubtitle}>
                          Enter skilled (main worker) and unskilled (helper) counts & cost
                        </Text>
                      </View>

                      <View style={styles.laborDetailsSection}>
                        <View style={styles.laborDetailsInputCard}>
                          {/* Category context */}
                          <View style={styles.laborDetailsCardHeader}>
                            <View style={styles.laborSummaryContainer}>
                              <View style={styles.laborSummaryHeader}>
                                <View style={[styles.laborDetailsIconBadge, { backgroundColor: (selectedCategoryData?.color || Colors.primaryText) + '20' }]}>
                                  <Ionicons name={selectedCategoryData?.icon || 'person-outline'} size={24} color={selectedCategoryData?.color || Colors.textSecondary} />
                                </View>
                                <View style={styles.laborDetailsCardInfo}>
                                  <Text style={styles.laborDetailsCardName}>
                                    {selectedCategoryData?.name}
                                  </Text>
                                  <Text style={styles.laborDetailsCardCategory}>
                                    Skilled + Unskilled workers
                                  </Text>
                                </View>
                              </View>
                            </View>
                          </View>

                          {/* Skilled — Main Worker */}
                          <View style={styles.skillTierHeader}>
                            <View style={[styles.skillTierBadge, { backgroundColor: Colors.successLight }]}>
                              <Ionicons name="construct" size={18} color={Colors.successText} />
                            </View>
                            <View style={{ flex: 1 }}>
                              <Text style={styles.skillTierTitle}>Skilled Labor · Main Worker</Text>
                              <Text style={styles.skillTierSub}>{skilledType}</Text>
                            </View>
                          </View>

                          <View style={styles.laborInputSection}>
                            <Text style={styles.laborInputLabel}>Number of skilled laborers:</Text>
                            <View style={styles.laborInputWrapper}>
                              <TextInput
                                style={styles.laborInputLarge}
                                value={skilledCount}
                                onChangeText={setSkilledCount}
                                placeholder="e.g. 2"
                                keyboardType="numeric"
                                returnKeyType="next"
                                placeholderTextColor={Colors.textTertiary}
                              />
                              <Text style={styles.laborUnitLarge}>workers</Text>
                            </View>
                          </View>

                          {!countOnly && (
                            <View style={styles.laborInputSection}>
                              <Text style={styles.laborInputLabel}>Cost per skilled laborer:</Text>
                              <View style={styles.laborInputWrapper}>
                                <Text style={styles.laborCurrencySymbol}>₹</Text>
                                <TextInput
                                  style={styles.laborInputLarge}
                                  value={skilledCost}
                                  onChangeText={setSkilledCost}
                                  placeholder="Enter cost per worker"
                                  keyboardType="numeric"
                                  returnKeyType="next"
                                  placeholderTextColor={Colors.textTertiary}
                                />
                              </View>
                            </View>
                          )}

                          {/* Unskilled — Helper */}
                          <View style={[styles.skillTierHeader, { marginTop: 6 }]}>
                            <View style={[styles.skillTierBadge, { backgroundColor: Colors.fill }]}>
                              <Ionicons name="people" size={18} color={Colors.textSecondary} />
                            </View>
                            <View style={{ flex: 1 }}>
                              <Text style={styles.skillTierTitle}>Unskilled Labor · Helper</Text>
                              <Text style={styles.skillTierSub}>{unskilledType}</Text>
                            </View>
                          </View>

                          <View style={styles.laborInputSection}>
                            <Text style={styles.laborInputLabel}>Number of unskilled laborers:</Text>
                            <View style={styles.laborInputWrapper}>
                              <TextInput
                                style={styles.laborInputLarge}
                                value={unskilledCount}
                                onChangeText={setUnskilledCount}
                                placeholder="e.g. 3"
                                keyboardType="numeric"
                                returnKeyType="next"
                                placeholderTextColor={Colors.textTertiary}
                              />
                              <Text style={styles.laborUnitLarge}>helpers</Text>
                            </View>
                          </View>

                          {!countOnly && (
                            <View style={styles.laborInputSection}>
                              <Text style={styles.laborInputLabel}>Cost per unskilled laborer:</Text>
                              <View style={styles.laborInputWrapper}>
                                <Text style={styles.laborCurrencySymbol}>₹</Text>
                                <TextInput
                                  style={styles.laborInputLarge}
                                  value={unskilledCost}
                                  onChangeText={setUnskilledCost}
                                  placeholder="Enter cost per helper"
                                  keyboardType="numeric"
                                  returnKeyType="next"
                                  placeholderTextColor={Colors.textTertiary}
                                />
                              </View>
                            </View>
                          )}

                          {/* Description */}
                          <View style={styles.laborInputSection}>
                            <Text style={styles.laborInputLabel}>Description of work done:</Text>
                            <View style={[styles.laborInputWrapper, { minHeight: 80, alignItems: 'flex-start', paddingTop: 6 }]}>
                              <TextInput
                                style={[styles.laborInputLarge, { textAlignVertical: 'top', paddingVertical: 4 }]}
                                value={description}
                                onChangeText={setDescription}
                                placeholder="Enter details of work completed..."
                                placeholderTextColor={Colors.textTertiary}
                                multiline={true}
                                numberOfLines={3}
                              />
                            </View>
                          </View>
                        </View>
                      </View>
                    </View>
                  </View>
                  );
                })()}
              </>
            )}

            {/* Cancel Add Form Button - Only show when there are existing entries */}
            {laborEntries.length > 0 && showAddForm && (
              <View style={styles.cancelAddFormContainer}>
                <TouchableOpacity
                  style={styles.cancelAddFormButton}
                  onPress={() => {
                    // If editing, restore the entry back to the list
                    if (editingEntry) {
                      setLaborEntries(prev => {
                        const newEntries = [...prev, editingEntry];
                        laborEntriesRef.current = newEntries;
                        return newEntries;
                      });
                    }
                    resetCurrentEntry();
                    setShowAddForm(false);
                  }}
                  activeOpacity={0.7}
                >
                  <Ionicons name="close" size={16} color={Colors.textSecondary} />
                  <Text style={styles.cancelAddFormText}>
                    {editingEntry ? "Cancel Edit" : "Cancel"}
                  </Text>
                </TouchableOpacity>
              </View>
            )}
          </ScrollView>

          {/* Footer Actions - Show when form is visible and fields are filled */}
          {(laborEntries.length === 0 || showAddForm) && selectedCategory && selectedMiniSection && (
            <View style={[styles.modalActions, { paddingBottom: safeBottomPadding + 8 }]}>
              <TouchableOpacity style={styles.submitButton} onPress={handleAddLabor}>
                <View style={styles.submitButtonContainer}>
                  <Ionicons name={editingEntry ? "checkmark" : "add"} size={20} color={Colors.successText} />
                  <Text style={styles.submitButtonText}>
                    {editingEntry ? "Update Labor" : "Add Labor"}
                  </Text>
                </View>
              </TouchableOpacity>
            </View>
          )}

          {/* Grand Total - Show above submit button when there are entries and form is not shown */}
          {laborEntries.some(entry => entry.totalCost > 0) && !showAddForm && (
            <View style={styles.grandTotalContainer}>
              <View style={styles.grandTotalContent}>
                <Text style={styles.grandTotalLabel}>Grand Total</Text>
                <View style={styles.grandTotalDivider} />
                <Text style={styles.grandTotalValue}>
                  ₹{laborEntries.reduce((sum, entry) => sum + entry.totalCost, 0).toLocaleString()}
                </Text>
              </View>
            </View>
          )}

          {/* Submit - Show when there are entries and form is not shown */}
          {laborEntries.length > 0 && !showAddForm && (
            <View style={[styles.swipeFooter, { paddingBottom: safeBottomPadding + 8 }]}>
              <TouchableOpacity
                style={styles.submitAllButton}
                onPress={handleFinalSubmit}
                activeOpacity={0.85}
              >
                <Ionicons name="checkmark-circle" size={22} color={Colors.onPrimary} />
                <Text style={styles.submitAllText}>
                  Submit All ({laborEntries.length})
                </Text>
              </TouchableOpacity>
            </View>
          )}
        </View>
      </View>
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
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    width: '100%',
    height: '95%',
    elevation: 10,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: -4 },
    shadowOpacity: 0.25,
    shadowRadius: 8,
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingVertical: 16,
    borderBottomWidth: 1,
    borderBottomColor: Colors.border,
  },
  headerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
  },
  backButton: {
    marginRight: 12,
    padding: 4,
  },
  modalTitle: {
    fontSize: 17,
    fontWeight: '600',
    color: Colors.textPrimary,
    lineHeight: 20,
  },
  scrollContent: {
    flex: 1,
    paddingHorizontal: 20,
  },
  scrollContentContainer: {
    paddingBottom: 20,
    flexGrow: 1,
  },
  sectionContainer: {
    marginBottom: 12,
    paddingHorizontal: 0,
  },
  firstSectionContainer: {
    marginTop: 16,
  },
  addLaborButtonContainer: {
    paddingHorizontal: 4,
    marginBottom: 20,
  },
  addLaborButton: {
    backgroundColor: Colors.successLight,
    borderRadius: 10,
    padding: 12,
    borderWidth: 2,
    borderColor: Colors.successBorder,
    borderStyle: 'dashed',
    alignItems: 'center',
    justifyContent: 'center',
  },
  addLaborButtonContent: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  addLaborButtonText: {
    fontSize: 14,
    fontWeight: '600',
    color: Colors.successText,
  },
  // Editing Banner Styles
  editingBannerContainer: {
    marginBottom: 16,
  },
  editingBanner: {
    backgroundColor: Colors.warningBorder,
    borderRadius: 12,
    padding: 16,
    borderWidth: 2,
    borderColor: Colors.warning,
    shadowColor: '#F59E0B',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 4,
    elevation: 3,
  },
  editingBannerHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 12,
  },
  editingBannerLeft: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    flex: 1,
  },
  editingBannerIcon: {
    width: 32,
    height: 32,
    borderRadius: 8,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 12,
  },
  editingBannerInfo: {
    flex: 1,
  },
  editingBannerTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: Colors.orangeText,
    marginBottom: 2,
  },
  editingBannerSubtitle: {
    fontSize: 13,
    color: Colors.warningText,
    fontWeight: '500',
  },
  editingBannerClose: {
    width: 28,
    height: 28,
    borderRadius: 6,
    backgroundColor: Colors.surface,
    borderWidth: 1,
    borderColor: Colors.warning,
    justifyContent: 'center',
    alignItems: 'center',
  },
  editingBannerDetails: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.surface,
    borderRadius: 8,
    padding: 12,
    borderWidth: 1,
    borderColor: Colors.warning,
  },
  editingBannerMetric: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    flex: 1,
  },
  editingBannerMetricText: {
    fontSize: 12,
    color: Colors.textPrimary,
    fontWeight: '600',
  },
  editingBannerDivider: {
    width: 1,
    height: 16,
    backgroundColor: Colors.warning,
    marginHorizontal: 8,
  },
  editingBannerTotalLabel: {
    fontSize: 11,
    color: Colors.textSecondary,
    fontWeight: '500',
  },
  editingBannerTotalValue: {
    fontSize: 12,
    color: Colors.warningText,
    fontWeight: '700',
  },
  cancelAddFormContainer: {
    paddingHorizontal: 4,
    marginTop: 12,
    alignItems: 'center',
  },
  cancelAddFormButton: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.background,
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: Colors.border,
    gap: 6,
  },
  cancelAddFormText: {
    fontSize: 14,
    color: Colors.textSecondary,
    fontWeight: '500',
  },
  grandTotalContainer: {
    paddingHorizontal: 20,
    paddingVertical: 16,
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
  searchContainer: {
    marginBottom: 8,
  },
  searchInputWrapper: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.background,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: Colors.border,
    paddingHorizontal: 16,
    paddingVertical: 12,
    gap: 12,
    minHeight: 48,
  },
  searchInput: {
    flex: 1,
    fontSize: 15,
    color: Colors.textPrimary,
    fontWeight: '400',
    paddingVertical: 0,
  },
  sectionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
    paddingLeft: 0,
  },
  sectionTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: Colors.textPrimary,
    flex: 1,
    lineHeight: 18,
  },
  categoriesContainer: {
    gap: 12,
    minHeight: 100,
  },
  selectedCategoryWrapper: {
    backgroundColor: Colors.warningLight,
    borderRadius: 16,
    padding: 16,
    borderWidth: 1,
    borderColor: Colors.warning,
    shadowColor: '#F97316',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 4,
    elevation: 2,
    marginTop: 8,
  },
  selectedCategoryContainer: {
    gap: 12,
  },
  categoryCardContainer: {
    overflow: 'hidden',
  },
  categoryCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.background,
    borderRadius: 12,
    padding: 16,
    borderWidth: 1,
    borderColor: Colors.border,
    marginBottom: 12,
    minHeight: 80,
  },
  categoryCardSelected: {
    backgroundColor: Colors.primaryLight,
    borderColor: Colors.primary,
    borderWidth: 2,
  },
  undoButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Colors.surface,
    borderRadius: 10,
    paddingVertical: 6,
    paddingHorizontal: 12,
    borderWidth: 1,
    borderColor: Colors.warning,
    gap: 4,
    shadowColor: '#F97316',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.1,
    shadowRadius: 2,
    elevation: 2,
  },
  undoButtonText: {
    fontSize: 12,
    color: Colors.orangeText,
    fontWeight: '600',
  },
  categoryNameSelected: {
    color: Colors.primaryText,
  },
  categoryCountSelected: {
    color: Colors.primaryText,
  },
  categoryIcon: {
    width: 48,
    height: 48,
    borderRadius: 24,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 16,
  },
  categoryInfo: {
    flex: 1,
  },
  categoryName: {
    fontSize: 15,
    fontWeight: '600',
    color: Colors.textPrimary,
    marginBottom: 4,
    lineHeight: 18,
  },
  categoryCount: {
    fontSize: 13,
    color: Colors.textSecondary,
    lineHeight: 16,
  },
  typesContainer: {
    paddingVertical: 16,
  },
  laborTypesContainer: {
    gap: 20,
  },
  // Multitask Labor Card Styles
  multitaskLaborCard: {
    backgroundColor: Colors.background,
    borderRadius: 16,
    padding: 20,
    borderWidth: 2,
    borderColor: Colors.border,
    borderStyle: 'dashed',
    shadowColor: '#7C3AED',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.08,
    shadowRadius: 8,
    elevation: 3,
  },
  multitaskLaborContent: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  multitaskLaborIconContainer: {
    position: 'relative',
    marginRight: 16,
  },
  multitaskLaborIconBadge: {
    width: 56,
    height: 56,
    borderRadius: 16,
    backgroundColor: Colors.fill,
    borderWidth: 2,
    borderColor: Colors.purple,
    justifyContent: 'center',
    alignItems: 'center',
  },
  multitaskLaborIconOverlay: {
    position: 'absolute',
    bottom: -4,
    right: -4,
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: Colors.surface,
    borderWidth: 2,
    borderColor: Colors.purple,
    justifyContent: 'center',
    alignItems: 'center',
  },
  multitaskLaborInfo: {
    flex: 1,
  },
  multitaskLaborTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: Colors.textPrimary,
    marginBottom: 4,
    lineHeight: 20,
  },
  multitaskLaborSubtitle: {
    fontSize: 13,
    color: Colors.textSecondary,
    marginBottom: 8,
    lineHeight: 16,
  },
  multitaskLaborBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.fill,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 12,
    alignSelf: 'flex-start',
    gap: 4,
    borderWidth: 1,
    borderColor: Colors.purple,
  },
  multitaskLaborBadgeText: {
    fontSize: 11,
    color: Colors.purpleText,
    fontWeight: '600',
  },
  multitaskLaborArrow: {
    marginLeft: 12,
  },
  // Basic Types Group Styles
  basicTypesGroup: {
    gap: 12,
    marginBottom: 16,
  },
  basicTypesHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 12,
    paddingHorizontal: 4,
  },
  basicTypesHeaderText: {
    fontSize: 15,
    color: Colors.textPrimary,
    fontWeight: '700',
    letterSpacing: 0.3,
  },
  basicTypeCard: {
    backgroundColor: Colors.background,
    borderLeftWidth: 3,
    borderLeftColor: Colors.primary,
  },
  basicTypeIconBadge: {
    backgroundColor: Colors.primaryBorder,
  },
  basicTypeInfo: {
    flex: 1,
  },
  basicTypeSubtext: {
    fontSize: 12,
    color: Colors.textSecondary,
    marginTop: 2,
    fontWeight: '500',
  },
  // Quick Labor Selection Styles
  quickLaborHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginBottom: 20,
    paddingHorizontal: 4,
  },
  quickLaborTitle: {
    fontSize: 19,
    color: Colors.textPrimary,
    fontWeight: '700',
    letterSpacing: 0.3,
  },
  quickLaborOptions: {
    gap: 16,
  },
  quickLaborCard: {
    backgroundColor: Colors.surface,
    borderRadius: 16,
    padding: 20,
    borderWidth: 2,
    borderColor: Colors.border,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.08,
    shadowRadius: 8,
    elevation: 3,
  },
  quickLaborCardContent: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  quickLaborIcon: {
    width: 64,
    height: 64,
    borderRadius: 16,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 16,
  },
  quickLaborInfo: {
    flex: 1,
  },
  quickLaborName: {
    fontSize: 19,
    fontWeight: '700',
    color: Colors.textPrimary,
    marginBottom: 4,
    letterSpacing: 0.3,
  },
  quickLaborSubtext: {
    fontSize: 14,
    color: Colors.textSecondary,
    fontWeight: '500',
  },
  selectedQuickLaborWrapper: {
    backgroundColor: Colors.warningLight,
    borderRadius: 16,
    padding: 16,
    borderWidth: 1,
    borderColor: Colors.warning,
    shadowColor: '#F97316',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 4,
    elevation: 2,
  },
  selectedQuickLaborCard: {
    backgroundColor: Colors.surface,
    borderRadius: 12,
    borderWidth: 2,
    borderColor: Colors.primary,
  },
  selectedQuickLaborContent: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 16,
  },
  selectedQuickLaborName: {
    fontSize: 19,
    fontWeight: '700',
    color: Colors.textPrimary,
    marginBottom: 4,
    letterSpacing: 0.3,
  },
  selectedQuickLaborActions: {
    marginLeft: 12,
  },
  // Show Advanced Options Button Styles
  showAdvancedButton: {
    backgroundColor: Colors.background,
    borderRadius: 14,
    padding: 16,
    borderWidth: 2,
    borderColor: Colors.border,
    borderStyle: 'dashed',
    marginTop: 8,
    shadowColor: '#7C3AED',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.08,
    shadowRadius: 6,
    elevation: 2,
  },
  showAdvancedButtonContent: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
  },
  showAdvancedButtonText: {
    fontSize: 15,
    fontWeight: '700',
    color: Colors.purpleText,
    letterSpacing: 0.2,
  },
  // Hide Advanced Options Button Styles
  hideAdvancedButton: {
    backgroundColor: Colors.background,
    borderRadius: 10,
    padding: 12,
    borderWidth: 1,
    borderColor: Colors.border,
    marginTop: 12,
    alignItems: 'center',
  },
  hideAdvancedButtonContent: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  hideAdvancedButtonText: {
    fontSize: 14,
    fontWeight: '600',
    color: Colors.textSecondary,
    letterSpacing: 0.2,
  },
  // Specific Types Group Styles
  specificTypesGroup: {
    gap: 12,
  },
  specificTypesHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginVertical: 8,
  },
  specificTypesHeaderLine: {
    flex: 1,
    height: 1,
    backgroundColor: Colors.fillStrong,
  },
  specificTypesHeaderText: {
    fontSize: 12,
    color: Colors.textSecondary,
    fontWeight: '600',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  // Selected Multitask Labor Styles
  selectedMultitaskLaborCard: {
    backgroundColor: Colors.surface,
    borderRadius: 12,
    borderWidth: 2,
    borderColor: Colors.purple,
  },
  selectedMultitaskLaborContent: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 16,
  },
  selectedMultitaskLaborIconContainer: {
    position: 'relative',
    marginRight: 16,
  },
  selectedMultitaskLaborIconBadge: {
    width: 48,
    height: 48,
    borderRadius: 12,
    backgroundColor: Colors.fill,
    borderWidth: 2,
    borderColor: Colors.purple,
    justifyContent: 'center',
    alignItems: 'center',
  },
  selectedMultitaskLaborIconOverlay: {
    position: 'absolute',
    bottom: -2,
    right: -2,
    width: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: Colors.surface,
    borderWidth: 2,
    borderColor: Colors.purple,
    justifyContent: 'center',
    alignItems: 'center',
  },
  selectedMultitaskLaborInfo: {
    flex: 1,
  },
  selectedMultitaskLaborTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: Colors.purpleText,
    marginBottom: 2,
    lineHeight: 18,
  },
  selectedMultitaskLaborSubtitle: {
    fontSize: 12,
    color: Colors.textSecondary,
    lineHeight: 15,
  },
  typesList: {
    borderRadius: 12,
    borderWidth: 1,
    borderColor: Colors.border,
    backgroundColor: Colors.surface,
    overflow: 'hidden',
  },
  typeCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: 12,
    borderBottomWidth: 1,
    borderBottomColor: Colors.borderLight,
    minHeight: 60,
  },
  typeCardLast: {
    borderBottomWidth: 0,
  },
  typeCardSelected: {
    backgroundColor: Colors.primaryLight,
    borderLeftWidth: 3,
    borderLeftColor: Colors.primary,
  },
  typeCardLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
  },
  typeIconBadge: {
    width: 36,
    height: 36,
    borderRadius: 8,
    backgroundColor: Colors.primaryLight,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 12,
  },
  typeCardName: {
    fontSize: 14,
    fontWeight: '600',
    color: Colors.textPrimary,
    flex: 1,
    lineHeight: 17,
  },
  typeCardNameSelected: {
    color: Colors.primaryText,
  },
  // Selected Type Wrapper Styles
  skillTierHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginTop: 4,
    marginBottom: 8,
    paddingBottom: 8,
    borderBottomWidth: 1,
    borderBottomColor: Colors.borderLight,
  },
  skillTierBadge: {
    width: 36,
    height: 36,
    borderRadius: 11,
    justifyContent: 'center',
    alignItems: 'center',
  },
  skillTierTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: Colors.textPrimary,
  },
  skillTierSub: {
    fontSize: 11,
    color: Colors.textSecondary,
    marginTop: 1,
  },
  selectedTypeWrapper: {
    backgroundColor: Colors.warningLight,
    borderRadius: 16,
    padding: 16,
    borderWidth: 1,
    borderColor: Colors.warning,
    shadowColor: '#F97316',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 4,
    elevation: 2,
    marginTop: 8,
  },
  selectedTypeContainer: {
    gap: 12,
  },
  selectedCategoryHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.fill,
    borderRadius: 8,
    padding: 12,
    marginBottom: 16,
  },
  selectedCategoryName: {
    fontSize: 16,
    fontWeight: '600',
    color: Colors.textPrimary,
    marginLeft: 12,
  },
  typeItem: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 16,
    paddingHorizontal: 4,
    borderBottomWidth: 1,
    borderBottomColor: Colors.borderLight,
  },
  typeName: {
    fontSize: 15,
    color: Colors.textPrimary,
    flex: 1,
  },
  formContainer: {
    paddingVertical: 16,
  },
  selectionSummary: {
    backgroundColor: Colors.background,
    borderRadius: 8,
    padding: 16,
    marginBottom: 20,
  },
  summaryRow: {
    flexDirection: 'row',
    marginBottom: 8,
  },
  summaryLabel: {
    fontSize: 14,
    fontWeight: '500',
    color: Colors.textSecondary,
    width: 80,
  },
  summaryValue: {
    fontSize: 14,
    color: Colors.textPrimary,
    flex: 1,
  },
  label: {
    fontSize: 14,
    fontWeight: '500',
    color: Colors.textPrimary,
    marginBottom: 8,
  },
  input: {
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 12,
    fontSize: 16,
    backgroundColor: Colors.surface,
  },
  totalCostContainer: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    backgroundColor: Colors.primaryLight,
    borderRadius: 8,
    padding: 16,
    marginTop: 8,
  },
  modalActions: {
    paddingHorizontal: 20,
    paddingVertical: 16,
    borderTopWidth: 1,
    borderTopColor: Colors.border,
  },
  submitButton: {
    backgroundColor: Colors.successLight,
    paddingVertical: 16,
    borderRadius: 12,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: Colors.success,
    shadowColor: '#10B981',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 4,
    elevation: 2,
  },
  submitButtonContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  submitButtonText: {
    fontSize: 16,
    fontWeight: '600',
    color: Colors.successText,
  },
  noMiniSectionsContainer: {
    padding: 16,
    alignItems: 'center',
  },
  noMiniSectionsText: {
    fontSize: 14,
    color: Colors.textTertiary,
    fontStyle: 'italic',
  },
  // Labor Entry Card Styles
  // Mini-Section Container
  miniSectionFieldContainer: {
    gap: 8,
  },
  labelWithHelper: {
    marginBottom: 8,
  },
  miniSectionLabel: {
    fontSize: 14,
    fontWeight: '600',
    color: Colors.textPrimary,
    marginBottom: 4,
    lineHeight: 17,
  },
  labelHelper: {
    fontSize: 12,
    color: Colors.textSecondary,
    fontWeight: '400',
    lineHeight: 15,
  },
  required: {
    color: Colors.errorText,
  },
  workAreaContainer: {
    gap: 20,
  },
  // No Mini-Section Card Styles
  noMiniSectionCard: {
    backgroundColor: Colors.background,
    borderRadius: 16,
    padding: 20,
    borderWidth: 2,
    borderColor: Colors.border,
    borderStyle: 'dashed',
    shadowColor: '#7C3AED',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.08,
    shadowRadius: 8,
    elevation: 3,
  },
  noMiniSectionContent: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  noMiniSectionIconContainer: {
    position: 'relative',
    marginRight: 16,
  },
  noMiniSectionIconBadge: {
    width: 56,
    height: 56,
    borderRadius: 16,
    backgroundColor: Colors.fill,
    borderWidth: 2,
    borderColor: Colors.purple,
    justifyContent: 'center',
    alignItems: 'center',
  },
  noMiniSectionIconOverlay: {
    position: 'absolute',
    bottom: -4,
    right: -4,
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: Colors.surface,
    borderWidth: 2,
    borderColor: Colors.purple,
    justifyContent: 'center',
    alignItems: 'center',
  },
  noMiniSectionInfo: {
    flex: 1,
  },
  noMiniSectionTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: Colors.textPrimary,
    marginBottom: 4,
    lineHeight: 20,
  },
  noMiniSectionSubtitle: {
    fontSize: 13,
    color: Colors.textSecondary,
    marginBottom: 8,
    lineHeight: 16,
  },
  noMiniSectionBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.fill,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 12,
    alignSelf: 'flex-start',
    gap: 4,
    borderWidth: 1,
    borderColor: Colors.purple,
  },
  noMiniSectionBadgeText: {
    fontSize: 11,
    color: Colors.purpleText,
    fontWeight: '600',
  },
  noMiniSectionArrow: {
    marginLeft: 12,
  },
  // Mini-Sections Group Styles
  miniSectionsGroup: {
    gap: 12,
  },
  miniSectionsHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginVertical: 8,
  },
  miniSectionsHeaderLine: {
    flex: 1,
    height: 1,
    backgroundColor: Colors.fillStrong,
  },
  miniSectionsHeaderText: {
    fontSize: 12,
    color: Colors.textSecondary,
    fontWeight: '600',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  miniSectionsList: {
    backgroundColor: Colors.surface,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: Colors.border,
    overflow: 'hidden',
  },
  miniSectionCard: {
    borderBottomWidth: 1,
    borderBottomColor: Colors.borderLight,
  },
  miniSectionCardLast: {
    borderBottomWidth: 0,
  },
  miniSectionCardContent: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 16,
  },
  miniSectionIconBadge: {
    width: 40,
    height: 40,
    borderRadius: 10,
    backgroundColor: Colors.primaryLight,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 12,
  },
  miniSectionInfo: {
    flex: 1,
  },
  miniSectionName: {
    fontSize: 15,
    fontWeight: '600',
    color: Colors.textPrimary,
    marginBottom: 2,
    lineHeight: 18,
  },
  miniSectionDescription: {
    fontSize: 12,
    color: Colors.textSecondary,
    lineHeight: 15,
  },
  miniSectionArrow: {
    marginLeft: 8,
  },
  // No Sections Info Styles
  noSectionsInfo: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    backgroundColor: Colors.background,
    padding: 16,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: Colors.border,
    gap: 12,
  },
  noSectionsIconContainer: {
    marginTop: 2,
  },
  noSectionsInfoText: {
    fontSize: 13,
    color: Colors.textSecondary,
    flex: 1,
    lineHeight: 18,
  },
  // Selected Work Area Wrapper
  selectedWorkAreaWrapper: {
    backgroundColor: Colors.warningLight,
    borderRadius: 16,
    padding: 16,
    borderWidth: 1,
    borderColor: Colors.warning,
    shadowColor: '#F97316',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 4,
    elevation: 2,
    marginTop: 8,
  },
  // Selected No Mini-Section Styles
  selectedNoMiniSectionContainer: {
    gap: 12,
  },
  selectedNoMiniSectionCard: {
    backgroundColor: Colors.surface,
    borderRadius: 12,
    borderWidth: 2,
    borderColor: Colors.purple,
  },
  selectedNoMiniSectionContent: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 16,
  },
  selectedNoMiniSectionIconContainer: {
    position: 'relative',
    marginRight: 16,
  },
  selectedNoMiniSectionIconBadge: {
    width: 48,
    height: 48,
    borderRadius: 12,
    backgroundColor: Colors.fill,
    borderWidth: 2,
    borderColor: Colors.purple,
    justifyContent: 'center',
    alignItems: 'center',
  },
  selectedNoMiniSectionIconOverlay: {
    position: 'absolute',
    bottom: -2,
    right: -2,
    width: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: Colors.surface,
    borderWidth: 2,
    borderColor: Colors.purple,
    justifyContent: 'center',
    alignItems: 'center',
  },
  selectedNoMiniSectionInfo: {
    flex: 1,
  },
  selectedNoMiniSectionTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: Colors.purpleText,
    marginBottom: 2,
    lineHeight: 18,
  },
  selectedNoMiniSectionSubtitle: {
    fontSize: 12,
    color: Colors.textSecondary,
    lineHeight: 15,
  },
  // Selected Mini-Section Styles
  selectedMiniSectionContainer: {
    gap: 12,
  },
  selectedMiniSectionCard: {
    backgroundColor: Colors.surface,
    borderRadius: 12,
    borderWidth: 2,
    borderColor: Colors.primary,
  },
  selectedMiniSectionContent: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 16,
  },
  selectedMiniSectionIconBadge: {
    width: 40,
    height: 40,
    borderRadius: 10,
    backgroundColor: Colors.primaryLight,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 12,
  },
  selectedMiniSectionInfo: {
    flex: 1,
  },
  selectedMiniSectionTitle: {
    fontSize: 15,
    fontWeight: '600',
    color: Colors.primaryText,
    marginBottom: 2,
    lineHeight: 18,
  },
  selectedMiniSectionSubtitle: {
    fontSize: 12,
    color: Colors.textSecondary,
    lineHeight: 15,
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
  sectionItemName: {
    fontSize: 14,
    fontWeight: '600',
    color: Colors.textPrimary,
    lineHeight: 17,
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

  // Total Cost Card
  totalCostCard: {
    backgroundColor: Colors.primaryLight,
    borderRadius: 8,
    padding: 16,
    borderWidth: 1,
    borderColor: Colors.primaryBorder,
  },
  totalCostRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  totalCostLabel: {
    fontSize: 16,
    fontWeight: '500',
    color: Colors.primaryText,
  },
  totalCostValue: {
    fontSize: 19,
    fontWeight: '700',
    color: Colors.primaryText,
  },
  // Labor Details Card Styles (matching MaterialUsageForm quantity section)
  laborDetailsCard: {
    gap: 16,
  },
  laborDetailsHeader: {
    marginBottom: 8,
  },
  laborDetailsTitle: {
    fontSize: 14,
    fontWeight: '600',
    color: Colors.textPrimary,
    marginBottom: 4,
    lineHeight: 17,
  },
  laborDetailsSubtitle: {
    fontSize: 12,
    color: Colors.textSecondary,
    fontWeight: '400',
    lineHeight: 15,
  },
  laborDetailsSection: {
    gap: 16,
  },
  laborDetailsInputCard: {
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
  laborDetailsCardHeader: {
    marginBottom: 16,
  },
  laborSummaryContainer: {
    gap: 12,
  },
  laborSummaryHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  laborDetailsIconBadge: {
    width: 48,
    height: 48,
    borderRadius: 12,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 12,
  },
  laborStatusBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.successLight,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: Colors.successBorder,
    gap: 4,
  },
  laborStatusText: {
    fontSize: 12,
    fontWeight: '600',
    color: Colors.successText,
  },
  laborQuickSummary: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.background,
    borderRadius: 8,
    padding: 12,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  laborSummaryItem: {
    flex: 1,
    alignItems: 'center',
  },
  laborSummaryLabel: {
    fontSize: 12,
    color: Colors.textSecondary,
    fontWeight: '500',
    marginBottom: 2,
  },
  laborSummaryValue: {
    fontSize: 14,
    color: Colors.textPrimary,
    fontWeight: '600',
  },
  laborSummaryValueTotal: {
    fontSize: 14,
    color: Colors.successText,
    fontWeight: '700',
  },
  laborSummaryDivider: {
    width: 1,
    height: 24,
    backgroundColor: Colors.fillStrong,
    marginHorizontal: 8,
  },
  laborDetailsCardInfo: {
    flex: 1,
  },
  laborDetailsCardName: {
    fontSize: 15,
    fontWeight: '600',
    color: Colors.textPrimary,
    marginBottom: 2,
    lineHeight: 18,
  },
  laborDetailsCardCategory: {
    fontSize: 12,
    color: Colors.textSecondary,
    lineHeight: 15,
  },
  laborInputSection: {
    gap: 8,
    marginBottom: 16,
  },
  laborInputLabel: {
    fontSize: 13,
    fontWeight: '500',
    color: Colors.textPrimary,
    marginBottom: 2,
  },
  laborInputWrapper: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.background,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: Colors.border,
    paddingHorizontal: 12,
    minHeight: 48,
  },
  laborInputLarge: {
    flex: 1,
    paddingVertical: 12,
    fontSize: 15,
    color: Colors.textPrimary,
    fontWeight: '500',
    paddingHorizontal: 0,
  },
  laborUnitLarge: {
    fontSize: 13,
    color: Colors.textSecondary,
    fontWeight: '500',
    marginLeft: 8,
    flexShrink: 0,
  },
  laborCurrencySymbol: {
    fontSize: 15,
    color: Colors.textSecondary,
    fontWeight: '500',
    marginRight: 8,
    flexShrink: 0,
  },
  laborError: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 4,
  },
  laborErrorText: {
    fontSize: 12,
    color: Colors.errorText,
    flex: 1,
  },
  laborHint: {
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
  laborHintText: {
    fontSize: 12,
    color: Colors.primaryText,
    flex: 1,
  },
  // Compact Labor Entries Summary Styles
  compactLaborEntriesList: {
    gap: 12,
  },
  compactLaborEntryCard: {
    backgroundColor: Colors.surface,
    borderRadius: 14,
    padding: 16,
    borderWidth: 1,
    borderColor: Colors.border,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.06,
    shadowRadius: 6,
    elevation: 3,
    overflow: 'hidden',
    position: 'relative',
  },
  compactLaborEntryHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 16,
    position: 'relative',
  },
  compactLaborEntryLeft: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    flex: 1,
    paddingRight: 80, // Space for action buttons
  },
  compactLaborIcon: {
    width: 44,
    height: 44,
    borderRadius: 12,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 12,
    flexShrink: 0,
  },
  compactLaborInfo: {
    flex: 1,
    minWidth: 0, // Allow text to shrink
  },
  compactLaborType: {
    fontSize: 15,
    fontWeight: '700',
    color: Colors.textPrimary,
    marginBottom: 3,
    lineHeight: 18,
    letterSpacing: 0.2,
  },
  compactLaborCategory: {
    fontSize: 11,
    color: Colors.textSecondary,
    marginBottom: 6,
    fontWeight: '600',
    textTransform: 'uppercase',
    letterSpacing: 0.3,
    lineHeight: 13,
  },
  compactAreaInfo: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.primaryLight,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 16,
    alignSelf: 'flex-start',
    gap: 4,
    borderWidth: 1,
    borderColor: Colors.primaryBorder,
    maxWidth: '100%',
  },
  compactAreaText: {
    fontSize: 11,
    color: Colors.primaryText,
    fontWeight: '700',
    letterSpacing: 0.1,
  },
  compactCardActions: {
    flexDirection: 'row',
    gap: 8,
    position: 'absolute',
    top: 0,
    right: 0,
  },
  compactEditButton: {
    width: 32,
    height: 32,
    borderRadius: 10,
    backgroundColor: Colors.primaryLight,
    borderWidth: 1.5,
    borderColor: Colors.primary,
    justifyContent: 'center',
    alignItems: 'center',
    shadowColor: '#3A78B5',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.15,
    shadowRadius: 3,
    elevation: 2,
  },
  compactRemoveButton: {
    width: 32,
    height: 32,
    borderRadius: 10,
    backgroundColor: Colors.errorLight,
    borderWidth: 1.5,
    borderColor: Colors.error,
    justifyContent: 'center',
    alignItems: 'center',
    shadowColor: '#EF4444',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.15,
    shadowRadius: 3,
    elevation: 2,
  },
  compactLaborMetrics: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.background,
    borderRadius: 8,
    padding: 10,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  compactMetricItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    flex: 1,
    minWidth: 0,
  },
  compactMetricValue: {
    fontSize: 13,
    color: Colors.textPrimary,
    fontWeight: '700',
    flexShrink: 1,
  },
  compactMetricDivider: {
    width: 1,
    height: 16,
    backgroundColor: Colors.fillStrong,
    marginHorizontal: 6,
  },
  compactTotalMetric: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    flex: 1,
    justifyContent: 'flex-end',
    minWidth: 0,
  },
  compactTotalLabel: {
    fontSize: 11,
    color: Colors.textSecondary,
    fontWeight: '600',
  },
  compactTotalValue: {
    fontSize: 13,
    color: Colors.successText,
    fontWeight: '700',
    flexShrink: 1,
  },
  // Legacy Labor Entries Summary Styles
  laborEntriesList: {
    gap: 12,
  },
  laborEntryCard: {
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
  laborEntryHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: 12,
  },
  laborEntryInfo: {
    flex: 1,
  },
  laborEntryType: {
    fontSize: 16,
    fontWeight: '600',
    color: Colors.textPrimary,
    marginBottom: 2,
  },
  laborEntryCategory: {
    fontSize: 13,
    color: Colors.textSecondary,
    marginBottom: 4,
  },
  laborEntrySection: {
    fontSize: 12,
    color: Colors.primaryText,
    fontWeight: '500',
  },
  removeEntryButton: {
    padding: 8,
    borderRadius: 8,
    backgroundColor: Colors.errorLight,
    borderWidth: 1,
    borderColor: Colors.errorBorder,
  },
  laborEntryDetails: {
    gap: 8,
  },
  laborEntryDetailRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  laborEntryDetailLabel: {
    fontSize: 14,
    color: Colors.textSecondary,
    fontWeight: '500',
  },
  laborEntryDetailValue: {
    fontSize: 14,
    color: Colors.textPrimary,
    fontWeight: '600',
  },
  laborEntryTotalRow: {
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: Colors.border,
    marginTop: 4,
  },
  laborEntryTotalLabel: {
    fontSize: 15,
    color: Colors.textPrimary,
    fontWeight: '600',
  },
  laborEntryTotalValue: {
    fontSize: 16,
    color: Colors.successText,
    fontWeight: '700',
  },
  grandTotalCard: {
    backgroundColor: Colors.successLight,
    borderRadius: 12,
    padding: 16,
    borderWidth: 1,
    borderColor: Colors.successBorder,
    marginTop: 12,
  },
  grandTotalRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  finalSubmitButton: {
    backgroundColor: Colors.primaryLight,
    paddingVertical: 16,
    borderRadius: 12,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: Colors.primary,
    shadowColor: '#1E40AF',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 4,
    elevation: 2,
  },
  finalSubmitButtonText: {
    fontSize: 16,
    fontWeight: '600',
    color: Colors.primaryText,
  },
  // Swipe to Submit Styles
  swipeFooter: {
    paddingHorizontal: 20,
    paddingTop: 12,
  },
  submitAllButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: Colors.primary,
    paddingVertical: 16,
    borderRadius: 16,
    shadowColor: '#3A78B5',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.25,
    shadowRadius: 12,
    elevation: 4,
  },
  submitAllText: {
    fontSize: 16,
    fontWeight: '700',
    color: Colors.onPrimary,
  },
  swipeToSubmitContainer: {
    width: '100%',
  },
  swipeTrack: {
    backgroundColor: '#1E293B',
    borderRadius: 32,
    height: 64,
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
    borderRadius: 32,
  },
  shimmerContainer: {
    position: 'absolute',
    left: 68,
    top: 0,
    bottom: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 2,
    zIndex: 1,
  },
  swipeButton: {
    position: 'absolute',
    left: 5,
    top: 5,
    width: 54,
    height: 54,
    borderRadius: 27,
    justifyContent: 'center',
    alignItems: 'center',
    zIndex: 3,
    shadowColor: '#3A78B5',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.5,
    shadowRadius: 8,
    elevation: 6,
  },
  doubleChevron: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  chevronFirst: {
    marginRight: -8,
  },
  chevronSecond: {
    marginLeft: -8,
  },
  checkmarkOverlay: {
    position: 'absolute',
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
    fontSize: 14,
    fontWeight: '700',
    color: 'rgba(255, 255, 255, 0.7)',
    letterSpacing: 1.5,
    textTransform: 'uppercase',
  },
  compactDescriptionContainer: {
    marginTop: 8,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: Colors.borderLight,
    flexDirection: 'row',
    alignItems: 'center',
  },
  compactDescriptionText: {
    fontSize: 13,
    color: Colors.textSecondary,
    lineHeight: 18,
    fontStyle: 'italic',
    flex: 1,
  },
  laborTypeInputContainer: {
    marginTop: 16,
  },
  inputLabel: {
    fontSize: 11,
    fontWeight: '700',
    color: Colors.textSecondary,
    letterSpacing: 0.8,
    marginBottom: 8,
  },
  inputContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.background,
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: 12,
    paddingHorizontal: 16,
  },
  textInput: {
    flex: 1,
    fontSize: 15,
    color: Colors.textPrimary,
    paddingVertical: 16,
    fontWeight: '500',
  },
  hintContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 8,
    gap: 6,
  },
  hintText: {
    fontSize: 12,
    color: Colors.primaryText,
    flex: 1,
  },
})));

export default LaborFormModal;