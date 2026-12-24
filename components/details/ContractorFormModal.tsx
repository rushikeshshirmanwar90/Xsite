import { Ionicons } from '@expo/vector-icons';
import React, { useEffect, useState, useRef } from 'react';
import { Alert, rawText, Text, TextInput } from '@/i18n/native';
import {
  Animated,
  Dimensions,
  Easing,
  Modal,
  ScrollView,
  StyleSheet,
  TouchableOpacity,
  View,
  ActivityIndicator,
  Platform,
} from 'react-native';
import * as Haptics from 'expo-haptics';
import apiClient from '@/utils/axiosConfig';
import { Colors, themed } from '@/constants/theme';
import AsyncStorage from '@react-native-async-storage/async-storage';
import WorkItemsEditor from '@/components/contractor/WorkItemsEditor';
import { editorBody, rememberRate, validateEditor, parseRupeesToPaise, type EditorRow } from '@/utils/contractWork';
import { newRequestId } from '@/utils/payments';
import type { Place } from '@/utils/buildings';

interface ContractorFormModalProps {
  visible: boolean;
  onClose: () => void;
  projectId: string;
  clientId: string;
  /** The project's buildings; with none, a contract covers the whole project */
  places: Place[];
  /** Building chosen before the form opened, if any */
  defaultPlaceId?: string;
  /** Gets the building of a new contract, or null for the whole project */
  onSuccess?: (place: Place | null) => void;
  contractorToEdit?: any;
}

const contractCategories = [
  'Civil / Structural Works',
  'Electrical Works',
  'Plumbing & Sanitary Works',
  'Finishing Works',
  'Mechanical & HVAC Works',
  'Fire Fighting & Safety Works',
  'External & Infrastructure Works',
  'Waterproofing & Treatment Works',
  'Site Management & Support Staff',
  'Equipment Operators',
  'Security & Housekeeping',
  'RCC contractor',
  'Other Works',
];

const paymentScheduleOptions = [
  { value: 'daily', label: 'Daily', icon: 'today-outline', desc: 'Paid every day' },
  { value: 'weekly', label: 'Weekly', icon: 'calendar-outline', desc: 'Paid every week' },
  { value: 'monthly', label: 'Monthly', icon: 'calendar-number-outline', desc: 'Paid every month' },
];

export const ContractorFormModal: React.FC<ContractorFormModalProps> = ({
  visible,
  onClose,
  projectId,
  clientId,
  places,
  defaultPlaceId,
  onSuccess,
  contractorToEdit,
}) => {
  const [staffList, setStaffList] = useState<any[]>([]);
  const [loadingStaff, setLoadingStaff] = useState(false);
  const [selectedStaffId, setSelectedStaffId] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('');
  const [amount, setAmount] = useState('');
  // Step 17: a new contract lists its works, each with its own rate; the last rate used for a work is remembered
  const [rows, setRows] = useState<EditorRow[]>([]);
  const [rowsError, setRowsError] = useState<string | null>(null);
  // Where the contract applies: a building's id, 'project', or '' until the user chooses
  const [where, setWhere] = useState('');
  const [remembered, setRemembered] = useState<Record<string, number>>({});
  const requestId = useRef(newRequestId('contract'));
  // A contract that already has rates is changed in its Rates tab, not here
  const hasRates = !!contractorToEdit && ((contractorToEdit.workItems ?? []).filter((w: any) => w.isActive !== false).length > 1 || (contractorToEdit.workItems ?? []).some((w: any) => w.unit !== 'fixed'));
  const [paymentSchedule, setPaymentSchedule] = useState('weekly');
  const [submitting, setSubmitting] = useState(false);

  // Dropdown UI states
  const [showStaffDropdown, setShowStaffDropdown] = useState(false);
  const [showCategoryDropdown, setShowCategoryDropdown] = useState(false);

  // Animations
  const slideAnim = useRef(new Animated.Value(Dimensions.get('window').height)).current;
  const fadeAnim = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (visible) {
      // Fetch staff list for the client
      fetchStaff();

      if (contractorToEdit) {
        const sId = contractorToEdit.staffId?._id || contractorToEdit.staffId;
        setSelectedStaffId(sId || '');
        setSelectedCategory(contractorToEdit.contractType || '');
        setAmount(contractorToEdit.totalAmount ? contractorToEdit.totalAmount.toString() : '');
        setRows([]);
        setPaymentSchedule(contractorToEdit.paymentSchedule || 'weekly');
      } else {
        setSelectedStaffId('');
        setSelectedCategory('');
        setAmount('');
        setRows([{ name: '', unit: 'sqft', qtyText: '', rateText: '' }]);
        setRowsError(null);
        setWhere(defaultPlaceId || '');
        setPaymentSchedule('weekly');
      }
      AsyncStorage.getItem('contractor_last_rates').then((v) => v && setRemembered(JSON.parse(v))).catch(() => undefined);

      // Slide up and fade in
      Animated.parallel([
        Animated.timing(fadeAnim, {
          toValue: 0.6,
          duration: 300,
          easing: Easing.out(Easing.ease),
          useNativeDriver: true,
        }),
        Animated.timing(slideAnim, {
          toValue: 0,
          duration: 350,
          easing: Easing.out(Easing.back(0.5)),
          useNativeDriver: true,
        }),
      ]).start();
    } else {
      // Slide down and fade out
      Animated.parallel([
        Animated.timing(fadeAnim, {
          toValue: 0,
          duration: 250,
          useNativeDriver: true,
        }),
        Animated.timing(slideAnim, {
          toValue: Dimensions.get('window').height,
          duration: 300,
          useNativeDriver: true,
        }),
      ]).start();
      
      // Reset state on close
      setSelectedStaffId('');
      setSelectedCategory('');
      setAmount('');
      setPaymentSchedule('weekly');
      setShowStaffDropdown(false);
      setShowCategoryDropdown(false);
    }
  }, [visible, contractorToEdit]);

  const fetchStaff = async () => {
    if (!clientId) return;
    try {
      setLoadingStaff(true);
      const res = await apiClient.get(`/api/staff?clientId=${clientId}`);
      const data = (res.data as any)?.data || [];
      setStaffList(data);
    } catch (error) {
      console.error('Failed to fetch staff in ContractorFormModal:', error);
      Alert.alert('Error', 'Failed to load staff list.');
    } finally {
      setLoadingStaff(false);
    }
  };

  const handleClose = () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    onClose();
  };

  const handleSubmit = async () => {
    if (!selectedStaffId) {
      Alert.alert('Required', 'Please select a staff member.');
      return;
    }
    
    if (!selectedCategory || !selectedCategory.trim()) {
      Alert.alert('Required', 'Please select or enter a contractor category.');
      return;
    }
    
    if (!contractorToEdit) {
      const problem = validateEditor(rows);
      setRowsError(problem);
      if (problem) return;
      if (places.length > 0 && !where) {
        Alert.alert('Required', 'Choose a building or the whole project.');
        return;
      }
    } else if (!hasRates && (!amount || isNaN(Number(amount)) || Number(amount) <= 0)) {
      Alert.alert('Invalid Amount', 'Please enter a valid contract amount.');
      return;
    }

    const place = places.find((p) => p.id === where) ?? null;
    try {
      setSubmitting(true);
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);

      let res;
      if (contractorToEdit) {
        const payload = {
          contractorId: contractorToEdit._id,
          action: 'edit_contractor',
          contractType: selectedCategory.trim(),
          ...(hasRates ? {} : { totalAmount: Number(amount) }),
          paymentSchedule,
        };
        res = await apiClient.patch('/api/contractor', payload);
      } else {
        const payload = {
          projectId,
          sectionId: place?.id,
          sectionIds: place ? [place.id] : [],
          staffId: selectedStaffId,
          contractType: selectedCategory.trim(),
          workItems: editorBody(rows),
          paymentSchedule,
          requestId: requestId.current,
        };
        res = await apiClient.post('/api/contractor', payload);
      }

      if ((res.data as any)?.success) {
        if (!contractorToEdit) {
          let memory = remembered;
          for (const r of rows) {
            const rupees = (parseRupeesToPaise(r.rateText) ?? 0) / 100;
            if (r.unit !== 'fixed' && rupees > 0) memory = rememberRate(memory, r.name, r.unit, rupees);
          }
          AsyncStorage.setItem('contractor_last_rates', JSON.stringify(memory)).catch(() => undefined);
          requestId.current = newRequestId('contract');
        }
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        Alert.alert('Success', contractorToEdit ? 'Contractor updated successfully!' : 'Contractor assigned successfully!');
        if (onSuccess) {
          onSuccess(place);
        }
        onClose();
      } else {
        throw new Error((res.data as any)?.message || 'Failed to save contractor');
      }
    } catch (error: any) {
      console.error('Failed to save contractor:', error);
      Alert.alert('Error', error?.response?.data?.message || error.message || 'Failed to save contractor');
    } finally {
      setSubmitting(false);
    }
  };

  const selectedStaffObj = staffList.find(s => s._id === selectedStaffId);

  return (
    <Modal
      transparent
      visible={visible}
      animationType="none"
      onRequestClose={handleClose}
    >
      <View style={styles.modalOverlay}>
        {/* Backdrop press to close */}
        <TouchableOpacity
          activeOpacity={1}
          style={styles.backdrop}
          onPress={handleClose}
        />

        {/* Modal content sheet */}
        <Animated.View
          style={[
            styles.sheetContainer,
            {
              transform: [{ translateY: slideAnim }],
            },
          ]}
        >
          {/* Grab handle */}
          <View style={styles.dragHandle} />

          {/* Header */}
          <View style={styles.header}>
            <Text style={styles.headerTitle}>{contractorToEdit ? 'Edit Contractor' : 'Assign Contractor'}</Text>
            <TouchableOpacity onPress={handleClose} style={styles.closeButton}>
              <Ionicons name="close-circle" size={28} color={Colors.textTertiary} />
            </TouchableOpacity>
          </View>

          <ScrollView
            style={styles.formContent}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
          >
            {/* Staff selection */}
            <Text style={styles.inputLabel}>SELECT STAFF MEMBER</Text>
            <TouchableOpacity
              activeOpacity={contractorToEdit ? 1 : 0.7}
              disabled={!!contractorToEdit}
              style={[
                styles.dropdownSelector,
                showStaffDropdown && styles.dropdownActive,
                contractorToEdit && styles.disabledDropdownSelector
              ]}
              onPress={() => {
                Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                setShowStaffDropdown(!showStaffDropdown);
                setShowCategoryDropdown(false);
              }}
            >
              {loadingStaff ? (
                <ActivityIndicator size="small" color={Colors.primaryText} style={{ marginRight: 8 }} />
              ) : null}
              <Text style={[styles.selectorText, !selectedStaffId && styles.selectorPlaceholderText]}>
                {selectedStaffObj
                  ? `${selectedStaffObj.firstName} ${selectedStaffObj.lastName} (${selectedStaffObj.role})`
                  : contractorToEdit?.staffId
                  ? `${contractorToEdit.staffId.firstName} ${contractorToEdit.staffId.lastName} (${contractorToEdit.staffId.role || 'Contractor'})`
                  : 'Select Staff Member'}
              </Text>
              {!contractorToEdit && (
                <Ionicons
                  name={showStaffDropdown ? 'chevron-up' : 'chevron-down'}
                  size={20}
                  color={Colors.textSecondary}
                />
              )}
            </TouchableOpacity>

            {showStaffDropdown && (
              <View style={styles.dropdownListContainer}>
                {staffList.length === 0 ? (
                  <View style={styles.dropdownItem}>
                    <Text style={styles.emptyText}>No staff members found</Text>
                  </View>
                ) : (
                  <ScrollView
                    style={styles.dropdownListScrollView}
                    nestedScrollEnabled={true}
                    keyboardShouldPersistTaps="handled"
                  >
                    {staffList.map((staff) => (
                      <TouchableOpacity
                        key={staff._id}
                        style={[
                          styles.dropdownItem,
                          selectedStaffId === staff._id && styles.dropdownItemSelected,
                        ]}
                        onPress={() => {
                          Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                          setSelectedStaffId(staff._id);
                          setShowStaffDropdown(false);
                        }}
                      >
                        <View>
                          <Text style={styles.staffNameText}>
                            {rawText(staff.firstName)} {rawText(staff.lastName)}
                          </Text>
                          <Text style={styles.staffMetaText}>{staff.role} • {staff.phoneNumber}</Text>
                        </View>
                        {selectedStaffId === staff._id && (
                          <Ionicons name="checkmark" size={18} color={Colors.primaryText} />
                        )}
                      </TouchableOpacity>
                    ))}
                  </ScrollView>
                )}
              </View>
            )}

            {/* Category / contractType selection */}
            <Text style={styles.inputLabel}>CONTRACT TYPE / CATEGORY</Text>
            <View style={styles.inputContainer}>
              <TextInput
                style={styles.textInput}
                value={selectedCategory}
                onChangeText={setSelectedCategory}
                placeholder="Select from list or type custom category"
                placeholderTextColor={Colors.textTertiary}
                autoCapitalize="words"
                onFocus={() => setShowCategoryDropdown(true)}
              />
              <TouchableOpacity
                onPress={() => setShowCategoryDropdown(!showCategoryDropdown)}
                style={styles.dropdownToggle}
              >
                <Ionicons
                  name={showCategoryDropdown ? 'chevron-up' : 'chevron-down'}
                  size={20}
                  color={Colors.textSecondary}
                />
              </TouchableOpacity>
            </View>

            {showCategoryDropdown && (
              <View style={styles.dropdownListContainer}>
                <ScrollView
                  style={styles.dropdownListScrollView}
                  nestedScrollEnabled={true}
                  keyboardShouldPersistTaps="handled"
                >
                  {contractCategories.map((cat) => (
                    <TouchableOpacity
                      key={cat}
                      style={[
                        styles.dropdownItem,
                        selectedCategory === cat && styles.dropdownItemSelected,
                      ]}
                      onPress={() => {
                        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                        setSelectedCategory(cat);
                        setShowCategoryDropdown(false);
                      }}
                    >
                      <Text style={styles.categoryText}>{cat}</Text>
                      {selectedCategory === cat && (
                        <Ionicons name="checkmark" size={18} color={Colors.primaryText} />
                      )}
                    </TouchableOpacity>
                  ))}
                </ScrollView>
              </View>
            )}

            {!contractorToEdit ? (
              <>
                <WorkItemsEditor rows={rows} onChange={(r) => { setRows(r); setRowsError(null); }} remembered={remembered} error={rowsError} />
                {places.length > 0 && (
                  <>
                    <Text style={styles.inputLabel}>WHERE</Text>
                    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 12 }}>
                      {[{ id: 'project', name: '' }, ...places].map((o) => (
                        <TouchableOpacity
                          key={o.id}
                          onPress={() => setWhere(o.id)}
                          style={{ borderWidth: 1, borderColor: where === o.id ? Colors.primaryText : Colors.border, borderRadius: 14, paddingHorizontal: 14, minHeight: 44, justifyContent: 'center' }}
                          accessibilityRole="radio"
                          accessibilityState={{ checked: where === o.id }}
                        >
                          <Text style={{ color: where === o.id ? Colors.primaryText : Colors.textSecondary, fontWeight: '600', fontSize: 13 }}>{o.id === 'project' ? 'Whole project' : rawText(o.name)}</Text>
                        </TouchableOpacity>
                      ))}
                    </View>
                  </>
                )}
              </>
            ) : hasRates ? (
              <Text style={styles.inputLabel}>THIS CONTRACT HAS A RATE FOR EACH WORK. CHANGE THEM IN ITS RATES TAB.</Text>
            ) : (
              <>
            {/* Amount input */}
            <Text style={styles.inputLabel}>CONTRACT AMOUNT (₹)</Text>
            <View style={styles.amountInputContainer}>
              <Text style={styles.currencySymbol}>₹</Text>
              <TextInput
                style={styles.amountInput}
                placeholder="Enter total payable amount"
                placeholderTextColor={Colors.textTertiary}
                keyboardType="numeric"
                value={amount}
                onChangeText={setAmount}
              />
            </View>

              </>
            )}

            {/* Payment Schedule selection */}
            <Text style={styles.inputLabel}>PAYMENT SCHEDULE</Text>
            <View style={styles.scheduleContainer}>
              {paymentScheduleOptions.map((option) => (
                <TouchableOpacity
                  key={option.value}
                  style={[
                    styles.scheduleOption,
                    paymentSchedule === option.value && styles.scheduleOptionSelected,
                  ]}
                  onPress={() => {
                    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
                    setPaymentSchedule(option.value);
                  }}
                  activeOpacity={0.7}
                >
                  <Ionicons
                    name={option.icon as any}
                    size={20}
                    color={paymentSchedule === option.value ? Colors.primaryText : Colors.textTertiary}
                  />
                  <Text
                    style={[
                      styles.scheduleLabel,
                      paymentSchedule === option.value && styles.scheduleLabelSelected,
                    ]}
                  >
                    {option.label}
                  </Text>
                  <Text
                    style={[
                      styles.scheduleDesc,
                      paymentSchedule === option.value && styles.scheduleDescSelected,
                    ]}
                  >
                    {option.desc}
                  </Text>
                  {paymentSchedule === option.value && (
                    <View style={styles.scheduleCheck}>
                      <Ionicons name="checkmark-circle" size={18} color={Colors.primaryText} />
                    </View>
                  )}
                </TouchableOpacity>
              ))}
            </View>

            <View style={{ height: 40 }} />
          </ScrollView>

          {/* Action button */}
          <View style={styles.footer}>
            <TouchableOpacity
              style={styles.cancelButton}
              onPress={handleClose}
              disabled={submitting}
            >
              <Text style={styles.cancelButtonText}>Cancel</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.submitButton}
              onPress={handleSubmit}
              disabled={submitting}
            >
              {submitting ? (
                <ActivityIndicator size="small" color={Colors.onPrimary} />
              ) : (
                <Text style={styles.submitButtonText}>{contractorToEdit ? 'Update Contract' : 'Assign Contract'}</Text>
              )}
            </TouchableOpacity>
          </View>
        </Animated.View>
      </View>
    </Modal>
  );
};

const styles = themed(() => (StyleSheet.create({
  modalOverlay: {
    flex: 1,
    justifyContent: 'flex-end',
    backgroundColor: 'rgba(15, 23, 42, 0.65)',
  },
  backdrop: {
    ...StyleSheet.absoluteFillObject,
  },
  sheetContainer: {
    backgroundColor: Colors.surface,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    maxHeight: '85%',
    minHeight: '50%',
    paddingBottom: Platform.OS === 'ios' ? 34 : 20,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: -4 },
    shadowOpacity: 0.1,
    shadowRadius: 16,
    elevation: 20,
  },
  dragHandle: {
    width: 48,
    height: 5,
    backgroundColor: Colors.fillStrong,
    borderRadius: 2.5,
    alignSelf: 'center',
    marginTop: 12,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 26,
    paddingVertical: 16,
    borderBottomWidth: 1,
    borderBottomColor: Colors.borderLight,
  },
  headerTitle: {
    fontSize: 19,
    fontWeight: '700',
    color: Colors.textPrimary,
    fontFamily: Platform.OS === 'ios' ? 'System' : 'sans-serif-medium',
  },
  closeButton: {
    padding: 2,
  },
  formContent: {
    paddingHorizontal: 26,
    paddingVertical: 16,
  },
  inputLabel: {
    fontSize: 11,
    fontWeight: '700',
    color: Colors.textSecondary,
    letterSpacing: 0.8,
    marginBottom: 8,
    marginTop: 16,
  },
  dropdownSelector: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: Colors.background,
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: 12,
    paddingHorizontal: 16,
    paddingVertical: 16,
  },
  dropdownActive: {
    borderColor: Colors.primary,
    backgroundColor: Colors.surface,
  },
  disabledDropdownSelector: {
    opacity: 0.7,
    backgroundColor: Colors.fillStrong,
    borderColor: Colors.border,
  },
  selectorText: {
    fontSize: 15,
    color: Colors.textPrimary,
    fontWeight: '500',
  },
  selectorPlaceholderText: {
    color: Colors.textTertiary,
  },
  dropdownListContainer: {
    backgroundColor: Colors.surface,
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: 12,
    marginTop: 4,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.05,
    shadowRadius: 8,
    elevation: 3,
    overflow: 'hidden',
  },
  dropdownListScrollView: {
    maxHeight: 200,
    width: '100%',
  },
  dropdownItem: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: Colors.borderLight,
  },
  dropdownItemSelected: {
    backgroundColor: Colors.primaryLight,
  },
  staffNameText: {
    fontSize: 14,
    fontWeight: '600',
    color: Colors.textPrimary,
  },
  staffMetaText: {
    fontSize: 12,
    color: Colors.textSecondary,
    marginTop: 2,
  },
  categoryText: {
    fontSize: 14,
    fontWeight: '500',
    color: Colors.textPrimary,
  },
  emptyText: {
    fontSize: 14,
    color: Colors.textSecondary,
    textAlign: 'center',
    width: '100%',
    paddingVertical: 8,
  },
  amountInputContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.background,
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: 12,
    paddingHorizontal: 16,
  },
  currencySymbol: {
    fontSize: 19,
    fontWeight: '600',
    color: Colors.textSecondary,
    marginRight: 8,
  },
  amountInput: {
    flex: 1,
    fontSize: 16,
    color: Colors.textPrimary,
    paddingVertical: 16,
    fontWeight: '600',
  },
  footer: {
    flexDirection: 'row',
    paddingHorizontal: 26,
    paddingTop: 12,
    gap: 12,
  },
  cancelButton: {
    flex: 1,
    paddingVertical: 16,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: Colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cancelButtonText: {
    fontSize: 15,
    fontWeight: '600',
    color: Colors.textSecondary,
  },
  submitButton: {
    flex: 2,
    paddingVertical: 16,
    borderRadius: 12,
    backgroundColor: Colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  submitButtonText: {
    fontSize: 15,
    fontWeight: '600',
    color: Colors.onPrimary,
  },
  scheduleContainer: {
    flexDirection: 'row',
    gap: 10,
  },
  scheduleOption: {
    flex: 1,
    alignItems: 'center',
    paddingVertical: 16,
    paddingHorizontal: 6,
    borderRadius: 12,
    borderWidth: 1.5,
    borderColor: Colors.border,
    backgroundColor: Colors.background,
    position: 'relative',
  },
  scheduleOptionSelected: {
    borderColor: Colors.primary,
    backgroundColor: Colors.primaryLight,
  },
  scheduleLabel: {
    fontSize: 13,
    fontWeight: '600',
    color: Colors.textSecondary,
    marginTop: 6,
  },
  scheduleLabelSelected: {
    color: Colors.primaryText,
  },
  scheduleDesc: {
    fontSize: 11,
    color: Colors.textTertiary,
    marginTop: 2,
    textAlign: 'center',
  },
  scheduleDescSelected: {
    color: Colors.primaryText,
  },
  scheduleCheck: {
    position: 'absolute',
    top: 4,
    right: 4,
  },
  inputContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.background,
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: 12,
    paddingHorizontal: 16,
  },
  textInput: {
    flex: 1,
    fontSize: 15,
    color: Colors.textPrimary,
    paddingVertical: 16,
    fontWeight: '500',
  },
  dropdownToggle: {
    padding: 4,
  },
})));
