import { Ionicons } from '@expo/vector-icons';
import React, { useRef } from 'react';
import { Text } from '@/i18n/native';
import { ScrollView, StyleSheet, TextStyle, TouchableOpacity, View, ViewStyle } from 'react-native';
import AddedMaterialsList from './AddedMaterialsList';
import MaterialDetailsForm from './MaterialDetailsForm';
import MaterialSpecifications from './MaterialSpecifications';
import MaterialTemplateSelector from './MaterialTemplateSelector';
import { sharedStyles } from './styles';
import { CustomSpec, InternalMaterial, MaterialFormData } from './types';
import { Colors, themed } from '@/constants/theme';

interface AddMaterialsStepProps {
  addedMaterials: InternalMaterial[];
  formData: MaterialFormData;
  selectedTemplateKey: string | null;
  customSpecs: CustomSpec[];
  specFields: string[];
  editingMaterialIndex: number | null;
  showUnitDropdown: boolean;
  showSpecDropdown: string | null;
  showAddForm: boolean;
  scrollViewRef?: React.RefObject<ScrollView>;
  onTemplateSelect: (templateKey: string) => void;
  onInputChange: (field: string, value: string) => void;
  onSpecChange: (field: string, value: string | number) => void;
  onToggleUnitDropdown: () => void;
  onToggleSpecDropdown: (field: string) => void;
  onAddSpecClick: () => void;
  onRemoveCustomSpec: (index: number) => void;
  onAddMaterial: () => void;
  onEditMaterial: (index: number) => void;
  onRemoveMaterial: (index: number) => void;
  onCancelEdit: () => void;
  onClose: () => void;
  vendorSuggestions?: string[];
}

const AddMaterialsStep: React.FC<AddMaterialsStepProps> = ({
  addedMaterials,
  formData,
  selectedTemplateKey,
  customSpecs,
  specFields,
  editingMaterialIndex,
  showUnitDropdown,
  showSpecDropdown,
  showAddForm,
  scrollViewRef: externalScrollViewRef,
  onTemplateSelect,
  onInputChange,
  onSpecChange,
  onToggleUnitDropdown,
  onToggleSpecDropdown,
  onAddSpecClick,
  onRemoveCustomSpec,
  onAddMaterial,
  onEditMaterial,
  onRemoveMaterial,
  onCancelEdit,
  onClose,
  vendorSuggestions = [],
}) => {
  const internalScrollViewRef = useRef<ScrollView>(null);
  const scrollViewRef = externalScrollViewRef || internalScrollViewRef;

  return (
    <ScrollView
      ref={scrollViewRef}
      showsVerticalScrollIndicator={false}
      contentContainerStyle={[sharedStyles.formScrollContent, { paddingBottom: 120 }]}
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag"
    >
      <View style={sharedStyles.formHeader}>
        <Text style={sharedStyles.formTitle}>
          {editingMaterialIndex !== null ? 'Edit Material Entry' : 'Add Purchase Material'}
        </Text>
        <TouchableOpacity onPress={onClose} activeOpacity={0.7}>
          <Text style={sharedStyles.closeButton}>✕</Text>
        </TouchableOpacity>
      </View>

      {/* Editing Mode Banner */}
      {editingMaterialIndex !== null && (
        <View style={styles.editingBanner}>
          <Ionicons name="create" size={16} color={Colors.warningText} />
          <Text style={styles.editingBannerText}>
            Editing material #{editingMaterialIndex + 1}
          </Text>
        </View>
      )}

      <AddedMaterialsList
        materials={addedMaterials}
        editingIndex={editingMaterialIndex}
        onEdit={onEditMaterial}
        onRemove={onRemoveMaterial}
      />

      {/* Show empty state message when no materials and form is hidden */}
      {!showAddForm && addedMaterials.length === 0 && (
        <View style={styles.emptyStateContainer}>
          <Ionicons name="cube-outline" size={48} color={Colors.textTertiary} />
          <Text style={styles.emptyStateTitle}>No Materials Added Yet</Text>
          <Text style={styles.emptyStateDescription}>
            Start by adding your first material using the form below
          </Text>
        </View>
      )}

      {/* Show form when showAddForm is true */}
      {showAddForm && (
        <>
          <MaterialTemplateSelector
            selectedTemplateKey={selectedTemplateKey}
            onSelectTemplate={onTemplateSelect}
          />

          <MaterialDetailsForm
            formData={formData}
            onInputChange={onInputChange}
            showUnitDropdown={showUnitDropdown}
            onToggleUnitDropdown={onToggleUnitDropdown}
            vendorSuggestions={vendorSuggestions}
          />

          <MaterialSpecifications
            specFields={specFields}
            formData={formData}
            customSpecs={customSpecs}
            showSpecDropdown={showSpecDropdown}
            onSpecChange={onSpecChange}
            onToggleSpecDropdown={onToggleSpecDropdown}
            onAddSpecClick={onAddSpecClick}
            onRemoveCustomSpec={onRemoveCustomSpec}
          />

          <View style={styles.formButtonContainer}>
            {editingMaterialIndex !== null ? (
              // Editing mode: Show Update and Cancel buttons
              <View style={styles.editingButtonsContainer}>
                <TouchableOpacity
                  style={styles.cancelEditButton}
                  onPress={onCancelEdit}
                  activeOpacity={0.8}
                >
                  <Ionicons name="close" size={20} color={Colors.errorText} style={{ marginRight: 8 }} />
                  <Text style={styles.cancelEditButtonText}>Cancel</Text>
                </TouchableOpacity>
                
                <TouchableOpacity
                  style={styles.updateMaterialButton}
                  onPress={onAddMaterial}
                  activeOpacity={0.8}
                >
                  <Ionicons name="checkmark-circle" size={20} color={Colors.onPrimary} style={{ marginRight: 8 }} />
                  <Text style={styles.updateMaterialButtonText}>Update Material</Text>
                </TouchableOpacity>
              </View>
            ) : (
              // Adding mode: Show regular Add button
              <TouchableOpacity
                style={styles.addMaterialButton}
                onPress={onAddMaterial}
                activeOpacity={0.8}
              >
                <Text style={styles.addMaterialButtonText}>Next</Text>
                <Ionicons name="arrow-forward" size={20} color={Colors.onPrimary} style={{ marginLeft: 8 }} />
              </TouchableOpacity>
            )}
          </View>
        </>
      )}
    </ScrollView>
  );
};

type Styles = {
  [key: string]: ViewStyle | TextStyle | any;
};

const styles = themed(() => (StyleSheet.create<Styles>({
  formButtonContainer: {
    marginTop: 8,
  },
  addMaterialButton: {
    backgroundColor: Colors.primary,
    borderRadius: 10,
    padding: 16,
    alignItems: 'center' as const,
    flexDirection: 'row' as const,
    justifyContent: 'center' as const,
    shadowColor: '#3A78B5',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 8,
    elevation: 4,
  },
  addMaterialButtonText: {
    color: Colors.onPrimary,
    fontSize: 16,
    fontWeight: '600' as const,
  },
  emptyStateContainer: {
    alignItems: 'center' as const,
    paddingVertical: 32,
    paddingHorizontal: 20,
  },
  emptyStateTitle: {
    fontSize: 19,
    fontWeight: '600' as const,
    color: Colors.textPrimary,
    marginTop: 12,
    marginBottom: 8,
  },
  emptyStateDescription: {
    fontSize: 14,
    color: Colors.textSecondary,
    textAlign: 'center' as const,
    lineHeight: 20,
  },
  editingBanner: {
    backgroundColor: Colors.warningBorder,
    borderColor: Colors.warning,
    borderWidth: 1,
    borderRadius: 8,
    paddingVertical: 8,
    paddingHorizontal: 12,
    marginHorizontal: 20,
    marginBottom: 16,
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    gap: 8,
  },
  editingBannerText: {
    fontSize: 14,
    color: Colors.orangeText,
    fontWeight: '500' as const,
  },
  editingButtonsContainer: {
    flexDirection: 'row' as const,
    gap: 12,
  },
  cancelEditButton: {
    backgroundColor: Colors.errorLight,
    borderColor: Colors.error,
    borderWidth: 1,
    borderRadius: 10,
    paddingVertical: 16,
    paddingHorizontal: 20,
    alignItems: 'center' as const,
    flexDirection: 'row' as const,
    justifyContent: 'center' as const,
    flex: 1,
  },
  cancelEditButtonText: {
    color: Colors.errorText,
    fontSize: 16,
    fontWeight: '600' as const,
  },
  updateMaterialButton: {
    backgroundColor: Colors.success,
    borderRadius: 10,
    paddingVertical: 16,
    paddingHorizontal: 20,
    alignItems: 'center' as const,
    flexDirection: 'row' as const,
    justifyContent: 'center' as const,
    shadowColor: '#10B981',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 8,
    elevation: 4,
    flex: 1,
  },
  updateMaterialButtonText: {
    color: Colors.onPrimary,
    fontSize: 16,
    fontWeight: '600' as const,
  },
})));

export default AddMaterialsStep;
