import React, { useEffect, useRef, useState } from 'react';
import { Alert, Text, toast, tr } from '@/i18n/native';
import {
  Animated,
  Dimensions,
  Easing,
  KeyboardAvoidingView,
  Modal,
  PanResponder,
  Platform,
  StyleSheet,
  TextStyle,
  TouchableOpacity,
  View,
  ViewStyle,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import { SafeAreaView } from 'react-native-safe-area-context';
import AddMaterialsStep from './AddMaterialsStep';
import MaterialPhotoStep from './MaterialPhotoStep';
import { MATERIAL_TEMPLATES } from './constants';
import { clearMaterialDraft, loadMaterialDraft, MaterialDraft, saveMaterialDraft } from './draft';
import CustomSpecModal from './CustomSpecModal';
import PaymentStep, { PaymentStatus } from './PaymentStep';
import ProgressIndicator from './ProgressIndicator';
import ReviewPurposeStep from './ReviewPurposeStep';
import { CustomSpec, InternalMaterial, MaterialFormData } from './types';
import { fetchPayeesPage } from '@/functions/payments';
import { getClientId } from '@/functions/clientId';
import { PaidBy } from '@/functions/partnership';
import { useProjectPartnership } from '@/hooks/useProjectPartnership';
import apiClient from '@/utils/axiosConfig';
import { BillImage, toBillPayload } from '@/utils/billUpload';
import { MaterialSiteImage } from '@/utils/locationPhoto';
import { Colors, themed } from '@/constants/theme';

const { width: SCREEN_WIDTH } = Dimensions.get('window');

interface MaterialFormModalProps {
  visible: boolean;
  onClose: () => void;
  onSubmit: (materials: any[], message: string) => Promise<void>;
  // Lets the payment step ask who paid when the project has a partnership
  projectId?: string;
  projectName?: string;
}

const MaterialFormModal: React.FC<MaterialFormModalProps> = ({
  visible,
  onClose,
  onSubmit,
  projectId,
  projectName,
}) => {
  const [currentStep, setCurrentStep] = useState(0);
  const [selectedTemplateKey, setSelectedTemplateKey] = useState<string | null>(null);
  const [showSpecDropdown, setShowSpecDropdown] = useState<string | null>(null);
  const [showUnitDropdown, setShowUnitDropdown] = useState(false);
  const [addedMaterials, setAddedMaterials] = useState<InternalMaterial[]>([]);
  const slideAnim = useRef(new Animated.Value(0)).current;
  const scrollViewRef = useRef<any>(null);
  
  // Ref to store the latest addedMaterials to avoid closure issues
  const addedMaterialsRef = useRef<InternalMaterial[]>([]);
  
  // Update ref whenever addedMaterials changes
  React.useEffect(() => {
    addedMaterialsRef.current = addedMaterials;
  }, [addedMaterials]);
  
  // Ref to prevent infinite retry loops
  const retryAttemptRef = useRef(0);
  
  // Ref to store loading toast ID
  const loadingToastRef = useRef<any>(null);
  
  const [formData, setFormData] = useState<MaterialFormData>({
    name: '',
    unit: '',
    quantity: '',
    specs: {},
    perUnitCost: '', // ✅ UPDATED: Use perUnitCost instead of cost
    contractor_name: '', // ✅ NEW: Contractor name field
  });
  // Vendor/contractor name suggestions (existing vendors from the DB)
  const [vendorSuggestions, setVendorSuggestions] = useState<string[]>([]);

  const [customSpecs, setCustomSpecs] = useState<CustomSpec[]>([]);
  const [showAddSpecModal, setShowAddSpecModal] = useState(false);
  const [editingMaterialIndex, setEditingMaterialIndex] = useState<number | null>(null);
  const [purposeMessage, setPurposeMessage] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [showAddForm, setShowAddForm] = useState(true);
  const [paymentStatus, setPaymentStatus] = useState<PaymentStatus | undefined>(undefined);
  const [amountPaid, setAmountPaid] = useState('');
  // ISO date string (YYYY-MM-DD) from the billing date modal; '' = not entered
  const [billingDate, setBillingDate] = useState('');
  // ISO date string (YYYY-MM-DD); required once paymentStatus is partial/unpaid
  const [commitmentDate, setCommitmentDate] = useState('');
  // Vendor bill photos uploaded on the payment step; [] = no bill attached
  const [billImages, setBillImages] = useState<BillImage[]>([]);
  // True while a bill photo is still uploading — submit is blocked so the
  // material isn't saved without the bill the user is clearly waiting on.
  const [isUploadingBill, setIsUploadingBill] = useState(false);
  // Delivered material site photos stamped with GPS location & timestamp
  const [materialImages, setMaterialImages] = useState<MaterialSiteImage[]>([]);
  const [isUploadingMaterialImage, setIsUploadingMaterialImage] = useState(false);
  // Who paid this purchase — only asked when the project has a partnership.
  // paidBy holds an explicit choice; until one is made, the recorder is assumed.
  const partnershipInfo = useProjectPartnership(projectId);
  const [paidBy, setPaidBy] = useState<PaidBy | null>(null);
  const [paidByError, setPaidByError] = useState('');
  const effectivePaidBy = paidBy ?? partnershipInfo.defaultPaidBy;

  // Loading animation states
  const [isAddingMaterials, setIsAddingMaterials] = useState(false);
  const loadingAnimation = useRef(new Animated.Value(0)).current;
  
  // Ref to store the latest purposeMessage value to avoid closure issues
  const purposeMessageRef = useRef('');
  
  // Update ref whenever purposeMessage changes
  React.useEffect(() => {
    purposeMessageRef.current = purposeMessage;
  }, [purposeMessage]);
  
  // Loading animation functions
  const startLoadingAnimation = () => {
    setIsAddingMaterials(true);
    Animated.loop(
      Animated.timing(loadingAnimation, {
        toValue: 1,
        duration: 1000,
        useNativeDriver: true,
      })
    ).start();
  };

  const stopLoadingAnimation = () => {
    setIsAddingMaterials(false);
    loadingAnimation.stopAnimation();
    loadingAnimation.setValue(0);
  };
  
  // Fetch existing vendor/contractor names when the form opens (for suggestions).
  // Reuses the same fast, indexed endpoint used by the notifications page.
  useEffect(() => {
    if (!visible) return;
    let cancelled = false;
    (async () => {
      try {
        const clientId = await getClientId();
        if (!clientId) return;
        // The vendor list of the payments plan (every vendor, shops and others), plus the names
        // the old list knows; either one failing leaves the other.
        const [vendors, names] = await Promise.all([
          fetchPayeesPage({ clientId, type: 'vendor', limit: 100 }).then((p) => p.items.map((v) => v.name)).catch(() => [] as string[]),
          apiClient.get(`/api/materialActivity/contractors?clientId=${clientId}`).then((r) => (r.data && r.data.success !== false ? (r.data.data as string[]) || [] : [])).catch(() => [] as string[]),
        ]);
        if (!cancelled) {
          const seen = new Set<string>();
          setVendorSuggestions([...vendors, ...names].filter((n) => {
            const key = String(n).trim().toLowerCase();
            if (!key || seen.has(key)) return false;
            seen.add(key);
            return true;
          }));
        }
      } catch (err: any) {
        // 404 / no contractors yet → leave suggestions empty (graceful, like notification.tsx)
        if (!cancelled) setVendorSuggestions([]);
      }
    })();
    return () => { cancelled = true; };
  }, [visible]);

  // ── Restart safety net ──────────────────────────────────────────────────────
  // Opening the camera backgrounds Xsite, and Android may destroy the activity
  // to free memory for the camera app. Everything typed into this form would be
  // gone on the way back, so the form snapshots itself before the picker opens
  // and offers the snapshot back the next time it is opened.

  const saveDraft = async () => {
    await saveMaterialDraft({
      currentStep,
      addedMaterials: addedMaterialsRef.current,
      formData,
      customSpecs,
      selectedTemplateKey,
      purposeMessage: purposeMessageRef.current,
      paymentStatus,
      amountPaid,
      billingDate,
      commitmentDate,
      billImages,
      materialImages,
      paidBy,
    });
  };

  const applyDraft = (draft: MaterialDraft) => {
    // Materials first: an effect below bounces the form back to step 0 whenever
    // a later step is showing with nothing added.
    updateAddedMaterials(draft.addedMaterials || []);
    setFormData(draft.formData);
    setCustomSpecs(draft.customSpecs || []);
    setSelectedTemplateKey(draft.selectedTemplateKey ?? null);
    updatePurposeMessage(draft.purposeMessage || '');
    setPaymentStatus(draft.paymentStatus);
    setAmountPaid(draft.amountPaid || '');
    setBillingDate(draft.billingDate || '');
    setCommitmentDate(draft.commitmentDate || '');
    if (draft.paidBy) setPaidBy(draft.paidBy);
    // Drop localUri — the cached file may not have survived the restart, and the
    // hosted URL renders the same thumbnail.
    setBillImages((draft.billImages || []).map(({ localUri, ...bill }) => bill));
    if (draft.materialImages) {
      setMaterialImages(draft.materialImages.map(({ localUri, ...img }) => img));
    }
    setShowAddForm((draft.addedMaterials || []).length === 0);
    setCurrentStep(draft.currentStep || 0);
    slideAnim.setValue(-SCREEN_WIDTH * (draft.currentStep || 0));
    toast.success('Restored your unsaved materials');
  };

  useEffect(() => {
    if (!visible) return;
    let cancelled = false;

    (async () => {
      const draft = await loadMaterialDraft();
      if (cancelled || !draft) return;
      // Never overwrite work the user has already started in this session.
      if (addedMaterialsRef.current.length > 0 || formData.name) return;

      Alert.alert(
        'Restore Unsaved Materials?',
        'Xsite closed before your last material request was sent. Continue where you left off?',
        [
          {
            text: 'Start Fresh',
            style: 'destructive',
            onPress: () => { clearMaterialDraft(); },
          },
          { text: 'Restore', onPress: () => applyDraft(draft) },
        ]
      );
    })();

    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  // Custom setter that updates both state and ref
  const updatePurposeMessage = (message: string) => {
    setPurposeMessage(message);
    purposeMessageRef.current = message;
  };

  // Custom setter for addedMaterials that updates both state and ref
  const updateAddedMaterials = (materials: InternalMaterial[]) => {
    setAddedMaterials(materials);
    addedMaterialsRef.current = materials;
  };

  // Function to get current materials (always returns latest value)
  const getCurrentMaterials = (): InternalMaterial[] => {
    const refValue = addedMaterialsRef.current;
    const stateValue = addedMaterials;
    
    // Use ref value as it's always up to date
    return refValue;
  };

  // Alternative validation: Check if we can proceed based on UI state
  const canSubmitMaterials = (): boolean => {
    const materials = getCurrentMaterials();
    const hasValidMaterials = materials && materials.length > 0;
    
    return hasValidMaterials;
  };

  // Safety check: If we're past step 0 with no materials, snap back to step 0
  React.useEffect(() => {
    const currentMaterials = addedMaterialsRef.current;
    if (currentStep > 0 && currentMaterials.length === 0) {
      Animated.timing(slideAnim, {
        toValue: 0,
        duration: 300,
        useNativeDriver: true,
      }).start();
      setCurrentStep(0);
    }
  }, [currentStep]);

  // Animation values for swipe to submit
  const swipeAnimation = useRef(new Animated.Value(0)).current;
  const [isSwipeComplete, setIsSwipeComplete] = useState(false);
  const [swipeProgress, setSwipeProgress] = useState(0);
  const pulseAnim = useRef(new Animated.Value(0)).current;
  const shimmerAnim = useRef(new Animated.Value(0)).current;

  // Calculate max swipe distance based on screen width
  const BUTTON_SIZE = 54;
  const TRACK_HORIZONTAL_PADDING = 40; // 20px padding on each side (floatingButtonContainer)
  const BUTTON_INSET = 5;
  const maxSwipeDistance = SCREEN_WIDTH - TRACK_HORIZONTAL_PADDING - BUTTON_SIZE - (BUTTON_INSET * 2);

  // Start pulse animation when on step 1 (review step)
  useEffect(() => {
    if (currentStep === 1 && addedMaterials.length > 0) {
      const pulse = Animated.loop(
        Animated.sequence([
          Animated.timing(pulseAnim, {
            toValue: 1,
            duration: 1200,
            easing: Easing.inOut(Easing.ease),
            useNativeDriver: true,
          }),
          Animated.timing(pulseAnim, {
            toValue: 0,
            duration: 1200,
            easing: Easing.inOut(Easing.ease),
            useNativeDriver: true,
          }),
        ])
      );

      const shimmer = Animated.loop(
        Animated.timing(shimmerAnim, {
          toValue: 1,
          duration: 2000,
          easing: Easing.linear,
          useNativeDriver: true,
        })
      );

      pulse.start();
      shimmer.start();

      return () => {
        pulse.stop();
        shimmer.stop();
      };
    }
  }, [currentStep, addedMaterials.length]);

  // Add listener to swipe animation for dynamic text updates
  useEffect(() => {
    const listenerId = swipeAnimation.addListener(({ value }) => {
      setSwipeProgress(value);
    });

    return () => {
      swipeAnimation.removeListener(listenerId);
    };
  }, [swipeAnimation]);

  const handleTemplateSelect = (templateKey: string) => {
    const template = MATERIAL_TEMPLATES[templateKey];
    setFormData({
      name: template.name,
      unit: template.unit,
      quantity: '',
      specs: {},
      perUnitCost: '', // ✅ UPDATED: Use perUnitCost instead of cost
      contractor_name: '', // ✅ NEW: Reset contractor name on template select
    });
    setSelectedTemplateKey(templateKey);
    setCustomSpecs([]);
  };

  const handleSpecChange = (field: string, value: string | number) => {
    const stringValue = typeof value === 'number' ? String(value) : value;
    setFormData((prev) => ({
      ...prev,
      specs: { ...prev.specs, [field]: stringValue },
    }));
  };

  const handleInputChange = (field: string, value: string) => {
    setFormData((prev) => ({ ...prev, [field]: value }));
  };

  const handleAddCustomSpec = (key: string, value: string) => {
    const newSpec = { key, value };
    setCustomSpecs([...customSpecs, newSpec]);
    setFormData((prev) => ({
      ...prev,
      specs: { ...prev.specs, [key]: value },
    }));
  };

  const handleRemoveCustomSpec = (index: number) => {
    const specToRemove = customSpecs[index];
    const updatedSpecs = [...customSpecs];
    updatedSpecs.splice(index, 1);
    setCustomSpecs(updatedSpecs);

    const updatedFormDataSpecs = { ...formData.specs };
    delete updatedFormDataSpecs[specToRemove.key];

    setFormData((prev) => ({
      ...prev,
      specs: updatedFormDataSpecs,
    }));
  };

  const handleAddMaterial = () => {
    if (!formData.name || !formData.unit || !formData.quantity || !formData.perUnitCost) {
      Alert.alert('Error', 'Please fill in all required fields (name, unit, quantity, and cost per unit)');
      return;
    }

    const quantity = parseFloat(formData.quantity);
    const perUnitCost = parseFloat(formData.perUnitCost);

    if (isNaN(quantity) || quantity <= 0) {
      Alert.alert('Error', 'Please enter a valid quantity greater than 0');
      return;
    }

    if (isNaN(perUnitCost) || perUnitCost < 0) {
      Alert.alert('Error', 'Please enter a valid cost per unit (0 or greater)');
      return;
    }

    // ✅ CLIENT-SIDE PRICE CONFLICT DETECTION
    // Check if there's already a material with same name/unit/specs but different price
    const existingSimilarMaterial = addedMaterials.find((existing) => {
      const nameMatch = existing.name === formData.name;
      const unitMatch = existing.unit === formData.unit;
      const specsMatch = JSON.stringify(existing.specs || {}) === JSON.stringify(formData.specs || {});
      const priceDifferent = Number(existing.perUnitCost || 0) !== Number(perUnitCost);
      
      return nameMatch && unitMatch && specsMatch && priceDifferent;
    });

    if (existingSimilarMaterial) {
      Alert.alert(
        'Price Conflict Detected',
        `You already have "${formData.name}" with the same specifications but different price:\n\n` +
        `Existing: ₹${existingSimilarMaterial.perUnitCost}/${formData.unit}\n` +
        `New: ₹${perUnitCost}/${formData.unit}\n\n` +
        `This will create separate entries. Continue?`,
        [
          { text: 'Cancel', style: 'cancel' },
          { text: 'Continue', onPress: () => proceedWithAddMaterial(quantity, perUnitCost) }
        ]
      );
      return;
    }

    proceedWithAddMaterial(quantity, perUnitCost);
  };

  const proceedWithAddMaterial = (quantity: number, perUnitCost: number) => {

    // 🔍 DEBUG: Log formData to verify contractor_name is present
    console.log('🏗️ proceedWithAddMaterial Debug:', {
      materialName: formData.name,
      contractor_name: formData.contractor_name,
      hasContractorName: !!formData.contractor_name,
      contractorNameLength: formData.contractor_name?.length || 0,
      fullFormData: formData,
    });

    if (editingMaterialIndex !== null) {
      const updatedMaterials = [...addedMaterials];
      updatedMaterials[editingMaterialIndex] = {
        ...updatedMaterials[editingMaterialIndex],
        name: formData.name,
        unit: formData.unit,
        quantity,
        perUnitCost: perUnitCost,
        specs: formData.specs,
        contractor_name: formData.contractor_name, // ✅ NEW: Include contractor name
      };
      updateAddedMaterials(updatedMaterials);
      setEditingMaterialIndex(null); // Clear editing state

      // Hide form after updating (no toast for individual updates)
      setShowAddForm(false);
    } else {
      const newEntry: InternalMaterial = {
        id: Date.now().toString(),
        name: formData.name,
        unit: formData.unit,
        quantity,
        perUnitCost: perUnitCost,
        specs: formData.specs,
        date: new Date().toLocaleDateString('en-IN'),
        contractor_name: formData.contractor_name, // ✅ NEW: Include contractor name
      };
      const newMaterials = [...addedMaterials, newEntry];
      updateAddedMaterials(newMaterials);

      // Hide form after adding material (no toast for individual additions)
      setShowAddForm(false);

      // Scroll to top to show the added material
      setTimeout(() => {
        scrollViewRef.current?.scrollTo({ y: 0, animated: true });
      }, 100);
    }
    resetForm();
  };

  const handleEditMaterial = (index: number) => {
    const materialToEdit = addedMaterials[index];

    const specsArray = Object.entries(materialToEdit.specs || {}).map(([key, value]) => ({
      key,
      value: String(value),
    }));

    // Use per-unit cost directly (no calculation needed)
    const perUnitCost = materialToEdit.perUnitCost || 0; // ✅ UPDATED: Use perUnitCost directly

    setFormData({
      name: materialToEdit.name,
      unit: materialToEdit.unit,
      quantity: String(materialToEdit.quantity),
      perUnitCost: String(perUnitCost.toFixed(2)), // ✅ UPDATED: Use perUnitCost
      specs: materialToEdit.specs || {},
      contractor_name: materialToEdit.contractor_name || '', // ✅ NEW: Include contractor name
    });

    setCustomSpecs(specsArray);
    setEditingMaterialIndex(index);

    const templateEntry = Object.entries(MATERIAL_TEMPLATES).find(
      ([_, template]) => template.name === materialToEdit.name
    );
    if (templateEntry) {
      setSelectedTemplateKey(templateEntry[0]);
    } else {
      setSelectedTemplateKey(null);
    }

    // Show form when editing
    setShowAddForm(true);

    // Scroll to top when editing
    if (currentStep === 1) {
      handlePreviousStep();
    }
    
    // Scroll to form when editing (small delay to ensure form is rendered)
    setTimeout(() => {
      scrollViewRef.current?.scrollTo({ y: 0, animated: true });
    }, 100);
  };

  const handleCancelEdit = () => {
    setEditingMaterialIndex(null);
    setShowAddForm(false);
    resetForm();
  };

  const handleNextStep = () => {
    if (currentStep === 0) {
      if (addedMaterials.length === 0) {
        Alert.alert('Error', 'Please add at least one material');
        return;
      }
      Animated.timing(slideAnim, {
        toValue: -SCREEN_WIDTH,
        duration: 300,
        useNativeDriver: true,
      }).start(() => setCurrentStep(1));
    } else if (currentStep === 1) {
      // Step 1: Photos -> Step 2: Review & Purpose
      if (isUploadingMaterialImage) {
        Alert.alert('Upload In Progress', 'Please wait for your material photo to finish uploading.');
        return;
      }
      Animated.timing(slideAnim, {
        toValue: -SCREEN_WIDTH * 2,
        duration: 300,
        useNativeDriver: true,
      }).start(() => setCurrentStep(2));
    } else if (currentStep === 2) {
      // Step 2: Review & Purpose -> Step 3: Payment
      if (!purposeMessageRef.current.trim()) {
        Alert.alert(
          'Purpose Required',
          'Please describe what these materials are needed for. This helps with project tracking.',
          [{ text: 'OK', style: 'default' }]
        );
        return;
      }
      Animated.timing(slideAnim, {
        toValue: -SCREEN_WIDTH * 3,
        duration: 300,
        useNativeDriver: true,
      }).start(() => setCurrentStep(3));
    }
  };

  const handlePreviousStep = () => {
    if (currentStep === 3) {
      Animated.timing(slideAnim, {
        toValue: -SCREEN_WIDTH * 2,
        duration: 300,
        useNativeDriver: true,
      }).start();
      setCurrentStep(2);
    } else if (currentStep === 2) {
      Animated.timing(slideAnim, {
        toValue: -SCREEN_WIDTH,
        duration: 300,
        useNativeDriver: true,
      }).start();
      setCurrentStep(1);
    } else {
      Animated.timing(slideAnim, {
        toValue: 0,
        duration: 300,
        useNativeDriver: true,
      }).start();
      setCurrentStep(0);
    }
  };

  const handleSendRequest = async () => {
    const currentPurposeMessage = purposeMessageRef.current;
    const currentAddedMaterials = getCurrentMaterials();

    if (!canSubmitMaterials()) {
      Alert.alert(
        'No Materials Added',
        'Please go back and add at least one material.',
        [{ text: 'Go Back', onPress: () => { slideAnim.setValue(0); setCurrentStep(0); } }]
      );
      return;
    }

    if (paymentStatus === 'partial') {
      const paid = parseFloat(amountPaid);
      if (!amountPaid || isNaN(paid) || paid <= 0) {
        Alert.alert('Amount Required', 'Please enter the amount paid.');
        return;
      }
      const totalBatchCost = currentAddedMaterials.reduce(
        (sum, m) => sum + m.perUnitCost * m.quantity, 0
      );
      if (paid > totalBatchCost) {
        Alert.alert('Invalid Amount', 'Amount paid cannot exceed total material cost.');
        return;
      }
    }

    if (paymentStatus === 'partial' || paymentStatus === 'unpaid') {
      if (!commitmentDate) {
        Alert.alert(
          'Commitment Date Required',
          'Please set when this outstanding payment will be made.'
        );
        return;
      }
    }

    if (isUploadingBill || isUploadingMaterialImage) {
      Alert.alert('Upload In Progress', 'Please wait for photos to finish uploading.');
      return;
    }

    // On a partnership project, money paid now has to say whose money it was
    const somethingPaid = paymentStatus === 'full' || (paymentStatus === 'partial' && parseFloat(amountPaid) > 0);
    const attributePayment = somethingPaid && !!partnershipInfo.activePartnership;
    if (attributePayment && !effectivePaidBy) {
      setPaidByError('Choose who paid this bill.');
      Alert.alert('Who Paid?', 'Choose who paid this bill so it counts toward the right partner.');
      return;
    }

    if (isSubmitting) return;

    const totalBatchCost = currentAddedMaterials.reduce(
      (sum, m) => sum + m.perUnitCost * m.quantity, 0
    );
    const paidTotal = paymentStatus === 'full'
      ? totalBatchCost
      : (parseFloat(amountPaid) || 0);

    // One vendor bill covers the whole batch, so every material in this submit
    // carries the same bill references (the API de-dupes them per activity).
    const billPayload = billImages.length > 0 ? toBillPayload(billImages) : undefined;

    const formattedMaterials = currentAddedMaterials.map((material) => {
      const matCost = material.perUnitCost * material.quantity;
      let matAmountPaid = 0;
      if (paymentStatus === 'full') {
        matAmountPaid = matCost;
      } else if (paymentStatus === 'partial' && totalBatchCost > 0) {
        matAmountPaid = (matCost / totalBatchCost) * paidTotal;
      }
      return {
        materialName: material.name,
        unit: material.unit,
        qnt: material.quantity,
        specs: material.specs || {},
        perUnitCost: material.perUnitCost || 0,
        mergeIfExists: true,
        contractor_name: material.contractor_name || '',
        // No payment recorded → leave both fields undefined so the card shows no tag
        paymentStatus,
        amountPaid: paymentStatus !== undefined ? matAmountPaid : undefined,
        billingDate: billingDate || undefined,
        commitmentDate:
          paymentStatus === 'partial' || paymentStatus === 'unpaid'
            ? commitmentDate || undefined
            : undefined,
        billImages: billPayload,
        materialImages: materialImages.length > 0 ? materialImages : undefined,
        paidBy: attributePayment ? effectivePaidBy : undefined,
      };
    });

    try {
      setIsSubmitting(true);
      startLoadingAnimation();

      const materialCount = formattedMaterials.length;
      loadingToastRef.current = toast.loading(
        `Adding ${materialCount} material${materialCount > 1 ? 's' : ''}...`
      );

      handleClose(true);

      await onSubmit(formattedMaterials, currentPurposeMessage);

      if (loadingToastRef.current) {
        toast.dismiss(loadingToastRef.current);
        loadingToastRef.current = null;
      }
    } catch (error) {
      console.error('Error submitting materials:', error);

      if (loadingToastRef.current) {
        toast.dismiss(loadingToastRef.current);
        loadingToastRef.current = null;
      }

      toast.error('Failed to add materials. Please try again.');
    } finally {
      setIsSubmitting(false);
      stopLoadingAnimation();
    }
  };

  // Swipe gesture handlers
  const handleSwipeStart = () => {
    // Reset swipe state
    setIsSwipeComplete(false);
    
    // Light haptic feedback when starting to swipe
    try {
      Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    } catch (error) {
      console.log('Haptic feedback not available:', error);
    }
  };

  const handleSwipeMove = (gestureState: any) => {
    const { dx } = gestureState;
    const progress = Math.max(0, Math.min(dx / maxSwipeDistance, 1));
    
    swipeAnimation.setValue(progress);
    
    // Check if swipe is complete (70% of the way)
    if (progress >= 0.7 && !isSwipeComplete) {
      setIsSwipeComplete(true);
      // Haptic feedback when reaching the completion threshold
      try {
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
      } catch (error) {
        console.log('Haptic feedback not available:', error);
      }
    } else if (progress < 0.7 && isSwipeComplete) {
      setIsSwipeComplete(false);
      // Light haptic feedback when leaving the completion zone
      try {
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
      } catch (error) {
        console.log('Haptic feedback not available:', error);
      }
    }
  };

  const handleSwipeEnd = (gestureState: any) => {
    const { dx } = gestureState;
    const progress = dx / maxSwipeDistance;
    
    if (progress >= 0.7) {
      // Success haptic feedback
      try {
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      } catch (error) {
        console.log('Haptic feedback not available:', error);
      }
      
      // Complete the swipe — snap to end
      Animated.spring(swipeAnimation, {
        toValue: 1,
        speed: 20,
        bounciness: 2,
        useNativeDriver: false,
      }).start(() => {
        // Add a small delay to ensure all state updates are processed
        setTimeout(() => {
          handleSendRequest();
        }, 100);
      });
    } else {
      // Light haptic feedback for incomplete swipe
      try {
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
      } catch (error) {
        console.log('Haptic feedback not available:', error);
      }
      
      // Animate back to start with spring physics
      Animated.spring(swipeAnimation, {
        toValue: 0,
        speed: 12,
        bounciness: 8,
        useNativeDriver: false,
      }).start();
      setIsSwipeComplete(false);
    }
  };

  // Pan responder for swipe gesture
  const panResponder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => {
        const currentMaterials = addedMaterialsRef.current;
        return currentMaterials.length > 0;
      },
      onMoveShouldSetPanResponder: (_, gestureState) => {
        const currentMaterials = addedMaterialsRef.current;
        return currentMaterials.length > 0 && Math.abs(gestureState.dx) > Math.abs(gestureState.dy * 2);
      },
      onPanResponderGrant: handleSwipeStart,
      onPanResponderMove: (_, gestureState) => {
        const currentMaterials = addedMaterialsRef.current;
        if (currentMaterials.length > 0) {
          handleSwipeMove(gestureState);
        }
      },
      onPanResponderRelease: (_, gestureState) => {
        const currentMaterials = addedMaterialsRef.current;
        if (currentMaterials.length > 0) {
          handleSwipeEnd(gestureState);
        }
      },
    })
  ).current;

  const resetForm = () => {
    setFormData({
      name: '',
      unit: '',
      quantity: '',
      specs: {},
      perUnitCost: '', // ✅ UPDATED: Use perUnitCost instead of cost
      contractor_name: '', // ✅ NEW: Reset contractor name
    });
    setSelectedTemplateKey(null);
    setShowSpecDropdown(null);
    setShowUnitDropdown(false);
    setCustomSpecs([]);
    setEditingMaterialIndex(null);
  };

  const handleClose = (skipConfirmation = false) => {
    // Clean up loading toast if it exists
    if (loadingToastRef.current) {
      toast.dismiss(loadingToastRef.current);
      loadingToastRef.current = null;
    }
    
    // If skipConfirmation is true (from successful submit), close immediately
    if (skipConfirmation) {
      updateAddedMaterials([]);
      setPurposeMessage('');
      purposeMessageRef.current = '';
      setShowAddForm(true);
      setPaymentStatus(undefined);
      setAmountPaid('');
      setBillingDate('');
      setCommitmentDate('');
      setBillImages([]);
      setIsUploadingBill(false);
      setMaterialImages([]);
      setIsUploadingMaterialImage(false);
      setPaidBy(null);
      setPaidByError('');
      // The form is being emptied on purpose — no snapshot left to offer back.
      clearMaterialDraft();
      resetForm();
      setCurrentStep(0);
      slideAnim.setValue(0);
      swipeAnimation.setValue(0);
      setIsSwipeComplete(false);
      onClose();
      return;
    }

    // If there are added materials or form data, confirm before closing
    if (addedMaterials.length > 0 || formData.name || formData.quantity || formData.perUnitCost) {
      Alert.alert(
        'Discard Changes?',
        'You have unsaved materials. Are you sure you want to close?',
        [
          {
            text: 'Cancel',
            style: 'cancel',
          },
          {
            text: 'Discard',
            style: 'destructive',
            onPress: () => {
              if (loadingToastRef.current) {
                toast.dismiss(loadingToastRef.current);
                loadingToastRef.current = null;
              }
              updateAddedMaterials([]);
              setPurposeMessage('');
              purposeMessageRef.current = '';
              setShowAddForm(true);
              setPaymentStatus(undefined);
              setAmountPaid('');
              setBillingDate('');
              setCommitmentDate('');
              setBillImages([]);
              setIsUploadingBill(false);
              setPaidBy(null);
              setPaidByError('');
              // The form is being emptied on purpose — no snapshot left to offer back.
              clearMaterialDraft();
              resetForm();
              setCurrentStep(0);
              slideAnim.setValue(0);
              swipeAnimation.setValue(0);
              setIsSwipeComplete(false);
              onClose();
            },
          },
        ]
      );
    } else {
      // Clean up loading toast
      if (loadingToastRef.current) {
        toast.dismiss(loadingToastRef.current);
        loadingToastRef.current = null;
      }
      
      updateAddedMaterials([]);
      setPurposeMessage('');
      purposeMessageRef.current = '';
      setShowAddForm(true);
      setPaymentStatus(undefined);
      setAmountPaid('');
      setBillingDate('');
      setCommitmentDate('');
      setBillImages([]);
      setIsUploadingBill(false);
      setMaterialImages([]);
      setIsUploadingMaterialImage(false);
      setPaidBy(null);
      setPaidByError('');
      // The form is being emptied on purpose — no snapshot left to offer back.
      clearMaterialDraft();
      resetForm();
      setCurrentStep(0);
      slideAnim.setValue(0);
      swipeAnimation.setValue(0);
      setIsSwipeComplete(false);
      onClose();
    }
  };

  const getSpecFields = () => {
    if (!selectedTemplateKey) return [];
    const template = MATERIAL_TEMPLATES[selectedTemplateKey];
    return template?.specFields || [];
  };

  const specFields = getSpecFields();

  return (
    <Modal
      visible={visible}
      animationType="slide"
      onRequestClose={() => handleClose(false)}
      presentationStyle="fullScreen"
    >
      <SafeAreaView style={{ flex: 1, backgroundColor: Colors.background }}>
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          style={{ flex: 1 }}
          keyboardVerticalOffset={0}
        >
          <ProgressIndicator currentStep={currentStep} />

          <View style={{ flex: 1, overflow: 'hidden', backgroundColor: Colors.background }}>
            <Animated.View
              style={[
                {
                  position: 'absolute',
                  top: 0,
                  left: 0,
                  right: 0,
                  bottom: 0,
                  width: SCREEN_WIDTH,
                  backgroundColor: Colors.background,
                },
                { transform: [{ translateX: slideAnim }] }
              ]}
            >
              <AddMaterialsStep
                addedMaterials={addedMaterials}
                formData={formData}
                selectedTemplateKey={selectedTemplateKey}
                customSpecs={customSpecs}
                specFields={specFields}
                editingMaterialIndex={editingMaterialIndex}
                showUnitDropdown={showUnitDropdown}
                showSpecDropdown={showSpecDropdown}
                showAddForm={showAddForm}
                scrollViewRef={scrollViewRef}
                onTemplateSelect={handleTemplateSelect}
                onInputChange={handleInputChange}
                onSpecChange={handleSpecChange}
                onToggleUnitDropdown={() => setShowUnitDropdown(!showUnitDropdown)}
                onToggleSpecDropdown={(field) =>
                  setShowSpecDropdown(showSpecDropdown === field ? null : field)
                }
                onAddSpecClick={() => setShowAddSpecModal(true)}
                onRemoveCustomSpec={handleRemoveCustomSpec}
                onAddMaterial={handleAddMaterial}
                onEditMaterial={handleEditMaterial}
                onRemoveMaterial={(index) => {
                  const newMaterials = addedMaterials.filter((_, i) => i !== index);
                  updateAddedMaterials(newMaterials);
                }}
                onCancelEdit={handleCancelEdit}
                onClose={handleClose}
                vendorSuggestions={vendorSuggestions}
              />
            </Animated.View>

            <Animated.View
              style={[
                {
                  position: 'absolute',
                  top: 0,
                  left: SCREEN_WIDTH,
                  right: -SCREEN_WIDTH,
                  bottom: 0,
                  width: SCREEN_WIDTH,
                  backgroundColor: Colors.background,
                },
                { transform: [{ translateX: slideAnim }] }
              ]}
            >
              <MaterialPhotoStep
                materialImages={materialImages}
                onMaterialImagesChange={setMaterialImages}
                projectName={projectName}
                onBack={handlePreviousStep}
                onClose={handleClose}
                onSubmit={handleNextStep}
                onUploadingChange={setIsUploadingMaterialImage}
                onBeforeCapture={saveDraft}
              />
            </Animated.View>

            <Animated.View
              style={[
                {
                  position: 'absolute',
                  top: 0,
                  left: SCREEN_WIDTH * 2,
                  right: -SCREEN_WIDTH * 2,
                  bottom: 0,
                  width: SCREEN_WIDTH,
                  backgroundColor: Colors.background,
                },
                { transform: [{ translateX: slideAnim }] }
              ]}
            >
              <ReviewPurposeStep
                addedMaterials={addedMaterials}
                materialImages={materialImages}
                purposeMessage={purposeMessage}
                onPurposeChange={updatePurposeMessage}
                onBack={handlePreviousStep}
                onClose={handleClose}
                onEditMaterial={handleEditMaterial}
                onRemoveMaterial={(index) => {
                  const newMaterials = addedMaterials.filter((_, i) => i !== index);
                  updateAddedMaterials(newMaterials);
                }}
                onSubmit={handleNextStep}
              />
            </Animated.View>

            <Animated.View
              style={[
                {
                  position: 'absolute',
                  top: 0,
                  left: SCREEN_WIDTH * 3,
                  right: -SCREEN_WIDTH * 3,
                  bottom: 0,
                  width: SCREEN_WIDTH,
                  backgroundColor: Colors.background,
                },
                { transform: [{ translateX: slideAnim }] }
              ]}
            >
              <PaymentStep
                paymentStatus={paymentStatus}
                amountPaid={amountPaid}
                billingDate={billingDate}
                commitmentDate={commitmentDate}
                totalCost={addedMaterials.reduce((sum, m) => sum + m.perUnitCost * m.quantity, 0)}
                billImages={billImages}
                onPaymentStatusChange={setPaymentStatus}
                onAmountPaidChange={setAmountPaid}
                onBillingDateChange={setBillingDate}
                onCommitmentDateChange={setCommitmentDate}
                onBillImagesChange={setBillImages}
                onBillUploadingChange={setIsUploadingBill}
                onBeforeBillCapture={saveDraft}
                onBack={handlePreviousStep}
                onClose={handleClose}
                partnership={partnershipInfo.activePartnership}
                myPartnerId={partnershipInfo.myPartnerId}
                poolBalance={partnershipInfo.summary?.pool.balance}
                paidBy={effectivePaidBy}
                paidByError={paidByError}
                onPaidByChange={(value) => {
                  setPaidBy(value);
                  setPaidByError('');
                }}
              />
            </Animated.View>
          </View>

          {/* Floating Action Buttons */}
          {currentStep === 0 && addedMaterials.length > 0 && editingMaterialIndex === null && (
            <View style={styles.floatingButtonContainer}>
              <TouchableOpacity
                style={styles.floatingNextButton}
                onPress={handleNextStep}
                activeOpacity={0.8}
              >
                <Text style={styles.floatingNextButtonText}>
                  Next: Add Site Photos →
                </Text>
              </TouchableOpacity>
            </View>
          )}

          {currentStep === 1 && (
            <View style={styles.floatingButtonContainer}>
              <TouchableOpacity
                style={styles.floatingNextButton}
                onPress={handleNextStep}
                activeOpacity={0.8}
                disabled={isUploadingMaterialImage}
              >
                <Text style={styles.floatingNextButtonText}>
                  {isUploadingMaterialImage
                    ? 'Uploading Photo...'
                    : materialImages.length > 0
                      ? `Next: Review (${materialImages.length} Photo${materialImages.length > 1 ? 's' : ''}) →`
                      : 'Next: Review (Skip Photos) →'}
                </Text>
              </TouchableOpacity>
            </View>
          )}

          {currentStep === 2 && addedMaterials.length > 0 && (
            <View style={styles.floatingButtonContainer}>
              <TouchableOpacity
                style={styles.floatingNextButton}
                onPress={handleNextStep}
                activeOpacity={0.8}
              >
                <Text style={styles.floatingNextButtonText}>
                  Next: Payment →
                </Text>
              </TouchableOpacity>
            </View>
          )}

          {currentStep === 3 && (
            <View style={styles.floatingButtonContainer}>
              <TouchableOpacity
                style={[
                  styles.floatingSendButton,
                  (isSubmitting || isUploadingBill || isUploadingMaterialImage) && styles.floatingSendButtonDisabled,
                ]}
                onPress={handleSendRequest}
                activeOpacity={0.8}
                disabled={isSubmitting || isUploadingBill || isUploadingMaterialImage}
              >
                <Text style={styles.floatingSendButtonText}>
                  {isUploadingBill || isUploadingMaterialImage
                    ? 'Uploading media...'
                    : isSubmitting
                      ? 'Submitting...'
                      : 'Submit Materials'}
                </Text>
              </TouchableOpacity>
            </View>
          )}

          {/* Unused swipe-to-submit container kept for animation refs */}
          {false && currentStep === 99 && addedMaterials.length > 0 && (
            <View style={styles.floatingButtonContainer}>
              <View style={styles.swipeToSubmitContainer}>
                {/* Progress indicator above swipe */}
                <View style={styles.swipeProgressContainer}>
                  <View style={styles.swipeProgressTrack}>
                    <Animated.View
                      style={[
                        styles.swipeProgressFill,
                        {
                          width: swipeAnimation.interpolate({
                            inputRange: [0, 1],
                            outputRange: ['0%', '100%'],
                            extrapolate: 'clamp',
                          }),
                          backgroundColor: swipeAnimation.interpolate({
                            inputRange: [0, 0.7, 1],
                            outputRange: [Colors.primary, Colors.success, Colors.success],
                            extrapolate: 'clamp',
                          }),
                        }
                      ]}
                    />
                  </View>
                  <Animated.Text 
                    style={[
                      styles.swipeProgressText,
                      {
                        color: swipeAnimation.interpolate({
                          inputRange: [0, 0.7, 1],
                          outputRange: [Colors.textSecondary, Colors.success, Colors.success],
                          extrapolate: 'clamp',
                        }),
                      }
                    ]}
                  >
                    {tr(swipeProgress > 0.7 ? 'Release to Submit!' : 
                     swipeProgress > 0.3 ? 'Keep Swiping...' : 
                     'Swipe to Add Materials')}
                  </Animated.Text>
                </View>

                <View style={styles.swipeTrack} {...panResponder.panHandlers}>
                  {/* Animated fill behind the button */}
                  <Animated.View
                    style={[
                      styles.swipeFill,
                      {
                        width: swipeAnimation.interpolate({
                          inputRange: [0, 1],
                          outputRange: ['0%', '100%'],
                          extrapolate: 'clamp',
                        }),
                        backgroundColor: swipeAnimation.interpolate({
                          inputRange: [0, 0.5, 0.7, 1],
                          outputRange: ['rgba(59, 130, 246, 0.15)', 'rgba(59, 130, 246, 0.25)', 'rgba(16, 185, 129, 0.3)', 'rgba(16, 185, 129, 0.4)'],
                          extrapolate: 'clamp',
                        }),
                      }
                    ]}
                  />

                  {/* Shimmer arrow hints */}
                  <Animated.View
                    style={[
                      styles.shimmerContainer,
                      {
                        opacity: swipeAnimation.interpolate({
                          inputRange: [0, 0.15],
                          outputRange: [1, 0],
                          extrapolate: 'clamp',
                        }),
                      }
                    ]}
                  >
                    {[0, 1, 2].map((i) => (
                      <Animated.View
                        key={i}
                        style={{
                          opacity: shimmerAnim.interpolate({
                            inputRange: [0, 0.33 * i, 0.33 * i + 0.15, 0.33 * i + 0.33, 1],
                            outputRange: [0.15, 0.15, 0.5, 0.15, 0.15],
                            extrapolate: 'clamp',
                          }),
                        }}
                      >
                        <Ionicons name="chevron-forward" size={16} color="rgba(255,255,255,0.5)" />
                      </Animated.View>
                    ))}
                  </Animated.View>

                  {/* Swipe button with pulsing chevrons */}
                  <Animated.View 
                    style={[
                      styles.swipeButton,
                      {
                        transform: [{
                          translateX: swipeAnimation.interpolate({
                            inputRange: [0, 1],
                            outputRange: [0, maxSwipeDistance],
                            extrapolate: 'clamp',
                          })
                        }],
                        backgroundColor: swipeAnimation.interpolate({
                          inputRange: [0, 0.65, 0.7, 1],
                          outputRange: [Colors.primary, Colors.primary, Colors.success, Colors.success],
                          extrapolate: 'clamp',
                        }),
                      }
                    ]}
                  >
                    <Animated.View
                      style={{
                        transform: [{
                          translateX: pulseAnim.interpolate({
                            inputRange: [0, 1],
                            outputRange: [-2, 4],
                          }),
                        }],
                      }}
                    >
                      <Animated.View
                        style={{
                          opacity: swipeAnimation.interpolate({
                            inputRange: [0, 0.7, 1],
                            outputRange: [1, 1, 0],
                            extrapolate: 'clamp',
                          }),
                        }}
                      >
                        <View style={styles.doubleChevron}>
                          <Ionicons name="chevron-forward" size={22} color={Colors.onPrimary} style={styles.chevronFirst} />
                          <Ionicons name="chevron-forward" size={22} color="rgba(255,255,255,0.6)" style={styles.chevronSecond} />
                        </View>
                      </Animated.View>
                      <Animated.View
                        style={[
                          styles.checkmarkOverlay,
                          {
                            opacity: swipeAnimation.interpolate({
                              inputRange: [0, 0.65, 0.7, 1],
                              outputRange: [0, 0, 1, 1],
                              extrapolate: 'clamp',
                            }),
                          }
                        ]}
                      >
                        <Ionicons name="checkmark" size={28} color={Colors.onPrimary} />
                      </Animated.View>
                    </Animated.View>
                  </Animated.View>
                  
                  {/* Text */}
                  <View style={styles.swipeTextContainer}>
                    <Animated.Text 
                      style={[
                        styles.swipeText,
                        {
                          opacity: swipeAnimation.interpolate({
                            inputRange: [0, 0.3],
                            outputRange: [1, 0],
                            extrapolate: 'clamp',
                          }),
                        }
                      ]}
                    >
                      {tr('Swipe to Add Materials')}
                    </Animated.Text>
                  </View>
                </View>
              </View>
            </View>
          )}
        </KeyboardAvoidingView>

        <CustomSpecModal
          visible={showAddSpecModal}
          onClose={() => setShowAddSpecModal(false)}
          onAdd={handleAddCustomSpec}
        />

        {/* Loading Overlay */}
        {isAddingMaterials && (
          <View style={styles.loadingOverlay}>
            <View style={styles.loadingContainer}>
              <Animated.View
                style={[
                  styles.loadingIconContainer,
                  {
                    transform: [
                      {
                        rotate: loadingAnimation.interpolate({
                          inputRange: [0, 1],
                          outputRange: ['0deg', '360deg'],
                        }),
                      },
                    ],
                  },
                ]}
              >
                <Ionicons name="cube" size={48} color={Colors.primaryText} />
              </Animated.View>
              <Text style={styles.loadingTitle}>Adding Materials</Text>
              <Text style={styles.loadingSubtitle}>Please wait while we process your materials</Text>
              <View style={styles.loadingDots}>
                <Animated.View style={[styles.loadingDot, { opacity: loadingAnimation }]} />
                <Animated.View
                  style={[
                    styles.loadingDot,
                    {
                      opacity: loadingAnimation.interpolate({
                        inputRange: [0, 0.5, 1],
                        outputRange: [0.3, 1, 0.3],
                      }),
                    },
                  ]}
                />
                <Animated.View
                  style={[
                    styles.loadingDot,
                    {
                      opacity: loadingAnimation.interpolate({
                        inputRange: [0, 1],
                        outputRange: [1, 0.3],
                      }),
                    },
                  ]}
                />
              </View>
            </View>
          </View>
        )}
      </SafeAreaView>
    </Modal>
  );
};

type Styles = {
  [key: string]: ViewStyle | TextStyle | any;
};

const styles = themed(() => (StyleSheet.create<Styles>({
  floatingButtonContainer: {
    position: 'absolute' as const,
    bottom: 0,
    left: 0,
    right: 0,
    backgroundColor: Colors.surface,
    paddingHorizontal: 20,
    paddingVertical: 16,
    borderTopWidth: 1,
    borderTopColor: Colors.border,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: -4 },
    shadowOpacity: 0.1,
    shadowRadius: 12,
    elevation: 8,
  },
  floatingNextButton: {
    backgroundColor: Colors.success,
    borderRadius: 10,
    padding: 16,
    alignItems: 'center' as const,
    shadowColor: '#10B981',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 8,
    elevation: 4,
  },
  floatingNextButtonText: {
    color: Colors.onPrimary,
    fontSize: 16,
    fontWeight: '600' as const,
  },
  floatingSendButton: {
    backgroundColor: Colors.primary,
    borderRadius: 10,
    padding: 16,
    alignItems: 'center' as const,
    shadowColor: '#3A78B5',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 8,
    elevation: 4,
  },
  floatingSendButtonText: {
    color: Colors.onPrimary,
    fontSize: 16,
    fontWeight: '600' as const,
  },
  floatingSendButtonDisabled: {
    backgroundColor: Colors.primary,
    opacity: 0.7,
  },
  loadingContainer: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
    gap: 12,
     backgroundColor: Colors.surface,
    borderRadius: 16,
    padding: 32,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.3,
    shadowRadius: 16,
    elevation: 8,
    minWidth: 200,
  },
  //   loadingContainer: {
   
  // },
  loadingSpinner: {
    width: 24,
    height: 24,
    justifyContent: 'center' as const,
    alignItems: 'center' as const,
  },
  loadingText: {
    fontSize: 19,
  },
  // Swipe to Submit Styles
  swipeToSubmitContainer: {
    width: '100%',
  },
  swipeProgressContainer: {
    marginBottom: 8,
    alignItems: 'center' as const,
  },
  swipeProgressTrack: {
    width: '100%',
    height: 4,
    backgroundColor: Colors.fillStrong,
    borderRadius: 2,
    overflow: 'hidden' as const,
    marginBottom: 6,
  },
  swipeProgressFill: {
    height: '100%',
    borderRadius: 2,
  },
  swipeProgressText: {
    fontSize: 12,
    fontWeight: '600' as const,
    textAlign: 'center' as const,
    letterSpacing: 0.5,
  },
  swipeTrack: {
    backgroundColor: '#1E293B',
    borderRadius: 32,
    height: 64,
    position: 'relative' as const,
    justifyContent: 'center' as const,
    alignItems: 'flex-start' as const,
    overflow: 'hidden' as const,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.25,
    shadowRadius: 8,
    elevation: 8,
  },
  swipeFill: {
    position: 'absolute' as const,
    left: 0,
    top: 0,
    bottom: 0,
    borderRadius: 32,
  },
  shimmerContainer: {
    position: 'absolute' as const,
    left: 68,
    top: 0,
    bottom: 0,
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    gap: 2,
    zIndex: 1,
  },
  swipeButton: {
    position: 'absolute' as const,
    left: 5,
    top: 5,
    width: 54,
    height: 54,
    borderRadius: 27,
    justifyContent: 'center' as const,
    alignItems: 'center' as const,
    zIndex: 3,
    shadowColor: '#3A78B5',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.5,
    shadowRadius: 8,
    elevation: 6,
  },
  doubleChevron: {
    flexDirection: 'row' as const,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
  },
  chevronFirst: {
    marginRight: -8,
  },
  chevronSecond: {
    marginLeft: -8,
  },
  checkmarkOverlay: {
    position: 'absolute' as const,
    justifyContent: 'center' as const,
    alignItems: 'center' as const,
  },
  swipeTextContainer: {
    position: 'absolute' as const,
    left: 0,
    right: 0,
    top: 0,
    bottom: 0,
    justifyContent: 'center' as const,
    alignItems: 'center' as const,
    zIndex: 1,
  },
  swipeText: {
    fontSize: 14,
    fontWeight: '700' as const,
    color: 'rgba(255, 255, 255, 0.7)',
    letterSpacing: 1.5,
    textTransform: 'uppercase' as const,
  },
  // Loading Overlay Styles
  loadingOverlay: {
    position: 'absolute' as const,
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'rgba(0, 0, 0, 0.5)',
    justifyContent: 'center' as const,
    alignItems: 'center' as const,
    zIndex: 1000,
  },

  loadingIconContainer: {
    marginBottom: 16,
  },
  loadingTitle: {
    fontSize: 19,
    fontWeight: '600' as const,
    color: Colors.textPrimary,
    marginBottom: 8,
    textAlign: 'center' as const,
  },
  loadingSubtitle: {
    fontSize: 14,
    color: Colors.textSecondary,
    textAlign: 'center' as const,
    marginBottom: 20,
  },
  loadingDots: {
    flexDirection: 'row' as const,
    gap: 8,
  },
  loadingDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: Colors.primary,
  },
})));

export default MaterialFormModal;
