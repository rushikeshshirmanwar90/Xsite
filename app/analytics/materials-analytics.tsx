// Level 4: Materials List for Mini-Section
import { IconRowCardListSkeleton } from '@/components/common/IconRowCardSkeleton';
import PieChart, { PieChartColors20 } from '@/components/PieChart';
import PieChartLegend, { LegendItem } from '@/components/PieChartLegend';
import { getClientId } from '@/functions/clientId';
import { getProject } from '@/functions/project';
import { formatCurrency } from '@/utils/analytics';
import { Ionicons } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import React, { useEffect, useState } from 'react';
import { rawText, Text } from '@/i18n/native';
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

interface MaterialUsed {
  _id: string;
  name: string;
  qnt: number;
  unit: string;
  cost?: number;
  totalCost?: number;
  specs: Record<string, any>;
  addedAt?: string;
  createdAt?: string;
}

interface LaborUsed {
  _id?: string;
  type: string;
  category: string;
  count: number;
  perLaborCost: number;
  totalCost: number;
  status?: string;
  addedAt?: Date;
  notes?: string;
  workDate?: Date;
  miniSectionId?: string;
  miniSectionName?: string;
  sectionId?: string;
}

const MaterialsAnalytics: React.FC = () => {
  const router = useRouter();
  const params = useLocalSearchParams();
  const projectId = params.projectId as string;
  const projectName = params.projectName as string;
  const sectionName = params.sectionName as string;
  const miniSectionId = params.miniSectionId as string;
  const miniSectionName = params.miniSectionName as string;
  const materialUsed = params.materialUsed as string;

  const fadeAnim = React.useRef(new Animated.Value(0)).current;
  const colors = PieChartColors20;

  const [materials, setMaterials] = useState<MaterialUsed[]>([]);
  const [labors, setLabors] = useState<LaborUsed[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeTab, setActiveTab] = useState<'materials' | 'labor'>('materials');

  useEffect(() => {
    loadMaterials();
  }, [miniSectionId, materialUsed, projectId]);

  // Helper function to consolidate materials with same name and specs
  const consolidateMaterials = (materials: MaterialUsed[]): MaterialUsed[] => {
    const consolidated: { [key: string]: MaterialUsed } = {};

    materials.forEach(material => {
      // Create a unique key based on name and specs
      const specsKey = JSON.stringify(material.specs || {});
      const key = `${material.name.toLowerCase()}-${specsKey}`;

      if (consolidated[key]) {
        // Merge with existing material
        consolidated[key] = {
          ...consolidated[key],
          qnt: consolidated[key].qnt + material.qnt,
          totalCost: (consolidated[key].totalCost || consolidated[key].cost || 0) + (material.totalCost || material.cost || 0),
          cost: undefined, // Clear individual cost since we're using totalCost
          // Keep the earliest date
          addedAt: consolidated[key].addedAt && material.addedAt 
            ? (new Date(consolidated[key].addedAt!) < new Date(material.addedAt!) 
               ? consolidated[key].addedAt 
               : material.addedAt)
            : consolidated[key].addedAt || material.addedAt,
          createdAt: consolidated[key].createdAt && material.createdAt 
            ? (new Date(consolidated[key].createdAt!) < new Date(material.createdAt!) 
               ? consolidated[key].createdAt 
               : material.createdAt)
            : consolidated[key].createdAt || material.createdAt,
        };
      } else {
        // Add new material
        consolidated[key] = {
          ...material,
          totalCost: material.totalCost || material.cost || 0,
          cost: undefined, // Clear individual cost since we're using totalCost
        };
      }
    });

    return Object.values(consolidated);
  };

  // Helper function to consolidate labors with same category and type
  const consolidateLabors = (labors: LaborUsed[]): LaborUsed[] => {
    const consolidated: { [key: string]: LaborUsed } = {};

    labors.forEach(labor => {
      // Create a unique key based on category and type
      const key = `${labor.category.toLowerCase()}-${labor.type.toLowerCase()}`;

      if (consolidated[key]) {
        // Merge with existing labor
        const existingLabor = consolidated[key];
        const totalCount = existingLabor.count + labor.count;
        const totalCost = existingLabor.totalCost + labor.totalCost;
        
        // Calculate weighted average per labor cost
        const weightedPerLaborCost = totalCost / totalCount;

        consolidated[key] = {
          ...consolidated[key],
          count: totalCount,
          totalCost: totalCost,
          perLaborCost: weightedPerLaborCost,
          // Keep the earliest date
          addedAt: consolidated[key].addedAt && labor.addedAt 
            ? (new Date(consolidated[key].addedAt!) < new Date(labor.addedAt!) 
               ? consolidated[key].addedAt 
               : labor.addedAt)
            : consolidated[key].addedAt || labor.addedAt,
          workDate: consolidated[key].workDate && labor.workDate 
            ? (new Date(consolidated[key].workDate!) < new Date(labor.workDate!) 
               ? consolidated[key].workDate 
               : labor.workDate)
            : consolidated[key].workDate || labor.workDate,
          // Combine notes if they exist
          notes: consolidated[key].notes && labor.notes 
            ? `${consolidated[key].notes}; ${labor.notes}`
            : consolidated[key].notes || labor.notes,
        };
      } else {
        // Add new labor
        consolidated[key] = { ...labor };
      }
    });

    return Object.values(consolidated);
  };

  const loadMaterials = async () => {
    try {
      setLoading(true);

      const parsedMaterialUsed = materialUsed
        ? JSON.parse(Array.isArray(materialUsed) ? materialUsed[0] : materialUsed)
        : [];

      // Filter materials for this mini-section
      const miniSectionMaterials = parsedMaterialUsed.filter(
        (material: any) => material.miniSectionId === miniSectionId
      );

      // Consolidate materials with same name and specs
      const consolidatedMaterials = consolidateMaterials(miniSectionMaterials);

      // Get clientId and fetch project data to get Labors field
      const clientId = await getClientId();
      if (!clientId) {
        console.error('❌ No clientId found');
        setMaterials(consolidatedMaterials);
        setLabors([]);
        return;
      }

      const projectData = await getProject(projectId, clientId);
      const projectLabors = projectData?.Labors || [];

      // Filter labors for this mini-section
      const miniSectionLabors = projectLabors.filter(
        (labor: any) => labor.miniSectionId === miniSectionId
      );

      // Consolidate labors with same category and type
      const consolidatedLabors = consolidateLabors(miniSectionLabors);

      setMaterials(consolidatedMaterials);
      setLabors(consolidatedLabors);

      // Animate
      Animated.timing(fadeAnim, {
        toValue: 1,
        duration: 600,
        useNativeDriver: true,
      }).start();
    } catch (error) {
      console.error('Error loading materials and labors:', error);
    } finally {
      setLoading(false);
    }
  };

  const totalExpense = materials.reduce((sum, material) => sum + (material.totalCost || 0), 0);
  const totalLaborExpense = labors.reduce((sum, labor) => sum + (labor.totalCost || 0), 0);
  const grandTotal = totalExpense + totalLaborExpense;

  // Sort materials by cost (highest first) for pie chart
  const sortedMaterials = [...materials].sort((a, b) => (b.totalCost || 0) - (a.totalCost || 0));
  
  // Transform materials to pie data
  const materialPieData = sortedMaterials.map((material, index) => ({
    key: material._id || `material_${index}`,
    value: material.totalCost || 0,
    svg: {
      fill: colors[index % colors.length].primary,
      gradientId: `gradient_${material._id || index}`,
    },
    name: material.name,
    formattedBudget: formatCurrency(material.totalCost || 0),
    percentage: ((material.totalCost || 0) / totalExpense * 100).toFixed(1),
    description: `${material.qnt} ${material.unit}`,
  }));

  // Create legend data for materials
  const materialLegendData: LegendItem[] = materialPieData.map((item, index) => ({
    key: item.key,
    name: item.name,
    typed: true,
    value: item.formattedBudget,
    percentage: item.percentage,
    color: colors[index % colors.length].primary,
    description: item.description,
  }));

  // Sort labors by cost (highest first) for pie chart
  const sortedLabors = [...labors].sort((a, b) => b.totalCost - a.totalCost);
  
  // Transform labors to pie data
  const laborPieData = sortedLabors.map((labor, index) => ({
    key: labor._id || `labor_${index}`,
    value: labor.totalCost,
    svg: {
      fill: colors[index % colors.length].primary,
      gradientId: `gradient_${labor._id || index}`,
    },
    name: `${labor.category} - ${labor.type}`,
    formattedBudget: formatCurrency(labor.totalCost),
    percentage: (labor.totalCost / totalLaborExpense * 100).toFixed(1),
    description: `${labor.count} laborer${labor.count !== 1 ? 's' : ''}`,
  }));

  // Create legend data for labors
  const laborLegendData: LegendItem[] = laborPieData.map((item, index) => ({
    key: item.key,
    name: item.name,
    value: item.formattedBudget,
    percentage: item.percentage,
    color: colors[index % colors.length].primary,
    description: item.description,
  }));

  const getMaterialIcon = (materialName: string) => {
    const name = materialName.toLowerCase();
    if (name.includes('cement')) return 'cube-outline';
    if (name.includes('brick')) return 'square-outline';
    if (name.includes('steel') || name.includes('rod')) return 'barbell-outline';
    if (name.includes('sand')) return 'layers-outline';
    if (name.includes('paint')) return 'color-palette-outline';
    if (name.includes('tile')) return 'grid-outline';
    if (name.includes('pipe')) return 'ellipse-outline';
    if (name.includes('wood')) return 'leaf-outline';
    return 'cube-outline';
  };

  const getMaterialColor = (materialName: string) => {
    const name = materialName.toLowerCase();
    if (name.includes('cement')) return Colors.primary;
    if (name.includes('brick')) return Colors.error;
    if (name.includes('steel') || name.includes('rod')) return Colors.textSecondary;
    if (name.includes('sand')) return Colors.warning;
    if (name.includes('paint')) return Colors.pink;
    if (name.includes('tile')) return Colors.teal;
    if (name.includes('pipe')) return Colors.primary;
    if (name.includes('wood')) return Colors.success;
    return Colors.primary;
  };

  const getLaborIconAndColor = (category: string) => {
    const categoryLower = category.toLowerCase();
    
    if (categoryLower.includes('civil') || categoryLower.includes('structural')) {
      return { icon: 'hammer-outline', color: Colors.errorText };
    }
    if (categoryLower.includes('electrical')) {
      return { icon: 'flash-outline', color: Colors.warningText };
    }
    if (categoryLower.includes('plumbing') || categoryLower.includes('sanitary')) {
      return { icon: 'water-outline', color: Colors.primaryText };
    }
    if (categoryLower.includes('finishing')) {
      return { icon: 'brush-outline', color: Colors.pinkText };
    }
    if (categoryLower.includes('hvac') || categoryLower.includes('mechanical')) {
      return { icon: 'thermometer-outline', color: Colors.orangeText };
    }
    if (categoryLower.includes('fire') || categoryLower.includes('safety')) {
      return { icon: 'flame-outline', color: Colors.errorText };
    }
    if (categoryLower.includes('external') || categoryLower.includes('infrastructure')) {
      return { icon: 'leaf-outline', color: Colors.successText };
    }
    if (categoryLower.includes('waterproofing') || categoryLower.includes('treatment')) {
      return { icon: 'shield-outline', color: Colors.successText };
    }
    if (categoryLower.includes('management') || categoryLower.includes('support')) {
      return { icon: 'people-outline', color: Colors.primaryText };
    }
    if (categoryLower.includes('equipment') || categoryLower.includes('operator')) {
      return { icon: 'car-outline', color: Colors.orangeText };
    }
    if (categoryLower.includes('security') || categoryLower.includes('housekeeping')) {
      return { icon: 'shield-checkmark-outline', color: Colors.textPrimary };
    }
    
    return { icon: 'person-outline', color: Colors.textSecondary };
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
              <Text style={styles.projectName}>{rawText(miniSectionName)}</Text>
              <Text style={styles.projectSubtitle}>Materials Used</Text>
            </View>
          </View>
        </View>

        {/* Breadcrumb */}
        <View style={styles.breadcrumb}>
          <Text style={styles.breadcrumbText}>{rawText(projectName)}</Text>
          <Ionicons name="chevron-forward" size={14} color={Colors.textTertiary} />
          <Text style={styles.breadcrumbText}>{rawText(sectionName)}</Text>
          <Ionicons name="chevron-forward" size={14} color={Colors.textTertiary} />
          <Text style={styles.breadcrumbTextActive}>{rawText(miniSectionName)}</Text>
        </View>

        {/* Total Expense Card */}
        <View style={styles.totalCard}>
          <View style={styles.totalIconContainer}>
            <Ionicons name="receipt-outline" size={24} color={Colors.successText} />
          </View>
          <View style={styles.totalInfo}>
            <Text style={styles.totalLabel}>TOTAL EXPENSE</Text>
            <Text style={styles.totalValue}>{formatCurrency(grandTotal)}</Text>
            <Text style={styles.totalSubtext}>
              {materials.length} material{materials.length !== 1 ? 's' : ''} • {labors.length} labor{labors.length !== 1 ? 's' : ''}
            </Text>
          </View>
        </View>

        {/* Expense Breakdown */}
        {(materials.length > 0 || labors.length > 0) && (
          <View style={styles.breakdownContainer}>
            <View style={styles.breakdownCard}>
              <TouchableOpacity 
                style={[styles.breakdownItem, activeTab === 'materials' && styles.breakdownItemActive]}
                onPress={() => setActiveTab('materials')}
              >
                <View style={styles.breakdownIconContainer}>
                  <Ionicons name="cube-outline" size={20} color={Colors.primaryText} />
                </View>
                <View style={styles.breakdownInfo}>
                  <Text style={styles.breakdownLabel}>Materials</Text>
                  <Text style={styles.breakdownValue}>{formatCurrency(totalExpense)}</Text>
                </View>
              </TouchableOpacity>
              <TouchableOpacity 
                style={[styles.breakdownItem, activeTab === 'labor' && styles.breakdownItemActive]}
                onPress={() => setActiveTab('labor')}
              >
                <View style={styles.breakdownIconContainer}>
                  <Ionicons name="people-outline" size={20} color={Colors.warningText} />
                </View>
                <View style={styles.breakdownInfo}>
                  <Text style={styles.breakdownLabel}>Labor</Text>
                  <Text style={styles.breakdownValue}>{formatCurrency(totalLaborExpense)}</Text>
                </View>
              </TouchableOpacity>
            </View>
          </View>
        )}

        {loading ? (
          <View style={{ paddingHorizontal: 20, paddingTop: 8 }}>
            <IconRowCardListSkeleton count={4} />
          </View>
        ) : materials.length === 0 && labors.length === 0 ? (
          <View style={styles.emptyContainer}>
            <Ionicons name="cube-outline" size={64} color={Colors.textTertiary} />
            <Text style={styles.emptyTitle}>No Data Available</Text>
            <Text style={styles.emptySubtitle}>
              No materials or labor have been used in this slab yet
            </Text>
          </View>
        ) : (
          <Animated.View style={[styles.contentContainer, { opacity: fadeAnim }]}>
            {/* Materials Section */}
            {activeTab === 'materials' && materials.length > 0 && (
              <View style={styles.sectionContainer}>
                {/* Material Cards */}
                <Text style={styles.sectionTitle}>Materials Breakdown</Text>
                {sortedMaterials.map((material, index) => (
                  <View key={material._id || index} style={styles.materialCard}>
                    <View style={styles.materialHeader}>
                      <View
                        style={[
                          styles.materialIconContainer,
                          { backgroundColor: `${getMaterialColor(material.name)}20` },
                        ]}
                      >
                        <Ionicons
                          name={getMaterialIcon(material.name) as any}
                          size={24}
                          color={getMaterialColor(material.name)}
                        />
                      </View>
                      <View style={styles.materialInfo}>
                        <Text style={styles.materialName}>{rawText(material.name)}</Text>
                        <Text style={styles.materialQuantity}>
                          {material.qnt} {material.unit}
                        </Text>
                      </View>
                      <View style={styles.materialCostContainer}>
                        <Text style={styles.materialCost}>{formatCurrency(material.totalCost || 0)}</Text>
                        <Text style={styles.materialCostLabel}>Total Cost</Text>
                      </View>
                    </View>

                    {/* Specs */}
                    {material.specs && Object.keys(material.specs).length > 0 && (
                      <View style={styles.specsContainer}>
                        <Text style={styles.specsTitle}>Specifications:</Text>
                        {Object.entries(material.specs).map(([key, value]) => (
                          <View key={key} style={styles.specRow}>
                            <Text style={styles.specKey}>{key}:</Text>
                            <Text style={styles.specValue}>{String(value)}</Text>
                          </View>
                        ))}
                      </View>
                    )}

                    {/* Date */}
                    {(material.addedAt || material.createdAt) && (
                      <View style={styles.dateContainer}>
                        <Ionicons name="calendar-outline" size={14} color={Colors.textTertiary} />
                        <Text style={styles.dateText}>
                          Added: {new Date(material.addedAt || material.createdAt!).toLocaleDateString()}
                        </Text>
                      </View>
                    )}
                  </View>
                ))}
              </View>
            )}

            {/* Labor Section */}
            {activeTab === 'labor' && labors.length > 0 && (
              <View style={styles.sectionContainer}>
                {/* Labor Cards */}
                <Text style={styles.sectionTitle}>Labor Breakdown</Text>
                {sortedLabors.map((labor, index) => {
                  const { icon, color } = getLaborIconAndColor(labor.category);
                  return (
                    <View key={labor._id || index} style={styles.laborCard}>
                      <View style={styles.laborHeader}>
                        <View
                          style={[
                            styles.laborIconContainer,
                            { backgroundColor: `${color}20` },
                          ]}
                        >
                          <Ionicons
                            name={icon as any}
                            size={24}
                            color={color}
                          />
                        </View>
                        <View style={styles.laborInfo}>
                          <Text style={styles.laborCategory}>{labor.category}</Text>
                          <Text style={styles.laborType}>{labor.type}</Text>
                          <Text style={styles.laborDetails}>
                            {labor.count} laborer{labor.count !== 1 ? 's' : ''} • {formatCurrency(labor.perLaborCost)}/day avg
                          </Text>
                        </View>
                        <View style={styles.laborCostContainer}>
                          <Text style={styles.laborCost}>{formatCurrency(labor.totalCost)}</Text>
                          <Text style={styles.laborCostLabel}>Total Cost</Text>
                        </View>
                      </View>

                      {/* Notes */}
                      {labor.notes && (
                        <View style={styles.notesContainer}>
                          <Text style={styles.notesTitle}>Notes:</Text>
                          <Text style={styles.notesText}>{rawText(labor.notes)}</Text>
                        </View>
                      )}

                      {/* Date */}
                      {(labor.addedAt || labor.workDate) && (
                        <View style={styles.dateContainer}>
                          <Ionicons name="calendar-outline" size={14} color={Colors.textTertiary} />
                          <Text style={styles.dateText}>
                            Added: {new Date(labor.addedAt || labor.workDate!).toLocaleDateString()}
                          </Text>
                        </View>
                      )}
                    </View>
                  );
                })}
              </View>
            )}

            {/* Empty State for Active Tab */}
            {((activeTab === 'materials' && materials.length === 0) || 
              (activeTab === 'labor' && labors.length === 0)) && (
              <View style={styles.emptyTabContainer}>
                <Ionicons 
                  name={activeTab === 'materials' ? 'cube-outline' : 'people-outline'} 
                  size={64} 
                  color={Colors.textTertiary} 
                />
                <Text style={styles.emptyTitle}>
                  No {activeTab === 'materials' ? 'Materials' : 'Labor'} Data
                </Text>
                <Text style={styles.emptySubtitle}>
                  No {activeTab === 'materials' ? 'materials have been used' : 'labor has been assigned'} in this slab yet
                </Text>
              </View>
            )}
          </Animated.View>
        )}
      </ScrollView>
    </SafeAreaView>
  );
};

export default MaterialsAnalytics;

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
  breadcrumb: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingVertical: 12,
    backgroundColor: Colors.background,
    gap: 6,
    flexWrap: 'wrap',
  },
  breadcrumbText: {
    fontSize: 11,
    color: Colors.textTertiary,
    fontWeight: '500',
  },
  breadcrumbTextActive: {
    fontSize: 11,
    color: Colors.primaryText,
    fontWeight: '600',
  },
  totalCard: {
    flexDirection: 'row',
    backgroundColor: Colors.surface,
    margin: 20,
    padding: 20,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: Colors.border,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.04,
    shadowRadius: 8,
    elevation: 2,
  },
  totalIconContainer: {
    width: 48,
    height: 48,
    borderRadius: 10,
    backgroundColor: Colors.successLight,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 16,
  },
  totalInfo: {
    flex: 1,
    justifyContent: 'center',
  },
  totalLabel: {
    fontSize: 12,
    color: Colors.textSecondary,
    fontWeight: '600',
    marginBottom: 6,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  totalValue: {
    fontSize: 22,
    fontWeight: '700',
    color: Colors.successText,
    marginBottom: 4,
  },
  totalSubtext: {
    fontSize: 12,
    color: Colors.textTertiary,
    fontWeight: '500',
  },
  breakdownContainer: {
    paddingHorizontal: 20,
    marginBottom: 10,
  },
  breakdownCard: {
    backgroundColor: Colors.surface,
    borderRadius: 12,
    padding: 16,
    borderWidth: 1,
    borderColor: Colors.border,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.04,
    shadowRadius: 8,
    elevation: 2,
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  breakdownItem: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
    padding: 8,
    borderRadius: 8,
    marginHorizontal: 4,
  },
  breakdownItemActive: {
    backgroundColor: Colors.fill,
    borderWidth: 1,
    borderColor: Colors.border,
  },
  breakdownIconContainer: {
    width: 36,
    height: 36,
    borderRadius: 8,
    backgroundColor: Colors.background,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 12,
  },
  breakdownInfo: {
    flex: 1,
  },
  breakdownLabel: {
    fontSize: 12,
    color: Colors.textSecondary,
    fontWeight: '500',
    marginBottom: 2,
  },
  breakdownValue: {
    fontSize: 16,
    fontWeight: '700',
    color: Colors.textPrimary,
  },
  contentContainer: {
    paddingHorizontal: 20,
    paddingBottom: 20,
  },
  sectionContainer: {
    marginBottom: 26,
  },
  chartCard: {
    backgroundColor: Colors.surface,
    borderRadius: 16,
    padding: 20,
    marginBottom: 26,
    borderWidth: 1,
    borderColor: Colors.border,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.05,
    shadowRadius: 12,
    elevation: 3,
  },
  chartHeading: {
    alignItems: 'center',
    marginBottom: 16,
  },
  chartTitle: {
    fontSize: 19,
    fontWeight: '700',
    color: Colors.textPrimary,
    marginBottom: 4,
  },
  chartSubtitle: {
    fontSize: 13,
    color: Colors.textSecondary,
    fontWeight: '500',
  },
  chartContainer: {
    alignItems: 'center',
    marginVertical: 16,
  },
  materialsContainer: {
    paddingHorizontal: 20,
    paddingBottom: 20,
  },
  sectionTitle: {
    fontSize: 19,
    fontWeight: '700',
    color: Colors.textPrimary,
    marginBottom: 16,
  },
  materialCard: {
    backgroundColor: Colors.surface,
    borderRadius: 12,
    padding: 16,
    marginBottom: 12,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 8,
    elevation: 3,
  },
  materialHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 12,
  },
  materialIconContainer: {
    width: 48,
    height: 48,
    borderRadius: 12,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 12,
  },
  materialInfo: {
    flex: 1,
  },
  materialName: {
    fontSize: 16,
    fontWeight: '700',
    color: Colors.textPrimary,
    marginBottom: 4,
  },
  materialQuantity: {
    fontSize: 13,
    color: Colors.textSecondary,
    fontWeight: '500',
  },
  materialCostContainer: {
    alignItems: 'flex-end',
  },
  materialCost: {
    fontSize: 19,
    fontWeight: '700',
    color: Colors.successText,
    marginBottom: 2,
  },
  materialCostLabel: {
    fontSize: 11,
    color: Colors.textTertiary,
    fontWeight: '600',
    textTransform: 'uppercase',
  },
  specsContainer: {
    backgroundColor: Colors.background,
    padding: 12,
    borderRadius: 8,
    marginBottom: 8,
  },
  specsTitle: {
    fontSize: 12,
    fontWeight: '700',
    color: Colors.textSecondary,
    marginBottom: 8,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  specRow: {
    flexDirection: 'row',
    marginBottom: 4,
  },
  specKey: {
    fontSize: 12,
    color: Colors.textSecondary,
    fontWeight: '600',
    marginRight: 8,
    textTransform: 'capitalize',
  },
  specValue: {
    fontSize: 12,
    color: Colors.textPrimary,
    fontWeight: '500',
    flex: 1,
  },
  dateContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  dateText: {
    fontSize: 11,
    color: Colors.textTertiary,
    fontWeight: '500',
  },
  laborCard: {
    backgroundColor: Colors.surface,
    borderRadius: 12,
    padding: 16,
    marginBottom: 12,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 8,
    elevation: 3,
  },
  laborHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 12,
  },
  laborIconContainer: {
    width: 48,
    height: 48,
    borderRadius: 12,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 12,
  },
  laborInfo: {
    flex: 1,
  },
  laborCategory: {
    fontSize: 16,
    fontWeight: '700',
    color: Colors.textPrimary,
    marginBottom: 2,
  },
  laborType: {
    fontSize: 14,
    color: Colors.textSecondary,
    fontWeight: '500',
    marginBottom: 4,
  },
  laborDetails: {
    fontSize: 12,
    color: Colors.textTertiary,
    fontWeight: '500',
  },
  laborCostContainer: {
    alignItems: 'flex-end',
  },
  laborCost: {
    fontSize: 19,
    fontWeight: '700',
    color: Colors.warningText,
    marginBottom: 2,
  },
  laborCostLabel: {
    fontSize: 11,
    color: Colors.textTertiary,
    fontWeight: '600',
    textTransform: 'uppercase',
  },
  notesContainer: {
    backgroundColor: Colors.background,
    padding: 12,
    borderRadius: 8,
    marginBottom: 8,
  },
  notesTitle: {
    fontSize: 12,
    fontWeight: '700',
    color: Colors.textSecondary,
    marginBottom: 6,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  notesText: {
    fontSize: 12,
    color: Colors.textPrimary,
    fontWeight: '500',
    lineHeight: 16,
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
  emptyTabContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingVertical: 60,
    paddingHorizontal: 42,
  },
})));
