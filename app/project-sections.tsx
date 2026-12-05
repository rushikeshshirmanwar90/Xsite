import { domain } from '@/lib/domain';
import { Colors, themed } from '@/constants/theme';
import { getClientId } from '@/functions/clientId';
import { ProjectSection } from '@/types/project';
import ProjectHero, { HERO_OVERLAP, PULL_TO_VIEW, ProjectTopBar, TOP_BAR_HEIGHT, heroHeight, type HeroStatus } from '@/components/ProjectHero';
import * as Haptics from 'expo-haptics';

/** Hidden space above the header that pulling down scrolls into (Fibonacci 233). */
const PULL_ZONE = 233;
import PhotoViewer from '@/components/PhotoViewer';
import { useScheme } from '@/components/ThemeRoot';
import { useProjectPartnership } from '@/hooks/useProjectPartnership';
import { isAdmin, isStaff, StaffUser, useUser } from '@/hooks/useUser';
import { Ionicons } from '@expo/vector-icons';
import apiClient from '@/utils/axiosConfig';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { PDFReportGenerator } from '@/utils/pdfReportGenerator';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import { router, useLocalSearchParams } from 'expo-router';
import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Animated,
  Easing,
  LayoutAnimation,
  Modal,
  Platform,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  UIManager,
  View,
  Dimensions,
  useWindowDimensions,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { toast } from 'sonner-native';

const { width: SCREEN_WIDTH } = Dimensions.get('window');

// Enable LayoutAnimation on Android (no-op on the new architecture, harmless otherwise).
if (Platform.OS === 'android' && !(global as any).nativeFabricUIManager && UIManager.setLayoutAnimationEnabledExperimental) {
  UIManager.setLayoutAnimationEnabledExperimental(true);
}

const OPTION_CONFIG: Record<string, { icon: string; color: string; bg: string; label: string }> = themed(() => ({
  material: { icon: 'construct', color: Colors.warningText, bg: Colors.warningLight, label: 'Material Used' },
  contractor: { icon: 'people', color: Colors.successText, bg: Colors.successLight, label: 'Contractor' },
  equipmentCost: { icon: 'hardware-chip', color: Colors.primaryText, bg: Colors.primaryLight, label: 'Equipment' },
  otherCost: { icon: 'cash', color: Colors.errorText, bg: Colors.errorLight, label: 'Other' },
  report: { icon: 'bar-chart', color: Colors.warningText, bg: Colors.orangeLight, label: 'Cost Report' },
}));

const MATERIAL_SUB_OPTIONS = themed(() => ([
  { key: 'available', icon: 'cube-outline', color: Colors.purpleText, bg: Colors.background, label: 'Material Available', desc: 'View all imported materials' },
  { key: 'used', icon: 'construct-outline', color: Colors.warningText, bg: Colors.warningLight, label: 'Material Used', desc: 'View material consumption' },
  { key: 'analysis', icon: 'bar-chart-outline', color: Colors.primaryText, bg: Colors.primaryLight, label: 'Analysis', desc: 'Stock levels & cost breakdown PDF' },
]));

const REPORT_SUB_OPTIONS = themed(() => ([
  { key: 'materialAnalysis', icon: 'cube-outline', color: Colors.purpleText, bg: Colors.background, label: 'Material Analysis Report', desc: 'Stock levels, costs & usage breakdown' },
  { key: 'equipmentCost', icon: 'hardware-chip-outline', color: Colors.primaryText, bg: Colors.primaryLight, label: 'Equipment Cost Report', desc: 'Equipment expenses & details' },
  { key: 'contractor', icon: 'people-outline', color: Colors.successText, bg: Colors.successLight, label: 'Contractor Report', desc: 'Labour & contractor summary' },
  { key: 'otherCost', icon: 'cash-outline', color: Colors.errorText, bg: Colors.errorLight, label: 'Other Cost Report', desc: 'Miscellaneous expenses' },
]));

// ─── Report Generation Overlay ────────────────────────────────────────────────
const REPORT_STAGES = [
  'Collecting data…',
  'Analyzing records…',
  'Building layout…',
  'Finalizing report…',
];

const ReportGeneratingOverlay: React.FC<{ visible: boolean; label: string }> = ({ visible, label }) => {
  // Every animation here uses useNativeDriver: true — zero JS thread cost
  const spinAnim = useRef(new Animated.Value(0)).current;
  const pulseAnim = useRef(new Animated.Value(1)).current;
  const fadeAnim = useRef(new Animated.Value(0)).current;
  const slideAnim = useRef(new Animated.Value(48)).current;
  const shimmerAnim = useRef(new Animated.Value(0)).current; // replaces progressAnim
  const [stageIdx, setStageIdx] = useState(0);

  useEffect(() => {
    if (!visible) {
      fadeAnim.setValue(0);
      slideAnim.setValue(48);
      shimmerAnim.setValue(0);
      spinAnim.stopAnimation(); spinAnim.setValue(0);
      pulseAnim.stopAnimation(); pulseAnim.setValue(1);
      shimmerAnim.stopAnimation();
      setStageIdx(0);
      return;
    }

    setStageIdx(0);

    // Entrance
    Animated.parallel([
      Animated.timing(fadeAnim, { toValue: 1, duration: 280, useNativeDriver: true }),
      Animated.spring(slideAnim, { toValue: 0, tension: 70, friction: 10, useNativeDriver: true }),
    ]).start();

    // Icon spin — native driver
    const spin = Animated.loop(
      Animated.timing(spinAnim, { toValue: 1, duration: 1300, easing: Easing.linear, useNativeDriver: true })
    );
    spin.start();

    // Ring pulse — native driver
    const pulse = Animated.loop(
      Animated.sequence([
        Animated.timing(pulseAnim, { toValue: 1.1, duration: 750, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
        Animated.timing(pulseAnim, { toValue: 1, duration: 750, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
      ])
    );
    pulse.start();

    // Shimmer slide — native driver (translateX, no JS thread cost unlike width)
    const shimmer = Animated.loop(
      Animated.timing(shimmerAnim, { toValue: 1, duration: 1200, easing: Easing.inOut(Easing.ease), useNativeDriver: true })
    );
    shimmer.start();

    // Stage text cycling — lightweight setState, not animation
    const iv = setInterval(() => setStageIdx(s => (s + 1) % REPORT_STAGES.length), 1100);

    return () => { spin.stop(); pulse.stop(); shimmer.stop(); clearInterval(iv); };
  }, [visible]);

  const rotate = spinAnim.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '360deg'] });
  const shimmerX = shimmerAnim.interpolate({ inputRange: [0, 1], outputRange: [-180, 280] });

  if (!visible) return null;

  return (
    <Modal visible transparent animationType="none" statusBarTranslucent>
      <Animated.View style={[rStyles.backdrop, { opacity: fadeAnim }]}>
        <Animated.View style={[rStyles.card, { transform: [{ translateY: slideAnim }] }]}>

          {/* Animated icon ring */}
          <Animated.View style={[rStyles.iconRing, { transform: [{ scale: pulseAnim }] }]}>
            <Animated.View style={{ transform: [{ rotate }] }}>
              <Ionicons name="bar-chart" size={40} color={Colors.primaryText} />
            </Animated.View>
            <View style={rStyles.iconOrbitDot} />
          </Animated.View>

          <Text style={rStyles.title}>Generating Report</Text>
          <Text style={rStyles.subtitle}>{label}</Text>

          {/* Shimmer track — all native driver, no JS thread cost */}
          <View style={rStyles.progressTrack}>
            <View style={rStyles.progressBase} />
            <Animated.View style={[rStyles.shimmerLine, { transform: [{ translateX: shimmerX }] }]} />
          </View>

          {/* Stage text */}
          <Text style={rStyles.stageText}>{REPORT_STAGES[stageIdx]}</Text>

          {/* Step dots */}
          <View style={rStyles.dotsRow}>
            {REPORT_STAGES.map((_, i) => (
              <View key={i} style={[rStyles.dot, stageIdx === i && rStyles.dotActive]} />
            ))}
          </View>
        </Animated.View>
      </Animated.View>
    </Modal>
  );
};

const getSectionIcon = (type: string, isCompleted: boolean = false) => {
  if (isCompleted) return 'checkmark-circle';
  switch (type?.toLowerCase()) {
    case 'building':
    case 'buildings': return 'business';
    case 'rowhouse':
    case 'row house':
    case 'row-house': return 'home';
    default: return 'grid';
  }
};

// Buildings inside a row house are stored as "Building N" but shown to users as
// "House N". These helpers convert the label and sort the list ascending by number.
const toHouseLabel = (name?: string) =>
  (name || '').replace(/buildings?/i, 'House').trim() || (name || '');

const houseNumber = (name?: string) => {
  const m = (name || '').match(/(\d+)/);
  return m ? parseInt(m[1], 10) : Number.MAX_SAFE_INTEGER;
};

const sortHousesAsc = <T extends { name?: string }>(list: T[]): T[] =>
  [...list].sort((a, b) => houseNumber(a.name) - houseNumber(b.name));

type SectionOption = {
  key: string;
  label: string;
  icon: string;
  onPress: () => void;
};

// ─── Section Accordion Card ────────────────────────────────────────────────────
const SectionAccordionItem: React.FC<{
  section: ProjectSection;
  index: number;
  isExpanded: boolean;
  isCompleted: boolean;
  isLoadingCompletion: boolean;
  options: SectionOption[];
  onToggle: () => void;
  onViewBuildings?: () => void;
}> = ({ section, index, isExpanded, isCompleted, isLoadingCompletion, options, onToggle, onViewBuildings }) => {
  const chevron = useRef(new Animated.Value(isExpanded ? 1 : 0)).current;
  const scaleAnim = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    Animated.timing(chevron, {
      toValue: isExpanded ? 1 : 0,
      duration: 260,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start();
  }, [isExpanded]);

  const handlePress = () => {
    Animated.sequence([
      Animated.timing(scaleAnim, { toValue: 0.97, duration: 80, useNativeDriver: true }),
      Animated.spring(scaleAnim, { toValue: 1, useNativeDriver: true }),
    ]).start();
    onToggle();
  };

  const rotate = chevron.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '180deg'] });

  // Text colors are the darker tone so the pill label holds ≥4.5:1 on its tint
  const statusColor = isCompleted ? Colors.successText : Colors.primaryDark;
  const statusBg = isCompleted ? Colors.successLight : Colors.primaryLight;
  const iconColor = isCompleted ? Colors.successText : Colors.primary;

  return (
    <Animated.View style={[styles.sectionCard, isExpanded && styles.sectionCardExpanded, { transform: [{ scale: scaleAnim }] }]}>
      {/* Card header */}
      <TouchableOpacity
        style={styles.sectionHeaderRow}
        activeOpacity={0.85}
        onPress={handlePress}
        accessibilityRole="button"
        accessibilityState={{ expanded: isExpanded }}
        accessibilityLabel={`${section.name}, ${isCompleted ? 'Completed' : 'In progress'}`}
        accessibilityHint={isExpanded ? 'Hides actions' : 'Shows actions for this section'}
      >
        {/* Icon */}
        <View style={[styles.sectionIconWrap, { backgroundColor: statusBg }]}>
          {isLoadingCompletion ? (
            <ActivityIndicator size="small" color={iconColor} />
          ) : (
            <Ionicons
              name={getSectionIcon(section.type, isCompleted) as any}
              size={22}
              color={iconColor}
            />
          )}
        </View>

        {/* Info */}
        <View style={styles.sectionInfo}>
          <Text style={styles.sectionName} numberOfLines={2}>{section.name}</Text>
          <View style={styles.sectionMeta}>
            <View style={[styles.statusPill, { backgroundColor: statusBg }]}>
              <View style={[styles.statusDot, { backgroundColor: statusColor }]} />
              <Text style={[styles.statusPillText, { color: statusColor }]}>
                {isCompleted ? 'Completed' : 'In progress'}
              </Text>
            </View>
          </View>
        </View>

        {/* Chevron */}
        <Animated.View style={[styles.chevronWrap, { transform: [{ rotate }] }]}>
          <Ionicons name="chevron-down" size={20} color={Colors.textSecondary} />
        </Animated.View>
      </TouchableOpacity>

      {/* Expanded options — one grouped list instead of separate bordered tiles */}
      {isExpanded && (options.length > 0 || !!onViewBuildings) && (
        <View style={styles.optionsContainer}>
          <View style={styles.optionsGroup}>
            {/* View all houses — row houses only */}
            {onViewBuildings && (
              <>
                <TouchableOpacity
                  style={styles.optionRow}
                  activeOpacity={0.6}
                  onPress={onViewBuildings}
                  accessibilityRole="button"
                >
                  <View style={[styles.optionChipIcon, { backgroundColor: Colors.successLight }]}>
                    <Ionicons name="business" size={18} color={Colors.successText} />
                  </View>
                  <Text style={styles.optionChipLabel}>View all houses</Text>
                  <Ionicons name="chevron-forward" size={16} color={Colors.textTertiary} />
                </TouchableOpacity>
                {options.length > 0 && <View style={styles.optionDivider} />}
              </>
            )}

            {options.map((option, i) => {
              const cfg = OPTION_CONFIG[option.key] || { icon: 'ellipsis-horizontal', color: Colors.primaryText, bg: Colors.primaryLight, label: option.label };
              return (
                <React.Fragment key={option.key}>
                  {i > 0 && <View style={styles.optionDivider} />}
                  <TouchableOpacity
                    style={styles.optionRow}
                    activeOpacity={0.6}
                    onPress={option.onPress}
                    accessibilityRole="button"
                  >
                    <View style={[styles.optionChipIcon, { backgroundColor: cfg.bg }]}>
                      <Ionicons name={cfg.icon as any} size={18} color={cfg.color} />
                    </View>
                    <Text style={styles.optionChipLabel}>{option.label || cfg.label}</Text>
                    <Ionicons name="chevron-forward" size={16} color={Colors.textTertiary} />
                  </TouchableOpacity>
                </React.Fragment>
              );
            })}
          </View>
        </View>
      )}
    </Animated.View>
  );
};

// ─── Main Component ────────────────────────────────────────────────────────────
const ProjectSections = () => {
  const params = useLocalSearchParams();
  const insets = useSafeAreaInsets();
  const { id, name, sectionData, materialAvailable, materialUsed, contractorId, contractorType, userId } = params;

  // Row house mode — when a rowHouseId is passed, this screen lists the buildings
  // that live inside that row house instead of the project's top-level sections.
  const rowHouseId = Array.isArray(params.rowHouseId) ? params.rowHouseId[0] : params.rowHouseId;
  const rowHouseName = Array.isArray(params.rowHouseName) ? params.rowHouseName[0] : params.rowHouseName;
  const isRowHouseMode = !!rowHouseId;

  // Cover photo and address: passed by Home so the header draws at once, then
  // confirmed (with budget figures) from the project record.
  const paramCover = typeof params.coverImage === 'string' ? params.coverImage : '';
  const paramAddress = typeof params.address === 'string' ? params.address : '';
  const [projectInfo, setProjectInfo] = useState<{
    images: string[];
    address?: string;
    budget?: number;
    spent?: number;
    projectType?: string;
  } | null>(null);
  const coverImage: string | null = projectInfo?.images.length ? projectInfo.images[0] : (paramCover || null);
  const projectAddress = projectInfo?.address || paramAddress;
  const [photoViewerOpen, setPhotoViewerOpen] = useState(false);
  const [photoIndex, setPhotoIndex] = useState(0);

  // ── Pull down on the header to open the photos ──────────────────────────────
  // Uses the scroll view's own native scrolling, so it can't fight other gestures:
  // a hidden zone of PULL_ZONE points sits above the header and the page starts
  // scrolled past it. Pulling down scrolls into that zone; the header photo
  // stretches to fill it. Letting go past PULL_TO_VIEW opens the viewer, otherwise
  // the page settles back.
  const scrollRef = useRef<any>(null);
  const [pullArmed, setPullArmed] = useState(false);
  const pullArmedRef = useRef(false);
  const [positioned, setPositioned] = useState(Platform.OS === 'ios');
  const openingRef = useRef(false);
  const scrollY = useRef(new Animated.Value(0)).current;
  const [barSolid, setBarSolid] = useState(false);
  const { width: windowWidth, height: windowHeight } = useWindowDimensions();
  const scheme = useScheme();

  const [sections, setSections] = useState<ProjectSection[]>([]);
  const [showAddModal, setShowAddModal] = useState(false);
  const [newSectionName, setNewSectionName] = useState('');
  const [newSectionType, setNewSectionType] = useState('building');
  const [newBuildingCount, setNewBuildingCount] = useState('4');
  const [isAdding, setIsAdding] = useState(false);
  // Row house building picker (choose which building an activity applies to)
  const [rhPicker, setRhPicker] = useState<{ rowHouse: ProjectSection; optionKey: string; materialKey?: string } | null>(null);
  const [rhBuildings, setRhBuildings] = useState<ProjectSection[]>([]);
  const [rhBuildingsLoading, setRhBuildingsLoading] = useState(false);
  const [projectCompleted, setProjectCompleted] = useState(false);
  const [isUpdatingProjectCompletion, setIsUpdatingProjectCompletion] = useState(false);
  const [sectionCompletions, setSectionCompletions] = useState<{ [key: string]: boolean }>({});
  const [isLoadingSectionCompletions, setIsLoadingSectionCompletions] = useState(false);
  const [generatingStockReport, setGeneratingStockReport] = useState(false);
  const [expandedSectionId, setExpandedSectionId] = useState<string | null>(null);
  const [resolvedClientId, setResolvedClientId] = useState<string>('');
  // Centered popup for Material / Cost Report sub-options
  const [optionPopup, setOptionPopup] = useState<{ type: 'material' | 'report'; section: ProjectSection } | null>(null);
  const [contractorList, setContractorList] = useState<any[]>([]);
  const [showContractorPicker, setShowContractorPicker] = useState(false);
  const [selectedForReport, setSelectedForReport] = useState<Set<string>>(new Set());
  const [isGeneratingReport, setIsGeneratingReport] = useState(false);
  const [reportGenerating, setReportGenerating] = useState(false);
  const [reportGeneratingLabel, setReportGeneratingLabel] = useState('');

  // Permission helpers — active partners on THIS project get full admin permissions for this project only
  const { user } = useUser();
  const projectIdStr = Array.isArray(id) ? id[0] : (id as string | undefined);
  const { myPartner } = useProjectPartnership(projectIdStr);
  const userIsAdmin = isAdmin(user) || !!myPartner;
  const staffPermissions: string[] = isStaff(user) ? ((user as StaffUser).permissions || []) : [];
  const hasPermission = (permission: string) => userIsAdmin || staffPermissions.includes(permission);

  // Staff see the contractor option labelled "Labors"; admins keep "Contractor".
  const contractorLabel = userIsAdmin ? 'Contractor' : 'Labors';

  useEffect(() => {
    (async () => {
      try { setResolvedClientId((await getClientId()) || ''); } catch { setResolvedClientId(''); }
    })();
  }, []);

  useEffect(() => {
    if (!projectIdStr || !resolvedClientId) return;
    let alive = true;
    apiClient
      .get('/api/project', { params: { id: projectIdStr, clientId: resolvedClientId, excludeMaterials: true } })
      .then((res) => {
        const d = (res.data as any)?.data;
        if (!alive || !d) return;
        setProjectInfo({
          images: Array.isArray(d.images) ? d.images.filter(Boolean) : [],
          address: d.address,
          budget: typeof d.budget === 'number' ? d.budget : undefined,
          spent: typeof d.spent === 'number' ? d.spent : undefined,
          projectType: d.projectType,
        });
      })
      .catch(() => alive && setProjectInfo({ images: [] }));
    return () => { alive = false; };
  }, [projectIdStr, resolvedClientId]);

  useEffect(() => {
    console.log('🔍 [DEBUG] projectCompleted state changed to:', projectCompleted);
  }, [projectCompleted, name]);

  useEffect(() => {
    console.log('🔍 [DEBUG] sectionCompletions state changed:', sectionCompletions);
  }, [sectionCompletions, sections]);

  useEffect(() => {
    if (isRowHouseMode) return; // buildings are loaded separately below
    if (sectionData) {
      const parsedData = JSON.parse(Array.isArray(sectionData) ? sectionData[0] : sectionData);
      setSections(parsedData);
    }
  }, [sectionData, isRowHouseMode]);

  // ── Row house mode: load the buildings nested inside this row house ──────────
  const fetchRowHouseBuildings = async () => {
    if (!rowHouseId) return;
    try {
      const res = await apiClient.get(`/api/building?rowHouseId=${rowHouseId}`);
      const list = (res.data as any)?.data || [];
      const mapped: ProjectSection[] = sortHousesAsc(list).map((b: any) => ({
        _id: b._id,
        sectionId: b._id,
        name: toHouseLabel(b.name),
        type: 'Buildings',
      }));
      setSections(mapped);
    } catch (error) {
      console.error('❌ Failed to load row house buildings:', error);
      toast.error('Failed to load buildings for this row house');
      setSections([]);
    }
  };

  useEffect(() => {
    if (isRowHouseMode) fetchRowHouseBuildings();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rowHouseId]);

  useEffect(() => {
    if (sections && sections.length > 0 && id) fetchSectionCompletionStatus();
  }, [sections, id]);

  useEffect(() => {
    console.log('Project sections received materials:', {
      materialAvailableCount: materialAvailable ? JSON.parse(Array.isArray(materialAvailable) ? materialAvailable[0] : materialAvailable).length : 0,
      materialUsedCount: materialUsed ? JSON.parse(Array.isArray(materialUsed) ? materialUsed[0] : materialUsed).length : 0,
    });
  }, [materialAvailable, materialUsed]);

  useEffect(() => {
    if (id) fetchProjectCompletionStatus();
  }, [id]);

  // ── Navigation helpers ──────────────────────────────────────────────────────
  const goToMaterials = (section: ProjectSection, tab: 'imported' | 'used') => {
    router.push({
      pathname: tab === 'used' ? '../material-used' : '../material-available',
      params: {
        projectId: id as string,
        projectName: name as string,
        sectionId: section.sectionId || section._id,
        sectionName: section.name,
        materialAvailable: materialAvailable as string,
        materialUsed: materialUsed as string,
      },
    });
  };

  // Material stock is shared by the whole project, so it opens without a section.
  const goToProjectStock = () => {
    router.push({
      pathname: '../material-available',
      params: {
        projectId: id as string,
        projectName: name as string,
        sectionName: 'Project Stock',
        materialAvailable: materialAvailable as string,
        materialUsed: materialUsed as string,
      },
    });
  };

  const goToContractor = (section: ProjectSection) => {
    if (contractorId && contractorType && userId) {
      router.push({
        pathname: '../labor',
        params: {
          projectId: id as string, projectName: name as string,
          sectionId: section.sectionId || section._id, sectionName: section.name,
          contractorId: contractorId as string, contractorType: contractorType as string, userId: userId as string,
        },
      });
      return;
    }
    router.push({
      pathname: '../contractor',
      params: {
        projectId: id as string, projectName: name as string,
        sectionId: section.sectionId || section._id, sectionName: section.name,
        clientId: resolvedClientId,
      },
    });
  };

  const goToEquipment = (section: ProjectSection) => {
    router.push({
      pathname: '../equipment',
      params: {
        projectId: id as string, projectName: name as string,
        sectionId: section.sectionId || section._id, sectionName: section.name,
      },
    });
  };

  const goToOtherCost = () => {
    router.push({ pathname: '../other-cost', params: { projectId: id as string, projectName: name as string } });
  };

  const handleReportOption = async (key: string, section: ProjectSection) => {
    setOptionPopup(null);

    const opt = REPORT_SUB_OPTIONS.find(o => o.key === key);
    setReportGeneratingLabel(opt?.label ?? 'Report');

    await new Promise(r => setTimeout(r, 120));
    setReportGenerating(true);

    switch (key) {
      case 'materialAnalysis': {
        await handleGenerateStockReport();
        setReportGenerating(false);
        break;
      }
      case 'equipmentCost': {
        try {
          const res = await apiClient.get('/api/equipment', {
            params: {
              projectId: id as string,
              projectSectionId: section.sectionId || section._id,
              status: 'active'
            }
          });
          const equipmentList = res.data?.data || [];
          if (equipmentList.length === 0) {
            toast.error('No equipment costs recorded for this section.');
            setReportGenerating(false);
            break;
          }

          let userName = 'Admin';
          try {
            const userDetailsString = await AsyncStorage.getItem('user');
            if (userDetailsString) {
              const ud = JSON.parse(userDetailsString);
              userName = ud.firstName && ud.lastName ? `${ud.firstName} ${ud.lastName}` : ud.firstName || ud.name || ud.username || 'Admin';
            }
          } catch { }

          const pdfGen = new PDFReportGenerator({}, { name: userName });
          const sectionTitle = section?.name ? `${name} - ${section.name}` : (name as string || 'Project');
          await pdfGen.generateEquipmentCostReport(equipmentList, sectionTitle);
        } catch (error: any) {
          toast.error(error?.message || 'Failed to generate equipment report. Please try again.');
        } finally {
          setReportGenerating(false);
        }
        break;
      }
      case 'otherCost': {
        try {
          const res = await apiClient.get('/api/otherCost', {
            params: {
              entityType: 'project',
              entityId: id as string,
              useStandalone: true,
            }
          });
          const rawEntries = res.data?.data?.otherCostEntries || [];
          if (rawEntries.length === 0) {
            toast.error('No other costs recorded for this project.');
            setReportGenerating(false);
            break;
          }

          let userName = 'Admin';
          try {
            const userDetailsString = await AsyncStorage.getItem('user');
            if (userDetailsString) {
              const ud = JSON.parse(userDetailsString);
              userName = ud.firstName && ud.lastName ? `${ud.firstName} ${ud.lastName}` : ud.firstName || ud.name || ud.username || 'Admin';
            }
          } catch { }

          const pdfGen = new PDFReportGenerator({}, { name: userName });
          await pdfGen.generateOtherCostReport(rawEntries, (name as string || 'Project'));
        } catch (error: any) {
          toast.error(error?.message || 'Failed to generate other cost report. Please try again.');
        } finally {
          setReportGenerating(false);
        }
        break;
      }
      case 'contractor': {
        try {
          // Wait another 300ms after overlay mounts so its entrance animation
          // finishes on the UI thread before the network call starts.
          await new Promise(r => setTimeout(r, 300));
          const res = await apiClient.get('/api/contractor', {
            params: { projectId: id as string, includeCompleted: true },
          });
          setContractorList((res.data as any).data || []);
        } catch {
          setContractorList([]);
        } finally {
          setReportGenerating(false);
          setSelectedForReport(new Set());
          setTimeout(() => setShowContractorPicker(true), 320);
        }
        break;
      }
    }
  };

  // ── Contractor picker helpers ────────────────────────────────────────────────
  const getContractorDisplayName = (c: any) => {
    const s = c.staffId;
    if (!s) return 'Contractor';
    if (typeof s === 'string') return s;
    return [s.firstName, s.lastName].filter(Boolean).join(' ') || 'Contractor';
  };

  const allPickerSelected = contractorList.length > 0 && selectedForReport.size === contractorList.length;
  const toggleSelectAll = () => setSelectedForReport(
    allPickerSelected ? new Set() : new Set(contractorList.map((c: any) => c._id))
  );
  const toggleContractorSelection = (id_: string) => setSelectedForReport(prev => {
    const next = new Set(prev);
    next.has(id_) ? next.delete(id_) : next.add(id_);
    return next;
  });

  const fmtCurrency = (v: number) => `₹${v.toLocaleString('en-IN')}`;
  const fmtDateRpt = (d: string) => {
    try { return new Date(d).toLocaleDateString('en-IN', { day: '2-digit', month: 'long', year: 'numeric' }); } catch { return d; }
  };

  const paymentRowsHTML = (payments: any[]) => {
    if (!payments?.length) return '';
    const byDate: Record<string, any[]> = {};
    payments.forEach(p => { const k = new Date(p.paymentDate).toDateString(); (byDate[k] = byDate[k] || []).push(p); });
    return Object.entries(byDate).sort(([a], [b]) => new Date(a).getTime() - new Date(b).getTime()).map(([date, ps]) => {
      const dayTotal = ps.reduce((s, p) => s + p.amount, 0);
      return `<tr style="background:#059669;"><td colspan="3" style="padding:10px;color:white;font-weight:600;font-size:13px;">💰 ${fmtDateRpt(date)} — Paid: ${fmtCurrency(dayTotal)}</td></tr>`
        + ps.map(p => `<tr style="background:#f0fdf4;"><td style="padding:8px;border:1px solid #e2e8f0;font-size:12px;"><span style="background:#dcfce7;color:#166534;padding:2px 6px;border-radius:4px;font-size:10px;font-weight:600;">${(p.paymentType || 'payment').toUpperCase()}</span></td><td style="padding:8px;border:1px solid #e2e8f0;font-size:12px;">${p.notes || 'Payment recorded'}</td><td style="padding:8px;border:1px solid #e2e8f0;text-align:right;font-weight:600;color:#059669;font-size:12px;">${fmtCurrency(p.amount)}</td></tr>`).join('');
    }).join('');
  };

  const buildReportHTML = (selected: any[]) => {
    const now = new Date().toLocaleDateString('en-IN', { weekday: 'long', day: '2-digit', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' } as any);
    const totalAmount = selected.reduce((s, c) => s + (c.totalAmount || 0), 0);
    const totalPaid = selected.reduce((s, c) => s + (c.totalPaid || 0), 0);
    const css = `body{font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;margin:0;padding:20px;background:#fff;color:#1e293b;line-height:1.4;}table{width:100%;border-collapse:collapse;margin-bottom:16px;background:white;box-shadow:0 1px 3px rgba(0,0,0,0.1);}th{background:#374151;color:white;padding:10px 12px;text-align:left;font-weight:600;font-size:12px;text-transform:uppercase;letter-spacing:0.5px;}td{padding:10px;border:1px solid #e2e8f0;font-size:13px;}.no-data{text-align:center;padding:30px;color:#64748b;font-style:italic;background:#f8fafc;border-radius:8px;border:1px solid #e2e8f0;margin-bottom:16px;}.section-title{font-size:15px;font-weight:700;color:#1e293b;margin:20px 0 10px 0;padding:10px 14px;background:#f1f5f9;border-left:4px solid #3A78B5;border-radius:4px;}.summary-grid{display:grid;grid-template-columns:repeat(2,1fr);gap:12px;margin-bottom:16px;}.summary-card{background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;padding:12px;text-align:center;}.summary-card h3{margin:0 0 6px 0;font-size:11px;color:#64748b;font-weight:600;text-transform:uppercase;}.summary-card p{margin:0;font-size:16px;font-weight:700;color:#1e293b;}.footer{margin-top:40px;padding:16px;background:#f8fafc;border-radius:8px;text-align:center;font-size:12px;color:#64748b;}`;
    const sections = selected.map(c => {
      const staffName = getContractorDisplayName(c);
      const contractName = c.contractType || 'Contract';
      return `<div style="margin-bottom:36px;border:1px solid #e2e8f0;border-radius:12px;overflow:hidden;">
        <div style="background:#3A78B5;padding:16px 20px;color:white;">
          <div style="font-size:18px;font-weight:700;">${contractName}</div>
          <div style="font-size:13px;opacity:0.85;margin-top:3px;">${staffName}</div>
        </div>
        <div style="padding:16px 20px;">
          <div class="summary-grid"><div class="summary-card"><h3>Total Amount</h3><p>${fmtCurrency(c.totalAmount || 0)}</p></div><div class="summary-card"><h3>Paid Amount</h3><p style="color:#059669;">${fmtCurrency(c.totalPaid || 0)}</p></div></div>
          <div class="section-title">Transaction Details</div>
          ${(c.payments || []).length ? `<table><thead><tr><th>Type</th><th>Notes</th><th style="text-align:right;">Amount</th></tr></thead><tbody>${paymentRowsHTML(c.payments)}</tbody></table>` : '<div class="no-data">No transactions recorded.</div>'}
        </div></div>`;
    }).join('');
    return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Contractor Report</title><style>${css}.main-header{text-align:center;margin-bottom:24px;padding:20px;background:#3A78B5;color:white;border-radius:12px;}.main-header h1{margin:0 0 6px 0;font-size:24px;font-weight:700;}.main-header p{margin:3px 0;font-size:13px;opacity:0.9;}</style></head><body>
      <div class="main-header"><h1>Contractor Report</h1><p><strong>${name as string}</strong></p><p>${selected.length} Contractor${selected.length !== 1 ? 's' : ''} selected</p><p>Generated: ${now}</p></div>
      ${selected.length > 1 ? `<div style="margin-bottom:24px;"><h2 style="font-size:16px;font-weight:700;margin-bottom:12px;">Project Summary</h2><div class="summary-grid"><div class="summary-card"><h3>Total Amount</h3><p>${fmtCurrency(totalAmount)}</p></div><div class="summary-card"><h3>Paid Amount</h3><p style="color:#059669;">${fmtCurrency(totalPaid)}</p></div></div></div>` : ''}
      ${sections}
      <div class="footer"><p><strong>Construction Management System</strong></p><p>Generated: ${new Date().toISOString()}</p></div>
    </body></html>`;
  };

  const generateReportDirectly = async () => {
    const selected = contractorList.filter((c: any) => selectedForReport.has(c._id));
    if (!selected.length) return;
    setShowContractorPicker(false);
    setIsGeneratingReport(true);
    try {
      const html = buildReportHTML(selected);
      const { uri } = await Print.printToFileAsync({ html, base64: false });
      const isAvailable = await Sharing.isAvailableAsync();
      if (isAvailable) {
        await Sharing.shareAsync(uri, { mimeType: 'application/pdf', dialogTitle: `Contractor Report — ${name as string}`, UTI: 'com.adobe.pdf' });
      } else {
        Alert.alert('Report Ready', `PDF saved to: ${uri}`);
      }
      setSelectedForReport(new Set());
    } catch {
      Alert.alert('Error', 'Failed to generate report. Please try again.');
    } finally {
      setIsGeneratingReport(false);
    }
  };

  // Opens a section's Material Used page directly (row houses ask for the building first).
  const openSectionMaterial = (section: ProjectSection) => handleMaterialSubOption('used', section);

  const canSeeSectionMaterial = () => hasPermission('addMaterialUsage');

  const getSectionOptions = (section: ProjectSection): SectionOption[] => {
    const options: SectionOption[] = [];
    if (canSeeSectionMaterial())
      options.push({ key: 'material', label: 'Material Used', icon: 'construct-outline', onPress: () => openSectionMaterial(section) });
    if (hasPermission('contractor'))
      options.push({ key: 'contractor', label: contractorLabel, icon: 'people-outline', onPress: () => goToContractor(section) });
    if (hasPermission('addEquipmentCost'))
      options.push({ key: 'equipmentCost', label: 'Equipment', icon: 'hardware-chip-outline', onPress: () => goToEquipment(section) });
    if (hasPermission('addOtherCost'))
      options.push({ key: 'otherCost', label: 'Other', icon: 'cash-outline', onPress: () => goToOtherCost() });
    return options;
  };

  const handleMaterialSubOption = (key: string, section: ProjectSection) => {
    setOptionPopup(null);
    // For a row house, the sub-option is chosen first — now ask which building
    // it applies to, then re-run this handler with that building.
    if (isRowHouseSection(section.type)) {
      openBuildingPicker(section, 'material', key);
      return;
    }
    if (key === 'used') {
      goToMaterials(section, 'used');
    } else if (key === 'analysis') {
      router.push({
        pathname: '../analytics/mini-sections-analytics',
        params: {
          projectId: id as string,
          projectName: name as string,
          sectionId: section.sectionId || section._id,
          sectionName: section.name,
          materialUsed: materialUsed as string,
          materialAvailable: materialAvailable as string,
        },
      });
    }
  };

  const getFilteredMaterialSubOptions = () => MATERIAL_SUB_OPTIONS.filter(opt => {
    if (opt.key === 'used') return hasPermission('addMaterialUsage');
    if (opt.key === 'analysis') return hasPermission('generateReport');
    return userIsAdmin;
  });

  const toggleSection = (sectionKey: string) => {
    LayoutAnimation.configureNext(LayoutAnimation.create(240, LayoutAnimation.Types.easeInEaseOut, LayoutAnimation.Properties.opacity));
    setExpandedSectionId(prev => (prev === sectionKey ? null : sectionKey));
  };

  const isRowHouseSection = (type: string) => {
    const t = (type || '').toLowerCase();
    return t === 'rowhouse' || t === 'row house' || t === 'row-house';
  };

  // Drill into a row house → list its buildings (each holds its own activities).
  const openRowHouse = (section: ProjectSection) => {
    const rhId = section.sectionId || section._id;
    if (!rhId) { toast.error('Row house ID is missing.'); return; }
    router.push({
      pathname: '/project-sections',
      params: {
        id: id as string,
        name: name as string,
        rowHouseId: rhId,
        rowHouseName: section.name,
        coverImage: coverImage ?? '',
        address: projectAddress ?? '',
        sectionData: JSON.stringify([]),
        ...(materialAvailable ? { materialAvailable: materialAvailable as string } : {}),
        ...(materialUsed ? { materialUsed: materialUsed as string } : {}),
        ...(contractorId ? { contractorId: contractorId as string } : {}),
        ...(contractorType ? { contractorType: contractorType as string } : {}),
        ...(userId ? { userId: userId as string } : {}),
      },
    });
  };

  // ── Row house → building picker ──────────────────────────────────────────────
  // A row house shows the same options as a building, but each activity first
  // asks which building inside the row house it applies to.
  const ROW_HOUSE_OPTION_LABEL: Record<string, string> = {
    material: 'Material',
    contractor: contractorLabel,
    equipmentCost: 'Equipment',
    otherCost: 'Other Cost',
    report: 'Cost Report',
  };

  const getRowHouseOptions = (section: ProjectSection): SectionOption[] => {
    const options: SectionOption[] = [];
    if (canSeeSectionMaterial())
      options.push({ key: 'material', label: 'Material Used', icon: 'construct-outline', onPress: () => openSectionMaterial(section) });
    if (hasPermission('contractor'))
      options.push({ key: 'contractor', label: contractorLabel, icon: 'people-outline', onPress: () => openBuildingPicker(section, 'contractor') });
    if (hasPermission('addEquipmentCost'))
      options.push({ key: 'equipmentCost', label: 'Equipment', icon: 'hardware-chip-outline', onPress: () => openBuildingPicker(section, 'equipmentCost') });
    if (hasPermission('addOtherCost'))
      options.push({ key: 'otherCost', label: 'Other', icon: 'cash-outline', onPress: () => goToOtherCost() });
    return options;
  };

  const openBuildingPicker = async (rowHouse: ProjectSection, optionKey: string, materialKey?: string) => {
    setRhPicker({ rowHouse, optionKey, materialKey });
    setRhBuildings([]);
    setRhBuildingsLoading(true);
    try {
      const rhId = rowHouse.sectionId || rowHouse._id;
      const res = await apiClient.get(`/api/building?rowHouseId=${rhId}`);
      const list = (res.data as any)?.data || [];
      setRhBuildings(sortHousesAsc(list).map((b: any) => ({ _id: b._id, sectionId: b._id, name: toHouseLabel(b.name), type: 'Buildings' })));
    } catch {
      setRhBuildings([]);
      toast.error('Failed to load buildings for this row house');
    } finally {
      setRhBuildingsLoading(false);
    }
  };

  const handlePickBuilding = (building: ProjectSection) => {
    const optionKey = rhPicker?.optionKey;
    const materialKey = rhPicker?.materialKey;
    setRhPicker(null);
    if (!optionKey) return;
    switch (optionKey) {
      case 'material': handleMaterialSubOption(materialKey || 'used', building); break;
      case 'contractor': goToContractor(building); break;
      case 'equipmentCost': goToEquipment(building); break;
      case 'report': setOptionPopup({ type: 'report', section: building }); break;
    }
  };

  // ── Add section ─────────────────────────────────────────────────────────────
  const closeAddModal = () => {
    setShowAddModal(false);
    setNewSectionName('');
    setNewSectionType('building');
    setNewBuildingCount('4');
  };

  const handleAddSection = async () => {
    if (!newSectionName.trim()) {
      toast.error(isRowHouseMode ? 'Please enter a building name' : 'Please enter a section name');
      return;
    }

    // Row house mode: everything added here is a building nested in the row house.
    if (isRowHouseMode) {
      setIsAdding(true);
      try {
        const clientId = await getClientId();
        const res = await apiClient.post(`/api/building`, {
          projectId: id,
          rowHouseId,
          clientId,
          name: newSectionName.trim(),
        });
        const rd = res.data as any;
        const created = rd?.data || rd;
        const bId = created?._id || `temp-${Date.now()}`;
        setSections(prev => [
          ...prev,
          { _id: bId, sectionId: bId, name: created?.name || newSectionName.trim(), type: 'Buildings' },
        ]);
        closeAddModal();
        toast.success('Building added successfully');
      } catch (error: any) {
        toast.error(error?.response?.data?.message || 'Failed to add building');
      } finally {
        setIsAdding(false);
      }
      return;
    }

    setIsAdding(true);
    try {
      const payload = { projectId: id, name: newSectionName.trim() };
      let res;

      if (newSectionType === 'rowhouse') {
        // 1) create the row house container, 2) create Building 1…N inside it
        const count = Math.max(1, parseInt(newBuildingCount, 10) || 1);
        res = await apiClient.post(`/api/rowHouse`, { ...payload, totalHouse: count });
        const rhData = res.data as any;
        const newRowHouseId = rhData?.newData?._id || rhData?.data?._id || rhData?._id;

        if (newRowHouseId) {
          try {
            const clientId = await getClientId();
            const buildings = Array.from({ length: count }, (_, i) => ({ name: `Building ${i + 1}` }));
            await apiClient.post(`/api/building`, { projectId: id, rowHouseId: newRowHouseId, clientId, buildings });
          } catch (bErr) {
            console.error('⚠️ Failed to create row house buildings:', bErr);
          }
        }

        setSections(prev => [
          ...prev,
          {
            _id: newRowHouseId || `temp-${Date.now()}`,
            sectionId: newRowHouseId || `temp-${Date.now()}`,
            name: newSectionName.trim(),
            type: 'rowhouse',
          },
        ]);
        closeAddModal();
        toast.success('Row house added successfully');
        return;
      }

      if (newSectionType === 'building') res = await apiClient.post(`/api/building`, payload);
      else res = await apiClient.post(`/api/otherSection`, payload);

      if (res && (res.status === 200 || res.status === 201)) {
        let newSectionData: any = null;
        const rd = res.data as Record<string, any>;
        if (rd._id || rd.sectionId) newSectionData = rd;
        else if (rd.section) newSectionData = rd.section;
        else if (rd.data) newSectionData = rd.data;
        else if (rd.building) newSectionData = rd.building;
        else if (rd.otherSection) newSectionData = rd.otherSection;

        const formattedSection: ProjectSection = {
          _id: newSectionData?._id || `temp-${Date.now()}`,
          sectionId: newSectionData?.sectionId || newSectionData?._id || `temp-${Date.now()}`,
          name: newSectionData?.name || newSectionName.trim(),
          type: newSectionType === 'building' ? 'Buildings' : 'other',
          ...(newSectionData || {}),
        };
        setSections([...sections, formattedSection]);
        closeAddModal();
        toast.success('Section added successfully');
      } else {
        toast.error('Failed to add section');
      }
    } catch (error: any) {
      toast.error(error?.response?.data?.message || 'Failed to add section');
    } finally {
      setIsAdding(false);
    }
  };

  // ── Completion helpers ───────────────────────────────────────────────────────
  const isValidMongoId = (id: string) => /^[0-9a-fA-F]{24}$/.test(id);

  const fetchSectionCompletionStatus = async () => {
    if (!sections || sections.length === 0 || !id) return;
    setIsLoadingSectionCompletions(true);
    const completionStates: { [key: string]: boolean } = {};
    for (const section of sections) {
      const sectionId = section.sectionId || section._id;
      if (!sectionId || !isValidMongoId(sectionId)) { completionStates[sectionId] = false; continue; }
      try {
        const response = await apiClient.get(
          `${domain}/api/completion?updateType=project-section&id=${sectionId}&projectId=${id}`,
          { timeout: 10000 }
        );
        const rd = response.data as { success?: boolean; data?: { isCompleted?: boolean } };
        completionStates[sectionId] = rd.success && rd.data ? Boolean(rd.data.isCompleted) : false;
      } catch { completionStates[sectionId] = false; }
    }
    setSectionCompletions(completionStates);
    setIsLoadingSectionCompletions(false);
  };

  const buildSpecsKey = (specs: any) => {
    if (!specs || typeof specs !== 'object' || Object.keys(specs).length === 0) return '';
    return Object.keys(specs).sort().filter(k => specs[k] !== null && specs[k] !== undefined && specs[k] !== '').map(k => `${k}:${specs[k]}`).join('|');
  };

  const fetchMaterialStockRows = async () => {
    const clientId = await getClientId();
    const projectId = id as string;
    if (!clientId || !projectId) throw new Error('Missing project or client information');
    const REPORT_LIMIT = 5000;
    const qs = Object.entries({ projectId, clientId, page: 1, limit: REPORT_LIMIT, sortBy: 'createdAt', sortOrder: 'desc' })
      .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`).join('&');
    const [avRes, usedRes] = await Promise.all([apiClient.get(`/api/material?${qs}`), apiClient.get(`/api/material-usage?${qs}`)]);
    const avData = avRes.data as any;
    const usedData = usedRes.data as any;
    const avList = avData.MaterialAvailable || avData.materials || [];
    const usedList = usedData.MaterialUsed || usedData.materials || [];
    const grouped: { [key: string]: { name: string; unit: string; specs: Record<string, any>; currentlyAvailable: number; totalUsed: number; importedCost: number; purchasers: Set<string> } } = {};
    const getGroup = (n: string, u: string, s: any) => {
      const key = `${n}-${u}-${buildSpecsKey(s)}`;
      if (!grouped[key]) grouped[key] = { name: n, unit: u, specs: s || {}, currentlyAvailable: 0, totalUsed: 0, importedCost: 0, purchasers: new Set() };
      return grouped[key];
    };
    const resolveCost = (m: any, qty: number) => m.totalCost !== undefined && m.totalCost !== null ? Number(m.totalCost) : Number(m.perUnitCost ?? m.cost ?? 0) * qty;
    avList.forEach((m: any) => { const qty = Number(m.qnt || 0); const g = getGroup(m.name, m.unit, m.specs); g.currentlyAvailable += qty; g.importedCost += resolveCost(m, qty); });
    usedList.forEach((m: any) => { const qty = Number(m.qnt || 0); const g = getGroup(m.name, m.unit, m.specs); g.totalUsed += qty; g.importedCost += resolveCost(m, qty); });
    try {
      const { domain } = await import('@/lib/domain');
      const { getAuthHeaders } = await import('@/utils/axiosConfig');
      const actRes = await fetch(`${domain}/api/materialActivity?projectId=${projectId}&activity=imported&clientId=${clientId}&limit=5000`, { method: 'GET', headers: { ...getAuthHeaders() } });
      if (actRes.ok) {
        const actData = await actRes.json();
        const activities = actData.data?.activities || actData.activities || [];
        activities.forEach((act: any) => {
          const userName = act.user?.fullName;
          if (!userName) return;
          (act.materials || []).forEach((m: any) => { const key = `${m.name}-${m.unit}-${buildSpecsKey(m.specs)}`; if (grouped[key]) grouped[key].purchasers.add(userName); });
        });
      }
    } catch { /* non-fatal */ }
    return Object.values(grouped).map(g => {
      const totalImported = g.currentlyAvailable + g.totalUsed;
      return { name: g.name, specs: g.specs, unit: g.unit, totalImported, totalUsed: g.totalUsed, currentlyAvailable: g.currentlyAvailable, perUnitCost: totalImported > 0 ? g.importedCost / totalImported : 0, totalCost: g.importedCost, vendors: Array.from(g.purchasers) };
    });
  };

  const handleGenerateStockReport = async () => {
    if (generatingStockReport) return;
    setGeneratingStockReport(true);
    try {
      const rows = await fetchMaterialStockRows();
      if (rows.length === 0) { toast.error('No materials found to generate a stock report'); return; }
      let userName = 'Admin';
      try {
        const userDetailsString = await AsyncStorage.getItem('user');
        if (userDetailsString) {
          const ud = JSON.parse(userDetailsString);
          userName = ud.firstName && ud.lastName ? `${ud.firstName} ${ud.lastName}` : ud.firstName || ud.name || ud.username || 'Admin';
        }
      } catch { }
      const pdfGen = new PDFReportGenerator({}, { name: userName });
      await pdfGen.generateMaterialStockReport(rows, (name as string) || 'Project');
    } catch (error: any) {
      toast.error(error?.message || 'Failed to generate stock report. Please try again.');
    } finally {
      setGeneratingStockReport(false);
    }
  };

  const toggleProjectCompletion = async () => {
    if (isUpdatingProjectCompletion) return;
    if (!id || !isValidMongoId(id as string)) { toast.error('Invalid project ID.'); return; }
    setIsUpdatingProjectCompletion(true);
    try {
      const response = await apiClient.patch(`/api/completion`, { updateType: 'project', id }, { headers: { 'Content-Type': 'application/json' }, timeout: 10000 });
      const rd = response.data as { success?: boolean; data?: { isCompleted?: boolean }; message?: string };
      if (rd.success) {
        const newStatus = rd.data?.isCompleted;
        setProjectCompleted(typeof newStatus === 'boolean' ? newStatus : !projectCompleted);
        toast.success(rd.message || `Project ${newStatus ? 'completed' : 'reopened'} successfully`);
      } else throw new Error(rd.message || 'Failed to update project completion');
    } catch (error: any) {
      const msg = error?.response?.data?.message || error?.message || 'Unknown error';
      toast.error(`Failed to update project completion: ${msg}`);
    } finally {
      setIsUpdatingProjectCompletion(false);
    }
  };

  const fetchProjectCompletionStatus = async () => {
    if (!id || !isValidMongoId(id as string)) { setProjectCompleted(false); return; }
    try {
      const response = await apiClient.get(`${domain}/api/completion?updateType=project&id=${id}`, { timeout: 10000 });
      const rd = response.data as { success?: boolean; data?: { isCompleted?: boolean } };
      setProjectCompleted(rd.success && rd.data ? Boolean(rd.data.isCompleted) : false);
    } catch { setProjectCompleted(false); }
  };

  const completedCount = Object.values(sectionCompletions).filter(Boolean).length;
  const totalCount = sections.length;
  const progressPct = totalCount > 0 ? (completedCount / totalCount) * 100 : 0;

  // ── Header / summary values ─────────────────────────────────────────────────
  const insetTop = insets.top;
  const heroH = heroHeight(!!coverImage, windowWidth, insetTop);
  const solidAt = heroH - HERO_OVERLAP - insetTop - TOP_BAR_HEIGHT;
  const heroStatus: HeroStatus = projectCompleted ? 'completed' : projectInfo?.projectType === 'upcoming' ? 'upcoming' : 'ongoing';
  const budget = projectInfo?.budget ?? 0;
  const spent = projectInfo?.spent ?? 0;
  const usedPct = budget > 0 ? (spent / budget) * 100 : 0;
  const usedTone = usedPct > 90 ? Colors.errorText : usedPct > 70 ? Colors.warningText : Colors.successText;
  const inr = (v: number) => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 }).format(v);
  const showSummary = totalCount > 0 || budget > 0;
  const heroPhotos: string[] = projectInfo?.images.length ? projectInfo.images : (paramCover ? [paramCover] : []);
  // Header positions with the hidden pull zone taken out: < 0 while pulling down
  const pageY = scrollY.interpolate({ inputRange: [0, PULL_ZONE], outputRange: [-PULL_ZONE, 0], extrapolate: 'extend' });
  const pageScroll = pageY.interpolate({ inputRange: [0, 1], outputRange: [0, 1], extrapolateLeft: 'clamp', extrapolateRight: 'extend' });
  const pullDistance = pageY.interpolate({ inputRange: [-PULL_ZONE, 0], outputRange: [PULL_ZONE, 0], extrapolate: 'clamp' });

  const settle = () => scrollRef.current?.scrollTo({ y: PULL_ZONE, animated: true });

  // Stretch the photo all the way, then fade the viewer in over it
  const openPhotos = (at: number) => {
    if (openingRef.current) return;
    openingRef.current = true;
    setPhotoIndex(at);
    scrollRef.current?.scrollTo({ y: 0, animated: true });
    setTimeout(() => {
      setPhotoViewerOpen(true);
      // Put the page back behind the viewer once it has faded in
      setTimeout(() => {
        scrollRef.current?.scrollTo({ y: PULL_ZONE, animated: false });
        openingRef.current = false;
      }, 350);
    }, 260);
  };

  const onScroll = Animated.event([{ nativeEvent: { contentOffset: { y: scrollY } } }], {
    useNativeDriver: true,
    listener: (e: any) => {
      const y = e.nativeEvent.contentOffset.y - PULL_ZONE;
      const solid = y > solidAt - 21;
      if (solid !== barSolid) setBarSolid(solid);
      const armed = heroPhotos.length > 0 && -y >= PULL_TO_VIEW && !openingRef.current;
      if (armed !== pullArmedRef.current) {
        pullArmedRef.current = armed;
        setPullArmed(armed);
        if (armed && Platform.OS !== 'web') Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
      }
    },
  });

  // Finger lifted: open the photos if pulled far enough, else settle back
  const onScrollEndDrag = (e: any) => {
    const y = e.nativeEvent.contentOffset.y;
    if (y >= PULL_ZONE - 1 || openingRef.current) return;
    if (pullArmedRef.current) openPhotos(photoIndex);
    else settle();
  };
  // A fling that drifted into the pull zone settles back too
  const onMomentumScrollEnd = (e: any) => {
    if (!openingRef.current && e.nativeEvent.contentOffset.y < PULL_ZONE - 1) settle();
  };

  // ── Render ───────────────────────────────────────────────────────────────────
  return (
    <View style={styles.root}>
      <StatusBar barStyle={barSolid && scheme !== 'dark' ? 'dark-content' : 'light-content'} />

      {/* ── Section List, under a full-bleed project header ───────────────────── */}
      <Animated.ScrollView
        ref={scrollRef}
        style={[styles.scrollView, !positioned && { opacity: 0 }]}
        contentContainerStyle={styles.scrollContentHero}
        showsVerticalScrollIndicator={false}
        onScroll={onScroll}
        onScrollEndDrag={onScrollEndDrag}
        onMomentumScrollEnd={onMomentumScrollEnd}
        scrollEventThrottle={16}
        // Start scrolled past the hidden pull zone
        contentOffset={{ x: 0, y: PULL_ZONE }}
        onContentSizeChange={() => {
          if (positioned) return;
          scrollRef.current?.scrollTo({ y: PULL_ZONE, animated: false });
          requestAnimationFrame(() => setPositioned(true));
        }}
        overScrollMode="never"
      >
        {/* Hidden pull zone: the stretched header photo fills it while pulling */}
        <View style={{ height: PULL_ZONE }} />
        <ProjectHero
          title={(isRowHouseMode ? rowHouseName : name) as string || 'Project'}
          eyebrow={isRowHouseMode ? `Row house · ${name ?? ''}` : undefined}
          address={projectAddress}
          status={isRowHouseMode ? undefined : heroStatus}
          photos={heroPhotos}
          scrollY={pageScroll}
          insetTop={insetTop}
          onPressPhoto={heroPhotos.length ? openPhotos : undefined}
          onIndexChange={setPhotoIndex}
          pull={pullDistance}
          pullArmed={pullArmed}
        />

        <View style={styles.body}>
        {/* Summary card overlapping the header: section progress and budget */}
        {showSummary ? (
          <View style={styles.summaryCard}>
            {totalCount > 0 && (
              <View>
                <View style={styles.progressLabelRow}>
                  <Text style={styles.summaryTitle}>{isRowHouseMode ? 'Buildings' : 'Sections'} progress</Text>
                  <Text style={styles.progressPct}>{Math.round(progressPct)}%</Text>
                </View>
                <View style={styles.progressTrack}>
                  <View style={[styles.progressFill, { width: `${progressPct}%` }]} />
                </View>
                <Text style={styles.progressLabel}>{completedCount} of {totalCount} completed</Text>
              </View>
            )}
            {budget > 0 && !isRowHouseMode && (
              <View style={[styles.summaryStats, totalCount > 0 && styles.summaryStatsDivided]}>
                <View style={styles.summaryStat}>
                  <Text style={styles.summaryStatLabel}>Spent</Text>
                  <Text style={styles.summaryStatValue} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>{inr(spent)}</Text>
                </View>
                <View style={styles.summaryStatDivider} />
                <View style={styles.summaryStat}>
                  <Text style={styles.summaryStatLabel}>Budget</Text>
                  <Text style={styles.summaryStatValue} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>{inr(budget)}</Text>
                </View>
                <View style={styles.summaryStatDivider} />
                <View style={styles.summaryStat}>
                  <Text style={styles.summaryStatLabel}>Used</Text>
                  <Text style={[styles.summaryStatValue, { color: usedTone }]} numberOfLines={1}>{usedPct.toFixed(1)}%</Text>
                </View>
              </View>
            )}
          </View>
        ) : (
          <View style={{ height: HERO_OVERLAP }} />
        )}

        {/* Section list heading + project-wide material stock (shared by all sections) */}
        <View style={stockStyles.listHeading}>
          <Text style={stockStyles.listHeadingTitle} accessibilityRole="header">{isRowHouseMode ? 'Buildings' : 'Sections'}</Text>
          {hasPermission('addMaterial') && (
            <TouchableOpacity style={stockStyles.stockBtn} activeOpacity={0.85} onPress={goToProjectStock} accessibilityRole="button">
              <Ionicons name="cube-outline" size={18} color={Colors.onPrimary} />
              <Text style={stockStyles.stockBtnText}>Add / View Material</Text>
            </TouchableOpacity>
          )}
        </View>

        {sections && sections.length > 0 ? (
          sections.map((section, index) => {
            const sectionId = section.sectionId || section._id;
            const isCompleted = sectionCompletions[sectionId] || false;
            const isLoadingCompletion = isLoadingSectionCompletions && !Object.prototype.hasOwnProperty.call(sectionCompletions, sectionId);
            const sectionKey = sectionId || String(index);
            const isExpanded = expandedSectionId === sectionKey;

            // Row houses use the SAME accordion structure as buildings, but their
            // activity options ask which building to apply to, plus a "Buildings" button.
            const rowHouse = isRowHouseSection(section.type);

            return (
              <SectionAccordionItem
                key={section._id || index}
                section={section}
                index={index}
                isExpanded={isExpanded}
                isCompleted={isCompleted}
                isLoadingCompletion={isLoadingCompletion}
                options={rowHouse ? getRowHouseOptions(section) : getSectionOptions(section)}
                onToggle={() => toggleSection(sectionKey)}
                onViewBuildings={rowHouse ? () => openRowHouse(section) : undefined}
              />
            );
          })
        ) : (
          /* Empty state */
          <View style={styles.emptyState}>
            <View style={styles.emptyIconWrap}>
              <Ionicons name="folder-open" size={48} color={Colors.primaryText} />
            </View>
            <Text style={styles.emptyTitle}>{isRowHouseMode ? 'No Buildings Yet' : 'No Sections Yet'}</Text>
            <Text style={styles.emptySubtitle}>
              {isRowHouseMode
                ? 'Add a building to start tracking materials, contractors, equipment and costs inside this row house.'
                : "Add your first section to start organizing this project's materials and work areas."}
            </Text>
            <TouchableOpacity style={styles.emptyAddBtn} onPress={() => setShowAddModal(true)} activeOpacity={0.85}>
              <View style={styles.emptyAddBtnInner}>
                <Ionicons name="add-circle" size={20} color={Colors.onPrimary} />
                <Text style={styles.emptyAddBtnText}>{isRowHouseMode ? 'Add First Building' : 'Add First Section'}</Text>
              </View>
            </TouchableOpacity>
          </View>
        )}

        {/* Keeps the last section clear of the floating Add button and the home indicator */}
        <View style={{ height: insets.bottom + 16 + 55 + 26 }} />
        </View>
      </Animated.ScrollView>

      {/* Back / add buttons over the header; a solid title bar fades in on scroll */}
      <ProjectTopBar
        title={(isRowHouseMode ? rowHouseName : name) as string || 'Project'}
        scrollY={pageScroll}
        solidAt={solidAt}
        insetTop={insetTop}
        onBack={() => router.back()}
      />

      {/* Floating Add button */}
      <TouchableOpacity
        style={[styles.fab, { bottom: insets.bottom + 16 }]}
        activeOpacity={0.85}
        onPress={() => setShowAddModal(true)}
        accessibilityRole="button"
        accessibilityLabel={isRowHouseMode ? 'Add building' : 'Add section'}
      >
        <Ionicons name="add" size={30} color={Colors.textInverse} />
      </TouchableOpacity>

      {heroPhotos.length > 0 && (
        <PhotoViewer
          visible={photoViewerOpen}
          images={heroPhotos}
          initialIndex={photoIndex}
          onClose={() => setPhotoViewerOpen(false)}
          title="Photos"
        />
      )}

      {/* Animated report generation overlay */}
      <ReportGeneratingOverlay visible={reportGenerating} label={reportGeneratingLabel} />

      {/* ── Centered popup: Material / Cost Report sub-options ───────────────── */}
      <Modal
        visible={optionPopup !== null}
        animationType="fade"
        transparent
        onRequestClose={() => setOptionPopup(null)}
      >
        <TouchableOpacity
          style={popupStyles.backdrop}
          activeOpacity={1}
          onPress={() => setOptionPopup(null)}
        >
          <TouchableOpacity activeOpacity={1} style={[popupStyles.card, { paddingBottom: Math.max(insets.bottom, 12) + 8 }]} onPress={() => { }}>
            <View style={popupStyles.grabber} />
            {optionPopup && (() => {
              const isMat = optionPopup.type === 'material';
              const cfg = OPTION_CONFIG[isMat ? 'material' : 'report'];
              const items = isMat ? getFilteredMaterialSubOptions() : REPORT_SUB_OPTIONS;
              const onSelect = isMat
                ? (key: string) => handleMaterialSubOption(key, optionPopup.section)
                : (key: string) => handleReportOption(key, optionPopup.section);
              return (
                <>
                  <View style={popupStyles.header}>
                    <View style={[popupStyles.headerIcon, { backgroundColor: cfg.bg }]}>
                      <Ionicons name={cfg.icon as any} size={20} color={cfg.color} />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={popupStyles.title}>{cfg.label}</Text>
                      <Text style={popupStyles.subtitle} numberOfLines={1}>{optionPopup.section.name}</Text>
                    </View>
                    <TouchableOpacity style={popupStyles.closeBtn} onPress={() => setOptionPopup(null)} hitSlop={6} accessibilityRole="button" accessibilityLabel="Close">
                      <Ionicons name="close" size={20} color={Colors.textSecondary} />
                    </TouchableOpacity>
                  </View>

                  {items.map((sub, i) => (
                    <View key={sub.key}>
                      {i > 0 && <View style={popupStyles.sep} />}
                      <TouchableOpacity
                        style={popupStyles.item}
                        activeOpacity={0.75}
                        onPress={() => onSelect(sub.key)}
                      >
                        <View style={[popupStyles.itemIcon, { backgroundColor: sub.bg }]}>
                          <Ionicons name={sub.icon as any} size={18} color={sub.color} />
                        </View>
                        <View style={{ flex: 1 }}>
                          <Text style={popupStyles.itemLabel}>{sub.label}</Text>
                          <Text style={popupStyles.itemDesc}>{sub.desc}</Text>
                        </View>
                        <Ionicons name="chevron-forward" size={16} color={Colors.textTertiary} />
                      </TouchableOpacity>
                    </View>
                  ))}
                </>
              );
            })()}
          </TouchableOpacity>
        </TouchableOpacity>
      </Modal>

      {/* Contractor Picker Modal — checkbox multi-select */}
      <Modal
        visible={showContractorPicker}
        animationType="slide"
        transparent
        onRequestClose={() => { setShowContractorPicker(false); setSelectedForReport(new Set()); }}
      >
        <View style={pickerStyles.overlay}>
          <View style={pickerStyles.sheet}>
            <View style={pickerStyles.handle} />
            <View style={pickerStyles.header}>
              <View>
                <Text style={pickerStyles.title}>Select Contractors</Text>
                <Text style={pickerStyles.subtitle}>
                  {selectedForReport.size === 0 ? 'Tap to select' : `${selectedForReport.size} selected`}
                </Text>
              </View>
              <TouchableOpacity style={pickerStyles.closeBtn} onPress={() => { setShowContractorPicker(false); setSelectedForReport(new Set()); }}>
                <Ionicons name="close" size={22} color={Colors.textSecondary} />
              </TouchableOpacity>
            </View>

            <TouchableOpacity style={pickerStyles.selectAllRow} activeOpacity={0.7} onPress={toggleSelectAll}>
              <View style={[pickerStyles.checkbox, allPickerSelected && pickerStyles.checkboxChecked]}>
                {allPickerSelected && <Ionicons name="checkmark" size={14} color={Colors.onPrimary} />}
              </View>
              <Text style={pickerStyles.selectAllText}>Select All ({contractorList.length})</Text>
            </TouchableOpacity>

            <View style={pickerStyles.dividerLine} />

            <ScrollView showsVerticalScrollIndicator={false} style={{ maxHeight: 420 }}>
              {contractorList.map((c: any) => {
                const staffName = getContractorDisplayName(c);
                const contractName = c.contractType || 'Contract';
                const checked = selectedForReport.has(c._id);
                const done = c.status === 'completed';
                const outstanding = Math.max(0, (c.usedAmount || 0) - (c.totalPaid || 0));
                return (
                  <TouchableOpacity
                    key={c._id}
                    style={[pickerStyles.contractorRow, checked && pickerStyles.contractorRowSelected]}
                    activeOpacity={0.75}
                    onPress={() => toggleContractorSelection(c._id)}
                  >
                    <View style={[pickerStyles.checkbox, checked && pickerStyles.checkboxChecked]}>
                      {checked && <Ionicons name="checkmark" size={14} color={Colors.onPrimary} />}
                    </View>
                    <View style={pickerStyles.avatar}>
                      <Text style={pickerStyles.avatarText}>{contractName.charAt(0).toUpperCase()}</Text>
                    </View>
                    <View style={pickerStyles.cardText}>
                      <View style={pickerStyles.nameRow}>
                        <Text style={pickerStyles.contractorName} numberOfLines={1}>{contractName}</Text>
                        <View style={[pickerStyles.statusPill, done ? pickerStyles.statusDone : pickerStyles.statusActive]}>
                          <Text style={[pickerStyles.statusPillText, done ? pickerStyles.statusDoneText : pickerStyles.statusActiveText]}>
                            {done ? 'DONE' : 'ACTIVE'}
                          </Text>
                        </View>
                      </View>
                      <Text style={pickerStyles.contractorMeta}>
                        {staffName} · {fmtCurrency(c.totalAmount || 0)} budget
                        {outstanding > 0 ? ` · ${fmtCurrency(outstanding)} due` : ' · Settled'}
                      </Text>
                    </View>
                  </TouchableOpacity>
                );
              })}
              <View style={{ height: 16 }} />
            </ScrollView>

            <View style={pickerStyles.footer}>
              <TouchableOpacity
                style={[pickerStyles.generateBtn, selectedForReport.size === 0 && pickerStyles.generateBtnDisabled]}
                activeOpacity={0.85}
                disabled={selectedForReport.size === 0}
                onPress={generateReportDirectly}
              >
                <Ionicons name="document-text" size={18} color={Colors.onPrimary} />
                <Text style={pickerStyles.generateBtnText}>
                  Generate PDF{selectedForReport.size > 0 ? ` (${selectedForReport.size})` : ''}
                </Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* Report generating overlay */}
      {isGeneratingReport && (
        <View style={pickerStyles.generatingOverlay}>
          <View style={pickerStyles.generatingCard}>
            <Ionicons name="document-text" size={40} color={Colors.primaryText} />
            <Text style={pickerStyles.generatingTitle}>Generating PDF...</Text>
            <Text style={pickerStyles.generatingSubtitle}>Fetching work logs & building report</Text>
          </View>
        </View>
      )}

      {/* ── Add Section Modal ─────────────────────────────────────────────────── */}
      <Modal visible={showAddModal} animationType="slide" transparent onRequestClose={() => setShowAddModal(false)}>
        <View style={styles.modalOverlay}>
          <View style={styles.modalSheet}>
            {/* Modal handle */}
            <View style={styles.modalHandle} />

            {/* Modal header */}
            <View style={styles.modalHeader}>
              <View>
                <Text style={styles.modalTitle}>{isRowHouseMode ? 'Add Building' : 'Add New Section'}</Text>
                <Text style={styles.modalSubtitle}>
                  {isRowHouseMode ? `Add a building to ${rowHouseName}` : 'Organize your project into sections'}
                </Text>
              </View>
              <TouchableOpacity onPress={closeAddModal} style={styles.modalCloseBtn} hitSlop={6} accessibilityRole="button" accessibilityLabel="Close">
                <Ionicons name="close" size={22} color={Colors.textSecondary} />
              </TouchableOpacity>
            </View>

            {/* Name input */}
            <View style={styles.modalInputGroup}>
              <Text style={styles.modalInputLabel}>
                {isRowHouseMode ? 'Building Name' : 'Section Name'} <Text style={{ color: Colors.errorText }}>*</Text>
              </Text>
              <View style={styles.modalInputWrap}>
                <Ionicons name="bookmark-outline" size={18} color={Colors.primaryText} style={{ marginRight: 10 }} />
                <TextInput
                  style={styles.modalInput}
                  placeholder={isRowHouseMode ? 'e.g., Building 5, Block C' : 'e.g., Tower A, Building 1, Wing B'}
                  placeholderTextColor={Colors.textTertiary}
                  value={newSectionName}
                  onChangeText={setNewSectionName}
                  autoFocus
                />
              </View>
            </View>

            {/* Type selector — hidden in row house mode (always adds a building) */}
            {!isRowHouseMode && (
              <View style={styles.modalInputGroup}>
                <Text style={styles.modalInputLabel}>Section Type</Text>
                <View style={styles.typeRow}>
                  {[
                    { key: 'building', label: 'Building', icon: 'business' },
                    { key: 'rowhouse', label: 'Row House', icon: 'home' },
                    { key: 'other', label: 'Other', icon: 'grid' },
                  ].map(t => (
                    <TouchableOpacity
                      key={t.key}
                      style={[styles.typeChip, newSectionType === t.key && styles.typeChipActive]}
                      onPress={() => setNewSectionType(t.key)}
                      activeOpacity={0.8}
                    >
                      <Ionicons name={t.icon as any} size={18} color={newSectionType === t.key ? Colors.primaryText : Colors.textSecondary} />
                      <Text style={[styles.typeChipText, newSectionType === t.key && styles.typeChipTextActive]}>
                        {t.label}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </View>
              </View>
            )}

            {/* Building count — only when creating a Row House */}
            {!isRowHouseMode && newSectionType === 'rowhouse' && (
              <View style={styles.modalInputGroup}>
                <Text style={styles.modalInputLabel}>Number of Buildings <Text style={{ color: Colors.errorText }}>*</Text></Text>
                <View style={styles.modalInputWrap}>
                  <Ionicons name="business-outline" size={18} color={Colors.successText} style={{ marginRight: 10 }} />
                  <TextInput
                    style={styles.modalInput}
                    placeholder="e.g., 4"
                    placeholderTextColor={Colors.textTertiary}
                    value={newBuildingCount}
                    onChangeText={setNewBuildingCount}
                    keyboardType="numeric"
                  />
                </View>
                <Text style={styles.rowHouseHint}>
                  Building 1…N are created inside this row house. Each tracks its own materials, contractors, equipment & costs.
                </Text>
              </View>
            )}

            {/* Actions */}
            <View style={styles.modalActions}>
              <TouchableOpacity style={styles.modalCancelBtn} onPress={closeAddModal} disabled={isAdding}>
                <Text style={styles.modalCancelText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity style={[styles.modalAddBtn, isAdding && { opacity: 0.6 }]} onPress={handleAddSection} disabled={isAdding}>
                <View style={styles.modalAddBtnInner}>
                  {isAdding
                    ? <ActivityIndicator size="small" color={Colors.onPrimary} />
                    : <><Ionicons name="add-circle" size={18} color={Colors.onPrimary} /><Text style={styles.modalAddText}>{isRowHouseMode ? 'Add Building' : 'Add Section'}</Text></>}
                </View>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>

      {/* ── Row house building picker ─────────────────────────────────────────── */}
      <Modal
        visible={rhPicker !== null}
        animationType="fade"
        transparent
        onRequestClose={() => setRhPicker(null)}
      >
        <TouchableOpacity style={popupStyles.backdrop} activeOpacity={1} onPress={() => setRhPicker(null)}>
          <TouchableOpacity activeOpacity={1} style={popupStyles.card} onPress={() => { }}>
            <View style={popupStyles.header}>
              <View style={[popupStyles.headerIcon, { backgroundColor: Colors.successLight }]}>
                <Ionicons name="home" size={20} color={Colors.successText} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={popupStyles.title}>Select a Building</Text>
                <Text style={popupStyles.subtitle} numberOfLines={1}>
                  {rhPicker ? `${ROW_HOUSE_OPTION_LABEL[rhPicker.optionKey] || 'Activity'} · ${rhPicker.rowHouse.name}` : ''}
                </Text>
              </View>
              <TouchableOpacity style={popupStyles.closeBtn} onPress={() => setRhPicker(null)}>
                <Ionicons name="close" size={20} color={Colors.textSecondary} />
              </TouchableOpacity>
            </View>

            {rhBuildingsLoading ? (
              <View style={{ paddingVertical: 26, alignItems: 'center' }}>
                <ActivityIndicator size="small" color={Colors.successText} />
                <Text style={{ marginTop: 10, fontSize: 13, color: Colors.textSecondary }}>Loading buildings…</Text>
              </View>
            ) : rhBuildings.length === 0 ? (
              <View style={{ paddingVertical: 26, alignItems: 'center', paddingHorizontal: 12 }}>
                <Ionicons name="business-outline" size={30} color={Colors.textTertiary} />
                <Text style={{ marginTop: 10, fontSize: 14, fontWeight: '700', color: Colors.textPrimary }}>No buildings yet</Text>
                <Text style={{ marginTop: 4, fontSize: 13, color: Colors.textTertiary, textAlign: 'center' }}>
                  Add buildings to this row house first.
                </Text>
                <TouchableOpacity
                  style={rhPickerStyles.addBtn}
                  activeOpacity={0.85}
                  onPress={() => { const rh = rhPicker?.rowHouse; setRhPicker(null); if (rh) openRowHouse(rh); }}
                >
                  <Ionicons name="add" size={16} color={Colors.onPrimary} />
                  <Text style={rhPickerStyles.addBtnText}>View Buildings</Text>
                </TouchableOpacity>
              </View>
            ) : (
              <ScrollView style={{ maxHeight: 340 }} showsVerticalScrollIndicator={false}>
                {rhBuildings.map((b, i) => (
                  <View key={b._id || i}>
                    {i > 0 && <View style={popupStyles.sep} />}
                    <TouchableOpacity style={popupStyles.item} activeOpacity={0.75} onPress={() => handlePickBuilding(b)}>
                      <View style={[popupStyles.itemIcon, { backgroundColor: Colors.primaryLight }]}>
                        <Ionicons name="business" size={18} color={Colors.primaryText} />
                      </View>
                      <View style={{ flex: 1 }}>
                        <Text style={popupStyles.itemLabel}>{b.name}</Text>
                        <Text style={popupStyles.itemDesc}>Tap to continue</Text>
                      </View>
                      <Ionicons name="chevron-forward" size={15} color={Colors.textTertiary} />
                    </TouchableOpacity>
                  </View>
                ))}
              </ScrollView>
            )}
          </TouchableOpacity>
        </TouchableOpacity>
      </Modal>
    </View>
  );
};

const rhPickerStyles = themed(() => (StyleSheet.create({
  addBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: Colors.success,
    paddingVertical: 10,
    paddingHorizontal: 16,
    borderRadius: 12,
    marginTop: 16,
  },
  addBtnText: { color: Colors.onPrimary, fontSize: 14, fontWeight: '700' },
})));

// ─── Styles ────────────────────────────────────────────────────────────────────
const styles = themed(() => (StyleSheet.create({
  root: { flex: 1, backgroundColor: Colors.background },

  // Header
  header: { backgroundColor: Colors.surface, paddingBottom: 16, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: Colors.border },
  headerInner: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingTop: 8, gap: 12 },
  backBtn: { width: 44, height: 44, borderRadius: 22, backgroundColor: Colors.fill, justifyContent: 'center', alignItems: 'center' },
  headerCenter: { flex: 1 },
  headerAddBtn: { width: 44, height: 44, borderRadius: 22, backgroundColor: Colors.primary, justifyContent: 'center', alignItems: 'center' },
  headerProjectName: { fontSize: 19, fontWeight: '700', color: Colors.textPrimary, letterSpacing: -0.4 },
  headerSubtitle: { fontSize: 13, color: Colors.textSecondary, marginTop: 1, fontWeight: '500' },
  reportBtn: { width: 40, height: 40, borderRadius: 13, backgroundColor: Colors.primaryLight, borderWidth: 1, borderColor: Colors.primaryBorder, justifyContent: 'center', alignItems: 'center' },

  // Progress
  progressBlock: { paddingHorizontal: 16, marginTop: 16 },
  progressLabelRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: 10 },
  progressLabel: { fontSize: 13, color: Colors.textSecondary, fontWeight: '500', marginTop: 6 },
  progressPct: { fontSize: 13, fontWeight: '700', color: Colors.primaryText, fontVariant: ['tabular-nums'] },
  progressTrack: { height: 6, backgroundColor: Colors.fill, borderRadius: 3, overflow: 'hidden' },
  progressFill: { height: '100%', borderRadius: 3, backgroundColor: Colors.primary },

  // Summary card that overlaps the bottom of the hero (golden-ratio steps: 10 · 16 · 26, radius 21)
  body: { paddingHorizontal: 16 },
  summaryCard: {
    marginTop: -HERO_OVERLAP,
    marginBottom: 26,
    padding: 16,
    borderRadius: 21,
    backgroundColor: Colors.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: Colors.borderLight,
    shadowColor: '#0F172A',
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.08,
    shadowRadius: 26,
    elevation: 6,
  },
  summaryTitle: { fontSize: 15, fontWeight: '700', color: Colors.textPrimary },
  summaryStats: { flexDirection: 'row' },
  summaryStatsDivided: { marginTop: 16, paddingTop: 16, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: Colors.border },
  summaryStat: { flex: 1, gap: 3, paddingRight: 6 },
  summaryStatDivider: { width: StyleSheet.hairlineWidth, backgroundColor: Colors.border, marginRight: 16 },
  summaryStatLabel: { fontSize: 13, fontWeight: '500', color: Colors.textSecondary },
  summaryStatValue: { fontSize: 17, lineHeight: 22, fontWeight: '700', color: Colors.textPrimary, fontVariant: ['tabular-nums'] },
  scrollContentHero: { paddingBottom: 0 },

  // Scroll
  scrollView: { flex: 1 },
  scrollContent: { padding: 16, paddingTop: 22 },

  // Section card
  sectionCard: {
    backgroundColor: Colors.surface,
    borderRadius: 20,
    marginBottom: 12,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: Colors.border,
    shadowColor: '#0F172A',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.05,
    shadowRadius: 16,
    elevation: 2,
    flexDirection: 'column',
  },
  sectionCardExpanded: {
    borderColor: Colors.primaryBorder,
  },

  // Row house container card (navigates into its buildings)
  rowHouseCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 16,
    backgroundColor: Colors.surface,
    borderRadius: 18,
    marginBottom: 16,
    padding: 16,
    borderWidth: 1,
    borderColor: Colors.successBorder,
    shadowColor: '#1E293B',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.06,
    shadowRadius: 14,
    elevation: 3,
  },
  rowHouseIconWrap: { width: 44, height: 44, borderRadius: 14, backgroundColor: Colors.successLight, justifyContent: 'center', alignItems: 'center' },
  rowHousePill: { flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 6 },
  rowHousePillText: { fontSize: 12, fontWeight: '600', color: Colors.successText },
  rowHouseChevron: { width: 32, height: 32, borderRadius: 11, backgroundColor: Colors.successLight, justifyContent: 'center', alignItems: 'center' },
  rowHouseHint: { fontSize: 12, color: Colors.textSecondary, lineHeight: 17, marginTop: 8 },
  sectionHeaderRow: { flexDirection: 'row', alignItems: 'center', paddingVertical: 16, paddingLeft: 16, paddingRight: 12, gap: 16, minHeight: 76 },
  indexBadge: { width: 30, height: 30, borderRadius: 10, justifyContent: 'center', alignItems: 'center' },
  indexBadgeText: { fontSize: 12, fontWeight: '700' },
  sectionIconWrap: { width: 44, height: 44, borderRadius: 14, justifyContent: 'center', alignItems: 'center' },
  sectionInfo: { flex: 1 },
  sectionName: { fontSize: 17, fontWeight: '700', color: Colors.textPrimary, letterSpacing: -0.3 },
  sectionMeta: { flexDirection: 'row', marginTop: 6, gap: 6 },
  statusPill: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 9, paddingVertical: 4, borderRadius: 99 },
  statusDot: { width: 6, height: 6, borderRadius: 3 },
  statusPillText: { fontSize: 12, fontWeight: '600' },
  chevronWrap: { width: 32, height: 32, alignItems: 'center', justifyContent: 'center' },
  viewBuildingsBtn: { flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: Colors.successLight, borderWidth: 1, borderColor: Colors.successBorder, paddingHorizontal: 10, paddingVertical: 6, borderRadius: 10, marginRight: 8 },
  viewBuildingsBtnText: { fontSize: 12, fontWeight: '700', color: Colors.successText },

  // Options
  optionsContainer: { paddingHorizontal: 12, paddingBottom: 12 },
  optionsGroup: { backgroundColor: Colors.background, borderRadius: 14, overflow: 'hidden' },
  optionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 54,
    paddingHorizontal: 12,
  },
  optionDivider: { height: StyleSheet.hairlineWidth, backgroundColor: Colors.border, marginLeft: 58 },
  optionChipIcon: { width: 34, height: 34, borderRadius: 10, justifyContent: 'center', alignItems: 'center' },
  optionChipLabel: { flex: 1, fontSize: 15, fontWeight: '600', color: Colors.textPrimary },

  // Empty state
  emptyState: { alignItems: 'center', justifyContent: 'center', paddingVertical: 60, paddingHorizontal: 26 },
  emptyIconWrap: { width: 100, height: 100, borderRadius: 28, justifyContent: 'center', alignItems: 'center', marginBottom: 20, backgroundColor: Colors.primaryLight, borderWidth: 1, borderColor: Colors.primaryBorder },
  emptyTitle: { fontSize: 19, fontWeight: '700', color: Colors.textPrimary, marginBottom: 8, letterSpacing: -0.3 },
  emptySubtitle: { fontSize: 14, color: Colors.textSecondary, textAlign: 'center', lineHeight: 22, maxWidth: '80%', marginBottom: 26 },
  emptyAddBtn: { borderRadius: 14, overflow: 'hidden' },
  emptyAddBtnInner: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 16, paddingHorizontal: 26, backgroundColor: Colors.primary },
  emptyAddBtnText: { fontSize: 15, fontWeight: '700', color: Colors.onPrimary, letterSpacing: 0.3 },

  // Completion button
  completionBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    marginTop: 8,
    paddingVertical: 16,
    borderRadius: 16,
    backgroundColor: Colors.surface,
    borderWidth: 1,
    borderColor: Colors.primaryBorder,
  },
  completionBtnDone: { borderColor: Colors.successBorder, backgroundColor: Colors.successLight },
  completionBtnText: { fontSize: 15, fontWeight: '700', color: Colors.primaryText },
  completionBtnTextDone: { color: Colors.successText },

  // Floating Add button: 55 (21 · φ²) navy circle, bottom right
  fab: {
    position: 'absolute',
    right: 16,
    width: 55,
    height: 55,
    borderRadius: 28,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: Colors.textPrimary,
    shadowColor: '#0F172A',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.28,
    shadowRadius: 13,
    elevation: 10,
  },

  // Modal
  modalOverlay: { flex: 1, backgroundColor: 'rgba(15,23,42,0.45)', justifyContent: 'flex-end' },
  modalSheet: { backgroundColor: Colors.surface, borderTopLeftRadius: 28, borderTopRightRadius: 28, paddingHorizontal: 26, paddingBottom: 36, paddingTop: 12 },
  modalHandle: { width: 40, height: 4, borderRadius: 2, backgroundColor: Colors.fillStrong, alignSelf: 'center', marginBottom: 20 },
  modalHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 26 },
  modalTitle: { fontSize: 19, fontWeight: '700', color: Colors.textPrimary, letterSpacing: -0.3 },
  modalSubtitle: { fontSize: 13, color: Colors.textSecondary, marginTop: 3 },
  modalCloseBtn: { width: 34, height: 34, borderRadius: 11, backgroundColor: Colors.fill, justifyContent: 'center', alignItems: 'center' },
  modalInputGroup: { marginBottom: 20 },
  modalInputLabel: { fontSize: 12, fontWeight: '700', color: Colors.textSecondary, marginBottom: 8, textTransform: 'uppercase', letterSpacing: 0.8 },
  modalInputWrap: { flexDirection: 'row', alignItems: 'center', backgroundColor: Colors.background, borderWidth: 1, borderColor: Colors.border, borderRadius: 14, paddingHorizontal: 16, paddingVertical: 4 },
  modalInput: { flex: 1, fontSize: 15, color: Colors.textPrimary, paddingVertical: 12 },
  typeRow: { flexDirection: 'row', gap: 10 },
  typeChip: {
    flex: 1,
    flexDirection: 'column',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 16,
    backgroundColor: Colors.background,
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: 14,
  },
  typeChipActive: { backgroundColor: Colors.primaryLight, borderColor: Colors.primary },
  typeChipText: { fontSize: 12, fontWeight: '600', color: Colors.textSecondary },
  typeChipTextActive: { color: Colors.primaryText },
  // Report sub-options
  reportOptionsGrid: { gap: 10, marginBottom: 8 },
  reportOptionCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 16,
    paddingVertical: 16,
    paddingHorizontal: 16,
    backgroundColor: Colors.background,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  reportOptionIcon: { width: 48, height: 48, borderRadius: 14, justifyContent: 'center', alignItems: 'center' },
  reportOptionText: { flex: 1 },
  reportOptionLabel: { fontSize: 14, fontWeight: '700', color: Colors.textPrimary, marginBottom: 2 },
  reportOptionDesc: { fontSize: 12, color: Colors.textSecondary, fontWeight: '500' },

  modalActions: { flexDirection: 'row', gap: 12, marginTop: 8 },
  modalCancelBtn: { flex: 1, paddingVertical: 15, backgroundColor: Colors.background, borderRadius: 14, alignItems: 'center', borderWidth: 1, borderColor: Colors.border },
  modalCancelText: { fontSize: 15, fontWeight: '700', color: Colors.textSecondary },
  modalAddBtn: { flex: 1.5, borderRadius: 14, overflow: 'hidden' },
  modalAddBtnInner: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingVertical: 15, backgroundColor: Colors.primary },
  modalAddText: { fontSize: 15, fontWeight: '700', color: Colors.onPrimary },
})));

// ─── Material sub-dropdown styles ─────────────────────────────────────────────
const popupStyles = themed(() => (StyleSheet.create({
  // Bottom sheet — sits in thumb reach, same pattern as the project card's action sheet
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(15,23,42,0.45)',
    justifyContent: 'flex-end',
  },
  card: {
    alignSelf: 'stretch',
    backgroundColor: Colors.surface,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingHorizontal: 20,
    paddingTop: 8,
  },
  grabber: {
    alignSelf: 'center',
    width: 36,
    height: 5,
    borderRadius: 3,
    backgroundColor: Colors.fillStrong,
    marginBottom: 16,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingBottom: 16,
    borderBottomWidth: 1,
    borderBottomColor: Colors.borderLight,
    marginBottom: 4,
  },
  headerIcon: {
    width: 42,
    height: 42,
    borderRadius: 13,
    justifyContent: 'center',
    alignItems: 'center',
  },
  title: { fontSize: 17, fontWeight: '700', color: Colors.textPrimary, letterSpacing: -0.2 },
  subtitle: { fontSize: 13, color: Colors.textSecondary, marginTop: 1, fontWeight: '500' },
  closeBtn: {
    width: 34,
    height: 34,
    borderRadius: 11,
    backgroundColor: Colors.fill,
    justifyContent: 'center',
    alignItems: 'center',
  },
  sep: {
    height: 1,
    backgroundColor: Colors.fill,
    marginHorizontal: 4,
  },
  item: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 60,
    paddingVertical: 10,
    paddingHorizontal: 4,
  },
  itemIcon: {
    width: 38,
    height: 38,
    borderRadius: 12,
    justifyContent: 'center',
    alignItems: 'center',
  },
  itemLabel: { fontSize: 15, fontWeight: '600', color: Colors.textPrimary },
  itemDesc: { fontSize: 13, color: Colors.textSecondary, marginTop: 2 },
})));

const stockStyles = themed(() => (StyleSheet.create({
  listHeading: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, marginBottom: 16 },
  listHeadingTitle: { fontSize: 22, fontWeight: '700', color: Colors.textPrimary, letterSpacing: -0.5 },
  stockBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 16, minHeight: 40, borderRadius: 20, backgroundColor: Colors.primary },
  stockBtnText: { fontSize: 14, fontWeight: '700', color: Colors.onPrimary },
})));

export default ProjectSections;

// ─── Report Overlay Styles ─────────────────────────────────────────────────────
const rStyles = themed(() => (StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(10,18,38,0.70)',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 26,
  },
  card: {
    backgroundColor: Colors.surface,
    borderRadius: 28,
    paddingVertical: 36,
    paddingHorizontal: 32,
    alignItems: 'center',
    width: '100%',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 24 },
    shadowOpacity: 0.18,
    shadowRadius: 48,
    elevation: 24,
  },
  iconRing: {
    width: 96,
    height: 96,
    borderRadius: 48,
    backgroundColor: Colors.primaryLight,
    borderWidth: 3,
    borderColor: Colors.primaryBorder,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 26,
    position: 'relative',
  },
  iconOrbitDot: {
    position: 'absolute',
    top: 6,
    right: 6,
    width: 14,
    height: 14,
    borderRadius: 7,
    backgroundColor: Colors.warning,
    borderWidth: 2,
    borderColor: Colors.surface,
  },
  title: {
    fontSize: 22,
    fontWeight: '700',
    color: Colors.textPrimary,
    letterSpacing: -0.4,
    marginBottom: 6,
  },
  subtitle: {
    fontSize: 13,
    color: Colors.textSecondary,
    fontWeight: '500',
    textAlign: 'center',
    marginBottom: 26,
    lineHeight: 19,
  },
  progressTrack: {
    width: '100%',
    height: 9,
    backgroundColor: Colors.primaryLight,
    borderRadius: 99,
    overflow: 'hidden',
    marginBottom: 16,
  },
  progressBase: {
    position: 'absolute',
    left: 0, top: 0, bottom: 0,
    width: '100%',
    backgroundColor: Colors.primaryBorder,
    borderRadius: 99,
  },
  shimmerLine: {
    position: 'absolute',
    top: 0, bottom: 0,
    width: 80,
    backgroundColor: 'rgba(255,255,255,0.75)',
    borderRadius: 99,
  },
  stageText: {
    fontSize: 13,
    color: Colors.textSecondary,
    fontWeight: '500',
    marginBottom: 20,
    letterSpacing: 0.1,
  },
  dotsRow: {
    flexDirection: 'row',
    gap: 7,
    alignItems: 'center',
  },
  dot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: Colors.fillStrong,
  },
  dotActive: {
    width: 26,
    backgroundColor: Colors.primary,
  },
})));

const pickerStyles = themed(() => (StyleSheet.create({
  overlay: { flex: 1, backgroundColor: 'rgba(10,18,38,0.55)', justifyContent: 'flex-end' },
  sheet: {
    backgroundColor: Colors.surface,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingHorizontal: 20,
    paddingBottom: 36,
    paddingTop: 12,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: -8 },
    shadowOpacity: 0.1,
    shadowRadius: 24,
    elevation: 20,
  },
  handle: { width: 40, height: 4, borderRadius: 2, backgroundColor: Colors.fillStrong, alignSelf: 'center', marginBottom: 16 },
  header: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', marginBottom: 16 },
  title: { fontSize: 19, fontWeight: '700', color: Colors.textPrimary, letterSpacing: -0.4 },
  subtitle: { fontSize: 13, color: Colors.textSecondary, fontWeight: '500', marginTop: 3 },
  closeBtn: { width: 34, height: 34, borderRadius: 11, backgroundColor: Colors.fill, alignItems: 'center', justifyContent: 'center' },
  selectAllRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12, paddingHorizontal: 4 },
  selectAllText: { fontSize: 14, fontWeight: '700', color: Colors.primaryText },
  dividerLine: { height: 1, backgroundColor: Colors.fillStrong, marginBottom: 8 },
  checkbox: { width: 22, height: 22, borderRadius: 6, borderWidth: 2, borderColor: Colors.border, alignItems: 'center', justifyContent: 'center', backgroundColor: Colors.surface },
  checkboxChecked: { backgroundColor: Colors.primary, borderColor: Colors.primary },
  contractorRow: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: Colors.background, borderWidth: 1, borderColor: Colors.border, borderRadius: 14, padding: 16, marginBottom: 8 },
  contractorRowSelected: { backgroundColor: Colors.primaryLight, borderColor: Colors.primaryBorder },
  cardText: { flex: 1 },
  avatar: { width: 40, height: 40, borderRadius: 20, backgroundColor: Colors.primaryLight, borderWidth: 1, borderColor: Colors.primaryBorder, alignItems: 'center', justifyContent: 'center' },
  avatarText: { fontSize: 16, fontWeight: '700', color: Colors.primaryText },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 3, flexWrap: 'wrap' },
  contractorName: { fontSize: 14, fontWeight: '700', color: Colors.textPrimary, flex: 1 },
  contractorMeta: { fontSize: 12, color: Colors.textSecondary, fontWeight: '500' },
  statusPill: { paddingHorizontal: 7, paddingVertical: 2, borderRadius: 6 },
  statusActive: { backgroundColor: Colors.successLight },
  statusDone: { backgroundColor: Colors.primaryLight },
  statusPillText: { fontSize: 11, fontWeight: '700', letterSpacing: 0.4 },
  statusActiveText: { color: Colors.successText },
  statusDoneText: { color: Colors.primaryText },
  footer: { paddingTop: 12, borderTopWidth: 1, borderColor: Colors.border },
  generateBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, backgroundColor: Colors.primary, borderRadius: 14, paddingVertical: 15 },
  generateBtnDisabled: { backgroundColor: Colors.fillStrong },
  generateBtnText: { fontSize: 15, fontWeight: '700', color: Colors.onPrimary, letterSpacing: 0.2 },
  generatingOverlay: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(10,18,38,0.6)', alignItems: 'center', justifyContent: 'center', zIndex: 9999 },
  generatingCard: { backgroundColor: Colors.surface, borderRadius: 20, padding: 32, alignItems: 'center', gap: 12, width: 240, shadowColor: '#000', shadowOffset: { width: 0, height: 8 }, shadowOpacity: 0.15, shadowRadius: 20, elevation: 20 },
  generatingTitle: { fontSize: 17, fontWeight: '700', color: Colors.textPrimary, textAlign: 'center' },
  generatingSubtitle: { fontSize: 13, color: Colors.textSecondary, textAlign: 'center', fontWeight: '500' },
})));
