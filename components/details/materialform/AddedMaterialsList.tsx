import { Edit, Trash2 } from 'lucide-react-native';
import React from 'react';
import { rawText, Text } from '@/i18n/native';
import { StyleSheet, TextStyle, TouchableOpacity, View, ViewStyle } from 'react-native';
import { sharedStyles } from './styles';
import { InternalMaterial } from './types';
import { Colors, themed } from '@/constants/theme';

interface AddedMaterialsListProps {
  materials: InternalMaterial[];
  editingIndex: number | null;
  onEdit: (index: number) => void;
  onRemove: (index: number) => void;
}

const AddedMaterialsList: React.FC<AddedMaterialsListProps> = ({
  materials,
  editingIndex,
  onEdit,
  onRemove,
}) => {
  if (materials.length === 0) return null;

  return (
    <View style={styles.addedMaterialsSection}>
      <Text style={sharedStyles.sectionLabel}>
        Added Materials ({materials.length}) {editingIndex !== null && '(Editing)'}
      </Text>
      {materials.map((material, index) => (
        <View
          key={material.id}
          style={[
            styles.addedMaterialItem,
            editingIndex === index && styles.editingMaterialItem,
          ]}
        >
          <Text style={styles.materialIcon}>
            {editingIndex === index ? '✏️' : '✓'}
          </Text>
          <View style={styles.addedMaterialInfo}>
            <Text style={styles.addedMaterialName}>{rawText(material.name)}</Text>
            <Text style={styles.addedMaterialDetails}>
              {material.quantity} {material.unit} • ₹{material.perUnitCost.toLocaleString('en-IN')} {/* ✅ UPDATED: Use perUnitCost */}
            </Text>
            {Object.keys(material.specs).length > 0 && (
              <View style={styles.materialSpecsPreview}>
                <Text style={styles.materialSpecsTitle}>Specifications:</Text>
                {Object.entries(material.specs).map(([key, value]) => (
                  <Text key={key} style={styles.materialSpecItem}>
                    • {key}: {value}
                  </Text>
                ))}
              </View>
            )}
          </View>
          <View style={styles.materialActionButtons}>
            <TouchableOpacity
              style={styles.editMaterialButton}
              onPress={() => onEdit(index)}
              activeOpacity={0.7}
            >
              <Text style={styles.actionButtonText}> <Edit size={16} color={Colors.primaryText} /> </Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.removeMaterialButton}
              onPress={() => onRemove(index)}
              activeOpacity={0.7}
            >
              <Text style={styles.actionButtonText}> <Trash2 size={16} color={Colors.errorText} /> </Text>
            </TouchableOpacity>
          </View>
        </View>
      ))}
    </View>
  );
};

type Styles = {
  [key: string]: ViewStyle | TextStyle | any;
};

const styles = themed(() => (StyleSheet.create<Styles>({
  addedMaterialsSection: {
    marginBottom: 26,
    backgroundColor: Colors.surface,
    borderRadius: 12,
    padding: 16,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 8,
    elevation: 2,
  },
  addedMaterialItem: {
    flexDirection: 'row' as const,
    backgroundColor: Colors.fill,
    borderRadius: 10,
    padding: 12,
    marginBottom: 10,
    borderWidth: 2,
    borderColor: 'transparent',
  },
  editingMaterialItem: {
    borderColor: Colors.primary,
    backgroundColor: Colors.primaryLight,
  },
  materialIcon: {
    fontSize: 19,
    marginRight: 12,
  },
  addedMaterialInfo: {
    flex: 1,
  },
  addedMaterialName: {
    fontSize: 16,
    fontWeight: '600' as const,
    color: Colors.textPrimary,
    marginBottom: 4,
  },
  addedMaterialDetails: {
    fontSize: 14,
    color: Colors.textSecondary,
    marginBottom: 8,
  },
  materialSpecsPreview: {
    marginTop: 8,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: Colors.border,
  },
  materialSpecsTitle: {
    fontSize: 12,
    fontWeight: '600' as const,
    color: Colors.textSecondary,
    marginBottom: 4,
  },
  materialSpecItem: {
    fontSize: 12,
    color: Colors.textSecondary,
    marginLeft: 8,
    marginTop: 2,
  },
  materialActionButtons: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    gap: 8,
  },
  editMaterialButton: {
    padding: 8,
    backgroundColor: Colors.primaryBorder,
    borderRadius: 6,
  },
  removeMaterialButton: {
    padding: 8,
    backgroundColor: Colors.errorLight,
    borderRadius: 6,
  },
  actionButtonText: {
    fontSize: 16,
  },
})));

export default AddedMaterialsList;
