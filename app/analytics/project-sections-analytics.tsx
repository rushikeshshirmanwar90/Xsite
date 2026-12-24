// Level 2: Project Sections Analytics
import { fetchWorkBillCosts } from '@/functions/contractWork';
import { costLines, costsInSections, costsNotIn, costTotal, WORK_BILLS_MISSING, type WorkBillCost } from '@/utils/workBillCosts';
import AnalyticsDashboardSkeleton from '@/components/common/AnalyticsDashboardSkeleton';
import { materialCost as costOf } from '@/utils/materialCost';
import PieChart, { PieChartColors20 } from '@/components/PieChart';
import PieChartLegend, { LegendItem } from '@/components/PieChartLegend';
import { formatCurrency } from '@/utils/analytics';
import apiClient from '@/utils/axiosConfig';
import { Ionicons } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';

// A section may be a row house container. Its materials/labor/equipment live on
// its nested buildings, so its expense must be aggregated from those buildings.
const isRowHouseType = (type?: string) => {
  const t = (type || '').toLowerCase();
  return t === 'rowhouse' || t === 'row house' || t === 'row-house';
};

// Buildings inside a row house are stored as "Building N" but shown as "House N",
// sorted ascending by number.
const toHouseLabel = (name?: string) =>
  (name || '').replace(/buildings?/i, 'House').trim() || (name || '');

const houseNumber = (name?: string) => {
  const m = (name || '').match(/(\d+)/);
  return m ? parseInt(m[1], 10) : Number.MAX_SAFE_INTEGER;
};

const sortHousesAsc = <T extends { name?: string }>(list: T[]): T[] =>
  [...list].sort((a, b) => houseNumber(a.name) - houseNumber(b.name));
import React, { useEffect, useState } from 'react';
import { Alert, rawText, Text, toast } from '@/i18n/native';
import {
    ActivityIndicator,
    Animated,
    ScrollView,
    StyleSheet,
    TouchableOpacity,
    View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Colors, themed } from '@/constants/theme';

interface SectionExpense {
  _id: string;
  name: string;
  type: string;
  totalExpense: number;
}

const ProjectSectionsAnalytics: React.FC = () => {
  const router = useRouter();
  const params = useLocalSearchParams();
  const projectId = params.projectId as string;
  const projectName = params.projectName as string;
  const sectionsData = params.sections as string;
  const materialAvailable = params.materialAvailable as string;
  const materialUsed = params.materialUsed as string;
  const laborsData = params.labors as string;
  const equipmentsData = params.equipments as string; // Add equipment data
  // Set when this screen shows the buildings of a row house: project-wide bills stay with the project
  const drilled = params.drilled === '1';
  const [workBills, setWorkBills] = useState<WorkBillCost[]>([]);

  const fadeAnim = React.useRef(new Animated.Value(0)).current;
  const colors = PieChartColors20;

  const [sections, setSections] = useState<SectionExpense[]>([]);
  const [loading, setLoading] = useState(true);
  const [totalAvailable, setTotalAvailable] = useState(0);
  const [totalUsed, setTotalUsed] = useState(0);
  const [totalLabor, setTotalLabor] = useState(0);
  const [totalEquipment, setTotalEquipment] = useState(0); // Add total equipment state
  const [totalImported, setTotalImported] = useState(0); // Add total imported materials state
  const [parsedEquipments, setParsedEquipments] = useState<any[]>([]); // Add state for equipment data
  // rowHouseId → its building sections (used to aggregate + drill into a row house)
  const [rowHouseBuildings, setRowHouseBuildings] = useState<Record<string, any[]>>({});

  useEffect(() => {
    loadSectionExpenses();
  }, [sectionsData, materialUsed, materialAvailable, laborsData, equipmentsData]);

  const loadSectionExpenses = async () => {
    try {
      setLoading(true);

      console.log('🔍 Project Sections Analytics - Loading expenses');
      console.log('   - Sections data:', sectionsData ? 'Present' : 'Missing');
      console.log('   - Material used:', materialUsed ? 'Present' : 'Missing');
      console.log('   - Material available:', materialAvailable ? 'Present' : 'Missing');
      console.log('   - Labors data:', laborsData ? 'Present' : 'Missing');
      console.log('   - Equipments data:', equipmentsData ? 'Present' : 'Missing');

      const parsedSections = JSON.parse(
        Array.isArray(sectionsData) ? sectionsData[0] : sectionsData
      );
      
      const parsedMaterialUsed = materialUsed
        ? JSON.parse(Array.isArray(materialUsed) ? materialUsed[0] : materialUsed)
        : [];

      const parsedMaterialAvailable = materialAvailable
        ? JSON.parse(Array.isArray(materialAvailable) ? materialAvailable[0] : materialAvailable)
        : [];

      const parsedLabors = laborsData
        ? JSON.parse(Array.isArray(laborsData) ? laborsData[0] : laborsData)
        : [];

      // Try to fetch equipment data from API if not available in params
      let parsedEquipments = [];
      if (equipmentsData) {
        try {
          parsedEquipments = JSON.parse(Array.isArray(equipmentsData) ? equipmentsData[0] : equipmentsData);
          console.log('   - Equipment data parsed from params:', parsedEquipments.length);
          if (parsedEquipments.length > 0) {
            console.log('   - Sample equipment from params:', JSON.stringify(parsedEquipments[0], null, 2));
          }
        } catch (error) {
          console.error('   - Error parsing equipment data from params:', error);
        }
      }

      // ALWAYS try to fetch from API as equipment data is often not in project object
      console.log('🔧 Fetching equipment data from API...');
      try {
        const { domain } = await import('@/lib/domain');
        const apiClient = (await import('@/utils/axiosConfig')).default;
        
        const equipmentResponse = await apiClient.get<{
          success: boolean;
          data: any[];
        }>(`/api/equipment`, {
          params: {
            projectId: projectId,
          }
        });

        console.log('   - Equipment API response received');
        console.log('   - Response success:', equipmentResponse.data?.success);

        if (equipmentResponse.data && equipmentResponse.data.success) {
          const apiEquipments = equipmentResponse.data.data || [];
          console.log('✅ Equipment data fetched from API:', apiEquipments.length, 'items');
          
          if (apiEquipments.length > 0) {
            console.log('   - Sample equipment from API:', JSON.stringify(apiEquipments[0], null, 2));
            // Use API data if it has more items or if params data is empty
            if (apiEquipments.length > parsedEquipments.length) {
              parsedEquipments = apiEquipments;
              console.log('   - Using API equipment data (more complete)');
            }
          }
        } else {
          console.warn('⚠️ Equipment API returned no data or failed');
        }
      } catch (error) {
        console.error('❌ Error fetching equipment from API:', error);
        console.error('   - Error details:', error instanceof Error ? error.message : String(error));
      }

      // Store parsed equipment data in state for use in other functions
      setParsedEquipments(parsedEquipments);

      console.log('   - Parsed sections:', parsedSections.length);
      console.log('   - Parsed material used:', parsedMaterialUsed.length);
      console.log('   - Parsed material available:', parsedMaterialAvailable.length);
      console.log('   - Parsed labors:', parsedLabors.length);
      console.log('   - Parsed equipments:', parsedEquipments.length);

      // Calculate totals for available, used, labor, and equipment
      // FIXED: MaterialAvailable contains current stock, not total imported
      // Total Imported = Current Stock (MaterialAvailable) + Already Used (MaterialUsed)
      const currentStockValue = parsedMaterialAvailable.reduce(
        (sum: number, material: any) => sum + costOf(material),
        0
      );
      const usedTotal = parsedMaterialUsed.reduce(
        (sum: number, material: any) => sum + costOf(material),
        0
      );
      // Total imported = what's in stock now + what's already been used
      const totalImportedMaterials = currentStockValue + usedTotal;
      // Available = Current stock value (what's remaining)
      const availableTotal = currentStockValue;
      
      const laborTotal = parsedLabors.reduce(
        (sum: number, labor: any) => sum + (labor.totalCost || 0),
        0
      );
      const equipmentTotal = parsedEquipments.reduce(
        (sum: number, equipment: any) => {
          // Try multiple possible cost field names
          const cost = equipment.totalCost || equipment.cost || equipment.amount || equipment.price || 0;
          const isActive = equipment.status === 'active' || equipment.status === 'Active' || !equipment.status;
          if (isActive && cost > 0) {
            console.log(`   - Adding equipment "${equipment.name || equipment.type || equipment.equipmentName}": ₹${cost} (status: ${equipment.status || 'undefined'})`);
          }
          return sum + (isActive ? cost : 0);
        },
        0
      );

      setTotalImported(totalImportedMaterials);
      setTotalAvailable(availableTotal);
      setTotalUsed(usedTotal);
      setTotalLabor(laborTotal);
      setTotalEquipment(equipmentTotal);

      console.log('   - Current stock value (MaterialAvailable):', currentStockValue);
      console.log('   - Total used materials (MaterialUsed):', usedTotal);
      console.log('   - Total imported materials (Stock + Used):', totalImportedMaterials);
      console.log('   - Materials available/remaining:', availableTotal);
      console.log('   - Total labor:', laborTotal);
      console.log('   - Total equipment:', equipmentTotal);
      console.log('   - Grand total expenses:', usedTotal + laborTotal + equipmentTotal);

      // Debug material calculation
      console.log('📊 MATERIAL CALCULATION BREAKDOWN:');
      console.log(`   - Current Stock (MaterialAvailable): ₹${currentStockValue} (${parsedMaterialAvailable.length} items)`);
      console.log(`   - Materials Used: ₹${usedTotal} (${parsedMaterialUsed.length} items)`);
      console.log(`   - Total Imported (Stock + Used): ₹${totalImportedMaterials}`);
      console.log(`   - Materials Available (Remaining): ₹${availableTotal}`);
      console.log(`   - Formula: Total Imported = Current Stock + Used = ₹${currentStockValue} + ₹${usedTotal} = ₹${totalImportedMaterials}`);
      if (parsedEquipments.length > 0) {
        console.log('   - Equipment items:');
        parsedEquipments.forEach((eq: any, idx: number) => {
          const cost = eq.totalCost || eq.cost || eq.amount || eq.price || 0;
          const status = eq.status || 'undefined';
          const name = eq.name || eq.type || eq.equipmentName || 'Unknown';
          console.log(`     ${idx + 1}. ${name}: sectionId="${eq.sectionId}", projectSectionId="${eq.projectSectionId}", status="${status}", cost=₹${cost}`);
          console.log(`        - Available cost fields: totalCost=${eq.totalCost}, cost=${eq.cost}, amount=${eq.amount}, price=${eq.price}`);
          console.log(`        - All fields:`, Object.keys(eq));
        });
        console.log(`   - Total equipment cost calculated: ₹${equipmentTotal}`);
      } else {
        console.log('   - No equipment data found');
        console.log('   - Equipment params received:', equipmentsData ? 'Yes' : 'No');
        if (equipmentsData) {
          console.log('   - Equipment params type:', typeof equipmentsData);
          console.log('   - Equipment params length:', Array.isArray(equipmentsData) ? equipmentsData.length : 'Not array');
          console.log('   - Equipment params content preview:', equipmentsData.substring ? equipmentsData.substring(0, 200) : 'Not string');
        }
      }

      // Row houses hold their activities on nested buildings, not on the row house
      // section itself. Fetch each row house's buildings so their expenses can be
      // aggregated up to the row house (and drilled into on tap).
      const rowHouseSections = parsedSections.filter((s: any) => isRowHouseType(s.type));
      const rhBuildingsMap: Record<string, any[]> = {};
      await Promise.all(
        rowHouseSections.map(async (rh: any) => {
          const rhId = rh.sectionId || rh._id;
          try {
            const res = await apiClient.get(`/api/building?rowHouseId=${rhId}`);
            const list = (res.data as any)?.data || [];
            rhBuildingsMap[rhId] = sortHousesAsc(list).map((b: any) => ({
              _id: b._id,
              sectionId: b._id,
              name: toHouseLabel(b.name),
              type: 'Buildings',
            }));
          } catch (err) {
            console.warn(`⚠️ Failed to load buildings for row house ${rhId}`, err);
            rhBuildingsMap[rhId] = [];
          }
        })
      );
      setRowHouseBuildings(rhBuildingsMap);

      // Approved work bills: contractors with works log labor as counts only, so their money is here
      let bills: WorkBillCost[] = [];
      try {
        bills = await fetchWorkBillCosts(projectId as string);
      } catch {
        toast.error(WORK_BILLS_MISSING);
      }
      // The ids each listed section answers to; a bill in one of them is counted there
      const sectionIdsOf = (section: any): string[] => {
        const id = section.sectionId || section._id;
        const buildings = isRowHouseType(section.type) ? (rhBuildingsMap[id] || []).map((b: any) => String(b.sectionId)) : [];
        return [String(id), String(section._id), ...buildings];
      };
      const listedIds = parsedSections.flatMap(sectionIdsOf);
      const billsOf = (section: any) => costTotal(costsInSections(bills, sectionIdsOf(section), false));

      // Calculate expenses per section from MaterialUsed + Labor + Equipment
      const sectionExpenses: SectionExpense[] = parsedSections.map((section: any) => {
        console.log(`\n🔍 Processing section: ${section.name}`);
        console.log(`   - section._id: ${section._id}`);
        console.log(`   - section.sectionId: ${section.sectionId}`);

        // Row house → aggregate the expenses of all buildings inside it.
        if (isRowHouseType(section.type)) {
          const rhId = section.sectionId || section._id;
          const buildingIds = new Set((rhBuildingsMap[rhId] || []).map((b: any) => String(b.sectionId)));
          const inRowHouse = (sid: any) => buildingIds.has(String(sid));

          const rhMaterial = parsedMaterialUsed
            .filter((m: any) => inRowHouse(m.sectionId))
            .reduce((sum: number, m: any) => sum + costOf(m), 0);
          const rhMaterialAvailable = parsedMaterialAvailable
            .filter((m: any) => inRowHouse(m.sectionId))
            .reduce((sum: number, m: any) => sum + costOf(m), 0);
          const rhLabor = parsedLabors
            .filter((l: any) => inRowHouse(l.sectionId))
            .reduce((sum: number, l: any) => sum + (l.totalCost || 0), 0);
          const rhEquipment = parsedEquipments
            .filter((e: any) => {
              const isActive = e.status === 'active' || !e.status;
              return isActive && (inRowHouse(e.sectionId) || inRowHouse(e.projectSectionId));
            })
            .reduce((sum: number, e: any) => sum + (e.totalCost || e.cost || e.amount || e.price || 0), 0);

          const rhTotal = rhMaterial + rhMaterialAvailable + rhLabor + rhEquipment + billsOf(section);
          console.log(`   - 🏘️ Row house "${section.name}" aggregated ${buildingIds.size} buildings → ₹${rhTotal}`);
          return { _id: rhId, name: section.name, type: section.type, totalExpense: rhTotal };
        }

        const sectionMaterials = parsedMaterialUsed.filter(
          (material: any) =>
            material.sectionId === section.sectionId || material.sectionId === section._id
        );

        const materialExpense = sectionMaterials.reduce(
          (sum: number, material: any) => sum + costOf(material),
          0
        );

        console.log(`   - Materials matched: ${sectionMaterials.length}, cost: ₹${materialExpense}`);

        const sectionAvailableMaterials = parsedMaterialAvailable.filter(
          (material: any) =>
            material.sectionId === section.sectionId || material.sectionId === section._id
        );

        const availableMaterialExpense = sectionAvailableMaterials.reduce(
          (sum: number, material: any) => sum + costOf(material),
          0
        );

        console.log(`   - Available materials matched: ${sectionAvailableMaterials.length}, cost: ₹${availableMaterialExpense}`);

        // Calculate labor costs for this section
        const sectionLabors = parsedLabors.filter(
          (labor: any) =>
            labor.sectionId === section.sectionId || labor.sectionId === section._id
        );

        const laborExpense = sectionLabors.reduce(
          (sum: number, labor: any) => sum + (labor.totalCost || 0),
          0
        );

        console.log(`   - Labor matched: ${sectionLabors.length}, cost: ₹${laborExpense}`);

        // Calculate equipment costs for this section
        const sectionEquipments = parsedEquipments.filter(
          (equipment: any) => {
            const isActive = equipment.status === 'active' || !equipment.status;
            if (!isActive) {
              console.log(`   - Equipment "${equipment.name || equipment.type}" skipped (status: ${equipment.status})`);
              return false;
            }
            
            // Match if: has matching sectionId/projectSectionId, OR has no section assignment
            const hasSectionId = equipment.sectionId === section.sectionId || equipment.sectionId === section._id || 
                                equipment.projectSectionId === section.sectionId || equipment.projectSectionId === section._id;
            const hasNoSectionId = !equipment.sectionId && !equipment.projectSectionId;
            
            // For unassigned equipment, distribute it across all sections
            const matches = hasSectionId || hasNoSectionId;
            
            console.log(`   - Equipment "${equipment.name || equipment.type}": sectionId="${equipment.sectionId}", projectSectionId="${equipment.projectSectionId}", matches=${matches}, totalCost=₹${equipment.totalCost || equipment.cost || equipment.amount || equipment.price || 0}`);
            return matches;
          }
        );

        const equipmentExpense = sectionEquipments.reduce(
          (sum: number, equipment: any) => {
            const cost = equipment.totalCost || equipment.cost || equipment.amount || equipment.price || 0;
            return sum + cost;
          },
          0
        );

        const totalExpense = materialExpense + availableMaterialExpense + laborExpense + equipmentExpense + billsOf(section);

        return {
          _id: section.sectionId || section._id,
          name: section.name,
          type: section.type,
          totalExpense,
        };
      });

      // Check for project-level unallocated material stock
      const allocatedAvailableCost = parsedSections.reduce((sum: number, section: any) => {
        const sid = section.sectionId || section._id;
        const sAvailable = parsedMaterialAvailable
          .filter((m: any) => m.sectionId === sid)
          .reduce((acc: number, m: any) => acc + costOf(m), 0);
        return sum + sAvailable;
      }, 0);
      const totalAvailableCost = parsedMaterialAvailable.reduce((sum: number, m: any) => sum + costOf(m), 0);
      const unallocatedStock = Math.max(0, totalAvailableCost - allocatedAvailableCost);
      if (unallocatedStock > 0) {
        sectionExpenses.push({
          _id: 'unallocated_stock',
          name: 'Material Stock (Available)',
          type: 'Stock',
          totalExpense: unallocatedStock,
        });
      }

      // Bills for the whole project, or for several sections, get their own row
      const projectBills = drilled ? [] : costsNotIn(bills, listedIds);
      setWorkBills(projectBills);
      if (projectBills.length > 0) {
        sectionExpenses.push({
          _id: 'work_bills_project',
          name: 'Work bills (whole project)',
          type: 'Contractor',
          totalExpense: costTotal(projectBills),
        });
      }

      console.log('   - Section expenses calculated:');
      sectionExpenses.forEach(section => {
        // Find the materials, labor, and equipment for this section to show breakdown
        const sectionMaterials = parsedMaterialUsed.filter(
          (material: any) => material.sectionId === section._id
        );
        const sectionLabors = parsedLabors.filter(
          (labor: any) => labor.sectionId === section._id
        );
        const sectionEquipments = parsedEquipments.filter(
          (equipment: any) => {
            const isActive = equipment.status === 'active' || !equipment.status;
            const hasSectionId = equipment.sectionId === section._id || equipment.projectSectionId === section._id;
            const hasNoSectionId = !equipment.sectionId && !equipment.projectSectionId;
            return isActive && (hasSectionId || hasNoSectionId);
          }
        );
        
        const materialCost = sectionMaterials.reduce((sum: number, m: any) => sum + costOf(m), 0);
        const laborCost = sectionLabors.reduce((sum: number, l: any) => sum + (l.totalCost || 0), 0);
        const equipmentCost = sectionEquipments.reduce((sum: number, e: any) => sum + (e.totalCost || e.cost || 0), 0);
        
        const icon = section.totalExpense > 0 ? '✅' : '⚠️';
        console.log(`     ${icon} ${section.name} (ID: ${section._id}): ₹${section.totalExpense} (Materials: ₹${materialCost}, Labor: ₹${laborCost}, Equipment: ₹${equipmentCost})`);
      });

      // Show all sections (even with 0 expense) to indicate available vs used
      // CRITICAL FIX: Filter to only show sections with actual expenses to avoid confusion
      const sectionsWithExpenses = sectionExpenses.filter(s => s.totalExpense > 0);
      
      console.log('\n📊 ========== SECTIONS SUMMARY ==========');
      console.log(`   - Total sections: ${sectionExpenses.length}`);
      console.log(`   - Sections with expenses: ${sectionsWithExpenses.length}`);
      console.log(`   - Sections without expenses: ${sectionExpenses.length - sectionsWithExpenses.length}`);
      
      if (sectionsWithExpenses.length === 0 && sectionExpenses.length > 0) {
        console.warn('\n⚠️ WARNING: All sections have ₹0 expenses!');
        console.warn('   This means materials/labor sectionIds do not match any section IDs');
        console.warn('   Section IDs in project:', sectionExpenses.map(s => s._id).join(', '));
        console.warn('   Material sectionIds:', [...new Set(parsedMaterialUsed.map((m: any) => m.sectionId))].join(', '));
        console.warn('   Labor sectionIds:', [...new Set(parsedLabors.map((l: any) => l.sectionId))].join(', '));
      }
      console.log('📊 ====================================\n');
      
      setSections(sectionsWithExpenses.length > 0 ? sectionsWithExpenses : sectionExpenses);

      // If we have expenses but no sections have them, it means sectionId doesn't match
      const totalSectionExpenses = sectionExpenses.reduce((sum, s) => sum + s.totalExpense, 0);
      const totalActualExpenses = usedTotal + laborTotal + equipmentTotal;
      
      if (totalActualExpenses > 0 && totalSectionExpenses === 0) {
        console.warn('⚠️ WARNING: Expenses exist but not assigned to any sections!');
        console.warn('   This means sectionId in materials/labor/equipment does not match section IDs');
        console.warn('   Section IDs:', parsedSections.map((s: any) => s._id || s.sectionId));
        console.warn('   Material sectionIds:', [...new Set(parsedMaterialUsed.map((m: any) => m.sectionId))]);
        console.warn('   Labor sectionIds:', [...new Set(parsedLabors.map((l: any) => l.sectionId))]);
        console.warn('   Equipment sectionIds:', [...new Set(parsedEquipments.map((e: any) => e.sectionId || e.projectSectionId))]);
      }

      // Check if equipment costs are missing despite having equipment data
      if (parsedEquipments.length > 0 && equipmentTotal === 0) {
        console.warn('⚠️ WARNING: Equipment data exists but total cost is ₹0!');
        console.warn('   Check if equipment items have totalCost or cost fields');
        console.warn('   Check if equipment status is "active"');
      }

      // Animate
      Animated.timing(fadeAnim, {
        toValue: 1,
        duration: 800,
        useNativeDriver: true,
      }).start();
    } catch (error) {
      console.error('Error loading section expenses:', error);
    } finally {
      setLoading(false);
    }
  };

  const totalExpense = sections.reduce((sum, section) => sum + section.totalExpense, 0);

  // Transform to pie data
  const pieData = sections.map((section, index) => ({
    key: section._id,
    value: section.totalExpense,
    svg: {
      fill: colors[index % colors.length].primary,
      gradientId: `gradient_${section._id}`,
    },
    name: section.name,
    formattedBudget: formatCurrency(section.totalExpense),
    percentage: ((section.totalExpense / totalExpense) * 100).toFixed(1),
    description: section._id === 'work_bills_project' ? 'Approved contractor work bills' : `${section.type} (Materials + Labor + Equipment)`,
  }));

  const legendData: LegendItem[] = pieData.map((item, index) => ({
    key: item.key,
    name: item.name,
    typed: item.key !== 'unallocated_stock' && item.key !== 'work_bills_project',
    value: item.formattedBudget,
    percentage: item.percentage,
    color: colors[index % colors.length].primary,
    description: item.description,
  }));

  const handleSectionPress = (sectionId: string, sectionName: string) => {
    console.log('\n🎯 ========== SECTION CLICKED ==========');
    console.log(`   - Clicked sectionId: ${sectionId}`);
    console.log(`   - Clicked sectionName: ${sectionName}`);
    console.log(`   - All sections in state:`, sections.map(s => ({ _id: s._id, name: s.name, expense: s.totalExpense })));
    
    if (sectionId === 'work_bills_project') {
      Alert.alert('Approved work bills', costLines(workBills));
      return;
    }

    if (sectionId === 'unallocated_stock') {
      router.push({
        pathname: '/material-available',
        params: {
          projectId,
          projectName,
        },
      });
      return;
    }

    const section = sections.find((s) => s._id === sectionId);
    if (section) {
      // Row house → drill into its buildings (this same screen, buildings as sections).
      if (isRowHouseType(section.type)) {
        const buildings = rowHouseBuildings[section._id] || [];
        console.log(`🏘️ Row house tapped → drilling into ${buildings.length} buildings`);
        router.push({
          pathname: '/analytics/project-sections-analytics',
          params: {
            projectId,
            projectName: `${projectName} · ${section.name}`,
            sections: JSON.stringify(buildings),
            drilled: '1',
            materialAvailable,
            materialUsed,
            labors: laborsData,
            equipments: JSON.stringify(parsedEquipments),
          },
        });
        return;
      }

      // CRITICAL: section._id already contains the correct sectionId
      // (set in line 265: _id: section.sectionId || section._id)
      // So we just use section._id directly, no need to extract again

      console.log('🔍 Project Sections - Navigating to mini-sections with data:', {
        sectionId: section._id,
        sectionName: section.name,
        sectionExpense: section.totalExpense,
        materialAvailable: materialAvailable ? 'Present' : 'Missing',
        materialUsed: materialUsed ? 'Present' : 'Missing',
        labors: laborsData ? 'Present' : 'Missing',
        equipments: equipmentsData ? 'Present' : 'Missing',
      });
      console.log('🎯 ======================================\n');
      
      router.push({
        pathname: '/analytics/mini-sections-analytics',
        params: {
          projectId,
          projectName,
          sectionId: section._id, // section._id already contains the correct sectionId
          sectionName: section.name,
          materialAvailable, // Pass materialAvailable to next level
          materialUsed,
          labors: laborsData,
          equipments: JSON.stringify(parsedEquipments), // Pass the fetched equipment data
        },
      });
    } else {
      console.error('❌ Section not found in sections array!');
      console.log('🎯 ======================================\n');
    }
  };

  return (
    <SafeAreaView style={styles.container}>
      <ScrollView style={styles.scrollView} showsVerticalScrollIndicator={false} stickyHeaderIndices={[0]}>
        {/* Header */}
        <View style={styles.header}>
          <View style={styles.headerLeft}>
            <TouchableOpacity onPress={() => router.back()} style={styles.backButton}>
              <Ionicons name="arrow-back" size={24} color={Colors.primaryText} />
            </TouchableOpacity>
            <View style={styles.projectInfo}>
              <Text style={styles.projectName}>{rawText(projectName)}</Text>
              <Text style={styles.projectSubtitle}>Expenses by Section (Materials + Labor + Equipment)</Text>
            </View>
          </View>
        </View>

        {/* Material, Labor & Equipment Status Summary */}
        <View style={styles.summaryCard}>
          <Text style={styles.summaryTitle}>Expenses Breakdown</Text>
          <View style={styles.summaryRow}>
            <View style={styles.summaryItem}>
              <View style={[styles.summaryDot, { backgroundColor: Colors.primary }]} />
              <Text style={styles.summaryLabel}>Materials Used</Text>
            </View>
            <Text style={styles.summaryValue}>{formatCurrency(totalUsed)}</Text>
          </View>
          <View style={styles.summaryRow}>
            <View style={styles.summaryItem}>
              <View style={[styles.summaryDot, { backgroundColor: Colors.warning }]} />
              <Text style={styles.summaryLabel}>Labor Costs</Text>
            </View>
            <Text style={styles.summaryValue}>{formatCurrency(totalLabor)}</Text>
          </View>
          <View style={styles.summaryRow}>
            <View style={styles.summaryItem}>
              <View style={[styles.summaryDot, { backgroundColor: Colors.primary }]} />
              <Text style={styles.summaryLabel}>Equipment Costs</Text>
            </View>
            <Text style={styles.summaryValue}>{formatCurrency(totalEquipment)}</Text>
          </View>
          <View style={[styles.summaryRow, styles.summaryTotal]}>
            <Text style={styles.summaryTotalLabel}>Total Expenses</Text>
            <Text style={styles.summaryTotalValue}>{formatCurrency(totalUsed + totalAvailable + totalLabor + totalEquipment)}</Text>
          </View>
          <View style={styles.summaryRow}>
            <View style={styles.summaryItem}>
              <View style={[styles.summaryDot, { backgroundColor: Colors.success }]} />
              <Text style={styles.summaryLabel}>Materials Available (Remaining)</Text>
            </View>
            <Text style={[styles.summaryValue, { color: totalAvailable > 0 ? Colors.successText : Colors.textSecondary }]}>
              {formatCurrency(totalAvailable)}
            </Text>
          </View>
        </View>

        {/* Stats */}
        <View style={styles.statsSection}>
          <View style={[styles.statBox, styles.statBoxPrimary]}>
            <Text style={styles.statValue}>{sections.filter(s => s.totalExpense > 0).length}</Text>
            <Text style={styles.statLabel}>Active Sections</Text>
          </View>
          <View style={[styles.statBox, styles.statBoxSecondary]}>
            <Text style={styles.statValue}>{formatCurrency(totalExpense)}</Text>
            <Text style={styles.statLabel}>Total Expenses</Text>
          </View>
        </View>

        {loading ? (
          <AnalyticsDashboardSkeleton />
        ) : sections.length === 0 ? (
          <View style={styles.emptyContainer}>
            <Ionicons name="layers-outline" size={64} color={Colors.textTertiary} />
            <Text style={styles.emptyTitle}>No Sections Found</Text>
            <Text style={styles.emptySubtitle}>
              This project doesn't have any sections yet
            </Text>
          </View>
        ) : (totalUsed + totalAvailable + totalLabor + totalEquipment) === 0 ? (
          <View style={styles.emptyContainer}>
            <Ionicons name="cube-outline" size={64} color={Colors.textTertiary} />
            <Text style={styles.emptyTitle}>No Expenses Recorded</Text>
            <Text style={styles.emptySubtitle}>
              No materials have been allocated, no labor has been added, and no equipment has been assigned yet.
              Start by importing materials, adding labor, or assigning equipment to see the breakdown.
            </Text>
            <View style={{ marginTop: 20, padding: 15, backgroundColor: Colors.warningBorder, borderRadius: 10 }}>
              <Text style={{ fontSize: 12, color: Colors.orangeText, textAlign: 'center' }}>
                Debug Info:{'\n'}
                Sections: {sections.length}{'\n'}
                Materials Imported: ₹{totalImported}{'\n'}
                Materials Used: ₹{totalUsed}{'\n'}
                Materials Available (Remaining): ₹{totalAvailable}{'\n'}
                Labor: ₹{totalLabor}{'\n'}
                Equipment: ₹{totalEquipment}{'\n'}
                Total Expenses: ₹{totalUsed + totalAvailable + totalLabor + totalEquipment}{'\n'}
                Sections with expenses: {sections.filter(s => s.totalExpense > 0).length}
              </Text>
            </View>
          </View>
        ) : (
          <Animated.View style={[styles.card, { opacity: fadeAnim }]}>
            <View style={styles.heading}>
              <Text style={styles.title}>Section Expenses</Text>
              <Text style={styles.subtitle}>Materials + Labor + Equipment by Section</Text>
            </View>

            <View style={styles.tapHint}>
              <Ionicons name="finger-print-outline" size={15} color={Colors.primaryText} />
              <Text style={styles.tapHintText}>Tap a section to view its slab expenses</Text>
            </View>

            <View style={styles.chartContainer}>
              <PieChart
                data={pieData.filter(p => p.value > 0)}
                colors={colors}
                size={280}
                enableAnimation={true}
                enableHover={true}
                labelType="amount"
                onSlicePress={handleSectionPress}
                centerContent={{
                  label: 'TOTAL EXPENSES',
                  value: formatCurrency(totalExpense),
                  subtitle: `${sections.filter(s => s.totalExpense > 0).length} Section${sections.filter(s => s.totalExpense > 0).length > 1 ? 's' : ''}`,
                }}
              />
            </View>

            <PieChartLegend
              items={legendData}
              onItemClick={handleSectionPress}
              showPercentage={true}
              showDescription={true}
              layout="vertical"
            />
          </Animated.View>
        )}
      </ScrollView>
    </SafeAreaView>
  );
};

export default ProjectSectionsAnalytics;

const styles = themed(() => (StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Colors.fill,
  },
  scrollView: {
    flex: 1,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingVertical: 16,
    backgroundColor: Colors.surface,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 8,
    elevation: 3,
    marginBottom: 10,
  },
  headerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
  },
  backButton: {
    padding: 8,
    marginRight: 12,
    borderRadius: 8,
    backgroundColor: Colors.fill,
  },
  projectInfo: {
    flex: 1,
  },
  projectName: {
    fontSize: 19,
    fontWeight: '700',
    color: Colors.textPrimary,
    marginBottom: 2,
  },
  projectSubtitle: {
    fontSize: 12,
    color: Colors.textSecondary,
    fontWeight: '500',
  },
  statsSection: {
    marginTop: 5,
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    marginBottom: 10,
  },
  statBox: {
    backgroundColor: Colors.surface,
    padding: 16,
    borderRadius: 16,
    alignItems: 'center',
    flex: 1,
    marginHorizontal: 5,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 5 },
    shadowOpacity: 0.06,
    shadowRadius: 15,
    elevation: 6,
  },
  statBoxPrimary: {
    borderWidth: 3,
    borderColor: Colors.border,
  },
  statBoxSecondary: {
    borderWidth: 3,
    borderColor: Colors.border,
  },
  statValue: {
    fontSize: 19,
    fontWeight: '700',
    color: Colors.textPrimary,
    marginBottom: 6,
  },
  statLabel: {
    fontSize: 11,
    color: Colors.textTertiary,
    fontWeight: '600',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
    textAlign: 'center',
  },
  card: {
    backgroundColor: Colors.surface,
    margin: 20,
    borderRadius: 24,
    padding: 25,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.08,
    shadowRadius: 25,
    elevation: 12,
  },
  heading: {
    alignItems: 'center',
  },
  title: {
    fontSize: 28,
    fontWeight: '700',
    color: Colors.textPrimary,
    letterSpacing: 1,
    marginBottom: 8,
  },
  subtitle: {
    fontSize: 14,
    color: Colors.textTertiary,
    fontWeight: '500',
  },
  chartContainer: {
    alignItems: 'center',
    marginVertical: 20,
  },
  tapHint: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    alignSelf: 'center',
    backgroundColor: Colors.primaryLight,
    borderWidth: 1,
    borderColor: Colors.primaryBorder,
    borderRadius: 99,
    paddingHorizontal: 16,
    paddingVertical: 7,
    marginTop: 12,
  },
  tapHintText: {
    fontSize: 13,
    fontWeight: '600',
    color: Colors.primaryText,
  },
  loadingContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingVertical: 100,
  },
  loadingText: {
    marginTop: 16,
    fontSize: 14,
    color: Colors.textSecondary,
    fontWeight: '500',
  },
  emptyContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingVertical: 100,
    paddingHorizontal: 42,
  },
  emptyTitle: {
    marginTop: 16,
    fontSize: 19,
    fontWeight: '700',
    color: Colors.textPrimary,
  },
  emptySubtitle: {
    marginTop: 8,
    fontSize: 14,
    color: Colors.textSecondary,
    textAlign: 'center',
    lineHeight: 20,
  },
  summaryCard: {
    backgroundColor: Colors.surface,
    marginHorizontal: 20,
    marginTop: 10,
    marginBottom: 10,
    borderRadius: 12,
    padding: 16,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 8,
    elevation: 3,
  },
  summaryTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: Colors.textPrimary,
    marginBottom: 12,
  },
  summaryRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 8,
  },
  summaryItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  summaryDot: {
    width: 12,
    height: 12,
    borderRadius: 6,
  },
  summaryLabel: {
    fontSize: 13,
    color: Colors.textSecondary,
    fontWeight: '500',
  },
  summaryValue: {
    fontSize: 14,
    color: Colors.textPrimary,
    fontWeight: '700',
  },
  summaryTotal: {
    borderTopWidth: 1,
    borderTopColor: Colors.border,
    marginTop: 8,
    paddingTop: 12,
  },
  summaryTotalLabel: {
    fontSize: 14,
    color: Colors.textPrimary,
    fontWeight: '700',
  },
  summaryTotalValue: {
    fontSize: 16,
    color: Colors.primaryText,
    fontWeight: '700',
  },
})));
