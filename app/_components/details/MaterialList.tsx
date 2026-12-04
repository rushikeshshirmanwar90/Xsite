import React, { useRef, useEffect } from 'react';
import { View, Text, Animated, StyleSheet, TouchableOpacity, ScrollView } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import MaterialCard from './MaterialCard';
import { Material } from '@/types/material';
import { MaterialTab } from '../types/common';
import { Colors, themed } from '@/constants/theme';

interface MaterialListProps {
  materials: Material[];
  activeTab: MaterialTab;
  onMaterialPress: (material: Material) => void;
  onAddPress: () => void;
  totalCost: number;
}

const MaterialList: React.FC<MaterialListProps> = ({
  materials,
  activeTab,
  onMaterialPress,
  onAddPress,
  totalCost,
}) => {
  const fadeAnim = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    Animated.timing(fadeAnim, {
      toValue: 1,
      duration: 300,
      useNativeDriver: true,
    }).start();
  }, [materials]);

  const formatPrice = (price: number) => {
    return `₹${price.toLocaleString('en-IN')}`;
  };

  if (materials.length === 0) {
    return (
      <View style={styles.emptyContainer}>
        <Ionicons name="cube-outline" size={48} color={Colors.textTertiary} />
        <Text style={styles.emptyText}>
          {activeTab === 'imported' 
            ? 'No materials imported yet' 
            : 'No materials used yet'}
        </Text>
        <Text style={styles.emptySubtext}>
          {activeTab === 'imported' 
            ? 'Tap the + button to add your first material' 
            : 'Materials will appear here after they are used'}
        </Text>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <ScrollView 
        style={styles.scrollView}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        {/* Summary Card */}
        <View style={styles.summaryCard}>
          <View style={styles.summaryRow}>
            <Text style={styles.summaryLabel}>
              {activeTab === 'imported' ? 'Total Imported' : 'Total Used'}:
            </Text>
            <Text style={styles.summaryValue}>
              {materials.length} {materials.length === 1 ? 'item' : 'items'}
            </Text>
          </View>
          <View style={styles.summaryRow}>
            <Text style={styles.summaryLabel}>Total Cost:</Text>
            <Text style={[styles.summaryValue, styles.totalCost]}>
              {formatPrice(totalCost)}
            </Text>
          </View>
        </View>

        {/* Materials List */}
        {materials.map((material, index) => (
          <Animated.View 
            key={`${material.id}-${index}`}
            style={{
              opacity: fadeAnim,
              transform: [
                {
                  translateY: fadeAnim.interpolate({
                    inputRange: [0, 1],
                    outputRange: [20, 0],
                  }),
                },
              ],
            }}
          >
            <MaterialCard
              material={material}
              activeTab={activeTab}
              onPress={() => onMaterialPress(material)}
            />
          </Animated.View>
        ))}
      </ScrollView>

      {/* Floating Action Button */}
      <TouchableOpacity
        style={styles.fab}
        onPress={onAddPress}
        activeOpacity={0.8}
      >
        <Ionicons name="add" size={28} color={Colors.onPrimary} />
      </TouchableOpacity>
    </View>
  );
};

const styles = themed(() => (StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Colors.background,
  },
  scrollView: {
    flex: 1,
  },
  scrollContent: {
    padding: 16,
    paddingBottom: 80, // Extra space for the FAB
  },
  emptyContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 26,
  },
  emptyText: {
    fontSize: 19,
    fontWeight: '600',
    color: Colors.textSecondary,
    marginTop: 16,
    textAlign: 'center',
  },
  emptySubtext: {
    fontSize: 14,
    color: Colors.textTertiary,
    marginTop: 8,
    textAlign: 'center',
    lineHeight: 20,
  },
  summaryCard: {
    backgroundColor: Colors.surface,
    borderRadius: 12,
    padding: 16,
    marginBottom: 16,
    elevation: 2,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 3,
  },
  summaryRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  summaryLabel: {
    fontSize: 14,
    color: Colors.textSecondary,
  },
  summaryValue: {
    fontSize: 16,
    fontWeight: '600',
    color: Colors.textPrimary,
  },
  totalCost: {
    color: Colors.successText,
  },
  fab: {
    position: 'absolute',
    right: 24,
    bottom: 24,
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: Colors.primary,
    justifyContent: 'center',
    alignItems: 'center',
    elevation: 4,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.2,
    shadowRadius: 4,
  },
})));

export default React.memo(MaterialList);
