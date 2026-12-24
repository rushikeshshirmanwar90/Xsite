import { PieChartColors20 } from '@/components/PieChart';
import { projectData, sectionData } from '@/data/analytics';
import { PieSliceData } from '@/types/analytics';
import { Ionicons } from '@expo/vector-icons';
import { router, useLocalSearchParams } from 'expo-router';
import React, { useEffect, useRef, useState } from 'react';
import { rawText, Text } from '@/i18n/native';
import {
  Animated,
  Dimensions,
  Easing,
  ScrollView,
  StyleSheet,
  TouchableOpacity,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Svg, {
  Defs,
  FeGaussianBlur,
  Filter,
  G,
  LinearGradient,
  Path,
  Stop,
  Text as SvgText
} from 'react-native-svg';
import { Colors, themed } from '@/constants/theme';


const AnimatedPath = Animated.createAnimatedComponent(Path);
const AnimatedSvgText = Animated.createAnimatedComponent(SvgText);

const ProjectDetails: React.FC = () => {
  const [selectedSlice, setSelectedSlice] = useState<string | null>(null);
  const [hoveredSlice, setHoveredSlice] = useState<string | null>(null);
  const animatedValues = useRef<{ [key: string]: Animated.Value }>({}).current;
  const scaleAnimations = useRef<{ [key: string]: Animated.Value }>({}).current;
  const rotationAnim = useRef(new Animated.Value(0)).current;
  const fadeAnim = useRef(new Animated.Value(0)).current;

  const colors = PieChartColors20;

  // Utility functions
  const formatCurrency = (amount: number): string => {
    if (amount >= 10000000) {
      return `₹${(amount / 10000000).toFixed(1)}Cr`;
    } else if (amount >= 100000) {
      return `₹${(amount / 100000).toFixed(1)}L`;
    } else if (amount >= 1000) {
      return `₹${(amount / 1000).toFixed(1)}K`;
    }
    return `₹${amount}`;
  };

  // Calculate total budget from section data (not project data)
  const totalBudget = sectionData.reduce(
    (sum, section) => sum + section.budget,
    0
  );

  // Debug log for section budget validation
  console.log('Section Budget Validation:', {
    sections: sectionData.map(s => ({
      name: s.name,
      budget: s.budget
    })),
    totalBudget
  });

  // Initialize animations
  useEffect(() => {
    // Entry animation
    Animated.parallel([
      Animated.timing(fadeAnim, {
        toValue: 1,
        duration: 800,
        useNativeDriver: true,
      }),
      Animated.timing(rotationAnim, {
        toValue: 1,
        duration: 1200,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
    ]).start();
  }, []);

  const { width, height } = Dimensions.get('window');
  const size = Math.min(width - 60, height * 0.4);
  const center = size / 2;
  const outerRadius = size / 2 - 30;
  const innerRadius = outerRadius * 0.55; // Slightly smaller donut hole

  // Prepare enhanced data for pie chart
  const pieData: PieSliceData[] = sectionData.map((section, index) => {
    const value = section.budget;
    const percentage = ((value / totalBudget) * 100).toFixed(1);

    if (!animatedValues[section._id]) {
      animatedValues[section._id] = new Animated.Value(0);
      // Staggered animation for each slice
      Animated.timing(animatedValues[section._id], {
        toValue: 1,
        duration: 800,
        delay: index * 150,
        easing: Easing.out(Easing.back(1.5)),
        useNativeDriver: true,
      }).start();
    }

    if (!scaleAnimations[section._id]) {
      scaleAnimations[section._id] = new Animated.Value(1);
    }

    return {
      key: section._id,
      value: value,
      svg: {
        fill: colors[index % colors.length].primary,
        gradientId: `gradient_${section._id}`,
      },
      name: section.name,
      formattedBudget: formatCurrency(value),
      percentage: percentage,
    };
  });

  // Responsive font size for pie chart labels (smaller, less aggressive scaling)
  const pieLabelFontSize = Math.max(10, Math.round(size * 0.045));

  // Enhanced slice calculation with perfect alignment
  const calculatePieSlices = () => {
    let cumulativeAngle = -Math.PI / 2; // Start from top
    return pieData.map((item, index) => {
      const angle = (item.value / totalBudget) * 2 * Math.PI;
      const startAngle = cumulativeAngle;
      const endAngle = cumulativeAngle + angle;
      cumulativeAngle = endAngle;

      // Add small gap between slices
      const gap = 0.015; // Smaller gap for better visual
      const adjustedStartAngle = startAngle + gap / 2;
      const adjustedEndAngle = endAngle - gap / 2;

      const largeArcFlag = (adjustedEndAngle - adjustedStartAngle) > Math.PI ? 1 : 0;

      // Calculate path with hover effect consideration
      const calculatePath = (radiusMultiplier = 1, offsetX = 0, offsetY = 0) => {
        const adjustedOuterRadius = outerRadius * radiusMultiplier;
        const adjustedInnerRadius = innerRadius * radiusMultiplier;
        const adjustedCenter = { x: center + offsetX, y: center + offsetY };

        const x1 = adjustedCenter.x + adjustedOuterRadius * Math.cos(adjustedStartAngle);
        const y1 = adjustedCenter.y + adjustedOuterRadius * Math.sin(adjustedStartAngle);
        const x2 = adjustedCenter.x + adjustedOuterRadius * Math.cos(adjustedEndAngle);
        const y2 = adjustedCenter.y + adjustedOuterRadius * Math.sin(adjustedEndAngle);

        const x3 = adjustedCenter.x + adjustedInnerRadius * Math.cos(adjustedEndAngle);
        const y3 = adjustedCenter.y + adjustedInnerRadius * Math.sin(adjustedEndAngle);
        const x4 = adjustedCenter.x + adjustedInnerRadius * Math.cos(adjustedStartAngle);
        const y4 = adjustedCenter.y + adjustedInnerRadius * Math.sin(adjustedStartAngle);

        return [
          `M ${x1} ${y1}`,
          `A ${adjustedOuterRadius} ${adjustedOuterRadius} 0 ${largeArcFlag} 1 ${x2} ${y2}`,
          `L ${x3} ${y3}`,
          `A ${adjustedInnerRadius} ${adjustedInnerRadius} 0 ${largeArcFlag} 0 ${x4} ${y4}`,
          'Z',
        ].join(' ');
      };

      // Calculate label position - perfect center of the slice arc
      const midAngle = (startAngle + endAngle) / 2;
      const labelRadius = (outerRadius + innerRadius) / 2;
      const labelX = center + labelRadius * Math.cos(midAngle);
      const labelY = center + labelRadius * Math.sin(midAngle) + 3; // Small offset for visual centering

      // Calculate hover offset for explosion effect
      const hoverOffset = {
        x: Math.cos(midAngle) * 8,
        y: Math.sin(midAngle) * 8,
      };

      return {
        ...item,
        pathData: calculatePath(),
        hoveredPathData: calculatePath(1, hoverOffset.x, hoverOffset.y),
        startAngle: adjustedStartAngle,
        endAngle: adjustedEndAngle,
        midAngle,
        labelX,
        labelY,
      };
    });
  };

  const slices = calculatePieSlices();

  const handleSlicePress = (sectionId: string, sectionName: string) => {
    // Enhanced animation with spring effect
    Animated.sequence([
      Animated.spring(scaleAnimations[sectionId], {
        toValue: 1.1,
        friction: 3,
        tension: 40,
        useNativeDriver: true,
      }),
      Animated.spring(scaleAnimations[sectionId], {
        toValue: 1,
        friction: 3,
        tension: 40,
        useNativeDriver: true,
      }),
    ]).start();

    setSelectedSlice(sectionId);

    const project = projectData.find(p => p._id === sectionId);

    const payload = {
      sectionId,
      sectionName
    }

    router.push({
      pathname: '/section_details/[data]',
      params: { data: JSON.stringify(payload) },
    });

  };

  const { data } = useLocalSearchParams();
  const info = JSON.parse(Array.isArray(data) ? data[0] ?? '' : data ?? '');

  return (
    <ScrollView style={styles.container} showsVerticalScrollIndicator={false}>
      <SafeAreaView>

        <View style={styles.header}>
          <View style={styles.headerLeft}>
            <TouchableOpacity onPress={() => { router.back() }} style={styles.backButton} activeOpacity={0.7}>
              <Ionicons name="arrow-back" size={24} color={Colors.textPrimary} />
            </TouchableOpacity>
            <View style={styles.projectInfo}>
              <Text style={styles.projectName}>{rawText(info.projectName)}</Text>
            </View>
          </View>
        </View>

        <Animated.View style={[styles.card, { opacity: fadeAnim }]}>
          <View style={styles.heading}>
            <Text style={styles.title}>{rawText(info.projectName)}</Text>
            <Text style={styles.subtitle}>Financial Overview</Text>
          </View>

          <View style={styles.chartContainer}>
            <Svg width={size} height={size}>
              <Defs>
                {/* Gradients for each slice */}
                {slices.map((slice, index) => (
                  <LinearGradient
                    key={slice.svg.gradientId}
                    id={slice.svg.gradientId}
                    x1="0%"
                    y1="0%"
                    x2="100%"
                    y2="100%"
                  >
                    <Stop offset="0%" stopColor={colors[index % colors.length].primary} />
                    <Stop offset="100%" stopColor={colors[index % colors.length].secondary} />
                  </LinearGradient>
                ))}
                {/* Shadow filter */}
                <Filter id="shadow" x="-50%" y="-50%" width="200%" height="200%">
                  <FeGaussianBlur in="SourceAlpha" stdDeviation="2" />
                </Filter>
              </Defs>
              <G>
                {slices.map((slice) => (
                  <G key={slice.key}>
                    {/* Shadow layer */}
                    <Path
                      d={slice.pathData}
                      fill="rgba(0,0,0,0.08)"
                      transform="translate(1, 2)"
                    />
                    {/* Main slice */}
                    <AnimatedPath
                      d={hoveredSlice === slice.key ? slice.hoveredPathData : slice.pathData}
                      fill={slice.svg.fill}
                      stroke="#FFFFFF"
                      strokeWidth="3"
                      onPress={() => handleSlicePress(slice.key, slice.name)}
                      opacity={animatedValues[slice.key]}
                    />
                  </G>
                ))}
                {/* Render amount labels on top layer for better visibility */}
                {slices.map((slice) => (
                  <G key={`label-${slice.key}`}>
                    <AnimatedSvgText
                      x={slice.labelX}
                      y={slice.labelY}
                      fill="white"
                      fontSize={pieLabelFontSize}
                      fontWeight="bold"
                      textAnchor="middle"
                      alignmentBaseline="middle"
                      opacity={animatedValues[slice.key]}
                      onPress={() => handleSlicePress(slice.key, slice.name)}
                    >
                      {slice.formattedBudget}
                    </AnimatedSvgText>
                  </G>
                ))}
              </G>
            </Svg>

            {/* Enhanced center content */}
            <View style={styles.centerContent}>
              <Text style={styles.centerLabel}>TOTAL BUDGET</Text>
              <Text style={styles.centerValue}>{formatCurrency(totalBudget)}</Text>
            </View>
          </View>

          {/* Enhanced Legend */}
          <View style={styles.legendContainer}>
            {pieData.map((item, index) => {
              const project = projectData.find(p => p._id === item.key);
              const isSelected = selectedSlice === item.key;

              return (
                <TouchableOpacity
                  key={item.key}
                  style={[
                    styles.legendItem,
                    isSelected && styles.legendItemSelected,
                  ]}
                  onPress={() => handleSlicePress(item.key, item.name)}
                  activeOpacity={0.7}
                >
                  <View style={styles.legendLeft}>
                    <View
                      style={[
                        styles.legendDot,
                        {
                          backgroundColor: colors[index % colors.length].primary,
                          borderColor: colors[index % colors.length].secondary,
                        },
                      ]}
                    />
                    <View style={styles.legendTextContainer}>
                      <View style={styles.legendTitleRow}>
                        <Text style={styles.legendTitle}>{rawText(item.name)}</Text>
                      </View>
                      <Text style={styles.legendSubtitle}>
                        <Text style={{ fontWeight: '700', fontSize: 15 }} > {item.formattedBudget} </Text>  • <Text style={{ fontWeight: '600', fontSize: 15 }} > {item.percentage}% </Text>
                      </Text>
                      {project?.description && (
                        <Text style={styles.legendDescription}>{rawText(project.description)}</Text>
                      )}
                    </View>
                  </View>
                  <View style={styles.legendRight}>
                    <Text style={styles.arrowIcon}>›</Text>
                  </View>
                </TouchableOpacity>
              );
            })}
          </View>
        </Animated.View>
      </SafeAreaView>
    </ScrollView>
  );
};

export default ProjectDetails;

const styles = themed(() => (StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Colors.fill,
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
    letterSpacing: 3,
    marginBottom: 8,
  },
  subtitle: {
    fontSize: 14,
    color: Colors.textTertiary,
    fontWeight: '500',
  },
  chartContainer: {
    alignItems: 'center',
    position: 'relative',
  },
  centerContent: {
    position: 'absolute',
    top: '50%',
    left: '50%',
    transform: [{ translateX: -75 }, { translateY: -35 }],
    alignItems: 'center',
    width: 150,
  },
  centerLabel: {
    fontSize: 12,
    color: Colors.textTertiary,
    fontWeight: '600',
    textAlign: 'center',
    letterSpacing: 1,
    marginBottom: 5,
  },
  centerValue: {
    fontSize: 28,
    fontWeight: '700',
    color: Colors.textPrimary,
    textAlign: 'center',
    marginBottom: 8,
  },
  centerProjects: {
    fontSize: 14,
    color: Colors.textSecondary,
    fontWeight: '500',
  },
  legendContainer: {
    marginTop: 30,
  },
  legendItem: {
    marginBottom: 16,
    backgroundColor: Colors.background,
    borderRadius: 12,
    padding: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderWidth: 1,
    borderColor: Colors.border,
  },
  legendItemSelected: {
    backgroundColor: Colors.fill,
    borderColor: Colors.border,
  },
  legendLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
  },
  legendDot: {
    width: 14,
    height: 14,
    borderRadius: 7,
    marginRight: 16,
    borderWidth: 2,
  },
  legendTextContainer: {
    flex: 1,
  },
  legendTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 4,
  },
  legendTitle: {
    fontSize: 16,
    fontWeight: '600',
    color: Colors.textPrimary,
    marginRight: 8,
  },
  statusBadge: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 10,
  },
  statusText: {
    fontSize: 11,
    color: Colors.onPrimary,
    fontWeight: '600',
  },
  legendSubtitle: {
    fontSize: 14,
    color: Colors.textSecondary,
    marginBottom: 4,
  },
  legendDescription: {
    fontSize: 12,
    color: Colors.textTertiary,
    fontStyle: 'italic',
  },
  legendRight: {
    marginLeft: 10,
  },
  arrowIcon: {
    fontSize: 22,
    color: Colors.textTertiary,
  },
  statsSection: {
    marginTop: 5,
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  statBox: {
    backgroundColor: Colors.surface,
    padding: 8,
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
  statBoxTertiary: {
    borderWidth: 3,
    borderColor: Colors.warning,
  },
  statIcon: {
    marginBottom: 8,
  },
  statEmoji: {
    fontSize: 22,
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
  insightsCard: {
    backgroundColor: Colors.surface,
    marginHorizontal: 20,
    marginBottom: 30,
    borderRadius: 16,
    padding: 20,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 5 },
    shadowOpacity: 0.06,
    shadowRadius: 15,
    elevation: 6,
  },
  insightsTitle: {
    fontSize: 19,
    fontWeight: '600',
    color: Colors.textPrimary,
    marginBottom: 16,
  },
  insightItem: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: Colors.border,
  },
  insightLabel: {
    fontSize: 14,
    color: Colors.textSecondary,
    fontWeight: '500',
  },
  insightValue: {
    fontSize: 14,
    color: Colors.textPrimary,
    fontWeight: '600',
  },

  header: {
    alignItems: 'center',
    backgroundColor: Colors.surface,
    height: 60
  },

  headerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
  },
  backButton: {
    padding: 8,
    marginRight: 12,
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


})));