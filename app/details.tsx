import { Colors, themed } from '@/constants/theme';
import Header from '@/components/details/Header';
import { fetchAllMaterialPages, fetchMaterialStockRows } from '@/utils/materialStockReport';
import { groupPayment, hasStockLeft } from '@/utils/materialCost';
import { isNoAnswer, purchaseOutcome } from '@/utils/serverMessage';
import { newRequestId } from '@/utils/payments';
import { keepRequestId } from '@/utils/recordPayment';
import MaterialCardEnhanced from '@/components/details/MaterialCardEnhanced';
import { MaterialListSkeleton } from '@/components/details/MaterialCardSkeleton';
import { orderMaterialHref } from '@/constants/orderRoutes';
import MaterialFormModal from '@/components/details/MaterialFormModel';
import MaterialUsageForm from '@/components/details/MaterialUsageForm';
import SectionManager from '@/components/details/SectionManager';
import TabSelector from '@/components/details/TabSelector';
import { predefinedSections } from '@/data/details';
import { getSection } from '@/functions/details';
import { getClientId } from '@/functions/clientId';
import { styles } from '@/style/details';
import { Material, MaterialEntry, Section } from '@/types/details';
import { logSectionCompleted, logSectionReopened, logPhaseChanged, logPhaseProgressUpdated, logSubPhaseProgressUpdated } from '@/utils/activityLogger';
import { Ionicons } from '@expo/vector-icons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import DateTimePicker from '@react-native-community/datetimepicker';
import { useLocalSearchParams, useRouter, useFocusEffect } from 'expo-router';
import React, { useEffect, useRef, useState, useCallback } from 'react';
import { Animated, Dimensions, FlatList, LayoutAnimation, Modal, Platform, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, UIManager, View, Alert } from 'react-native';
import { PanGestureHandler, State, GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaView } from 'react-native-safe-area-context';
import * as Haptics from 'expo-haptics';
import { toast } from 'sonner-native';
import { useSimpleNotifications } from '@/hooks/useSimpleNotifications';
import { useProjectPartnership } from '@/hooks/useProjectPartnership';
import { reportLedgerResult } from '@/functions/partnership';
import { useAuth } from '@/contexts/AuthContext';
import apiClient from '@/utils/axiosConfig';
import { safeJsonParse, safeDivide, safeFirst } from '@/utils/helpers';
import { constructionTrackerService } from '@/services/constructionTrackerService';
import type { ConstructionTracker, Phase, PhaseStatus, SubPhase, DailyUpdate } from '@/types/construction';
import { PDFReportGenerator } from '@/utils/pdfReportGenerator';

if (Platform.OS === 'android' && !(global as any).nativeFabricUIManager && UIManager.setLayoutAnimationEnabledExperimental) {
    UIManager.setLayoutAnimationEnabledExperimental(true);
}

const SLAB_ORDINALS = ['First', 'Second', 'Third', 'Fourth', 'Fifth', 'Sixth', 'Seventh', 'Eighth', 'Ninth', 'Tenth'];

const FOUNDATION_PHASES = ['Excavation', 'PCC', 'Footing Reinforcement', 'Footing Concrete', 'Column Starter', 'Plinth Beam', 'Backfilling', 'Compaction', 'Foundation Complete'];
const FLOOR_PHASES = ['Column Work', 'Slab Work', 'Brickwork', 'Electrical Concealed', 'Plumbing Concealed', 'Plastering', 'Waterproofing', 'Flooring', 'Putty', 'Painting', 'Doors & Windows', 'Electrical Fixtures', 'Plumbing Fixtures', 'Finishing', 'Completed'];
const TERRACE_PHASES = ['Slab Work', 'Waterproofing', 'Parapet Wall', 'Water Tank Work', 'Solar Installation', 'Terrace Finishing', 'Completed'];

// Material Available / Material Used filter dropdown option lists
const AVAILABLE_SORT_OPTIONS: { key: 'name-asc' | 'name-desc' | null; label: string }[] = [
    { key: null, label: 'Default' },
    { key: 'name-asc', label: 'Name (A–Z)' },
    { key: 'name-desc', label: 'Name (Z–A)' },
];
const PAYMENT_FILTER_OPTIONS: { key: 'all' | 'full' | 'partial' | 'unpaid'; label: string }[] = [
    { key: 'all', label: 'All' },
    { key: 'full', label: 'Fully Paid' },
    { key: 'partial', label: 'Partially Paid' },
    { key: 'unpaid', label: 'Unpaid' },
];
const USED_SORT_OPTIONS: { key: 'date-newest' | 'date-oldest' | 'name-asc' | 'name-desc'; label: string }[] = [
    { key: 'date-newest', label: 'Newest First' },
    { key: 'date-oldest', label: 'Oldest First' },
    { key: 'name-asc', label: 'Name (A–Z)' },
    { key: 'name-desc', label: 'Name (Z–A)' },
];

const dropdownStyles = themed(() => (StyleSheet.create({
    trigger: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: 6,
        backgroundColor: Colors.primaryLight,
        paddingHorizontal: 12,
        minHeight: 40,
        borderRadius: 12,
        flexShrink: 1,
    },
    triggerText: {
        fontSize: 14,
        fontWeight: '600',
        color: Colors.primaryText,
        flexShrink: 1,
    },
    fullScreenBackdrop: {
        flex: 1,
    },
    floatingMenu: {
        position: 'absolute',
        backgroundColor: Colors.surface,
        borderRadius: 14,
        paddingVertical: 4,
        borderWidth: 1,
        borderColor: Colors.border,
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 4 },
        shadowOpacity: 0.2,
        shadowRadius: 8,
        elevation: 12,
    },
    menuItem: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        paddingHorizontal: 16,
        minHeight: 48,
    },
    menuItemText: {
        fontSize: 15,
        fontWeight: '500',
        color: Colors.textPrimary,
    },
    menuItemTextActive: {
        color: Colors.primaryText,
        fontWeight: '700',
    },
})));

const phaseTemplateForSection = (sectionName: string): string[] => {
    const lower = (sectionName || '').toLowerCase();
    if (lower.includes('foundation')) return FOUNDATION_PHASES;
    if (lower.includes('terrace')) return TERRACE_PHASES;
    return FLOOR_PHASES;
};

// Returns phases from the template that haven't been added to the tracker yet.
const remainingPhases = (sectionName: string, existingPhases: { name: string }[]): string[] => {
    const added = new Set(existingPhases.map(p => p.name.toLowerCase()));
    return phaseTemplateForSection(sectionName).filter(p => !added.has(p.toLowerCase()));
};

// Order: Foundation first, then Slab 1..n ascending, Terrace always last.
// Unrecognized names land between the slabs and Terrace, keeping their original order.
const slabSortOrder = (name: string): number => {
    const lower = (name || '').toLowerCase().trim();
    if (lower.includes('foundation')) return 0;
    if (lower.includes('terrace')) return Number.MAX_SAFE_INTEGER;

    // Numeric forms: "Slab 1", "slab-2", "slab3", "Slab No. 4", "1st Slab", "2 slab"
    const numMatch = lower.match(/slab\s*(?:no\.?\s*)?[-#]?\s*(\d+)|(\d+)\s*(?:st|nd|rd|th)?\s*slab/);
    if (numMatch) return parseInt(numMatch[1] || numMatch[2], 10);

    // Ordinal-word forms: "First Slab" … "Tenth Slab"
    const slabIdx = SLAB_ORDINALS.findIndex(o => lower.includes(`${o.toLowerCase()} slab`));
    if (slabIdx !== -1) return slabIdx + 1;

    return 1_000_000;
};

const sortMiniSections = <T extends { name?: string }>(sections: T[]): T[] =>
    [...sections].sort((a, b) => slabSortOrder(a.name || '') - slabSortOrder(b.name || ''));

// Pagination removed from the UI — fetch the full project material list in one
// request instead of paging. API caps `limit` at 5000 server-side.
const MATERIALS_FETCH_LIMIT = 5000;

// Normalizes a material's specs (grade/size/brand/etc.) into a stable, order-independent
// string so materials sharing a name but with different specs are keyed separately instead
// of being merged into one card.
const buildSpecsKey = (specs: any): string => {
    if (!specs || typeof specs !== 'object' || Object.keys(specs).length === 0) return '';
    return Object.keys(specs)
        .sort()
        .filter(k => specs[k] !== null && specs[k] !== undefined && specs[k] !== '')
        .map(k => `${k}:${specs[k]}`)
        .join('|');
};

const SwipeableMiniSection = ({
    section,
    selectedMiniSection,
    miniSectionCompletions,
    miniSectionLoadingStates,
    onSectionSelect,
    onToggleCompletion,
    onDelete
}: {
    section: Section;
    selectedMiniSection: string | null;
    miniSectionCompletions: { [key: string]: boolean };
    miniSectionLoadingStates: { [key: string]: boolean };
    onSectionSelect: (sectionId: string) => void;
    onToggleCompletion: (sectionId: string, sectionName: string) => void;
    onDelete: (sectionId: string, sectionName: string) => void;
}) => {
    const translateX = useRef(new Animated.Value(0)).current;

    const handleGestureEvent = Animated.event(
        [{ nativeEvent: { translationX: translateX } }],
        { useNativeDriver: false }
    );

    const handleStateChange = (event: any) => {
        const { state, translationX } = event.nativeEvent;

        if (state === State.END) {
            if (translationX < -100) {
                // Swipe threshold reached - trigger delete
                onDelete(section._id, section.name);
                // Reset position
                Animated.spring(translateX, {
                    toValue: 0,
                    useNativeDriver: false,
                }).start();
            } else {
                // Reset position
                Animated.spring(translateX, {
                    toValue: 0,
                    useNativeDriver: false,
                }).start();
            }
        }
    };

    return (
        <View style={{ marginBottom: 6, position: 'relative' }}>
            <View
                style={{
                    position: 'absolute',
                    right: 0,
                    top: 0,
                    bottom: 0,
                    width: 70,
                    backgroundColor: Colors.error,
                    borderRadius: 9,
                    alignItems: 'center',
                    justifyContent: 'center',
                }}
            >
                <Ionicons name="trash-outline" size={16} color={Colors.onPrimary} />
                <Text style={{
                    color: Colors.onPrimary,
                    fontSize: 11,
                    fontWeight: '600',
                    marginTop: 2,
                }}>
                    Delete
                </Text>
            </View>

            {/* Swipeable Content */}
            <PanGestureHandler
                onGestureEvent={handleGestureEvent}
                onHandlerStateChange={handleStateChange}
                activeOffsetX={[-10, 10]}
            >
                <Animated.View
                    style={{
                        transform: [{ translateX }],
                        backgroundColor: Colors.surface,
                        borderRadius: 9,
                    }}
                >
                    <TouchableOpacity
                        style={{
                            flexDirection: 'row',
                            alignItems: 'center',
                            paddingHorizontal: 11,
                            paddingVertical: 9,
                            backgroundColor: selectedMiniSection === section._id ? Colors.primaryLight : Colors.surface,
                            borderRadius: 9,
                            borderWidth: selectedMiniSection === section._id ? 2 : 1,
                            borderColor: selectedMiniSection === section._id ? Colors.primary : Colors.border,
                            shadowColor: '#000',
                            shadowOffset: { width: 0, height: 1 },
                            shadowOpacity: 0.04,
                            shadowRadius: 1,
                            elevation: 1,
                        }}
                        onPress={() => onSectionSelect(section._id)}
                        activeOpacity={0.7}
                    >
                        {/* Completion Status Icon */}
                        <TouchableOpacity
                            onPress={(e) => {
                                e.stopPropagation();
                                onToggleCompletion(section._id, section.name);
                            }}
                            disabled={miniSectionLoadingStates[section._id]}
                            activeOpacity={0.7}
                            style={{
                                width: 28,
                                height: 28,
                                borderRadius: 14,
                                backgroundColor: miniSectionCompletions[section._id] ? Colors.success : Colors.fill,
                                alignItems: 'center',
                                justifyContent: 'center',
                                marginRight: 8,
                            }}
                        >
                            <Ionicons
                                name={
                                    miniSectionCompletions[section._id]
                                        ? "checkmark"
                                        : "ellipse-outline"
                                }
                                size={14}
                                color={
                                    miniSectionLoadingStates[section._id]
                                        ? Colors.textTertiary
                                        : miniSectionCompletions[section._id]
                                            ? "#FFFFFF"
                                            : Colors.textSecondary
                                }
                            />
                        </TouchableOpacity>

                        {/* Section Info */}
                        <View style={{ flex: 1 }}>
                            <Text
                                style={{
                                    fontSize: 12,
                                    fontWeight: '600',
                                    color: selectedMiniSection === section._id ? Colors.primaryText : Colors.textPrimary,
                                    marginBottom: 1,
                                }}
                                numberOfLines={1}
                            >
                                {section.name}
                            </Text>
                            <Text style={{
                                fontSize: 11,
                                color: Colors.textSecondary,
                            }}>
                                {miniSectionCompletions[section._id] ? 'Completed' : 'In Progress'}
                            </Text>
                        </View>

                        {/* Selection Indicator */}
                        {selectedMiniSection === section._id && (
                            <Ionicons name="checkmark-circle" size={18} color={Colors.primaryText} />
                        )}
                    </TouchableOpacity>
                </Animated.View>
            </PanGestureHandler>
        </View>
    );
};

// Plain (non-swipeable) row in the "Change Phase" list — just a tappable table row.
// Tapping opens the PhaseChangeConfirmModal, where the actual switch is confirmed via swipe.
const PhaseListRow = ({
    phase,
    isActive,
    meta,
    onPress,
}: {
    phase: Phase;
    isActive: boolean;
    meta: { label: string; color: string; icon: string };
    onPress: () => void;
}) => {
    return (
        <TouchableOpacity
            style={{
                flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 13,
                borderRadius: 12, borderWidth: isActive ? 2 : 1,
                borderColor: isActive ? Colors.primary : Colors.border,
                backgroundColor: isActive ? Colors.primaryLight : Colors.surface, marginBottom: 8,
                shadowColor: '#000', shadowOffset: { width: 0, height: 1 }, shadowOpacity: 0.04, shadowRadius: 2, elevation: 1,
            }}
            onPress={onPress}
            activeOpacity={0.7}
        >
            <View style={{
                width: 36, height: 36, borderRadius: 10,
                backgroundColor: meta?.color + '18', alignItems: 'center', justifyContent: 'center', marginRight: 12,
            }}>
                <Ionicons name={meta?.icon as any || 'ellipse-outline'} size={18} color={meta?.color || Colors.textTertiary} />
            </View>
            <View style={{ flex: 1 }}>
                <Text style={{ fontSize: 14, fontWeight: '700', color: isActive ? Colors.primaryText : Colors.textPrimary }}>{phase.name}</Text>
                <Text style={{ fontSize: 11, color: Colors.textTertiary, marginTop: 2 }}>
                    {meta?.label} · {phase.progress}% complete
                    {phase.subPhases?.length > 0 ? ` · ${phase.subPhases.length} sub-phases` : ''}
                </Text>
            </View>
            <View style={{ alignItems: 'flex-end', marginLeft: 8 }}>
                <View style={{ height: 4, width: 50, backgroundColor: Colors.fillStrong, borderRadius: 2, overflow: 'hidden' }}>
                    <View style={{ height: '100%', width: `${phase.progress}%` as any, backgroundColor: meta?.color || Colors.textTertiary, borderRadius: 2 }} />
                </View>
                <Text style={{ fontSize: 11, fontWeight: '700', color: meta?.color || Colors.textTertiary, marginTop: 3 }}>{phase.progress}%</Text>
            </View>
            {isActive && <Ionicons name="checkmark-circle" size={20} color={Colors.primaryText} style={{ marginLeft: 8 }} />}
        </TouchableOpacity>
    );
};

// Slide-to-confirm control used inside PhaseChangeConfirmModal — dragging the thumb to the
// end of the track is what actually performs the phase switch.
const SwipeToConfirmBar = ({
    label,
    color,
    onConfirm,
}: {
    label: string;
    color: string;
    onConfirm: () => void;
}) => {
    const THUMB_SIZE = 44;
    const TRACK_PADDING = 4;
    const [trackWidth, setTrackWidth] = useState(0);
    const dragX = useRef(new Animated.Value(0)).current;
    const maxDrag = Math.max(trackWidth - THUMB_SIZE - TRACK_PADDING * 2, 1);

    const handleGestureEvent = Animated.event(
        [{ nativeEvent: { translationX: dragX } }],
        { useNativeDriver: false }
    );

    const handleStateChange = (event: any) => {
        const { state, translationX } = event.nativeEvent;
        if (state === State.END) {
            if (translationX >= maxDrag * 0.7) {
                Animated.timing(dragX, { toValue: maxDrag, duration: 120, useNativeDriver: false }).start(() => {
                    onConfirm();
                    dragX.setValue(0);
                });
            } else {
                Animated.spring(dragX, { toValue: 0, useNativeDriver: false }).start();
            }
        }
    };

    const clampedDragX = dragX.interpolate({
        inputRange: [0, maxDrag],
        outputRange: [0, maxDrag],
        extrapolate: 'clamp',
    });

    const fillWidth = Animated.add(clampedDragX, THUMB_SIZE + TRACK_PADDING * 2);

    return (
        <View
            onLayout={(e) => setTrackWidth(e.nativeEvent.layout.width)}
            style={{
                height: 52, borderRadius: 26, backgroundColor: Colors.fill,
                borderWidth: 1, borderColor: Colors.border, justifyContent: 'center', overflow: 'hidden',
            }}
        >
            <Animated.View
                style={{
                    position: 'absolute', left: 0, top: 0, bottom: 0,
                    width: fillWidth, backgroundColor: color + '22', borderRadius: 26,
                }}
            />
            <Text style={{
                position: 'absolute', alignSelf: 'center', fontSize: 13, fontWeight: '700', color: Colors.textSecondary,
            }}>
                {label}
            </Text>
            <PanGestureHandler
                onGestureEvent={handleGestureEvent}
                onHandlerStateChange={handleStateChange}
                activeOffsetX={[-10, 10]}
            >
                <Animated.View
                    style={{
                        position: 'absolute', left: TRACK_PADDING,
                        width: THUMB_SIZE, height: THUMB_SIZE, borderRadius: THUMB_SIZE / 2,
                        backgroundColor: color, alignItems: 'center', justifyContent: 'center',
                        transform: [{ translateX: clampedDragX }],
                        shadowColor: '#000', shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.2, shadowRadius: 3, elevation: 3,
                    }}
                >
                    <Ionicons name="chevron-forward" size={22} color={Colors.onPrimary} />
                </Animated.View>
            </PanGestureHandler>
        </View>
    );
};

// `lockedTab` locks this screen to a single materials view (available/used) and hides
// the in-screen tab switcher — used by the dedicated material-available / material-used
// routes that the Project Sections dropdown navigates to.
const Details = ({ lockedTab }: { lockedTab?: 'imported' | 'used' } = {}) => {
    const params = useLocalSearchParams();
    const router = useRouter();
    const { user, clientId } = useAuth();
    const { sendProjectNotification } = useSimpleNotifications();
    const projectId = params.projectId as string;
    const projectName = params.projectName as string;
    const sectionId = params.sectionId as string;
    const sectionName = params.sectionName as string;
    // Admins manage the project's partnership; active staff partners get admin privileges
    // and payment visibility for THIS partnered project only.
    const projectPartnership = useProjectPartnership(projectId);
    const isStaffUser = !!user?.role;
    const isProjectPartner = !!projectPartnership.myPartner;
    const isProjectAdmin = !isStaffUser || isProjectPartner;
    const canOpenPartnership = isProjectAdmin;

    // 🔍 DEBUG: Log params on component mount
    console.log('\n🚀 ========== DETAILS.TSX COMPONENT MOUNTED ==========');
    console.log('   - All params:', params);
    console.log('   - projectId:', projectId);
    console.log('   - projectName:', projectName);
    console.log('   - sectionId:', sectionId);
    console.log('   - sectionName:', sectionName);
    console.log('   - sectionId type:', typeof sectionId);
    console.log('   - sectionId length:', sectionId?.length);
    console.log('   - sectionId is valid MongoDB ID?', sectionId?.length === 24);
    console.log('🚀 ========== END COMPONENT MOUNT ==========\n');
    let consoleLogCount = 0;
    const MAX_CONSOLE_LOGS = 50;
    const [activeTab, setActiveTab] = useState<'imported' | 'used'>(
        lockedTab ?? ((params.initialTab as string) === 'used' ? 'used' : 'imported')
    );
    const [selectedPeriod, setSelectedPeriod] = useState('All');
    const [showMaterialForm, setShowMaterialForm] = useState(false);
    const [showUsageForm, setShowUsageForm] = useState(false);
    const [selectedMiniSection, setSelectedMiniSection] = useState<string | null>(null);
    const [showCustomDatePicker, setShowCustomDatePicker] = useState(false);
    const [customStartDate, setCustomStartDate] = useState<Date>(new Date());
    const [customEndDate, setCustomEndDate] = useState<Date>(new Date());
    const [showStartPicker, setShowStartPicker] = useState(false);
    const [showEndPicker, setShowEndPicker] = useState(false);

    // Material Available — sort by name, filter by vendor payment status
    const [availableSortOrder, setAvailableSortOrder] = useState<'name-asc' | 'name-desc' | null>(null);
    const [availablePaymentFilter, setAvailablePaymentFilter] = useState<'all' | 'full' | 'partial' | 'unpaid'>('all');
    const [showAvailableSortMenu, setShowAvailableSortMenu] = useState(false);
    const [showAvailablePaymentMenu, setShowAvailablePaymentMenu] = useState(false);

    // Material Used — sort by name or date, filter to a single selected date
    const [usedSortOrder, setUsedSortOrder] = useState<'name-asc' | 'name-desc' | 'date-oldest' | 'date-newest'>('date-newest');
    const [usedDateFilter, setUsedDateFilter] = useState<Date | null>(null);
    const [showUsedDatePicker, setShowUsedDatePicker] = useState(false);
    const [showUsedSortMenu, setShowUsedSortMenu] = useState(false);

    // Dropdown menus render in a Modal anchored to the trigger's measured on-screen
    // position — inside the ScrollView, an absolutely positioned menu near the
    // bottom of a scrolled page gets clipped/pushed off-screen; a Modal escapes
    // that entirely and always stays within the visible viewport.
    type MenuAnchor = { x: number; y: number; width: number };
    const availableSortTriggerRef = useRef<any>(null);
    const availablePaymentTriggerRef = useRef<any>(null);
    const usedSortTriggerRef = useRef<any>(null);
    const [availableSortMenuAnchor, setAvailableSortMenuAnchor] = useState<MenuAnchor | null>(null);
    const [availablePaymentMenuAnchor, setAvailablePaymentMenuAnchor] = useState<MenuAnchor | null>(null);
    const [usedSortMenuAnchor, setUsedSortMenuAnchor] = useState<MenuAnchor | null>(null);

    const openDropdown = (
        ref: React.RefObject<any>,
        setAnchor: (a: MenuAnchor) => void,
        setOpen: (v: boolean) => void,
    ) => {
        ref.current?.measureInWindow((x: number, y: number, width: number, height: number) => {
            setAnchor({ x, y: y + height + 4, width });
            setOpen(true);
        });
    };

    // Simple dropdown state - now using modal instead of dropdown
    const [showSectionModal, setShowSectionModal] = useState(false);

    // Construction Tracker states
    const [tracker, setTracker] = useState<ConstructionTracker | null>(null);
    const [loadingTracker, setLoadingTracker] = useState(false);
    const [showPhaseSelectorModal, setShowPhaseSelectorModal] = useState(false);
    const [phaseChangeTarget, setPhaseChangeTarget] = useState<Phase | null>(null);
    const [nextPhaseSuggestion, setNextPhaseSuggestion] = useState<{ completedPhaseName: string } | null>(null);
    const [savingSubPhase, setSavingSubPhase] = useState<string | null>(null);
    const [isActivePhasePanelExpanded, setIsActivePhasePanelExpanded] = useState(false);
    const [isSubPhaseSectionExpanded, setIsSubPhaseSectionExpanded] = useState(false);

    const [materials, setMaterials] = useState<{
        available: Material[];
        used: Material[];
        loading: boolean;
        error: string | null;
        pagination: {
            available: {
                currentPage: number;
                totalPages: number;
                totalItems: number;
                hasNextPage: boolean;
                hasPrevPage: boolean;
            };
            used: {
                currentPage: number;
                totalPages: number;
                totalItems: number;
                hasNextPage: boolean;
                hasPrevPage: boolean;
            };
        };
    }>({
        available: [],
        used: [],
        loading: false,
        error: null,
        pagination: {
            available: {
                currentPage: 1,
                totalPages: 1,
                totalItems: 0,
                hasNextPage: false,
                hasPrevPage: false
            },
            used: {
                currentPage: 1,
                totalPages: 1,
                totalItems: 0,
                hasNextPage: false,
                hasPrevPage: false
            }
        }
    });

    const [miniSections, setMiniSections] = useState<Section[]>([]);
    const [showAddSectionModal, setShowAddSectionModal] = useState(false);
    const [newSectionName, setNewSectionName] = useState('');
    const [newSectionDesc, setNewSectionDesc] = useState('');
    const [isAddingMaterial, setIsAddingMaterial] = useState(false);
    const [isAddingMaterialUsage, setIsAddingMaterialUsage] = useState(false);
    const [sectionCompleted, setSectionCompleted] = useState(false);
    const [miniSectionCompletions, setMiniSectionCompletions] = useState<{ [key: string]: boolean }>({});
    const [isUpdatingCompletion, setIsUpdatingCompletion] = useState(false);
    const [generatingReport, setGeneratingReport] = useState(false);
    const [generatingStockReport, setGeneratingStockReport] = useState(false);
    const [currentUserType, setCurrentUserType] = useState<string>('staff'); // Track current user type
    const [showCompletionConfirmModal, setShowCompletionConfirmModal] = useState(false);

    // Ref to track last completion toggle time per mini-section (for debouncing)
    const lastToggleTimesRef = useRef<{ [key: string]: number }>({});
    const DEBOUNCE_DELAY = 500; // 500ms debounce

    // Track loading state per mini-section
    const [miniSectionLoadingStates, setMiniSectionLoadingStates] = useState<{ [key: string]: boolean }>({});

    // Low stock alert system
    const [lowStockThreshold, setLowStockThreshold] = useState(10); // Default 10% threshold
    const [ignoredMaterials, setIgnoredMaterials] = useState<string[]>([]);
    const [lowStockMaterials, setLowStockMaterials] = useState<any[]>([]);
    const [showLowStockAlert, setShowLowStockAlert] = useState(false);
    const [alertDismissedAt, setAlertDismissedAt] = useState<number | null>(null);

    // Draggable position for the floating low-stock alert button.
    // The resting position lives ENTIRELY in Animated.ValueXY (never React state) so that
    // flattening a finished drag/snap into the new resting spot and zeroing the live pan
    // offset happen as two synchronous Animated updates with no React re-render gap between
    // them — that gap was what caused the button to flash back to its old spot.
    const STOCK_BUTTON_SIZE = 50;
    const STOCK_BUTTON_MARGIN = 16;
    const { width: SCREEN_WIDTH, height: SCREEN_HEIGHT } = Dimensions.get('window');
    const STOCK_BUTTON_DEFAULT_POS = { x: SCREEN_WIDTH - STOCK_BUTTON_SIZE - 20, y: SCREEN_HEIGHT - 150 };
    const stockButtonPosRef = useRef(STOCK_BUTTON_DEFAULT_POS);
    const stockButtonBase = useRef(new Animated.ValueXY(STOCK_BUTTON_DEFAULT_POS)).current;
    const stockButtonPan = useRef(new Animated.ValueXY()).current;

    // Track section completion status for button disabling
    useEffect(() => {
        // Buttons are disabled when section is completed
        // No logging needed - just tracking state
    }, [sectionCompleted]);

    // Reload mini-section completion status when mini-sections change
    useEffect(() => {
        if (miniSections.length > 0 && isMountedRef.current) {
            // Clear any existing timeout
            if (completionLoadTimeoutRef.current) {
                clearTimeout(completionLoadTimeoutRef.current);
            }

            // Small delay to ensure mini-sections are properly set
            completionLoadTimeoutRef.current = setTimeout(() => {
                if (isMountedRef.current) {
                    loadMiniSectionCompletionStatus();
                }
            }, 200);
        }

        // Cleanup function for this effect
        return () => {
            if (completionLoadTimeoutRef.current) {
                clearTimeout(completionLoadTimeoutRef.current);
                completionLoadTimeoutRef.current = null;
            }
        };
    }, [miniSections]);

    const cardAnimations = useRef<Animated.Value[]>([]).current;
    const scrollViewRef = useRef<ScrollView>(null);
    const isMountedRef = useRef(true);
    const isLoadingRef = useRef(false);

    // Ref to track completion load timeout for cleanup
    const completionLoadTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

    // Loading animations for material operations
    const materialLoadingAnimation = useRef(new Animated.Value(0)).current;
    const usageLoadingAnimation = useRef(new Animated.Value(0)).current;

    // Smoothly animates the next layout pass (height/opacity changes from expand/collapse,
    // progress bar width changes, chevron rotation, etc.) instead of having content snap into
    // place instantly. Chevron rotation is driven by a plain style change (not a separate
    // Animated.Value) so it animates on the exact same commit/clock as the layout change —
    // using two independent animation engines made them drift out of sync with each other.
    const animateLayout = () => {
        LayoutAnimation.configureNext(LayoutAnimation.create(260, LayoutAnimation.Types.easeInEaseOut, LayoutAnimation.Properties.opacity));
    };

    const toggleActivePhasePanel = () => {
        animateLayout();
        setIsActivePhasePanelExpanded(prev => !prev);
    };

    const toggleSubPhaseSection = () => {
        animateLayout();
        setIsSubPhaseSectionExpanded(prev => !prev);
    };

    // Entrance animation for the "Next Phase" celebration modal
    const nextPhaseModalScale = useRef(new Animated.Value(0.85)).current;
    const nextPhaseModalOpacity = useRef(new Animated.Value(0)).current;
    useEffect(() => {
        if (nextPhaseSuggestion) {
            nextPhaseModalScale.setValue(0.85);
            nextPhaseModalOpacity.setValue(0);
            Animated.parallel([
                Animated.spring(nextPhaseModalScale, { toValue: 1, useNativeDriver: true, friction: 7, tension: 70 }),
                Animated.timing(nextPhaseModalOpacity, { toValue: 1, duration: 200, useNativeDriver: true }),
            ]).start();
        }
    }, [nextPhaseSuggestion]);

    // Quick self-dismissing "progress updated" success animation, shown on every
    // 0/25/50/75/100% tap (100% on a plain phase defers to the Next Phase modal instead).
    const [progressToast, setProgressToast] = useState<{ message: string } | null>(null);
    const progressToastScale = useRef(new Animated.Value(0.4)).current;
    const progressToastOpacity = useRef(new Animated.Value(0)).current;
    const progressToastCheckScale = useRef(new Animated.Value(0)).current;
    useEffect(() => {
        if (progressToast) {
            progressToastScale.setValue(0.4);
            progressToastOpacity.setValue(0);
            progressToastCheckScale.setValue(0);
            Animated.sequence([
                Animated.parallel([
                    Animated.spring(progressToastScale, { toValue: 1, useNativeDriver: true, friction: 6, tension: 90 }),
                    Animated.timing(progressToastOpacity, { toValue: 1, duration: 160, useNativeDriver: true }),
                    Animated.spring(progressToastCheckScale, { toValue: 1, useNativeDriver: true, friction: 5, tension: 120, delay: 80 }),
                ]),
                Animated.delay(800),
                Animated.timing(progressToastOpacity, { toValue: 0, duration: 220, useNativeDriver: true }),
            ]).start(() => setProgressToast(null));
        }
    }, [progressToast]);

    // Function to start material loading animation
    const startMaterialLoadingAnimation = () => {
        setIsAddingMaterial(true);
        Animated.loop(
            Animated.timing(materialLoadingAnimation, {
                toValue: 1,
                duration: 1000,
                useNativeDriver: true,
            })
        ).start();
    };

    // Function to stop material loading animation
    const stopMaterialLoadingAnimation = () => {
        setIsAddingMaterial(false);
        materialLoadingAnimation.stopAnimation();
        materialLoadingAnimation.setValue(0);
    };

    // Function to start usage loading animation
    const startUsageLoadingAnimation = () => {
        setIsAddingMaterialUsage(true);
        Animated.loop(
            Animated.timing(usageLoadingAnimation, {
                toValue: 1,
                duration: 1000,
                useNativeDriver: true,
            })
        ).start();
    };

    // Function to stop usage loading animation
    const stopUsageLoadingAnimation = () => {
        setIsAddingMaterialUsage(false);
        usageLoadingAnimation.stopAnimation();
        usageLoadingAnimation.setValue(0);
    };

    // Helper function to get user data
    const getUserData = async () => {
        try {
            const userDetailsString = await AsyncStorage.getItem("user");
            // userType also lives in its own key (set at login) — used as a
            // fallback so admin actions are correctly excluded from their own
            // push notifications even if the stored user object lacks it.
            const storedUserType = await AsyncStorage.getItem("userType");
            if (userDetailsString) {
                const userData = safeJsonParse(userDetailsString, {}) as any;

                // Build full name from firstName and lastName, or fallback to name/username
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

                return {
                    userId: userData._id || userData.id || userData.clientId || 'unknown',
                    fullName: fullName,
                    userType: userData.userType || storedUserType || 'staff', // Include userType, default to 'staff'
                };
            }
        } catch (error) {
            console.error('Error getting user data:', error);
        }
        return {
            userId: 'unknown',
            fullName: 'Unknown User',
            userType: 'staff', // Default to 'staff'
        };
    };

    // Fetches the tracker for ONE specific mini-section — trackers are no longer shared
    // across mini-sections, so this must be re-run whenever the selected mini-section changes.
    const fetchTracker = async (miniSectionId: string) => {
        if (!miniSectionId) return;
        setLoadingTracker(true);
        try {
            const data = await constructionTrackerService.getTracker(miniSectionId);
            setTracker(data);
        } catch (err: any) {
            setTracker(null);
        } finally {
            setLoadingTracker(false);
        }
    };

    const fetchMaterials = async (page: number = 1, limit: number = MATERIALS_FETCH_LIMIT, forceRefresh: boolean = false) => {
        if (!projectId) {
            return;
        }

        try {
            const clientId = await getClientId();
            if (!clientId) {
                throw new Error('Client ID not available');
            }

            console.log('🔄 Fetching materials - Page:', page, 'Force Refresh:', forceRefresh);

            setMaterials(prev => ({ ...prev, loading: true, error: null }));

            const baseParams = {
                projectId,
                clientId,
                page,
                limit,
                sortBy: 'createdAt', // Primary sort: creation date
                sortOrder: 'desc',   // Descending = newest first (most recent at top)
                // ✅ CACHE BUSTING: Add timestamp when force refresh is requested
                ...(forceRefresh ? { _t: Date.now() } : {})
            };

            console.log('📋 Base params:', baseParams);

            // ✅ CRITICAL FIX: Apply consistent filtering to both available and used materials
            // This ensures total imported calculations are consistent across all sections

            // ✅ Validate miniSectionId before adding to params
            const isValidMiniSectionId = selectedMiniSection &&
                selectedMiniSection !== 'all-sections' &&
                selectedMiniSection !== 'default-section' &&
                isValidMongoId(selectedMiniSection);

            console.log('🔍 Mini-section validation:', {
                selectedMiniSection,
                isValidMiniSectionId,
                isMongoId: selectedMiniSection ? isValidMongoId(selectedMiniSection) : false
            });

            // ✅ Compute ALL aliases for this section
            const sectionAliases = [...new Set([
                sectionId,
                ...miniSections.map(s => s.mainSectionDetails?.sectionId),
                ...miniSections.map(s => (s as any).sectionId)
            ])].filter(id => id && String(id).length === 24);

            // ✅ SOLUTION: Apply PROJECT-WIDE fetching for consistent totals
            // For calculating consistent totals, we need project-wide data
            const availableParams = {
                ...baseParams,
                // Used-up batches that still have money due, so their card can still be paid.
                // Only this screen asks for them (payments plan, D3 and rule E).
                includeUsedUp: 1,
                // ✅ FETCH PROJECT-WIDE available materials for consistent total calculations
                // Remove section filtering to get complete picture
            };

            const usedParams = {
                ...baseParams,
                // ✅ FETCH PROJECT-WIDE used materials for consistent total calculations
                // Remove section filtering to get complete picture
                // Note: Mini-section filtering for display is handled in the UI layer
            };

            console.log('📦 Available params:', availableParams);
            console.log('🔧 Used params:', usedParams);

            // Every page of both lists, before grouping: a material's batches can be on
            // different pages, and grouping only page 1 would make a card's due too low.
            // The shared loader throws instead of returning part of a list.
            // (It sets page and limit itself.)
            const [availableMaterialsArray, usedMaterialsArray] = await Promise.all([
                fetchAllMaterialPages('/api/material', availableParams),
                fetchAllMaterialPages('/api/material-usage', usedParams),
            ]);
            console.log('📦 Available materials count:', availableMaterialsArray.length);
            console.log('🔧 Used materials count:', usedMaterialsArray.length);

            // ✅ LOG FIRST FEW MATERIALS TO VERIFY SORT ORDER
            if (availableMaterialsArray.length > 0) {
                availableMaterialsArray.slice(0, 3).forEach((m: any, idx: number) => {
                });
            }

            // Transform materials to match existing interface
            // ✅ IMPORTANT: Transformation preserves API order (newest first from backend)
            const transformedAvailable = availableMaterialsArray.map((material: any, index: number) => {
                const { icon, color } = getMaterialIconAndColor(material.name);

                // ✅ CRITICAL FIX: Properly extract per-unit cost from API response
                let perUnitCost = 0;
                const quantity = material.qnt || 0;
                const totalCost = material.totalCost || 0;

                // Priority 1: Use perUnitCost if available
                if (material.perUnitCost !== undefined && material.perUnitCost !== null && !isNaN(Number(material.perUnitCost))) {
                    perUnitCost = Number(material.perUnitCost);
                }
                // Priority 2: Calculate from totalCost / quantity
                else if (totalCost > 0 && quantity > 0) {
                    perUnitCost = totalCost / quantity;
                }
                // Priority 3: Use cost field if available (legacy support)
                else if (material.cost !== undefined && material.cost !== null && !isNaN(Number(material.cost))) {
                    perUnitCost = Number(material.cost);
                }

                return {
                    id: (page - 1) * limit + index + 1,
                    _id: material._id,
                    name: material.name,
                    quantity: quantity,
                    unit: material.unit,
                    price: perUnitCost, // ✅ CRITICAL: This is per-unit cost, NOT total cost
                    perUnitCost: perUnitCost, // ✅ Store per-unit cost explicitly
                    totalCost: totalCost, // ✅ Store total cost for reference
                    date: material.createdAt || material.addedAt || new Date().toISOString(),
                    icon,
                    color,
                    specs: material.specs || {},
                    sectionId: material.sectionId,
                    miniSectionId: material.miniSectionId,
                    contractor_name: material.contractor_name || undefined, // ✅ Pre-fill vendor in Add Stock modal
                    // Keep undefined when never recorded, so the card shows no payment badge
                    paymentStatus: material.paymentStatus, // ✅ Vendor payment state (undefined if not recorded)
                    amountPaid: material.amountPaid !== undefined ? Number(material.amountPaid) : undefined,
                    // Original bill, set by the server once stock moved to or from another site.
                    // Missing on the old server; the due then falls back to totalCost.
                    billAmount: material.billAmount ?? undefined,
                    // Vendor bill from the Add Material payment step. Both stay undefined
                    // for batches added without a bill, so the card shows no bill section.
                    billingDate: material.billingDate || undefined,
                    billImages: Array.isArray(material.billImages) && material.billImages.length > 0
                        ? material.billImages
                        : undefined,
                    // Live payment-commitment status/date for this batch, attached by the
                    // GET /api/material response; null/undefined when none is open.
                    commitment: material.commitment || undefined,
                    createdAt: material.createdAt,
                    addedAt: material.addedAt
                };
            });

            const transformedUsed = usedMaterialsArray.map((material: any, index: number) => {
                const { icon, color } = getMaterialIconAndColor(material.name);

                // ✅ CRITICAL FIX: Properly extract per-unit cost from API response
                let perUnitCost = 0;
                const quantity = material.qnt || 0;
                const totalCost = material.totalCost || 0;

                // Priority 1: Use perUnitCost if available
                if (material.perUnitCost !== undefined && material.perUnitCost !== null && !isNaN(Number(material.perUnitCost))) {
                    perUnitCost = Number(material.perUnitCost);
                }
                // Priority 2: Calculate from totalCost / quantity
                else if (totalCost > 0 && quantity > 0) {
                    perUnitCost = totalCost / quantity;
                }
                // Priority 3: Use cost field if available (legacy support)
                else if (material.cost !== undefined && material.cost !== null && !isNaN(Number(material.cost))) {
                    perUnitCost = Number(material.cost);
                }

                return {
                    id: (page - 1) * limit + index + 1000,
                    _id: material._id,
                    name: material.name,
                    quantity: quantity,
                    unit: material.unit,
                    price: perUnitCost, // ✅ CRITICAL: This is per-unit cost, NOT total cost
                    perUnitCost: perUnitCost, // ✅ Store per-unit cost explicitly
                    totalCost: totalCost, // ✅ Store total cost for reference
                    date: material.createdAt || material.addedAt || new Date().toISOString(),
                    icon,
                    color,
                    specs: material.specs || {},
                    sectionId: material.sectionId,
                    miniSectionId: material.miniSectionId,
                    contractor_name: material.contractor_name || undefined, // ✅ Pass contractor_name for vendor pre-fill
                    // Keep undefined when never recorded, so the card shows no payment badge
                    paymentStatus: material.paymentStatus, // ✅ Vendor payment state (undefined if not recorded)
                    amountPaid: material.amountPaid !== undefined ? Number(material.amountPaid) : undefined,
                    // Which construction phase this usage was recorded against (undefined for
                    // usage recorded before phase-tagging existed, or if untaggable)
                    phaseId: material.phaseId || undefined,
                    phaseName: material.phaseName || undefined,
                    // What work this usage was for (Step 19): a label only
                    work: (material as any).work || undefined,
                    createdAt: material.createdAt,
                    addedAt: material.addedAt
                };
            });

            // ✅ ENHANCED: Smart pagination extraction with multiple fallback strategies
            const extractPagination = (data: any, defaultPage: number, materialsArray: any[]) => {

                let currentPage = defaultPage;
                let totalPages = 1;
                let totalItems = 0;
                let hasNextPage = false;
                let hasPrevPage = false;

                // Strategy 1: Check for nested pagination object (BACKEND USES THIS)
                if (data.pagination) {
                    currentPage = data.pagination.currentPage || data.pagination.page || defaultPage;
                    totalPages = data.pagination.totalPages || data.pagination.pages || 1;
                    totalItems = data.pagination.totalItems || data.pagination.total || data.pagination.count || 0;
                    hasNextPage = data.pagination.hasNextPage ?? data.pagination.hasNext ?? (currentPage < totalPages);
                    hasPrevPage = data.pagination.hasPrevPage ?? data.pagination.hasPrev ?? (currentPage > 1);

                }
                // Strategy 2: Check for meta object
                else if (data.meta) {
                    currentPage = data.meta.currentPage || data.meta.page || defaultPage;
                    totalPages = data.meta.totalPages || data.meta.pages || 1;
                    totalItems = data.meta.totalItems || data.meta.total || data.meta.count || 0;
                    hasNextPage = data.meta.hasNextPage ?? data.meta.hasNext ?? (currentPage < totalPages);
                    hasPrevPage = data.meta.hasPrevPage ?? data.meta.hasPrev ?? (currentPage > 1);
                }
                // Strategy 3: Check for root-level pagination fields
                else if (data.currentPage || data.totalPages || data.page || data.pages) {
                    currentPage = data.currentPage || data.page || defaultPage;
                    totalPages = data.totalPages || data.pages || 1;
                    totalItems = data.totalItems || data.total || data.count || 0;
                    hasNextPage = data.hasNextPage ?? data.hasNext ?? (currentPage < totalPages);
                    hasPrevPage = data.hasPrevPage ?? data.hasPrev ?? (currentPage > 1);
                }
                // Strategy 4: Fallback - Calculate from materials count
                else {

                    if (materialsArray.length === limit) {
                        // Got a full page - assume there might be more
                        totalPages = defaultPage + 1;
                        totalItems = materialsArray.length * totalPages;
                        hasNextPage = true;
                    } else if (materialsArray.length > 0) {
                        // Got partial page - this is likely the last page
                        totalPages = defaultPage;
                        totalItems = (defaultPage - 1) * limit + materialsArray.length;
                        hasNextPage = false;
                    } else {
                        // No materials - single empty page
                        totalPages = 1;
                        totalItems = 0;
                        hasNextPage = false;
                    }

                    hasPrevPage = defaultPage > 1;
                }

                // Strategy 5: Override if API says 1 page but we have a full page
                if (totalPages === 1 && materialsArray.length === limit) {
                    totalPages = 2;
                    totalItems = Math.max(totalItems, materialsArray.length * 2);
                    hasNextPage = true;
                }

                const result = {
                    currentPage,
                    totalPages,
                    totalItems,
                    hasNextPage,
                    hasPrevPage
                };


                return result;
            };

            // The whole list is loaded, so it is one page
            const wholeList = (count: number) => ({ pagination: { currentPage: 1, totalPages: 1, totalItems: count, hasNextPage: false, hasPrevPage: false } });
            const availablePagination = extractPagination(wholeList(transformedAvailable.length), 1, []);
            const usedPagination = extractPagination(wholeList(transformedUsed.length), 1, []);


            // ✅ VERIFY SORT ORDER: Log first material to confirm newest is at top
            if (transformedAvailable.length > 0) {
                const firstMaterial = transformedAvailable[0];
            }

            setMaterials(prev => ({
                ...prev,
                available: transformedAvailable,
                used: transformedUsed,
                loading: false,
                pagination: {
                    available: availablePagination,
                    used: usedPagination
                }
            }));


        } catch (error: any) {
            console.error(`\n❌ ERROR FETCHING MATERIALS:`);
            console.error(`   Message: ${error?.message}`);

            const errorMessage = error?.message || 'Failed to load materials';

            setMaterials(prev => ({
                ...prev,
                available: [],
                used: [],
                loading: false,
                error: errorMessage
            }));

            toast.error(errorMessage);
        }
    };

    const reloadMaterials = async (page: number = 1, forceRefresh: boolean = true) => {
        // Always force refresh by default to avoid cache issues
        await fetchMaterials(page, MATERIALS_FETCH_LIMIT, forceRefresh);
    };

    // ─── Construction Tracker Phase Handlers ────────────────────────────────

    const getActiveMiniSection = () => {
        if (!selectedMiniSection) return null;
        return miniSections.find(s => s._id === selectedMiniSection) || null;
    };

    // tracker is already scoped to the selected mini-section's own data — no section lookup needed.
    const getActivePhaseForMiniSection = (): Phase | null => {
        const miniSec = getActiveMiniSection();
        if (!tracker || tracker.phases.length === 0) return null;
        if (!miniSec) return null;

        if (miniSec.activePhaseId) {
            return tracker.phases.find(p => p._id === miniSec.activePhaseId) || null;
        }

        // Foundation defaults to Excavation
        const sectionLower = (miniSec.name || (tracker as any).sectionName || '').toLowerCase();
        if (sectionLower.includes('foundation')) {
            return tracker.phases.find(p => p.name.toLowerCase() === 'excavation') || tracker.phases[0];
        }

        // All other sections: default to first phase containing "column" or fallback to first phase
        const defaultPhase = tracker.phases.find(p =>
            p.name.toLowerCase().includes('column')
        ) || tracker.phases[0];

        return defaultPhase || null;
    };

    // Persist the mini-section → phase link locally (no backend support for this field yet)
    const persistMiniSectionPhaseLink = async (miniSectionId: string, phaseId: string) => {
        await apiClient.put(`/api/mini-section?id=${miniSectionId}`, {
            activePhaseId: phaseId || null,
        });
    };

    const handleLinkPhase = async (phaseId: string, options?: { force?: boolean }) => {
        const miniSec = getActiveMiniSection();
        if (!miniSec) {
            toast.error('Please select a slab first');
            return;
        }

        const targetPhase = tracker?.phases.find(p => p._id === phaseId);
        // Only gate on the mini-section's own EXPLICITLY-chosen phase — if it's never been
        // linked, getActivePhaseForMiniSection() still returns a real phase (e.g. "Column
        // Work") purely as a display default, which must not be treated as a deliberate
        // choice the user needs to "finish" before picking anything else.
        const hasExplicitPhaseLink = !!miniSec.activePhaseId;
        const currentPhase = hasExplicitPhaseLink ? getActivePhaseForMiniSection() : null;

        // Sequential-order guard: block jumping ahead to a later phase while the current one
        // isn't finished yet — unless the user explicitly overrode it via swipe (force: true).
        if (
            phaseId &&
            !options?.force &&
            currentPhase &&
            targetPhase &&
            targetPhase.order > currentPhase.order &&
            currentPhase.status !== 'COMPLETED'
        ) {
            toast.error(
                `Finish "${currentPhase.name}" before moving to "${targetPhase.name}". Swipe the phase left to switch anyway.`
            );
            return;
        }

        const previousActivePhase = getActivePhaseForMiniSection();

        try {
            await persistMiniSectionPhaseLink(miniSec._id, phaseId);
            // Update local miniSections state
            setMiniSections(prev => prev.map(s =>
                s._id === miniSec._id ? { ...s, activePhaseId: phaseId || undefined } : s
            ));

            // Mark the newly selected phase as started (NOT_STARTED -> IN_PROGRESS) the moment it's picked.
            if (phaseId && targetPhase && targetPhase.status === 'NOT_STARTED' && tracker) {
                try {
                    const result = await constructionTrackerService.updatePhase({
                        miniSectionId: tracker.miniSectionId,
                        phaseId,
                        status: 'IN_PROGRESS',
                    });
                    animateLayout();
                    setTracker(prev => {
                        if (!prev) return prev;
                        return {
                            ...prev,
                            overallProgress: result.overallProgress,
                            phases: prev.phases.map(ph => ph._id === phaseId ? result.phase : ph),
                        };
                    });
                } catch (startErr) {
                    console.error('❌ Error marking phase as started:', startErr);
                    // Non-critical — the phase link itself still succeeded.
                }
            }

            if (phaseId) {
                toast.success(
                    options?.force
                        ? `Switched to "${targetPhase?.name || 'phase'}"`
                        : `Linked to phase: ${targetPhase?.name || 'Phase'}`
                );
            } else {
                toast.success('Phase unlinked');
            }

            logPhaseChanged(
                projectId,
                projectName,
                sectionId,
                sectionName,
                miniSec._id,
                miniSec.name,
                previousActivePhase?.name || null,
                targetPhase?.name || null
            ).catch(() => { });

            setShowPhaseSelectorModal(false);
        } catch (err: any) {
            console.error('❌ Error linking phase:', err);
            toast.error('Failed to link phase');
        }
    };

    // Auto-initialize the SELECTED mini-section's own construction tracker if it doesn't
    // exist yet. Returns the tracker object directly so callers don't rely on stale state.
    const ensureTrackerExists = async (): Promise<ConstructionTracker | null> => {
        const miniSec = getActiveMiniSection();
        if (!miniSec || !projectId || !projectName || !sectionName) return null;

        // Fast path: tracker already loaded and already belongs to this exact mini-section
        if (tracker && tracker.miniSectionId === miniSec._id) return tracker;

        try {
            setSavingSubPhase('init-tracker');
            // Builds this mini-section's own phases on demand (per slabwork.md's phase
            // template) if it doesn't have a tracker yet — never shared with siblings.
            const updatedTracker = await constructionTrackerService.ensureTracker(miniSec._id, projectId, projectName, sectionName);
            setTracker(updatedTracker);
            return updatedTracker;
        } catch {
            toast.error('Could not initialize the construction tracker. Please try again.');
            return null;
        } finally {
            setSavingSubPhase(null);
        }
    };

    // Sets a phase's own progress directly (for phases with no sub-phase breakdown).
    // Reaching 100% surfaces the "Next Phase" suggestion modal instead of auto-advancing —
    // the user explicitly chooses to Select or Skip from there.
    const updatePhaseProgress = async (phase: Phase, newProgress: number) => {
        if (!tracker) return;
        const wasCompleted = phase.status === 'COMPLETED';
        setSavingSubPhase(phase._id);
        try {
            const newStatus: PhaseStatus =
                newProgress === 100 ? 'COMPLETED' : newProgress === 0 ? 'NOT_STARTED' : 'IN_PROGRESS';
            const result = await constructionTrackerService.updatePhase({
                miniSectionId: tracker.miniSectionId,
                phaseId: phase._id,
                progress: newProgress,
                status: newStatus,
            });

            animateLayout();
            setTracker(prev => {
                if (!prev) return prev;
                return {
                    ...prev,
                    overallProgress: result.overallProgress,
                    phases: prev.phases.map(ph => ph._id === phase._id ? result.phase : ph),
                };
            });

            const progressMiniSec = getActiveMiniSection();
            if (progressMiniSec) {
                logPhaseProgressUpdated(
                    projectId,
                    projectName,
                    sectionId,
                    sectionName,
                    progressMiniSec._id,
                    progressMiniSec.name,
                    phase.name,
                    phase.progress,
                    newProgress
                ).catch(() => { });
            }

            if (newProgress === 100 && !wasCompleted) {
                // Reaching 100% for the first time hands off to the Next Phase modal —
                // that's already a celebration animation, so skip the quick toast here.
                setNextPhaseSuggestion({ completedPhaseName: phase.name });
            } else {
                setProgressToast({ message: `${phase.name} updated to ${newProgress}%` });
            }
        } catch {
            toast.error('Failed to update phase progress');
        } finally {
            setSavingSubPhase(null);
        }
    };

    const closeNextPhaseSuggestion = () => {
        setNextPhaseSuggestion(null);
        setCustomPhaseName('');
    };

    const [customPhaseName, setCustomPhaseName] = React.useState('');

    const addPhaseToTracker = async (phaseName: string) => {
        const miniSec = getActiveMiniSection();
        if (!miniSec?._id) { toast.error('No section selected'); return; }
        try {
            const updated = await constructionTrackerService.addPhase(miniSec._id, phaseName);
            setTracker(updated);
            // Auto-select the newly added phase
            const newPhase = updated.phases[updated.phases.length - 1];
            if (newPhase) await handleLinkPhase(newPhase._id, { force: true });
            toast.success(`"${phaseName}" added`);
        } catch (err: any) {
            toast.error(err?.message || 'Failed to add phase');
        } finally {
            closeNextPhaseSuggestion();
        }
    };

    const selectPhaseFromSuggestion = async (phaseId: string) => {
        setNextPhaseSuggestion(null);
        await handleLinkPhase(phaseId, { force: true });
    };


    const updateSubPhaseProgress = async (phase: Phase, subPhase: SubPhase, newProgress: number) => {
        if (!tracker) return;
        setSavingSubPhase(subPhase._id);
        try {
            const newStatus: PhaseStatus =
                newProgress === 100 ? 'COMPLETED' : newProgress === 0 ? 'NOT_STARTED' : 'IN_PROGRESS';
            const result = await constructionTrackerService.updatePhase({
                miniSectionId: tracker.miniSectionId,
                phaseId: phase._id,
                subPhases: [{ id: subPhase._id, progress: newProgress, status: newStatus }],
            });
            // Update tracker state locally — animate the progress bar width change smoothly
            animateLayout();
            setTracker(prev => {
                if (!prev) return prev;
                return {
                    ...prev,
                    overallProgress: result.overallProgress,
                    phases: prev.phases.map(ph => ph._id === phase._id ? result.phase : ph),
                };
            });
            const subPhaseMiniSec = getActiveMiniSection();
            if (subPhaseMiniSec) {
                logSubPhaseProgressUpdated(
                    projectId,
                    projectName,
                    sectionId,
                    sectionName,
                    subPhaseMiniSec._id,
                    subPhaseMiniSec.name,
                    phase.name,
                    subPhase.name,
                    subPhase.progress,
                    newProgress
                ).catch(() => { });
            }

            setProgressToast({
                message: newProgress === 100 ? `${subPhase.name} completed!` : `${subPhase.name} updated to ${newProgress}%`,
            });
        } catch {
            toast.error('Failed to update sub-phase');
        } finally {
            setSavingSubPhase(null);
        }
    };

    const ignoreMaterial = async (materialKey: string, materialName: string) => {
        // Optimistic update so the UI reacts immediately.
        setIgnoredMaterials(prev => prev.includes(materialKey) ? prev : [...prev, materialKey]);
        setLowStockMaterials(prev => prev.filter(item => item.materialKey !== materialKey));

        try {
            // Persisted server-side (on the project) so the dismissal is shared
            // across every device viewing this project, not just this one.
            const response = await apiClient.post('/api/material/ignore', {
                projectId,
                materialKey,
            });
            const ignored = response.data?.data?.ignoredLowStockMaterials;
            if (Array.isArray(ignored)) {
                setIgnoredMaterials(ignored);
            }

            toast.success(`${materialName} will no longer show low stock alerts`);
        } catch (error) {
            console.error('❌ Error ignoring material:', error);
            // Roll back the optimistic update since the server didn't persist it
            setIgnoredMaterials(prev => prev.filter(key => key !== materialKey));
            toast.error('Failed to ignore material');
        }
    };

    // Function to load ignored materials from the server (shared across devices)
    const loadIgnoredMaterials = async () => {
        try {
            const response = await apiClient.get(`/api/material/ignore?projectId=${projectId}`);
            const ignored = response.data?.data?.ignoredLowStockMaterials;
            setIgnoredMaterials(Array.isArray(ignored) ? ignored : []);
        } catch (error) {
            console.error('❌ Error loading ignored materials:', error);
        }
    };

    // ✅ NEW: Function to load alert dismissal timestamp
    const loadAlertDismissalTime = async () => {
        try {
            const stored = await AsyncStorage.getItem(`low_stock_alert_dismissed_${projectId}`);
            if (stored) {
                const dismissedAt = parseInt(stored, 10);
                setAlertDismissedAt(dismissedAt);
            }
        } catch (error) {
            console.error('❌ Error loading alert dismissal time:', error);
        }
    };

    // ✅ NEW: Function to check if alert should be shown (15 hours have passed)
    const shouldShowAlert = () => {
        if (!alertDismissedAt) {
            // Never dismissed before, can show
            return true;
        }

        const now = Date.now();
        const fifteenHoursInMs = 15 * 60 * 60 * 1000; // 15 hours in milliseconds
        const timeSinceDismissal = now - alertDismissedAt;

        const shouldShow = timeSinceDismissal >= fifteenHoursInMs;

        if (!shouldShow) {
            const remainingTime = fifteenHoursInMs - timeSinceDismissal;
            const remainingHours = Math.floor(remainingTime / (60 * 60 * 1000));
            const remainingMinutes = Math.floor((remainingTime % (60 * 60 * 1000)) / (60 * 1000));
        }

        return shouldShow;
    };

    // ✅ UPDATED: Function to dismiss popup only (icon remains visible)
    const dismissAlertFor15Hours = async () => {
        try {
            const now = Date.now();
            await AsyncStorage.setItem(`low_stock_alert_dismissed_${projectId}`, now.toString());
            setAlertDismissedAt(now);
            setShowLowStockAlert(false);

            const nextAlertTime = new Date(now + (15 * 60 * 60 * 1000));
        } catch (error) {
            console.error('❌ Error dismissing alert:', error);
        }
    };

    // Load the user's last-dropped position for the draggable low-stock button
    const loadStockButtonPosition = async () => {
        try {
            const stored = await AsyncStorage.getItem('low_stock_button_position');
            if (stored) {
                const pos = safeJsonParse(stored, null) as { x: number; y: number } | null;
                if (pos && typeof pos.x === 'number' && typeof pos.y === 'number') {
                    stockButtonPosRef.current = pos;
                    stockButtonBase.setValue(pos);
                }
            }
        } catch (error) {
            console.error('❌ Error loading low-stock button position:', error);
        }
    };

    const clamp = (value: number, min: number, max: number) => Math.min(Math.max(value, min), max);

    // Native-driven so the drag runs entirely on the UI thread — keeps it smooth
    // regardless of how busy the JS thread is on this large component.
    const handleStockButtonGestureEvent = Animated.event(
        [{ nativeEvent: { translationX: stockButtonPan.x, translationY: stockButtonPan.y } }],
        { useNativeDriver: true }
    );

    const handleStockButtonStateChange = (event: any) => {
        const { state, translationX, translationY } = event.nativeEvent;
        // A plain tap (no real movement) never crosses the pan's activation threshold, so
        // it reports FAILED/CANCELLED instead of END — treat all three as a release.
        if (state !== State.END && state !== State.FAILED && state !== State.CANCELLED) return;

        const distance = Math.sqrt(translationX * translationX + translationY * translationY);

        // Where the button was actually dropped (pre-snap), clamped only vertically —
        // horizontally it always snaps to whichever side edge is nearer.
        const droppedX = stockButtonPosRef.current.x + translationX;
        const droppedY = clamp(stockButtonPosRef.current.y + translationY, STOCK_BUTTON_MARGIN, SCREEN_HEIGHT - STOCK_BUTTON_SIZE - STOCK_BUTTON_MARGIN);
        const isNearLeftEdge = droppedX + STOCK_BUTTON_SIZE / 2 < SCREEN_WIDTH / 2;
        const targetPos = {
            x: isNearLeftEdge ? STOCK_BUTTON_MARGIN : SCREEN_WIDTH - STOCK_BUTTON_SIZE - STOCK_BUTTON_MARGIN,
            y: droppedY,
        };

        // Animate the live pan value the rest of the way to the snapped edge position —
        // smooth glide instead of an instant jump — then flatten it into the base position.
        Animated.spring(stockButtonPan, {
            toValue: { x: targetPos.x - stockButtonPosRef.current.x, y: targetPos.y - stockButtonPosRef.current.y },
            useNativeDriver: true,
            friction: 8,
            tension: 60,
        }).start(() => {
            // Both are direct Animated.Value writes (not React state) so they land in the
            // same frame — no gap where the base is still old but the pan has already reset.
            stockButtonPosRef.current = targetPos;
            stockButtonBase.setValue(targetPos);
            stockButtonPan.setValue({ x: 0, y: 0 });
            AsyncStorage.setItem('low_stock_button_position', JSON.stringify(targetPos)).catch(() => { });
        });

        // A near-zero-movement release is a tap, not a drag — open the alert.
        if (distance < 6) {
            setShowLowStockAlert(true);
        }
    };

    // Helper function to validate MongoDB ObjectId
    const isValidMongoId = (id: string) => {
        return /^[0-9a-fA-F]{24}$/.test(id);
    };

    // A section can be stored under more than one ID (the project's section `_id` vs the
    // `sectionId` the mini-sections point at). Usage is SAVED with the mini-section's
    // `mainSectionDetails.sectionId` (see handleAddMaterialUsage), which can differ from
    // the route's `sectionId` — so matching usage against the route ID alone hides it.
    // A usage entry belongs to this section if its sectionId is any known alias of this
    // section, OR it was recorded against one of this section's mini-sections.
    const sectionAliasSet = new Set(
        [
            sectionId,
            ...miniSections.map(s => s.mainSectionDetails?.sectionId),
            ...miniSections.map(s => (s as any).sectionId),
        ]
            .filter(Boolean)
            .map(id => String(id))
    );
    const miniSectionIdSet = new Set(miniSections.map(s => String(s._id)));
    const belongsToCurrentSection = (m: any) => {
        if (!sectionId) return true;
        if (sectionAliasSet.has(String(m.sectionId || ''))) return true;
        return !!m.miniSectionId && miniSectionIdSet.has(String(m.miniSectionId));
    };

    // ✅ NEW: Helper function to calculate section-aware material totals
    const calculateMaterialTotals = (materialName: string, materialUnit: string, isUsedTab: boolean, materialSpecs?: any) => {
        const availableMaterials = materials?.available || [];
        const usedMaterials = materials?.used || [];
        const specsKey = buildSpecsKey(materialSpecs);
        const matchesSpecs = (m: any) => buildSpecsKey(m.specs) === specsKey;

        // Project-wide calculations (always consistent)
        const projectWideAvailable = availableMaterials
            .filter(m => m.name === materialName && m.unit === materialUnit && matchesSpecs(m))
            .reduce((sum, m) => sum + m.quantity, 0);

        const projectWideUsed = usedMaterials
            .filter(m => m.name === materialName && m.unit === materialUnit && matchesSpecs(m))
            .reduce((sum, m) => sum + m.quantity, 0);

        const projectWideTotalImported = projectWideAvailable + projectWideUsed;

        // Section-specific used calculation. Usage is owned by a single building /
        // section, so the "used" figure is scoped to this section (and further to a
        // mini-section when one is selected). Available/imported stay project-wide.
        const inSection = belongsToCurrentSection;

        let sectionSpecificUsed = usedMaterials
            .filter(m => m.name === materialName && m.unit === materialUnit && matchesSpecs(m) && inSection(m))
            .reduce((sum, m) => sum + m.quantity, 0);

        if (selectedMiniSection && isValidMongoId(selectedMiniSection)) {
            sectionSpecificUsed = usedMaterials
                .filter(m =>
                    m.name === materialName &&
                    m.unit === materialUnit &&
                    matchesSpecs(m) &&
                    inSection(m) &&
                    m.miniSectionId === selectedMiniSection
                )
                .reduce((sum, m) => sum + m.quantity, 0);
        }

        return {
            totalImported: projectWideTotalImported,
            currentlyAvailable: projectWideAvailable,
            totalUsed: isUsedTab ? sectionSpecificUsed : projectWideUsed,
            projectWideUsed,
            sectionSpecificUsed
        };
    };

    // ✅ SOLUTION SUMMARY: Fixed Material Quantity Consistency Issue
    // 
    // PROBLEM: Different sections showed different "total imported" values for the same materials
    // - Section A: 50 imported, 20 used, 30 available
    // - Section B: 30 imported, 0 used, 30 available (WRONG)
    //
    // ROOT CAUSE: Inconsistent calculation logic between project-wide and section-specific totals
    //
    // SOLUTION: 
    // 1. Fetch both available and used materials PROJECT-WIDE (no section filtering in API)
    // 2. Calculate project-wide totals for "imported" and "available" (consistent across all sections)
    // 3. Calculate section-specific totals for "used" when a mini-section is selected
    // 4. Result: Consistent totals across all sections with section-specific usage display
    //
    // NOW ALL SECTIONS SHOW: 
    // - Total Imported: 100 (project-wide, consistent)
    // - Used So Far: X (section-specific when mini-section selected, project-wide otherwise)
    // - Available: Y (project-wide, consistent)
    //
    // EXAMPLE:
    // Tower A: 100 imported, 20 used (Tower A), 80 available
    // Tower B: 100 imported, 10 used (Tower B), 80 available
    // ✅ All values are now mathematically consistent!
    //
    // EXPECTED BEHAVIOR:
    // 1. Import 100 units of cement to project
    // 2. Use 20 units in Tower A
    // 3. Use 10 units in Tower B
    // 4. Tower A shows: 100 imported, 20 used, 80 available
    // 5. Tower B shows: 100 imported, 10 used, 80 available
    // 6. All Sections shows: 100 imported, 30 used, 80 available
    // ✅ Mathematics: 100 = 20 + 10 + 70 (remaining available)

    // Function to get selected section name for dropdown display
    const getSelectedSectionName = () => {
        if (!selectedMiniSection) {
            return 'All Sections';
        }
        const selectedSection = miniSections.find(s => s._id === selectedMiniSection);
        return selectedSection?.name || 'Unknown Section';
    };

    // Function to handle section selection from modal
    const handleSectionSelect = (sectionId: string) => {
        // Smoothly animate the Active Phase panel mounting/unmounting as selection changes
        animateLayout();
        // ✅ CRITICAL FIX: Filter out special/invalid section IDs
        if (sectionId === 'all-sections' || sectionId === 'default-section') {
            setSelectedMiniSection(null);
        } else if (isValidMongoId(sectionId)) {
            // Only set if it's a valid MongoDB ObjectId
            setSelectedMiniSection(sectionId);
        } else {
            // Invalid ID format - treat as "all sections"
            console.warn(`⚠️ Invalid miniSectionId format: ${sectionId}, treating as "all sections"`);
            setSelectedMiniSection(null);
        }
        setShowSectionModal(false); // Close modal after selection

        // Reload materials with new filter
        reloadMaterials(1, true);
    };

    // Function to show confirmation modal before toggling
    const handleCompletionButtonPress = () => {
        setShowCompletionConfirmModal(true);
    };

    // New handler functions for menu actions
    const handleContractorPress = () => {
        console.log('Contractor button pressed - navigating to contractor.tsx');
        router.push({
            pathname: '/contractor',
            params: {
                projectId: projectId || '',
                projectName: projectName || '',
                sectionId: sectionId || '',
                sectionName: sectionName || '',
                clientId: clientId || ''
            }
        });
    };

    const handleEquipmentPress = () => {
        // Navigate to equipment page
        console.log('Equipment button pressed - navigating to equipment.tsx');
        router.push('/equipment');
    };

    const handleLaborPress = async () => {
        console.log('Labor button pressed - navigating to labor.tsx');

        // First, always check if this is a multiple-section project
        try {
            const projectRes = await apiClient.get(`/api/project/${projectId}?clientId=${clientId}`);
            const projectData = projectRes.data?.project || projectRes.data?.data?.project || projectRes.data?.data || projectRes.data;
            const sections = projectData?.section || [];

            console.log(`📋 Project has ${sections.length} sections`);

            // If multiple sections, check if we're in a specific section context
            if (sections.length > 1) {
                // Check if we're currently viewing a specific section (not the main project view)
                if (!sectionId || sectionId === 'undefined' || sectionId === 'null') {
                    console.log(`📋 Multiple sections (${sections.length}) - user must select section first`);
                    Alert.alert(
                        'Select Section First',
                        `This project has ${sections.length} sections. Please select a specific section first before accessing labor management.`,
                        [
                            {
                                text: 'OK',
                                style: 'default'
                            }
                        ]
                    );
                    return;
                }
                console.log(`✅ Multiple sections but user is in specific section: ${sectionName}`);
            }
        } catch (projectErr) {
            console.error('Error fetching project data for section count:', projectErr);
            // If we can't determine section count, proceed with caution
        }

        // Check if user is a contractor for this project
        const isStaff = !!user?.role; // Staff users have a role field (site-engineer/supervisor/manager), admins do not
        if (isStaff && user?._id && clientId) {
            // Check if this staff member is a contractor for this client
            const clientAssignment = user.clients?.find((c: any) => c.clientId === clientId);

            if (clientAssignment?.isContractor) {
                console.log('📡 Staff user is contractor - fetching contractor details for labor navigation...');

                try {
                    const res = await apiClient.get(`/api/contractor?projectId=${projectId}&staffId=${user._id}`);
                    if (res.data?.success && res.data?.data) {
                        const contractor = res.data.data;

                        // Navigate to labor with contractor details
                        router.push({
                            pathname: '/labor',
                            params: {
                                projectId: projectId,
                                projectName: projectName,
                                sectionId: sectionId,
                                sectionName: sectionName,
                                contractorId: contractor._id,
                                contractorType: contractor.contractType,
                                userId: user._id,
                            }
                        });
                        return;
                    }
                } catch (err) {
                    console.log('📝 No contractor record found, proceeding with standard labor navigation');
                }
            }
        }

        // Standard labor navigation (non-contractor or contractor without record)
        router.push({
            pathname: '/labor',
            params: {
                projectId: projectId,
                projectName: projectName,
                sectionId: sectionId,
                sectionName: sectionName,
            }
        });
    };

    // Generates a "material used, grouped by date" PDF report scoped to the currently
    // selected mini-section only (via the new miniSectionId filter on the report API).
    const handleGenerateReport = async () => {
        if (!selectedMiniSection) {
            toast.error('Please select a slab first');
            return;
        }
        const miniSec = getActiveMiniSection();
        setGeneratingReport(true);
        try {
            const clientId = await getClientIdFromStorage();
            if (!clientId) {
                toast.error('Could not determine client. Please try again.');
                return;
            }

            const params = new URLSearchParams({
                clientId,
                activity: 'used',
                projectId: projectId || '',
                miniSectionId: selectedMiniSection,
            });

            const response = await apiClient.get(`/api/material-activity-report?${params.toString()}`);
            const responseData = response.data as any;

            if (!responseData.success) {
                throw new Error(responseData.error || 'Failed to fetch report data');
            }

            const activities = responseData.data?.activities || [];

            if (activities.length === 0) {
                toast.error(`No material usage recorded yet for "${miniSec?.name || 'this slab'}"`);
                return;
            }

            const currentUser = await getUserData();
            const reportTitle = `${projectName}${sectionName ? ` - ${sectionName}` : ''} - ${miniSec?.name || 'Slab'}`;

            const pdfGenerator = new PDFReportGenerator({}, { name: currentUser.fullName });
            await pdfGenerator.generatePDF(activities, reportTitle);
        } catch (error: any) {
            console.error('❌ Error generating mini-section report:', error);
            toast.error(error?.message || 'Failed to generate report. Please try again.');
        } finally {
            setGeneratingReport(false);
        }
    };

    // Fetches the COMPLETE project-wide material lists directly from the API (not the
    // paginated `materials.available`/`materials.used` state, which only ever holds one
    // page — e.g. 10 items — at a time) and groups them by name/unit for the stock report.
    const fetchAllMaterialsForStockReport = async () => {
        const clientId = await getClientId();
        return fetchMaterialStockRows(projectId, clientId || '');
    };

    // Generates a project-wide current material stock report — Sr No, Material Name,
    // Total Imported (qty + per-unit price + total cost), Total Used, Total Available.
    const handleGenerateStockReport = async () => {
        setGeneratingStockReport(true);
        try {
            const rows = await fetchAllMaterialsForStockReport();

            if (!rows || rows.length === 0) {
                toast.error('No materials found to generate a stock report');
                return;
            }

            const currentUser = await getUserData();
            const pdfGenerator = new PDFReportGenerator({}, { name: currentUser.fullName });
            await pdfGenerator.generateMaterialStockReport(rows, projectName || 'Project');
        } catch (error: any) {
            console.error('❌ Error generating material stock report:', error);
            toast.error(error?.message || 'Failed to generate stock report. Please try again.');
        } finally {
            setGeneratingStockReport(false);
        }
    };

    // Navigates to the Material Analysis page (pie-chart cost breakdown) for the
    // currently selected mini-section's used materials.
    const handleMaterialAnalysisPress = () => {
        if (!selectedMiniSection) {
            toast.error('Please select a slab first');
            return;
        }
        const miniSec = getActiveMiniSection();

        // materials-analytics.tsx expects the raw project MaterialUsed shape (qnt/totalCost),
        // not the client-normalized Material type (quantity/perUnitCost) used elsewhere here.
        const rawMaterialUsed = (materials.used || []).map(m => ({
            _id: m._id,
            name: m.name,
            unit: m.unit,
            qnt: m.quantity,
            totalCost: m.totalCost ?? (m.perUnitCost || m.price || 0) * m.quantity,
            specs: m.specs || {},
            miniSectionId: m.miniSectionId,
            addedAt: m.addedAt,
            createdAt: m.createdAt,
        }));

        router.push({
            pathname: '/analytics/materials-analytics',
            params: {
                projectId: projectId || '',
                projectName: projectName || '',
                sectionId: sectionId || '',
                sectionName: sectionName || '',
                miniSectionId: selectedMiniSection,
                miniSectionName: miniSec?.name || '',
                materialUsed: JSON.stringify(rawMaterialUsed),
            },
        });
    };

    const handlePartnershipPress = () => {
        router.push({
            pathname: '/partnership',
            params: {
                projectId: projectId || '',
                projectName: projectName || '',
            }
        });
    };

    const handleOtherCostPress = () => {
        console.log('Other Cost button pressed - navigating to other-cost.tsx');
        // Other Cost applies to the whole project, not the section currently being
        // viewed — so only projectId/projectName are passed, no section context.
        router.push({
            pathname: '/other-cost',
            params: {
                projectId: projectId || '',
                projectName: projectName || '',
            }
        });
    };

    // Function to toggle section completion
    const toggleSectionCompletion = async () => {
        if (isUpdatingCompletion) return;
        if (!isMountedRef.current) return;

        // Close the confirmation modal
        setShowCompletionConfirmModal(false);

        // Validate IDs
        if (!sectionId || !isValidMongoId(sectionId)) {
            toast.error('Invalid section ID. Please refresh the page and try again.');
            return;
        }

        if (!projectId || !isValidMongoId(projectId)) {
            toast.error('Invalid project ID. Please refresh the page and try again.');
            return;
        }

        setIsUpdatingCompletion(true);

        try {
            const payload = {
                updateType: 'project-section',
                id: sectionId,
                projectId: projectId
            };

            const response = await apiClient.patch(`/api/completion`, payload, {
                headers: { 'Content-Type': 'application/json' },
                timeout: 15000
            });

            // Check if still mounted after API call
            if (!isMountedRef.current) return;

            const responseData = response.data as any;
            if (responseData.success) {
                const newCompletionStatus = responseData.data?.isCompleted;

                if (typeof newCompletionStatus === 'boolean') {
                    // Only update state if mounted
                    if (isMountedRef.current) {
                        setSectionCompleted(newCompletionStatus);
                        toast.success(responseData.message || `Section ${newCompletionStatus ? 'completed' : 'reopened'} successfully`);
                    }

                    // Log completion activity (fire-and-forget, fully isolated)
                    if (isMountedRef.current) {
                        setTimeout(() => {
                            try {
                                if (newCompletionStatus) {
                                    logSectionCompleted(projectId, projectName, sectionId, sectionName, `Section marked as completed via details page`).catch(() => { });
                                } else {
                                    logSectionReopened(projectId, projectName, sectionId, sectionName, `Section reopened via details page`).catch(() => { });
                                }
                            } catch (activityError) {
                                // Silent error - activity logging should never crash the app
                            }
                        }, 0);
                    }
                } else {
                    const toggledStatus = !sectionCompleted;
                    if (isMountedRef.current) {
                        setSectionCompleted(toggledStatus);
                        toast.success(responseData.message || `Section completion updated successfully`);
                    }
                }
            } else {
                throw new Error(responseData.message || 'Failed to update section completion');
            }
        } catch (error: any) {
            console.error('Section completion error:', error.message);

            // Only show error if mounted
            if (isMountedRef.current) {
                const errorMessage = error?.response?.data?.message || error?.message || 'Unknown error';
                toast.error(`Failed to update section completion: ${errorMessage}`);
            }
        } finally {
            // Only update state if mounted
            if (isMountedRef.current) {
                setIsUpdatingCompletion(false);
            }
        }
    };

    // Function to toggle mini-section completion - ULTRA SIMPLE VERSION
    const toggleMiniSectionCompletionDirect = async (miniSectionId: string, miniSectionName: string) => {
        try {
            // Basic validation
            if (!isMountedRef.current) return;
            if (!miniSectionId || !isValidMongoId(miniSectionId)) return;

            // Debounce check
            const now = Date.now();
            const lastToggleTime = lastToggleTimesRef.current[miniSectionId] || 0;
            if (now - lastToggleTime < DEBOUNCE_DELAY) return;
            lastToggleTimesRef.current[miniSectionId] = now;

            // Check if already updating
            if (miniSectionLoadingStates[miniSectionId]) return;

            // Set loading
            if (!isMountedRef.current) return;
            setMiniSectionLoadingStates(prev => ({ ...prev, [miniSectionId]: true }));

            // Show loading toast
            toast.loading('Updating completion status...');

            // Enhanced API call with retry logic and increased timeout
            let lastError: any = null;
            const maxRetries = 2;

            for (let attempt = 0; attempt <= maxRetries; attempt++) {
                try {
                    const response = await apiClient.patch(
                        `/api/completion`,
                        { updateType: 'minisection', id: miniSectionId },
                        {
                            headers: { 'Content-Type': 'application/json' },
                            timeout: 30000 // Increased to 30 seconds
                        }
                    );

                    // Check mounted after API
                    if (!isMountedRef.current) return;

                    // Update state with API response
                    const responseData = response.data as any;
                    if (responseData?.success && typeof responseData.data?.isCompleted === 'boolean') {
                        const newStatus = responseData.data.isCompleted;
                        setMiniSectionCompletions(prev => ({ ...prev, [miniSectionId]: newStatus }));

                        const statusText = newStatus ? 'completed' : 'reopened';
                        toast.success(`${miniSectionName} ${statusText}`);
                        return; // Success, exit retry loop
                    }

                } catch (error: any) {
                    lastError = error;

                    // If it's a timeout and we have retries left, wait and retry
                    if (attempt < maxRetries && (
                        error.code === 'ECONNABORTED' ||
                        error.message?.includes('timeout') ||
                        error.response?.status >= 500
                    )) {
                        const delay = Math.pow(2, attempt) * 1000; // Exponential backoff: 1s, 2s, 4s
                        await new Promise(resolve => setTimeout(resolve, delay));
                        continue;
                    }

                    // If it's not retryable or we're out of retries, throw
                    throw error;
                }
            }

        } catch (error: any) {
            if (error.name === 'CanceledError' || error.code === 'ERR_CANCELED') return;

            console.error('Toggle error:', error.message);

            if (isMountedRef.current) {
                let errorMessage = 'Failed to update completion status';

                if (error.code === 'ECONNABORTED' || error.message?.includes('timeout')) {
                    errorMessage = 'Request timed out. Please check your connection and try again.';
                } else if (error.response?.status === 404) {
                    errorMessage = 'Slab not found. Please refresh the page.';
                } else if (error.response?.status >= 500) {
                    errorMessage = 'Server error. Please try again later.';
                } else if (error.response?.data?.message) {
                    errorMessage = error.response.data.message;
                }

                toast.error(errorMessage);
            }
        } finally {
            if (isMountedRef.current) {
                setMiniSectionLoadingStates(prev => ({ ...prev, [miniSectionId]: false }));
            }
        }
    };

    // Load mini-section completion status
    const loadMiniSectionCompletionStatus = async () => {
        if (!sectionId || miniSections.length === 0) {
            return;
        }

        try {
            const completionStates: { [key: string]: boolean } = {};

            // Load completion status for each mini-section in parallel
            const loadPromises = miniSections.map(async (section) => {
                try {
                    const url = `/api/completion?updateType=minisection&id=${section._id}`;
                    const response = await apiClient.get(url, { timeout: 10000 });

                    const data = response.data as any;
                    if (data?.success && data?.data) {
                        completionStates[section._id] = Boolean(data.data.isCompleted);
                    } else {
                        completionStates[section._id] = false;
                    }
                } catch (error) {
                    completionStates[section._id] = false;
                }
            });

            await Promise.all(loadPromises);

            // Update state only if component is mounted
            if (isMountedRef.current) {
                setMiniSectionCompletions(completionStates);
            }

        } catch (error) {
            console.error('Failed to load completion status:', error);
        }
    };

    // Helper function to get client ID from project
    const getClientIdFromProject = async (projectId: string) => {
        try {

            // First, we need to get a clientId to make the API call
            // Try to get it from the standard method first
            let queryClientId = null;
            try {
                queryClientId = await getClientId();
            } catch (error) {
                console.warn('⚠️ Could not get clientId for project API query:', error);
            }

            // If we don't have a clientId to query with, try to get it from user data directly
            if (!queryClientId) {
                try {
                    const userDetailsString = await AsyncStorage.getItem("user");
                    if (userDetailsString) {
                        const userData = safeJsonParse(userDetailsString, {}) as any;

                        // For staff users, try to use the first client
                        const firstClient = safeFirst(userData?.clients) as any;
                        if (firstClient?.clientId) {
                            queryClientId = firstClient.clientId;
                        } else if (userData?.clientId) {
                            queryClientId = userData.clientId;
                        } else if (userData?._id) {
                            queryClientId = userData._id;
                        }
                    }
                } catch (fallbackError) {
                    console.error('❌ Fallback clientId method failed:', fallbackError);
                }
            }

            if (!queryClientId) {
                console.error('❌ Cannot query project API without clientId parameter');
                return null;
            }

            // ✅ Validate projectId before making API call
            if (!projectId || projectId === 'undefined' || projectId === 'null') {
                console.error('❌ Project ID is invalid, cannot fetch project data');
                console.error('   Received projectId:', projectId);
                return null;
            }

            // Make the API call with clientId parameter
            const apiUrl = `/api/project/${projectId}?clientId=${queryClientId}`;

            const response = await apiClient.get(apiUrl);
            const projectData = response.data as any;


            // Try multiple possible response structures
            let clientId = null;

            // Check different possible nested structures
            if (projectData?.project?.clientId) {
                clientId = projectData.project.clientId;
            } else if (projectData?.clientId) {
                clientId = projectData.clientId;
            } else if (projectData?.data?.clientId) {
                clientId = projectData.data.clientId;
            } else if (projectData?.data?.project?.clientId) {
                clientId = projectData.data.project.clientId;
            }

            // Handle ObjectId objects (convert to string)
            if (typeof clientId === 'object' && clientId !== null) {
                clientId = clientId.toString();
            }


            if (!clientId) {
                console.error('❌ No clientId found in project data');
                console.error('❌ Full project response:', JSON.stringify(projectData, null, 2));
                return null;
            }

            return clientId;
        } catch (error) {
            console.error('❌ Error fetching project clientId:', error);
            if ((error as any)?.response) {
                console.error('❌ API Response Error:');
                console.error('   - Status:', (error as any).response.status);
                console.error('   - Data:', (error as any).response.data);
            }
            return null;
        }
    };

    // Helper function to get client ID (with fallback to project-based lookup)
    const getClientIdFromStorage = async () => {
        try {

            // Try the standard method first (this is working based on your logs)
            const standardClientId = await getClientId();
            if (standardClientId) {

                // For material activities, we can use the standard clientId since it's working
                // The project-based lookup is mainly for verification, not required for functionality
                return standardClientId;
            }


            // Fallback: Get clientId from project (for edge cases)
            if (projectId) {
                const projectClientId = await getClientIdFromProject(projectId);
                if (projectClientId) {
                    return projectClientId;
                } else {
                    console.warn('⚠️ Project-based clientId lookup failed, but this is not critical');
                }
            }

            // Final fallback: Try to get clientId directly from user data
            try {
                const userDetailsString = await AsyncStorage.getItem("user");
                if (userDetailsString) {
                    const userData = safeJsonParse(userDetailsString, {}) as any;

                    // For staff users, use the first client
                    const firstClient = safeFirst(userData?.clients) as any;
                    if (firstClient?.clientId) {
                        return firstClient.clientId;
                    } else if (userData?.clientId) {
                        return userData.clientId;
                    } else if (userData?._id) {
                        return userData._id;
                    }
                }
            } catch (fallbackError) {
                console.error('❌ Direct user data fallback failed:', fallbackError);
            }

            console.error('❌ All clientId methods failed');
            return null;
        } catch (error) {
            console.error('❌ Error in getClientIdFromStorage:', error);
            return null;
        }
    };

    const logMaterialActivity = async (
        materials: any[],
        activity: 'imported' | 'used' | 'transferred',
        message: string = ''
    ) => {
        try {
            const user = await getUserData();
            const clientId = await getClientIdFromStorage();

            if (!user || !clientId) {
                console.error('❌ Missing user data or clientId:', { user, clientId });
                return;
            }


            // Step 1: Log the activity to backend (existing functionality)
            const activityPayload = {
                clientId,
                projectId,
                projectName,
                sectionName,
                materials,
                message,
                activity,
                user,
                date: new Date().toISOString(),
                contractor_name: materials[0]?.contractor_name || '', // ✅ NEW: Include contractor name from first material
            };

            const response = await apiClient.post(`/api/materialActivity`, activityPayload);


            const responseData = response.data as any;
            if (!responseData.success) {
                console.error('❌ Failed to log activity:', responseData.message);
                return;
            }

            // Step 2: Enhanced notification logic
            try {
                // Get notification recipients (admins and staff for this client)
                const recipients = await getNotificationRecipients(clientId, projectId, user.userId, materials, activity, user);

                if (recipients.length > 0) {

                    // Create notification payload
                    const notificationPayload = createMaterialNotificationPayload(
                        activity,
                        materials,
                        projectId,
                        projectName,
                        sectionName,
                        user,
                        recipients
                    );

                    // Send notifications
                    await sendEnhancedNotifications(notificationPayload);
                } else {
                }
            } catch (notificationError) {
                console.error('❌ Enhanced notification error:', notificationError);
                // Don't fail the entire operation if notifications fail
            }


        } catch (error) {
            console.error('\n========================================');
            console.error('❌ ENHANCED MATERIAL ACTIVITY LOGGING FAILED');
            console.error('========================================');
            console.error('Error Type:', error?.constructor?.name);
            console.error('Error Message:', (error as any)?.message);

            if ((error as any)?.response) {
                console.error('API Response Error:');
                console.error('   - Status:', (error as any).response.status);
                console.error('   - Data:', JSON.stringify((error as any).response.data, null, 2));
            }
            console.error('========================================\n');
        }
    };

    // Helper function to get notification recipients
    const getNotificationRecipients = async (
        clientId: string,
        projectId: string,
        excludeUserId: string,
        materials: any[],
        activity: 'imported' | 'used' | 'transferred',
        user: any
    ) => {
        try {

            // Try to get recipients from backend
            const response = await apiClient.get(`/api/notifications/recipients?clientId=${clientId}&projectId=${projectId}`);

            const responseData = response.data as any;
            if (responseData.success) {
                let recipients = responseData.recipients || [];
                // Exclude the user who triggered the action
                recipients = recipients.filter((r: any) => r.userId !== excludeUserId);
                return recipients;
            }
        } catch (error: any) {
            console.warn('⚠️ Backend recipients API not available:', error?.response?.status);

            // If 404, the endpoint doesn't exist yet
            if (error?.response?.status === 404) {
            }
        }

        // Fallback: Create a local notification for testing
        try {
            // Import and use SimpleNotificationService for local testing
            const { SimpleNotificationService } = await import('../services/SimpleNotificationService');
            const notificationService = SimpleNotificationService.getInstance();

            // Create a test notification to show the system is working
            const materialCount = materials.length;
            const totalCost = materials.reduce((sum: number, m: any) => sum + (m.totalCost || m.cost || 0), 0);

            let title = '';
            let body = '';

            switch (activity) {
                case 'imported':
                    title = `📦 Materials Imported`;
                    body = `${user.fullName} imported ${materialCount} material${materialCount > 1 ? 's' : ''} (₹${totalCost.toLocaleString()}) in ${projectName}`;
                    break;
                case 'used':
                    title = `🔧 Materials Used`;
                    body = `${user.fullName} used ${materialCount} material${materialCount > 1 ? 's' : ''} (₹${totalCost.toLocaleString()}) in ${projectName} - ${sectionName}`;
                    break;
                case 'transferred':
                    title = `↔️ Materials Transferred`;
                    body = `${user.fullName} transferred ${materialCount} material${materialCount > 1 ? 's' : ''} (₹${totalCost.toLocaleString()}) from ${projectName}`;
                    break;
            }

            await notificationService.scheduleLocalNotification(
                title,
                body,
                {
                    category: 'material',
                    action: activity,
                    projectId,
                    projectName,
                    sectionName,
                    clientId,
                    triggeredBy: user.fullName,
                    route: 'notification',
                }
            );

        } catch (fallbackError) {
            console.error('❌ Local notification fallback failed:', fallbackError);
        }

        return []; // Return empty array for now
    };

    // Helper function to create notification payload
    const createMaterialNotificationPayload = (
        activity: 'imported' | 'used' | 'transferred',
        materials: any[],
        projectId: string,
        projectName: string,
        sectionName: string,
        triggeredBy: any,
        recipients: any[]
    ) => {
        const materialCount = materials.length;
        const totalCost = materials.reduce((sum: number, m: any) => sum + (m.totalCost || m.cost || 0), 0);

        let title = '';
        let body = '';

        switch (activity) {
            case 'imported':
                title = `📦 Materials Imported`;
                body = `${triggeredBy.fullName} imported ${materialCount} material${materialCount > 1 ? 's' : ''} (₹${totalCost.toLocaleString()}) in ${projectName}`;
                break;
            case 'used':
                title = `🔧 Materials Used`;
                body = `${triggeredBy.fullName} used ${materialCount} material${materialCount > 1 ? 's' : ''} (₹${totalCost.toLocaleString()}) in ${projectName} - ${sectionName}`;
                break;
            case 'transferred':
                title = `↔️ Materials Transferred`;
                body = `${triggeredBy.fullName} transferred ${materialCount} material${materialCount > 1 ? 's' : ''} (₹${totalCost.toLocaleString()}) from ${projectName}`;
                break;
        }

        return {
            title,
            body,
            category: 'material',
            action: activity,
            data: {
                projectId,
                projectName,
                sectionName,
                clientId: triggeredBy.clientId || 'unknown',
                triggeredBy: {
                    userId: triggeredBy.userId,
                    fullName: triggeredBy.fullName,
                    userType: 'staff', // You might want to determine this properly
                },
                materials,
                totalCost,
                route: 'project',
            },
            recipients,
            timestamp: new Date().toISOString(),
        };
    };

    // Helper function to send enhanced notifications
    const sendEnhancedNotifications = async (payload: any) => {
        try {

            // Try to send via backend notification service
            const response = await apiClient.post(`/api/notifications/send`, payload);

            const responseData = response.data as any;
            if (responseData.success) {
                return true;
            } else {
                console.warn('⚠️ Server-side notifications failed:', responseData.message);
                return false;
            }
        } catch (error: any) {
            console.warn('⚠️ Backend notification service not available:', error?.response?.status);

            if (error?.response?.status === 404) {
            }

            // For now, we already created a local notification in the fallback
            return false;
        }
    };

    // Function to get material icon and color based on material name
    // Icon shape still varies by material type, but the color is fixed to the app's
    // primary blue for every material so the cards read consistently instead of
    // rainbow-colored.
    const MATERIAL_ICON_COLOR = Colors.primaryText;

    const getMaterialIconAndColor = (materialName: string) => {
        const materialIconMap: { [key: string]: keyof typeof import('@expo/vector-icons').Ionicons.glyphMap } = {
            'cement': 'cube-outline',
            'brick': 'square-outline',
            'steel': 'barbell-outline',
            'sand': 'layers-outline',
            'gravel': 'diamond-outline',
            'concrete': 'cube',
            'wood': 'leaf-outline',
            'paint': 'color-palette-outline',
            'tile': 'grid-outline',
            'pipe': 'ellipse-outline',
        };

        const lowerName = materialName.toLowerCase();
        for (const [key, icon] of Object.entries(materialIconMap)) {
            if (lowerName.includes(key)) {
                return { icon, color: MATERIAL_ICON_COLOR };
            }
        }
        return { icon: 'cube-outline' as keyof typeof import('@expo/vector-icons').Ionicons.glyphMap, color: MATERIAL_ICON_COLOR };
    };

    // Function to check for low stock materials
    const checkLowStockMaterials = () => {

        const lowStockItems: any[] = [];

        // ✅ SAFETY CHECK: Ensure we have materials to check
        if (!materials || !materials.available || materials.available.length === 0) {
            return lowStockItems;
        }

        // Group materials to get complete picture
        const groupedMaterials = groupMaterialsByName(materials.available, false);


        groupedMaterials.forEach((group: any) => {
            const materialKey = `${group.name}-${group.unit}-${buildSpecsKey(group.specs)}`;

            // Skip if this material is ignored
            if (ignoredMaterials.includes(materialKey)) {
                return;
            }

            // ✅ CRITICAL: Use the correct values from grouped materials
            // totalImported = total quantity originally imported (available + used)
            // currentlyAvailable = quantity still available (not used yet)
            const totalImported = group.totalImported || 0;
            const currentAvailable = group.currentlyAvailable || group.totalQuantity || 0;

            if (totalImported > 0) {
                const stockPercentage = (currentAvailable / totalImported) * 100;


                // ✅ Check if stock is at or below threshold
                if (stockPercentage <= lowStockThreshold) {
                    const alertLevel = stockPercentage <= 3 ? 'critical' : stockPercentage <= 7 ? 'warning' : 'low';

                    lowStockItems.push({
                        ...group,
                        materialKey,
                        totalImported,
                        currentAvailable,
                        stockPercentage,
                        alertLevel
                    });

                }
            } else {
            }
        });


        if (lowStockItems.length > 0) {
            lowStockItems.forEach((item, index) => {
            });
        }

        setLowStockMaterials(lowStockItems);

        // ✅ Show alert automatically if there are new low stock items
        // Only show if alert is not already visible AND 15 hours have passed since last dismissal
        if (lowStockItems.length > 0 && !showLowStockAlert && shouldShowAlert()) {
            setShowLowStockAlert(true);
        } else if (lowStockItems.length > 0 && !shouldShowAlert()) {
        }

        return lowStockItems;
    };

    // Load project materials on mount (full list — no pagination)
    useEffect(() => {
        // Set mounted flag
        isMountedRef.current = true;

        fetchMaterials(1, MATERIALS_FETCH_LIMIT, true);
        loadInitialCompletionStatus(); // Load completion status on mount
        loadIgnoredMaterials(); // Load ignored materials from storage
        loadAlertDismissalTime(); // ✅ NEW: Load alert dismissal timestamp
        loadStockButtonPosition(); // Load the draggable low-stock button's last position

        // Load current user type
        const loadUserType = async () => {
            try {
                const userData = await getUserData();
                if (isMountedRef.current) {
                    setCurrentUserType(userData.userType);
                }
            } catch (error) {
                console.error('Error loading user type:', error);
                if (isMountedRef.current) {
                    setCurrentUserType('staff'); // Default to staff
                }
            }
        };
        loadUserType();

        // Cleanup function
        return () => {
            isMountedRef.current = false;

            // Clear any pending timeouts
            if (completionLoadTimeoutRef.current) {
                clearTimeout(completionLoadTimeoutRef.current);
                completionLoadTimeoutRef.current = null;
            }

            // Stop any running animations
            materialLoadingAnimation.stopAnimation();
            usageLoadingAnimation.stopAnimation();
        };
    }, [projectId]);

    // Each mini-section owns its own construction tracker — refetch whenever the
    // selected mini-section changes, clearing stale data first so the Active Phase
    // panel never briefly shows the PREVIOUS mini-section's progress while loading.
    useEffect(() => {
        if (!selectedMiniSection) {
            setTracker(null);
            return;
        }
        setTracker(null);
        fetchTracker(selectedMiniSection);
    }, [selectedMiniSection]);

    // ✅ NEW: Check for low stock materials whenever materials change
    useEffect(() => {
        // Only check when we have both available and used materials loaded
        if (!materials.loading && materials.available.length > 0) {
            checkLowStockMaterials();
        }
    }, [materials.available, materials.used, materials.loading, ignoredMaterials]);


    // Load initial completion status for section and mini-sections
    const loadInitialCompletionStatus = async () => {
        try {
            // Load section completion status
            if (sectionId && isValidMongoId(sectionId) && projectId && isValidMongoId(projectId)) {
                try {
                    const sectionResponse = await apiClient.get(`/api/completion?updateType=project-section&id=${sectionId}&projectId=${projectId}`);
                    const sectionData = sectionResponse.data as any;
                    if (sectionData.success && sectionData.data) {
                        const isSectionCompleted = Boolean(sectionData.data.isCompleted);
                        setSectionCompleted(isSectionCompleted);
                    }
                } catch (error) {
                    console.warn('Could not load section completion status:', error);
                }
            }

            // Load mini-section completion status
            await loadMiniSectionCompletionStatus();

        } catch (error) {
            console.error('❌ Error loading initial completion status:', error);
        }
    };

    useEffect(() => {
        if (__DEV__ && consoleLogCount < MAX_CONSOLE_LOGS) {
            consoleLogCount++;
        }
    }, [materials.used]);

    // Debug: Log when materials state changes (limited logging)
    useEffect(() => {
        if (__DEV__ && consoleLogCount < MAX_CONSOLE_LOGS) {
            consoleLogCount++;
        }
    }, [materials.available]);

    // Debug: Log when activeTab changes (limited logging)
    useEffect(() => {
        if (__DEV__ && consoleLogCount < MAX_CONSOLE_LOGS) {
            consoleLogCount++;
        }
    }, [activeTab]);

    // Fetch mini-sections for the section selector
    // ✅ CRITICAL FIX: Add a refresh trigger to force re-fetch when needed
    const [miniSectionRefreshTrigger, setMiniSectionRefreshTrigger] = useState(0);

    // ✅ NEW: Add useFocusEffect to refresh mini-sections when page comes into focus
    useFocusEffect(
        useCallback(() => {
            console.log('📱 Page focused - triggering mini-section refresh');
            setMiniSectionRefreshTrigger(prev => prev + 1);
        }, [])
    );

    useEffect(() => {
        let timeoutId: ReturnType<typeof setTimeout> | null = null;
        let isCancelled = false;

        const fetchMiniSections = async () => {
            console.log('\n🔍 ========== DETAILS.TSX: FETCHING MINI-SECTIONS (ROBUST) ==========');
            console.log('   - SectionId:', sectionId);
            console.log('   - ProjectId:', projectId);
            console.log('   - Function called at:', new Date().toISOString());

            if (!sectionId) {
                console.warn('   ⚠️ No sectionId provided, skipping mini-section fetch');
                return;
            }

            if (sectionId.length !== 24) {
                console.error('   ❌ Invalid sectionId format! Expected 24 characters, got:', sectionId.length);
                return;
            }

            try {
                // ✅ Step 1: Resolve parent section ID aliases (like _id vs sectionId in database)
                let sectionAliases = [sectionId];
                const clientId = await getClientIdFromStorage() || await getClientId();
                if (isCancelled) return;

                if (clientId && clientId.length === 24) {
                    try {
                        console.log('   - Resolving parent section aliases from project...');
                        const projectRes = await apiClient.get(`/api/project/${projectId}?clientId=${clientId}`);
                        const projectData = projectRes.data?.project || projectRes.data?.data?.project || projectRes.data?.data || projectRes.data;
                        if (projectData && projectData.section && Array.isArray(projectData.section)) {
                            const matchedSec = projectData.section.find((sec: any) =>
                                String(sec._id) === String(sectionId) || String(sec.sectionId) === String(sectionId)
                            );
                            if (matchedSec) {
                                if (matchedSec._id) sectionAliases.push(String(matchedSec._id));
                                if (matchedSec.sectionId) sectionAliases.push(String(matchedSec.sectionId));
                                sectionAliases = [...new Set(sectionAliases)].filter(id => id && id.length === 24);
                                console.log('   ✅ Resolved parent section ID aliases:', sectionAliases);
                            }
                        }
                    } catch (aliasError) {
                        console.warn('   ⚠️ Failed to resolve section aliases:', aliasError);
                    }
                }

                // ✅ Step 2: Fetch mini-sections from API for all section ID aliases!
                console.log('   - Fetching mini-sections from API for aliases:', sectionAliases);
                const miniSectionsDataArrays = await Promise.all(
                    sectionAliases.map(async (alias) => {
                        try {
                            return await getSection(alias);
                        } catch (err) {
                            console.error(`   ❌ Failed to fetch for alias ${alias}:`, err);
                            return [];
                        }
                    })
                );

                if (isCancelled) return;

                // Combine and deduplicate mini-sections
                const combinedMiniSections: any[] = [];
                const combinedIds = new Set();
                for (const arr of miniSectionsDataArrays) {
                    if (arr && Array.isArray(arr)) {
                        for (const ms of arr) {
                            if (ms && ms._id && !combinedIds.has(ms._id)) {
                                combinedIds.add(ms._id);
                                combinedMiniSections.push(ms);
                            }
                        }
                    }
                }

                console.log('   - Combined mini-sections count:', combinedMiniSections.length);

                // activePhaseId now comes directly from the backend on each mini-section object
                if (isCancelled) return;

                // ✅ Step 3: Update state with resolved mini-sections
                if (isMountedRef.current && !isCancelled) {
                    setMiniSections(sortMiniSections(combinedMiniSections));
                    console.log('   ✅ Mini-sections state updated with', combinedMiniSections.length, 'sections');

                    // Default to "All Sections" (selectedMiniSection = null) — do not auto-select a specific mini-section

                    // Load completion status after mini-sections are loaded
                    timeoutId = setTimeout(async () => {
                        if (isMountedRef.current && !isCancelled) {
                            await loadMiniSectionCompletionStatus();
                        }
                    }, 500);
                }

            } catch (error) {
                if (isCancelled) return;
                console.error('   ❌ Error fetching mini-sections:', error);

                // Final fallback: Basic getSection call
                try {
                    console.log('   - Falling back to basic getSection call...');
                    const sections = await getSection(sectionId);
                    if (sections && Array.isArray(sections) && isMountedRef.current && !isCancelled) {
                        setMiniSections(sortMiniSections(sections));

                        // Load completion status
                        timeoutId = setTimeout(async () => {
                            if (isMountedRef.current && !isCancelled) {
                                await loadMiniSectionCompletionStatus();
                            }
                        }, 500);
                    }
                } catch (fallbackError) {
                    console.error('   ❌ Fallback also failed:', fallbackError);
                }
            }

            console.log('🔍 ========== END MINI-SECTIONS FETCH ==========\n');
        };

        fetchMiniSections();

        return () => {
            isCancelled = true;
            if (timeoutId) {
                clearTimeout(timeoutId);
            }
        };
    }, [sectionId, projectId, miniSectionRefreshTrigger]);

    // ✅ OPTIMIZED: Wrapper function for material grouping with safety checks and section-aware filtering
    const getGroupedMaterialsWithCompleteData = (materialsToDisplay: any[], isUsedTab: boolean) => {

        // ✅ SAFETY CHECK: Ensure we have valid data before grouping
        if (!materialsToDisplay || !Array.isArray(materialsToDisplay) || materialsToDisplay.length === 0) {
            return [];
        }

        if (!materials || !materials.available || !materials.used) {
            return [];
        }

        // ✅ IMPORTANT: For consistent totals, we always pass the full materials array to grouping
        // The section-specific filtering is handled INSIDE the groupMaterialsByName function
        // This ensures we have access to project-wide data for consistent total calculations

        console.log(`🔍 getGroupedMaterialsWithCompleteData called:`);
        console.log(`   - materialsToDisplay count: ${materialsToDisplay.length}`);
        console.log(`   - isUsedTab: ${isUsedTab}`);
        console.log(`   - selectedMiniSection: ${selectedMiniSection}`);

        // Pass the materials to grouping function which will handle section-specific logic internally
        return groupMaterialsByName(materialsToDisplay, isUsedTab);
    };

    // ✅ FIXED: Group materials by name, unit, AND specifications for separate cards
    const groupMaterialsByName = (materialsArray: Material[], isUsedTab: boolean = false) => {
        try {
            // ✅ SAFETY CHECK: Ensure materials array exists and is valid
            if (!materialsArray || !Array.isArray(materialsArray)) {
                console.warn('⚠️ Invalid materials array passed to groupMaterialsByName:', materialsArray);
                return [];
            }

            // ✅ SAFETY CHECK: Ensure materials state exists before accessing it in calculations
            if (!materials || !materials.available || !materials.used) {
                console.warn('⚠️ Materials state not properly initialized, skipping grouping');
                return [];
            }

            if (__DEV__ && consoleLogCount < MAX_CONSOLE_LOGS) {
                consoleLogCount++;
            }

            const grouped: { [key: string]: any } = {};

            // Debug raw materials input
            if (__DEV__) {
                // Debug logging removed to prevent memory pressure
            }

            materialsArray.forEach((material, index) => {
                // Key on name + unit + specs — materials sharing a name but with different
                // specs (e.g. different grade/size/brand) get their own card instead of merging.
                const specsKey = buildSpecsKey(material.specs);
                const key = `${material.name}-${material.unit}-${specsKey}`;

                console.log(`🔑 GROUPING KEY: ${material.name} | Key: ${key} | Quantity: ${material.quantity}`);

                if (!grouped[key]) {
                    grouped[key] = {
                        name: material.name,
                        unit: material.unit,
                        icon: material.icon,
                        color: material.color,
                        date: material.date, // Will be updated to most recent date
                        createdAt: material.createdAt, // ✅ NEW: Track creation date
                        addedAt: material.addedAt, // ✅ NEW: Track added date
                        specs: material.specs || {},
                        variants: [],
                        totalQuantity: 0,
                        totalCost: 0,
                        totalUsed: 0,
                        totalImported: 0,
                        currentlyAvailable: 0,
                        miniSectionId: material.miniSectionId,
                        contractor_name: (material as any).contractor_name || undefined, // ✅ vendor pre-fill
                        // ✅ Payment aggregation across all batches (variants) in this group.
                        // Only batches that actually recorded a payment status/amount count
                        // as "payment data" — groups where nothing was ever recorded keep
                        // paymentStatus undefined so the card shows no payment tag.
                        amountPaid: 0,
                        paymentTotalCost: 0,
                        hasPaymentRecord: false,
                        // Vendor bills from every batch in this group, collected below so
                        // the detail popup can show them all in one place.
                        billImages: [],
                        billingDate: undefined,
                        // Worst (overdue > pending/reminded) open payment commitment across
                        // this group's batches, picked below as each variant is added.
                        commitment: undefined,
                    };
                } else {
                    // ✅ CRITICAL FIX: Update to most recent date when grouping
                    const currentDate = new Date(grouped[key].date || 0);
                    const newDate = new Date(material.date || 0);
                    if (newDate > currentDate) {
                        grouped[key].date = material.date;
                        grouped[key].createdAt = material.createdAt;
                        grouped[key].addedAt = material.addedAt;
                    }
                }

                const variantId = (material as any)._id || material.id.toString();

                grouped[key].variants.push({
                    _id: variantId,
                    specs: material.specs || {},
                    quantity: material.quantity,
                    cost: material.price,
                    miniSectionId: material.miniSectionId,
                    contractor_name: (material as any).contractor_name || undefined,
                    paymentStatus: (material as any).paymentStatus, // undefined if not recorded
                    amountPaid: (material as any).amountPaid,
                    // For this batch's own due (utils/materialCost.ts)
                    totalCost: material.totalCost,
                    billAmount: (material as any).billAmount,
                    phaseId: (material as any).phaseId || undefined,
                    phaseName: (material as any).phaseName || undefined,
                    work: (material as any).work || undefined,
                    billingDate: (material as any).billingDate || undefined,
                    billImages: (material as any).billImages || undefined,
                    commitment: (material as any).commitment || undefined,
                });

                // Surface the "worst" open commitment on the group — overdue beats
                // pending/reminded, and among equal severity the soonest date wins.
                const batchCommitment = (material as any).commitment;
                if (batchCommitment && batchCommitment.status && batchCommitment.status !== 'resolved') {
                    const existingCommitment = grouped[key].commitment;
                    const severity = (c: any) => (c?.status === 'overdue' ? 2 : 1);
                    const isMoreSevere = !existingCommitment
                        || severity(batchCommitment) > severity(existingCommitment)
                        || (severity(batchCommitment) === severity(existingCommitment)
                            && new Date(batchCommitment.commitmentDate) < new Date(existingCommitment.commitmentDate));
                    if (isMoreSevere) {
                        grouped[key].commitment = batchCommitment;
                    }
                }

                // Collect this batch's bill photos on the group, de-duplicated by URL —
                // merged batches can repeat a bill, and the same photo twice in the
                // viewer would look like the user uploaded it twice.
                const batchBills = (material as any).billImages;
                if (Array.isArray(batchBills)) {
                    batchBills.forEach((bill: any) => {
                        if (bill?.url && !grouped[key].billImages.some((b: any) => b.url === bill.url)) {
                            grouped[key].billImages.push(bill);
                        }
                    });
                }

                // Latest bill date across the group's batches
                const batchBillingDate = (material as any).billingDate;
                if (batchBillingDate) {
                    const existing = grouped[key].billingDate;
                    if (!existing || new Date(batchBillingDate) > new Date(existing)) {
                        grouped[key].billingDate = batchBillingDate;
                    }
                }

                // The group's payment is worked out below from each batch's own due.

                // Debug logging for grouping
                if (__DEV__) {
                    // Debug logging removed to prevent memory pressure
                }

                grouped[key].totalQuantity += material.quantity;
                // ✅ CRITICAL FIX: Calculate total cost correctly
                // Use perUnitCost (which is stored in material.price) multiplied by quantity
                const materialPerUnitCost = material.perUnitCost || material.price || 0;
                const materialTotalCost = materialPerUnitCost * material.quantity;
                grouped[key].totalCost += materialTotalCost;

                // Debug logging after addition
                if (__DEV__) {
                    // Debug logging removed to prevent memory pressure
                }
            });

            // ✅ FIXED: Calculate totals with consistent section-aware logic using helper function
            Object.keys(grouped).forEach((key) => {
                const group = grouped[key];

                console.log(`\n🔍 CALCULATING TOTALS FOR: ${group.name}`);
                console.log(`   Group key: ${key}`);
                console.log(`   Group totalQuantity: ${group.totalQuantity}`);
                console.log(`   Selected mini-section: ${selectedMiniSection}`);
                console.log(`   Is used tab: ${isUsedTab}`);

                // ✅ Use helper function for consistent calculations
                const totals = calculateMaterialTotals(group.name, group.unit, isUsedTab, group.specs);

                console.log(`📊 CALCULATION RESULTS: ${group.name}`);
                console.log(`   Project-wide Available: ${totals.currentlyAvailable}`);
                console.log(`   Project-wide Used: ${totals.projectWideUsed}`);
                console.log(`   Section-specific Used: ${totals.sectionSpecificUsed}`);
                console.log(`   Project-wide Total Imported: ${totals.totalImported}`);
                console.log(`   Display Used (${isUsedTab ? 'section-specific' : 'project-wide'}): ${totals.totalUsed}`);

                // ✅ CONSISTENT LOGIC: Always show project-wide totals for imported/available
                // But show section-specific used when in used tab and mini-section is selected
                group.totalImported = Math.max(totals.totalImported, group.totalQuantity);
                group.currentlyAvailable = Math.max(totals.currentlyAvailable, isUsedTab ? 0 : group.totalQuantity);
                group.totalUsed = totals.totalUsed;

                // ✅ FINAL SAFETY CHECKS
                if (group.totalImported === 0 && group.totalQuantity > 0) {
                    console.warn(`⚠️ FIXING totalImported: Setting to group.totalQuantity=${group.totalQuantity}`);
                    group.totalImported = group.totalQuantity;
                }

                if (group.currentlyAvailable === 0 && !isUsedTab && group.totalQuantity > 0) {
                    console.warn(`⚠️ FIXING currentlyAvailable: Setting to group.totalQuantity=${group.totalQuantity}`);
                    group.currentlyAvailable = group.totalQuantity;
                }

                console.log(`✅ FINAL VALUES: ${group.name}`);
                console.log(`   totalImported: ${group.totalImported} (project-wide)`);
                console.log(`   totalUsed: ${group.totalUsed} (${isUsedTab && selectedMiniSection ? 'section-specific' : 'project-wide'})`);
                console.log(`   currentlyAvailable: ${group.currentlyAvailable} (project-wide)`);
                console.log(`   totalQuantity: ${group.totalQuantity} (display group)`);

                // ✅ VALIDATION: Ensure mathematical consistency
                if (group.totalImported < (group.totalUsed + group.currentlyAvailable)) {
                    console.warn(`⚠️ MATHEMATICAL INCONSISTENCY DETECTED for ${group.name}:`);
                    console.warn(`   totalImported (${group.totalImported}) < totalUsed (${group.totalUsed}) + currentlyAvailable (${group.currentlyAvailable})`);
                    console.warn(`   This should not happen with the new logic!`);
                }

                // Vendor payment: each batch's due is (billAmount ?? totalCost) − amountPaid,
                // then the dues are added, so an overpaid batch can't hide another batch's due.
                // Only batches with a payment status count; none means no payment tag.
                const payment = groupPayment(group.variants);
                group.hasPaymentRecord = payment.tracked;
                group.paymentTotalCost = payment.bill;
                group.amountPaid = payment.paid;
                group.amountRemaining = payment.due;
                group.paymentStatus = payment.status;

                // ✅ Where this material was used (by mini-section), sourced from the
                // project-wide used-materials list rather than group.variants — on the
                // available/imported tab, variants are purchase batches and never carry
                // a miniSectionId, so usage location is only recorded on materials.used.
                const usageTotals: Record<string, number> = {};
                (materials.used || []).forEach((m: any) => {
                    const mKey = `${m.name}-${m.unit}-${buildSpecsKey(m.specs)}`;
                    if (mKey === key && m.miniSectionId) {
                        usageTotals[m.miniSectionId] = (usageTotals[m.miniSectionId] || 0) + (Number(m.quantity) || 0);
                    }
                });
                group.usageLocations = Object.entries(usageTotals).map(([miniSectionId, qty]) => ({ miniSectionId, qty }));
            });

            const result = Object.values(grouped);

            // ✅ CRITICAL FIX: Sort grouped materials by newest first
            // After grouping, we need to re-sort by the most recent createdAt in each group
            result.sort((a: any, b: any) => {
                // Get the most recent date from variants in each group
                const getLatestDate = (group: any) => {
                    if (!group.variants || group.variants.length === 0) return new Date(0);

                    // Find the variant with the most recent date
                    const dates = group.variants
                        .map((v: any) => {
                            // Try to get date from the original material data
                            const dateStr = group.date || group.createdAt || group.addedAt;
                            return dateStr ? new Date(dateStr) : new Date(0);
                        })
                        .filter((d: Date) => !isNaN(d.getTime()));

                    return dates.length > 0 ? new Date(Math.max(...dates.map((d: Date) => d.getTime()))) : new Date(0);
                };

                const dateA = getLatestDate(a);
                const dateB = getLatestDate(b);

                // Sort descending (newest first)
                return dateB.getTime() - dateA.getTime();
            });

            if (result.length > 0) {
                if (result.length > 1) {
                    // Debug logging removed to prevent memory pressure
                }
            }

            // Debug final grouped results
            if (__DEV__) {
                // Debug logging removed to prevent memory pressure
            }

            return result;
        } catch (error) {
            console.error('Error grouping materials:', error);
            return [];
        }
    };
    // Helper function to validate API parameters
    const validateApiParameters = (params: any) => {
        const errors = [];

        if (!params.projectId || !isValidMongoId(params.projectId)) {
            errors.push('Invalid or missing projectId');
        }

        if (!params.sectionId || !isValidMongoId(params.sectionId)) {
            errors.push('Invalid or missing sectionId');
        }

        if (!params.miniSectionId || !isValidMongoId(params.miniSectionId)) {
            errors.push('Invalid or missing miniSectionId');
        }

        if (!params.clientId) {
            errors.push('Missing clientId');
        }

        if (!params.materialUsages || !Array.isArray(params.materialUsages) || params.materialUsages.length === 0) {
            errors.push('Invalid or empty materialUsages array');
        }

        if (!params.user || !params.user.userId) {
            errors.push('Invalid or missing user data');
        }

        return errors;
    };

    // Handle adding material usage from the form (batch version)
    const handleAddMaterialUsage = async (
        miniSectionId: string,
        materialUsages: { materialId: string; quantity: number; work?: unknown }[]
    ) => {
        // Prevent duplicate submissions
        if (isLoadingRef.current || isAddingMaterialUsage) {
            toast.error('Please wait for the current operation to complete');
            return;
        }

        // Start loading animation
        startUsageLoadingAnimation();

        // Get user data and clientId for activity logging
        const user = await getUserData();
        const { getClientId } = require('@/functions/clientId');
        const clientId = await getClientId();

        if (!user || !clientId) {
            stopUsageLoadingAnimation();
            toast.error('Unable to get user information. Please try logging in again.');
            console.error('❌ Missing user data or clientId:', { user, clientId });
            return;
        }


        materialUsages.forEach((usage, index) => {
        });

        // ✅ FIXED: Skip frontend validation - let backend handle it
        // The backend API has comprehensive validation that checks:
        // - Material exists in database
        // - Sufficient quantity available
        // - Correct section permissions
        // - Valid cost calculations
        // Frontend validation was causing issues due to:
        // - State synchronization between parent/child components
        // - Pagination (only 7 items loaded at a time)
        // - Timing issues with async state updates


        // Resolve parent section ID to handle _id vs sectionId mismatches perfectly
        const selectedSectionDoc = miniSections.find(s => s._id === miniSectionId);
        const resolvedSectionId = (selectedSectionDoc?.mainSectionDetails?.sectionId) || sectionId;

        // Tag this usage with the mini-section's active construction phase (e.g. "Slab
        // Work") so cards can later show what work the material was used for. Fetches the
        // mini-section fresh (rather than trusting local `miniSections` state, which can be
        // stale) so an explicit phase link is never missed, and coerces IDs to strings since
        // one side comes from a Mongo ObjectId and the other from JSON. Uses the same
        // idempotent "ensure" call as the Active Phase panel, so the tracker (and its phases)
        // gets created on the fly if this mini-section has never been opened there. Still
        // best-effort — if it fails for any reason, usage proceeds untagged.
        let phaseId: string | undefined;
        let phaseName: string | undefined;
        try {
            const [freshMiniSectionRes, trackerData] = await Promise.all([
                apiClient.get('/api/mini-section', { params: { id: miniSectionId } }),
                constructionTrackerService.ensureTracker(
                    miniSectionId,
                    projectId as string,
                    projectName as string,
                    sectionName
                ),
            ]);
            const freshMiniSection = (freshMiniSectionRes.data as any)?.data?.[0];

            if (trackerData?.phases?.length) {
                const explicitPhaseId = freshMiniSection?.activePhaseId
                    ? String(freshMiniSection.activePhaseId)
                    : undefined;
                let phase = explicitPhaseId
                    ? trackerData.phases.find((p: any) => String(p._id) === explicitPhaseId)
                    : null;
                if (!phase) {
                    const sectionLower = (freshMiniSection?.name || selectedSectionDoc?.name || (trackerData as any).sectionName || '').toLowerCase();
                    phase = sectionLower.includes('foundation')
                        ? (trackerData.phases.find((p: any) => p.name?.toLowerCase() === 'excavation') || trackerData.phases[0])
                        : (trackerData.phases.find((p: any) => p.name?.toLowerCase().includes('column')) || trackerData.phases[0]);
                }
                if (phase) {
                    phaseId = String((phase as any)._id);
                    phaseName = phase.name;
                }
            }
        } catch (trackerError) {
            console.warn('⚠️ Could not resolve active phase for usage tagging:', trackerError);
        }

        // Create the API payload
        const apiPayload = {
            projectId: projectId,
            sectionId: resolvedSectionId,
            miniSectionId: miniSectionId,
            materialUsages: materialUsages,
            clientId: clientId,
            user: user,
            phaseId,
            phaseName,
        };

        // Validate parameters before making API call
        const validationErrors = validateApiParameters(apiPayload);
        if (validationErrors.length > 0) {
            stopUsageLoadingAnimation();
            console.error('❌ API Parameter validation failed:', validationErrors);
            toast.error(`Parameter validation failed: ${validationErrors.join(', ')}`);
            return;
        }


        let loadingToast: any = null;
        try {
            isLoadingRef.current = true;
            loadingToast = toast.loading(`Adding ${materialUsages.length} material usages...`);


            // Add request headers for debugging
            const requestConfig = {
                headers: {
                    'Content-Type': 'application/json',
                    'Accept': 'application/json',
                },
                timeout: 30000, // 30 second timeout
                validateStatus: function (status: number) {
                    // Don't throw for any status code, we'll handle it manually
                    return status < 500;
                }
            };


            const response = await apiClient.post(`/api/material-usage-batch`, apiPayload, requestConfig);
            const responseData = response.data as any;


            if (responseData.data) {
            }


            if (responseData.success) {
                // The work chosen was removed in the meantime: the usage is saved without it (Step 19)
                if (responseData.workDropped) toast.info('Saved. The work you chose is no longer available, so no work is set.');
                // Update loading message
                toast.loading('Refreshing materials...');

                // Log material activity for used materials
                if (responseData.data?.usedMaterials) {
                    // Find the mini-section name
                    const miniSection = miniSections.find(s => s._id === miniSectionId);
                    const miniSectionName = miniSection?.name || 'Unknown Section';

                    const usedMaterialsLog = responseData.data.usedMaterials.map((usedMaterial: any) => ({
                        name: usedMaterial.name,
                        unit: usedMaterial.unit,
                        specs: usedMaterial.specs || {},
                        qnt: usedMaterial.qnt,
                        perUnitCost: usedMaterial.perUnitCost || 0, // ✅ FIXED: Use perUnitCost
                        totalCost: usedMaterial.totalCost || 0, // ✅ FIXED: Use totalCost
                        addedAt: new Date(),
                    }));

                    // ✅ ACTIVITY LOGGING REMOVED - The batch API already handles MaterialActivity logging
                    // This prevents duplicate notifications in the activity feed
                }

                // Stop loading animation and show success
                stopUsageLoadingAnimation();
                toast.dismiss(loadingToast);

                // Only update UI if component is still mounted
                if (isMountedRef.current) {
                    // ✅ CRITICAL FIX: Close the form first to reset its state
                    setShowUsageForm(false);

                    // Refresh materials from API to get the latest data

                    // ✅ OPTIMIZED: Quick refresh since backend updates cache directly
                    // Short delay for backend to update cache
                    await new Promise(resolve => setTimeout(resolve, 500));

                    // Force refresh materials
                    await reloadMaterials(1);

                    // Short delay for state update
                    await new Promise(resolve => setTimeout(resolve, 300));


                    // Switch to "used" tab to show the newly added usage
                    setActiveTab('used');

                    // Show success message with material count
                    toast.success(`✅ ${materialUsages.length} material usages recorded! Check the "Used Materials" tab.`);

                    // 🔔 NEW: Send simple notification for material usage
                    try {

                        const staffName = user?.fullName || 'Staff Member';
                        const usageCount = materialUsages.length;
                        const totalValue = responseData.data?.totalCostOfUsedMaterials || 0;

                        // Create a clean, professional notification message
                        const notificationDetails = `Used ${usageCount} material${usageCount > 1 ? 's' : ''} worth ₹${totalValue.toLocaleString()}`;


                        const notificationSent = await sendProjectNotification({
                            projectId: projectId,
                            clientId: clientId || undefined,
                            activityType: 'usage_added',
                            staffName: staffName,
                            projectName: projectName,
                            details: notificationDetails,
                        });

                        if (notificationSent) {
                        } else {
                            console.warn('⚠️ Usage notification failed to send');
                        }
                    } catch (notificationError) {
                        console.error('❌ Usage notification error:', notificationError);
                    }
                }
            } else {
                throw new Error(responseData.error || 'Failed to add material usages');
            }
        } catch (error: any) {
            if (loadingToast) {
                toast.dismiss(loadingToast);
            }


            if (error?.response) {
            } else if (error?.request) {
            } else {
            }

            if (error?.config) {
            }


            // If batch API fails with 400 (bad request) or 405 (method not allowed), try fallback to single material API
            if (error?.response?.status === 400 || error?.response?.status === 405 || error?.response?.status === 404) {

                try {
                    loadingToast = toast.loading('Retrying with alternative method...');

                    // Process materials one by one using the original API
                    let successCount = 0;
                    let failCount = 0;

                    for (const usage of materialUsages) {
                        try {
                            const singleApiPayload = {
                                projectId: projectId,
                                sectionId: resolvedSectionId,
                                miniSectionId: miniSectionId,
                                materialId: usage.materialId,
                                qnt: usage.quantity,
                                clientId: clientId // Add clientId to single API payload
                            };

                            const singleResponse = await apiClient.post(`/api/material-usage`, singleApiPayload, {
                                headers: {
                                    'Content-Type': 'application/json',
                                },
                                timeout: 15000,
                            });
                            const singleResponseData = singleResponse.data as any;

                            if (singleResponseData.success) {
                                successCount++;
                            } else {
                                failCount++;
                            }
                        } catch (singleError: any) {
                            failCount++;
                        }
                    }

                    toast.dismiss(loadingToast);

                    if (successCount > 0) {
                        toast.success(`${successCount} material usages recorded successfully!`);

                        // Refresh materials and update UI
                        await new Promise(resolve => setTimeout(resolve, 500));
                        await reloadMaterials(1);
                        await new Promise(resolve => setTimeout(resolve, 500));

                        // Stop loading animation
                        stopUsageLoadingAnimation();

                        if (isMountedRef.current) {
                            setActiveTab('used');
                            setShowUsageForm(false);
                        }

                        if (failCount > 0) {
                            toast.error(`${failCount} materials failed to process`);
                        }

                        return; // Exit successfully
                    } else {
                        throw new Error(`All ${failCount} materials failed to process`);
                    }
                } catch (fallbackError: any) {
                    console.error('❌ Fallback single API also failed:', fallbackError);
                    toast.error('Both batch and single material APIs failed. Please try again.');
                }
            }

            const errorMessage = error?.response?.data?.error ||
                error?.response?.data?.message ||
                error?.message ||
                'Failed to add material usages';

            toast.error(errorMessage);
            stopUsageLoadingAnimation();
        } finally {
            isLoadingRef.current = false;
        }
    };

    const handleAddUsage = async (
        materialName: string,
        unit: string,
        variantId: string,
        quantity: number,
        specs: Record<string, any>
    ) => {
        toast.error('Please use the "Add Usage" button at the top to add material usage');
    };

    const handleTransferMaterial = async (
        materialName: string,
        unit: string,
        variantId: string,
        quantity: number,
        specs: Record<string, any>,
        targetProjectId: string
    ) => {

        let loadingToast: any = null;
        try {
            loadingToast = toast.loading('Transferring material...');

            // Get client ID and user data
            const { getClientId } = require('@/functions/clientId');
            const clientId = await getClientId();
            const user = await getUserData();

            if (!clientId) {
                throw new Error('Client ID not found');
            }

            if (!user) {
                throw new Error('User data not found');
            }


            // Get target project name for logging
            let targetProjectName = 'Unknown Project';
            try {
                // ✅ Validate targetProjectId before making API call
                if (!targetProjectId || targetProjectId === 'undefined' || targetProjectId === 'null') {
                    console.warn('⚠️ Target project ID is invalid, skipping project name fetch');
                    console.warn('   Received targetProjectId:', targetProjectId);
                } else {
                    const targetProjectResponse = await apiClient.get(`/api/project/${targetProjectId}?clientId=${clientId}`);
                    const targetProjectData = targetProjectResponse.data as any;
                    if (targetProjectData?.success) {
                        targetProjectName = targetProjectData.project?.name ||
                            targetProjectData.data?.name ||
                            targetProjectData.name ||
                            'Unknown Project';
                    }
                }
            } catch (projectError) {
                console.warn('⚠️ Could not fetch target project name:', projectError);
            }

            // Find the material details for cost calculation
            const sourceMaterial = materials?.available?.find(m => m._id === variantId);
            const perUnitCost = sourceMaterial?.price || 0;
            const totalTransferCost = perUnitCost * quantity;


            // API call to transfer material
            const transferPayload = {
                fromProjectId: projectId,
                toProjectId: targetProjectId,
                materialName,
                unit,
                variantId,
                quantity,
                specs,
                clientId
            };


            const response = await apiClient.post(`/api/material/transfer`, transferPayload);
            const responseData = response.data as any;

            toast.dismiss(loadingToast);

            if (responseData.success) {

                try {
                    const transferActivityPayload = {
                        clientId,
                        projectId, // Source project
                        projectName, // Source project name
                        sectionName,
                        materials: [{
                            name: materialName,
                            unit: unit,
                            specs: specs || {},
                            qnt: quantity,
                            perUnitCost: perUnitCost,
                            totalCost: totalTransferCost,
                            cost: totalTransferCost, // For notification compatibility
                            transferDetails: {
                                fromProject: {
                                    id: projectId,
                                    name: projectName
                                },
                                toProject: {
                                    id: targetProjectId,
                                    name: targetProjectName
                                }
                            }
                        }],
                        message: `Material transferred from "${projectName}" to "${targetProjectName}"`,
                        activity: 'transferred', // New activity type for transfers
                        user,
                        date: new Date().toISOString(),
                    };

                    const activityResponse = await apiClient.post(`/api/materialActivity`, transferActivityPayload);
                } catch (activityError) {
                    console.error('❌ Failed to log transfer activity:', activityError);
                }

                toast.success(`Successfully transferred ${quantity} ${unit} of ${materialName} to ${targetProjectName}`);

                await reloadMaterials(1);

            } else {
                throw new Error(responseData.error || responseData.message || 'Transfer failed');
            }

        } catch (error: any) {
            console.error('\n❌ MATERIAL TRANSFER ERROR:');
            console.error('Error Type:', error?.constructor?.name);
            console.error('Error Message:', error?.message);

            if (error?.response) {
                console.error('API Response Error:');
                console.error('  - Status:', error.response.status);
                console.error('  - Data:', JSON.stringify(error.response.data, null, 2));
            }


            if (loadingToast) toast.dismiss(loadingToast);

            const errorMessage = error.response?.data?.error ||
                error.response?.data?.message ||
                error.message ||
                'Failed to transfer material';
            toast.error(errorMessage);
        }
    };

    const getNextSlabName = (sections: Section[]): string => {
        const slabNumbers: number[] = [];

        sections.forEach(s => {
            const lower = (s.name || '').toLowerCase().trim();
            if (lower.includes('foundation') || lower.includes('terrace')) return;

            // Numeric forms: "Slab 1", "slab-2", "slab 3", "Slab No. 4", "1st Slab", "2 slab"
            const numMatch = lower.match(/slab\s*(?:no\.?\s*)?[-#]?\s*(\d+)|(\d+)\s*(?:st|nd|rd|th)?\s*slab/);
            if (numMatch) {
                const val = parseInt(numMatch[1] || numMatch[2], 10);
                if (!isNaN(val)) slabNumbers.push(val);
                return;
            }

            // Ordinal-word forms: "First Slab" … "Tenth Slab"
            const slabIdx = SLAB_ORDINALS.findIndex(o => lower.includes(`${o.toLowerCase()} slab`));
            if (slabIdx !== -1) {
                slabNumbers.push(slabIdx + 1);
            }
        });

        if (slabNumbers.length === 0) return 'Slab 1';
        const maxNum = Math.max(...slabNumbers);
        return `Slab ${maxNum + 1}`;
    };

    const handleAutoAddSlab = () => {
        const nextName = getNextSlabName(miniSections);
        handleAddSection(nextName);
    };

    const handleAddSection = async (overrideName?: string) => {
        const resolvedName = overrideName !== undefined ? overrideName : newSectionName.trim();
        if (!resolvedName) {
            toast.error('Please enter a section name');
            return;
        }

        // Check if component is mounted
        if (!isMountedRef.current) {
            console.warn('⚠️ Component unmounted, aborting section addition');
            return;
        }

        const { addSection } = require('@/functions/details');
        const { logMiniSectionCreated } = require('@/utils/activityLogger');

        const sectionData = {
            name: resolvedName,
            projectDetails: {
                projectName: projectName,
                projectId: projectId
            },
            mainSectionDetails: {
                sectionName: sectionName,
                sectionId: sectionId
            }
        };

        console.log('📝 Adding mini-section:', sectionData);

        let loadingToast: any = null;
        try {
            loadingToast = toast.loading('Adding section...');

            // Call API to add section
            const res: any = await addSection(sectionData, sendProjectNotification);

            console.log('✅ Add section API response:', res);

            // Check if component is still mounted after API call
            if (!isMountedRef.current) {
                console.warn('⚠️ Component unmounted after API call, aborting state update');
                toast.dismiss(loadingToast);
                return;
            }

            toast.dismiss(loadingToast);

            if (res && res.success) {
                console.log('✅ Section added successfully, refetching sections...');

                // Show success message
                toast.success("Section added successfully");

                // Optimistically update miniSections state with the newly created section
                const addedSection = res.section || res.data;
                if (addedSection) {
                    setMiniSections(prev => {
                        const exists = prev.some(s => s._id === addedSection._id);
                        if (!exists) {
                            return sortMiniSections([...prev, addedSection]);
                        }
                        return prev;
                    });
                }

                // Log activity (fire-and-forget, don't block UI update)
                setTimeout(() => {
                    logMiniSectionCreated(
                        projectId,
                        projectName,
                        sectionId,
                        sectionName,
                        res.section?._id || res.data?._id || 'unknown',
                        resolvedName
                    ).catch((err: any) => {
                        console.error('Failed to log activity:', err);
                    });
                }, 0);

                // ✅ CRITICAL FIX: Trigger refresh to fetch updated mini-sections
                console.log('🔄 Triggering mini-section refresh...');
                setMiniSectionRefreshTrigger(prev => prev + 1);

                // Clear form and close modal only when using the manual modal flow
                if (overrideName === undefined) {
                    setNewSectionName('');
                    setNewSectionDesc('');
                    setShowAddSectionModal(false);
                }

                console.log('✅ Section addition complete');
            } else {
                console.error('❌ API returned success: false');
                throw new Error(res?.error || res?.message || 'Failed to add section');
            }
        } catch (error: any) {
            if (loadingToast) {
                toast.dismiss(loadingToast);
            }
            console.error('❌ Add section error:', error);

            // Check if component is still mounted before showing error
            if (!isMountedRef.current) {
                return;
            }

            const errorMessage = error?.response?.data?.error ||
                error?.response?.data?.message ||
                error?.message ||
                'Failed to add section';
            toast.error(errorMessage);
        }
    };

    // Function to handle deleting a mini-section
    const handleDeleteSection = async (miniSectionId: string, miniSectionName: string) => {
        try {
            // Show confirmation alert
            Alert.alert(
                'Delete Slab',
                `Are you sure you want to delete "${miniSectionName}"? This action cannot be undone.`,
                [
                    {
                        text: 'Cancel',
                        style: 'cancel',
                    },
                    {
                        text: 'Delete',
                        style: 'destructive',
                        onPress: async () => {
                            let loadingToast: any = null;
                            try {
                                loadingToast = toast.loading('Deleting section...');

                                // ✅ OPTIMISTIC UPDATE: Immediately remove from UI
                                const originalMiniSections = [...miniSections];
                                setMiniSections(prev => prev.filter(section => section._id !== miniSectionId));

                                // If the deleted mini-section was selected, reset the filter immediately
                                if (selectedMiniSection === miniSectionId) {
                                    setSelectedMiniSection(null);
                                }

                                // Use the correct delete function from details.ts
                                const { deleteMiniSection } = require('@/functions/details');

                                // Prepare section data for notification
                                const sectionData = {
                                    name: miniSectionName,
                                    sectionName: sectionName, // Parent section name
                                    projectId: projectId,
                                    projectName: projectName
                                };

                                // Call the delete function with notification callback
                                const result = await deleteMiniSection(miniSectionId, sectionData, sendProjectNotification);

                                toast.dismiss(loadingToast);

                                if (result && result.success) {
                                    toast.success(`"${miniSectionName}" deleted successfully`);

                                    // ✅ CRITICAL FIX: Trigger refresh to fetch updated mini-sections
                                    console.log('🔄 Triggering mini-section refresh after deletion...');
                                    setMiniSectionRefreshTrigger(prev => prev + 1);

                                    // Reload materials to reflect the changes
                                    await reloadMaterials(1, true);

                                    // Log activity (optional)
                                    try {
                                        const user = await getUserData();
                                        console.log(`Mini-section "${miniSectionName}" deleted by ${user.fullName}`);
                                    } catch (logError) {
                                        // Silent error for logging
                                    }
                                } else {
                                    // ✅ ROLLBACK: Restore original state if API call failed
                                    setMiniSections(originalMiniSections);
                                    throw new Error(result?.error || result?.message || 'Failed to delete section');
                                }
                            } catch (error: any) {
                                if (loadingToast) {
                                    toast.dismiss(loadingToast);
                                }

                                // ✅ ROLLBACK: Restore original state on error by re-triggering full fetch
                                const originalMiniSections = miniSections.filter(section => section._id !== miniSectionId);
                                if (originalMiniSections.length < miniSections.length) {
                                    // Trigger a full re-fetch (includes additional mini-sections from materials/labor)
                                    setMiniSectionRefreshTrigger(prev => prev + 1);
                                }

                                console.error('Delete section error:', error);

                                const errorMessage = error?.response?.data?.error ||
                                    error?.response?.data?.message ||
                                    error?.message ||
                                    'Failed to delete section';
                                toast.error(errorMessage);
                            }
                        },
                    },
                ]
            );
        } catch (error: any) {
            console.error('Error showing delete confirmation:', error);
            toast.error('Failed to show delete confirmation');
        }
    };

    // ✅ NEW: Helper function to check if mini-section has used materials
    const checkMiniSectionHasUsedMaterials = (miniSectionId: string): boolean => {
        return materials.used.some(material => material.miniSectionId === miniSectionId);
    };

    // ✅ NEW: Helper function to get used materials count in mini-section
    const getUsedMaterialsInMiniSection = (miniSectionId: string) => {
        const usedMaterials = materials.used.filter(material => material.miniSectionId === miniSectionId);
        const materialCount = usedMaterials.length;
        const totalValue = usedMaterials.reduce((sum, material) => sum + (material.totalCost || material.price * material.quantity || 0), 0);

        return {
            count: materialCount,
            totalValue: totalValue,
            materials: usedMaterials
        };
    };

    // ✅ UPDATED: Enhanced handleDeleteSection with validation
    const handleDeleteSectionWithValidation = async (miniSectionId: string, miniSectionName: string) => {
        try {
            // ✅ NEW: Check if mini-section has used materials before deletion
            const hasUsedMaterials = checkMiniSectionHasUsedMaterials(miniSectionId);

            if (hasUsedMaterials) {
                // Get detailed information about used materials
                const usedMaterialsInfo = getUsedMaterialsInMiniSection(miniSectionId);

                // Show warning alert for mini-sections with used materials
                Alert.alert(
                    'Cannot Delete Slab',
                    `Cannot delete "${miniSectionName}" because it contains ${usedMaterialsInfo.count} used material${usedMaterialsInfo.count > 1 ? 's' : ''} worth ₹${usedMaterialsInfo.totalValue.toLocaleString()}.\n\nDeleting this slab would disturb the project calculations and material tracking.\n\nTo delete this slab, please first remove or transfer all used materials from it.`,
                    [
                        {
                            text: 'OK',
                            style: 'default'
                        }
                    ]
                );
                return; // Exit early, don't proceed with deletion
            }

            // Show confirmation alert for mini-sections without used materials
            Alert.alert(
                'Delete Slab',
                `Are you sure you want to delete "${miniSectionName}"? This action cannot be undone.`,
                [
                    {
                        text: 'Cancel',
                        style: 'cancel',
                    },
                    {
                        text: 'Delete',
                        style: 'destructive',
                        onPress: async () => {
                            let loadingToast: any = null;
                            try {
                                loadingToast = toast.loading('Deleting section...');

                                // ✅ OPTIMISTIC UPDATE: Immediately remove from UI
                                const originalMiniSections = [...miniSections];
                                setMiniSections(prev => prev.filter(section => section._id !== miniSectionId));

                                // If the deleted mini-section was selected, reset the filter immediately
                                if (selectedMiniSection === miniSectionId) {
                                    setSelectedMiniSection(null);
                                }

                                // Use the correct delete function from details.ts
                                const { deleteMiniSection } = require('@/functions/details');

                                // Prepare section data for notification
                                const sectionData = {
                                    name: miniSectionName,
                                    sectionName: sectionName, // Parent section name
                                    projectId: projectId,
                                    projectName: projectName
                                };

                                // Call the delete function with notification callback
                                const result = await deleteMiniSection(miniSectionId, sectionData, sendProjectNotification);

                                toast.dismiss(loadingToast);

                                if (result && result.success) {
                                    toast.success(`"${miniSectionName}" deleted successfully`);

                                    // ✅ CRITICAL FIX: Trigger refresh to fetch updated mini-sections
                                    console.log('🔄 Triggering mini-section refresh after deletion...');
                                    setMiniSectionRefreshTrigger(prev => prev + 1);

                                    // Reload materials to reflect the changes
                                    await reloadMaterials(1, true);

                                    // Log activity (optional)
                                    try {
                                        const user = await getUserData();
                                        console.log(`Mini-section "${miniSectionName}" deleted by ${user.fullName}`);
                                    } catch (logError) {
                                        // Silent error for logging
                                    }
                                } else {
                                    // ✅ ROLLBACK: Restore original state if API call failed
                                    setMiniSections(originalMiniSections);
                                    throw new Error(result?.error || result?.message || 'Failed to delete section');
                                }
                            } catch (error: any) {
                                if (loadingToast) {
                                    toast.dismiss(loadingToast);
                                }

                                // ✅ ROLLBACK: Restore original state on error by re-triggering full fetch
                                const originalMiniSections = miniSections.filter(section => section._id !== miniSectionId);
                                if (originalMiniSections.length < miniSections.length) {
                                    // Trigger a full re-fetch (includes additional mini-sections from materials/labor)
                                    setMiniSectionRefreshTrigger(prev => prev + 1);
                                }

                                console.error('Delete section error:', error);

                                const errorMessage = error?.response?.data?.error ||
                                    error?.response?.data?.message ||
                                    error?.message ||
                                    'Failed to delete section';
                                toast.error(errorMessage);
                            }
                        },
                    },
                ]
            );
        } catch (error: any) {
            console.error('Error showing delete confirmation:', error);
            toast.error('Failed to show delete confirmation');
        }
    };

    // ✅ FIXED: Simplified getCurrentData with safety checks and proper typing
    const getCurrentData = (): Material[] => {

        // ✅ SAFETY CHECK: Ensure materials state exists
        if (!materials || !materials.available || !materials.used) {
            return [] as Material[];
        }

        // ✅ CRITICAL FIX: Return API data directly without additional filtering
        // The API already handles pagination and filtering, so we don't need to filter again
        const rawMaterials: Material[] = activeTab === 'imported' ? (materials?.available || []) : (materials?.used || []);

        // Material AVAILABLE is shared project-wide, but material USAGE is
        // section-specific: a building only shows the material it actually used.
        if (activeTab === 'used') {
            let list = rawMaterials;

            // Restrict to this section/building's own usage.
            // Match any alias of this section (see belongsToCurrentSection) — not just the
            // route ID, since usage is saved under the mini-section's parent section ID.
            if (sectionId) {
                list = list.filter(belongsToCurrentSection);
            }

            // Optional further narrowing to a selected mini-section (sub-phase).
            if (selectedMiniSection && isValidMongoId(selectedMiniSection)) {
                list = list.filter(m => m.miniSectionId === selectedMiniSection);
            }

            return list;
        }

        return rawMaterials;
    };

    const getGroupedData = () => {
        const currentMaterials = getCurrentData();
        const isUsedTab = activeTab === 'used';

        // ✅ SAFETY CHECK: Ensure we have valid materials before grouping
        if (!currentMaterials || !Array.isArray(currentMaterials)) {
            return [];
        }

        return getGroupedMaterialsWithCompleteData(currentMaterials, isUsedTab);
    };

    const totalItems = activeTab === 'imported'
        ? (materials?.pagination?.available?.totalItems || 0)
        // Used is section-scoped client-side, so count the filtered entries actually shown.
        : getCurrentData().length;

    useEffect(() => {
        fetchMaterials(1, MATERIALS_FETCH_LIMIT, true);

        // ✅ CRITICAL FIX: Refresh mini-sections when switching to "used" tab
        if (activeTab === 'used') {
            console.log('🔄 Switched to used tab - refreshing mini-sections');
            setMiniSectionRefreshTrigger(prev => prev + 1);
        }
    }, [activeTab, selectedMiniSection]);

    // A single selected calendar date filters used materials down to just that day —
    // compares by local calendar date, not the raw timestamp.
    const filterByUsedDate = (materialsList: Material[]) => {
        if (!usedDateFilter) return materialsList;
        return materialsList.filter(material => {
            const dateStr = material.createdAt || material.addedAt || material.date;
            const date = new Date(dateStr);
            if (isNaN(date.getTime())) return false;
            return date.toDateString() === usedDateFilter.toDateString();
        });
    };

    // Flat, name-sorted view of used materials (bypasses date grouping — used when
    // the A–Z / Z–A sort is active instead of the oldest/newest date sort).
    const getUsedSortedByName = () => {
        const materials = filterByUsedDate(getCurrentData());
        const grouped = getGroupedMaterialsWithCompleteData(materials, true);
        return [...grouped].sort((a: any, b: any) =>
            usedSortOrder === 'name-desc' ? b.name.localeCompare(a.name) : a.name.localeCompare(b.name)
        );
    };

    // Material Available — sort by name and/or filter down to a single vendor
    // payment status. Materials with no recorded payment have no status and only
    // appear under "all".
    const getAvailableFilteredSorted = () => {
        let list = getGroupedMaterialsWithCompleteData(materials?.available || [], false);

        if (isProjectAdmin && availablePaymentFilter !== 'all') {
            list = list.filter((m: any) => m.paymentStatus === availablePaymentFilter);
        }

        if (availableSortOrder === 'name-asc') {
            list = [...list].sort((a: any, b: any) => a.name.localeCompare(b.name));
        } else if (availableSortOrder === 'name-desc') {
            list = [...list].sort((a: any, b: any) => b.name.localeCompare(a.name));
        }

        return list;
    };

    const getGroupedByDate = () => {
        if (activeTab !== 'used') {
            return null;
        }

        const materials = filterByUsedDate(getCurrentData());
        const groupedByDate: { [date: string]: Material[] } = {};

        materials.forEach(material => {
            try {
                const dateStr = material.createdAt || material.addedAt || material.date;
                const date = new Date(dateStr);

                if (isNaN(date.getTime())) {
                    console.warn('Invalid date for material:', material.name, dateStr);
                    // Use a fallback date key
                    const dateKey = 'unknown-date';
                    if (!groupedByDate[dateKey]) {
                        groupedByDate[dateKey] = [];
                    }
                    groupedByDate[dateKey].push(material);
                    return;
                }

                // Use ISO date string (YYYY-MM-DD) as key for proper sorting
                const dateKey = date.toISOString().split('T')[0]; // "2025-12-07"

                if (!groupedByDate[dateKey]) {
                    groupedByDate[dateKey] = [];
                }
                groupedByDate[dateKey].push(material);
            } catch (error) {
                console.error('Error processing material date:', material.name, error);
            }
        });

        const sortedDates = Object.keys(groupedByDate).sort((a, b) => {
            // ISO dates can be sorted alphabetically
            return usedSortOrder === 'date-oldest' ? a.localeCompare(b) : b.localeCompare(a);
        });

        return sortedDates.map(date => ({
            date,
            materials: getGroupedMaterialsWithCompleteData(groupedByDate[date], true)
        }));
    };

    const formatDateHeader = (dateString: string) => {
        try {
            if (dateString === 'unknown-date') {
                return 'Unknown Date';
            }

            const date = new Date(dateString + 'T00:00:00');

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

            return date.toLocaleDateString('en-US', {
                year: 'numeric',
                month: 'long',
                day: 'numeric'
            });
        } catch (error) {
            console.error('Error formatting date header:', dateString, error);
            return 'Unknown Date';
        }
    };

    // Calculate these values - they will update when dependencies change
    const filteredMaterials = getCurrentData();
    const groupedMaterials = getGroupedData();
    const totalCost = filteredMaterials.reduce((sum, material) => sum + (material.price * material.quantity), 0);

    // Pagination calculations using API totals
    // Minimal logging for debugging (only in development)
    if (__DEV__ && consoleLogCount < MAX_CONSOLE_LOGS) {
        consoleLogCount++;
    }

    const formatPrice = (price: number) => `₹${price.toLocaleString('en-IN')}`;
    const getSectionName = (sectionId: string | undefined) => {
        if (!sectionId) return 'Unassigned';
        const section = predefinedSections.find(s => s._id === sectionId);
        return section ? section.name : 'Unassigned';
    };

    // The request id of the submit being tried (kept on a retry)
    const materialRequest = useRef<{ key: string; id: string } | null>(null);
    const addMaterialRequest = async (materialsToAdd: MaterialEntry[], message: string) => {

        // Prevent duplicate submissions
        if (isLoadingRef.current || isAddingMaterial) {
            toast.error('Please wait for the current operation to complete');
            return;
        }

        // Validation before sending
        if (!projectId) {
            toast.error("Project ID is missing");
            return;
        }

        if (!materialsToAdd || materialsToAdd.length === 0) {
            toast.error("No materials to send");
            return;
        }

        // Start loading animation (no toast - handled by MaterialFormModal)
        startMaterialLoadingAnimation();

        // Transform materials to match API format
        const formattedMaterials = materialsToAdd.map((material: any) => ({
            projectId: projectId,
            materialName: material.materialName,
            unit: material.unit,
            specs: material.specs || {},
            qnt: material.qnt,
            perUnitCost: material.perUnitCost, // ✅ FIXED: Use perUnitCost instead of cost
            mergeIfExists: material.mergeIfExists !== undefined ? material.mergeIfExists : true,
            contractor_name: material.contractor_name || '', // ✅ NEW: Include contractor_name
            // ✅ Carry payment status/amount from the PaymentStep through to the API.
            // Stays undefined when no payment was recorded so the card shows no tag.
            paymentStatus: material.paymentStatus || undefined,
            amountPaid: material.amountPaid !== undefined && material.amountPaid !== null && material.amountPaid !== ''
                ? Number(material.amountPaid) || 0
                : undefined,
            // Vendor bill date from the payment step (ISO YYYY-MM-DD); optional
            billingDate: material.billingDate || undefined,
            // When the vendor will be paid — required by the API whenever
            // paymentStatus is 'partial'/'unpaid' (PaymentStep enforces this
            // before the form can even be submitted).
            commitmentDate: material.commitmentDate || undefined,
            // Uploaded bill photos from the payment step ([{ url, publicId }]);
            // stays undefined when no bill was attached
            billImages: Array.isArray(material.billImages) && material.billImages.length > 0
                ? material.billImages
                : undefined,
            // Site / material photos with location from the photo step
            materialImages: Array.isArray(material.materialImages) && material.materialImages.length > 0
                ? material.materialImages
                : undefined,
            // Who paid, on projects with a partnership
            paidBy: material.paidBy || undefined,
        }));


        try {
            // Get user details from AsyncStorage to send in headers
            const userDetailsString = await AsyncStorage.getItem("user");
            let userDetails = null;

            if (userDetailsString) {
                try {
                    userDetails = JSON.parse(userDetailsString);
                } catch (parseError) {
                    console.error('Failed to parse user details:', parseError);
                }
            }

            // Make API call with user details in headers
            // One request id for one submit, kept when it is tried again after no answer or a server
            // error: the server then saves the materials once. A new list gets a new id.
            const submitKey = JSON.stringify(formattedMaterials);
            if (materialRequest.current?.key !== submitKey) materialRequest.current = { key: submitKey, id: newRequestId('material') };
            const res = await apiClient.post(`/api/material`, formattedMaterials, {
                headers: {
                    ...(userDetails && { 'x-user-details': JSON.stringify(userDetails) }),
                    'x-request-id': materialRequest.current.id,
                }
            });
            materialRequest.current = null;

            const responseData = res.data as any;
            reportLedgerResult(responseData?.partnershipLedger);

            // Check response
            if (responseData.success && responseData.results && Array.isArray(responseData.results)) {

                // Count what was saved: results[i].saved, or success on the old server
                const outcome = purchaseOutcome(responseData);
                const successCount = outcome.savedCount;
                const failCount = outcome.failedCount;

                responseData.results.forEach((result: any, index: number) => {
                });

                if (successCount > 0) {
                    const successfulResults = responseData.results.filter((_: any, i: number) => outcome.saved[i]);

                    const successfulMaterials = successfulResults.map((result: any) => {
                        const inputQnt = result.input?.qnt || 0;
                        const inputPerUnitCost = result.input?.perUnitCost || 0;
                        const inputTotalCost = result.input?.totalCost || (inputQnt * inputPerUnitCost);

                        const materialData = {
                            name: result.input?.materialName || result.material?.name || 'Unknown Material',
                            unit: result.input?.unit || result.material?.unit || 'unit',
                            specs: result.input?.specs || result.material?.specs || {},
                            qnt: inputQnt, // ✅ ALWAYS use input quantity (what was actually added)
                            perUnitCost: inputPerUnitCost, // ✅ Use input per-unit cost
                            totalCost: inputTotalCost, // ✅ Use input total cost
                            cost: inputTotalCost, // ✅ For notification compatibility
                            addedAt: new Date(),
                        };

                        return materialData;
                    });

                    successfulMaterials.forEach((material: any, index: number) => {
                    });

                    // Only log activity if we have successful materials
                    if (successfulMaterials.length > 0) {

                        // ✅ REMOVED: logMaterialImported() call
                        // The backend API (/api/material/add-stock) already creates MaterialActivity entries
                        // with detailed information (activity: "imported"). Creating a duplicate regular Activity
                        // here was causing simple text notifications instead of detailed material cards.
                        // Now only the MaterialActivity from the backend will be shown in notifications.
                        try {

                            const staffName = user?.firstName ? `${user.firstName} ${user.lastName || ''}`.trim() : 'Staff Member';
                            const materialCount = successfulMaterials.length;
                            const totalValue = successfulMaterials.reduce((sum: number, m: any) => sum + (m.totalCost || 0), 0);

                            const notificationDetails = `Added ${materialCount} material${materialCount > 1 ? 's' : ''} worth ₹${totalValue.toLocaleString()}`;

                            const notificationSent = await sendProjectNotification({
                                projectId: projectId,
                                clientId: clientId || undefined,
                                activityType: 'material_added',
                                staffName: staffName,
                                projectName: projectName,
                                details: notificationDetails,
                            });

                            if (notificationSent) {
                            } else {
                                console.warn('⚠️ STEP 3 WARNING: Simple notification failed to send');
                            }
                        } catch (notificationError) {
                            console.error('❌ STEP 3 FAILED: Simple notification error:', notificationError);
                            // Don't fail the whole operation if notification fails
                        }
                    }
                }

                // ✅ OPTIMIZED: Quick refresh since backend updates cache directly

                // Short delay for backend to update cache (much faster now!)
                await new Promise(resolve => setTimeout(resolve, 500));

                // Force refresh to get updated cache
                await reloadMaterials(1);

                // Short delay for state update
                await new Promise(resolve => setTimeout(resolve, 300));

                stopMaterialLoadingAnimation();

                // Show appropriate toast messages
                if (successCount > 0 && failCount === 0) {
                    // All materials added successfully
                    toast.success(`🎉 Successfully added ${successCount} material${successCount === 1 ? '' : 's'} to your project!`);
                } else if (failCount > 0) {
                    // Partly saved, or nothing saved. An alert stays until it is read, so the
                    // user adds again only what the server names, not the whole list.
                    Alert.alert(
                        successCount > 0 ? 'Some Materials Were Not Saved' : 'No Material Was Saved',
                        outcome.message
                            || (successCount > 0
                                ? `${successCount} of ${successCount + failCount} materials were saved. Add only the missing ${failCount} again.`
                                : 'No material was saved. Please try again.')
                    );
                }
            } else if (responseData.success) {
                console.warn('⚠️ API returned success but no results array');

                await new Promise(resolve => setTimeout(resolve, 500));
                await reloadMaterials(1);
                await new Promise(resolve => setTimeout(resolve, 300));

                stopMaterialLoadingAnimation();
                toast.success('✅ Material added successfully');
            } else {

                console.error('❌ API returned success: false');
                const errorMsg = typeof responseData.error === 'string'
                    ? responseData.error
                    : (responseData.message || 'Failed to add materials');

                stopMaterialLoadingAnimation();
                toast.error(errorMsg);
                throw new Error(errorMsg);
            }

        } catch (error) {
            console.error("Material request error:", error);
            // The server refused it and saved nothing: the next try is a new request
            if (!keepRequestId((error as { response?: { status?: number } })?.response?.status)) materialRequest.current = null;

            // ✅ FIXED: More defensive check for error object
            const hasResponse = error && typeof error === 'object' && 'response' in error;

            // Stop loading animation and show error
            stopMaterialLoadingAnimation();
            toast.dismiss(); // Dismiss loading toast

            // No answer: the materials may be saved. Reload and say so, never add twice by itself.
            if (isNoAnswer(error)) {
                const unknownMsg = 'The materials may already be saved. Check the list before adding them again.';
                Alert.alert('No Answer From the Server', unknownMsg);
                reloadMaterials(1);
                throw new Error(unknownMsg);
            }

            // Enhanced error logging for debugging
            if (hasResponse) {
                const axiosError = error as { response?: { status?: number, data?: any, statusText?: string } };
                console.error("=== API ERROR DETAILS ===");
                console.error("Status:", axiosError.response?.status);
                console.error("Status Text:", axiosError.response?.statusText);
                console.error("Response Data:", axiosError.response?.data);
                console.error("========================");

                const errorMessage = axiosError.response?.data?.message ||
                    axiosError.response?.data?.error ||
                    `API Error: ${axiosError.response?.status}`;
                toast.error(errorMessage);
                throw new Error(errorMessage); // ✅ FIXED: Throw error to propagate to MaterialFormModal
            } else {
                console.error("Non-Axios error:", error);
                const errorMsg = (error as any)?.message || "Failed to add materials";
                toast.error(errorMsg);

                // ✅ FIXED: Always throw a proper Error object
                if (error instanceof Error) {
                    throw error;
                } else {
                    throw new Error(errorMsg);
                }
            }
        }
    };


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
                hideMenu={true}
                sectionCompleted={sectionCompleted}
                onToggleSectionCompletion={isProjectAdmin ? handleCompletionButtonPress : undefined}
                isUpdatingCompletion={isUpdatingCompletion}
                onContractorPress={isProjectAdmin ? handleContractorPress : undefined}
                onEquipmentPress={handleEquipmentPress}
                onOtherCostPress={handleOtherCostPress}
                onLaborPress={handleLaborPress}
                onReportPress={selectedMiniSection ? handleGenerateReport : undefined}
                isGeneratingReport={generatingReport}
                onStockReportPress={handleGenerateStockReport}
                isGeneratingStockReport={generatingStockReport}
                onMaterialAnalysisPress={selectedMiniSection ? handleMaterialAnalysisPress : undefined}
                onPartnershipPress={canOpenPartnership ? handlePartnershipPress : undefined}
            />

            {/* Section Completed Info Banner — material operations are disabled when completed */}
            {sectionCompleted && (
                <View style={{ marginHorizontal: 16, marginTop: 6, marginBottom: 6 }}>
                    <View style={actionStyles.sectionCompletedBanner}>
                        <Ionicons name="checkmark-circle" size={16} color={Colors.successText} />
                        <Text style={actionStyles.sectionCompletedText}>
                            This section is completed. Material operations are disabled.
                        </Text>
                    </View>
                </View>
            )}

            <MaterialFormModal
                visible={showMaterialForm}
                projectId={projectId}
                projectName={projectName}
                onClose={() => setShowMaterialForm(false)}
                onSubmit={async (materials, message) => {
                    try {
                        await addMaterialRequest(materials, message);
                        setShowMaterialForm(false);
                    } catch (error) {
                        // ✅ FIXED: Defensive error logging to prevent crashes
                        console.error('❌ Error caught in MaterialFormModal onSubmit:', error);

                        if (error && typeof error === 'object') {
                            console.error('Error type:', typeof error);
                            console.error('Error message:', (error as any)?.message || 'No message');
                            console.error('Error stack:', (error as any)?.stack || 'No stack trace');
                        } else {
                            console.error('Error is not an object:', error);
                        }

                        // Re-throw to let MaterialFormModal show error
                        // ✅ FIXED: Ensure we always throw a proper Error object
                        if (error instanceof Error) {
                            throw error;
                        } else if (error && typeof error === 'object' && (error as any).message) {
                            throw new Error((error as any).message);
                        } else {
                            throw new Error('Failed to add materials');
                        }
                    }
                }}
            />
            <MaterialUsageForm
                visible={showUsageForm}
                onClose={() => setShowUsageForm(false)}
                onSubmit={handleAddMaterialUsage}
                availableMaterials={(materials?.available || []).filter(m => {
                    // Batches at 0 are loaded only to show their due; they can't be used
                    if (!hasStockLeft(m)) return false;
                    // Show materials that have no sectionId (global) OR match current sectionId
                    return !m.sectionId || belongsToCurrentSection(m);
                })}
                miniSections={miniSections}
                projectId={projectId}
                sectionId={sectionId}
                sectionName={sectionName}
                pastWorks={((materials?.used || []) as any[]).map((m) => m?.work).filter((w) => w?.type === 'other' && w?.name).map((w) => String(w.name))}
                miniSectionCompletions={miniSectionCompletions}
            />

            {!lockedTab && (
                <TabSelector
                    activeTab={activeTab}
                    onSelectTab={setActiveTab}
                />
            )}

            {/* Page heading — fixed above the scroll area so it never scrolls away.
                The title always keeps its own full line. Material Used has one
                action, so it sits beside the title; Material Available has two
                (order from a shop, or enter a purchase by hand), so they get an
                even row of their own underneath instead of squeezing the title. */}
            {(() => {
                const canOrder = activeTab === 'imported' && !!projectId;
                const addPurchase = (
                    <TouchableOpacity
                        style={[pageBannerStyles.addMaterialBtn, canOrder && pageBannerStyles.actionHalf]}
                        activeOpacity={0.75}
                        disabled={isAddingMaterial || sectionCompleted}
                        onPress={() => {
                            if (sectionCompleted) {
                                toast.error('Cannot add materials to a completed section. Please reopen the section first.');
                                return;
                            }
                            setShowMaterialForm(true);
                        }}
                        accessibilityRole="button"
                        accessibilityLabel="Add purchase material by hand"
                    >
                        {isAddingMaterial
                            ? <Ionicons name="sync" size={16} color={Colors.onPrimary} />
                            : <Ionicons name="add" size={18} color={Colors.onPrimary} />}
                        <Text style={pageBannerStyles.addMaterialBtnText} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.85}>
                            {canOrder ? 'Add Purchase' : 'Add Purchase Material'}
                        </Text>
                    </TouchableOpacity>
                );
                const addUsage = (
                    <TouchableOpacity
                        style={pageBannerStyles.addMaterialBtn}
                        activeOpacity={0.75}
                        disabled={sectionCompleted}
                        onPress={() => {
                            if (sectionCompleted) {
                                toast.error('Cannot add material usage to a completed section. Please reopen the section first.');
                                return;
                            }
                            setShowUsageForm(true);
                        }}
                        accessibilityRole="button"
                        accessibilityLabel="Add material usage"
                    >
                        <Ionicons name="add" size={18} color={Colors.onPrimary} />
                        <Text style={pageBannerStyles.addMaterialBtnText}>Add Usage</Text>
                    </TouchableOpacity>
                );
                return (
                    <View style={pageBannerStyles.heading}>
                        <View style={pageBannerStyles.headingRow}>
                            <Text style={pageBannerStyles.headingTitle} numberOfLines={1} accessibilityRole="header">
                                {activeTab === 'used' ? 'Material Used' : 'Material Available'}
                            </Text>
                            {activeTab === 'used' ? addUsage : !canOrder && addPurchase}
                        </View>

                        {canOrder && (
                            <View style={pageBannerStyles.actionsRow}>
                                {/* Order from a shop instead of entering a purchase by hand (vendor plan step 21) */}
                                <TouchableOpacity
                                    style={[pageBannerStyles.orderBtn, pageBannerStyles.actionHalf]}
                                    activeOpacity={0.75}
                                    onPress={() => router.push(orderMaterialHref({ projectId, projectName, ...(sectionId ? { sectionId, sectionName } : {}) }))}
                                    accessibilityRole="button"
                                    accessibilityLabel="Order material from a shop"
                                >
                                    <Ionicons name="cart-outline" size={18} color={Colors.primaryText} />
                                    <Text style={pageBannerStyles.orderBtnText} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.85}>
                                        Order from Shop
                                    </Text>
                                </TouchableOpacity>
                                {addPurchase}
                            </View>
                        )}
                    </View>
                );
            })()}

            <ScrollView
                ref={scrollViewRef}
                style={styles.scrollContainer}
                showsVerticalScrollIndicator={false}
                contentContainerStyle={styles.scrollContent}
            >

                {/* Compact Filters - Only visible in "Material Available" tab */}
                {activeTab === 'imported' && (
                    <View style={sectionStyles.filtersContainer}>
                        <View style={{ flexDirection: 'row', gap: 8 }}>
                            <TouchableOpacity
                                ref={availableSortTriggerRef}
                                onPress={() => openDropdown(availableSortTriggerRef, setAvailableSortMenuAnchor, setShowAvailableSortMenu)}
                                style={[dropdownStyles.trigger, { flex: 1 }]}
                                activeOpacity={0.7}
                            >
                                <Text style={dropdownStyles.triggerText} numberOfLines={1}>
                                    Sort: {AVAILABLE_SORT_OPTIONS.find(o => o.key === availableSortOrder)?.label}
                                </Text>
                                <Ionicons name={showAvailableSortMenu ? 'chevron-up' : 'chevron-down'} size={14} color={Colors.primaryText} />
                            </TouchableOpacity>

                            {isProjectAdmin && (
                                <TouchableOpacity
                                    ref={availablePaymentTriggerRef}
                                    onPress={() => openDropdown(availablePaymentTriggerRef, setAvailablePaymentMenuAnchor, setShowAvailablePaymentMenu)}
                                    style={[dropdownStyles.trigger, { flex: 1 }]}
                                    activeOpacity={0.7}
                                >
                                    <Text style={dropdownStyles.triggerText} numberOfLines={1}>
                                        Payment: {PAYMENT_FILTER_OPTIONS.find(o => o.key === availablePaymentFilter)?.label}
                                    </Text>
                                    <Ionicons name={showAvailablePaymentMenu ? 'chevron-up' : 'chevron-down'} size={14} color={Colors.primaryText} />
                                </TouchableOpacity>
                            )}
                        </View>
                    </View>
                )}

                <Modal visible={showAvailableSortMenu} transparent animationType="fade" onRequestClose={() => setShowAvailableSortMenu(false)}>
                    <TouchableOpacity style={dropdownStyles.fullScreenBackdrop} activeOpacity={1} onPress={() => setShowAvailableSortMenu(false)}>
                        {availableSortMenuAnchor && (
                            <View style={[dropdownStyles.floatingMenu, { top: availableSortMenuAnchor.y, left: availableSortMenuAnchor.x, width: availableSortMenuAnchor.width }]}>
                                {AVAILABLE_SORT_OPTIONS.map(opt => (
                                    <TouchableOpacity
                                        key={String(opt.key)}
                                        style={dropdownStyles.menuItem}
                                        onPress={() => { setAvailableSortOrder(opt.key); setShowAvailableSortMenu(false); }}
                                    >
                                        <Text style={[dropdownStyles.menuItemText, availableSortOrder === opt.key && dropdownStyles.menuItemTextActive]}>
                                            {opt.label}
                                        </Text>
                                        {availableSortOrder === opt.key && <Ionicons name="checkmark" size={16} color={Colors.primaryText} />}
                                    </TouchableOpacity>
                                ))}
                            </View>
                        )}
                    </TouchableOpacity>
                </Modal>

                {isProjectAdmin && (
                    <Modal visible={showAvailablePaymentMenu} transparent animationType="fade" onRequestClose={() => setShowAvailablePaymentMenu(false)}>
                        <TouchableOpacity style={dropdownStyles.fullScreenBackdrop} activeOpacity={1} onPress={() => setShowAvailablePaymentMenu(false)}>
                            {availablePaymentMenuAnchor && (
                                <View style={[dropdownStyles.floatingMenu, { top: availablePaymentMenuAnchor.y, left: availablePaymentMenuAnchor.x, width: availablePaymentMenuAnchor.width }]}>
                                    {PAYMENT_FILTER_OPTIONS.map(opt => (
                                        <TouchableOpacity
                                            key={opt.key}
                                            style={dropdownStyles.menuItem}
                                            onPress={() => { setAvailablePaymentFilter(opt.key); setShowAvailablePaymentMenu(false); }}
                                        >
                                            <Text style={[dropdownStyles.menuItemText, availablePaymentFilter === opt.key && dropdownStyles.menuItemTextActive]}>
                                                {opt.label}
                                            </Text>
                                            {availablePaymentFilter === opt.key && <Ionicons name="checkmark" size={16} color={Colors.primaryText} />}
                                        </TouchableOpacity>
                                    ))}
                                </View>
                            )}
                        </TouchableOpacity>
                    </Modal>
                )}

                {/* Compact Filters - Only visible in "Used Materials" tab */}
                {activeTab === 'used' && (
                    <View style={sectionStyles.filtersContainer}>
                        {/* Section Filter - Compact Dropdown */}
                        <View style={sectionStyles.filterRow}>
                            {/* Check icon for mini-section completion status - Clickable to toggle */}
                            <TouchableOpacity
                                onPress={() => {
                                    if (selectedMiniSection) {
                                        // Find the selected mini-section name
                                        const selectedSection = miniSections.find(s => s._id === selectedMiniSection);
                                        const sectionName = selectedSection?.name || 'Unknown Section';

                                        // Toggle completion status
                                        toggleMiniSectionCompletionDirect(selectedMiniSection, sectionName);
                                    }
                                }}
                                disabled={!selectedMiniSection || miniSectionLoadingStates[selectedMiniSection || '']}
                                activeOpacity={0.7}
                                style={{ width: 40, height: 40, alignItems: 'center', justifyContent: 'center', marginLeft: -6, marginRight: 2 }}
                                accessibilityRole="checkbox"
                                accessibilityState={{ checked: !!(selectedMiniSection && miniSectionCompletions[selectedMiniSection]), disabled: !selectedMiniSection }}
                                accessibilityLabel="Mark slab complete"
                            >
                                <Ionicons
                                    name={
                                        selectedMiniSection && miniSectionCompletions[selectedMiniSection]
                                            ? "checkmark-circle"
                                            : "checkmark-circle-outline"
                                    }
                                    size={22}
                                    color={
                                        !selectedMiniSection
                                            ? Colors.textTertiary // Very light gray when no selection (disabled)
                                            : miniSectionLoadingStates[selectedMiniSection || '']
                                                ? Colors.textTertiary // Medium gray when loading
                                                : miniSectionCompletions[selectedMiniSection]
                                                    ? Colors.successText // Green for completed
                                                    : Colors.textSecondary // Gray for not completed
                                    }
                                />
                            </TouchableOpacity>

                            {miniSections.length > 0 ? (
                                <View style={sectionStyles.compactSectionSelector}>
                                    {/* Simple Inline Dropdown */}
                                    <View style={{
                                        flex: 1,
                                        position: 'relative'
                                    }}>
                                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                                            {/* Main Button */}
                                            <TouchableOpacity
                                                style={{
                                                    flex: 1,
                                                    flexDirection: 'row',
                                                    alignItems: 'center',
                                                    justifyContent: 'space-between',
                                                    paddingHorizontal: 10,
                                                    paddingVertical: 8,
                                                    backgroundColor: Colors.surface, // Always white background
                                                    borderRadius: 12,
                                                    borderWidth: 1,
                                                    borderColor: Colors.border, // Always show border
                                                    minHeight: 40,
                                                    shadowColor: '#000',
                                                    shadowOffset: { width: 0, height: 1 },
                                                    shadowOpacity: 0.04,
                                                    shadowRadius: 1,
                                                    elevation: 1,
                                                }}
                                                onPress={() => {
                                                    // ✅ Refresh mini-sections before opening modal
                                                    setMiniSectionRefreshTrigger(prev => prev + 1);
                                                    setShowSectionModal(true);
                                                }}
                                                activeOpacity={0.7}
                                            >
                                                <Text style={{
                                                    flex: 1,
                                                    fontSize: 14,
                                                    color: Colors.textPrimary,
                                                    fontWeight: '600',
                                                    marginRight: 6,
                                                }} numberOfLines={1}>
                                                    {getSelectedSectionName()}
                                                </Text>
                                                <Ionicons
                                                    name="chevron-down"
                                                    size={14}
                                                    color={Colors.textSecondary}
                                                />
                                            </TouchableOpacity>

                                            {/* Add Button */}
                                            <TouchableOpacity
                                                style={{
                                                    backgroundColor: Colors.primary,
                                                    width: 40,
                                                    height: 40,
                                                    borderRadius: 12,
                                                    justifyContent: 'center',
                                                    alignItems: 'center',
                                                }}
                                                onPress={handleAutoAddSlab}
                                                activeOpacity={0.7}
                                                accessibilityRole="button"
                                                accessibilityLabel="Add slab"
                                            >
                                                <Ionicons name="add" size={20} color={Colors.onPrimary} />
                                            </TouchableOpacity>
                                        </View>


                                    </View>
                                </View>
                            ) : (
                                <View style={sectionStyles.noSectionsWrapper}>
                                    <View style={sectionStyles.noSectionsCompact}>
                                        <Ionicons name="alert-circle-outline" size={16} color={Colors.warningText} />
                                        <Text style={sectionStyles.noSectionsTextCompact}>No slabs</Text>
                                    </View>
                                    <SectionManager
                                        onSectionSelect={(sectionId) => {
                                            // SectionManager auto-selects its internal placeholder
                                            // ('default-section') on mount when it has no real
                                            // mini-sections yet — that must map to "All Sections"
                                            // (null), not be set as a literal selected ID, or the
                                            // dropdown ends up showing "Unknown Section".
                                            if (sectionId === 'all-sections' || sectionId === 'default-section') {
                                                setSelectedMiniSection(null);
                                            } else if (isValidMongoId(sectionId)) {
                                                setSelectedMiniSection(sectionId);
                                            } else {
                                                setSelectedMiniSection(null);
                                            }
                                        }}
                                        onAddSection={async (newSection) => {
                                            // Refetch sections after adding a new one
                                            // ✅ FIX: Use refresh trigger to run full fetch (including additional mini-sections)
                                            setMiniSectionRefreshTrigger(prev => prev + 1);
                                        }}
                                        selectedSection={null}
                                        sections={[]}
                                        compact={true}
                                        projectDetails={{
                                            projectName: projectName,
                                            projectId: projectId
                                        }}
                                        mainSectionDetails={{
                                            sectionName: sectionName,
                                            sectionId: sectionId
                                        }}
                                        miniSectionCompletions={miniSectionCompletions}
                                        onToggleMiniSectionCompletion={toggleMiniSectionCompletionDirect}
                                        miniSectionLoadingStates={miniSectionLoadingStates}
                                    />
                                </View>
                            )}
                        </View>

                        {/* Sort by name or date, and jump to a specific day */}
                        <View style={{ marginTop: 8 }}>
                            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                                <TouchableOpacity
                                    ref={usedSortTriggerRef}
                                    onPress={() => openDropdown(usedSortTriggerRef, setUsedSortMenuAnchor, setShowUsedSortMenu)}
                                    style={[dropdownStyles.trigger, { flex: 1 }]}
                                    activeOpacity={0.7}
                                >
                                    <Text style={dropdownStyles.triggerText} numberOfLines={1}>
                                        Sort: {USED_SORT_OPTIONS.find(o => o.key === usedSortOrder)?.label}
                                    </Text>
                                    <Ionicons name={showUsedSortMenu ? 'chevron-up' : 'chevron-down'} size={14} color={Colors.primaryText} />
                                </TouchableOpacity>

                                <TouchableOpacity
                                    onPress={() => setShowUsedDatePicker(true)}
                                    style={{
                                        flexDirection: 'row', alignItems: 'center', gap: 4,
                                        paddingHorizontal: 12, minHeight: 40, borderRadius: 12,
                                        backgroundColor: usedDateFilter ? Colors.primary : Colors.primaryLight,
                                    }}
                                >
                                    <Ionicons name="calendar-outline" size={15} color={usedDateFilter ? Colors.onPrimary : Colors.primaryText} />
                                    <Text style={{ fontSize: 14, fontWeight: '700', color: usedDateFilter ? Colors.onPrimary : Colors.primaryText }}>
                                        {usedDateFilter ? usedDateFilter.toLocaleDateString('en-IN') : 'Date'}
                                    </Text>
                                </TouchableOpacity>

                                {usedDateFilter && (
                                    <TouchableOpacity onPress={() => setUsedDateFilter(null)} hitSlop={12} accessibilityRole="button" accessibilityLabel="Clear date filter">
                                        <Ionicons name="close-circle" size={20} color={Colors.textSecondary} />
                                    </TouchableOpacity>
                                )}
                            </View>
                        </View>

                        <Modal visible={showUsedSortMenu} transparent animationType="fade" onRequestClose={() => setShowUsedSortMenu(false)}>
                            <TouchableOpacity style={dropdownStyles.fullScreenBackdrop} activeOpacity={1} onPress={() => setShowUsedSortMenu(false)}>
                                {usedSortMenuAnchor && (
                                    <View style={[dropdownStyles.floatingMenu, { top: usedSortMenuAnchor.y, left: usedSortMenuAnchor.x, width: usedSortMenuAnchor.width }]}>
                                        {USED_SORT_OPTIONS.map(opt => (
                                            <TouchableOpacity
                                                key={opt.key}
                                                style={dropdownStyles.menuItem}
                                                onPress={() => { setUsedSortOrder(opt.key); setShowUsedSortMenu(false); }}
                                            >
                                                <Text style={[dropdownStyles.menuItemText, usedSortOrder === opt.key && dropdownStyles.menuItemTextActive]}>
                                                    {opt.label}
                                                </Text>
                                                {usedSortOrder === opt.key && <Ionicons name="checkmark" size={16} color={Colors.primaryText} />}
                                            </TouchableOpacity>
                                        ))}
                                    </View>
                                )}
                            </TouchableOpacity>
                        </Modal>

                        {showUsedDatePicker && (
                            <DateTimePicker
                                value={usedDateFilter || new Date()}
                                mode="date"
                                display={Platform.OS === 'ios' ? 'spinner' : 'default'}
                                maximumDate={new Date()}
                                onChange={(event, selectedDate) => {
                                    setShowUsedDatePicker(Platform.OS === 'ios');
                                    if (selectedDate) {
                                        setUsedDateFilter(selectedDate);
                                    }
                                }}
                            />
                        )}

                        {/* ── Active Phase — merged into the same card, only when a mini-section is selected ── */}
                        {selectedMiniSection && (() => {
                            const activePhaseFromTracker = getActivePhaseForMiniSection();
                            const defaultPhaseObject: Phase = {
                                _id: 'default-column-work',
                                name: 'Column Work',
                                order: 0,
                                status: 'NOT_STARTED',
                                progress: 0,
                                subPhases: [],
                                dailyUpdates: [],
                                images: [],
                                documents: []
                            };
                            const activePhase = activePhaseFromTracker || defaultPhaseObject;
                            const STATUS_META: Record<string, { label: string; color: string }> = {
                                // Text-safe tones (≥4.5:1 on white and on their own 10% tint)
                                NOT_STARTED: { label: 'Not Started', color: Colors.textSecondary },
                                IN_PROGRESS: { label: 'In Progress', color: Colors.primaryText },
                                ON_HOLD: { label: 'On Hold', color: Colors.warningText },
                                COMPLETED: { label: 'Completed', color: Colors.successText },
                            };

                            return (
                                <>
                                    {/* Divider between mini-section selector and active phase */}
                                    <View style={{ height: 1, backgroundColor: Colors.fillStrong, marginTop: 8, marginBottom: 8 }} />

                                    {/* Header — tap most of the row to expand/collapse; tap the phase name itself to change it */}
                                    <TouchableOpacity
                                        activeOpacity={0.7}
                                        onPress={toggleActivePhasePanel}
                                        style={{ flexDirection: 'row', alignItems: 'center' }}
                                    >
                                        <View style={{
                                            width: 40, height: 40, borderRadius: 12,
                                            backgroundColor: Colors.primaryLight,
                                            alignItems: 'center', justifyContent: 'center', marginRight: 12,
                                        }}>
                                            <Ionicons name="construct-outline" size={19} color={Colors.primaryText} />
                                        </View>
                                        <View style={{ flex: 1 }}>
                                            <Text style={{ fontSize: 13, color: Colors.textSecondary, fontWeight: '500', marginBottom: 2 }}>
                                                Active phase
                                            </Text>
                                            {/* Plain text name + a small "Change" link next to it — no box, reads naturally */}
                                            <TouchableOpacity
                                                activeOpacity={0.6}
                                                onPress={async (e: any) => {
                                                    e?.stopPropagation?.();
                                                    const ok = await ensureTrackerExists();
                                                    if (!ok) return;
                                                    setShowPhaseSelectorModal(true);
                                                }}
                                                style={{
                                                    flexDirection: 'row', alignItems: 'baseline', alignSelf: 'flex-start', maxWidth: '100%',
                                                }}
                                            >
                                                <Text style={{ fontSize: 17, fontWeight: '700', color: Colors.textPrimary, letterSpacing: -0.3, marginRight: 8, flexShrink: 1 }} numberOfLines={1}>
                                                    {activePhase.name}
                                                </Text>
                                                <Text style={{ fontSize: 13, fontWeight: '600', color: Colors.primaryText }}>
                                                    Change ›
                                                </Text>
                                            </TouchableOpacity>
                                        </View>
                                        <View style={{
                                            backgroundColor: STATUS_META[activePhase.status]?.color + '18',
                                            paddingHorizontal: 10, paddingVertical: 5, borderRadius: 20, marginRight: 6,
                                        }}>
                                            <Text style={{ fontSize: 12, fontWeight: '600', color: STATUS_META[activePhase.status]?.color }}>
                                                {STATUS_META[activePhase.status]?.label}
                                            </Text>
                                        </View>
                                        <View style={{
                                            transform: [{ rotate: isActivePhasePanelExpanded ? '180deg' : '0deg' }],
                                        }}>
                                            <Ionicons name="chevron-down" size={20} color={Colors.textSecondary} />
                                        </View>
                                    </TouchableOpacity>

                                    {/* Progress bar + actions — only when expanded */}
                                    {isActivePhasePanelExpanded && (
                                        <>
                                            <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: 6, marginTop: 11 }}>
                                                <Text style={{ fontSize: 13, color: Colors.textSecondary, fontWeight: '500' }}>Phase progress</Text>
                                                <Text style={{ fontSize: 13, fontWeight: '700', fontVariant: ['tabular-nums'], color: STATUS_META[activePhase.status]?.color }}>{activePhase.progress}%</Text>
                                            </View>
                                            <View style={{ height: 6, backgroundColor: Colors.fill, borderRadius: 3, overflow: 'hidden' }}>
                                                <View style={{ height: '100%', borderRadius: 3, width: `${activePhase.progress}%` as any, backgroundColor: STATUS_META[activePhase.status]?.color }} />
                                            </View>

                                            {/* Quick progress buttons — only for phases without their own sub-phase breakdown.
                                                Reaching 100% surfaces the "Next Phase" suggestion modal below instead of
                                                auto-advancing. Phases with sub-phases (e.g. Slab Work) are driven entirely
                                                by completing each sub-phase individually. */}
                                            {(!activePhase.subPhases || activePhase.subPhases.length === 0) && (
                                                <View style={{ marginTop: 13, borderTopWidth: 1, borderTopColor: Colors.borderLight, paddingTop: 11 }}>
                                                    <View style={{ flexDirection: 'row', gap: 6 }}>
                                                        {[0, 25, 50, 75, 100].map(pct => {
                                                            const isSelected = activePhase.progress === pct;
                                                            const isSaving = savingSubPhase === activePhase._id;
                                                            return (
                                                                <TouchableOpacity
                                                                    key={pct}
                                                                    style={{
                                                                        flex: 1, alignItems: 'center', justifyContent: 'center', minHeight: 40,
                                                                        borderRadius: 10, borderWidth: 1,
                                                                        borderColor: isSelected ? STATUS_META[activePhase.status]?.color || Colors.primaryText : Colors.border,
                                                                        backgroundColor: isSelected ? (STATUS_META[activePhase.status]?.color || Colors.primaryText) + '15' : 'transparent',
                                                                    }}
                                                                    onPress={() => updatePhaseProgress(activePhase, pct)}
                                                                    disabled={isSaving}
                                                                    activeOpacity={0.7}
                                                                    accessibilityRole="button"
                                                                    accessibilityState={{ selected: isSelected }}
                                                                    accessibilityLabel={`Set progress to ${pct} percent`}
                                                                >
                                                                    <Text style={{
                                                                        fontSize: 13, fontWeight: '700',
                                                                        color: isSelected ? STATUS_META[activePhase.status]?.color || Colors.primaryText : Colors.textSecondary,
                                                                    }}>{pct}%</Text>
                                                                </TouchableOpacity>
                                                            );
                                                        })}
                                                    </View>
                                                </View>
                                            )}

                                            {/* ── Sub-phase breakdown (own toggle), nested within the same card ── */}
                                            {activePhase.subPhases && activePhase.subPhases.length > 0 && (
                                                <View style={{
                                                    backgroundColor: Colors.background, borderRadius: 10, borderWidth: 1,
                                                    borderColor: Colors.border, marginTop: 10, overflow: 'hidden',
                                                }}>
                                                    {/* Section header — toggles the whole breakdown list at once */}
                                                    <TouchableOpacity
                                                        activeOpacity={0.7}
                                                        onPress={toggleSubPhaseSection}
                                                        style={{
                                                            flexDirection: 'row', alignItems: 'center',
                                                            paddingHorizontal: 12, minHeight: 44,
                                                        }}
                                                    >
                                                        <Text style={{ flex: 1, fontSize: 14, fontWeight: '700', color: Colors.textPrimary }}>
                                                            {activePhase.name} Breakdown
                                                        </Text>
                                                        <Text style={{ fontSize: 13, color: Colors.textSecondary, fontWeight: '600', marginRight: 8, fontVariant: ['tabular-nums'] }}>
                                                            {activePhase.subPhases.filter(sp => sp.status === 'COMPLETED').length}/{activePhase.subPhases.length}
                                                        </Text>
                                                        <View style={{
                                                            transform: [{ rotate: isSubPhaseSectionExpanded ? '180deg' : '0deg' }],
                                                        }}>
                                                            <Ionicons name="chevron-down" size={18} color={Colors.textSecondary} />
                                                        </View>
                                                    </TouchableOpacity>

                                                    {isSubPhaseSectionExpanded && (
                                                        <View style={{ paddingHorizontal: 11, paddingBottom: 11 }}>
                                                            {activePhase.subPhases.map(sp => {
                                                                const spMeta = STATUS_META[sp.status];
                                                                const isSaving = savingSubPhase === sp._id;
                                                                return (
                                                                    <View key={sp._id} style={{
                                                                        backgroundColor: Colors.surface, borderRadius: 9,
                                                                        padding: 11, marginBottom: 7, borderWidth: 1, borderColor: Colors.border,
                                                                    }}>
                                                                        <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 7 }}>
                                                                            <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: spMeta?.color || Colors.textTertiary, marginRight: 8 }} />
                                                                            <Text style={{ flex: 1, fontSize: 13, fontWeight: '600', color: Colors.textPrimary }}>{sp.name}</Text>
                                                                            {isSaving
                                                                                ? <Text style={{ fontSize: 12, color: Colors.textSecondary }}>Saving…</Text>
                                                                                : <Text style={{ fontSize: 13, fontWeight: '700', color: spMeta?.color || Colors.textTertiary }}>{sp.progress}%</Text>
                                                                            }
                                                                        </View>
                                                                        <View style={{ height: 6, backgroundColor: Colors.fill, borderRadius: 3, overflow: 'hidden', marginBottom: 10 }}>
                                                                            <View style={{ height: '100%', borderRadius: 3, width: `${sp.progress}%` as any, backgroundColor: spMeta?.color || Colors.textTertiary }} />
                                                                        </View>
                                                                        <View style={{ flexDirection: 'row', gap: 6 }}>
                                                                            {[0, 25, 50, 75, 100].map(pct => (
                                                                                <TouchableOpacity
                                                                                    key={pct}
                                                                                    style={{
                                                                                        flex: 1, alignItems: 'center', justifyContent: 'center', minHeight: 36,
                                                                                        borderRadius: 8, borderWidth: 1,
                                                                                        borderColor: sp.progress === pct ? spMeta?.color || Colors.primaryText : Colors.border,
                                                                                        backgroundColor: sp.progress === pct ? (spMeta?.color || Colors.primaryText) + '15' : 'transparent',
                                                                                    }}
                                                                                    onPress={() => updateSubPhaseProgress(activePhase, sp, pct)}
                                                                                    disabled={isSaving}
                                                                                    hitSlop={{ top: 4, bottom: 4 }}
                                                                                    accessibilityRole="button"
                                                                                    accessibilityLabel={`Set ${sp.name} to ${pct} percent`}
                                                                                    activeOpacity={0.7}
                                                                                >
                                                                                    <Text style={{
                                                                                        fontSize: 13, fontWeight: '700',
                                                                                        color: sp.progress === pct ? spMeta?.color || Colors.primaryText : Colors.textSecondary,
                                                                                    }}>{pct}%</Text>
                                                                                </TouchableOpacity>
                                                                            ))}
                                                                        </View>
                                                                    </View>
                                                                );
                                                            })}
                                                        </View>
                                                    )}
                                                </View>
                                            )}
                                        </>
                                    )}
                                </>
                            );
                        })()}
                    </View>
                )}

                <View style={styles.materialsSection}>
                    {!materials.error && ((activeTab === 'used' && selectedMiniSection) || (!materials.loading && totalItems > 0)) ? (
                        <View style={paginationStyles.headerContainer}>
                            {activeTab === 'used' && selectedMiniSection && (
                                <Text style={paginationStyles.filteredText}>(Filtered)</Text>
                            )}

                            {/* Material count */}
                            {!materials.loading && totalItems > 0 && (
                                <View style={paginationStyles.infoContainer}>
                                    <Text style={paginationStyles.infoText}>
                                        {totalItems} {activeTab === 'used' ? 'used materials' : 'available materials'}
                                    </Text>
                                </View>
                            )}
                        </View>
                    ) : null}
                    {materials.loading ? (
                        <MaterialListSkeleton count={4} />
                    ) : materials.error ? (
                        // The lists couldn't be loaded in full: no cards and no totals, so
                        // nothing partial is shown as if it were complete
                        <View style={styles.noMaterialsContainer} accessibilityRole="alert">
                            <Ionicons name="cloud-offline-outline" size={56} color={Colors.textTertiary} />
                            <Text style={styles.noMaterialsTitle}>Materials Not Loaded</Text>
                            <Text style={[styles.noMaterialsDescription, { marginBottom: 20 }]}>{materials.error}</Text>
                            <TouchableOpacity
                                style={{
                                    flexDirection: 'row',
                                    alignItems: 'center',
                                    justifyContent: 'center',
                                    backgroundColor: Colors.primary,
                                    paddingVertical: 12,
                                    paddingHorizontal: 26,
                                    borderRadius: 10,
                                    gap: 8,
                                }}
                                onPress={() => reloadMaterials(1, true)}
                                accessibilityRole="button"
                            >
                                <Ionicons name="refresh" size={20} color={Colors.onPrimary} />
                                <Text style={{ fontSize: 15, fontWeight: '600', color: Colors.onPrimary }}>Try Again</Text>
                            </TouchableOpacity>
                        </View>
                    ) : activeTab === 'used' ? (
                        // Used Materials tab - display API data directly
                        (() => {
                            if ((materials?.used?.length || 0) === 0) {
                                return (
                                    <View style={styles.noMaterialsContainer}>
                                        {miniSections.length === 0 && sectionName !== 'Project Stock' && !!sectionId ? (
                                            <>
                                                <Ionicons name="layers-outline" size={64} color={Colors.textTertiary} />
                                                <Text style={styles.noMaterialsTitle}>No Slabs Found</Text>
                                                <Text style={[styles.noMaterialsDescription, { marginBottom: 20 }]}>
                                                    Create slabs to organize and track material usage in different areas of your project.
                                                </Text>
                                                <TouchableOpacity
                                                    style={{
                                                        flexDirection: 'row',
                                                        alignItems: 'center',
                                                        justifyContent: 'center',
                                                        backgroundColor: Colors.primary,
                                                        paddingVertical: 12,
                                                        paddingHorizontal: 26,
                                                        borderRadius: 10,
                                                        gap: 8,
                                                        marginTop: 8,
                                                        shadowColor: '#3A78B5',
                                                        shadowOffset: { width: 0, height: 4 },
                                                        shadowOpacity: 0.3,
                                                        shadowRadius: 8,
                                                        elevation: 4,
                                                    }}
                                                    onPress={handleAutoAddSlab}
                                                >
                                                    <Ionicons name="add-circle" size={20} color={Colors.onPrimary} />
                                                    <Text style={{ fontSize: 15, fontWeight: '600', color: Colors.onPrimary }}>
                                                        Add Slab
                                                    </Text>
                                                </TouchableOpacity>
                                            </>
                                        ) : (
                                            <>
                                                <Ionicons name="cube-outline" size={64} color={Colors.textTertiary} />
                                                <Text style={styles.noMaterialsTitle}>No Materials Found</Text>
                                                <Text style={styles.noMaterialsDescription}>
                                                    {sectionName === 'Project Stock' || !sectionId
                                                        ? 'No used materials found for this project.'
                                                        : 'No used materials found for this section.'}
                                                </Text>
                                            </>
                                        )}
                                    </View>
                                );
                            }

                            // A–Z / Z–A sort shows a flat list (no date grouping); date-based
                            // sort (oldest/newest) keeps the existing grouped-by-day view.
                            if (usedSortOrder === 'name-asc' || usedSortOrder === 'name-desc') {
                                const flatSorted = getUsedSortedByName();
                                if (flatSorted.length === 0) {
                                    return (
                                        <View style={styles.noMaterialsContainer}>
                                            <Ionicons name="cube-outline" size={64} color={Colors.textTertiary} />
                                            <Text style={styles.noMaterialsTitle}>No Materials Found</Text>
                                            <Text style={styles.noMaterialsDescription}>
                                                {usedDateFilter
                                                    ? `No materials used on ${usedDateFilter.toLocaleDateString('en-IN')}.`
                                                    : 'No used materials found for this page.'}
                                            </Text>
                                        </View>
                                    );
                                }
                                return flatSorted.map((material: any, index: number) => (
                                    <MaterialCardEnhanced
                                        key={`${material.name}-${material.unit}-${JSON.stringify(material.specs || {})}-${material.totalCost || 0}`}
                                        material={material}
                                        animation={cardAnimations[index] || new Animated.Value(1)}
                                        activeTab={activeTab}
                                        onAddUsage={handleAddUsage}
                                        onTransferMaterial={handleTransferMaterial}
                                        currentProjectId={projectId}
                                        miniSections={miniSections}
                                        showMiniSectionLabel={!selectedMiniSection}
                                        userType={isProjectAdmin ? 'admin' : currentUserType}
                                        onRefresh={() => reloadMaterials(1, true)}
                                        canEdit={isProjectAdmin && (material.totalUsed || 0) === 0}
                                        lowStockThreshold={lowStockThreshold}
                                        isIgnored={ignoredMaterials.includes(`${material.name}-${material.unit}-${buildSpecsKey(material.specs)}`)}
                                        hidePaymentStatus={!isProjectAdmin}
                                    />
                                ));
                            }

                            // Group materials by date for display
                            const groupedByDate = getGroupedByDate();
                            if (!groupedByDate || groupedByDate.length === 0) {
                                return (
                                    <View style={styles.noMaterialsContainer}>
                                        <Ionicons name="cube-outline" size={64} color={Colors.textTertiary} />
                                        <Text style={styles.noMaterialsTitle}>No Materials Found</Text>
                                        <Text style={styles.noMaterialsDescription}>
                                            {usedDateFilter
                                                ? `No materials used on ${usedDateFilter.toLocaleDateString('en-IN')}.`
                                                : 'No used materials found for this page.'}
                                        </Text>
                                    </View>
                                );
                            }

                            return groupedByDate.map((dateGroup, dateIndex) => (
                                <View key={dateGroup.date} style={dateGroupStyles.dateGroupContainer}>
                                    {/* Date Header */}
                                    <View style={dateGroupStyles.dateHeader}>
                                        {/* Left: Material count */}
                                        <View style={dateGroupStyles.dateHeaderLeft}>
                                            <Ionicons name="cube-outline" size={16} color={Colors.textSecondary} />
                                            <Text style={dateGroupStyles.materialCountText}>
                                                {dateGroup.materials.length} {dateGroup.materials.length === 1 ? 'Material' : 'Materials'}
                                            </Text>
                                        </View>

                                        {/* Right: Date */}
                                        <View style={dateGroupStyles.dateHeaderRight}>
                                            <Text style={dateGroupStyles.dateHeaderText}>
                                                {formatDateHeader(dateGroup.date)}
                                            </Text>
                                            <Ionicons name="calendar-outline" size={16} color={Colors.textSecondary} />
                                        </View>
                                    </View>

                                    {/* Materials for this date */}
                                    {dateGroup.materials.map((material: any, index: number) => (
                                        <MaterialCardEnhanced
                                            key={`${dateGroup.date}-${material.name}-${material.unit}-${JSON.stringify(material.specs || {})}-${material.totalCost || 0}`}
                                            material={material}
                                            animation={cardAnimations[dateIndex * 10 + index] || new Animated.Value(1)}
                                            activeTab={activeTab}
                                            onAddUsage={handleAddUsage}
                                            onTransferMaterial={handleTransferMaterial}
                                            currentProjectId={projectId}
                                            miniSections={miniSections}
                                            showMiniSectionLabel={!selectedMiniSection}
                                            userType={isProjectAdmin ? 'admin' : currentUserType}
                                            onRefresh={() => reloadMaterials(1, true)}
                                            canEdit={isProjectAdmin && (material.totalUsed || 0) === 0}
                                            lowStockThreshold={lowStockThreshold}
                                            isIgnored={ignoredMaterials.includes(`${material.name}-${material.unit}-${buildSpecsKey(material.specs)}`)}
                                            hidePaymentStatus={!isProjectAdmin}
                                        />
                                    ))}
                                </View>
                            ));
                        })()
                    ) : (materials?.available?.length || 0) > 0 ? (
                        // Available Materials tab - display API data directly
                        (() => {
                            const availableFiltered = getAvailableFilteredSorted();
                            if (availableFiltered.length === 0) {
                                return (
                                    <View style={styles.noMaterialsContainer}>
                                        <Ionicons name="filter-outline" size={64} color={Colors.textTertiary} />
                                        <Text style={styles.noMaterialsTitle}>No Materials Match</Text>
                                        <Text style={styles.noMaterialsDescription}>
                                            No materials match the selected payment filter.
                                        </Text>
                                    </View>
                                );
                            }
                            return availableFiltered.map((material, index) => (
                                <MaterialCardEnhanced
                                    key={`${material.name}-${material.unit}-${JSON.stringify(material.specs || {})}-${material.totalCost || 0}`}
                                    material={material}
                                    animation={cardAnimations[index] || new Animated.Value(1)}
                                    activeTab={activeTab}
                                    onAddUsage={handleAddUsage}
                                    onTransferMaterial={handleTransferMaterial}
                                    currentProjectId={projectId}
                                    miniSections={miniSections}
                                    showMiniSectionLabel={false}
                                    userType={isProjectAdmin ? 'admin' : currentUserType}
                                    onRefresh={() => reloadMaterials(1, true)}
                                    canEdit={isProjectAdmin && (material.totalUsed || 0) === 0}
                                    lowStockThreshold={lowStockThreshold}
                                    isIgnored={ignoredMaterials.includes(`${material.name}-${material.unit}-${buildSpecsKey(material.specs)}`)}
                                    hidePaymentStatus={!isProjectAdmin}
                                />
                            ));
                        })()
                    ) : (
                        <View style={styles.noMaterialsContainer}>
                            <Ionicons name="cube-outline" size={64} color={Colors.textTertiary} />
                            <Text style={styles.noMaterialsTitle}>No Materials Available</Text>
                            <Text style={styles.noMaterialsDescription}>
                                No material available in this project.
                            </Text>
                        </View>
                    )}

                </View>
            </ScrollView>

            {/* Floating Low Stock Alert Indicator - draggable; tap (no drag) opens the alert */}
            {lowStockMaterials.length > 0 && !showLowStockAlert && (
                <PanGestureHandler
                    onGestureEvent={handleStockButtonGestureEvent}
                    onHandlerStateChange={handleStockButtonStateChange}
                >
                    <Animated.View
                        style={{
                            position: 'absolute',
                            top: 0,
                            left: 0,
                            transform: [
                                { translateX: Animated.add(stockButtonBase.x, stockButtonPan.x) },
                                { translateY: Animated.add(stockButtonBase.y, stockButtonPan.y) },
                            ],
                            backgroundColor: Colors.error,
                            borderRadius: 25,
                            width: STOCK_BUTTON_SIZE,
                            height: STOCK_BUTTON_SIZE,
                            alignItems: 'center',
                            justifyContent: 'center',
                            shadowColor: '#EF4444',
                            shadowOffset: { width: 0, height: 4 },
                            shadowOpacity: 0.3,
                            shadowRadius: 8,
                            elevation: 8,
                            zIndex: 1000,
                        }}
                    >
                        <Ionicons name="warning" size={24} color={Colors.onPrimary} />
                        <View style={{
                            position: 'absolute',
                            top: -5,
                            right: -5,
                            backgroundColor: Colors.surface,
                            borderRadius: 10,
                            minWidth: 20,
                            height: 20,
                            alignItems: 'center',
                            justifyContent: 'center',
                            borderWidth: 2,
                            borderColor: Colors.error,
                        }}>
                            <Text style={{
                                color: Colors.errorText,
                                fontSize: 11,
                                fontWeight: '700',
                            }}>
                                {lowStockMaterials.length}
                            </Text>
                        </View>
                    </Animated.View>
                </PanGestureHandler>
            )}

            {/* Custom Date Picker Modal */}
            <Modal
                visible={showCustomDatePicker}
                animationType="slide"
                transparent={true}
                onRequestClose={() => setShowCustomDatePicker(false)}
            >
                <View style={sectionStyles.modalOverlay}>
                    <View style={sectionStyles.modalContent}>
                        <Text style={sectionStyles.modalTitle}>Select Date Range</Text>

                        <Text style={sectionStyles.dateLabel}>Start Date</Text>
                        <TouchableOpacity
                            style={sectionStyles.dateButton}
                            onPress={() => setShowStartPicker(true)}
                        >
                            <Ionicons name="calendar" size={20} color={Colors.primaryText} />
                            <Text style={sectionStyles.dateButtonText}>
                                {customStartDate.toLocaleDateString()}
                            </Text>
                        </TouchableOpacity>

                        <Text style={sectionStyles.dateLabel}>End Date</Text>
                        <TouchableOpacity
                            style={sectionStyles.dateButton}
                            onPress={() => setShowEndPicker(true)}
                        >
                            <Ionicons name="calendar" size={20} color={Colors.primaryText} />
                            <Text style={sectionStyles.dateButtonText}>
                                {customEndDate.toLocaleDateString()}
                            </Text>
                        </TouchableOpacity>

                        <View style={sectionStyles.modalButtons}>
                            <TouchableOpacity
                                style={sectionStyles.modalCancelButton}
                                onPress={() => {
                                    setShowCustomDatePicker(false);
                                    setSelectedPeriod('All');
                                }}
                            >
                                <Text style={sectionStyles.modalCancelText}>Cancel</Text>
                            </TouchableOpacity>
                            <TouchableOpacity
                                style={sectionStyles.modalApplyButton}
                                onPress={() => {
                                    if (customStartDate > customEndDate) {
                                        toast.error('Start date must be before end date');
                                        return;
                                    }
                                    setShowCustomDatePicker(false);
                                    toast.success(`Showing materials from ${customStartDate.toLocaleDateString()} to ${customEndDate.toLocaleDateString()}`);
                                }}
                            >
                                <Text style={sectionStyles.modalApplyText}>Apply</Text>
                            </TouchableOpacity>
                        </View>
                    </View>
                </View>
            </Modal>

            {/* Date Pickers */}
            {showStartPicker && (
                <DateTimePicker
                    value={customStartDate}
                    mode="date"
                    display={Platform.OS === 'ios' ? 'spinner' : 'default'}
                    onChange={(event, selectedDate) => {
                        setShowStartPicker(Platform.OS === 'ios');
                        if (selectedDate) {
                            setCustomStartDate(selectedDate);
                        }
                    }}
                    maximumDate={new Date()}
                />
            )}
            {showEndPicker && (
                <DateTimePicker
                    value={customEndDate}
                    mode="date"
                    display={Platform.OS === 'ios' ? 'spinner' : 'default'}
                    onChange={(event, selectedDate) => {
                        setShowEndPicker(Platform.OS === 'ios');
                        if (selectedDate) {
                            setCustomEndDate(selectedDate);
                        }
                    }}
                    maximumDate={new Date()}
                    minimumDate={customStartDate}
                />
            )}

            {/* Add Section Modal */}
            <Modal
                visible={showAddSectionModal}
                animationType="slide"
                transparent={true}
                onRequestClose={() => setShowAddSectionModal(false)}
            >
                <View style={sectionStyles.modalOverlay}>
                    <View style={sectionStyles.modalContent}>
                        <Text style={sectionStyles.modalTitle}>Add New Section</Text>

                        <Text style={sectionStyles.dateLabel}>Section Name *</Text>
                        <TextInput
                            style={sectionStyles.dateButton}
                            value={newSectionName}
                            onChangeText={setNewSectionName}
                            placeholder="e.g., Slab 5, Basement, Terrace"
                            placeholderTextColor={Colors.textTertiary}
                        />

                        <Text style={sectionStyles.dateLabel}>Description (Optional)</Text>
                        <TextInput
                            style={[sectionStyles.dateButton, { minHeight: 80, textAlignVertical: 'top' }]}
                            value={newSectionDesc}
                            onChangeText={setNewSectionDesc}
                            placeholder="Add a description for this section"
                            placeholderTextColor={Colors.textTertiary}
                            multiline
                            numberOfLines={3}
                        />

                        <View style={sectionStyles.modalButtons}>
                            <TouchableOpacity
                                style={sectionStyles.modalCancelButton}
                                onPress={() => {
                                    setShowAddSectionModal(false);
                                    setNewSectionName('');
                                    setNewSectionDesc('');
                                }}
                            >
                                <Text style={sectionStyles.modalCancelText}>Cancel</Text>
                            </TouchableOpacity>

                            <TouchableOpacity
                                style={sectionStyles.modalApplyButton}
                                onPress={() => handleAddSection()}
                                disabled={!newSectionName.trim()}
                            >
                                <Text style={sectionStyles.modalApplyText}>Add Section</Text>
                            </TouchableOpacity>
                        </View>
                    </View>
                </View>
            </Modal>

            {/* Low Stock Alert Modal */}
            <Modal
                visible={showLowStockAlert}
                animationType="slide"
                transparent={true}
                onRequestClose={() => setShowLowStockAlert(false)}
            >
                <View style={sectionStyles.modalOverlay}>
                    <View style={[sectionStyles.modalContent, { maxHeight: '90%', maxWidth: '95%', width: '95%' }]}>
                        {/* Header */}
                        <View style={{
                            flexDirection: 'row',
                            alignItems: 'center',
                            marginBottom: 16,
                            paddingBottom: 12,
                            borderBottomWidth: 1,
                            borderBottomColor: Colors.borderLight
                        }}>
                            <View style={{
                                backgroundColor: Colors.errorLight,
                                borderRadius: 10,
                                padding: 6,
                                marginRight: 10
                            }}>
                                <Ionicons name="warning" size={20} color={Colors.errorText} />
                            </View>
                            <View style={{ flex: 1 }}>
                                <Text style={[sectionStyles.modalTitle, { marginBottom: 2, fontSize: 16 }]}>Low Stock Alert</Text>
                                <Text style={{ fontSize: 12, color: Colors.textSecondary, fontWeight: '500' }}>
                                    {lowStockMaterials.length} material{lowStockMaterials.length > 1 ? 's need' : ' needs'} attention
                                </Text>
                            </View>
                        </View>

                        {/* Materials List */}
                        <ScrollView
                            style={{ maxHeight: 500 }}
                            showsVerticalScrollIndicator={false}
                            contentContainerStyle={{ paddingBottom: 8 }}
                        >
                            {lowStockMaterials.map((material, index) => (
                                <View key={material.materialKey} style={{
                                    backgroundColor: Colors.surface,
                                    borderRadius: 12,
                                    marginBottom: 12,
                                    padding: 16,
                                    borderWidth: 1,
                                    borderColor: material.alertLevel === 'critical' ? Colors.errorBorder : Colors.warningBorder,
                                    shadowColor: material.alertLevel === 'critical' ? '#EF4444' : '#F59E0B',
                                    shadowOffset: { width: 0, height: 1 },
                                    shadowOpacity: 0.08,
                                    shadowRadius: 4,
                                    elevation: 2,
                                }}>
                                    {/* Material Header */}
                                    <View style={{ flexDirection: 'row', alignItems: 'flex-start', marginBottom: 12 }}>
                                        <View style={[
                                            styles.iconContainer,
                                            {
                                                backgroundColor: material.color,
                                                width: 36,
                                                height: 36,
                                                marginRight: 12,
                                                shadowColor: material.color,
                                                shadowOffset: { width: 0, height: 1 },
                                                shadowOpacity: 0.2,
                                                shadowRadius: 2,
                                                elevation: 1,
                                            }
                                        ]}>
                                            <Ionicons name={material.icon} size={18} color={Colors.onPrimary} />
                                        </View>
                                        <View style={{ flex: 1 }}>
                                            <Text style={{
                                                fontSize: 14,
                                                fontWeight: '700',
                                                color: Colors.textPrimary,
                                                marginBottom: 4
                                            }}>
                                                {material.name}
                                            </Text>
                                            <View style={{
                                                backgroundColor: material.alertLevel === 'critical' ? Colors.errorLight : Colors.warningLight,
                                                paddingHorizontal: 8,
                                                paddingVertical: 4,
                                                borderRadius: 12,
                                                alignSelf: 'flex-start',
                                                borderWidth: 1,
                                                borderColor: material.alertLevel === 'critical' ? Colors.errorBorder : Colors.warningBorder,
                                            }}>
                                                <Text style={{
                                                    fontSize: 11,
                                                    fontWeight: '600',
                                                    color: material.alertLevel === 'critical' ? Colors.errorText : Colors.warningText,
                                                    textTransform: 'uppercase',
                                                    letterSpacing: 0.3
                                                }}>
                                                    {material.alertLevel === 'critical' ? '🚨 Critical' : '⚠️ Low Stock'}
                                                </Text>
                                            </View>
                                        </View>
                                    </View>

                                    {/* Stock Information */}
                                    <View style={{
                                        backgroundColor: Colors.background,
                                        borderRadius: 10,
                                        padding: 12,
                                        marginBottom: 12
                                    }}>
                                        <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: 10 }}>
                                            <View style={{ alignItems: 'center', flex: 1 }}>
                                                <Text style={{
                                                    fontSize: 11,
                                                    color: Colors.textSecondary,
                                                    fontWeight: '600',
                                                    textTransform: 'uppercase',
                                                    letterSpacing: 0.3,
                                                    marginBottom: 3
                                                }}>
                                                    Total Imported
                                                </Text>
                                                <Text style={{
                                                    fontSize: 13,
                                                    fontWeight: '700',
                                                    color: Colors.textPrimary
                                                }}>
                                                    {material.totalImported}
                                                </Text>
                                                <Text style={{
                                                    fontSize: 11,
                                                    color: Colors.textSecondary,
                                                    fontWeight: '500'
                                                }}>
                                                    {material.unit}
                                                </Text>
                                            </View>

                                            <View style={{ width: 1, backgroundColor: Colors.fillStrong, marginHorizontal: 12 }} />

                                            <View style={{ alignItems: 'center', flex: 1 }}>
                                                <Text style={{
                                                    fontSize: 11,
                                                    color: Colors.textSecondary,
                                                    fontWeight: '600',
                                                    textTransform: 'uppercase',
                                                    letterSpacing: 0.3,
                                                    marginBottom: 3
                                                }}>
                                                    Available Now
                                                </Text>
                                                <Text style={{
                                                    fontSize: 13,
                                                    fontWeight: '700',
                                                    color: material.alertLevel === 'critical' ? Colors.errorText : Colors.warningText
                                                }}>
                                                    {material.currentAvailable}
                                                </Text>
                                                <Text style={{
                                                    fontSize: 11,
                                                    color: Colors.textSecondary,
                                                    fontWeight: '500'
                                                }}>
                                                    {material.unit}
                                                </Text>
                                            </View>
                                        </View>

                                        {/* Enhanced Progress Bar */}
                                        <View style={{
                                            height: 6,
                                            backgroundColor: Colors.fillStrong,
                                            borderRadius: 3,
                                            overflow: 'hidden',
                                            marginBottom: 6
                                        }}>
                                            <View style={{
                                                height: '100%',
                                                width: `${Math.max(material.stockPercentage, 3)}%`,
                                                backgroundColor: material.alertLevel === 'critical' ? Colors.error : Colors.warning,
                                                borderRadius: 3,
                                            }} />
                                        </View>

                                        <Text style={{
                                            fontSize: 11,
                                            color: Colors.textSecondary,
                                            textAlign: 'center',
                                            fontWeight: '500',
                                            lineHeight: 14
                                        }}>
                                            {material.stockPercentage <= 3
                                                ? `⚠️ Only ${material.currentAvailable} ${material.unit} left - Restock urgently needed`
                                                : `${material.stockPercentage.toFixed(1)}% remaining`
                                            }
                                        </Text>
                                    </View>

                                    {/* Ignore / Add Stock Buttons */}
                                    <View style={{ flexDirection: 'row', gap: 8 }}>
                                        <TouchableOpacity
                                            style={{
                                                flex: 1,
                                                flexDirection: 'row',
                                                alignItems: 'center',
                                                justifyContent: 'center',
                                                backgroundColor: Colors.fill,
                                                paddingVertical: 8,
                                                paddingHorizontal: 12,
                                                borderRadius: 8,
                                                borderWidth: 1,
                                                borderColor: Colors.border,
                                            }}
                                            onPress={() => {
                                                ignoreMaterial(material.materialKey, material.name);
                                                // Remove from current modal display
                                                setLowStockMaterials(prev => prev.filter(m => m.materialKey !== material.materialKey));
                                            }}
                                            activeOpacity={0.7}
                                        >
                                            <Ionicons name="eye-off-outline" size={14} color={Colors.textSecondary} style={{ marginRight: 6 }} />
                                            <Text style={{
                                                color: Colors.textSecondary,
                                                fontSize: 12,
                                                fontWeight: '600'
                                            }}>
                                                Ignore
                                            </Text>
                                        </TouchableOpacity>

                                        <TouchableOpacity
                                            style={{
                                                flex: 1,
                                                flexDirection: 'row',
                                                alignItems: 'center',
                                                justifyContent: 'center',
                                                backgroundColor: Colors.primaryLight,
                                                paddingVertical: 8,
                                                paddingHorizontal: 12,
                                                borderRadius: 8,
                                                borderWidth: 1,
                                                borderColor: Colors.primary,
                                            }}
                                            onPress={() => {
                                                setShowLowStockAlert(false);
                                                setShowMaterialForm(true);
                                            }}
                                            activeOpacity={0.7}
                                        >
                                            <Ionicons name="add-circle" size={14} color={Colors.primaryText} style={{ marginRight: 6 }} />
                                            <Text style={{
                                                color: Colors.primaryText,
                                                fontSize: 12,
                                                fontWeight: '600'
                                            }}>
                                                Add Stock
                                            </Text>
                                        </TouchableOpacity>
                                    </View>
                                </View>
                            ))}
                        </ScrollView>

                        {/* Close Button */}
                        <View style={{ marginTop: 12, paddingTop: 12, borderTopWidth: 1, borderTopColor: Colors.borderLight }}>
                            <TouchableOpacity
                                style={{
                                    backgroundColor: Colors.primary,
                                    paddingVertical: 12,
                                    paddingHorizontal: 20,
                                    borderRadius: 10,
                                    alignItems: 'center',
                                    shadowColor: '#3A78B5',
                                    shadowOffset: { width: 0, height: 1 },
                                    shadowOpacity: 0.15,
                                    shadowRadius: 2,
                                    elevation: 2,
                                }}
                                onPress={dismissAlertFor15Hours}
                                activeOpacity={0.9}
                            >
                                <Text style={{
                                    color: Colors.onPrimary,
                                    fontSize: 14,
                                    fontWeight: '600'
                                }}>
                                    Got it
                                </Text>
                            </TouchableOpacity>
                        </View>
                    </View>
                </View>
            </Modal>

            {/* Material Loading Overlay */}
            {isAddingMaterial && (
                <View style={loadingStyles.loadingOverlay}>
                    <View style={loadingStyles.loadingContainer}>
                        <Animated.View
                            style={[
                                loadingStyles.loadingSpinner,
                                {
                                    transform: [
                                        {
                                            rotate: materialLoadingAnimation.interpolate({
                                                inputRange: [0, 1],
                                                outputRange: ['0deg', '360deg'],
                                            }),
                                        },
                                    ],
                                },
                            ]}
                        >
                            <Ionicons name="cube" size={48} color={Colors.successText} />
                        </Animated.View>
                        <Text style={loadingStyles.loadingTitle}>Adding Materials</Text>
                        <Text style={loadingStyles.loadingSubtitle}>Please wait while we process your request...</Text>

                        {/* Progress dots animation */}
                        <View style={loadingStyles.dotsContainer}>
                            <Animated.View
                                style={[
                                    loadingStyles.dot,
                                    {
                                        opacity: materialLoadingAnimation.interpolate({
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
                                        opacity: materialLoadingAnimation.interpolate({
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
                                        opacity: materialLoadingAnimation.interpolate({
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

            {/* Material Usage Loading Overlay */}
            {isAddingMaterialUsage && (
                <View style={loadingStyles.loadingOverlay}>
                    <View style={loadingStyles.loadingContainer}>
                        <Animated.View
                            style={[
                                loadingStyles.loadingSpinner,
                                {
                                    transform: [
                                        {
                                            rotate: usageLoadingAnimation.interpolate({
                                                inputRange: [0, 1],
                                                outputRange: ['0deg', '360deg'],
                                            }),
                                        },
                                    ],
                                },
                            ]}
                        >
                            <Ionicons name="arrow-forward-circle" size={48} color={Colors.errorText} />
                        </Animated.View>
                        <Text style={loadingStyles.loadingTitle}>Recording Material Usage</Text>
                        <Text style={loadingStyles.loadingSubtitle}>Please wait while we process your request...</Text>

                        {/* Progress dots animation */}
                        <View style={loadingStyles.dotsContainer}>
                            <Animated.View
                                style={[
                                    loadingStyles.dot,
                                    {
                                        opacity: usageLoadingAnimation.interpolate({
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
                                        opacity: usageLoadingAnimation.interpolate({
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
                                        opacity: usageLoadingAnimation.interpolate({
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

            {/* Section Completion Confirmation Modal */}
            <Modal
                visible={showCompletionConfirmModal}
                transparent={true}
                animationType="fade"
                onRequestClose={() => setShowCompletionConfirmModal(false)}
            >
                <View style={confirmModalStyles.modalOverlay}>
                    <View style={confirmModalStyles.modalContainer}>
                        <View style={confirmModalStyles.modalHeader}>
                            <Ionicons
                                name={sectionCompleted ? "refresh-circle" : "checkmark-circle"}
                                size={48}
                                color={sectionCompleted ? Colors.warningText : Colors.success}
                            />
                            <Text style={confirmModalStyles.modalTitle}>
                                {sectionCompleted ? 'Reopen Section?' : 'Complete Section?'}
                            </Text>
                            <Text style={confirmModalStyles.modalMessage}>
                                {sectionCompleted
                                    ? `Are you sure you want to reopen "${sectionName}"? This will allow material operations again.`
                                    : `Are you sure you want to mark "${sectionName}" as completed? This will disable material operations.`
                                }
                            </Text>
                        </View>

                        <View style={confirmModalStyles.modalActions}>
                            <TouchableOpacity
                                style={confirmModalStyles.cancelButton}
                                onPress={() => setShowCompletionConfirmModal(false)}
                                activeOpacity={0.7}
                            >
                                <Text style={confirmModalStyles.cancelButtonText}>Cancel</Text>
                            </TouchableOpacity>

                            <TouchableOpacity
                                style={[
                                    confirmModalStyles.confirmButton,
                                    sectionCompleted && confirmModalStyles.confirmButtonReopen
                                ]}
                                onPress={toggleSectionCompletion}
                                activeOpacity={0.7}
                                disabled={isUpdatingCompletion}
                            >
                                {isUpdatingCompletion ? (
                                    <View style={confirmModalStyles.loadingContainer}>
                                        <Ionicons name="sync" size={16} color={Colors.onPrimary} />
                                        <Text style={confirmModalStyles.confirmButtonText}>
                                            {sectionCompleted ? 'Reopening...' : 'Completing...'}
                                        </Text>
                                    </View>
                                ) : (
                                    <Text style={confirmModalStyles.confirmButtonText}>
                                        {sectionCompleted ? 'Reopen' : 'Complete'}
                                    </Text>
                                )}
                            </TouchableOpacity>
                        </View>
                    </View>
                </View>
            </Modal>

            {/* Mini-Section Selection Modal */}
            <Modal
                visible={showSectionModal}
                animationType="slide"
                presentationStyle="pageSheet"
                onRequestClose={() => setShowSectionModal(false)}
            >
                <GestureHandlerRootView style={{ flex: 1 }}>
                    <SafeAreaView style={{ flex: 1, backgroundColor: Colors.background }}>
                        {/* Header */}
                        <View style={{
                            flexDirection: 'row',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            paddingHorizontal: 20,
                            paddingVertical: 16,
                            backgroundColor: Colors.surface,
                            borderBottomWidth: 1,
                            borderBottomColor: Colors.border,
                            shadowColor: '#000',
                            shadowOffset: { width: 0, height: 2 },
                            shadowOpacity: 0.1,
                            shadowRadius: 3,
                            elevation: 3,
                        }}>
                            <View style={{ flex: 1 }}>
                                <Text style={{
                                    fontSize: 19,
                                    fontWeight: '600',
                                    color: Colors.textPrimary,
                                }}>
                                    Select Slab
                                </Text>
                                <Text style={{
                                    fontSize: 14,
                                    color: Colors.textSecondary,
                                    marginTop: 2,
                                }}>
                                    Swipe left to delete
                                </Text>
                            </View>
                            <TouchableOpacity
                                onPress={() => setShowSectionModal(false)}
                                style={{
                                    padding: 8,
                                    borderRadius: 8,
                                    backgroundColor: Colors.fill,
                                }}
                                activeOpacity={0.7}
                            >
                                <Ionicons name="close" size={20} color={Colors.textSecondary} />
                            </TouchableOpacity>
                        </View>

                        {/* Content */}
                        <ScrollView
                            style={{ flex: 1 }}
                            contentContainerStyle={{
                                padding: 12,
                                paddingBottom: 26,
                            }}
                            showsVerticalScrollIndicator={false}
                        >
                            {/* All Sections Option */}
                            <TouchableOpacity
                                style={{
                                    flexDirection: 'row',
                                    alignItems: 'center',
                                    paddingHorizontal: 11,
                                    paddingVertical: 9,
                                    backgroundColor: !selectedMiniSection ? Colors.primaryLight : Colors.surface,
                                    borderRadius: 9,
                                    borderWidth: !selectedMiniSection ? 2 : 1,
                                    borderColor: !selectedMiniSection ? Colors.primary : Colors.border,
                                    marginBottom: 8,
                                    shadowColor: '#000',
                                    shadowOffset: { width: 0, height: 1 },
                                    shadowOpacity: 0.04,
                                    shadowRadius: 1,
                                    elevation: 1,
                                }}
                                onPress={() => {
                                    handleSectionSelect('all-sections');
                                }}
                                activeOpacity={0.7}
                            >
                                <View style={{
                                    width: 28,
                                    height: 28,
                                    borderRadius: 14,
                                    backgroundColor: !selectedMiniSection ? Colors.primary : Colors.fill,
                                    alignItems: 'center',
                                    justifyContent: 'center',
                                    marginRight: 8,
                                }}>
                                    <Ionicons
                                        name="apps-outline"
                                        size={14}
                                        color={!selectedMiniSection ? '#FFFFFF' : Colors.textSecondary}
                                    />
                                </View>
                                <View style={{ flex: 1 }}>
                                    <Text style={{
                                        fontSize: 12,
                                        fontWeight: '600',
                                        color: !selectedMiniSection ? Colors.primaryText : Colors.textPrimary,
                                        marginBottom: 1,
                                    }}>
                                        All Sections
                                    </Text>
                                    <Text style={{
                                        fontSize: 11,
                                        color: Colors.textSecondary,
                                    }}>
                                        Show materials from all slabs
                                    </Text>
                                </View>
                                {!selectedMiniSection && (
                                    <Ionicons name="checkmark-circle" size={18} color={Colors.primaryText} />
                                )}
                            </TouchableOpacity>

                            {/* Mini Sections List */}
                            {(() => {
                                console.log('\n🎨 ========== RENDERING MINI-SECTIONS ==========');
                                console.log('   - miniSections.length:', miniSections.length);
                                console.log('   - miniSections:', miniSections);
                                if (miniSections.length > 0) {
                                    console.log('   - Mini-section IDs:', miniSections.map(s => s._id));
                                    console.log('   - Mini-section names:', miniSections.map(s => s.name));
                                }
                                console.log('🎨 ========== END RENDERING ==========\n');
                                return null;
                            })()}
                            {miniSections.length > 0 && (
                                <View>
                                    <Text style={{
                                        fontSize: 12,
                                        fontWeight: '600',
                                        color: Colors.textPrimary,
                                        marginBottom: 8,
                                        marginTop: 4,
                                    }}>
                                        Mini-Sections ({miniSections.length})
                                    </Text>

                                    {miniSections.map((section, index) => (
                                        <SwipeableMiniSection
                                            key={section._id}
                                            section={section}
                                            selectedMiniSection={selectedMiniSection}
                                            miniSectionCompletions={miniSectionCompletions}
                                            miniSectionLoadingStates={miniSectionLoadingStates}
                                            onSectionSelect={(sectionId) => {
                                                handleSectionSelect(sectionId);
                                            }}
                                            onToggleCompletion={toggleMiniSectionCompletionDirect}
                                            onDelete={handleDeleteSectionWithValidation}
                                        />
                                    ))}
                                </View>
                            )}

                            {/* Empty State */}
                            {miniSections.length === 0 && (
                                <View style={{
                                    alignItems: 'center',
                                    paddingVertical: 42,
                                }}>
                                    <View style={{
                                        width: 80,
                                        height: 80,
                                        borderRadius: 40,
                                        backgroundColor: Colors.fill,
                                        alignItems: 'center',
                                        justifyContent: 'center',
                                        marginBottom: 16,
                                    }}>
                                        <Ionicons name="folder-outline" size={32} color={Colors.textTertiary} />
                                    </View>
                                    <Text style={{
                                        fontSize: 19,
                                        fontWeight: '600',
                                        color: Colors.textPrimary,
                                        marginBottom: 8,
                                    }}>
                                        No Slabs
                                    </Text>
                                    <Text style={{
                                        fontSize: 14,
                                        color: Colors.textSecondary,
                                        textAlign: 'center',
                                        lineHeight: 20,
                                    }}>
                                        Create slabs to organize{'\n'}your materials better
                                    </Text>
                                </View>
                            )}
                        </ScrollView>
                    </SafeAreaView>
                </GestureHandlerRootView>
            </Modal>

            {/* ─── Phase Selector Modal (plain table — tap a row to open the confirm modal) ─── */}
            <Modal
                visible={showPhaseSelectorModal}
                transparent
                animationType="slide"
                onRequestClose={() => setShowPhaseSelectorModal(false)}
            >
                <View style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'flex-end' }}>
                    <View style={{ backgroundColor: Colors.surface, borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 20, maxHeight: '80%' }}>
                        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
                            <View>
                                <Text style={{ fontSize: 17, fontWeight: '700', color: Colors.textPrimary }}>Change Phase</Text>
                                <Text style={{ fontSize: 12, color: Colors.textSecondary, marginTop: 2 }}>Tap a phase to switch to it</Text>
                            </View>
                            <TouchableOpacity onPress={() => setShowPhaseSelectorModal(false)} style={{ padding: 6, borderRadius: 8, backgroundColor: Colors.fill }}>
                                <Ionicons name="close" size={20} color={Colors.textSecondary} />
                            </TouchableOpacity>
                        </View>

                        <ScrollView showsVerticalScrollIndicator={false}>
                            {(() => {
                                const miniSec = getActiveMiniSection();
                                const STATUS_META: Record<string, { label: string; color: string; icon: string }> = {
                                    NOT_STARTED: { label: 'Not Started', color: Colors.textTertiary, icon: 'ellipse-outline' },
                                    IN_PROGRESS: { label: 'In Progress', color: Colors.primaryText, icon: 'time-outline' },
                                    ON_HOLD: { label: 'On Hold', color: Colors.warningText, icon: 'pause-circle-outline' },
                                    COMPLETED: { label: 'Completed', color: Colors.successText, icon: 'checkmark-circle-outline' },
                                };
                                if (!tracker || !tracker.phases || tracker.phases.length === 0) {
                                    return (
                                        <View style={{ alignItems: 'center', paddingVertical: 32 }}>
                                            <Ionicons name="construct-outline" size={40} color={Colors.textTertiary} />
                                            <Text style={{ fontSize: 14, color: Colors.textTertiary, marginTop: 12, fontWeight: '500' }}>No phases found</Text>
                                            <Text style={{ fontSize: 12, color: Colors.textTertiary, marginTop: 4, textAlign: 'center' }}>
                                                Initialize the construction tracker for this slab first.
                                            </Text>
                                        </View>
                                    );
                                }
                                const activePhase = getActivePhaseForMiniSection();
                                const lastPhase = tracker.phases[tracker.phases.length - 1];
                                const lastCompleted = lastPhase?.status === 'COMPLETED';
                                const sectionName = miniSec?.name || (tracker as any)?.sectionName || '';
                                const hasMore = remainingPhases(sectionName, tracker.phases).length > 0;
                                return (
                                    <>
                                        {tracker.phases.map((ph: Phase) => {
                                            const meta = STATUS_META[ph.status];
                                            const isActive = miniSec?.activePhaseId === ph._id || (!miniSec?.activePhaseId && ph._id === activePhase?._id);
                                            return (
                                                <PhaseListRow
                                                    key={ph._id}
                                                    phase={ph}
                                                    isActive={isActive}
                                                    meta={meta}
                                                    onPress={() => {
                                                        if (isActive) return;
                                                        setShowPhaseSelectorModal(false);
                                                        setPhaseChangeTarget(ph);
                                                    }}
                                                />
                                            );
                                        })}
                                        {(lastCompleted || hasMore) && (
                                            <TouchableOpacity
                                                onPress={() => {
                                                    setShowPhaseSelectorModal(false);
                                                    setNextPhaseSuggestion({ completedPhaseName: lastPhase?.name || '' });
                                                }}
                                                style={{
                                                    flexDirection: 'row', alignItems: 'center', justifyContent: 'center',
                                                    gap: 8, marginTop: 8, paddingVertical: 12,
                                                    borderRadius: 12, borderWidth: 1.5, borderColor: Colors.primary,
                                                    borderStyle: 'dashed', backgroundColor: Colors.primaryLight,
                                                }}
                                                activeOpacity={0.7}
                                            >
                                                <Ionicons name="add-circle-outline" size={18} color={Colors.primaryText} />
                                                <Text style={{ fontSize: 14, fontWeight: '700', color: Colors.primaryText }}>Add Next Phase</Text>
                                            </TouchableOpacity>
                                        )}
                                    </>
                                );
                            })()}
                        </ScrollView>
                    </View>
                </View>
            </Modal>

            {/* ─── Confirm Phase Change Modal — swipe-to-confirm performs the actual switch ─── */}
            <Modal
                visible={!!phaseChangeTarget}
                transparent
                animationType="fade"
                onRequestClose={() => setPhaseChangeTarget(null)}
            >
                <GestureHandlerRootView style={{ flex: 1 }}>
                    <View style={{ flex: 1, backgroundColor: 'rgba(15,23,42,0.55)', justifyContent: 'center', alignItems: 'center', padding: 26 }}>
                        {phaseChangeTarget && (() => {
                            const STATUS_META: Record<string, { label: string; color: string; icon: string }> = {
                                NOT_STARTED: { label: 'Not Started', color: Colors.textTertiary, icon: 'ellipse-outline' },
                                IN_PROGRESS: { label: 'In Progress', color: Colors.primaryText, icon: 'time-outline' },
                                ON_HOLD: { label: 'On Hold', color: Colors.warningText, icon: 'pause-circle-outline' },
                                COMPLETED: { label: 'Completed', color: Colors.successText, icon: 'checkmark-circle-outline' },
                            };
                            // Same rule as handleLinkPhase: only treat the current phase as a deliberate
                            // choice (and thus gate-worthy) if the mini-section has actually been linked.
                            const hasExplicitPhaseLink = !!getActiveMiniSection()?.activePhaseId;
                            const currentPhase = hasExplicitPhaseLink ? getActivePhaseForMiniSection() : null;
                            const targetMeta = STATUS_META[phaseChangeTarget.status];
                            const isBlocked = !!(
                                currentPhase &&
                                phaseChangeTarget.order > currentPhase.order &&
                                currentPhase.status !== 'COMPLETED'
                            );

                            const confirmSwitch = () => {
                                const phaseId = phaseChangeTarget._id;
                                setPhaseChangeTarget(null);
                                handleLinkPhase(phaseId, { force: true });
                            };

                            return (
                                <View style={{
                                    width: '100%', maxWidth: 380, backgroundColor: Colors.surface, borderRadius: 24,
                                    padding: 22, shadowColor: '#000', shadowOffset: { width: 0, height: 8 },
                                    shadowOpacity: 0.25, shadowRadius: 20, elevation: 10,
                                }}>
                                    <TouchableOpacity
                                        onPress={() => setPhaseChangeTarget(null)}
                                        style={{ position: 'absolute', top: 14, right: 14, padding: 6, borderRadius: 8, backgroundColor: Colors.fill, zIndex: 1 }}
                                    >
                                        <Ionicons name="close" size={18} color={Colors.textSecondary} />
                                    </TouchableOpacity>

                                    {/* Icon header */}
                                    <View style={{ alignItems: 'center', marginBottom: 16 }}>
                                        <View style={{
                                            width: 56, height: 56, borderRadius: 28,
                                            backgroundColor: (isBlocked ? Colors.warning : targetMeta?.color || Colors.primaryText) + '18',
                                            alignItems: 'center', justifyContent: 'center', marginBottom: 12,
                                        }}>
                                            <Ionicons
                                                name={isBlocked ? 'alert-circle-outline' : 'swap-horizontal-outline'}
                                                size={28}
                                                color={isBlocked ? Colors.warningText : targetMeta?.color || Colors.primaryText}
                                            />
                                        </View>
                                        <Text style={{ fontSize: 17, fontWeight: '700', color: Colors.textPrimary }}>Switch Phase?</Text>
                                    </View>

                                    {/* From -> To */}
                                    <View style={{
                                        flexDirection: 'row', alignItems: 'center', justifyContent: 'center',
                                        backgroundColor: Colors.background, borderRadius: 14, padding: 12, marginBottom: 16,
                                    }}>
                                        <View style={{ flex: 1, alignItems: 'center' }}>
                                            <Text style={{ fontSize: 11, color: Colors.textTertiary, fontWeight: '600', textTransform: 'uppercase' }}>From</Text>
                                            <Text style={{ fontSize: 13, fontWeight: '700', color: Colors.textPrimary, marginTop: 2 }} numberOfLines={1}>
                                                {currentPhase ? currentPhase.name : '—'}
                                            </Text>
                                        </View>
                                        <Ionicons name="arrow-forward" size={18} color={Colors.textTertiary} style={{ marginHorizontal: 8 }} />
                                        <View style={{ flex: 1, alignItems: 'center' }}>
                                            <Text style={{ fontSize: 11, color: Colors.textTertiary, fontWeight: '600', textTransform: 'uppercase' }}>To</Text>
                                            <Text style={{ fontSize: 13, fontWeight: '700', color: Colors.primaryText, marginTop: 2 }} numberOfLines={1}>
                                                {phaseChangeTarget.name}
                                            </Text>
                                        </View>
                                    </View>

                                    {/* Warning banner when skipping ahead */}
                                    {isBlocked && currentPhase && (
                                        <View style={{
                                            flexDirection: 'row', backgroundColor: Colors.warningLight, borderWidth: 1, borderColor: Colors.warning,
                                            borderRadius: 12, padding: 12, marginBottom: 16,
                                        }}>
                                            <Ionicons name="warning-outline" size={16} color={Colors.warningText} style={{ marginRight: 8, marginTop: 1 }} />
                                            <Text style={{ flex: 1, fontSize: 12, color: Colors.orangeText, lineHeight: 17 }}>
                                                "{currentPhase.name}" is only {currentPhase.progress}% complete. Switching now will skip ahead before it's finished.
                                            </Text>
                                        </View>
                                    )}
                                    {!isBlocked && <View style={{ marginBottom: 16 }} />}

                                    <SwipeToConfirmBar
                                        label={isBlocked ? 'Slide to switch anyway' : 'Slide to confirm'}
                                        color={isBlocked ? Colors.warningText : Colors.primary}
                                        onConfirm={confirmSwitch}
                                    />
                                </View>
                            );
                        })()}
                    </View>
                </GestureHandlerRootView>
            </Modal>

            {/* ─── Next Phase Suggestion Modal — shown when a phase reaches 100%, lets the user pick straight from the full phase list ─── */}
            <Modal
                visible={!!nextPhaseSuggestion}
                transparent
                animationType="fade"
                onRequestClose={closeNextPhaseSuggestion}
            >
                <View style={{ flex: 1, backgroundColor: 'rgba(15,23,42,0.6)', justifyContent: 'center', alignItems: 'center', padding: 26 }}>
                    {nextPhaseSuggestion && (() => {
                        const miniSec = getActiveMiniSection();
                        const activePhase = getActivePhaseForMiniSection();
                        const STATUS_META: Record<string, { label: string; color: string; icon: string }> = {
                            NOT_STARTED: { label: 'Not Started', color: Colors.textTertiary, icon: 'ellipse-outline' },
                            IN_PROGRESS: { label: 'In Progress', color: Colors.primaryText, icon: 'time-outline' },
                            ON_HOLD: { label: 'On Hold', color: Colors.warningText, icon: 'pause-circle-outline' },
                            COMPLETED: { label: 'Completed', color: Colors.successText, icon: 'checkmark-circle-outline' },
                        };

                        return (
                            <Animated.View style={{
                                width: '100%', maxWidth: 380, maxHeight: '85%', backgroundColor: Colors.surface, borderRadius: 28,
                                paddingTop: 26, paddingBottom: 16, paddingHorizontal: 22,
                                shadowColor: '#000', shadowOffset: { width: 0, height: 14 }, shadowOpacity: 0.3, shadowRadius: 26, elevation: 14,
                                opacity: nextPhaseModalOpacity,
                                transform: [{ scale: nextPhaseModalScale }],
                            }}>
                                <TouchableOpacity
                                    onPress={closeNextPhaseSuggestion}
                                    style={{ position: 'absolute', top: 14, right: 14, padding: 6, borderRadius: 8, backgroundColor: Colors.fill, zIndex: 1 }}
                                >
                                    <Ionicons name="close" size={18} color={Colors.textSecondary} />
                                </TouchableOpacity>

                                {/* Success badge with halo ring */}
                                <View style={{ alignItems: 'center' }}>
                                    <View style={{
                                        width: 68, height: 68, borderRadius: 34, backgroundColor: Colors.successBorder,
                                        alignItems: 'center', justifyContent: 'center', marginBottom: 16,
                                    }}>
                                        <View style={{
                                            width: 48, height: 48, borderRadius: 24, backgroundColor: Colors.success,
                                            alignItems: 'center', justifyContent: 'center',
                                            shadowColor: '#10B981', shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.4, shadowRadius: 8, elevation: 5,
                                        }}>
                                            <Ionicons name="checkmark" size={26} color={Colors.onPrimary} />
                                        </View>
                                    </View>

                                    <Text style={{ fontSize: 19, fontWeight: '700', color: Colors.textPrimary, textAlign: 'center' }} numberOfLines={2}>
                                        {nextPhaseSuggestion.completedPhaseName} Completed!
                                    </Text>
                                    <Text style={{ fontSize: 12, color: Colors.textSecondary, textAlign: 'center', marginTop: 4, marginBottom: 16, lineHeight: 17 }}>
                                        Great work! Add the next phase to continue
                                    </Text>
                                </View>

                                {/* Predefined remaining phases */}
                                {(() => {
                                    const sectionName = miniSec?.name || (tracker as any)?.sectionName || '';
                                    const remaining = remainingPhases(sectionName, tracker?.phases || []);
                                    return (
                                        <ScrollView showsVerticalScrollIndicator={false} style={{ maxHeight: 260 }}>
                                            {remaining.map((name) => (
                                                <TouchableOpacity
                                                    key={name}
                                                    onPress={() => addPhaseToTracker(name)}
                                                    style={{
                                                        flexDirection: 'row', alignItems: 'center', gap: 10,
                                                        paddingVertical: 12, paddingHorizontal: 16,
                                                        borderRadius: 12, borderWidth: 1, borderColor: Colors.border,
                                                        backgroundColor: Colors.background, marginBottom: 8,
                                                    }}
                                                    activeOpacity={0.7}
                                                >
                                                    <Ionicons name="add-circle-outline" size={18} color={Colors.primaryText} />
                                                    <Text style={{ flex: 1, fontSize: 14, fontWeight: '600', color: Colors.textPrimary }}>{name}</Text>
                                                    <Ionicons name="chevron-forward" size={15} color={Colors.textTertiary} />
                                                </TouchableOpacity>
                                            ))}
                                            {remaining.length === 0 && (
                                                <View style={{ alignItems: 'center', paddingVertical: 16 }}>
                                                    <Text style={{ fontSize: 13, color: Colors.textTertiary, fontWeight: '500' }}>All predefined phases added</Text>
                                                </View>
                                            )}
                                        </ScrollView>
                                    );
                                })()}

                                {/* Custom phase input */}
                                <View style={{ marginTop: 12, borderTopWidth: 1, borderTopColor: Colors.borderLight, paddingTop: 12 }}>
                                    <Text style={{ fontSize: 11, fontWeight: '700', color: Colors.textSecondary, textTransform: 'uppercase', letterSpacing: 0.5, marginBottom: 8 }}>
                                        Custom Phase
                                    </Text>
                                    <View style={{ flexDirection: 'row', gap: 8 }}>
                                        <TextInput
                                            style={{
                                                flex: 1, borderWidth: 1, borderColor: Colors.border, borderRadius: 10,
                                                paddingHorizontal: 12, paddingVertical: 10, fontSize: 14, color: Colors.textPrimary,
                                                backgroundColor: Colors.background,
                                            }}
                                            value={customPhaseName}
                                            onChangeText={setCustomPhaseName}
                                            placeholder="e.g. Waterproofing..."
                                            placeholderTextColor={Colors.textTertiary}
                                        />
                                        <TouchableOpacity
                                            style={{
                                                backgroundColor: customPhaseName.trim() ? Colors.primary : Colors.fillStrong,
                                                paddingHorizontal: 16, borderRadius: 10, justifyContent: 'center',
                                            }}
                                            onPress={() => customPhaseName.trim() && addPhaseToTracker(customPhaseName.trim())}
                                            activeOpacity={0.8}
                                            disabled={!customPhaseName.trim()}
                                        >
                                            <Text style={{ fontSize: 13, fontWeight: '700', color: customPhaseName.trim() ? Colors.onPrimary : Colors.textTertiary }}>Add</Text>
                                        </TouchableOpacity>
                                    </View>
                                </View>
                            </Animated.View>
                        );
                    })()}
                </View>
            </Modal>

            {/* ─── Quick "progress updated" success toast — auto-dismisses, no interaction needed ─── */}
            {progressToast && (
                <View
                    pointerEvents="none"
                    style={{
                        position: 'absolute', top: 0, left: 0, right: 0, bottom: 0,
                        alignItems: 'center', justifyContent: 'center', padding: 26,
                    }}
                >
                    <Animated.View style={{
                        alignItems: 'center', backgroundColor: Colors.surface, borderRadius: 20,
                        paddingVertical: 22, paddingHorizontal: 26, maxWidth: 280,
                        shadowColor: '#000', shadowOffset: { width: 0, height: 10 }, shadowOpacity: 0.25, shadowRadius: 20, elevation: 12,
                        opacity: progressToastOpacity,
                        transform: [{ scale: progressToastScale }],
                    }}>
                        <View style={{
                            width: 56, height: 56, borderRadius: 28, backgroundColor: Colors.successBorder,
                            alignItems: 'center', justifyContent: 'center', marginBottom: 12,
                        }}>
                            <Animated.View style={{ transform: [{ scale: progressToastCheckScale }] }}>
                                <View style={{
                                    width: 38, height: 38, borderRadius: 19, backgroundColor: Colors.success,
                                    alignItems: 'center', justifyContent: 'center',
                                }}>
                                    <Ionicons name="checkmark" size={22} color={Colors.onPrimary} />
                                </View>
                            </Animated.View>
                        </View>
                        <Text style={{ fontSize: 14, fontWeight: '700', color: Colors.textPrimary, textAlign: 'center' }} numberOfLines={2}>
                            {progressToast.message}
                        </Text>
                    </Animated.View>
                </View>
            )}
        </SafeAreaView>
    );
};

const actionStyles = themed(() => (StyleSheet.create({
    stickyActionButtonsContainer: {
        flexDirection: 'row',
        marginHorizontal: 16,
        marginTop: 6,
        marginBottom: 6,
        borderRadius: 10,
        overflow: 'hidden',
        borderWidth: 1,
        borderColor: Colors.border,
        backgroundColor: Colors.surface,
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 1 },
        shadowOpacity: 0.06,
        shadowRadius: 2,
        elevation: 2,
    },
    addMaterialButton: {
        flex: 1,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: Colors.successLight,
        paddingVertical: 9,
        paddingHorizontal: 10,
        borderRightWidth: 0.5,
        borderRightColor: Colors.border,
        gap: 6,
    },
    addMaterialButtonText: {
        fontSize: 13,
        fontWeight: '600',
        color: Colors.successText,
    },
    addUsageButton: {
        flex: 1,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: Colors.errorLight,
        paddingVertical: 9,
        paddingHorizontal: 10,
        borderLeftWidth: 0.5,
        borderLeftColor: Colors.border,
        gap: 6,
    },
    addUsageButtonText: {
        fontSize: 13,
        fontWeight: '600',
        color: Colors.errorText,
    },
    addMaterialButtonDisabled: {
        backgroundColor: Colors.fill,
        opacity: 0.7,
    },
    addMaterialButtonTextDisabled: {
        color: Colors.textTertiary,
    },
    addUsageButtonDisabled: {
        backgroundColor: Colors.fill,
        opacity: 0.7,
    },
    addUsageButtonTextDisabled: {
        color: Colors.textTertiary,
    },
    sectionCompletedBanner: {
        flexDirection: 'row',
        alignItems: 'center',
        backgroundColor: Colors.successLight,
        paddingVertical: 10,
        paddingHorizontal: 16,
        marginBottom: 8,
        borderRadius: 14,
        borderWidth: 1,
        borderColor: Colors.successBorder,
        gap: 8,
    },
    sectionCompletedText: {
        fontSize: 13,
        fontWeight: '500',
        color: Colors.successText,
        flex: 1,
    },
    // Completion Status Card for "used" tab
    completionStatusCard: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        backgroundColor: Colors.surface,
        borderRadius: 12,
        borderWidth: 1,
        borderColor: Colors.border,
        padding: 16,
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 2 },
        shadowOpacity: 0.1,
        shadowRadius: 4,
        elevation: 3,
    },
    completionStatusCardCompleted: {
        backgroundColor: Colors.successLight,
        borderColor: Colors.successBorder,
    },
    completionStatusLeft: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
        flex: 1,
    },
    completionStatusTextContainer: {
        flex: 1,
    },
    completionStatusTitle: {
        fontSize: 15,
        fontWeight: '600',
        color: Colors.textPrimary,
        marginBottom: 2,
    },
    completionStatusSubtitle: {
        fontSize: 12,
        color: Colors.textSecondary,
    },
    completionToggleButton: {
        flexDirection: 'row',
        alignItems: 'center',
        backgroundColor: Colors.success,
        paddingVertical: 8,
        paddingHorizontal: 16,
        borderRadius: 8,
        gap: 6,
    },
    completionToggleButtonUndo: {
        backgroundColor: Colors.warning,
    },
    completionToggleButtonText: {
        fontSize: 14,
        fontWeight: '600',
        color: Colors.onPrimary,
    },
})));

const dateGroupStyles = themed(() => (StyleSheet.create({
    dateGroupContainer: {
        marginBottom: 20,
    },
    dateHeader: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        paddingVertical: 12,
        paddingHorizontal: 16,
        marginBottom: 8,
        backgroundColor: Colors.background,
        borderBottomWidth: 1,
        borderBottomColor: Colors.border,
        width: '100%',
    },
    dateHeaderLeft: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
    },
    dateHeaderRight: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
    },
    materialCountText: {
        fontSize: 13,
        fontWeight: '500',
        color: Colors.textSecondary,
    },
    dateHeaderText: {
        fontSize: 13,
        fontWeight: '500',
        color: Colors.textSecondary,
    },
})));

const sectionStyles = themed(() => (StyleSheet.create({
    filtersContainer: {
        backgroundColor: Colors.surface,
        borderRadius: 18,
        padding: 12,
        marginTop: 8,
        marginBottom: 6,
        marginHorizontal: 16,
        borderWidth: 1,
        borderColor: Colors.border,
        gap: 8,
    },
    filterRow: {
        flexDirection: 'row',
        alignItems: 'center',
        overflow: 'visible',
    },
    filterIcon: {
        marginRight: 8,
    },
    compactSectionSelector: {
        flex: 1,
        overflow: 'visible',
    },
    noSectionsWrapper: {
        flex: 1,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
        overflow: 'visible',
    },
    noSectionsCompact: {
        flexDirection: 'row',
        alignItems: 'center',
        backgroundColor: Colors.warningLight,
        paddingHorizontal: 8,
        paddingVertical: 4,
        borderRadius: 6,
        borderWidth: 1,
        borderColor: Colors.warning,
        gap: 4,
    },
    noSectionsTextCompact: {
        fontSize: 11,
        color: Colors.orangeText,
        fontWeight: '500',
    },
    modalOverlay: {
        flex: 1,
        backgroundColor: 'rgba(0, 0, 0, 0.5)',
        justifyContent: 'center',
        alignItems: 'center',
        padding: 20,
    },
    modalContent: {
        backgroundColor: Colors.surface,
        borderRadius: 16,
        padding: 26,
        width: '100%',
        maxWidth: 400,
    },
    modalTitle: {
        fontSize: 19,
        fontWeight: '700',
        color: Colors.textPrimary,
        marginBottom: 20,
    },
    dateLabel: {
        fontSize: 14,
        fontWeight: '600',
        color: Colors.textPrimary,
        marginBottom: 8,
        marginTop: 12,
    },
    dateButton: {
        flexDirection: 'row',
        alignItems: 'center',
        backgroundColor: Colors.background,
        borderRadius: 12,
        borderWidth: 1,
        borderColor: Colors.border,
        padding: 16,
        gap: 12,
    },
    dateButtonText: {
        fontSize: 15,
        color: Colors.textPrimary,
        flex: 1,
    },
    modalButtons: {
        flexDirection: 'row',
        justifyContent: 'flex-end',
        marginTop: 26,
        gap: 12,
    },
    modalCancelButton: {
        paddingVertical: 10,
        paddingHorizontal: 20,
        borderRadius: 8,
        backgroundColor: Colors.fill,
    },
    modalCancelText: {
        fontSize: 15,
        fontWeight: '600',
        color: Colors.textSecondary,
    },
    modalApplyButton: {
        paddingVertical: 10,
        paddingHorizontal: 20,
        borderRadius: 8,
        backgroundColor: Colors.primary,
    },
    modalApplyText: {
        fontSize: 15,
        fontWeight: '600',
        color: Colors.onPrimary,
    },
})));

const paginationStyles = themed(() => (StyleSheet.create({
    headerContainer: {
        marginBottom: 10,
    },
    filteredText: {
        fontSize: 14,
        color: Colors.textSecondary,
        fontWeight: '400',
        paddingLeft: 4,
    },
    infoContainer: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        paddingHorizontal: 4,
    },
    infoText: {
        fontSize: 14,
        color: Colors.textSecondary,
        fontWeight: '500',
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
        backgroundColor: Colors.primary,
    },
})));

// Completion styles
const completionStyles = themed(() => (StyleSheet.create({
    miniSectionCompletionButton: {
        flexDirection: 'row',
        alignItems: 'center',
        backgroundColor: Colors.background,
        paddingHorizontal: 10,
        paddingVertical: 6,
        borderRadius: 8,
        borderWidth: 1,
        borderColor: Colors.border,
        marginTop: 8,
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 1 },
        shadowOpacity: 0.05,
        shadowRadius: 2,
        elevation: 1,
    },
    miniSectionCompletionButtonCompleted: {
        backgroundColor: Colors.successLight,
        borderColor: Colors.success,
        shadowColor: '#10B981',
        shadowOpacity: 0.15,
    },
    miniSectionCompletionButtonText: {
        marginLeft: 4,
        fontSize: 12,
        fontWeight: '600',
        color: Colors.textSecondary,
    },
    miniSectionCompletionButtonTextCompleted: {
        color: Colors.successText,
    },
})));

// Confirmation Modal Styles
const confirmModalStyles = themed(() => (StyleSheet.create({
    modalOverlay: {
        flex: 1,
        backgroundColor: 'rgba(0, 0, 0, 0.6)',
        justifyContent: 'center',
        alignItems: 'center',
        padding: 20,
    },
    modalContainer: {
        backgroundColor: Colors.surface,
        borderRadius: 20,
        width: '100%',
        maxWidth: 400,
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 10 },
        shadowOpacity: 0.3,
        shadowRadius: 20,
        elevation: 10,
    },
    modalHeader: {
        alignItems: 'center',
        padding: 26,
        borderBottomWidth: 1,
        borderBottomColor: Colors.borderLight,
    },
    modalTitle: {
        fontSize: 22,
        fontWeight: '700',
        color: Colors.textPrimary,
        marginTop: 16,
        marginBottom: 12,
        textAlign: 'center',
    },
    modalMessage: {
        fontSize: 15,
        color: Colors.textSecondary,
        textAlign: 'center',
        lineHeight: 22,
    },
    modalActions: {
        flexDirection: 'row',
        padding: 16,
        gap: 12,
    },
    cancelButton: {
        flex: 1,
        backgroundColor: Colors.fill,
        paddingVertical: 16,
        borderRadius: 12,
        alignItems: 'center',
        justifyContent: 'center',
    },
    cancelButtonText: {
        fontSize: 16,
        fontWeight: '600',
        color: Colors.textSecondary,
    },
    confirmButton: {
        flex: 1,
        backgroundColor: Colors.success,
        paddingVertical: 16,
        borderRadius: 12,
        alignItems: 'center',
        justifyContent: 'center',
    },
    confirmButtonReopen: {
        backgroundColor: Colors.warning,
    },
    confirmButtonText: {
        fontSize: 16,
        fontWeight: '600',
        color: Colors.onPrimary,
    },
    loadingContainer: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
    },
})));

const pageBannerStyles = themed(() => (StyleSheet.create({
    // Title line, then (Material Available only) an even row of two actions
    heading: {
        marginHorizontal: 16,
        marginTop: 16,
        marginBottom: 4,
        gap: 12,
    },
    headingRow: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: 12,
        minHeight: 44,
    },
    headingTitle: {
        flex: 1,
        fontSize: 22,
        lineHeight: 28,
        fontWeight: '700',
        color: Colors.textPrimary,
        letterSpacing: -0.5,
    },
    actionsRow: {
        flexDirection: 'row',
        alignItems: 'stretch',
        gap: 10,
    },
    // Two buttons share the row equally, so they line up whatever their labels
    actionHalf: {
        flex: 1,
        flexShrink: 1,
        justifyContent: 'center',
    },
    addMaterialBtn: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 6,
        backgroundColor: Colors.primary,
        borderRadius: 22,
        minHeight: 44,
        paddingHorizontal: 16,
        flexShrink: 0,
    },
    addMaterialBtnText: {
        color: Colors.onPrimary,
        fontSize: 15,
        fontWeight: '700',
        flexShrink: 1,
    },
    orderBtn: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 6,
        backgroundColor: Colors.primaryLight,
        borderWidth: 1,
        borderColor: Colors.primaryBorder,
        borderRadius: 22,
        minHeight: 44,
        paddingHorizontal: 14,
    },
    orderBtnText: {
        color: Colors.primaryText,
        fontSize: 15,
        fontWeight: '700',
        flexShrink: 1,
    },
})));

export { Details };
export default Details;