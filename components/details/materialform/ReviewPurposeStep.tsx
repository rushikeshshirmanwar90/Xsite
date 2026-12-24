import { ArrowLeft, Edit, MessageSquare, Package, Trash2, X } from 'lucide-react-native';
import { Ionicons } from '@expo/vector-icons';
import React from 'react';
import { rawText, Text, TextInput } from '@/i18n/native';
import { Image, ScrollView, StyleSheet, TextStyle, TouchableOpacity, View, ViewStyle } from 'react-native';
import { sharedStyles } from './styles';
import { InternalMaterial } from './types';
import { MaterialSiteImage } from '@/utils/locationPhoto';
import { Colors, themed } from '@/constants/theme';

interface ReviewPurposeStepProps {
  addedMaterials: InternalMaterial[];
  materialImages?: MaterialSiteImage[];
  purposeMessage: string;
  onPurposeChange: (text: string) => void;
  onBack: () => void;
  onClose: () => void;
  onEditMaterial: (index: number) => void;
  onRemoveMaterial: (index: number) => void;
  onSubmit?: () => void;
}

const ReviewPurposeStep: React.FC<ReviewPurposeStepProps> = ({
  addedMaterials,
  materialImages = [],
  purposeMessage,
  onPurposeChange,
  onBack,
  onClose,
  onEditMaterial,
  onRemoveMaterial,
  onSubmit,
}) => {
  // Safety check - if no materials, show error state
  if (!addedMaterials || addedMaterials.length === 0) {
    return (
      <View style={styles.container}>
        {/* Header */}
        <View style={styles.headerContainer}>
          <Text style={sharedStyles.formTitle}>Review & Purpose</Text>
          <TouchableOpacity onPress={onClose} activeOpacity={0.7} style={styles.closeButtonContainer}>
            <X size={24} color={Colors.textSecondary} />
          </TouchableOpacity>
        </View>

        {/* Error State */}
        <View style={styles.errorContainer}>
          <Package size={64} color={Colors.errorText} />
          <Text style={styles.errorTitle}>No Materials Added</Text>
          <Text style={styles.errorDescription}>
            You need to add at least one material before proceeding to review.
          </Text>
          <TouchableOpacity
            style={styles.backToAddButton}
            onPress={onBack}
            activeOpacity={0.7}
          >
            <ArrowLeft size={16} color={Colors.onPrimary} />
            <Text style={styles.backToAddButtonText}>Back to Add Materials</Text>
          </TouchableOpacity>
        </View>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      {/* Header */}
      <View style={styles.headerContainer}>
        <Text style={sharedStyles.formTitle}>Review & Purpose</Text>
        <TouchableOpacity onPress={onClose} activeOpacity={0.7} style={styles.closeButtonContainer}>
          <X size={24} color={Colors.textSecondary} />
        </TouchableOpacity>
      </View>

      {/* Scrollable Content */}
      <ScrollView
        style={styles.scrollView}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={true}
        keyboardShouldPersistTaps="handled"
        nestedScrollEnabled={true}
        scrollEnabled={true}
      >
          {/* Review Section */}
          <View style={styles.reviewSection}>
          <View style={styles.reviewTitleContainer}>
            <Package size={20} color={Colors.textPrimary} />
            <Text style={styles.reviewTitle}>Materials Summary</Text>
          </View>
          <Text style={styles.reviewCount}>
            {addedMaterials.length} Material{addedMaterials.length > 1 ? 's' : ''} Added
          </Text>

          <View style={styles.reviewMaterialsContainer}>
            {addedMaterials.map((material, index) => (
              <View key={material.id} style={styles.reviewMaterialCard}>
                <View style={styles.reviewMaterialHeader}>
                  <Text style={styles.reviewMaterialNumber}>#{index + 1}</Text>
                  <Text style={styles.reviewMaterialName}>{rawText(material.name)}</Text>
                  <View style={styles.reviewActionButtons}>
                    <TouchableOpacity
                      style={styles.reviewEditButton}
                      onPress={() => {
                        onEditMaterial(index);
                        onBack();
                      }}
                      activeOpacity={0.7}
                    >
                      <Edit size={16} color={Colors.primaryText} />
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={styles.reviewRemoveButton}
                      onPress={() => onRemoveMaterial(index)}
                      activeOpacity={0.7}
                    >
                      <Trash2 size={16} color={Colors.errorText} />
                    </TouchableOpacity>
                  </View>
                </View>
                <View style={styles.reviewMaterialDetails}>
                  <View style={styles.reviewDetailRow}>
                    <Text style={styles.reviewDetailLabel}>Quantity:</Text>
                    <Text style={styles.reviewDetailValue}>
                      {material.quantity} {material.unit}
                    </Text>
                  </View>
                  <View style={styles.reviewDetailRow}>
                    <Text style={styles.reviewDetailLabel}>Cost:</Text>
                    <Text style={styles.reviewDetailValue}>
                      ₹{material.perUnitCost.toLocaleString('en-IN')} {/* ✅ UPDATED: Use perUnitCost */}
                    </Text>
                  </View>
                  {Object.keys(material.specs).length > 0 && (
                    <View style={styles.reviewSpecsSection}>
                      <Text style={styles.reviewSpecsTitle}>Specifications:</Text>
                      {Object.entries(material.specs).map(([key, value]) => (
                        <View key={key} style={styles.reviewSpecRow}>
                          <Text style={styles.reviewSpecKey}>• {key}:</Text>
                          <Text style={styles.reviewSpecValue}>{value}</Text>
                        </View>
                      ))}
                    </View>
                  )}
                </View>
              </View>
            ))}
          </View>
        </View>

        {/* Material Site Photos Preview (if any) */}
        {materialImages && materialImages.length > 0 && (
          <View style={styles.reviewSection}>
            <View style={styles.reviewTitleContainer}>
              <Ionicons name="camera" size={18} color={Colors.textPrimary} />
              <Text style={styles.reviewTitle}>Material Site Photos ({materialImages.length})</Text>
            </View>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginTop: 10 }}>
              <View style={{ flexDirection: 'row', gap: 10 }}>
                {materialImages.map((img, i) => (
                  <View key={img.url || i} style={styles.photoThumbCard}>
                    <Image
                      source={{ uri: img.localUri || img.url }}
                      style={styles.photoThumbImg}
                      resizeMode="cover"
                    />
                    <View style={styles.photoThumbBadge}>
                      <Ionicons name="location" size={10} color={Colors.onPrimary} />
                      <Text style={styles.photoThumbBadgeText} numberOfLines={1}>
                        {rawText(img.location?.address) || 'Geotagged'}
                      </Text>
                    </View>
                  </View>
                ))}
              </View>
            </ScrollView>
          </View>
        )}

        {/* Purpose Section */}
        <View style={styles.purposeSection}>
          <View style={styles.purposeTitleContainer}>
            <MessageSquare size={18} color={Colors.textPrimary} />
            <Text style={styles.purposeTitle}>What are these materials needed for? *</Text>
          </View>
          <Text style={styles.purposeSubtitle}>Please describe the purpose or project (required)</Text>
          <TextInput
            style={styles.purposeInput}
            placeholder="e.g., Construction of residential building, Renovation project, etc."
            value={purposeMessage}
            onChangeText={onPurposeChange}
            multiline
            numberOfLines={4}
            textAlignVertical="top"
            placeholderTextColor={Colors.textTertiary}
            selectionColor={Colors.primaryText}
            autoCorrect={true}
            autoCapitalize="sentences"
          />
        </View>

        {/* Back Button at bottom of scroll */}
        <View style={styles.backButtonContainer}>
          <TouchableOpacity
            style={styles.backButtonInline}
            onPress={onBack}
            activeOpacity={0.7}
          >
            <ArrowLeft size={16} color={Colors.primaryText} />
            <Text style={styles.backButtonInlineText}>Back to Edit Materials</Text>
          </TouchableOpacity>
        </View>

        {/* Extra padding at bottom for floating button */}
        <View style={{ height: 140 }} />
      </ScrollView>
    </View>
  );
};

type Styles = {
  [key: string]: ViewStyle | TextStyle | any;
};

const styles = themed(() => (StyleSheet.create<Styles>({
  container: {
    flex: 1,
    backgroundColor: Colors.background,
  },
  headerContainer: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingVertical: 16,
    backgroundColor: Colors.surface,
    borderBottomWidth: 1,
    borderBottomColor: Colors.border,
    elevation: 2,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 3,
  },
  closeButtonContainer: {
    padding: 8,
    borderRadius: 8,
    backgroundColor: Colors.fill,
  },
  scrollView: {
    flex: 1,
  },
  scrollContent: {
    flexGrow: 1,
    paddingHorizontal: 20,
    paddingTop: 20,
    paddingBottom: 20,
  },
  backButtonContainer: {
    marginTop: 20,
    marginBottom: 10,
  },
  reviewTitleContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 8,
  },
  purposeTitleContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 6,
  },
  reviewSection: {
    backgroundColor: Colors.surface,
    borderRadius: 12,
    padding: 20,
    marginBottom: 20,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 8,
    elevation: 2,
  },
  reviewMaterialsContainer: {
    marginBottom: 10,
  },
  reviewTitle: {
    fontSize: 19,
    fontWeight: '700',
    color: Colors.textPrimary,
  },
  reviewCount: {
    fontSize: 14,
    color: Colors.textSecondary,
    marginBottom: 20,
    fontWeight: '500',
  },
  reviewMaterialCard: {
    backgroundColor: Colors.background,
    borderRadius: 10,
    padding: 16,
    marginBottom: 12,
    borderLeftWidth: 4,
    borderLeftColor: Colors.primary,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.1,
    shadowRadius: 4,
    elevation: 2,
  },
  reviewMaterialHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 12,
    gap: 8,
  },
  reviewMaterialNumber: {
    backgroundColor: Colors.primary,
    color: Colors.onPrimary,
    fontSize: 12,
    fontWeight: '700',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
  },
  reviewMaterialName: {
    fontSize: 19,
    fontWeight: '600',
    color: Colors.textPrimary,
    flex: 1,
  },
  reviewActionButtons: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  reviewEditButton: {
    padding: 8,
    backgroundColor: Colors.primaryBorder,
    borderRadius: 8,
    justifyContent: 'center',
    alignItems: 'center',
    width: 32,
    height: 32,
  },
  reviewRemoveButton: {
    padding: 8,
    backgroundColor: Colors.errorLight,
    borderRadius: 8,
    justifyContent: 'center',
    alignItems: 'center',
    width: 32,
    height: 32,
  },
  reviewMaterialDetails: {
    gap: 8,
  },
  reviewDetailRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  reviewDetailLabel: {
    fontSize: 14,
    color: Colors.textSecondary,
    fontWeight: '500',
  },
  reviewDetailValue: {
    fontSize: 14,
    color: Colors.textPrimary,
    fontWeight: '600',
  },
  reviewSpecsSection: {
    marginTop: 8,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: Colors.border,
  },
  reviewSpecsTitle: {
    fontSize: 13,
    fontWeight: '600',
    color: Colors.textSecondary,
    marginBottom: 6,
  },
  reviewSpecRow: {
    flexDirection: 'row',
    marginTop: 4,
    gap: 8,
  },
  reviewSpecKey: {
    fontSize: 13,
    color: Colors.textSecondary,
  },
  reviewSpecValue: {
    fontSize: 13,
    color: Colors.textPrimary,
    fontWeight: '500',
    flex: 1,
  },
  purposeSection: {
    backgroundColor: Colors.surface,
    borderRadius: 12,
    padding: 20,
    marginBottom: 20,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 8,
    elevation: 2,
  },
  purposeTitle: {
    fontSize: 19,
    fontWeight: '700',
    color: Colors.textPrimary,
  },
  purposeSubtitle: {
    fontSize: 14,
    color: Colors.textSecondary,
    marginBottom: 16,
  },
  purposeInput: {
    backgroundColor: Colors.surface,
    borderWidth: 2,
    borderColor: Colors.border,
    borderRadius: 8,
    padding: 16,
    fontSize: 16,
    color: Colors.textPrimary,
    minHeight: 120,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 2,
    elevation: 1,
    fontWeight: '400',
    // Fix text visibility issues
    textAlignVertical: 'top',
    includeFontPadding: false,
    textDecorationLine: 'none',
  },
  backButton: {
    backgroundColor: Colors.primary,
    borderRadius: 12,
    padding: 16,
    alignItems: 'center',
    borderWidth: 2,
    borderColor: Colors.primary,
    flexDirection: 'row',
    justifyContent: 'center',
    gap: 8,
    shadowColor: '#3A78B5',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.2,
    shadowRadius: 8,
    elevation: 4,
    minHeight: 56,
  },
  backButtonText: {
    color: Colors.onPrimary,
    fontSize: 16,
    fontWeight: '600',
  },
  backButtonInline: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 8,
    paddingHorizontal: 12,
    backgroundColor: 'rgba(59, 130, 246, 0.1)',
    borderRadius: 8,
    borderWidth: 1,
    borderColor: 'rgba(59, 130, 246, 0.2)',
    gap: 6,
    alignSelf: 'flex-start',
  },
  backButtonInlineText: {
    fontSize: 14,
    fontWeight: '500',
    color: Colors.primaryText,
  },
  // Error state styles
  errorContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 42,
  },
  errorTitle: {
    fontSize: 22,
    fontWeight: '700',
    color: Colors.errorText,
    marginTop: 20,
    marginBottom: 12,
    textAlign: 'center',
  },
  errorDescription: {
    fontSize: 16,
    color: Colors.textSecondary,
    textAlign: 'center',
    lineHeight: 24,
    marginBottom: 32,
  },
  backToAddButton: {
    backgroundColor: Colors.error,
    borderRadius: 10,
    padding: 16,
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'center',
    gap: 8,
    shadowColor: '#EF4444',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 8,
    elevation: 4,
  },
  backToAddButtonText: {
    color: Colors.onPrimary,
    fontSize: 16,
    fontWeight: '600',
  },
  photoThumbCard: {
    width: 140,
    height: 100,
    borderRadius: 10,
    overflow: 'hidden',
    backgroundColor: '#0F172A',
    position: 'relative',
    borderWidth: 1,
    borderColor: Colors.border,
  },
  photoThumbImg: {
    width: '100%',
    height: '100%',
  },
  photoThumbBadge: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    backgroundColor: 'rgba(0, 0, 0, 0.7)',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 6,
    paddingVertical: 3,
  },
  photoThumbBadgeText: {
    color: Colors.onPrimary,
    fontSize: 11,
    fontWeight: '600',
    flex: 1,
  },
})));

export default ReviewPurposeStep;