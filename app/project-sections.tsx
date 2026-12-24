import { contractorFigures } from '@/utils/costNumbers';
import { domain } from '@/lib/domain';
import { Colors, themed } from '@/constants/theme';
import { getClientId } from '@/functions/clientId';
import { ProjectSection } from '@/types/project';
import { fetchMaterialStockRows as fetchSharedMaterialStockRows } from '@/utils/materialStockReport';

import { useScheme } from '@/components/ThemeRoot';
import { useProjectPartnership } from '@/hooks/useProjectPartnership';
import { orderMaterialHref, ordersHref } from '@/constants/orderRoutes';
import { isAdmin, isStaff, StaffUser, useUser } from '@/hooks/useUser';
import { customerUpdateNewHref } from '@/constants/customerRoutes';
import LinkCustomerModal, { type LinkCustomerTarget } from '@/components/customer/LinkCustomerModal';
import { linkErrorMessage, unlinkCustomer } from '@/services/customerLinkService';
import { Ionicons } from '@expo/vector-icons';
import apiClient from '@/utils/axiosConfig';
import { fetchHouses, isRowHouseType, placeId } from '@/utils/buildings';
import { contractAmountsHidden } from '@/utils/contractAccess';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { PDFReportGenerator } from '@/utils/pdfReportGenerator';
import { contractorDisplayName, shareContractorReport } from '@/utils/contractorReport';
import { router, useLocalSearchParams } from 'expo-router';
import React, { useEffect, useRef, useState } from 'react';
import { Alert, rawText, Text, TextInput, toast, tr } from '@/i18n/native';
import {
  ActivityIndicator,
  Animated,
  Easing,
  Modal,
  Pressable,
  ScrollView,
  StatusBar,
  StyleSheet,
  TouchableOpacity,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

type ActionKey = 'material' | 'workProgress' | 'contractor' | 'equipmentCost' | 'otherCost' | 'watchman' | 'customerUpdate';

const ACTION_CONFIG: Record<ActionKey, { icon: React.ComponentProps<typeof Ionicons>['name']; color: string; bg: string; label: string }> = themed(() => ({
  material: { icon: 'construct', color: Colors.warningText, bg: Colors.warningLight, label: 'Add Usage' },
  workProgress: { icon: 'trending-up', color: Colors.purpleText, bg: Colors.purpleLight, label: 'Work Progress' },
  contractor: { icon: 'people', color: Colors.successText, bg: Colors.successLight, label: 'Contractor' },
  equipmentCost: { icon: 'hardware-chip', color: Colors.primaryText, bg: Colors.primaryLight, label: 'Equipment Cost' },
  otherCost: { icon: 'cash', color: Colors.errorText, bg: Colors.errorLight, label: 'Other Cost' },
  watchman: { icon: 'shield', color: Colors.textPrimary, bg: Colors.fill, label: 'Watchman' },
  customerUpdate: { icon: 'paper-plane', color: Colors.tealText, bg: Colors.tealLight, label: 'Update to Customer' },
}));

// Sections whose buyers can receive "Update to Customer" (apartment buildings; houses in row-house mode)
const isBuildingType = (type?: string) => ['building', 'buildings'].includes((type || '').trim().toLowerCase());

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

const getSectionIcon = (type: string) => {
  switch (type?.toLowerCase()) {
    case 'building':
    case 'buildings': return 'business';
    case 'rowhouse':
    case 'row house':
    case 'row-house': return 'home';
    default: return 'grid';
  }
};

// A house inside a row house, with the buyer linked to it in the customer app
type HouseSection = ProjectSection & {
  ownerInfo?: { customerId: string; name?: string; phone?: string; email?: string } | null;
};

// ─── Building row ─────────────────────────────────────────────────────────────
// One house of a row house: how far it is, and its buyer's link under the name.
const BuildingRow: React.FC<{
  section: ProjectSection;
  isCompleted: boolean;
  isLoading: boolean;
  link?: { label: string; onPress: () => void };
}> = ({ section, isCompleted, isLoading, link }) => {
  const color = isCompleted ? Colors.successText : Colors.primaryDark;
  const bg = isCompleted ? Colors.successLight : Colors.primaryLight;
  const status = isCompleted ? 'Completed' : 'In progress';
  return (
    <View style={styles.buildingCard}>
      <View style={styles.buildingRow}>
        <View style={[styles.buildingIcon, { backgroundColor: bg }]}>
          {isLoading ? <ActivityIndicator size="small" color={color} /> : <Ionicons name={getSectionIcon(section.type)} size={20} color={color} />}
        </View>
        <View style={styles.buildingText}>
          <Text style={styles.sectionName} numberOfLines={2}>{rawText(section.name)}</Text>
        </View>
        <Text style={[styles.buildingStatus, { color }]}>{status}</Text>
      </View>
      {link && (
        <TouchableOpacity style={styles.linkRow} activeOpacity={0.7} onPress={link.onPress} accessibilityRole="button">
          <Ionicons name="person-outline" size={16} color={Colors.primaryText} />
          <Text style={styles.linkText} numberOfLines={1}>{link.label}</Text>
        </TouchableOpacity>
      )}
    </View>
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

  // Address: passed by Home so the header draws at once, then confirmed
  // (with budget figures) from the project record.
  const paramAddress = typeof params.address === 'string' ? params.address : '';
  const [projectInfo, setProjectInfo] = useState<{
    address?: string;
    budget?: number;
    spent?: number;
    projectType?: string;
  } | null>(null);
  const projectAddress = projectInfo?.address || paramAddress;
  const scheme = useScheme();

  const [sections, setSections] = useState<ProjectSection[]>([]);
  const [showAddModal, setShowAddModal] = useState(false);
  const [newSectionName, setNewSectionName] = useState('');
  const [newSectionType, setNewSectionType] = useState('building');
  const [newBuildingCount, setNewBuildingCount] = useState('4');
  const [isAdding, setIsAdding] = useState(false);
  // An action that needs a building asks for it after the tap; a row house then asks which house
  const [picker, setPicker] = useState<{ action: ActionKey; rowHouse?: ProjectSection } | null>(null);
  const [houses, setHouses] = useState<ProjectSection[]>([]);
  const [housesLoading, setHousesLoading] = useState(false);
  const [projectCompleted, setProjectCompleted] = useState(false);
  const [isUpdatingProjectCompletion, setIsUpdatingProjectCompletion] = useState(false);
  const [sectionCompletions, setSectionCompletions] = useState<{ [key: string]: boolean }>({});
  const [isLoadingSectionCompletions, setIsLoadingSectionCompletions] = useState(false);
  const [generatingStockReport, setGeneratingStockReport] = useState(false);
  const [resolvedClientId, setResolvedClientId] = useState<string>('');
  // Popup for Cost Report sub-options
  const [optionPopup, setOptionPopup] = useState<{ section: ProjectSection } | null>(null);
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
          address: d.address,
          budget: typeof d.budget === 'number' ? d.budget : undefined,
          spent: typeof d.spent === 'number' ? d.spent : undefined,
          projectType: d.projectType,
        });
      })
      .catch(() => alive && setProjectInfo({}));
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
      const mapped: ProjectSection[] = (await fetchHouses(rowHouseId)).map((b: any) => ({
        _id: b._id,
        sectionId: b._id,
        name: b.name,
        type: 'Buildings',
        // The buyer linked to this house in the customer app, if any
        ownerInfo: b.ownerInfo?.customerId ? b.ownerInfo : null,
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
  const goToUsage = (section: ProjectSection) => {
    router.push({
      pathname: '../material-used',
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

  const goToWorkProgress = (section: ProjectSection) =>
    router.push({
      pathname: '/work-progress',
      params: {
        projectId: id as string, projectName: name as string,
        sectionId: section.sectionId || section._id, sectionName: section.name,
      },
    });

  // A contractor's own login goes straight to its labour page, which is kept per building
  const isContractorLogin = !!(contractorId && contractorType && userId);

  const goToOwnLabor = (section: ProjectSection) =>
    router.push({
      pathname: '../labor',
      params: {
        projectId: id as string, projectName: name as string,
        sectionId: section.sectionId || section._id, sectionName: section.name,
        contractorId: contractorId as string, contractorType: contractorType as string, userId: userId as string,
      },
    });

  // Contracts are listed for the whole project; the building is chosen when adding one
  const goToContractors = () =>
    router.push({
      pathname: '../contractor',
      params: {
        projectId: id as string, projectName: name as string,
        clientId: resolvedClientId,
        sections: JSON.stringify(sections.map(({ _id, sectionId, name: sectionName, type }) => ({ _id, sectionId, name: sectionName, type }))),
      },
    });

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
          // A report needs amounts: contracts whose amounts this user may not see are left out
          setContractorList(((res.data as any).data || []).filter((c: any) => !contractAmountsHidden(c)));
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
  const getContractorDisplayName = contractorDisplayName;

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
  const generateReportDirectly = async () => {
    const selected = contractorList.filter((c: any) => selectedForReport.has(c._id));
    if (!selected.length) return;
    setShowContractorPicker(false);
    setIsGeneratingReport(true);
    try {
      const savedTo = await shareContractorReport(selected, name as string);
      if (savedTo) Alert.alert('Report Ready', `PDF saved to: ${savedTo}`);
      setSelectedForReport(new Set());
    } catch {
      Alert.alert('Error', 'Failed to generate report. Please try again.');
    } finally {
      setIsGeneratingReport(false);
    }
  };

  // ── Row house houses: link the buyer's customer-app login (owner/admin only) ──
  const canLinkCustomers = isRowHouseMode && isAdmin(user);
  const [linkTarget, setLinkTarget] = useState<LinkCustomerTarget | null>(null);

  const handleUnlinkHouse = (section: ProjectSection) => {
    const owner = (section as HouseSection).ownerInfo;
    Alert.alert(
      'Unlink customer',
      `${owner?.name || 'The buyer'} will no longer see ${section.name} in the app.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Unlink',
          style: 'destructive',
          onPress: async () => {
            try {
              toast.success(await unlinkCustomer(section.sectionId || section._id));
              await fetchRowHouseBuildings();
            } catch (error: any) {
              toast.error(linkErrorMessage(error, 'Could not unlink the customer'));
            }
          },
        },
      ]
    );
  };

  const goToCustomerUpdate = (section: ProjectSection) =>
    router.push(customerUpdateNewHref({
      sectionId: section.sectionId || section._id,
      sectionName: section.name,
    }));

  const houseLink = (section: ProjectSection) => {
    if (!canLinkCustomers) return undefined;
    const owner = (section as HouseSection).ownerInfo;
    return owner?.customerId
      ? { label: `Owner: ${owner.name || owner.email || 'linked'} · Unlink`, onPress: () => handleUnlinkHouse(section) }
      : {
        label: 'Link customer',
        onPress: () => setLinkTarget({
          buildingId: section.sectionId || section._id,
          label: `${section.name}${rowHouseName ? ` · ${rowHouseName}` : ''}`,
        }),
      };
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

  // ── Actions ─────────────────────────────────────────────────────────────────
  const actions: ActionKey[] = [
    // Same people for both: progress used to live inside Material Used
    ...(hasPermission('addMaterialUsage') ? (['material', 'workProgress'] as const) : []),
    ...(hasPermission('contractor') ? (['contractor'] as const) : []),
    ...(hasPermission('addEquipmentCost') ? (['equipmentCost'] as const) : []),
    ...(hasPermission('addOtherCost') ? (['otherCost', 'watchman'] as const) : []),
    // Every login (owner, site engineer, supervisor, manager) can send buyers an update
    'customerUpdate',
  ];
  const actionLabel = (action: ActionKey) => (action === 'contractor' ? contractorLabel : ACTION_CONFIG[action].label);

  // Updates go to flat or house buyers, so "other" sections can't have one
  const placesFor = (action: ActionKey) =>
    action === 'customerUpdate' ? sections.filter((s) => isBuildingType(s.type) || isRowHouseType(s.type)) : sections;

  const handleAction = (action: ActionKey) => {
    if (action === 'otherCost') return goToOtherCost();
    if (action === 'watchman') return router.push({ pathname: '/watchman', params: { projectId: id as string, projectName: name as string } } as any);
    if (action === 'contractor' && !isContractorLogin) return goToContractors();
    const places = placesFor(action);
    // Nothing to choose with a single building
    if (places.length === 1) return pickPlace(action, places[0]);
    setPicker({ action });
  };

  const pickPlace = async (action: ActionKey, section: ProjectSection) => {
    if (isRowHouseType(section.type)) {
      setHouses([]);
      setHousesLoading(true);
      setPicker({ action, rowHouse: section });
      try {
        setHouses(await fetchHouses(placeId(section)));
      } catch {
        toast.error('Failed to load buildings for this row house');
      } finally {
        setHousesLoading(false);
      }
      return;
    }
    setPicker(null);
    switch (action) {
      case 'material': return goToUsage(section);
      case 'workProgress': return goToWorkProgress(section);
      case 'contractor': return goToOwnLabor(section);
      case 'equipmentCost': return goToEquipment(section);
      case 'customerUpdate': return goToCustomerUpdate(section);
    }
  };

  const pickerPlaces = !picker ? [] : picker.rowHouse ? houses : placesFor(picker.action);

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

  // Same rows as Cost Summary and the details screen: one shared loader, cost = quantity × rate,
  // vendors from the material records and the purchase log.
  const fetchMaterialStockRows = async () => {
    const clientId = await getClientId();
    return fetchSharedMaterialStockRows(id as string, clientId || '');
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
  const projectStatus = projectCompleted ? 'Completed' : projectInfo?.projectType === 'upcoming' ? 'Upcoming' : 'In progress';
  const budget = projectInfo?.budget ?? 0;
  const spent = projectInfo?.spent ?? 0;
  const usedPct = budget > 0 ? (spent / budget) * 100 : 0;
  const usedTone = usedPct > 90 ? Colors.errorText : usedPct > 70 ? Colors.warningText : Colors.successText;
  const inr = (v: number) => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 }).format(v);
  const showSummary = totalCount > 0 || budget > 0;
  // ── Render ───────────────────────────────────────────────────────────────────
  return (
    <View style={styles.root}>
      <StatusBar barStyle={scheme === 'dark' ? 'light-content' : 'dark-content'} />

      <View style={[styles.header, { paddingTop: insets.top + 8 }]}>
        <TouchableOpacity style={styles.backBtn} activeOpacity={0.7} onPress={() => router.back()} accessibilityRole="button" accessibilityLabel={tr('Back')}>
          <Ionicons name="arrow-back" size={22} color={Colors.textPrimary} />
        </TouchableOpacity>
        <View style={styles.headerText}>
          <Text style={styles.headerTitle} numberOfLines={2} accessibilityRole="header" translate={false}>
            {(isRowHouseMode ? rowHouseName : name) as string || 'Project'}
          </Text>
          {isRowHouseMode ? (
            <Text style={styles.headerSubtitle} numberOfLines={1}>{`Row house · ${name ?? ''}`}</Text>
          ) : !!projectAddress && (
            <Text style={styles.headerSubtitle} numberOfLines={1}>{rawText(projectAddress)}</Text>
          )}
        </View>
        {!isRowHouseMode && <Text style={styles.headerStatus}>{projectStatus}</Text>}
        <TouchableOpacity
          style={styles.backBtn}
          activeOpacity={0.7}
          onPress={() => setShowAddModal(true)}
          accessibilityRole="button"
          accessibilityLabel={tr(isRowHouseMode ? 'Add building' : 'Add section')}
        >
          <Ionicons name="add" size={24} color={Colors.textPrimary} />
        </TouchableOpacity>
      </View>

      <ScrollView style={styles.scrollView} contentContainerStyle={styles.body} showsVerticalScrollIndicator={false}>
        {/* Building progress and budget */}
        {showSummary && (
          <View style={styles.summaryCard}>
            {totalCount > 0 && (
              <View>
                <View style={styles.progressLabelRow}>
                  <Text style={styles.summaryTitle}>Buildings progress</Text>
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
        )}

        {/* What gets recorded; the ones kept per building ask for it after the tap */}
        <View style={styles.actionGrid}>
          {actions.map((action) => {
            const cfg = ACTION_CONFIG[action];
            return (
              <TouchableOpacity key={action} style={styles.actionTile} activeOpacity={0.7} onPress={() => handleAction(action)} accessibilityRole="button">
                <View style={[styles.actionIcon, { backgroundColor: cfg.bg }]}>
                  <Ionicons name={cfg.icon} size={20} color={cfg.color} />
                </View>
                <Text style={styles.actionLabel} numberOfLines={2}>{actionLabel(action)}</Text>
              </TouchableOpacity>
            );
          })}
        </View>

        {/* Material is bought for the whole project, so none of these ask for a building */}
        {hasPermission('addMaterial') && (
          <TouchableOpacity style={stockStyles.stockBtn} activeOpacity={0.85} onPress={goToProjectStock} accessibilityRole="button">
            <Ionicons name="cube-outline" size={18} color={Colors.onPrimary} />
            <Text style={stockStyles.stockBtnText}>Add / View Material</Text>
          </TouchableOpacity>
        )}
        {/* Order from shops that deliver to the site (vendor plan step 21). Staff
            without "Place orders" send it to their admin for approval. */}
        {!!projectIdStr && (
          <View style={stockStyles.orderRow}>
            <TouchableOpacity
              style={stockStyles.orderBtn}
              activeOpacity={0.85}
              onPress={() => router.push(orderMaterialHref({ projectId: projectIdStr, projectName: name as string }))}
              accessibilityRole="button"
            >
              <Ionicons name="cart-outline" size={18} color={Colors.primaryText} />
              <Text style={stockStyles.orderBtnText}>Order material</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={stockStyles.orderBtn}
              activeOpacity={0.85}
              onPress={() => router.push(ordersHref(projectIdStr))}
              accessibilityRole="button"
              accessibilityLabel={tr("Material orders for this project")}
            >
              <Ionicons name="receipt-outline" size={18} color={Colors.primaryText} />
              <Text style={stockStyles.orderBtnText}>Orders</Text>
            </TouchableOpacity>
          </View>
        )}

        {/* Only a row house lists its houses, to link their buyers */}
        {isRowHouseMode && <Text style={styles.listHeading} accessibilityRole="header">Buildings</Text>}
        {!isRowHouseMode ? null : sections.length > 0 ? (
          sections.map((section, index) => {
            const sectionId = placeId(section);
            return (
              <BuildingRow
                key={section._id || index}
                section={section}
                isCompleted={sectionCompletions[sectionId] || false}
                isLoading={isLoadingSectionCompletions && !Object.prototype.hasOwnProperty.call(sectionCompletions, sectionId)}
                link={houseLink(section)}
              />
            );
          })
        ) : (
          /* Empty state */
          <View style={styles.emptyState}>
            <View style={styles.emptyIconWrap}>
              <Ionicons name="folder-open" size={48} color={Colors.primaryText} />
            </View>
            <Text style={styles.emptyTitle}>No Buildings Yet</Text>
            <Text style={styles.emptySubtitle}>
              Add a building to start tracking materials, contractors, equipment and costs inside this row house.
            </Text>
            <TouchableOpacity style={styles.emptyAddBtn} onPress={() => setShowAddModal(true)} activeOpacity={0.85}>
              <View style={styles.emptyAddBtnInner}>
                <Ionicons name="add-circle" size={20} color={Colors.onPrimary} />
                <Text style={styles.emptyAddBtnText}>Add First Building</Text>
              </View>
            </TouchableOpacity>
          </View>
        )}

        <View style={{ height: insets.bottom + 16 }} />
      </ScrollView>

      {/* Link a buyer's customer-app login to a row-house house */}
      <LinkCustomerModal
        target={linkTarget}
        onClose={() => setLinkTarget(null)}
        onLinked={fetchRowHouseBuildings}
      />

      {/* Animated report generation overlay */}
      <ReportGeneratingOverlay visible={reportGenerating} label={reportGeneratingLabel} />

      {/* ── Popup: Cost Report sub-options ───────────────── */}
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
              const cfg = { icon: 'bar-chart' as const, color: Colors.warningText, bg: Colors.orangeLight, label: 'Cost Report' };
              const items = REPORT_SUB_OPTIONS;
              const onSelect = (key: string) => handleReportOption(key, optionPopup.section);
              return (
                <>
                  <View style={popupStyles.header}>
                    <View style={[popupStyles.headerIcon, { backgroundColor: cfg.bg }]}>
                      <Ionicons name={cfg.icon as any} size={20} color={cfg.color} />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={popupStyles.title}>{cfg.label}</Text>
                      <Text style={popupStyles.subtitle} numberOfLines={1}>{rawText(optionPopup.section.name)}</Text>
                    </View>
                    <TouchableOpacity style={popupStyles.closeBtn} onPress={() => setOptionPopup(null)} hitSlop={6} accessibilityRole="button" accessibilityLabel={tr("Close")}>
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
                const outstanding = contractorFigures(c).due;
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
                        {rawText(staffName)} · {fmtCurrency(c.totalAmount || 0)} budget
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
              <TouchableOpacity onPress={closeAddModal} style={styles.modalCloseBtn} hitSlop={6} accessibilityRole="button" accessibilityLabel={tr("Close")}>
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

      {/* ── Which building? ───────────────────────────────────────────────────── */}
      <Modal visible={picker !== null} animationType="fade" transparent statusBarTranslucent navigationBarTranslucent onRequestClose={() => setPicker(null)}>
        <View style={bpStyles.overlay}>
          {/* Behind the sheet, not around it, so a long list can scroll */}
          <Pressable style={StyleSheet.absoluteFill} onPress={() => setPicker(null)} accessibilityLabel={tr('Close')} />
          <View style={[bpStyles.sheet, { paddingBottom: Math.max(insets.bottom, 16) }]}>
            <View style={bpStyles.header}>
              {picker?.rowHouse && placesFor(picker.action).length > 1 && (
                <TouchableOpacity style={styles.backBtn} onPress={() => setPicker({ action: picker.action })} accessibilityRole="button" accessibilityLabel={tr('Back')}>
                  <Ionicons name="arrow-back" size={22} color={Colors.textPrimary} />
                </TouchableOpacity>
              )}
              <View style={{ flex: 1 }}>
                {picker && (
                  <Text style={bpStyles.subtitle}>{picker.rowHouse ? rawText(picker.rowHouse.name) : actionLabel(picker.action)}</Text>
                )}
                <Text style={bpStyles.title} accessibilityRole="header">Select a Building</Text>
              </View>
              <TouchableOpacity style={styles.backBtn} onPress={() => setPicker(null)} accessibilityRole="button" accessibilityLabel={tr('Close')}>
                <Ionicons name="close" size={22} color={Colors.textPrimary} />
              </TouchableOpacity>
            </View>

            {picker?.rowHouse && housesLoading ? (
              <View style={bpStyles.message}>
                <ActivityIndicator size="small" color={Colors.primaryText} />
                <Text style={bpStyles.subtitle}>Loading buildings…</Text>
              </View>
            ) : pickerPlaces.length === 0 ? (
              <View style={bpStyles.message}>
                <Text style={bpStyles.name}>No buildings yet</Text>
                <TouchableOpacity
                  style={bpStyles.addBtn}
                  activeOpacity={0.85}
                  onPress={() => {
                    const rowHouse = picker?.rowHouse;
                    setPicker(null);
                    if (rowHouse) openRowHouse(rowHouse);
                    else setShowAddModal(true);
                  }}
                  accessibilityRole="button"
                >
                  <Ionicons name={picker?.rowHouse ? 'business-outline' : 'add'} size={18} color={Colors.onPrimary} />
                  <Text style={bpStyles.addBtnText}>{picker?.rowHouse ? 'View Buildings' : 'Add Building'}</Text>
                </TouchableOpacity>
              </View>
            ) : (
              <ScrollView style={bpStyles.list} contentContainerStyle={bpStyles.listContent}>
                {pickerPlaces.map((place, i) => (
                  <TouchableOpacity
                    key={place._id || i}
                    style={bpStyles.row}
                    activeOpacity={0.7}
                    onPress={() => picker && pickPlace(picker.action, place)}
                    accessibilityRole="button"
                  >
                    <Ionicons name={getSectionIcon(place.type)} size={22} color={Colors.primaryText} />
                    <View style={{ flex: 1 }}>
                      <Text style={bpStyles.name}>{rawText(place.name)}</Text>
                      {isRowHouseType(place.type) && <Text style={bpStyles.subtitle}>Row house</Text>}
                      {sectionCompletions[placeId(place)] && <Text style={bpStyles.done}>Completed</Text>}
                    </View>
                    <Ionicons name="chevron-forward" size={20} color={Colors.textTertiary} />
                  </TouchableOpacity>
                ))}
              </ScrollView>
            )}
          </View>
        </View>
      </Modal>
    </View>
  );
};

// Building popup. Nothing has a fixed height or a line limit, so long names, Hindi and
// Marathi, and large phone text all show in full.
const bpStyles = themed(() => (StyleSheet.create({
  overlay: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(15,23,42,0.45)' },
  sheet: { maxHeight: '85%', backgroundColor: Colors.surface, borderTopLeftRadius: 24, borderTopRightRadius: 24, paddingTop: 20 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingBottom: 16 },
  title: { fontSize: 20, fontWeight: '700', color: Colors.textPrimary },
  subtitle: { fontSize: 14, color: Colors.textSecondary },
  list: { flexShrink: 1, flexGrow: 0 },
  listContent: { paddingHorizontal: 16, gap: 10, paddingBottom: 4 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 60, paddingHorizontal: 16, paddingVertical: 14, borderRadius: 14, borderWidth: 1, borderColor: Colors.border, backgroundColor: Colors.background },
  name: { fontSize: 17, fontWeight: '600', color: Colors.textPrimary },
  done: { fontSize: 14, fontWeight: '600', color: Colors.successText },
  message: { alignItems: 'center', gap: 14, paddingVertical: 26, paddingHorizontal: 16 },
  addBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 48, paddingHorizontal: 20, borderRadius: 14, backgroundColor: Colors.primary },
  addBtnText: { fontSize: 15, fontWeight: '700', color: Colors.onPrimary },
})));

// ─── Styles ────────────────────────────────────────────────────────────────────
const styles = themed(() => (StyleSheet.create({
  root: { flex: 1, backgroundColor: Colors.background },

  // Header
  header: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingBottom: 12, backgroundColor: Colors.surface, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: Colors.border },
  backBtn: { width: 44, height: 44, borderRadius: 22, backgroundColor: Colors.fill, justifyContent: 'center', alignItems: 'center' },
  headerText: { flex: 1 },
  headerTitle: { fontSize: 19, fontWeight: '700', color: Colors.textPrimary, letterSpacing: -0.4 },
  headerSubtitle: { fontSize: 13, color: Colors.textSecondary, marginTop: 1, fontWeight: '500' },
  headerStatus: { fontSize: 13, fontWeight: '600', color: Colors.primaryText },

  // Progress
  progressLabelRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline', marginBottom: 10 },
  progressLabel: { fontSize: 13, color: Colors.textSecondary, fontWeight: '500', marginTop: 6 },
  progressPct: { fontSize: 13, fontWeight: '700', color: Colors.primaryText, fontVariant: ['tabular-nums'] },
  progressTrack: { height: 6, backgroundColor: Colors.fill, borderRadius: 3, overflow: 'hidden' },
  progressFill: { height: '100%', borderRadius: 3, backgroundColor: Colors.primary },

  body: { padding: 16 },
  summaryCard: { marginBottom: 16, padding: 16, borderRadius: 16, backgroundColor: Colors.surface, borderWidth: 1, borderColor: Colors.border },
  summaryTitle: { fontSize: 15, fontWeight: '700', color: Colors.textPrimary },
  summaryStats: { flexDirection: 'row' },
  summaryStatsDivided: { marginTop: 16, paddingTop: 16, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: Colors.border },
  summaryStat: { flex: 1, gap: 3, paddingRight: 6 },
  summaryStatDivider: { width: StyleSheet.hairlineWidth, backgroundColor: Colors.border, marginRight: 16 },
  summaryStatLabel: { fontSize: 13, fontWeight: '500', color: Colors.textSecondary },
  summaryStatValue: { fontSize: 17, lineHeight: 22, fontWeight: '700', color: Colors.textPrimary, fontVariant: ['tabular-nums'] },

  // Scroll
  scrollView: { flex: 1 },

  // Action buttons, two in a row
  actionGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginBottom: 16 },
  actionTile: { flexGrow: 1, flexBasis: '47%', flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 64, padding: 12, borderRadius: 16, backgroundColor: Colors.surface, borderWidth: 1, borderColor: Colors.border },
  actionIcon: { width: 38, height: 38, borderRadius: 12, justifyContent: 'center', alignItems: 'center' },
  actionLabel: { flex: 1, fontSize: 15, fontWeight: '600', color: Colors.textPrimary },

  // Buildings
  listHeading: { fontSize: 19, fontWeight: '700', color: Colors.textPrimary, letterSpacing: -0.4, marginBottom: 10 },
  buildingCard: { backgroundColor: Colors.surface, borderRadius: 16, marginBottom: 8, borderWidth: 1, borderColor: Colors.border },
  buildingRow: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 64, paddingHorizontal: 12, paddingVertical: 10 },
  buildingIcon: { width: 38, height: 38, borderRadius: 12, justifyContent: 'center', alignItems: 'center' },
  buildingText: { flex: 1 },
  buildingStatus: { fontSize: 13, fontWeight: '600' },
  sectionName: { fontSize: 16, fontWeight: '700', color: Colors.textPrimary, letterSpacing: -0.2 },
  linkRow: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 44, paddingHorizontal: 12, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: Colors.border },
  linkText: { flex: 1, fontSize: 14, fontWeight: '600', color: Colors.primaryText },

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
  rowHouseHint: { fontSize: 12, color: Colors.textSecondary, lineHeight: 17, marginTop: 8 },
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
  stockBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, minHeight: 48, borderRadius: 16, marginBottom: 10, backgroundColor: Colors.primary },
  stockBtnText: { fontSize: 15, fontWeight: '700', color: Colors.onPrimary },
  orderRow: { flexDirection: 'row', gap: 10, marginBottom: 22 },
  orderBtn: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingHorizontal: 12, minHeight: 48, borderRadius: 16, backgroundColor: Colors.primaryLight, borderWidth: 1, borderColor: Colors.primaryBorder },
  orderBtnText: { fontSize: 14, fontWeight: '700', color: Colors.primaryText },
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
