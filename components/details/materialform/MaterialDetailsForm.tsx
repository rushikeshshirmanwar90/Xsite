import React, { useState } from 'react';
import { Text, TextInput } from '@/i18n/native';
import { ScrollView, StyleSheet, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { UNIT_OPTIONS } from './constants';
import { sharedStyles } from './styles';
import { MaterialFormData } from './types';
import { Colors, themed } from '@/constants/theme';
import { vendorChoices } from '@/utils/payeeAccount';

interface MaterialDetailsFormProps {
  formData: MaterialFormData;
  onInputChange: (field: string, value: string) => void;
  showUnitDropdown: boolean;
  onToggleUnitDropdown: () => void;
  vendorSuggestions?: string[];
}

const MaterialDetailsForm: React.FC<MaterialDetailsFormProps> = ({
  formData,
  onInputChange,
  showUnitDropdown,
  onToggleUnitDropdown,
  vendorSuggestions = [],
}) => {
  const [isCustomUnit, setIsCustomUnit] = useState(false);
  const [customUnitValue, setCustomUnitValue] = useState('');
  const [showVendorSuggestions, setShowVendorSuggestions] = useState(false);

  // Filter existing vendors based on what's typed (case-insensitive), excluding an
  // exact match, capped to a handful. Empty input shows the first few known vendors.
  const currentVendor = (formData.contractor_name || '').trim().toLowerCase();
  const filteredVendors = vendorSuggestions
    .filter((v) => {
      const lower = v.toLowerCase();
      if (currentVendor === '') return true;
      return lower.includes(currentVendor) && lower !== currentVendor;
    })
    .slice(0, 6);

  // A typed name that no known vendor has: it will become a new vendor
  const newVendorName = vendorChoices(vendorSuggestions.map((name) => ({ id: name, name })), formData.contractor_name || '').canAdd
    ? (formData.contractor_name || '').trim()
    : '';

  // Check if current unit is a custom value (not in predefined options)
  React.useEffect(() => {
    if (formData.unit && !UNIT_OPTIONS.includes(formData.unit)) {
      setIsCustomUnit(true);
      setCustomUnitValue(formData.unit);
    } else {
      setIsCustomUnit(false);
      setCustomUnitValue('');
    }
  }, [formData.unit]);

  const handleUnitSelect = (unit: string) => {
    if (unit === 'custom') {
      setIsCustomUnit(true);
      setCustomUnitValue('');
      onInputChange('unit', '');
    } else {
      setIsCustomUnit(false);
      setCustomUnitValue('');
      onInputChange('unit', unit);
    }
    onToggleUnitDropdown();
  };

  const handleCustomUnitChange = (value: string) => {
    setCustomUnitValue(value);
    onInputChange('unit', value);
  };

  const handleCustomUnitSubmit = () => {
    if (customUnitValue.trim()) {
      onInputChange('unit', customUnitValue.trim());
      setIsCustomUnit(false);
    }
  };

  return (
    <View style={sharedStyles.formSection}>
      <Text style={sharedStyles.sectionLabel}>Material Details</Text>
      
      <View style={sharedStyles.formGroup}>
        <Text style={sharedStyles.label}>Material Name *</Text>
        <TextInput
          style={sharedStyles.input}
          placeholder="e.g., Steel Rod, Brick"
          value={formData.name}
          onChangeText={(value) => onInputChange('name', value)}
          placeholderTextColor={Colors.textTertiary}
          returnKeyType="next"
          autoCapitalize="words"
        />
      </View>

      <View style={sharedStyles.formGroup}>
        <Text style={sharedStyles.label}>Unit *</Text>
        
        {isCustomUnit ? (
          // Custom unit input mode
          <View style={styles.customUnitContainer}>
            <TextInput
              style={[sharedStyles.input, styles.customUnitInput]}
              placeholder="Enter custom unit (e.g., boxes, rolls, liters)"
              value={customUnitValue}
              onChangeText={handleCustomUnitChange}
              placeholderTextColor={Colors.textTertiary}
              returnKeyType="done"
              onSubmitEditing={handleCustomUnitSubmit}
              autoCapitalize="none"
              autoCorrect={false}
            />
            <View style={styles.customUnitActions}>
              <TouchableOpacity
                style={styles.customUnitActionButton}
                onPress={() => {
                  setIsCustomUnit(false);
                  setCustomUnitValue('');
                  onInputChange('unit', '');
                }}
                activeOpacity={0.7}
              >
                <Ionicons name="close" size={16} color={Colors.errorText} />
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.customUnitActionButton, styles.customUnitSaveButton]}
                onPress={handleCustomUnitSubmit}
                activeOpacity={0.7}
                disabled={!customUnitValue.trim()}
              >
                <Ionicons name="checkmark" size={16} color={Colors.successText} />
              </TouchableOpacity>
            </View>
          </View>
        ) : (
          // Dropdown selection mode
          <>
            <TouchableOpacity
              style={sharedStyles.selectInput}
              onPress={onToggleUnitDropdown}
            >
              <Text style={[sharedStyles.selectInputText, !formData.unit && sharedStyles.placeholderText]}>
                {formData.unit || 'Select Unit'}
              </Text>
              <Text style={sharedStyles.dropdownIcon}>{showUnitDropdown ? '▲' : '▼'}</Text>
            </TouchableOpacity>
            {showUnitDropdown && (
              <View style={sharedStyles.dropdown}>
                <ScrollView 
                  style={styles.dropdownScrollView}
                  nestedScrollEnabled={true}
                  showsVerticalScrollIndicator={true}
                  keyboardShouldPersistTaps="handled"
                >
                  {/* Custom unit option - moved to top */}
                  <TouchableOpacity
                    style={[sharedStyles.dropdownItem, styles.customUnitOption]}
                    onPress={() => handleUnitSelect('custom')}
                    activeOpacity={0.7}
                  >
                    <View style={styles.customUnitOptionContent}>
                      <Ionicons name="add-circle-outline" size={18} color={Colors.primaryText} />
                      <Text style={[sharedStyles.dropdownItemText, styles.customUnitOptionText]}>
                        Enter Custom Unit
                      </Text>
                    </View>
                  </TouchableOpacity>
                  
                  {/* Separator line */}
                  <View style={styles.dropdownSeparator} />
                  
                  {/* Standard unit options */}
                  {UNIT_OPTIONS.map((unit) => (
                    <TouchableOpacity
                      key={unit}
                      style={sharedStyles.dropdownItem}
                      onPress={() => handleUnitSelect(unit)}
                      activeOpacity={0.7}
                    >
                      <Text style={sharedStyles.dropdownItemText}>{unit}</Text>
                    </TouchableOpacity>
                  ))}
                </ScrollView>
              </View>
            )}
          </>
        )}
        
        {/* Show hint for custom unit */}
        {isCustomUnit && (
          <Text style={styles.customUnitHint}>
            💡 Enter a custom unit like "boxes", "rolls", "liters", etc.
          </Text>
        )}
      </View>

      <View style={sharedStyles.formGroup}>
        <Text style={sharedStyles.label}>Quantity *</Text>
        <TextInput
          style={sharedStyles.input}
          placeholder="Enter quantity"
          value={formData.quantity}
          onChangeText={(value) => onInputChange('quantity', value)}
          keyboardType="decimal-pad"
          placeholderTextColor={Colors.textTertiary}
          returnKeyType="next"
        />
      </View>

      <View style={sharedStyles.formGroup}>
        <Text style={sharedStyles.label}>Cost Per Unit (₹) *</Text>
        <TextInput
          style={sharedStyles.input}
          placeholder="Enter cost per unit"
          value={formData.perUnitCost}
          onChangeText={(value) => onInputChange('perUnitCost', value)}
          keyboardType="decimal-pad"
          placeholderTextColor={Colors.textTertiary}
          returnKeyType="next"
        />
        {formData.quantity && formData.perUnitCost && (
          <Text style={{ fontSize: 12, color: Colors.successText, marginTop: 4, fontWeight: '500' }}>
            Total Cost: ₹{(parseFloat(formData.quantity) * parseFloat(formData.perUnitCost)).toLocaleString('en-IN', { maximumFractionDigits: 2 })}
          </Text>
        )}
      </View>

      <View style={sharedStyles.formGroup}>
        <Text style={sharedStyles.label}>Purchased From (Optional)</Text>
        <TextInput
          style={sharedStyles.input}
          placeholder="Enter where material was purchased from"
          value={formData.contractor_name || ''}
          onChangeText={(value) => {
            onInputChange('contractor_name', value);
            setShowVendorSuggestions(true);
          }}
          onFocus={() => setShowVendorSuggestions(true)}
          placeholderTextColor={Colors.textTertiary}
          returnKeyType="done"
          autoCapitalize="words"
        />

        {/* A name that is not in the list is added as a new vendor when the purchase is saved */}
        {newVendorName && (
          <View style={styles.vendorOptionContent}>
            <Ionicons name="add-circle-outline" size={16} color={Colors.textSecondary} />
            <Text style={[sharedStyles.dropdownItemText, { color: Colors.textSecondary }]}>
              {`"${newVendorName}" will be added as a new vendor`}
            </Text>
          </View>
        )}

        {/* Existing-vendor suggestions */}
        {showVendorSuggestions && filteredVendors.length > 0 && (
          <View style={[sharedStyles.dropdown, styles.vendorDropdown]}>
            <ScrollView
              style={styles.dropdownScrollView}
              nestedScrollEnabled={true}
              showsVerticalScrollIndicator={true}
              keyboardShouldPersistTaps="handled"
            >
              {filteredVendors.map((vendor) => (
                <TouchableOpacity
                  key={vendor}
                  style={sharedStyles.dropdownItem}
                  onPress={() => {
                    onInputChange('contractor_name', vendor);
                    setShowVendorSuggestions(false);
                  }}
                  activeOpacity={0.7}
                >
                  <View style={styles.vendorOptionContent}>
                    <Ionicons name="person-outline" size={16} color={Colors.textSecondary} />
                    <Text style={sharedStyles.dropdownItemText}>{vendor}</Text>
                  </View>
                </TouchableOpacity>
              ))}
            </ScrollView>
          </View>
        )}

        <Text style={{ fontSize: 12, color: Colors.textSecondary, marginTop: 4, fontStyle: 'italic' }}>
          💡 Track where this material was purchased from
        </Text>
      </View>
    </View>
  );
};

const styles = themed(() => (StyleSheet.create({
  dropdownScrollView: {
    maxHeight: 200,
  },
  customUnitContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  customUnitInput: {
    flex: 1,
  },
  customUnitActions: {
    flexDirection: 'row',
    gap: 4,
  },
  customUnitActionButton: {
    width: 32,
    height: 32,
    borderRadius: 6,
    backgroundColor: Colors.fill,
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: Colors.border,
  },
  customUnitSaveButton: {
    backgroundColor: Colors.successLight,
    borderColor: Colors.success,
  },
  customUnitOption: {
    backgroundColor: Colors.primaryLight,
    borderBottomWidth: 1,
    borderBottomColor: Colors.primaryBorder,
  },
  customUnitOptionContent: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  customUnitOptionText: {
    color: Colors.primaryText,
    fontWeight: '600',
  },
  customUnitHint: {
    fontSize: 12,
    color: Colors.textSecondary,
    marginTop: 4,
    fontStyle: 'italic',
  },
  dropdownSeparator: {
    height: 1,
    backgroundColor: Colors.fillStrong,
    marginVertical: 4,
  },
  vendorDropdown: {
    marginTop: 4,
  },
  vendorOptionContent: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
})));

export default MaterialDetailsForm;
