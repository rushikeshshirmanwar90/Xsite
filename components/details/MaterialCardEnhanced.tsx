import { Colors, themed } from '@/constants/theme';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import React, { useRef, useState } from 'react';
import { Animated, Image, Modal, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View, Alert } from 'react-native';
import BillViewerModal from '@/components/common/BillViewerModal';
import apiClient from '@/utils/axiosConfig';
import PaymentStep, { PaymentStatus } from '@/components/details/materialform/PaymentStep';
import PaidByPicker from '@/components/partnership/PaidByPicker';
import { PaidBy, reportLedgerResult } from '@/functions/partnership';
import { invalidateProjectPartnership, useProjectPartnership } from '@/hooks/useProjectPartnership';
import { BillImage, toBillPayload } from '@/utils/billUpload';
import MaterialVendors from '@/components/payments/MaterialVendors';
import { hasStockLeft } from '@/utils/materialCost';
import type { PayTarget } from '@/utils/materialPurchases';
import { answerWarnings, isNoAnswer, PAYMENT_UNKNOWN_MESSAGE, serverMessage } from '@/utils/serverMessage';

/** A vendor bill photo attached to a purchase batch (see utils/billUpload). */
interface BillImageRef {
    url: string;
    publicId?: string;
    uploadedAt?: string;
}

interface MaterialVariant {
    _id: string;
    specs: Record<string, any>;
    quantity: number;
    cost: number;
    miniSectionId?: string;
    contractor_name?: string;
    paymentStatus?: 'full' | 'partial' | 'unpaid';
    amountPaid?: number;
    phaseId?: string;
    phaseName?: string;
    billingDate?: string;
    billImages?: BillImageRef[];
    materialImages?: any[];
    commitment?: PaymentCommitmentRef | null;
}

/** Live payment-commitment status for a batch, attached by the material GET. */
interface PaymentCommitmentRef {
    _id: string;
    status: 'pending' | 'reminded' | 'overdue' | 'resolved';
    commitmentDate: string;
    amountDue?: number;
}

interface GroupedMaterial {
    name: string;
    unit: string;
    icon: any;
    color: string;
    date: string;
    specs?: Record<string, any>; // ✅ NEW: Specifications for this material variant
    variants: MaterialVariant[];
    totalQuantity: number;
    totalCost: number;
    totalImported?: number; // Total quantity ever imported
    totalUsed?: number; // Total quantity used so far
    currentlyAvailable?: number; // ✅ NEW: Currently available quantity
    miniSectionId?: string;
    contractor_name?: string; // Vendor/contractor (group-level fallback)
    // ✅ Vendor payment (aggregated across this group's batches)
    paymentStatus?: 'full' | 'partial' | 'unpaid';
    amountPaid?: number; // Total paid to the vendor across all batches
    paymentTotalCost?: number; // Total purchase cost across all batches
    amountRemaining?: number; // Outstanding amount still owed
    usageLocations?: { miniSectionId: string; qty: number }[]; // Where this material was used, project-wide
    // Vendor bill photos across this group's purchase batches, and the most recent
    // bill date. Both undefined/empty when the material was added without a bill.
    billImages?: BillImageRef[];
    materialImages?: any[];
    billingDate?: string;
    // Worst open payment commitment across this group's batches (see
    // MaterialVariant.commitment) — null/undefined when nothing is open.
    commitment?: PaymentCommitmentRef | null;
}

interface MiniSection {
    _id: string;
    name: string;
}

interface Project {
    _id: string;
    name: string;
    description?: string;
}

interface MaterialCardEnhancedProps {
    material: GroupedMaterial;
    animation: Animated.Value;
    activeTab: 'imported' | 'used';
    onAddUsage: (materialName: string, unit: string, variantId: string, quantity: number, specs: Record<string, any>) => void;
    onTransferMaterial?: (materialName: string, unit: string, variantId: string, quantity: number, specs: Record<string, any>, targetProjectId: string) => void;
    miniSections?: MiniSection[];
    showMiniSectionLabel?: boolean;
    currentProjectId?: string;
    userType?: string; // Add userType prop to control transfer button visibility
    onRefresh?: () => void; // Add refresh callback
    canEdit?: boolean; // Admin-only edit, allowed only when material is unused
    lowStockThreshold?: number; // % of total purchase remaining at/below which stock is flagged low
    isIgnored?: boolean; // Low stock alert dismissed by the user for this material — hides the Low Stock badge
    hidePaymentStatus?: boolean; // Hide payment status & commitments (e.g. for staff login)
}

// App's primary blue, used for every spec chip.
const SPEC_CHIP_COLOR = themed(() => ({ bg: Colors.primaryLight, text: Colors.primaryText }));

const MaterialCardEnhanced: React.FC<MaterialCardEnhancedProps> = ({
    material,
    animation,
    activeTab,
    onAddUsage,
    onTransferMaterial,
    miniSections = [],
    showMiniSectionLabel = false,
    currentProjectId,
    userType = 'staff', // Default to 'staff' if not provided
    onRefresh, // Add refresh callback
    canEdit = false, // Admin-only edit, allowed only when material is unused
    lowStockThreshold = 10,
    isIgnored = false,
    hidePaymentStatus = false,
}) => {
    // ✅ DEBUG: Log material values being passed to component
    console.log(`\n🎯 MATERIAL CARD DEBUG: ${material.name}`);
    console.log(`   totalQuantity: ${material.totalQuantity}`);
    console.log(`   totalImported: ${material.totalImported}`);
    console.log(`   totalUsed: ${material.totalUsed}`);
    console.log(`   currentlyAvailable: ${material.currentlyAvailable}`);
    console.log(`   activeTab: ${activeTab}`);
    
    // Format date to readable format (e.g., "15 Jan 2024")
    const formatDate = (dateString: string): string => {
        try {
            const date = new Date(dateString);
            
            // Check if date is valid
            if (isNaN(date.getTime())) {
                return 'Invalid Date';
            }
            
            // Format: "15 Jan 2024"
            const day = date.getDate();
            const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
            const month = monthNames[date.getMonth()];
            const year = date.getFullYear();
            
            return `${day} ${month} ${year}`;
        } catch (error) {
            console.error('Error formatting date:', error);
            return 'Invalid Date';
        }
    };

    // Get mini-section name by ID
    const getMiniSectionName = (miniSectionId?: string): string => {
        if (!miniSectionId) return 'Unassigned';
        const section = miniSections.find(s => s._id === miniSectionId);
        return section ? section.name : 'Unknown Section';
    };
    const [showDetailPopup, setShowDetailPopup] = useState(false);
    // Index of the bill photo opened in the full-screen viewer; null = closed
    const [billViewerIndex, setBillViewerIndex] = useState<number | null>(null);
    const [materialPhotoViewerIndex, setMaterialPhotoViewerIndex] = useState<number | null>(null);
    const [showUsageModal, setShowUsageModal] = useState(false);
    const [selectedVariant, setSelectedVariant] = useState<MaterialVariant | null>(null);
    // Batches with stock left. A used-up batch stays on the card while money is due on it,
    // but it can't be used, moved or added to.
    const stockedVariants = (material.variants || []).filter(v => hasStockLeft(v));
    const [usageQuantity, setUsageQuantity] = useState('');
    const [showVariantSelector, setShowVariantSelector] = useState(false);
    
    // Transfer functionality states
    const [showTransferModal, setShowTransferModal] = useState(false);
    const [showProjectSelector, setShowProjectSelector] = useState(false);
    const [selectedTransferVariant, setSelectedTransferVariant] = useState<MaterialVariant | null>(null);
    const [transferQuantity, setTransferQuantity] = useState('');
    const [selectedProject, setSelectedProject] = useState<Project | null>(null);
    const [availableProjects, setAvailableProjects] = useState<Project[]>([]);
    const [loadingProjects, setLoadingProjects] = useState(false);
    const [variantSelectionMode, setVariantSelectionMode] = useState<'usage' | 'transfer' | 'addStock' | 'edit'>('usage');

    // Add Stock functionality states
    const [showAddStockModal, setShowAddStockModal] = useState(false);
    const [selectedStockVariant, setSelectedStockVariant] = useState<MaterialVariant | null>(null);
    const [addStockQuantity, setAddStockQuantity] = useState('');
    const [addStockCost, setAddStockCost] = useState('');
    const [addStockVendor, setAddStockVendor] = useState('');
    // Add Stock — payment step (bill photo + commitment date when partial/unpaid)
    const [addStockStep, setAddStockStep] = useState<'details' | 'payment'>('details');
    const [addStockPaymentStatus, setAddStockPaymentStatus] = useState<PaymentStatus | undefined>(undefined);
    const [addStockAmountPaid, setAddStockAmountPaid] = useState('');
    const [addStockBillingDate, setAddStockBillingDate] = useState('');
    const [addStockCommitmentDate, setAddStockCommitmentDate] = useState('');
    const [addStockBillImages, setAddStockBillImages] = useState<BillImage[]>([]);
    const [addStockUploadingBill, setAddStockUploadingBill] = useState(false);
    const [isAddingStock, setIsAddingStock] = useState(false);

    // Do Payment functionality states
    const [showPaymentModal, setShowPaymentModal] = useState(false);
    // Set when one vendor is paid from "Bought from"; null pays every vendor's batches (the Pay on the card)
    const [payTarget, setPayTarget] = useState<PayTarget | null>(null);
    const router = useRouter();
    const [paymentInput, setPaymentInput] = useState('');
    const [isSubmittingPayment, setIsSubmittingPayment] = useState(false);
    // Set at once, before React re-renders, so a double tap can't send two payments.
    // The server can't spot a repeated payment until Steps 9 and 15 (requestId).
    const paymentInFlight = useRef(false);

    // Who paid — asked on both payment flows when the project has a partnership.
    // The state holds an explicit choice; until one is made, the recorder is assumed.
    const partnershipInfo = useProjectPartnership(currentProjectId);
    const [paymentPaidByChoice, setPaymentPaidBy] = useState<PaidBy | null>(null);
    const [paymentPaidByError, setPaymentPaidByError] = useState('');
    const [addStockPaidByChoice, setAddStockPaidBy] = useState<PaidBy | null>(null);
    const [addStockPaidByError, setAddStockPaidByError] = useState('');
    const paymentPaidBy = paymentPaidByChoice ?? partnershipInfo.defaultPaidBy;
    const addStockPaidBy = addStockPaidByChoice ?? partnershipInfo.defaultPaidBy;

    // Edit Stock functionality states (admin-only, unused materials)
    const [showEditModal, setShowEditModal] = useState(false);
    const [selectedEditVariant, setSelectedEditVariant] = useState<MaterialVariant | null>(null);
    const [editName, setEditName] = useState('');
    const [editUnit, setEditUnit] = useState('');
    const [editQuantity, setEditQuantity] = useState('');
    const [editCost, setEditCost] = useState('');
    const [editVendor, setEditVendor] = useState('');
    const [editSpecs, setEditSpecs] = useState<Record<string, string>>({});
    const [savingEdit, setSavingEdit] = useState(false);

    // Transfer functionality functions
    const fetchAvailableProjects = async () => {
        try {
            console.log('🔍 Fetching available projects for transfer...');
            setLoadingProjects(true);
            
            // Get client ID
            const { getClientId } = await import('@/functions/clientId');
            const clientId = await getClientId();
            
            console.log('📋 Client ID:', clientId);
            
            if (!clientId) {
                throw new Error('Client ID not found');
            }

            // Import domain
            const { domain } = await import('@/lib/domain');
            
            // Fetch projects from API
            console.log('🌐 Fetching projects from API...');
            const response = await apiClient.get(`/api/project?clientId=${clientId}`);
            
            console.log('✅ API Response:', response.data);
            console.log('📊 Response structure:', {
                success: response.data.success,
                hasData: !!response.data.data,
                hasProjects: !!(response.data.data?.projects || response.data.projects),
                dataKeys: Object.keys(response.data.data || {}),
                rootKeys: Object.keys(response.data)
            });

            if (response.data.success && response.data.data) {
                // Try multiple possible response structures
                let projectsList = response.data.data.projects || 
                                  response.data.projects || 
                                  response.data.data || 
                                  [];
                
                console.log('📦 Raw projects list:', projectsList);
                console.log('📦 Projects list length:', Array.isArray(projectsList) ? projectsList.length : 'Not an array');
                
                // If projectsList is not an array, try to extract it
                if (!Array.isArray(projectsList)) {
                    console.warn('⚠️ Projects list is not an array, trying to extract...');
                    if (projectsList.projects && Array.isArray(projectsList.projects)) {
                        projectsList = projectsList.projects;
                    } else {
                        projectsList = [];
                    }
                }
                
                // Filter out current project
                const projects = projectsList
                    .filter((project: any) => {
                        const isCurrentProject = project._id === currentProjectId;
                        console.log(`  - Project: ${project.name} (${project._id}) - Current: ${isCurrentProject}`);
                        return !isCurrentProject;
                    })
                    .map((project: any) => ({
                        _id: project._id,
                        name: project.name,
                        description: project.description
                    }));
                
                console.log('✅ Filtered projects:', projects.length);
                projects.forEach((p: any, i: number) => {
                    console.log(`  ${i + 1}. ${p.name} (${p._id})`);
                });
                
                setAvailableProjects(projects);
                
                if (projects.length === 0) {
                    console.warn('⚠️ No projects available for transfer (all filtered out or empty list)');
                    Alert.alert('No Projects', 'No other projects available for material transfer.');
                }
            } else {
                console.error('❌ API response not successful or missing data');
                throw new Error('Failed to fetch projects');
            }
        } catch (error: any) {
            console.error('❌ Error fetching projects:', error);
            console.error('   - Message:', error?.message);
            console.error('   - Response:', error?.response?.data);
            Alert.alert('Error', 'Failed to load available projects. Please try again.');
        } finally {
            setLoadingProjects(false);
        }
    };

    const handleOpenTransferModal = () => {
        setShowDetailPopup(false);
        if (stockedVariants.length === 0) return;

        if (stockedVariants.length === 1) {
            setSelectedTransferVariant(stockedVariants[0]);
            setTransferQuantity('');
            fetchAvailableProjects();
            setShowProjectSelector(true);
        } else {
            // Multiple variants, show selector first
            setVariantSelectionMode('transfer');
            setShowVariantSelector(true);
        }
    };

    const handleSelectProject = (project: Project) => {
        setSelectedProject(project);
        setShowProjectSelector(false);
        setShowTransferModal(true);
    };

    const handleTransferMaterial = () => {
        if (!selectedTransferVariant || !selectedProject || !transferQuantity || parseFloat(transferQuantity) <= 0) {
            Alert.alert('Error', 'Please fill in all required fields');
            return;
        }

        const quantity = parseFloat(transferQuantity);
        if (quantity > selectedTransferVariant.quantity) {
            Alert.alert('Error', `Cannot transfer more than available quantity (${selectedTransferVariant.quantity} ${material.unit})`);
            return;
        }

        Alert.alert(
            'Confirm Transfer',
            `Transfer ${quantity} ${material.unit} of ${material.name} to "${selectedProject.name}"?`,
            [
                { text: 'Cancel', style: 'cancel' },
                {
                    text: 'Transfer',
                    style: 'default',
                    onPress: () => {
                        if (onTransferMaterial) {
                            onTransferMaterial(
                                material.name,
                                material.unit,
                                selectedTransferVariant._id,
                                quantity,
                                selectedTransferVariant.specs,
                                selectedProject._id
                            );
                        }
                        
                        // Reset states
                        setShowTransferModal(false);
                        setSelectedTransferVariant(null);
                        setSelectedProject(null);
                        setTransferQuantity('');
                    }
                }
            ]
        );
    };

    // Get suggested quantity based on material type
    const getSuggestedQuantity = (materialName: string, unit: string): number => {
        const lowerName = materialName.toLowerCase();
        const lowerUnit = unit.toLowerCase();

        // Bricks - large quantities
        if (lowerName.includes('brick') || lowerUnit.includes('piece')) {
            return 100;
        }
        // Cement - medium quantities
        if (lowerName.includes('cement') || lowerUnit.includes('bag')) {
            return 10;
        }
        // Steel/Rod - small quantities
        if (lowerName.includes('steel') || lowerName.includes('rod') || lowerUnit.includes('kg')) {
            return 5;
        }
        // Sand/Gravel - medium quantities
        if (lowerName.includes('sand') || lowerName.includes('gravel')) {
            return 10;
        }
        // Default
        return 10;
    };

    const handleOpenUsageModal = () => {
        if (stockedVariants.length === 0) return;
        if (stockedVariants.length === 1) {
            setSelectedVariant(stockedVariants[0]);
            setUsageQuantity(getSuggestedQuantity(material.name, material.unit).toString());
            setShowUsageModal(true);
        } else {
            // Multiple variants, show selector first
            setVariantSelectionMode('usage');
            setShowVariantSelector(true);
        }
    };

    const handleSelectVariant = (variant: MaterialVariant) => {
        if (variantSelectionMode === 'usage') {
            setSelectedVariant(variant);
            setUsageQuantity(getSuggestedQuantity(material.name, material.unit).toString());
            setShowVariantSelector(false);
            setShowUsageModal(true);
        } else if (variantSelectionMode === 'transfer') {
            setSelectedTransferVariant(variant);
            setTransferQuantity('');
            setShowVariantSelector(false);
            fetchAvailableProjects();
            setShowProjectSelector(true);
        } else if (variantSelectionMode === 'addStock') {
            setSelectedStockVariant(variant);
            setAddStockQuantity('');
            setAddStockCost('');
            setAddStockVendor(variant.contractor_name || '');
            resetAddStockPaymentState();
            setShowVariantSelector(false);
            setShowAddStockModal(true);
        } else if (variantSelectionMode === 'edit') {
            openEditModalForVariant(variant);
            setShowVariantSelector(false);
        }
    };

    // Edit Stock: pre-fill the edit modal from the chosen variant
    const openEditModalForVariant = (variant: MaterialVariant) => {
        setSelectedEditVariant(variant);
        setEditName(material.name);
        setEditUnit(material.unit);
        setEditQuantity(String(variant.quantity ?? ''));
        setEditCost(String(variant.cost ?? ''));
        setEditVendor(variant.contractor_name || '');
        const specEntries: Record<string, string> = {};
        Object.entries(variant.specs || {}).forEach(([key, value]) => {
            specEntries[key] = value === undefined || value === null ? '' : String(value);
        });
        setEditSpecs(specEntries);
        setShowEditModal(true);
    };

    const handleOpenEditModal = () => {
        setShowDetailPopup(false);

        if (material.variants.length === 1) {
            openEditModalForVariant(material.variants[0]);
        } else {
            setVariantSelectionMode('edit');
            setShowVariantSelector(true);
        }
    };

    const handleSaveEdit = async () => {
        if (!selectedEditVariant) return;

        const quantity = parseFloat(editQuantity);
        const perUnitCost = editCost === '' ? 0 : parseFloat(editCost);

        if (!editName.trim()) {
            Alert.alert('Error', 'Material name cannot be empty');
            return;
        }
        if (!editUnit.trim()) {
            Alert.alert('Error', 'Unit cannot be empty');
            return;
        }
        if (Number.isNaN(quantity) || quantity <= 0) {
            Alert.alert('Error', 'Please enter a valid quantity (greater than 0)');
            return;
        }
        if (Number.isNaN(perUnitCost) || perUnitCost < 0) {
            Alert.alert('Error', 'Cost cannot be negative');
            return;
        }

        try {
            setSavingEdit(true);

            // Preserve original spec value types where possible (numbers stay numbers)
            const originalSpecs = selectedEditVariant.specs || {};
            const updatedSpecs: Record<string, any> = {};
            Object.entries(editSpecs).forEach(([key, value]) => {
                const original = (originalSpecs as Record<string, any>)[key];
                if (typeof original === 'number' && value.trim() !== '' && !Number.isNaN(Number(value))) {
                    updatedSpecs[key] = Number(value);
                } else {
                    updatedSpecs[key] = value;
                }
            });

            const response = await apiClient.patch(
                `/api/material?projectId=${currentProjectId}&materialId=${selectedEditVariant._id}`,
                {
                    name: editName.trim(),
                    unit: editUnit.trim(),
                    qnt: quantity,
                    perUnitCost: perUnitCost,
                    specs: updatedSpecs,
                    contractor_name: editVendor.trim() || undefined,
                }
            );

            if (response.data?.success) {
                Alert.alert('Success', 'Stock updated successfully');
                setShowEditModal(false);
                setSelectedEditVariant(null);
                if (onRefresh) {
                    onRefresh();
                }
            } else {
                throw new Error(response.data?.message || response.data?.error || 'Failed to update stock');
            }
        } catch (error: any) {
            // The server says why: stock used or moved, a shop-order batch, or a total
            // below what is already paid
            const status = error?.response?.status;
            if (status === 409 || status === 400) {
                Alert.alert('Cannot Edit', serverMessage(error, 'This stock has already been used and can no longer be edited.'));
            } else if (isNoAnswer(error)) {
                Alert.alert('No Answer From the Server', 'The change may already be saved. Check the stock before trying again.');
                onRefresh?.();
            } else {
                Alert.alert('Error', serverMessage(error, error?.message || 'Failed to update stock'));
            }
        } finally {
            setSavingEdit(false);
        }
    };

    const handleAddUsage = () => {
        if (!selectedVariant || !usageQuantity || parseFloat(usageQuantity) <= 0) {
            console.warn('⚠️ Cannot add usage: Missing variant or invalid quantity');
            return;
        }

        const quantity = parseFloat(usageQuantity);
        if (quantity > selectedVariant.quantity) {
            alert(`Cannot use more than available quantity (${selectedVariant.quantity} ${material.unit})`);
            return;
        }

        console.log('=== MATERIAL CARD: Calling onAddUsage ===');
        console.log('Material Name:', material.name);
        console.log('Unit:', material.unit);
        console.log('Variant ID:', selectedVariant._id);
        console.log('Quantity:', quantity);
        console.log('Specs:', selectedVariant.specs);
        console.log('=========================================');

        onAddUsage(material.name, material.unit, selectedVariant._id, quantity, selectedVariant.specs);
        setShowUsageModal(false);
        setUsageQuantity('');
        setSelectedVariant(null);
    };

    const formatSpecs = (specs: Record<string, any>): string => {
        if (!specs || Object.keys(specs).length === 0) return 'Standard';
        return Object.entries(specs)
            .map(([key, value]) => `${key}: ${value}`)
            .join(', ');
    };

    const getQuickAddButtons = () => {
        const suggested = getSuggestedQuantity(material.name, material.unit);
        return [
            Math.floor(suggested / 2),
            suggested,
            suggested * 2,
            suggested * 5
        ];
    };

    // Do Payment functionality — records a vendor payment against this material's
    // outstanding balance across all of its batches (variants).
    const handleOpenPaymentModal = (target: PayTarget | null = null) => {
        setPayTarget(target);
        const due = target ? target.dueRupees : amountRemaining;
        // Default the input to the full outstanding amount for a quick "pay in full".
        setPaymentInput(due > 0 ? String(Math.round(due)) : '');
        setPaymentPaidBy(null);
        setPaymentPaidByError('');
        setShowPaymentModal(true);
    };

    const handleRecordPayment = async () => {
        const amount = parseFloat(paymentInput);
        if (!amount || Number.isNaN(amount) || amount <= 0) {
            Alert.alert('Invalid Amount', 'Please enter a valid payment amount greater than 0.');
            return;
        }
        if (amount > payDue + 0.01) {
            Alert.alert(
                'Amount Too High',
                `Payment cannot exceed the outstanding amount of ₹${payDue.toLocaleString('en-IN')}.`
            );
            return;
        }
        if (partnershipInfo.activePartnership && !paymentPaidBy) {
            setPaymentPaidByError('Choose who paid this.');
            Alert.alert('Who Paid?', 'Choose who paid this so it counts toward the right partner.');
            return;
        }
        if (isSubmittingPayment || paymentInFlight.current) return;
        paymentInFlight.current = true;

        try {
            setIsSubmittingPayment(true);
            const { getClientId } = await import('@/functions/clientId');
            const clientId = await getClientId();
            if (!clientId || !currentProjectId) {
                Alert.alert('Error', 'Missing project or client information.');
                return;
            }

            // All batches in this group; the backend applies the payment only to the
            // ones that still have an outstanding balance.
            // Paying one vendor: only that vendor's batches.
            const materialIds = payTarget
                ? payTarget.batchIds
                : (material.variants || []).map(v => v._id).filter(Boolean);

            const res = await apiClient.post('/api/material/payment', {
                projectId: currentProjectId,
                clientId,
                materialIds,
                amountPaid: amount,
                paidBy: partnershipInfo.activePartnership ? paymentPaidBy : undefined,
            });

            if (res.data?.success) {
                reportLedgerResult(res.data?.data?.partnershipLedger);
                if (partnershipInfo.activePartnership) invalidateProjectPartnership(currentProjectId);
                setShowPaymentModal(false);
                setPaymentInput('');
                // The message also says when a shop-account payment was added first.
                // Warnings (an order that no longer matches this site, a shop order not
                // updated yet) are shown with it. The old server sends none.
                const warnings = answerWarnings(res.data);
                const text = [res.data?.message || 'Payment recorded successfully.', ...warnings].join('\n\n');
                Alert.alert(warnings.length > 0 ? 'Payment Recorded, Please Check' : 'Payment Recorded', text);
            } else {
                Alert.alert('Payment Not Recorded', serverMessage({ data: res.data }, 'Failed to record payment.'));
            }
        } catch (error: any) {
            console.error('❌ Error recording payment:', error);
            if (isNoAnswer(error)) {
                // No answer: it may have been saved. Never retry by itself.
                setShowPaymentModal(false);
                setPaymentInput('');
                Alert.alert('No Answer From the Server', PAYMENT_UNKNOWN_MESSAGE);
            } else {
                // A busy order (409), more than the order's due (400), or another refusal
                Alert.alert('Payment Not Recorded', serverMessage(error, 'Failed to record payment.'));
            }
        } finally {
            paymentInFlight.current = false;
            setIsSubmittingPayment(false);
            // Always reload: the server may have added shop-account payments even when
            // it refused this one, and after no answer the payment may be saved.
            onRefresh?.();
        }
    };

    // Add Stock functionality
    const resetAddStockPaymentState = () => {
        setAddStockStep('details');
        setAddStockPaymentStatus(undefined);
        setAddStockPaidBy(null);
        setAddStockPaidByError('');
        setAddStockAmountPaid('');
        setAddStockBillingDate('');
        setAddStockCommitmentDate('');
        setAddStockBillImages([]);
        setAddStockUploadingBill(false);
    };

    const closeAddStockModal = () => {
        setShowAddStockModal(false);
        setSelectedStockVariant(null);
        setAddStockQuantity('');
        setAddStockCost('');
        setAddStockVendor('');
        resetAddStockPaymentState();
    };

    // Cost of just the batch being added right now (not the material's running total).
    const addStockBatchCost = (() => {
        const quantity = parseFloat(addStockQuantity) || 0;
        const perUnitCost = addStockCost ? parseFloat(addStockCost) : (selectedStockVariant?.cost || 0);
        return quantity * perUnitCost;
    })();

    const handleOpenAddStockModal = () => {
        setShowDetailPopup(false);

        // The server refuses to add stock to a batch at 0 (rule D)
        if (stockedVariants.length === 0) {
            Alert.alert(
                'No stock left to add to',
                `All of this ${material.name} is used. Add the new purchase with Add Purchase at the top of the screen.`
            );
            return;
        }

        if (stockedVariants.length === 1) {
            setSelectedStockVariant(stockedVariants[0]);
            setAddStockQuantity('');
            setAddStockCost('');
            setAddStockVendor(stockedVariants[0].contractor_name || '');
            resetAddStockPaymentState();
            setShowAddStockModal(true);
        } else {
            // Multiple variants, show selector first
            setVariantSelectionMode('addStock');
            setShowVariantSelector(true);
        }
    };

    const handleGoToAddStockPayment = () => {
        if (!selectedStockVariant || !addStockQuantity || parseFloat(addStockQuantity) <= 0) {
            Alert.alert('Error', 'Please enter a valid quantity');
            return;
        }

        const perUnitCost = addStockCost ? parseFloat(addStockCost) : 0;
        if (perUnitCost < 0) {
            Alert.alert('Error', 'Cost cannot be negative');
            return;
        }

        setAddStockStep('payment');
    };

    const handleAddStock = async () => {
        if (!selectedStockVariant || !addStockQuantity || parseFloat(addStockQuantity) <= 0) {
            Alert.alert('Error', 'Please enter a valid quantity');
            return;
        }

        const quantity = parseFloat(addStockQuantity);
        const perUnitCost = addStockCost ? parseFloat(addStockCost) : 0;
        const vendorName = addStockVendor.trim();

        if (perUnitCost < 0) {
            Alert.alert('Error', 'Cost cannot be negative');
            return;
        }

        if (addStockPaymentStatus === 'partial') {
            const paid = parseFloat(addStockAmountPaid);
            if (!addStockAmountPaid || isNaN(paid) || paid <= 0) {
                Alert.alert('Amount Required', 'Please enter the amount paid.');
                return;
            }
            if (paid > addStockBatchCost) {
                Alert.alert('Invalid Amount', 'Amount paid cannot exceed the cost of this batch.');
                return;
            }
        }

        if (addStockPaymentStatus === 'partial' || addStockPaymentStatus === 'unpaid') {
            if (!addStockCommitmentDate) {
                Alert.alert('Commitment Date Required', 'Please set when this outstanding payment will be made.');
                return;
            }
        }

        if (addStockUploadingBill) {
            Alert.alert('Upload In Progress', 'Please wait for the bill photo to finish uploading.');
            return;
        }

        // On a partnership project, money paid now has to say whose money it was
        const addStockSomethingPaid = addStockPaymentStatus === 'full'
            || (addStockPaymentStatus === 'partial' && parseFloat(addStockAmountPaid) > 0);
        const attributeAddStock = addStockSomethingPaid && !!partnershipInfo.activePartnership;
        if (attributeAddStock && !addStockPaidBy) {
            setAddStockPaidByError('Choose who paid this bill.');
            Alert.alert('Who Paid?', 'Choose who paid this bill so it counts toward the right partner.');
            return;
        }

        let confirmMsg = `Add ${quantity} ${material.unit} of ${material.name}`;
        if (perUnitCost > 0) confirmMsg += ` at ₹${perUnitCost}/${material.unit}`;
        if (vendorName) confirmMsg += `\nVendor: ${vendorName}`;
        confirmMsg += '?';

        Alert.alert(
            'Confirm Add Stock',
            confirmMsg,
            [
                { text: 'Cancel', style: 'cancel' },
                {
                    text: 'Add Stock',
                    style: 'default',
                    onPress: async () => {
                        try {
                            setIsAddingStock(true);

                            // Import required modules
                            const { getClientId } = await import('@/functions/clientId');

                            const clientId = await getClientId();

                            if (!clientId) {
                                throw new Error('Client ID not found');
                            }

                            const amountPaid = addStockPaymentStatus === 'full'
                                ? addStockBatchCost
                                : addStockPaymentStatus === 'partial'
                                    ? parseFloat(addStockAmountPaid) || 0
                                    : 0;

                            console.log('📤 Sending add stock request...');
                            console.log('Material ID:', selectedStockVariant._id);
                            console.log('Quantity:', quantity);
                            console.log('Per Unit Cost:', perUnitCost);
                            console.log('Vendor:', vendorName);
                            console.log('Payment Status:', addStockPaymentStatus);
                            console.log('Client ID:', clientId);

                            // Call API to add stock
                            const response = await apiClient.post('/api/material/add-stock', {
                                materialId: selectedStockVariant._id,
                                quantity: quantity,
                                perUnitCost: perUnitCost > 0 ? perUnitCost : undefined,
                                contractor_name: vendorName || undefined,
                                clientId: clientId,
                                // Carry payment status/amount from the payment step through to the API.
                                // Stays undefined when no payment was recorded so the card shows no tag.
                                paymentStatus: addStockPaymentStatus,
                                amountPaid: addStockPaymentStatus !== undefined ? amountPaid : undefined,
                                billingDate: addStockBillingDate || undefined,
                                commitmentDate:
                                    addStockPaymentStatus === 'partial' || addStockPaymentStatus === 'unpaid'
                                        ? addStockCommitmentDate || undefined
                                        : undefined,
                                billImages: addStockBillImages.length > 0 ? toBillPayload(addStockBillImages) : undefined,
                                paidBy: attributeAddStock ? addStockPaidBy : undefined,
                            });

                            console.log('📥 API Response:', response.data);

                            if (response.data.success) {
                                reportLedgerResult(response.data.data?.partnershipLedger);
                                if (attributeAddStock) invalidateProjectPartnership(currentProjectId);
                                const isNewEntry = response.data.action === 'created';
                                const reasons: string[] = [];
                                if (isNewEntry && response.data.data?.newEntryReason === 'vendor') {
                                    reasons.push('Vendor changed');
                                } else if (isNewEntry) {
                                    reasons.push('Cost changed');
                                }
                                const message = isNewEntry
                                    ? `New material entry created!\n\nAdded ${quantity} ${material.unit}${perUnitCost > 0 ? ` at ₹${perUnitCost}/${material.unit}` : ''}${vendorName ? `\nVendor: ${vendorName}` : ''}\n\nReason: ${reasons.join(' & ')} — tracked separately.`
                                    : `Successfully added ${quantity} ${material.unit} to stock`;

                                Alert.alert('Success', message);

                                // Reset states
                                closeAddStockModal();

                                // Trigger refresh
                                if (onRefresh) {
                                    onRefresh();
                                }
                            } else {
                                throw new Error(response.data.error || 'Failed to add stock');
                            }
                        } catch (error: any) {
                            console.error('Error adding stock:', error);
                            if (error?.response) {
                                // Refused: stock from a shop order, stock moved between sites, or a batch at 0
                                Alert.alert('Stock Not Added', serverMessage(error, 'Failed to add stock'));
                            } else if (isNoAnswer(error)) {
                                Alert.alert('No Answer From the Server', 'The stock may already be added. Check the quantity before trying again.');
                                onRefresh?.();
                            } else {
                                Alert.alert('Error', error?.message || 'Failed to add stock');
                            }
                        } finally {
                            setIsAddingStock(false);
                        }
                    }
                }
            ]
        );
    };

    // Transfer functionality - REMOVED

    // Low stock check — only meaningful on the imported/available tab, where the
    // remaining quantity is what's actually left in stock.
    // Remaining = Total Purchase − Total Used, from the same two figures shown beside it,
    // so the card always adds up. On the used tab currentlyAvailable is project-wide stock
    // while Total Used is this section's, so it could read 0 when the math said otherwise.
    const totalPurchased = material.totalImported || material.totalQuantity || 0;
    const totalUsedQty = material.totalUsed || 0;
    const remainingQty = Math.max(0, Math.round((totalPurchased - totalUsedQty) * 100) / 100);
    const stockPercentage = totalPurchased > 0 ? (remainingQty / totalPurchased) * 100 : 100;
    const isLowStock = !isIgnored && activeTab === 'imported' && totalPurchased > 0 && stockPercentage <= lowStockThreshold;

    // Vendor payment status — surfaced on the imported/available tab where purchases
    // (and therefore vendor payments) actually happen. Only shown when payment was
    // actually recorded; materials with no payment data stay badge-free. Falls back to
    // per-variant data for materials fetched before group-level aggregation existed.
    const definedVariantStatuses = (material.variants || [])
        .map(v => v.paymentStatus)
        .filter((s): s is 'full' | 'partial' | 'unpaid' => !!s);
    const derivedFromVariants: 'full' | 'partial' | 'unpaid' | undefined =
        definedVariantStatuses.length === 0
            ? undefined
            : definedVariantStatuses.every(s => s === definedVariantStatuses[0])
                ? definedVariantStatuses[0]
                : 'partial';
    const paymentStatus: 'full' | 'partial' | 'unpaid' | undefined =
        material.paymentStatus || derivedFromVariants;
    const amountPaid = material.amountPaid !== undefined
        ? material.amountPaid
        : (material.variants || []).reduce((sum, v) => sum + (Number(v.amountPaid) || 0), 0);
    const amountRemaining = material.amountRemaining ?? 0;
    // What the payment modal may pay: one vendor's due, or the whole material's
    const payDue = payTarget ? payTarget.dueRupees : amountRemaining;

    // Rate for the popup's cost row. From the stock left when there is some; a card whose
    // stock is all used (kept because money is still due) uses its batches' own rates.
    const groupPerUnitCost = (() => {
        const stockQty = Number(material.totalQuantity) || 0;
        if (stockQty > 0) return (Number(material.totalCost) || 0) / stockQty;
        const rates = (material.variants || []).map(v => Number(v.cost) || 0).filter(r => r > 0);
        return rates.length > 0 ? rates.reduce((a, b) => a + b, 0) / rates.length : 0;
    })();
    const PAYMENT_CONFIG = {
        full:    { label: 'Fully Paid',     icon: 'checkmark-circle' as const, color: Colors.successText, bg: Colors.successLight, border: Colors.successBorder },
        partial: { label: 'Partially Paid', icon: 'time-outline' as const,     color: Colors.warningText, bg: Colors.warningLight, border: Colors.warning },
        unpaid:  { label: 'Unpaid',         icon: 'alert-circle-outline' as const, color: Colors.errorText, bg: Colors.errorLight, border: Colors.errorBorder },
    };
    const paymentCfg = paymentStatus ? PAYMENT_CONFIG[paymentStatus] : null;
    // Only render on the imported tab and only when a payment status was recorded,
    // and never for staff users.
    const showPayment = !hidePaymentStatus && activeTab === 'imported' && !!paymentCfg;
    const visibleCommitment = hidePaymentStatus ? null : material.commitment;

    // Vendor/contractor name shown under the material name. A grouped material can
    // hold batches from different vendors, so collapse to the single name when they
    // all match, otherwise show the vendor count.
    const vendorNames = Array.from(new Set(
        (material.variants || [])
            .map(v => (v.contractor_name || '').trim())
            .filter(Boolean)
    ));
    const vendorLabel = vendorNames.length === 0
        ? (material.contractor_name || '').trim()
        : vendorNames.length === 1
            ? vendorNames[0]
            : `${vendorNames.length} vendors`;

    // Which mini-section (e.g. "Foundation", "First Slab") this material went to —
    // the physical location, not the construction work-phase. Prefer the project-wide
    // usageLocations (works on both tabs, since the available tab's variants are
    // purchase batches and never carry a miniSectionId); fall back to deriving it from
    // variants for older data shapes. Batches with no mini-section recorded are simply
    // omitted rather than lumped into a fake bucket.
    const usedForList = material.usageLocations && material.usageLocations.length > 0
        ? material.usageLocations.map(loc => ({ phaseName: getMiniSectionName(loc.miniSectionId), qty: loc.qty }))
        : (() => {
            const sectionTotals: Record<string, number> = {};
            (material.variants || []).forEach(v => {
                if (v.miniSectionId) {
                    const sectionName = getMiniSectionName(v.miniSectionId);
                    sectionTotals[sectionName] = (sectionTotals[sectionName] || 0) + (Number(v.quantity) || 0);
                }
            });
            return Object.entries(sectionTotals).map(([phaseName, qty]) => ({ phaseName, qty }));
        })();

    // Vendor bill photos for this material. Prefer the group-level list built during
    // grouping; fall back to collecting them off the variants so materials fetched
    // through an older code path still show their bills.
    const billImages: BillImageRef[] = (() => {
        if (material.billImages && material.billImages.length > 0) return material.billImages;
        const collected: BillImageRef[] = [];
        (material.variants || []).forEach(v => {
            (v.billImages || []).forEach(bill => {
                if (bill?.url && !collected.some(b => b.url === bill.url)) collected.push(bill);
            });
        });
        return collected;
    })();
    const materialPhotos: any[] = (() => {
        if (material.materialImages && material.materialImages.length > 0) return material.materialImages;
        const collected: any[] = [];
        (material.variants || []).forEach(v => {
            (v.materialImages || []).forEach((img: any) => {
                if (img?.url && !collected.some((i: any) => i.url === img.url)) collected.push(img);
            });
        });
        return collected;
    })();
    const billingDate = material.billingDate
        || (material.variants || []).map(v => v.billingDate).filter(Boolean).sort().pop();
    // Bills belong to purchases, so they only make sense on the imported tab.
    const showBills = activeTab === 'imported' && billImages.length > 0;

    return (
        <>
            <Animated.View
                style={[
                    styles.materialCard,
                    {
                        opacity: animation,
                        transform: [
                            {
                                translateY: animation.interpolate({
                                    inputRange: [0, 1],
                                    outputRange: [50, 0],
                                }),
                            },
                        ],
                    },
                ]}
            >
                <TouchableOpacity activeOpacity={0.85} onPress={() => setShowDetailPopup(true)}>
                    <View style={styles.cardContent}>
                        {/* Header — icon + name + meta + specs on the left, date only on the right */}
                        <View style={styles.materialHeader}>
                            <View style={styles.materialTitleSection}>
                                <View style={[styles.iconContainer, { backgroundColor: material.color + '20' }]}>
                                    <Ionicons name={material.icon} size={18} color={material.color} />
                                </View>
                                <View style={styles.materialTitleInfo}>
                                    <Text style={styles.materialNameText}>{material.name}</Text>

                                    {/* Meta row — mini-section, variant count. Available tab only; vendor and
                                        spec details (brand, grade, weight, type, color, etc.) now live in the
                                        detail popup instead of the compact card. */}
                                    {activeTab === 'imported' && ((showMiniSectionLabel && material.miniSectionId) || material.variants.length > 1) && (
                                        <View style={styles.metaRow}>
                                            {showMiniSectionLabel && material.miniSectionId && (
                                                <View style={styles.miniSectionBadge}>
                                                    <Ionicons name="location" size={13} color={Colors.primaryText} />
                                                    <Text style={styles.miniSectionText}>
                                                        {getMiniSectionName(material.miniSectionId)}
                                                    </Text>
                                                </View>
                                            )}
                                            {material.variants.length > 1 && (
                                                <Text style={styles.variantCountText}>
                                                    {material.variants.length} variants
                                                </Text>
                                            )}
                                        </View>
                                    )}
                                </View>
                            </View>
                            <View style={styles.dateContainer}>
                                <Text style={styles.dateText}>{formatDate(material.date)}</Text>
                            </View>
                        </View>

                        {/* Compact stat list */}
                        <View style={styles.statsListSection}>
                            <View style={styles.statsListColumn}>
                                <Text style={styles.statsListLabel}>Total Purchase</Text>
                                <Text style={styles.statsListValue}>
                                    {material.totalImported || material.totalQuantity || 0} {material.unit}
                                </Text>
                            </View>
                            <View style={styles.statsListDivider} />
                            <View style={styles.statsListColumn}>
                                <Text style={styles.statsListLabel}>Total Used</Text>
                                <Text style={styles.statsListValue}>
                                    {material.totalUsed !== undefined && material.totalUsed !== null ? material.totalUsed : 0} {material.unit}
                                </Text>
                            </View>
                            <View style={styles.statsListDivider} />
                            <View style={styles.statsListColumn}>
                                <Text style={styles.statsListLabel}>Remaining Material</Text>
                                <View style={styles.statValueWithIcon}>
                                    {isLowStock && (
                                        <Ionicons name="warning" size={13} color={Colors.errorText} style={styles.statAlertIcon} accessibilityLabel="Low stock" />
                                    )}
                                    <Text style={[styles.statsListValue, isLowStock && styles.statValueAlert]}>
                                        {remainingQty} {material.unit}
                                    </Text>
                                </View>
                            </View>
                        </View>

                        {/* Vendor payment status — shows how much of this material's
                            purchase cost has been paid to the vendor. The "Do Payment"
                            action lives inside the tag itself when a balance is due. */}
                        {showPayment && paymentCfg && (
                            <View style={[styles.paymentRow, { backgroundColor: paymentCfg.bg, borderColor: paymentCfg.border }]}>
                                <View style={styles.paymentLeft}>
                                    <Ionicons name={paymentCfg.icon} size={16} color={paymentCfg.color} />
                                    <View style={{ flex: 1 }}>
                                        <Text style={[styles.paymentLabel, { color: paymentCfg.color }]} numberOfLines={1}>
                                            {paymentCfg.label}
                                        </Text>
                                        {paymentStatus === 'partial' ? (
                                            <Text style={styles.paymentAmount} numberOfLines={1}>
                                                ₹{Number(amountPaid).toLocaleString('en-IN')} paid
                                                {amountRemaining > 0 ? ` · ₹${Number(amountRemaining).toLocaleString('en-IN')} due` : ''}
                                            </Text>
                                        ) : paymentStatus === 'unpaid' ? (
                                            <Text style={styles.paymentAmount} numberOfLines={1}>
                                                ₹{Number(amountRemaining).toLocaleString('en-IN')} due
                                            </Text>
                                        ) : (
                                            <Text style={styles.paymentAmount} numberOfLines={1}>
                                                ₹{Number(amountPaid).toLocaleString('en-IN')}
                                            </Text>
                                        )}
                                    </View>
                                </View>

                                {/* Do Payment — inline, only when there is an outstanding balance */}
                                {(paymentStatus === 'partial' || paymentStatus === 'unpaid') && (
                                    <TouchableOpacity
                                        style={[styles.doPaymentButton, { borderColor: paymentCfg.color }]}
                                        onPress={() => handleOpenPaymentModal()}
                                        activeOpacity={0.7}
                                        hitSlop={{ top: 6, bottom: 6 }}
                                        accessibilityRole="button"
                                        accessibilityLabel={`Pay vendor for ${material.name}`}
                                    >
                                        <Ionicons name="card-outline" size={16} color={paymentCfg.color} />
                                        <Text style={[styles.doPaymentButtonText, { color: paymentCfg.color }]} numberOfLines={1}>Pay</Text>
                                    </TouchableOpacity>
                                )}
                            </View>
                        )}

                        {/* Payment commitment — overdue is red and always shown; an
                            upcoming/pending commitment is a quieter amber note. */}
                        {visibleCommitment?.status === 'overdue' && (
                            <View style={styles.commitmentOverdueRow}>
                                <Ionicons name="alert-circle" size={14} color={Colors.errorText} />
                                <Text style={styles.commitmentOverdueText} numberOfLines={1}>
                                    Payment overdue since {formatDate(visibleCommitment.commitmentDate)}
                                </Text>
                            </View>
                        )}
                        {(visibleCommitment?.status === 'pending' || visibleCommitment?.status === 'reminded') && (
                            <View style={styles.commitmentPendingRow}>
                                <Ionicons name="alarm-outline" size={14} color={Colors.warningText} />
                                <Text style={styles.commitmentPendingText} numberOfLines={1}>
                                    Payment due {formatDate(visibleCommitment.commitmentDate)}
                                </Text>
                            </View>
                        )}

                        {/* Add Material */}
                        {activeTab === 'imported' && (
                            <TouchableOpacity
                                style={styles.addStockButton}
                                onPress={handleOpenAddStockModal}
                                activeOpacity={0.7}
                                accessibilityRole="button"
                            >
                                <Ionicons name="add-circle" size={18} color={Colors.primaryText} />
                                <Text style={styles.addStockButtonText}>Add material</Text>
                            </TouchableOpacity>
                        )}
                    </View>
                </TouchableOpacity>
            </Animated.View>

            {/* Detail Popup — full breakdown + actions, opened by tapping the card */}
            <Modal
                visible={showDetailPopup}
                animationType="fade"
                transparent
                onRequestClose={() => setShowDetailPopup(false)}
            >
                <TouchableOpacity
                    style={detailStyles.backdrop}
                    activeOpacity={1}
                    onPress={() => setShowDetailPopup(false)}
                >
                    <TouchableOpacity activeOpacity={1} style={detailStyles.card} onPress={() => {}}>
                        <ScrollView showsVerticalScrollIndicator={false}>
                            <View style={detailStyles.header}>
                                <View style={[detailStyles.headerIcon, { backgroundColor: material.color + '20' }]}>
                                    <Ionicons name={material.icon} size={24} color={material.color} />
                                </View>
                                <View style={{ flex: 1 }}>
                                    <Text style={detailStyles.title}>{material.name}</Text>
                                </View>
                                <TouchableOpacity style={detailStyles.closeBtn} onPress={() => setShowDetailPopup(false)}>
                                    <Ionicons name="close" size={20} color={Colors.textSecondary} />
                                </TouchableOpacity>
                            </View>

                            {material.specs && Object.keys(material.specs).length > 0 && (
                                <View style={[styles.specsRow, { marginBottom: 16 }]}>
                                    {Object.entries(material.specs).map(([key, value], index) => (
                                        <View key={index} style={[styles.specChip, { backgroundColor: SPEC_CHIP_COLOR.bg }]}>
                                            <Text style={[styles.specChipText, { color: SPEC_CHIP_COLOR.text }]}>
                                                <Text style={styles.specChipKey}>{key}: </Text>
                                                {value}
                                            </Text>
                                        </View>
                                    ))}
                                </View>
                            )}

                            {/* Meta info — last activity date */}
                            <View style={detailStyles.metaInfoRow}>
                                <View style={detailStyles.metaInfoItem}>
                                    <Ionicons name="calendar-outline" size={13} color={Colors.textTertiary} />
                                    <Text style={detailStyles.metaInfoText}>{formatDate(material.date)}</Text>
                                </View>
                            </View>

                            <View style={detailStyles.statsGrid}>
                                <View style={detailStyles.statItem}>
                                    <Text style={detailStyles.statLabel}>Total Purchase</Text>
                                    <Text style={detailStyles.statValue}>
                                        {material.totalImported || material.totalQuantity || 0} {material.unit}
                                    </Text>
                                </View>
                                <View style={detailStyles.statDivider} />
                                <View style={detailStyles.statItem}>
                                    <Text style={detailStyles.statLabel}>Total Used</Text>
                                    <Text style={detailStyles.statValue}>
                                        {material.totalUsed !== undefined && material.totalUsed !== null ? material.totalUsed : 0} {material.unit}
                                    </Text>
                                </View>
                                <View style={detailStyles.statDivider} />
                                <View style={detailStyles.statItem}>
                                    <Text style={detailStyles.statLabel}>Remaining</Text>
                                    <Text style={[detailStyles.statValue, isLowStock && styles.statValueAlert]}>
                                        {remainingQty} {material.unit}
                                    </Text>
                                </View>
                            </View>

                            <View style={detailStyles.costRow}>
                                <View style={detailStyles.costItem}>
                                    <Text style={detailStyles.costLabel}>Per Unit</Text>
                                    <Text style={detailStyles.costValue}>
                                        ₹{groupPerUnitCost.toLocaleString('en-IN', { maximumFractionDigits: 2 })}/{material.unit}
                                    </Text>
                                </View>
                                <View style={detailStyles.costDivider} />
                                <View style={detailStyles.costItem}>
                                    <Text style={detailStyles.costLabel}>Total</Text>
                                    <Text style={detailStyles.costValue}>
                                        ₹{(() => {
                                            const totalImported = Number(material.totalImported) || Number(material.totalQuantity) || 0;
                                            return (groupPerUnitCost * totalImported).toLocaleString('en-IN');
                                        })()}
                                    </Text>
                                </View>
                            </View>

                            {showPayment && paymentCfg && (
                                <View style={[styles.paymentRow, { backgroundColor: paymentCfg.bg, borderColor: paymentCfg.border, marginBottom: 16 }]}>
                                    <View style={styles.paymentLeft}>
                                        <Ionicons name={paymentCfg.icon} size={16} color={paymentCfg.color} />
                                        <View style={{ flex: 1 }}>
                                            <Text style={[styles.paymentLabel, { color: paymentCfg.color }]} numberOfLines={1}>
                                                {paymentCfg.label}
                                            </Text>
                                            {paymentStatus === 'partial' ? (
                                                <Text style={styles.paymentAmount} numberOfLines={1}>
                                                    ₹{Number(amountPaid).toLocaleString('en-IN')} paid
                                                    {amountRemaining > 0 ? ` · ₹${Number(amountRemaining).toLocaleString('en-IN')} due` : ''}
                                                </Text>
                                            ) : paymentStatus === 'unpaid' ? (
                                                <Text style={styles.paymentAmount} numberOfLines={1}>
                                                    ₹{Number(amountRemaining).toLocaleString('en-IN')} due
                                                </Text>
                                            ) : (
                                                <Text style={styles.paymentAmount} numberOfLines={1}>
                                                    ₹{Number(amountPaid).toLocaleString('en-IN')}
                                                </Text>
                                            )}
                                        </View>
                                    </View>
                                    {(paymentStatus === 'partial' || paymentStatus === 'unpaid') && (
                                        <TouchableOpacity
                                            style={[styles.doPaymentButton, { borderColor: paymentCfg.color }]}
                                            onPress={() => { setShowDetailPopup(false); handleOpenPaymentModal(); }}
                                            activeOpacity={0.7}
                                        >
                                            <Ionicons name="card-outline" size={14} color={paymentCfg.color} />
                                            <Text style={[styles.doPaymentButtonText, { color: paymentCfg.color }]} numberOfLines={1}>Pay</Text>
                                        </TouchableOpacity>
                                    )}
                                </View>
                            )}

                            {visibleCommitment?.status === 'overdue' && (
                                <View style={[styles.commitmentOverdueRow, { marginBottom: 16 }]}>
                                    <Ionicons name="alert-circle" size={14} color={Colors.errorText} />
                                    <Text style={styles.commitmentOverdueText} numberOfLines={1}>
                                        Payment overdue since {formatDate(visibleCommitment.commitmentDate)}
                                    </Text>
                                </View>
                            )}
                            {(visibleCommitment?.status === 'pending' || visibleCommitment?.status === 'reminded') && (
                                <View style={[styles.commitmentPendingRow, { marginBottom: 16 }]}>
                                    <Ionicons name="alarm-outline" size={14} color={Colors.warningText} />
                                    <Text style={styles.commitmentPendingText} numberOfLines={1}>
                                        Payment due {formatDate(visibleCommitment.commitmentDate)}
                                    </Text>
                                </View>
                            )}

                            {/* Used At — where (which mini-section) this material was used.
                                Always shown on the used tab; also shown on the available tab
                                when some of this material has already been used, so a partially
                                consumed batch shows where its used portion went. */}
                            {(activeTab === 'used' || (activeTab === 'imported' && (material.totalUsed || 0) > 0)) && (
                                <View style={detailStyles.usedForSection}>
                                    <Text style={detailStyles.usedForTitle}>Used At</Text>
                                    {usedForList.length > 0 ? (
                                        usedForList.map(entry => (
                                            <View key={entry.phaseName} style={detailStyles.usedForRow}>
                                                <Ionicons name="hammer-outline" size={14} color={Colors.textSecondary} />
                                                <Text style={detailStyles.usedForLabel}>{entry.phaseName}</Text>
                                                <Text style={detailStyles.usedForValue}>{entry.qty} {material.unit}</Text>
                                            </View>
                                        ))
                                    ) : (
                                        <View style={detailStyles.usedForRow}>
                                            <Ionicons name="information-circle-outline" size={14} color={Colors.textTertiary} />
                                            <Text style={[detailStyles.usedForLabel, { color: Colors.textTertiary, fontStyle: 'italic' }]}>
                                                Work not recorded for this usage
                                            </Text>
                                        </View>
                                    )}
                                </View>
                            )}

                            {/* Bought from — each vendor of this material with quantity, amount,
                                paid and due (GET /api/material/purchases). Loads when the popup opens. */}
                            {activeTab === 'imported' && showDetailPopup && (
                                <MaterialVendors
                                    projectId={currentProjectId}
                                    material={{ name: material.name, unit: material.unit, specs: material.specs }}
                                    hideAmounts={hidePaymentStatus}
                                    onPay={(target) => { setShowDetailPopup(false); handleOpenPaymentModal(target); }}
                                    onOpenAll={(vendor) => {
                                        setShowDetailPopup(false);
                                        router.push({
                                            pathname: '/material-details/[id]',
                                            params: {
                                                id: 'purchases',
                                                projectId: currentProjectId ?? '',
                                                name: material.name,
                                                unit: material.unit,
                                                specs: JSON.stringify(material.specs ?? {}),
                                                ...(vendor ? { vendor } : {}),
                                            },
                                        });
                                    }}
                                />
                            )}

                            {/* Bill / Receipt — vendor bill photos attached on the payment
                                step of Add Material. Tap a thumbnail to open it full-screen. */}
                            {showBills && (
                                <View style={detailStyles.usedForSection}>
                                    <View style={detailStyles.billHeaderRow}>
                                        <Text style={detailStyles.usedForTitle}>Bill / Receipt</Text>
                                        {!!billingDate && (
                                            <Text style={detailStyles.billDate}>
                                                {formatDate(billingDate)}
                                            </Text>
                                        )}
                                    </View>
                                    <View style={detailStyles.billThumbRow}>
                                        {billImages.map((bill, index) => (
                                            <TouchableOpacity
                                                key={bill.url}
                                                onPress={() => setBillViewerIndex(index)}
                                                activeOpacity={0.8}
                                            >
                                                <Image
                                                    source={{ uri: bill.url }}
                                                    style={detailStyles.billThumb}
                                                    resizeMode="cover"
                                                />
                                            </TouchableOpacity>
                                        ))}
                                    </View>
                                    <Text style={detailStyles.billHint}>
                                        Tap to view {billImages.length > 1 ? `all ${billImages.length} bills` : 'the bill'}
                                    </Text>
                                </View>
                            )}

                            {/* Material Site Photos with Location Stamp */}
                            {materialPhotos.length > 0 && (
                                <View style={detailStyles.billSection}>
                                    <View style={detailStyles.billHeaderRow}>
                                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                                            <Ionicons name="location" size={14} color={Colors.primaryText} />
                                            <Text style={detailStyles.usedForTitle}>Site / Material Photos</Text>
                                        </View>
                                        <Text style={detailStyles.billDate}>GPS Stamped</Text>
                                    </View>
                                    <View style={detailStyles.billThumbRow}>
                                        {materialPhotos.map((img: any, index: number) => (
                                            <TouchableOpacity
                                                key={img.url}
                                                onPress={() => setMaterialPhotoViewerIndex(index)}
                                                activeOpacity={0.8}
                                            >
                                                <Image
                                                    source={{ uri: img.url }}
                                                    style={detailStyles.billThumb}
                                                    resizeMode="cover"
                                                />
                                            </TouchableOpacity>
                                        ))}
                                    </View>
                                    <Text style={detailStyles.billHint}>
                                        Tap to view {materialPhotos.length > 1 ? `all ${materialPhotos.length} photos` : 'photo'}
                                    </Text>
                                </View>
                            )}

                            {/* Actions — imported tab only; used materials are consumption
                                records with nothing to add/edit/transfer */}
                            {activeTab === 'imported' && (
                                <View style={detailStyles.actions}>
                                    {canEdit && (
                                        <TouchableOpacity
                                            style={detailStyles.actionBtn}
                                            activeOpacity={0.75}
                                            onPress={handleOpenEditModal}
                                        >
                                            <Ionicons name="create-outline" size={18} color={Colors.primaryText} />
                                            <Text style={detailStyles.actionBtnText}>Edit Stock</Text>
                                        </TouchableOpacity>
                                    )}
                                    {onTransferMaterial && stockedVariants.length > 0 && (
                                        <TouchableOpacity
                                            style={detailStyles.actionBtn}
                                            activeOpacity={0.75}
                                            onPress={handleOpenTransferModal}
                                        >
                                            <Ionicons name="swap-horizontal" size={18} color={Colors.primaryText} />
                                            <Text style={detailStyles.actionBtnText}>Transfer Stock</Text>
                                        </TouchableOpacity>
                                    )}
                                </View>
                            )}
                        </ScrollView>
                    </TouchableOpacity>
                </TouchableOpacity>
            </Modal>

            {/* Full-screen bill viewer — a sibling of the detail popup rather than a
                child of it, so the two modals stack predictably on Android. */}
            <BillViewerModal
                visible={billViewerIndex !== null}
                images={billImages.map(b => b.url)}
                initialIndex={billViewerIndex ?? 0}
                onClose={() => setBillViewerIndex(null)}
            />

            {/* Full-screen material site photo viewer */}
            <BillViewerModal
                visible={materialPhotoViewerIndex !== null}
                images={materialPhotos.map((img: any) => img.url)}
                initialIndex={materialPhotoViewerIndex ?? 0}
                onClose={() => setMaterialPhotoViewerIndex(null)}
            />

            {/* Variant Selector Modal */}
            <Modal
                visible={showVariantSelector}
                animationType="slide"
                presentationStyle="pageSheet"
                onRequestClose={() => setShowVariantSelector(false)}
            >
                <View style={styles.modalContainer}>
                    <View style={styles.modalHeader}>
                        <TouchableOpacity onPress={() => setShowVariantSelector(false)}>
                            <Ionicons name="close" size={24} color={Colors.textPrimary} />
                        </TouchableOpacity>
                        <Text style={styles.modalTitle}>
                            {variantSelectionMode === 'usage'
                                ? 'Select Specification'
                                : variantSelectionMode === 'edit'
                                    ? 'Select Stock to Edit'
                                    : variantSelectionMode === 'addStock'
                                        ? 'Select Stock to Add To'
                                        : 'Select Material to Transfer'}
                        </Text>
                        <View style={{ width: 24 }} />
                    </View>

                    <ScrollView style={styles.modalContent}>
                        <Text style={styles.modalSubtitle}>
                            {variantSelectionMode === 'usage'
                                ? `Choose the specification of ${material.name} you want to use:`
                                : variantSelectionMode === 'edit'
                                    ? `Choose the specification of ${material.name} you want to edit:`
                                    : variantSelectionMode === 'addStock'
                                        ? `Choose the specification of ${material.name} you want to add to:`
                                        : `Choose the specification of ${material.name} you want to transfer:`
                            }
                        </Text>
                        {/* Batches at 0 can't be used, moved or added to; edit lists them all */}
                        {(variantSelectionMode === 'edit' ? material.variants : stockedVariants).map((variant, index) => (
                            <TouchableOpacity
                                key={variant._id}
                                style={styles.variantOption}
                                onPress={() => handleSelectVariant(variant)}
                                activeOpacity={0.7}
                            >
                                <View style={styles.variantInfo}>
                                    <Text style={styles.variantSpecsText}>
                                        {formatSpecs(variant.specs)}
                                    </Text>
                                    <Text style={styles.variantQuantityText}>
                                        Available: {variant.quantity} {material.unit}
                                    </Text>
                                    <Text style={styles.variantCostText}>
                                        Cost: ₹{variant.cost.toLocaleString('en-IN')}
                                    </Text>
                                </View>
                                <Ionicons name="chevron-forward" size={20} color={Colors.textTertiary} />
                            </TouchableOpacity>
                        ))}
                    </ScrollView>
                </View>
            </Modal>

            {/* Usage Input Modal */}
            <Modal
                visible={showUsageModal}
                animationType="slide"
                presentationStyle="pageSheet"
                onRequestClose={() => setShowUsageModal(false)}
            >
                <View style={styles.modalContainer}>
                    <View style={styles.modalHeader}>
                        <TouchableOpacity onPress={() => setShowUsageModal(false)}>
                            <Ionicons name="close" size={24} color={Colors.textPrimary} />
                        </TouchableOpacity>
                        <Text style={styles.modalTitle}>Add Usage</Text>
                        <View style={{ width: 24 }} />
                    </View>

                    <ScrollView style={styles.modalContent}>
                        {/* Material Info */}
                        <View style={styles.usageMaterialInfo}>
                            <View style={[styles.iconContainerLarge, { backgroundColor: material.color + '20' }]}>
                                <Ionicons name={material.icon} size={32} color={material.color} />
                            </View>
                            <View style={styles.usageMaterialDetails}>
                                <Text style={styles.usageMaterialName}>{material.name}</Text>
                                {selectedVariant && (
                                    <Text style={styles.usageMaterialSpecs}>
                                        {formatSpecs(selectedVariant.specs)}
                                    </Text>
                                )}
                                <Text style={styles.usageMaterialAvailable}>
                                    Available: {selectedVariant?.quantity || 0} {material.unit}
                                </Text>
                            </View>
                        </View>

                        {/* Quantity Input */}
                        <View style={styles.inputSection}>
                            <Text style={styles.inputLabel}>Quantity to Use ({material.unit})</Text>
                            <TextInput
                                style={styles.quantityInput}
                                value={usageQuantity}
                                onChangeText={setUsageQuantity}
                                keyboardType="decimal-pad"
                                placeholder="Enter quantity"
                                placeholderTextColor={Colors.textTertiary}
                            />
                        </View>

                        {/* Quick Add Buttons */}
                        <View style={styles.quickAddSection}>
                            <Text style={styles.quickAddLabel}>Quick Add:</Text>
                            <View style={styles.quickAddButtons}>
                                {getQuickAddButtons().map((qty) => (
                                    <TouchableOpacity
                                        key={qty}
                                        style={styles.quickAddButton}
                                        onPress={() => setUsageQuantity(qty.toString())}
                                        activeOpacity={0.7}
                                    >
                                        <Text style={styles.quickAddButtonText}>{qty}</Text>
                                    </TouchableOpacity>
                                ))}
                            </View>
                        </View>

                        {/* Add Button */}
                        <TouchableOpacity
                            style={[
                                styles.confirmButton,
                                (!usageQuantity || parseFloat(usageQuantity) <= 0) && styles.confirmButtonDisabled
                            ]}
                            onPress={handleAddUsage}
                            activeOpacity={0.8}
                            disabled={!usageQuantity || parseFloat(usageQuantity) <= 0}
                        >
                            <Ionicons
                                name="checkmark-circle"
                                size={20}
                                color={usageQuantity && parseFloat(usageQuantity) > 0 ? "#FFFFFF" : Colors.textTertiary}
                            />
                            <Text style={[
                                styles.confirmButtonText,
                                (!usageQuantity || parseFloat(usageQuantity) <= 0) && styles.confirmButtonTextDisabled
                            ]}>
                                Add to Used Materials
                            </Text>
                        </TouchableOpacity>
                    </ScrollView>
                </View>
            </Modal>

            {/* Project Selector Modal */}
            <Modal
                visible={showProjectSelector}
                animationType="slide"
                presentationStyle="pageSheet"
                onRequestClose={() => setShowProjectSelector(false)}
            >
                <View style={styles.modalContainer}>
                    <View style={styles.modalHeader}>
                        <TouchableOpacity onPress={() => setShowProjectSelector(false)}>
                            <Ionicons name="close" size={24} color={Colors.textPrimary} />
                        </TouchableOpacity>
                        <Text style={styles.modalTitle}>Select Project</Text>
                        <View style={{ width: 24 }} />
                    </View>

                    <ScrollView style={styles.modalContent}>
                        <Text style={styles.modalSubtitle}>
                            Choose the project to transfer {material.name} to:
                        </Text>
                        
                        {loadingProjects ? (
                            <View style={styles.loadingContainer}>
                                <Ionicons name="sync" size={32} color={Colors.primaryText} />
                                <Text style={styles.loadingText}>Loading projects...</Text>
                            </View>
                        ) : availableProjects.length > 0 ? (
                            availableProjects.map((project) => (
                                <TouchableOpacity
                                    key={project._id}
                                    style={styles.projectOption}
                                    onPress={() => handleSelectProject(project)}
                                    activeOpacity={0.7}
                                >
                                    <View style={styles.projectInfo}>
                                        <View style={styles.projectIconContainer}>
                                            <Ionicons name="folder" size={24} color={Colors.primaryText} />
                                        </View>
                                        <View style={styles.projectDetails}>
                                            <Text style={styles.projectName}>{project.name}</Text>
                                            {project.description && (
                                                <Text style={styles.projectDescription}>{project.description}</Text>
                                            )}
                                        </View>
                                    </View>
                                    <Ionicons name="chevron-forward" size={20} color={Colors.textTertiary} />
                                </TouchableOpacity>
                            ))
                        ) : (
                            <View style={styles.emptyState}>
                                <Ionicons name="folder-outline" size={48} color={Colors.textTertiary} />
                                <Text style={styles.emptyStateTitle}>No Projects Available</Text>
                                <Text style={styles.emptyStateDescription}>
                                    No other projects found for material transfer.
                                </Text>
                            </View>
                        )}
                    </ScrollView>
                </View>
            </Modal>

            {/* Transfer Quantity Modal */}
            <Modal
                visible={showTransferModal}
                animationType="slide"
                presentationStyle="pageSheet"
                onRequestClose={() => setShowTransferModal(false)}
            >
                <View style={styles.modalContainer}>
                    <View style={styles.modalHeader}>
                        <TouchableOpacity onPress={() => setShowTransferModal(false)}>
                            <Ionicons name="close" size={24} color={Colors.textPrimary} />
                        </TouchableOpacity>
                        <Text style={styles.modalTitle}>Transfer Material</Text>
                        <View style={{ width: 24 }} />
                    </View>

                    <ScrollView style={styles.modalContent}>
                        {/* Transfer Summary */}
                        <View style={styles.transferSummary}>
                            <View style={styles.transferHeader}>
                                <Ionicons name="swap-horizontal" size={24} color={Colors.primaryText} />
                                <Text style={styles.transferTitle}>Material Transfer</Text>
                            </View>
                            
                            <View style={styles.transferDetails}>
                                <View style={styles.transferRow}>
                                    <Text style={styles.transferLabel}>Material:</Text>
                                    <Text style={styles.transferValue}>{material.name}</Text>
                                </View>
                                
                                {selectedTransferVariant && (
                                    <View style={styles.transferRow}>
                                        <Text style={styles.transferLabel}>Specifications:</Text>
                                        <Text style={styles.transferValue}>
                                            {formatSpecs(selectedTransferVariant.specs)}
                                        </Text>
                                    </View>
                                )}
                                
                                <View style={styles.transferRow}>
                                    <Text style={styles.transferLabel}>Available:</Text>
                                    <Text style={styles.transferValue}>
                                        {selectedTransferVariant?.quantity || 0} {material.unit}
                                    </Text>
                                </View>
                                
                                <View style={styles.transferRow}>
                                    <Text style={styles.transferLabel}>To Project:</Text>
                                    <Text style={styles.transferValue}>{selectedProject?.name}</Text>
                                </View>
                            </View>
                        </View>

                        {/* Quantity Input */}
                        <View style={styles.inputSection}>
                            <Text style={styles.inputLabel}>Quantity to Transfer ({material.unit})</Text>
                            <TextInput
                                style={styles.quantityInput}
                                value={transferQuantity}
                                onChangeText={setTransferQuantity}
                                keyboardType="decimal-pad"
                                placeholder="Enter quantity"
                                placeholderTextColor={Colors.textTertiary}
                            />
                        </View>

                        {/* Quick Add Buttons */}
                        <View style={styles.quickAddSection}>
                            <Text style={styles.quickAddLabel}>Quick Select:</Text>
                            <View style={styles.quickAddButtons}>
                                {getQuickAddButtons().map((qty) => (
                                    <TouchableOpacity
                                        key={qty}
                                        style={styles.quickAddButton}
                                        onPress={() => setTransferQuantity(qty.toString())}
                                        activeOpacity={0.7}
                                    >
                                        <Text style={styles.quickAddButtonText}>{qty}</Text>
                                    </TouchableOpacity>
                                ))}
                            </View>
                        </View>

                        {/* Transfer Button */}
                        <TouchableOpacity
                            style={[
                                styles.transferButton,
                                (!transferQuantity || parseFloat(transferQuantity) <= 0) && styles.transferButtonDisabled
                            ]}
                            onPress={handleTransferMaterial}
                            activeOpacity={0.8}
                            disabled={!transferQuantity || parseFloat(transferQuantity) <= 0}
                        >
                            <Ionicons
                                name="swap-horizontal"
                                size={20}
                                color={transferQuantity && parseFloat(transferQuantity) > 0 ? "#FFFFFF" : Colors.textTertiary}
                            />
                            <Text style={[
                                styles.transferButtonText,
                                (!transferQuantity || parseFloat(transferQuantity) <= 0) && styles.transferButtonTextDisabled
                            ]}>
                                Transfer Material
                            </Text>
                        </TouchableOpacity>
                    </ScrollView>
                </View>
            </Modal>

            {/* Do Payment Modal */}
            <Modal
                visible={showPaymentModal}
                animationType="slide"
                presentationStyle="pageSheet"
                onRequestClose={() => setShowPaymentModal(false)}
            >
                <View style={styles.modalContainer}>
                    <View style={styles.modalHeader}>
                        <TouchableOpacity onPress={() => setShowPaymentModal(false)}>
                            <Ionicons name="close" size={24} color={Colors.textPrimary} />
                        </TouchableOpacity>
                        <Text style={styles.modalTitle}>Record Payment</Text>
                        <View style={{ width: 24 }} />
                    </View>

                    <ScrollView style={styles.modalContent} keyboardShouldPersistTaps="handled">
                        {/* Material Info */}
                        <View style={styles.usageMaterialInfo}>
                            <View style={[styles.iconContainerLarge, { backgroundColor: material.color + '20' }]}>
                                <Ionicons name={material.icon} size={24} color={material.color} />
                            </View>
                            <View style={{ flex: 1 }}>
                                <Text style={styles.usageMaterialName}>{material.name}</Text>
                                <Text style={styles.usageMaterialSpecs}>{payTarget ? `Payment to ${payTarget.name}` : 'Vendor payment'}</Text>
                            </View>
                        </View>

                        {/* Payment summary */}
                        <View style={styles.paymentSummaryCard}>
                            {!payTarget && (<>
                            <View style={styles.paymentSummaryRow}>
                                <Text style={styles.paymentSummaryLabel}>Total Cost</Text>
                                <Text style={styles.paymentSummaryValue}>
                                    ₹{Number(material.paymentTotalCost ?? 0).toLocaleString('en-IN')}
                                </Text>
                            </View>
                            <View style={styles.paymentSummaryRow}>
                                <Text style={styles.paymentSummaryLabel}>Already Paid</Text>
                                <Text style={[styles.paymentSummaryValue, { color: Colors.successText }]}>
                                    ₹{Number(amountPaid).toLocaleString('en-IN')}
                                </Text>
                            </View>
                            <View style={styles.paymentSummaryDivider} />
                            </>)}
                            <View style={styles.paymentSummaryRow}>
                                <Text style={[styles.paymentSummaryLabel, { fontWeight: '700', color: Colors.textPrimary }]}>Outstanding</Text>
                                <Text style={[styles.paymentSummaryValue, { color: Colors.errorText, fontSize: 16 }]}>
                                    ₹{Number(payDue).toLocaleString('en-IN')}
                                </Text>
                            </View>
                        </View>

                        {/* Amount input */}
                        <View style={styles.inputSection}>
                            <Text style={styles.inputLabel}>Payment Amount (₹) *</Text>
                            <TextInput
                                style={styles.quantityInput}
                                value={paymentInput}
                                onChangeText={setPaymentInput}
                                keyboardType="decimal-pad"
                                placeholder="Enter amount"
                                placeholderTextColor={Colors.textTertiary}
                            />
                        </View>

                        {/* Quick pay-full chip */}
                        {payDue > 0 && (
                            <TouchableOpacity
                                style={styles.payFullChip}
                                onPress={() => setPaymentInput(String(Math.round(payDue)))}
                                activeOpacity={0.7}
                            >
                                <Ionicons name="cash-outline" size={14} color={Colors.primaryText} />
                                <Text style={styles.payFullChipText}>
                                    Pay full · ₹{Number(payDue).toLocaleString('en-IN')}
                                </Text>
                            </TouchableOpacity>
                        )}

                        {/* Who paid — partnership projects only */}
                        <PaidByPicker
                            partnership={partnershipInfo.activePartnership}
                            value={paymentPaidBy}
                            onChange={(value) => {
                                setPaymentPaidBy(value);
                                setPaymentPaidByError('');
                            }}
                            myPartnerId={partnershipInfo.myPartnerId}
                            poolBalance={partnershipInfo.summary?.pool.balance}
                            error={paymentPaidByError}
                            style={{ marginTop: 20 }}
                        />

                        {/* Confirm button */}
                        <TouchableOpacity
                            style={[
                                styles.confirmButton,
                                (!paymentInput || parseFloat(paymentInput) <= 0 || isSubmittingPayment) && styles.confirmButtonDisabled,
                                { marginTop: 20 },
                            ]}
                            onPress={handleRecordPayment}
                            disabled={!paymentInput || parseFloat(paymentInput) <= 0 || isSubmittingPayment}
                            activeOpacity={0.8}
                        >
                            <Ionicons
                                name="checkmark-circle"
                                size={18}
                                color={paymentInput && parseFloat(paymentInput) > 0 && !isSubmittingPayment ? '#FFFFFF' : Colors.textTertiary}
                            />
                            <Text style={[
                                styles.confirmButtonText,
                                (!paymentInput || parseFloat(paymentInput) <= 0 || isSubmittingPayment) && styles.confirmButtonTextDisabled,
                            ]}>
                                {isSubmittingPayment ? 'Recording...' : 'Record Payment'}
                            </Text>
                        </TouchableOpacity>
                    </ScrollView>
                </View>
            </Modal>

            {/* Add Stock Modal */}
            <Modal
                visible={showAddStockModal}
                animationType="slide"
                presentationStyle="pageSheet"
                onRequestClose={() => setShowAddStockModal(false)}
            >
                <View style={styles.modalContainer}>
                    {addStockStep === 'payment' ? (
                        <>
                            <PaymentStep
                                paymentStatus={addStockPaymentStatus}
                                amountPaid={addStockAmountPaid}
                                billingDate={addStockBillingDate}
                                commitmentDate={addStockCommitmentDate}
                                totalCost={addStockBatchCost}
                                billImages={addStockBillImages}
                                onPaymentStatusChange={setAddStockPaymentStatus}
                                onAmountPaidChange={setAddStockAmountPaid}
                                onBillingDateChange={setAddStockBillingDate}
                                onCommitmentDateChange={setAddStockCommitmentDate}
                                onBillImagesChange={setAddStockBillImages}
                                onBillUploadingChange={setAddStockUploadingBill}
                                onBack={() => setAddStockStep('details')}
                                onClose={() => closeAddStockModal()}
                                partnership={partnershipInfo.activePartnership}
                                myPartnerId={partnershipInfo.myPartnerId}
                                poolBalance={partnershipInfo.summary?.pool.balance}
                                paidBy={addStockPaidBy}
                                paidByError={addStockPaidByError}
                                onPaidByChange={(value) => {
                                    setAddStockPaidBy(value);
                                    setAddStockPaidByError('');
                                }}
                            />
                            <View style={styles.addStockFloatingBar}>
                                <TouchableOpacity
                                    style={[
                                        styles.confirmButton,
                                        (isAddingStock || addStockUploadingBill) && styles.confirmButtonDisabled
                                    ]}
                                    onPress={handleAddStock}
                                    activeOpacity={0.8}
                                    disabled={isAddingStock || addStockUploadingBill}
                                >
                                    <Ionicons
                                        name="add-circle"
                                        size={20}
                                        color={(isAddingStock || addStockUploadingBill) ? Colors.textTertiary : "#FFFFFF"}
                                    />
                                    <Text style={[
                                        styles.confirmButtonText,
                                        (isAddingStock || addStockUploadingBill) && styles.confirmButtonTextDisabled
                                    ]}>
                                        {addStockUploadingBill
                                            ? 'Uploading bill…'
                                            : isAddingStock
                                                ? 'Adding…'
                                                : 'Add to Stock'}
                                    </Text>
                                </TouchableOpacity>
                            </View>
                        </>
                    ) : (
                    <>
                    <View style={styles.modalHeader}>
                        <TouchableOpacity onPress={() => setShowAddStockModal(false)}>
                            <Ionicons name="close" size={24} color={Colors.textPrimary} />
                        </TouchableOpacity>
                        <Text style={styles.modalTitle}>Add Stock</Text>
                        <View style={{ width: 24 }} />
                    </View>

                    <ScrollView style={styles.modalContent}>
                        {/* Material Info */}
                        <View style={styles.usageMaterialInfo}>
                            <View style={[styles.iconContainerLarge, { backgroundColor: material.color + '20' }]}>
                                <Ionicons name={material.icon} size={32} color={material.color} />
                            </View>
                            <View style={styles.usageMaterialDetails}>
                                <Text style={styles.usageMaterialName}>{material.name}</Text>
                                {selectedStockVariant && (
                                    <Text style={styles.usageMaterialSpecs}>
                                        {formatSpecs(selectedStockVariant.specs)}
                                    </Text>
                                )}
                                <Text style={styles.usageMaterialAvailable}>
                                    Current Stock: {selectedStockVariant?.quantity || 0} {material.unit}
                                </Text>
                            </View>
                        </View>

                        {/* Quantity Input */}
                        <View style={styles.inputSection}>
                            <Text style={styles.inputLabel}>Quantity to Add ({material.unit}) *</Text>
                            <TextInput
                                style={styles.quantityInput}
                                value={addStockQuantity}
                                onChangeText={setAddStockQuantity}
                                keyboardType="decimal-pad"
                                placeholder="Enter quantity"
                                placeholderTextColor={Colors.textTertiary}
                            />
                        </View>

                        {/* Cost Input */}
                        <View style={styles.inputSection}>
                            <Text style={styles.inputLabel}>Per Unit Cost (₹/{material.unit}) - Optional</Text>
                            <TextInput
                                style={styles.quantityInput}
                                value={addStockCost}
                                onChangeText={setAddStockCost}
                                keyboardType="decimal-pad"
                                placeholder="Enter cost per unit"
                                placeholderTextColor={Colors.textTertiary}
                            />
                            <Text style={styles.inputHint}>
                                Leave empty if cost remains the same
                            </Text>
                        </View>

                        {/* Vendor / Contractor Input */}
                        <View style={styles.inputSection}>
                            <Text style={styles.inputLabel}>Vendor / Contractor - Optional</Text>
                            <TextInput
                                style={styles.quantityInput}
                                value={addStockVendor}
                                onChangeText={setAddStockVendor}
                                keyboardType="default"
                                placeholder="Enter vendor or contractor name"
                                placeholderTextColor={Colors.textTertiary}
                                autoCapitalize="words"
                            />
                            <Text style={styles.inputHint}>
                                Leave empty if vendor remains the same
                            </Text>
                        </View>

                        {/* Quick Add Buttons */}
                        <View style={styles.quickAddSection}>
                            <Text style={styles.quickAddLabel}>Quick Add:</Text>
                            <View style={styles.quickAddButtons}>
                                {getQuickAddButtons().map((qty) => (
                                    <TouchableOpacity
                                        key={qty}
                                        style={styles.quickAddButton}
                                        onPress={() => setAddStockQuantity(qty.toString())}
                                        activeOpacity={0.7}
                                    >
                                        <Text style={styles.quickAddButtonText}>{qty}</Text>
                                    </TouchableOpacity>
                                ))}
                            </View>
                        </View>

                        {/* Summary */}
                        {addStockQuantity && parseFloat(addStockQuantity) > 0 && (
                            <View style={styles.addStockSummary}>
                                <View style={styles.summaryRow}>
                                    <Text style={styles.summaryLabel}>New Total:</Text>
                                    <Text style={styles.summaryValue}>
                                        {(selectedStockVariant?.quantity || 0) + parseFloat(addStockQuantity)} {material.unit}
                                    </Text>
                                </View>
                                {addStockCost && parseFloat(addStockCost) > 0 && (
                                    <>
                                        <View style={styles.summaryRow}>
                                            <Text style={styles.summaryLabel}>Total Cost:</Text>
                                            <Text style={styles.summaryValue}>
                                                ₹{(parseFloat(addStockQuantity) * parseFloat(addStockCost)).toLocaleString('en-IN')}
                                            </Text>
                                        </View>
                                        {/* Warning if cost is different */}
                                        {selectedStockVariant && Math.abs(parseFloat(addStockCost) - (selectedStockVariant.cost || 0)) > 0.01 && (
                                            <View style={styles.costWarning}>
                                                <Ionicons name="information-circle" size={16} color={Colors.warningText} />
                                                <Text style={styles.costWarningText}>
                                                    Different cost detected! A new material entry will be created to track this separately.
                                                </Text>
                                            </View>
                                        )}
                                    </>
                                )}
                                {/* Warning if vendor is different */}
                                {addStockVendor.trim() !== '' && (
                                    <View style={[styles.costWarning, { backgroundColor: Colors.primaryLight, borderColor: Colors.primaryBorder }]}>
                                        <Ionicons name="person-circle" size={16} color={Colors.primaryText} />
                                        <Text style={[styles.costWarningText, { color: Colors.primaryText }]}>
                                            Vendor entered! A new material entry will be created for this vendor.
                                        </Text>
                                    </View>
                                )}
                            </View>
                        )}

                        {/* Next: Payment Button */}
                        <TouchableOpacity
                            style={[
                                styles.confirmButton,
                                (!addStockQuantity || parseFloat(addStockQuantity) <= 0) && styles.confirmButtonDisabled
                            ]}
                            onPress={handleGoToAddStockPayment}
                            activeOpacity={0.8}
                            disabled={!addStockQuantity || parseFloat(addStockQuantity) <= 0}
                        >
                            <Text style={[
                                styles.confirmButtonText,
                                (!addStockQuantity || parseFloat(addStockQuantity) <= 0) && styles.confirmButtonTextDisabled
                            ]}>
                                Next: Payment
                            </Text>
                            <Ionicons
                                name="arrow-forward"
                                size={20}
                                color={addStockQuantity && parseFloat(addStockQuantity) > 0 ? "#FFFFFF" : Colors.textTertiary}
                            />
                        </TouchableOpacity>
                    </ScrollView>
                    </>
                    )}
                </View>
            </Modal>

            {/* Edit Stock Modal (admin-only, unused materials) */}
            <Modal
                visible={showEditModal}
                animationType="slide"
                presentationStyle="pageSheet"
                onRequestClose={() => setShowEditModal(false)}
            >
                <View style={styles.modalContainer}>
                    <View style={styles.modalHeader}>
                        <TouchableOpacity onPress={() => setShowEditModal(false)}>
                            <Ionicons name="close" size={24} color={Colors.textPrimary} />
                        </TouchableOpacity>
                        <Text style={styles.modalTitle}>Edit Stock</Text>
                        <View style={{ width: 24 }} />
                    </View>

                    <ScrollView style={styles.modalContent}>
                        {/* Material Info */}
                        <View style={styles.usageMaterialInfo}>
                            <View style={[styles.iconContainerLarge, { backgroundColor: material.color + '20' }]}>
                                <Ionicons name={material.icon} size={32} color={material.color} />
                            </View>
                            <View style={styles.usageMaterialDetails}>
                                <Text style={styles.usageMaterialName}>{material.name}</Text>
                                <Text style={styles.usageMaterialAvailable}>
                                    Current Stock: {selectedEditVariant?.quantity || 0} {material.unit}
                                </Text>
                            </View>
                        </View>

                        {/* Name */}
                        <View style={styles.inputSection}>
                            <Text style={styles.inputLabel}>Material Name *</Text>
                            <TextInput
                                style={styles.quantityInput}
                                value={editName}
                                onChangeText={setEditName}
                                placeholder="Enter material name"
                                placeholderTextColor={Colors.textTertiary}
                            />
                        </View>

                        {/* Unit */}
                        <View style={styles.inputSection}>
                            <Text style={styles.inputLabel}>Unit *</Text>
                            <TextInput
                                style={styles.quantityInput}
                                value={editUnit}
                                onChangeText={setEditUnit}
                                placeholder="e.g. bags, kg, pieces"
                                placeholderTextColor={Colors.textTertiary}
                            />
                        </View>

                        {/* Quantity */}
                        <View style={styles.inputSection}>
                            <Text style={styles.inputLabel}>Quantity ({editUnit || material.unit}) *</Text>
                            <TextInput
                                style={styles.quantityInput}
                                value={editQuantity}
                                onChangeText={setEditQuantity}
                                keyboardType="decimal-pad"
                                placeholder="Enter quantity"
                                placeholderTextColor={Colors.textTertiary}
                            />
                        </View>

                        {/* Per Unit Cost */}
                        <View style={styles.inputSection}>
                            <Text style={styles.inputLabel}>Per Unit Cost (₹/{editUnit || material.unit})</Text>
                            <TextInput
                                style={styles.quantityInput}
                                value={editCost}
                                onChangeText={setEditCost}
                                keyboardType="decimal-pad"
                                placeholder="Enter cost per unit"
                                placeholderTextColor={Colors.textTertiary}
                            />
                        </View>

                        {/* Vendor / Contractor */}
                        <View style={styles.inputSection}>
                            <Text style={styles.inputLabel}>Vendor / Contractor</Text>
                            <TextInput
                                style={styles.quantityInput}
                                value={editVendor}
                                onChangeText={setEditVendor}
                                placeholder="Enter vendor or contractor name"
                                placeholderTextColor={Colors.textTertiary}
                                autoCapitalize="words"
                            />
                        </View>

                        {/* Specifications */}
                        {Object.keys(editSpecs).length > 0 && (
                            <View style={styles.inputSection}>
                                <Text style={styles.inputLabel}>Specifications</Text>
                                {Object.keys(editSpecs).map((key) => (
                                    <View key={key} style={styles.editSpecRow}>
                                        <Text style={styles.editSpecKey}>{key}</Text>
                                        <TextInput
                                            style={[styles.quantityInput, styles.editSpecInput]}
                                            value={editSpecs[key]}
                                            onChangeText={(text) =>
                                                setEditSpecs((prev) => ({ ...prev, [key]: text }))
                                            }
                                            placeholder={`Enter ${key}`}
                                            placeholderTextColor={Colors.textTertiary}
                                        />
                                    </View>
                                ))}
                            </View>
                        )}

                        {/* Summary */}
                        {editQuantity !== '' && parseFloat(editQuantity) > 0 && (
                            <View style={styles.addStockSummary}>
                                <View style={styles.summaryRow}>
                                    <Text style={styles.summaryLabel}>Total Cost:</Text>
                                    <Text style={styles.summaryValue}>
                                        ₹{(parseFloat(editQuantity) * (editCost === '' ? 0 : parseFloat(editCost) || 0)).toLocaleString('en-IN')}
                                    </Text>
                                </View>
                            </View>
                        )}

                        {/* Save Button */}
                        <TouchableOpacity
                            style={[
                                styles.confirmButton,
                                { backgroundColor: Colors.primary },
                                (savingEdit || !editQuantity || parseFloat(editQuantity) <= 0) && styles.confirmButtonDisabled
                            ]}
                            onPress={handleSaveEdit}
                            activeOpacity={0.8}
                            disabled={savingEdit || !editQuantity || parseFloat(editQuantity) <= 0}
                        >
                            <Ionicons
                                name="save-outline"
                                size={20}
                                color={!savingEdit && editQuantity && parseFloat(editQuantity) > 0 ? "#FFFFFF" : Colors.textTertiary}
                            />
                            <Text style={[
                                styles.confirmButtonText,
                                (savingEdit || !editQuantity || parseFloat(editQuantity) <= 0) && styles.confirmButtonTextDisabled
                            ]}>
                                {savingEdit ? 'Saving...' : 'Save Changes'}
                            </Text>
                        </TouchableOpacity>
                    </ScrollView>
                </View>
            </Modal>


        </>
    );
};

const styles = themed(() => (StyleSheet.create({
    materialCard: {
        backgroundColor: Colors.surface,
        borderRadius: 18,
        marginBottom: 12,
        borderWidth: 1,
        borderColor: Colors.border,
        shadowColor: '#0F172A',
        shadowOffset: { width: 0, height: 4 },
        shadowOpacity: 0.05,
        shadowRadius: 12,
        elevation: 2,
    },
    cardContent: {
        padding: 16,
    },
    materialHeader: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'flex-start',
        marginBottom: 12,
    },
    materialTitleSection: {
        flexDirection: 'row',
        alignItems: 'center',
        flex: 1,
    },
    iconContainer: {
        width: 40,
        height: 40,
        borderRadius: 12,
        alignItems: 'center',
        justifyContent: 'center',
        marginRight: 12,
    },
    iconContainerLarge: {
        width: 64,
        height: 64,
        borderRadius: 16,
        alignItems: 'center',
        justifyContent: 'center',
    },
    materialTitleInfo: {
        flex: 1,
    },
    materialNameRow: {
        flexDirection: 'row',
        alignItems: 'center',
        flexWrap: 'wrap',
    },
    materialNameText: {
        fontSize: 16,
        fontWeight: '700',
        color: Colors.textPrimary,
        letterSpacing: -0.2,
        marginRight: 8,
    },
    metaRow: {
        flexDirection: 'row',
        alignItems: 'center',
        flexWrap: 'wrap',
        gap: 6,
        marginTop: 4,
    },
    specsBadge: {
        backgroundColor: Colors.warningBorder,
        paddingHorizontal: 8,
        paddingVertical: 3,
        borderRadius: 6,
        borderWidth: 1,
        borderColor: Colors.warning,
    },
    specsText: {
        fontSize: 11,
        color: Colors.orangeText,
        fontWeight: '600',
    },
    miniSectionBadge: {
        flexDirection: 'row',
        alignItems: 'center',
        backgroundColor: Colors.primaryLight,
        paddingHorizontal: 6,
        paddingVertical: 2,
        borderRadius: 5,
        gap: 4,
    },
    miniSectionText: {
        fontSize: 12,
        color: Colors.primaryText,
        fontWeight: '600',
    },
    variantCountText: {
        fontSize: 13,
        color: Colors.textSecondary,
        fontWeight: '500',
    },
    lowStockBadge: {
        flexDirection: 'row',
        alignItems: 'center',
        backgroundColor: Colors.errorLight,
        paddingHorizontal: 6,
        paddingVertical: 2,
        borderRadius: 5,
        gap: 3,
    },
    lowStockBadgeText: {
        fontSize: 11,
        color: Colors.errorText,
        fontWeight: '700',
    },
    dateContainer: {
        alignItems: 'flex-end',
    },
    headerActions: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
    },
    optionsButton: {
        padding: 4,
        borderRadius: 6,
        backgroundColor: Colors.fill,
    },
    dateText: {
        fontSize: 13,
        color: Colors.textSecondary,
        fontWeight: '500',
    },
    statsSection: {
        marginBottom: 8,
    },
    statsRow: {
        flexDirection: 'row',
        alignItems: 'center',
        backgroundColor: Colors.background,
        paddingVertical: 6,
        paddingHorizontal: 8,
        borderRadius: 8,
        marginBottom: 8,
    },
    statItem: {
        flex: 1,
        alignItems: 'center',
    },
    statDivider: {
        width: 1,
        height: 28,
        backgroundColor: Colors.fillStrong,
        marginHorizontal: 6,
    },
    statLabel: {
        fontSize: 11,
        color: Colors.textSecondary,
        marginBottom: 1,
        textAlign: 'center',
    },
    statValue: {
        fontSize: 13,
        fontWeight: '600',
        color: Colors.primaryText,
        textAlign: 'center',
    },
    statValueAlert: {
        color: Colors.errorText,
    },
    statValueWithIcon: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
    },
    statAlertIcon: {
        marginRight: 3,
    },
    statsListSection: {
        backgroundColor: Colors.background,
        borderRadius: 14,
        paddingVertical: 12,
        paddingHorizontal: 8,
        marginBottom: 10,
        flexDirection: 'row',
        alignItems: 'stretch',
    },
    statsListColumn: {
        flex: 1,
        alignItems: 'center',
        justifyContent: 'space-between',
        paddingHorizontal: 4,
    },
    statsListDivider: {
        width: StyleSheet.hairlineWidth,
        backgroundColor: Colors.border,
    },
    statsListLabel: {
        fontSize: 12,
        color: Colors.textSecondary,
        fontWeight: '500',
        textAlign: 'center',
        marginBottom: 4,
    },
    statsListValue: {
        fontSize: 15,
        fontWeight: '700',
        color: Colors.textPrimary,
        fontVariant: ['tabular-nums'],
        textAlign: 'center',
    },
    costSection: {
        backgroundColor: Colors.background,
        padding: 12,
        borderRadius: 8,
        gap: 8,
    },
    costRow: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
    },
    costLabel: {
        fontSize: 13,
        color: Colors.textSecondary,
        fontWeight: '500',
    },
    costValue: {
        fontSize: 16,
        fontWeight: '600',
        color: Colors.textPrimary,
    },
    // Compact cost section styles
    costSectionCompact: {
        flexDirection: 'row',
        backgroundColor: Colors.background,
        paddingVertical: 6,
        paddingHorizontal: 8,
        borderRadius: 6,
        alignItems: 'center',
    },
    costRowCompact: {
        flex: 1,
        alignItems: 'center',
    },
    costDivider: {
        width: 1,
        height: 20,
        backgroundColor: Colors.fillStrong,
        marginHorizontal: 8,
    },
    costLabelCompact: {
        fontSize: 11,
        color: Colors.textSecondary,
        fontWeight: '500',
        marginBottom: 1,
    },
    costValueCompact: {
        fontSize: 12,
        fontWeight: '600',
        color: Colors.textPrimary,
    },
    // Compact inline specification chips (replaces the old boxed specs section)
    specsRow: {
        flexDirection: 'row',
        flexWrap: 'wrap',
        gap: 4,
        marginTop: 6,
    },
    specChip: {
        borderRadius: 20,
        paddingHorizontal: 9,
        paddingVertical: 4,
    },
    specChipText: {
        fontSize: 11,
        fontWeight: '600',
    },
    specChipKey: {
        fontWeight: '500',
        textTransform: 'capitalize',
        opacity: 0.75,
    },
    paymentRow: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        paddingVertical: 10,
        paddingHorizontal: 12,
        borderRadius: 14,
        borderWidth: 1,
        marginTop: 10,
        gap: 8,
    },
    doPaymentButton: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: Colors.surface,
        minHeight: 36,
        paddingHorizontal: 16,
        borderRadius: 18,
        borderWidth: 1,
        gap: 5,
        flexShrink: 0,
    },
    doPaymentButtonText: {
        fontSize: 14,
        fontWeight: '700',
    },
    commitmentOverdueRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
        paddingVertical: 8,
        paddingHorizontal: 12,
        borderRadius: 8,
        borderWidth: 1,
        borderColor: Colors.errorBorder,
        backgroundColor: Colors.errorLight,
        marginTop: 8,
    },
    commitmentOverdueText: {
        flex: 1,
        fontSize: 13,
        fontWeight: '700',
        color: Colors.errorText,
    },
    commitmentPendingRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
        paddingVertical: 8,
        paddingHorizontal: 12,
        borderRadius: 8,
        borderWidth: 1,
        borderColor: Colors.warning,
        backgroundColor: Colors.warningLight,
        marginTop: 8,
    },
    commitmentPendingText: {
        flex: 1,
        fontSize: 13,
        fontWeight: '600',
        color: Colors.orangeText,
    },
    paymentSummaryCard: {
        backgroundColor: Colors.background,
        borderRadius: 12,
        padding: 16,
        borderWidth: 1,
        borderColor: Colors.border,
        marginBottom: 20,
        gap: 10,
    },
    paymentSummaryRow: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
    },
    paymentSummaryLabel: {
        fontSize: 13,
        color: Colors.textSecondary,
        fontWeight: '500',
    },
    paymentSummaryValue: {
        fontSize: 14,
        fontWeight: '700',
        color: Colors.textPrimary,
    },
    paymentSummaryDivider: {
        height: 1,
        backgroundColor: Colors.fillStrong,
    },
    payFullChip: {
        flexDirection: 'row',
        alignItems: 'center',
        alignSelf: 'flex-start',
        gap: 6,
        backgroundColor: Colors.primaryLight,
        borderWidth: 1,
        borderColor: Colors.primary,
        borderRadius: 20,
        paddingVertical: 6,
        paddingHorizontal: 12,
        marginTop: 10,
    },
    payFullChipText: {
        fontSize: 12,
        fontWeight: '600',
        color: Colors.primaryText,
    },
    paymentLeft: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
        flex: 1,
    },
    paymentLabel: {
        fontSize: 13,
        fontWeight: '700',
    },
    paymentAmount: {
        fontSize: 13,
        fontWeight: '600',
        color: Colors.textSecondary,
        fontVariant: ['tabular-nums'],
        marginTop: 1,
    },
    addStockButton: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: Colors.primaryLight,
        minHeight: 42,
        paddingHorizontal: 12,
        borderRadius: 12,
        gap: 6,
        marginTop: 10,
    },
    addStockButtonText: {
        fontSize: 14,
        fontWeight: '700',
        color: Colors.primaryText,
    },
    modalContainer: {
        flex: 1,
        backgroundColor: Colors.surface,
    },
    modalHeader: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        paddingHorizontal: 16,
        paddingVertical: 16,
        borderBottomWidth: 1,
        borderBottomColor: Colors.border,
    },
    modalTitle: {
        fontSize: 19,
        fontWeight: '600',
        color: Colors.textPrimary,
    },
    modalContent: {
        flex: 1,
        padding: 16,
    },
    modalSubtitle: {
        fontSize: 14,
        color: Colors.textSecondary,
        marginBottom: 16,
    },
    variantOption: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        backgroundColor: Colors.background,
        padding: 16,
        borderRadius: 12,
        marginBottom: 12,
        borderWidth: 1,
        borderColor: Colors.border,
    },
    variantInfo: {
        flex: 1,
    },
    variantSpecsText: {
        fontSize: 16,
        fontWeight: '600',
        color: Colors.textPrimary,
        marginBottom: 4,
    },
    variantQuantityText: {
        fontSize: 14,
        color: Colors.successText,
        marginBottom: 2,
    },
    variantCostText: {
        fontSize: 12,
        color: Colors.textSecondary,
    },
    usageMaterialInfo: {
        flexDirection: 'row',
        alignItems: 'center',
        backgroundColor: Colors.background,
        padding: 16,
        borderRadius: 12,
        marginBottom: 26,
    },
    usageMaterialDetails: {
        flex: 1,
        marginLeft: 16,
    },
    usageMaterialName: {
        fontSize: 19,
        fontWeight: '600',
        color: Colors.textPrimary,
        marginBottom: 4,
    },
    usageMaterialSpecs: {
        fontSize: 14,
        color: Colors.textSecondary,
        marginBottom: 4,
    },
    usageMaterialAvailable: {
        fontSize: 14,
        color: Colors.successText,
        fontWeight: '500',
    },
    inputSection: {
        marginBottom: 26,
    },
    inputLabel: {
        fontSize: 14,
        fontWeight: '500',
        color: Colors.textPrimary,
        marginBottom: 8,
    },
    quantityInput: {
        borderWidth: 1,
        borderColor: Colors.border,
        borderRadius: 12,
        paddingHorizontal: 16,
        paddingVertical: 16,
        fontSize: 16,
        color: Colors.textPrimary,
        backgroundColor: Colors.surface,
    },
    quickAddSection: {
        marginBottom: 26,
    },
    quickAddLabel: {
        fontSize: 14,
        fontWeight: '500',
        color: Colors.textPrimary,
        marginBottom: 12,
    },
    quickAddButtons: {
        flexDirection: 'row',
        gap: 8,
    },
    quickAddButton: {
        flex: 1,
        backgroundColor: Colors.fill,
        paddingVertical: 12,
        borderRadius: 8,
        alignItems: 'center',
        borderWidth: 1,
        borderColor: Colors.border,
    },
    quickAddButtonText: {
        fontSize: 14,
        fontWeight: '600',
        color: Colors.textPrimary,
    },
    confirmButton: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: Colors.success,
        paddingVertical: 16,
        borderRadius: 12,
        gap: 8,
    },
    confirmButtonDisabled: {
        backgroundColor: Colors.fill,
    },
    confirmButtonText: {
        fontSize: 16,
        fontWeight: '600',
        color: Colors.onPrimary,
    },
    confirmButtonTextDisabled: {
        color: Colors.textTertiary,
    },
    addStockFloatingBar: {
        position: 'absolute',
        bottom: 0,
        left: 0,
        right: 0,
        backgroundColor: Colors.surface,
        paddingHorizontal: 16,
        paddingVertical: 16,
        borderTopWidth: 1,
        borderTopColor: Colors.border,
        shadowColor: '#000',
        shadowOffset: { width: 0, height: -4 },
        shadowOpacity: 0.08,
        shadowRadius: 12,
        elevation: 8,
    },
    // Options menu styles
    optionsOverlay: {
        flex: 1,
        backgroundColor: 'rgba(0, 0, 0, 0.5)',
        justifyContent: 'center',
        alignItems: 'center',
    },
    optionsMenu: {
        backgroundColor: Colors.surface,
        borderRadius: 12,
        padding: 8,
        minWidth: 260,
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 4 },
        shadowOpacity: 0.25,
        shadowRadius: 8,
        elevation: 8,
    },
    optionItem: {
        flexDirection: 'row',
        alignItems: 'center',
        paddingVertical: 12,
        paddingHorizontal: 16,
        gap: 12,
    },
    optionText: {
        flex: 1,
        fontSize: 16,
        fontWeight: '500',
        color: Colors.textPrimary,
    },
    // Project selector styles
    loadingContainer: {
        alignItems: 'center',
        paddingVertical: 42,
        gap: 12,
    },
    loadingText: {
        fontSize: 16,
        color: Colors.textSecondary,
    },
    projectOption: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        backgroundColor: Colors.background,
        padding: 16,
        borderRadius: 12,
        marginBottom: 12,
        borderWidth: 1,
        borderColor: Colors.border,
    },
    projectInfo: {
        flexDirection: 'row',
        alignItems: 'center',
        flex: 1,
    },
    projectIconContainer: {
        width: 48,
        height: 48,
        borderRadius: 12,
        backgroundColor: Colors.primaryLight,
        alignItems: 'center',
        justifyContent: 'center',
        marginRight: 12,
    },
    projectDetails: {
        flex: 1,
    },
    projectName: {
        fontSize: 16,
        fontWeight: '600',
        color: Colors.textPrimary,
        marginBottom: 2,
    },
    projectDescription: {
        fontSize: 14,
        color: Colors.textSecondary,
    },
    emptyState: {
        alignItems: 'center',
        paddingVertical: 42,
        gap: 12,
    },
    emptyStateTitle: {
        fontSize: 19,
        fontWeight: '600',
        color: Colors.textPrimary,
    },
    emptyStateDescription: {
        fontSize: 14,
        color: Colors.textSecondary,
        textAlign: 'center',
    },
    // Transfer modal styles
    transferSummary: {
        backgroundColor: Colors.background,
        borderRadius: 12,
        padding: 16,
        marginBottom: 26,
        borderWidth: 1,
        borderColor: Colors.border,
    },
    transferHeader: {
        flexDirection: 'row',
        alignItems: 'center',
        marginBottom: 16,
        gap: 8,
    },
    transferTitle: {
        fontSize: 19,
        fontWeight: '600',
        color: Colors.textPrimary,
    },
    transferDetails: {
        gap: 8,
    },
    transferRow: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
    },
    transferLabel: {
        fontSize: 14,
        color: Colors.textSecondary,
        fontWeight: '500',
    },
    transferValue: {
        fontSize: 14,
        color: Colors.textPrimary,
        fontWeight: '600',
        flex: 1,
        textAlign: 'right',
    },
    transferButton: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: Colors.primary,
        paddingVertical: 16,
        borderRadius: 12,
        gap: 8,
    },
    transferButtonDisabled: {
        backgroundColor: Colors.fill,
    },
    transferButtonText: {
        fontSize: 16,
        fontWeight: '600',
        color: Colors.onPrimary,
    },
    transferButtonTextDisabled: {
        color: Colors.textTertiary,
    },
    // Add Stock modal styles
    addStockSummary: {
        backgroundColor: Colors.successLight,
        borderRadius: 12,
        padding: 16,
        marginBottom: 26,
        borderWidth: 1,
        borderColor: Colors.successBorder,
    },
    summaryRow: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
        marginBottom: 8,
    },
    summaryLabel: {
        fontSize: 14,
        color: Colors.successText,
        fontWeight: '500',
    },
    summaryValue: {
        fontSize: 16,
        color: Colors.successText,
        fontWeight: '700',
    },
    inputHint: {
        fontSize: 12,
        color: Colors.textSecondary,
        marginTop: 4,
        fontStyle: 'italic',
    },
    optionDivider: {
        height: 1,
        backgroundColor: Colors.fillStrong,
        marginVertical: 4,
    },
    costWarning: {
        flexDirection: 'row',
        alignItems: 'flex-start',
        backgroundColor: Colors.warningLight,
        padding: 12,
        borderRadius: 8,
        marginTop: 12,
        borderWidth: 1,
        borderColor: Colors.warning,
        gap: 8,
    },
    costWarningText: {
        flex: 1,
        fontSize: 12,
        color: Colors.orangeText,
        lineHeight: 16,
    },
    editSpecRow: {
        marginBottom: 12,
    },
    editSpecKey: {
        fontSize: 13,
        color: Colors.textSecondary,
        fontWeight: '500',
        textTransform: 'capitalize',
        marginBottom: 6,
    },
    editSpecInput: {
        marginBottom: 0,
    },

})));

// ─── Detail Popup Styles ───────────────────────────────────────────────────
const detailStyles = themed(() => (StyleSheet.create({
    backdrop: {
        flex: 1,
        backgroundColor: 'rgba(10,18,38,0.45)',
        justifyContent: 'center',
        alignItems: 'center',
        paddingHorizontal: 12,
        paddingVertical: 42,
    },
    card: {
        alignSelf: 'stretch',
        width: '100%',
        maxHeight: '92%',
        backgroundColor: Colors.surface,
        borderRadius: 24,
        paddingHorizontal: 20,
        paddingTop: 20,
        paddingBottom: 22,
        shadowColor: '#0F172A',
        shadowOffset: { width: 0, height: 12 },
        shadowOpacity: 0.18,
        shadowRadius: 28,
        elevation: 12,
    },
    header: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
        marginBottom: 16,
    },
    headerIcon: {
        width: 46,
        height: 46,
        borderRadius: 14,
        justifyContent: 'center',
        alignItems: 'center',
    },
    title: {
        fontSize: 17,
        fontWeight: '700',
        color: Colors.textPrimary,
        letterSpacing: -0.2,
    },
    subtitle: {
        fontSize: 13,
        color: Colors.textSecondary,
        marginTop: 2,
        fontWeight: '500',
    },
    closeBtn: {
        width: 34,
        height: 34,
        borderRadius: 11,
        backgroundColor: Colors.fill,
        justifyContent: 'center',
        alignItems: 'center',
    },
    statsGrid: {
        flexDirection: 'row',
        alignItems: 'center',
        backgroundColor: Colors.background,
        borderRadius: 12,
        paddingVertical: 12,
        paddingHorizontal: 10,
        marginBottom: 12,
    },
    statItem: {
        flex: 1,
        alignItems: 'center',
    },
    statDivider: {
        width: 1,
        height: 32,
        backgroundColor: Colors.fillStrong,
        marginHorizontal: 4,
    },
    statLabel: {
        fontSize: 11,
        color: Colors.textSecondary,
        marginBottom: 3,
        textAlign: 'center',
    },
    statValue: {
        fontSize: 14,
        fontWeight: '700',
        color: Colors.textPrimary,
        textAlign: 'center',
    },
    costRow: {
        flexDirection: 'row',
        alignItems: 'center',
        marginBottom: 16,
        paddingHorizontal: 4,
    },
    costItem: {
        flex: 1,
        alignItems: 'center',
    },
    costDivider: {
        width: 1,
        height: 24,
        backgroundColor: Colors.fillStrong,
    },
    costLabel: {
        fontSize: 11,
        color: Colors.textTertiary,
        marginBottom: 2,
    },
    costValue: {
        fontSize: 14,
        fontWeight: '700',
        color: Colors.primaryText,
    },
    usedForSection: {
        marginBottom: 16,
        gap: 6,
    },
    usedForTitle: {
        fontSize: 13,
        fontWeight: '700',
        color: Colors.textPrimary,
        marginBottom: 2,
        textTransform: 'uppercase',
        letterSpacing: 0.4,
    },
    usedForRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
        backgroundColor: Colors.background,
        borderRadius: 8,
        paddingVertical: 8,
        paddingHorizontal: 10,
    },
    usedForLabel: {
        flex: 1,
        fontSize: 13,
        color: Colors.textPrimary,
        fontWeight: '500',
    },
    usedForValue: {
        fontSize: 13,
        color: Colors.textPrimary,
        fontWeight: '700',
    },
    billHeaderRow: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
    },
    billDate: {
        fontSize: 12,
        fontWeight: '600',
        color: Colors.textSecondary,
        marginBottom: 2,
    },
    billThumbRow: {
        flexDirection: 'row',
        flexWrap: 'wrap',
        gap: 10,
    },
    billThumb: {
        width: 64,
        height: 64,
        borderRadius: 10,
        borderWidth: 1,
        borderColor: Colors.border,
        backgroundColor: Colors.fill,
    },
    billHint: {
        fontSize: 11,
        color: Colors.textTertiary,
    },
    actions: {
        gap: 10,
    },
    actionBtn: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 8,
        backgroundColor: Colors.primaryLight,
        borderRadius: 12,
        paddingVertical: 12,
    },
    actionBtnText: {
        fontSize: 14,
        fontWeight: '700',
        color: Colors.primaryText,
    },
    metaInfoRow: {
        flexDirection: 'row',
        flexWrap: 'wrap',
        gap: 12,
        marginBottom: 16,
    },
    metaInfoItem: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 4,
    },
    metaInfoText: {
        fontSize: 12,
        color: Colors.textTertiary,
        fontWeight: '500',
    },
})));

export default MaterialCardEnhanced;
