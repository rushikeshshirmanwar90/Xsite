import { fetchWorkBillCosts } from '@/functions/contractWork';
import { costsInSections, type WorkBillCost } from '@/utils/workBillCosts';
import { domain } from '@/lib/domain';
import { getClientId } from '@/functions/clientId';
import { Ionicons } from '@expo/vector-icons';
import apiClient from '@/utils/axiosConfig';
import React, { useState, useEffect, useRef } from 'react';
import { Alert, rawText, Text, TextInput } from '@/i18n/native';
import {
    Modal,
    StyleSheet,
    TouchableOpacity,
    View,
    ActivityIndicator,
    ScrollView,
} from 'react-native';
import DateTimePicker from '@react-native-community/datetimepicker';
import { PDFReportGenerator } from '@/utils/pdfReportGenerator';
import ReportSheet from '@/components/ReportSheet';
import {
    createHtmlReport,
    openReport,
    ReportCancelledError,
    ReportRequestError,
    ReportStage,
    SavedReport,
    shareReport,
} from '@/services/costReportPdf';
import { Colors, themed } from '@/constants/theme';

// The progress / result sheet's state while a Complete Report is made
type ReportJob =
    | { phase: 'working'; stage: ReportStage }
    | { phase: 'ready'; report: SavedReport }
    | { phase: 'error'; message: string };

// Shortest time the progress state shows, so a fast report doesn't flash past
const MIN_WORKING_MS = 900;

interface ReportGeneratorProps {
    visible: boolean;
    onClose: () => void;
    clientData: any;
    userData: any;
    /** Open with this project already chosen (the Reports page passes its current project) */
    initialProjectId?: string;
}

type ActivityFilter = 'all' | 'imported' | 'used' | 'transferred';

interface Section {
    _id: string;
    sectionId: string;
    name: string;
    miniSections?: MiniSection[];
}

interface MiniSection {
    _id: string;
    name: string;
}

interface Project {
    _id: string;
    name: string;
    createdAt: string;
    section?: Section[];
}

interface ApiResponse<T = any> {
    success: boolean;
    data?: T;
    error?: string;
}

interface ProjectsResponse {
    projects: Project[];
}

interface MaterialActivityResponse {
    activities: any[];
    summary: {
        totalCost: number;
    };
}

const ReportGenerator: React.FC<ReportGeneratorProps> = ({
    visible,
    onClose,
    clientData,
    userData,
    initialProjectId,
}) => {
    const getLocalDateString = (date: Date): string => {
        const year = date.getFullYear();
        const month = String(date.getMonth() + 1).padStart(2, '0');
        const day = String(date.getDate()).padStart(2, '0');
        return `${year}-${month}-${day}`;
    };

    const [startDate, setStartDate] = useState<Date>(() => {
        // ✅ FIXED: Start from 5 years ago to capture ALL historical data
        // This ensures all material activities are included in the report
        const date = new Date();
        date.setFullYear(date.getFullYear() - 5);
        return date;
    });
    
    const [endDate, setEndDate] = useState<Date>(new Date());
    const [activityFilter, setActivityFilter] = useState<ActivityFilter>('all');
    const [selectedProjectId, setSelectedProjectId] = useState<string>(''); // Will be set to first project when loaded
    const [projects, setProjects] = useState<Project[]>([]);
    const [loadingProjects, setLoadingProjects] = useState(false);
    const [showStartDatePicker, setShowStartDatePicker] = useState(false);
    const [showEndDatePicker, setShowEndDatePicker] = useState(false);
    const [reportJob, setReportJob] = useState<ReportJob | null>(null);
    const [reportActionError, setReportActionError] = useState<string | null>(null);
    const reportAbortRef = useRef<AbortController | null>(null);
    const generating = reportJob?.phase === 'working';

    // Closing the page cancels a report still being made
    useEffect(() => () => reportAbortRef.current?.abort(), []);
    
    // Section selection state
    const [selectedSections, setSelectedSections] = useState<string[]>([]);
    const [showSectionSelector, setShowSectionSelector] = useState(false);
    const [projectSections, setProjectSections] = useState<Section[]>([]);

    // Report mode: summary vs detailed
    const [reportMode, setReportMode] = useState<'summary' | 'detailed'>('detailed');

    // Advanced: which report types to include. All selected by default.
    const [showAdvanced, setShowAdvanced] = useState(false);
    const [includedReports, setIncludedReports] = useState({
        material: true,
        contractor: true,
        equipment: true,
        other: true,
    });

    const toggleReportType = (key: 'material' | 'contractor' | 'equipment' | 'other') => {
        setIncludedReports(prev => ({ ...prev, [key]: !prev[key] }));
    };

    // Fetch projects when modal opens
    useEffect(() => {
        if (visible) {
            if (initialProjectId) {
                setSelectedProjectId(initialProjectId);
                fetchProjectSections(initialProjectId);
            }
            fetchProjects();
        }
    }, [visible, initialProjectId]);

    const fetchProjects = async () => {
        try {
            setLoadingProjects(true);
            
            const clientId = await getClientId();
            if (!clientId) {
                console.warn('No client ID found for fetching projects');
                return;
            }

            console.log('📋 Fetching projects for client:', clientId);
            
            const response = await apiClient.get<ApiResponse<ProjectsResponse>>(`/api/client-projects?clientId=${clientId}`);
            
            if (response.data.success && response.data.data) {
                const projectsList = response.data.data.projects;
                setProjects(projectsList);
                
                // Auto-select first project if no project is selected and projects exist
                if (projectsList.length > 0 && !selectedProjectId && !initialProjectId) {
                    setSelectedProjectId(projectsList[0]._id);
                    // Fetch sections for the first project
                    await fetchProjectSections(projectsList[0]._id);
                }
                
                console.log('✅ Loaded projects:', projectsList.length);
            } else {
                console.error('Failed to fetch projects:', response.data.error);
                setProjects([]);
            }
        } catch (error: any) {
            console.error('Error fetching projects:', error);
            setProjects([]);
        } finally {
            setLoadingProjects(false);
        }
    };

    const fetchProjectSections = async (projectId: string) => {
        try {
            const clientId = await getClientId();
            if (!clientId) return;

            console.log('📋 Fetching sections for project:', projectId);
            
            const response = await apiClient.get<ApiResponse<any>>(`/api/project?id=${projectId}&clientId=${clientId}`);
            
            if (response.data.success && response.data.data) {
                const project = response.data.data;
                const sections = project.section || [];
                setProjectSections(sections);
                
                // Auto-select all sections by default
                if (sections.length > 0) {
                    setSelectedSections(sections.map((s: Section) => s.sectionId || s._id));
                } else {
                    setSelectedSections([]);
                }
                
                console.log('✅ Loaded sections:', sections.length);
            }
        } catch (error: any) {
            console.error('Error fetching project sections:', error);
            setProjectSections([]);
            setSelectedSections([]);
        }
    };

    const formatDate = (date: Date): string => {
        return date.toLocaleDateString('en-US', {
            year: 'numeric',
            month: 'short',
            day: 'numeric'
        });
    };

    const handleStartDateChange = (event: any, selectedDate?: Date) => {
        setShowStartDatePicker(false);
        if (selectedDate) {
            // Ensure start date is not after end date
            if (selectedDate <= endDate) {
                setStartDate(selectedDate);
            } else {
                Alert.alert('Invalid Date', 'Start date cannot be after end date.');
            }
        }
    };

    const handleEndDateChange = (event: any, selectedDate?: Date) => {
        setShowEndDatePicker(false);
        if (selectedDate) {
            // Ensure end date is not before start date
            if (selectedDate >= startDate) {
                setEndDate(selectedDate);
            } else {
                Alert.alert('Invalid Date', 'End date cannot be before start date.');
            }
        }
    };

    const generateReport = async () => {
        if (reportAbortRef.current) return;
        const controller = new AbortController();
        try {
            // Validate that a project is selected
            if (!selectedProjectId) {
                Alert.alert('Project Required', 'Please select a project to generate the report.');
                return;
            }

            // Validate that at least one report type is selected in Advanced options
            if (!includedReports.material && !includedReports.contractor && !includedReports.equipment && !includedReports.other) {
                Alert.alert('Report Type Required', 'Please select at least one report type to include (Material, Contractor, Equipment, or Other).');
                return;
            }

            // Check if project has multiple sections and if any are selected
            if (projectSections.length > 1 && selectedSections.length === 0) {
                Alert.alert(
                    'Section Required', 
                    'This project has multiple sections. Please select at least one section to generate the report.',
                    [{ text: 'OK' }]
                );
                return;
            }

            // The server prints the PDF; the sheet shows each step until it's saved
            reportAbortRef.current = controller;
            setReportActionError(null);
            setReportJob({ phase: 'working', stage: 'collecting' });
            const minShown = new Promise((resolve) => setTimeout(resolve, MIN_WORKING_MS));
            
            console.log('\n========================================');
            console.log('📊 GENERATING MATERIAL ACTIVITY REPORT');
            console.log('========================================');
            console.log('Report Parameters:');
            console.log('  - Start Date:', getLocalDateString(startDate));
            console.log('  - End Date:', getLocalDateString(endDate));
            console.log('  - Activity Filter:', activityFilter);
            console.log('  - Project Filter:', selectedProjectId);
            console.log('  - Selected Sections:', selectedSections);
            console.log('  - Client Data:', clientData?.companyName || 'N/A');
            console.log('  - User Data:', userData?.name || 'N/A');

            // Get client ID
            const clientId = await getClientId();
            if (!clientId) {
                setReportJob({ phase: 'error', message: 'Your account details are missing. Log out and log in again.' });
                return;
            }

            console.log('  - Client ID:', clientId);

            // Build API parameters
            const params = new URLSearchParams({
                clientId,
                startDate: getLocalDateString(startDate),
                endDate: getLocalDateString(endDate),
                activity: activityFilter
            });

            // Add project filter if specific project is selected
            if (selectedProjectId && selectedProjectId !== '') {
                params.append('projectId', selectedProjectId);
            }

            // Add section filters only if there are multiple sections and specific sections are selected
            // NOTE: Section filter applies ONLY to "used" materials, not "imported" materials
            // Imported materials are project-wide and not section-specific
            if (projectSections.length > 1 && selectedSections.length > 0 && selectedSections.length < projectSections.length) {
                selectedSections.forEach(sectionId => {
                    params.append('sectionIds', sectionId);
                });
                console.log('  - Section filter will apply to USED materials only (imported materials are project-wide)');
            }

            console.log('🌐 API Request URL:', `${domain}/api/material-activity-report?${params.toString()}`);

            // Fetch material activity data
            const response = await apiClient.get<ApiResponse<MaterialActivityResponse>>(`/api/material-activity-report?${params.toString()}`);
            
            console.log('✅ API Response received');
            console.log('  - Success:', response.data.success);
            console.log('  - Activities Count:', response.data.data?.activities?.length || 0);
            console.log('  - Summary:', response.data.data?.summary);

            if (!response.data.success) {
                throw new Error(response.data.error || 'Failed to fetch report data');
            }

            const { activities, summary } = response.data.data!;

            // Fetch labor data from project
            console.log('🔍 Fetching labor data for project:', selectedProjectId);
            let laborData: any[] = [];
            
            try {
                const projectResponse = await apiClient.get<ApiResponse<any>>(`/api/project?id=${selectedProjectId}&clientId=${clientId}`);
                if (projectResponse.data.success && projectResponse.data.data) {
                    const project = projectResponse.data.data;
                    laborData = project.Labors || [];
                    
                    // ✅ Since addedBy contains clientId (not userId), we'll use the current user's name
                    // This is more reliable than trying to fetch from database
                    if (laborData.length > 0 && userData) {
                        laborData = laborData.map((labor: any) => ({
                            ...labor,
                            user: {
                                firstName: userData.firstName || userData.name?.split(' ')[0] || 'Admin',
                                lastName: userData.lastName || userData.name?.split(' ')[1] || '',
                                fullName: userData.name || `${userData.firstName || ''} ${userData.lastName || ''}`.trim() || 'Admin'
                            }
                        }));
                    }
                    
                    // Filter labor data by selected sections only if there are multiple sections
                    if (projectSections.length > 1 && selectedSections.length > 0 && selectedSections.length < projectSections.length && laborData.length > 0) {
                        laborData = laborData.filter((labor: any) => 
                            selectedSections.includes(labor.sectionId) || 
                            selectedSections.includes(labor.miniSectionId)
                        );
                    }
                    
                    console.log('✅ Labor data fetched and enriched:', laborData.length, 'entries');
                } else {
                    console.warn('⚠️ Could not fetch project labor data');
                }
            } catch (laborError) {
                console.error('❌ Error fetching labor data:', laborError);
                // Continue without labor data
            }

            // Fetch equipment data from project
            console.log('🔍 Fetching equipment data for project:', selectedProjectId);
            let equipmentData: any[] = [];
            
            try {
                const equipmentResponse = await apiClient.get<ApiResponse<any>>(`/api/equipment?projectId=${selectedProjectId}`);
                console.log('🔍 Equipment API Response:', equipmentResponse.data);
                
                // ✅ FIXED: The API returns data directly in response.data.data (which is an array)
                // Not in response.data.data.equipment
                if (equipmentResponse.data.success && equipmentResponse.data.data) {
                    // The data field contains the equipment array directly
                    const rawEquipmentData = equipmentResponse.data.data;
                    
                    // Handle both array and object with equipment property
                    if (Array.isArray(rawEquipmentData)) {
                        equipmentData = rawEquipmentData;
                    } else if (rawEquipmentData.equipment && Array.isArray(rawEquipmentData.equipment)) {
                        equipmentData = rawEquipmentData.equipment;
                    } else {
                        console.warn('⚠️ Unexpected equipment data structure:', rawEquipmentData);
                        equipmentData = [];
                    }
                    
                    console.log('✅ Raw equipment data type:', Array.isArray(rawEquipmentData) ? 'array' : typeof rawEquipmentData);
                    console.log('✅ Equipment data fetched:', equipmentData.length, 'entries');
                    
                    // ✅ Equipment data is already populated by the API with addedBy
                    // However, if addedBy contains clientId instead of userId, use current user's name
                    if (equipmentData.length > 0) {
                        // Check if first equipment has valid admin data
                        const firstEquipment = equipmentData[0];
                        const hasValidAdminData = firstEquipment.addedBy?.firstName || firstEquipment.addedBy?.email;
                        
                        if (!hasValidAdminData && userData) {
                            console.log('⚠️ Equipment addedBy contains clientId, using current user data');
                            equipmentData = equipmentData.map((equipment: any) => ({
                                ...equipment,
                                addedBy: {
                                    firstName: userData.firstName || userData.name?.split(' ')[0] || 'Admin',
                                    lastName: userData.lastName || userData.name?.split(' ')[1] || '',
                                    fullName: userData.name || `${userData.firstName || ''} ${userData.lastName || ''}`.trim() || 'Admin'
                                }
                            }));
                            console.log('✅ Equipment data enriched with current user info');
                        }
                    }
                    
                    // Filter equipment data by selected sections only if there are multiple sections
                    if (projectSections.length > 1 && selectedSections.length > 0 && selectedSections.length < projectSections.length && equipmentData.length > 0) {
                        const beforeFilterCount = equipmentData.length;
                        equipmentData = equipmentData.filter((equipment: any) => 
                            selectedSections.includes(equipment.sectionId) || 
                            selectedSections.includes(equipment.miniSectionId) ||
                            selectedSections.includes(equipment.projectSectionId)
                        );
                        console.log(`✅ Equipment filtered by sections: ${beforeFilterCount} → ${equipmentData.length} entries`);
                    }
                    
                    console.log('✅ Final equipment data count:', equipmentData.length);
                    if (equipmentData.length > 0) {
                        console.log('✅ Equipment data sample:', equipmentData.slice(0, 2));
                    }
                } else {
                    console.warn('⚠️ Could not fetch project equipment data');
                    console.warn('⚠️ Response structure:', {
                        success: equipmentResponse.data.success,
                        hasData: !!equipmentResponse.data.data,
                        dataType: typeof equipmentResponse.data.data
                    });
                }
            } catch (equipmentError: any) {
                console.error('❌ Error fetching equipment data:', equipmentError);
                console.error('❌ Equipment error response:', equipmentError.response?.data);
                // Continue without equipment data
            }

            // Fetch other cost data for project
            console.log('🔍 Fetching other cost data for project:', selectedProjectId);
            let otherCostData: any[] = [];
            
            try {
                const ocResponse = await apiClient.get<ApiResponse<any>>('/api/otherCost', {
                    params: { entityType: 'project', entityId: selectedProjectId, useStandalone: true }
                });
                
                if (ocResponse.data.success && ocResponse.data.data?.otherCostEntries) {
                    const rawOtherCosts = ocResponse.data.data.otherCostEntries;
                    
                    // Transform entries to standard structure
                    otherCostData = rawOtherCosts.map((e: any) => {
                        const amt = e.amount ?? e.totalCost ?? 0;
                        // Find section name if available
                        let secName = '';
                        if (e.sectionId && projectSections.length > 0) {
                            const matchedSec = projectSections.find(s => (s.sectionId === e.sectionId || s._id === e.sectionId));
                            if (matchedSec) secName = matchedSec.name;
                        }
                        return {
                            _id: e._id,
                            name: e.title || e.name || 'Other Cost',
                            title: e.title || e.name || 'Other Cost',
                            amount: amt,
                            totalCost: amt,
                            description: e.description,
                            date: e.addedAt || e.createdAt || new Date().toISOString(),
                            sectionId: e.sectionId,
                            sectionName: secName,
                        };
                    });

                    // Filter other cost data by selected sections only if there are multiple sections.
                    // Project-wide entries (no sectionId — the normal case now that Other Cost
                    // isn't tied to a section) are always kept regardless of section selection;
                    // only entries explicitly stamped with a section not in the selection are dropped.
                    if (projectSections.length > 1 && selectedSections.length > 0 && selectedSections.length < projectSections.length && otherCostData.length > 0) {
                        const beforeFilterCount = otherCostData.length;
                        otherCostData = otherCostData.filter((oc: any) =>
                            !oc.sectionId || selectedSections.includes(oc.sectionId)
                        );
                        console.log(`✅ Other cost filtered by sections: ${beforeFilterCount} → ${otherCostData.length} entries`);
                    }

                    // Filter by date range
                    const startStr = getLocalDateString(startDate);
                    const endStr = getLocalDateString(endDate);
                    otherCostData = otherCostData.filter((oc: any) => {
                        const dateStr = oc.date;
                        if (!dateStr) return false;
                        const itemDate = getLocalDateString(new Date(dateStr));
                        return itemDate >= startStr && itemDate <= endStr;
                    });
                    
                    console.log('✅ Other cost data fetched and filtered:', otherCostData.length, 'entries');
                } else {
                    console.warn('⚠️ Could not fetch project other cost data');
                }
            } catch (ocError) {
                console.error('❌ Error fetching other cost data:', ocError);
                // Continue without other cost data
            }

            // Approved work bills: the money of contractors who log labor as counts only. A failure stops the
            // report, so it never goes out short of them.
            let workBills: WorkBillCost[] = [];
            if (includedReports.contractor) {
                workBills = await fetchWorkBillCosts(selectedProjectId);
                if (projectSections.length > 1 && selectedSections.length > 0 && selectedSections.length < projectSections.length) {
                    workBills = costsInSections(workBills, selectedSections, true);
                }
                const startDay = getLocalDateString(startDate);
                const endDay = getLocalDateString(endDate);
                workBills = workBills.filter((b) => {
                    const day = getLocalDateString(new Date(b.date));
                    return day >= startDay && day <= endDay;
                });
            }

            if (!activities || activities.length === 0) {
                // Check if we have labor data, equipment data, or other cost data even if no material activities
                if (laborData.length === 0 && equipmentData.length === 0 && otherCostData.length === 0 && workBills.length === 0) {
                    setReportJob({
                        phase: 'error',
                        message: `Nothing was recorded for this project${selectedSections.length > 0 ? ' and these sections' : ''} between ${formatDate(startDate)} and ${formatDate(endDate)}. Close this and pick a longer date range.`,
                    });
                    return;
                }
            }

            console.log('📄 Generating PDF with activities:', activities.length, ', labor entries:', laborData.length, ', equipment entries:', equipmentData.length, ', and other costs:', otherCostData.length);
            console.log('📄 Equipment data being passed to PDF:', equipmentData.slice(0, 2));

            // Show activity count summary before generating PDF
            const importedCount = activities.filter(a => a.activity === 'imported').length;
            const usedCount = activities.filter(a => a.activity === 'used').length;
            const transferredCount = activities.filter(a => a.activity === 'transferred').length;
            
            console.log('📊 Activity Breakdown:');
            console.log(`  - Imported: ${importedCount}`);
            console.log(`  - Used: ${usedCount}`);
            console.log(`  - Transferred: ${transferredCount}`);
            console.log(`  - Labor Entries: ${laborData.length}`);
            console.log(`  - Equipment Entries: ${equipmentData.length}`);
            console.log(`  - Other Cost Entries: ${otherCostData.length}`);

            // Get selected project name for PDF title
            const selectedProject = projects.find(p => p._id === selectedProjectId);
            const projectName = selectedProject?.name || 'Unknown Project';
            
            // Add section names to project title if multiple sections exist and specific sections are selected
            let reportTitle = projectName;
            if (projectSections.length > 1 && selectedSections.length > 0 && selectedSections.length < projectSections.length) {
                const sectionNames = projectSections
                    .filter(s => selectedSections.includes(s.sectionId || s._id))
                    .map(s => s.name)
                    .join(', ');
                reportTitle = `${projectName} - ${sectionNames}`;
            }
            
            console.log('📄 Selected project:', selectedProject);
            console.log('📄 Report title for PDF:', reportTitle);
            console.log('📄 Client data:', clientData);
            console.log('📄 User data:', userData);

            // Generate PDF report
            console.log('📄 Creating PDF generator...');
            if (controller.signal.aborted) return;
            const pdfGenerator = new PDFReportGenerator(clientData, userData);
            const { html, fileName } = pdfGenerator.buildCompleteReport(activities || [], reportTitle, laborData, equipmentData, otherCostData, startDate, endDate, {
                mode: reportMode,
                includeMaterial: includedReports.material,
                includeContractor: includedReports.contractor,
                includeEquipment: includedReports.equipment,
                includeOther: includedReports.other,
                workBills,
            });
            const report = await createHtmlReport({
                html,
                fileName,
                signal: controller.signal,
                onStage: (stage) => setReportJob((job) => (job?.phase === 'working' ? { ...job, stage } : job)),
            });
            await minShown;
            if (controller.signal.aborted) return;
            setReportJob({ phase: 'ready', report });

            console.log('✅ PDF generation completed successfully');
            console.log('========================================\n');

            // Don't close modal automatically - let user choose what to do with PDF
            // The PDF generator will show view/share options

        } catch (error: any) {
            console.error('❌ Report generation error:', error);
            console.error('❌ Error response:', error.response?.data);
            console.error('========================================\n');
            
            if (error instanceof ReportCancelledError || controller.signal.aborted) return;
            setReportJob({
                phase: 'error',
                message: error instanceof ReportRequestError
                    ? error.message
                    : error.response?.data?.error || error.message || "Couldn't make the report. Try again.",
            });
        } finally {
            if (reportAbortRef.current === controller) reportAbortRef.current = null;
        }
    };

    const runReportAction = (action: (report: SavedReport) => Promise<void>) => {
        if (reportJob?.phase !== 'ready') return;
        setReportActionError(null);
        action(reportJob.report).catch((error) =>
            setReportActionError(error instanceof Error ? error.message : "Couldn't open the report."),
        );
    };

    const getActivityFilterIcon = (filter: ActivityFilter) => {
        switch (filter) {
            case 'imported': return 'download';
            case 'used': return 'arrow-forward';
            default: return 'list';
        }
    };

    const getActivityFilterColor = (filter: ActivityFilter) => {
        switch (filter) {
            case 'imported': return Colors.success;
            case 'used': return Colors.error;
            default: return Colors.primary;
        }
    };

    const getDaysDifference = () => {
        const diffTime = Math.abs(endDate.getTime() - startDate.getTime());
        const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
        return diffDays;
    };

    const handleProjectSelection = async (projectId: string) => {
        setSelectedProjectId(projectId);
        // Fetch sections for the selected project
        await fetchProjectSections(projectId);
    };

    const toggleSectionSelection = (sectionId: string) => {
        setSelectedSections(prev => {
            if (prev.includes(sectionId)) {
                return prev.filter(id => id !== sectionId);
            } else {
                return [...prev, sectionId];
            }
        });
    };

    const toggleAllSections = () => {
        if (selectedSections.length === projectSections.length) {
            // Deselect all
            setSelectedSections([]);
        } else {
            // Select all
            setSelectedSections(projectSections.map(s => s.sectionId || s._id));
        }
    };

    const getSectionSelectionText = () => {
        if (projectSections.length === 0) {
            return 'No sections in project';
        }
        if (selectedSections.length === 0) {
            return 'No sections selected';
        }
        if (selectedSections.length === projectSections.length) {
            return 'All sections selected';
        }
        return `${selectedSections.length} of ${projectSections.length} sections selected`;
    };

    return (
        <Modal
            visible={visible}
            animationType="slide"
            transparent={true}
            onRequestClose={onClose}
        >
            <View style={styles.modalOverlay}>
                <View style={styles.modalContent}>
                    {/* Header */}
                    <View style={styles.header}>
                        <View style={styles.headerLeft}>
                            <View style={styles.iconContainer}>
                                <Ionicons name="document-text" size={24} color={Colors.primaryText} />
                            </View>
                            <View>
                                <Text style={styles.title}>Generate Report</Text>
                                <Text style={styles.subtitle}>Material, labor & equipment report</Text>
                            </View>
                        </View>
                        <TouchableOpacity onPress={onClose} style={styles.closeButton}>
                            <Ionicons name="close" size={24} color={Colors.textSecondary} />
                        </TouchableOpacity>
                    </View>

                    <ScrollView style={styles.content} showsVerticalScrollIndicator={false}>
                        {/* Date Range Section */}
                        <View style={styles.section}>
                            <Text style={styles.sectionTitle}>Date Range</Text>
                            <Text style={styles.sectionSubtitle}>
                                Select the period for your report ({getDaysDifference()} days) - defaults to 1 year
                            </Text>
                            
                            <View style={styles.dateRow}>
                                <TouchableOpacity
                                    style={styles.dateButton}
                                    onPress={() => setShowStartDatePicker(true)}
                                >
                                    <View style={styles.dateButtonContent}>
                                        <Ionicons name="calendar-outline" size={20} color={Colors.primaryText} />
                                        <View style={styles.dateButtonText}>
                                            <Text style={styles.dateLabel}>From</Text>
                                            <Text style={styles.dateValue}>{formatDate(startDate)}</Text>
                                        </View>
                                    </View>
                                </TouchableOpacity>

                                <View style={styles.dateSeparator}>
                                    <Ionicons name="arrow-forward" size={16} color={Colors.textTertiary} />
                                </View>

                                <TouchableOpacity
                                    style={styles.dateButton}
                                    onPress={() => setShowEndDatePicker(true)}
                                >
                                    <View style={styles.dateButtonContent}>
                                        <Ionicons name="calendar-outline" size={20} color={Colors.primaryText} />
                                        <View style={styles.dateButtonText}>
                                            <Text style={styles.dateLabel}>To</Text>
                                            <Text style={styles.dateValue}>{formatDate(endDate)}</Text>
                                        </View>
                                    </View>
                                </TouchableOpacity>
                            </View>

                            {/* Quick Date Presets */}
                            <View style={styles.presetsContainer}>
                                <Text style={styles.presetsTitle}>Quick Select:</Text>
                                <View style={styles.presetButtons}>
                                    {[
                                        { label: '7 Days', days: 7 },
                                        { label: '30 Days', days: 30 },
                                        { label: '90 Days', days: 90 },
                                        { label: 'All Time', days: 365 }
                                    ].map((preset) => (
                                        <TouchableOpacity
                                            key={preset.days}
                                            style={styles.presetButton}
                                            onPress={() => {
                                                if (preset.label === 'All Time') {
                                                    const selectedProject = projects.find(p => p._id === selectedProjectId);
                                                    if (selectedProject && selectedProject.createdAt) {
                                                        setStartDate(new Date(selectedProject.createdAt));
                                                    } else {
                                                        const newStartDate = new Date();
                                                        newStartDate.setFullYear(newStartDate.getFullYear() - 5);
                                                        setStartDate(newStartDate);
                                                    }
                                                } else {
                                                    const newStartDate = new Date();
                                                    newStartDate.setDate(newStartDate.getDate() - preset.days);
                                                    setStartDate(newStartDate);
                                                }
                                                setEndDate(new Date());
                                            }}
                                        >
                                            <Text style={styles.presetButtonText}>{preset.label}</Text>
                                        </TouchableOpacity>
                                    ))}
                                </View>
                            </View>
                        </View>

                        {/* Activity Filter Section - HIDDEN as requested */}
                        {/* Activity type is now fixed to 'all' by default */}
                        {false && (
                        <View style={styles.section}>
                            <Text style={styles.sectionTitle}>Activity Type</Text>
                            <Text style={styles.sectionSubtitle}>
                                Choose which activities to include in the report
                            </Text>
                            
                            <View style={styles.filterButtons}>
                                {[
                                    { key: 'all' as ActivityFilter, label: 'All Activities', description: 'All material activities' },
                                    { key: 'imported' as ActivityFilter, label: 'Imported Only', description: 'Materials added to inventory' },
                                    { key: 'used' as ActivityFilter, label: 'Used Only', description: 'Materials consumed in projects' },
                                    { key: 'transferred' as ActivityFilter, label: 'Transferred Only', description: 'Materials moved between projects' }
                                ].map((filter) => (
                                    <TouchableOpacity
                                        key={filter.key}
                                        style={[
                                            styles.filterButton,
                                            activityFilter === filter.key && styles.filterButtonActive
                                        ]}
                                        onPress={() => setActivityFilter(filter.key)}
                                    >
                                        <View style={styles.filterButtonLeft}>
                                            <View style={[
                                                styles.filterButtonIcon,
                                                { backgroundColor: `${getActivityFilterColor(filter.key)}20` }
                                            ]}>
                                                <Ionicons
                                                    name={getActivityFilterIcon(filter.key) as any}
                                                    size={20}
                                                    color={getActivityFilterColor(filter.key)}
                                                />
                                            </View>
                                            <View style={styles.filterButtonText}>
                                                <Text style={[
                                                    styles.filterButtonLabel,
                                                    activityFilter === filter.key && styles.filterButtonLabelActive
                                                ]}>
                                                    {filter.label}
                                                </Text>
                                                <Text style={styles.filterButtonDescription}>
                                                    {filter.description}
                                                </Text>
                                            </View>
                                        </View>
                                        {activityFilter === filter.key && (
                                            <Ionicons name="checkmark-circle" size={22} color={Colors.primaryText} />
                                        )}
                                    </TouchableOpacity>
                                ))}
                            </View>
                        </View>
                        )}

                        {/* Report Mode Section */}
                        <View style={styles.section}>
                            <Text style={styles.sectionTitle}>Report Type</Text>
                            <Text style={styles.sectionSubtitle}>
                                Choose how much detail to include in the report
                            </Text>

                            <View style={styles.modeButtons}>
                                {[
                                    { key: 'summary' as const, label: 'Summary Report', description: 'Aggregated cost totals & breakdown only', icon: 'pie-chart' },
                                    { key: 'detailed' as const, label: 'Detailed Report', description: 'Summary plus full day-by-day activity details', icon: 'document-text' }
                                ].map((mode) => (
                                    <TouchableOpacity
                                        key={mode.key}
                                        style={[
                                            styles.modeButton,
                                            reportMode === mode.key && styles.modeButtonActive
                                        ]}
                                        onPress={() => setReportMode(mode.key)}
                                    >
                                        <View style={styles.filterButtonLeft}>
                                            <View style={[
                                                styles.filterButtonIcon,
                                                { backgroundColor: reportMode === mode.key ? '#3A78B520' : Colors.fill }
                                            ]}>
                                                <Ionicons
                                                    name={mode.icon as any}
                                                    size={20}
                                                    color={reportMode === mode.key ? Colors.primaryText : Colors.textTertiary}
                                                />
                                            </View>
                                            <View style={styles.filterButtonText}>
                                                <Text style={[
                                                    styles.filterButtonLabel,
                                                    reportMode === mode.key && styles.filterButtonLabelActive
                                                ]}>
                                                    {mode.label}
                                                </Text>
                                                <Text style={styles.filterButtonDescription}>
                                                    {mode.description}
                                                </Text>
                                            </View>
                                        </View>
                                        {reportMode === mode.key && (
                                            <Ionicons name="checkmark-circle" size={22} color={Colors.primaryText} />
                                        )}
                                    </TouchableOpacity>
                                ))}
                            </View>

                            {/* Advanced: report type selection */}
                            <TouchableOpacity
                                style={styles.advancedToggle}
                                onPress={() => setShowAdvanced(prev => !prev)}
                                activeOpacity={0.7}
                            >
                                <View style={styles.advancedToggleLeft}>
                                    <Ionicons name="options-outline" size={18} color={Colors.primaryText} />
                                    <Text style={styles.advancedToggleText}>Advanced</Text>
                                    <Text style={styles.advancedToggleCount}>
                                        {`${[includedReports.material, includedReports.contractor, includedReports.equipment, includedReports.other].filter(Boolean).length}/4 selected`}
                                    </Text>
                                </View>
                                <Ionicons
                                    name={showAdvanced ? 'chevron-up' : 'chevron-down'}
                                    size={18}
                                    color={Colors.textSecondary}
                                />
                            </TouchableOpacity>

                            {showAdvanced && (
                                <View style={styles.advancedPanel}>
                                    <Text style={styles.advancedHint}>
                                        Select which reports to include. All are selected by default.
                                    </Text>
                                    {[
                                        { key: 'material' as const, label: 'Material Report', description: 'Materials with quantities, costs & who imported them', icon: 'cube', color: Colors.successText },
                                        { key: 'contractor' as const, label: 'Contractor Report', description: 'Labor / contractor costs', icon: 'people', color: Colors.warningText },
                                        { key: 'equipment' as const, label: 'Equipment Report', description: 'Equipment usage & costs', icon: 'construct', color: Colors.primaryText },
                                        { key: 'other' as const, label: 'Other Report', description: 'Miscellaneous / other costs', icon: 'cash', color: Colors.primaryText }
                                    ].map((type) => {
                                        const checked = includedReports[type.key];
                                        return (
                                            <TouchableOpacity
                                                key={type.key}
                                                style={styles.checkRow}
                                                onPress={() => toggleReportType(type.key)}
                                                activeOpacity={0.7}
                                            >
                                                <View style={[styles.filterButtonIcon, { backgroundColor: `${type.color}20` }]}>
                                                    <Ionicons name={type.icon as any} size={18} color={type.color} />
                                                </View>
                                                <View style={styles.checkRowText}>
                                                    <Text style={styles.checkRowLabel}>{type.label}</Text>
                                                    <Text style={styles.checkRowDescription}>{type.description}</Text>
                                                </View>
                                                <View style={[
                                                    styles.checkbox,
                                                    checked && styles.checkboxChecked
                                                ]}>
                                                    {checked && (
                                                        <Ionicons name="checkmark" size={16} color={Colors.onPrimary} />
                                                    )}
                                                </View>
                                            </TouchableOpacity>
                                        );
                                    })}
                                </View>
                            )}
                        </View>

                        {/* Project Filter Section */}
                        <View style={styles.section}>
                            <Text style={styles.sectionTitle}>Project Filter</Text>
                            <Text style={styles.sectionSubtitle}>
                                Select a specific project for the report
                            </Text>
                            
                            {loadingProjects ? (
                                <View style={styles.loadingContainer}>
                                    <ActivityIndicator size="small" color={Colors.primaryText} />
                                    <Text style={styles.loadingText}>Loading projects...</Text>
                                </View>
                            ) : (
                                <View style={styles.projectButtons}>
                                    {/* All Projects Option - REMOVED as requested */}
                                    
                                    {/* Individual Project Options */}
                                    {projects.map((project) => (
                                        <TouchableOpacity
                                            key={project._id}
                                            style={[
                                                styles.projectButton,
                                                selectedProjectId === project._id && styles.projectButtonActive
                                            ]}
                                            onPress={() => handleProjectSelection(project._id)}
                                        >
                                            <View style={styles.projectButtonLeft}>
                                                <View style={[
                                                    styles.projectButtonIcon,
                                                    { backgroundColor: '#10B98120' }
                                                ]}>
                                                    <Ionicons
                                                        name="business"
                                                        size={20}
                                                        color={Colors.successText}
                                                    />
                                                </View>
                                                <View style={styles.projectButtonText}>
                                                    <Text style={[
                                                        styles.projectButtonLabel,
                                                        selectedProjectId === project._id && styles.projectButtonLabelActive
                                                    ]}>
                                                        {rawText(project.name)}
                                                    </Text>
                                                    <Text style={styles.projectButtonDescription}>
                                                        Created: {new Date(project.createdAt).toLocaleDateString()}
                                                    </Text>
                                                </View>
                                            </View>
                                            {selectedProjectId === project._id && (
                                                <Ionicons name="checkmark-circle" size={22} color={Colors.primaryText} />
                                            )}
                                        </TouchableOpacity>
                                    ))}

                                    {projects.length === 0 && !loadingProjects && (
                                        <View style={styles.noProjectsContainer}>
                                            <Ionicons name="folder-open-outline" size={32} color={Colors.textTertiary} />
                                            <Text style={styles.noProjectsText}>No projects found</Text>
                                            <Text style={styles.noProjectsSubtext}>
                                                Create a project first to filter by project
                                            </Text>
                                        </View>
                                    )}
                                </View>
                            )}
                        </View>

                        {/* Section Filter Section - Only show if project has multiple sections */}
                        {projectSections.length > 1 && (
                            <View style={styles.section}>
                                <View style={styles.sectionHeader}>
                                    <View>
                                        <Text style={styles.sectionTitle}>Section Filter</Text>
                                        <Text style={styles.sectionSubtitle}>
                                            Select sections for material usage data
                                        </Text>
                                    </View>
                                    <TouchableOpacity
                                        style={styles.selectAllButton}
                                        onPress={toggleAllSections}
                                    >
                                        <Ionicons 
                                            name={selectedSections.length === projectSections.length ? "checkbox" : "square-outline"} 
                                            size={20} 
                                            color={Colors.primaryText} 
                                        />
                                        <Text style={styles.selectAllText}>
                                            {selectedSections.length === projectSections.length ? 'Deselect All' : 'Select All'}
                                        </Text>
                                    </TouchableOpacity>
                                </View>

                                <View style={styles.sectionFilterNote}>
                                    <Ionicons name="information-circle" size={16} color={Colors.primaryText} />
                                    <Text style={styles.sectionFilterNoteText}>
                                        Material imports are project-wide. Only material usage will be filtered by sections.
                                    </Text>
                                </View>

                                <View style={styles.sectionSelectionInfo}>
                                    <Ionicons name="layers" size={16} color={Colors.primaryText} />
                                    <Text style={styles.sectionSelectionInfoText}>
                                        {getSectionSelectionText()}
                                    </Text>
                                </View>
                                
                                <View style={styles.sectionButtons}>
                                    {projectSections.map((section) => (
                                        <TouchableOpacity
                                            key={section.sectionId || section._id}
                                            style={[
                                                styles.sectionButton,
                                                selectedSections.includes(section.sectionId || section._id) && styles.sectionButtonActive
                                            ]}
                                            onPress={() => toggleSectionSelection(section.sectionId || section._id)}
                                        >
                                            <View style={styles.sectionButtonLeft}>
                                                <View style={[
                                                    styles.sectionButtonIcon,
                                                    { backgroundColor: '#3A78B520' }
                                                ]}>
                                                    <Ionicons
                                                        name="layers"
                                                        size={18}
                                                        color={Colors.primaryText}
                                                    />
                                                </View>
                                                <View style={styles.sectionButtonText}>
                                                    <Text style={[
                                                        styles.sectionButtonLabel,
                                                        selectedSections.includes(section.sectionId || section._id) && styles.sectionButtonLabelActive
                                                    ]}>
                                                        {rawText(section.name)}
                                                    </Text>
                                                    {section.miniSections && section.miniSections.length > 0 && (
                                                        <Text style={styles.sectionButtonDescription}>
                                                            {section.miniSections.length} mini-section{section.miniSections.length !== 1 ? 's' : ''}
                                                        </Text>
                                                    )}
                                                </View>
                                            </View>
                                            {selectedSections.includes(section.sectionId || section._id) ? (
                                                <Ionicons name="checkmark-circle" size={22} color={Colors.primaryText} />
                                            ) : (
                                                <Ionicons name="ellipse-outline" size={22} color={Colors.textTertiary} />
                                            )}
                                        </TouchableOpacity>
                                    ))}
                                </View>
                            </View>
                        )}

                        {/* Report Preview */}
                        <View style={styles.section}>
                            <Text style={styles.sectionTitle}>Report Preview</Text>
                            <View style={styles.previewCard}>
                                <View style={styles.previewHeader}>
                                    <Ionicons name="document-text-outline" size={24} color={Colors.primaryText} />
                                    <Text style={styles.previewTitle}>
                                        {reportMode === 'summary' ? 'Summary Report' : 'Detailed Report'}
                                    </Text>
                                </View>
                                <View style={styles.previewDetails}>
                                    <View style={styles.previewRow}>
                                        <Text style={styles.previewLabel}>Period:</Text>
                                        <Text style={styles.previewValue}>
                                            {formatDate(startDate)} - {formatDate(endDate)}
                                        </Text>
                                    </View>
                                    <View style={styles.previewRow}>
                                        <Text style={styles.previewLabel}>Activities:</Text>
                                        <Text style={styles.previewValue}>
                                            {activityFilter === 'all' ? 'All Types' : 
                                             activityFilter === 'imported' ? 'Imported Materials' : 
                                             activityFilter === 'used' ? 'Used Materials' : 'Transferred Materials'}
                                        </Text>
                                    </View>
                                    <View style={styles.previewRow}>
                                        <Text style={styles.previewLabel}>Includes:</Text>
                                        <Text style={styles.previewValue}>
                                            {[
                                                includedReports.material && 'Material',
                                                includedReports.contractor && 'Contractor',
                                                includedReports.equipment && 'Equipment',
                                                includedReports.other && 'Other'
                                            ].filter(Boolean).join(', ') || 'None selected'}
                                        </Text>
                                    </View>
                                    <View style={styles.previewRow}>
                                        <Text style={styles.previewLabel}>Project:</Text>
                                        <Text style={styles.previewValue}>
                                            {selectedProjectId ? 
                                             rawText(projects.find(p => p._id === selectedProjectId)?.name) || 'Selected Project' :
                                             'No project selected'}
                                        </Text>
                                    </View>
                                    {projectSections.length > 1 && (
                                        <View style={styles.previewRow}>
                                            <Text style={styles.previewLabel}>Sections:</Text>
                                            <Text style={styles.previewValue}>
                                                {getSectionSelectionText()}
                                            </Text>
                                        </View>
                                    )}
                                    <View style={styles.previewRow}>
                                        <Text style={styles.previewLabel}>Company:</Text>
                                        <Text style={styles.previewValue}>
                                            {rawText(clientData?.companyName) || userData?.company || 'N/A'}
                                        </Text>
                                    </View>
                                </View>
                            </View>
                        </View>
                    </ScrollView>

                    {/* Footer */}
                    <View style={styles.footer}>
                        <TouchableOpacity
                            style={styles.cancelButton}
                            onPress={onClose}
                            disabled={generating}
                        >
                            <Text style={styles.cancelButtonText}>Cancel</Text>
                        </TouchableOpacity>
                        
                        <TouchableOpacity
                            style={[
                                styles.generateButton, 
                                (generating || !selectedProjectId) && styles.generateButtonDisabled
                            ]}
                            onPress={generateReport}
                            disabled={generating || !selectedProjectId}
                        >
                            {generating ? (
                                <>
                                    <ActivityIndicator size="small" color={Colors.onPrimary} />
                                    <Text style={styles.generateButtonText}>Generating...</Text>
                                </>
                            ) : (
                                <>
                                    <Ionicons name="download" size={20} color={Colors.onPrimary} />
                                    <Text style={styles.generateButtonText}>Generate PDF</Text>
                                </>
                            )}
                        </TouchableOpacity>
                    </View>
                </View>

                {/* Date Pickers */}
                {showStartDatePicker && (
                    <DateTimePicker
                        value={startDate}
                        mode="date"
                        display="default"
                        onChange={handleStartDateChange}
                        maximumDate={endDate}
                    />
                )}

                {showEndDatePicker && (
                    <DateTimePicker
                        value={endDate}
                        mode="date"
                        display="default"
                        onChange={handleEndDateChange}
                        minimumDate={startDate}
                        maximumDate={new Date()}
                    />
                )}

                {reportJob && (
                    <ReportSheet
                        visible
                        phase={reportJob.phase}
                        stage={reportJob.phase === 'working' ? reportJob.stage : 'saving'}
                        categoryLabel="Complete Report"
                        projectName={projects.find(p => p._id === selectedProjectId)?.name || 'Project'}
                        itemSummary={`${formatDate(startDate)} – ${formatDate(endDate)}`}
                        report={reportJob.phase === 'ready' ? reportJob.report : null}
                        errorMessage={reportJob.phase === 'error' ? reportJob.message : null}
                        actionError={reportActionError}
                        onCancel={() => {
                            reportAbortRef.current?.abort();
                            reportAbortRef.current = null;
                            setReportJob(null);
                        }}
                        onClose={() => setReportJob(null)}
                        onView={() => runReportAction(openReport)}
                        onShare={() => runReportAction(shareReport)}
                        onRetry={generateReport}
                    />
                )}
            </View>
        </Modal>
    );
};

const styles = themed(() => (StyleSheet.create({
    modalOverlay: {
        flex: 1,
        backgroundColor: 'rgba(0, 0, 0, 0.5)',
        justifyContent: 'flex-end',
    },
    modalContent: {
        backgroundColor: Colors.surface,
        borderTopLeftRadius: 24,
        borderTopRightRadius: 24,
        maxHeight: '90%',
        paddingBottom: 20,
    },
    header: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'flex-start',
        padding: 20,
        borderBottomWidth: 1,
        borderBottomColor: Colors.borderLight,
    },
    headerLeft: {
        flexDirection: 'row',
        alignItems: 'center',
        flex: 1,
    },
    iconContainer: {
        width: 48,
        height: 48,
        borderRadius: 12,
        backgroundColor: Colors.primaryLight,
        justifyContent: 'center',
        alignItems: 'center',
        marginRight: 12,
    },
    title: {
        fontSize: 19,
        fontWeight: '700',
        color: Colors.textPrimary,
    },
    subtitle: {
        fontSize: 14,
        color: Colors.textSecondary,
        marginTop: 2,
    },
    closeButton: {
        padding: 4,
    },
    content: {
        padding: 20,
    },
    section: {
        marginBottom: 26,
    },
    sectionTitle: {
        fontSize: 16,
        fontWeight: '700',
        color: Colors.textPrimary,
        marginBottom: 4,
    },
    sectionSubtitle: {
        fontSize: 13,
        color: Colors.textSecondary,
        marginBottom: 16,
    },
    dateRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 12,
        marginBottom: 16,
    },
    dateButton: {
        flex: 1,
        backgroundColor: Colors.background,
        borderRadius: 12,
        borderWidth: 1,
        borderColor: Colors.border,
        padding: 12,
    },
    dateButtonContent: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
    },
    dateButtonText: {
        flex: 1,
    },
    dateLabel: {
        fontSize: 12,
        color: Colors.textSecondary,
        fontWeight: '500',
    },
    dateValue: {
        fontSize: 14,
        color: Colors.textPrimary,
        fontWeight: '600',
        marginTop: 2,
    },
    dateSeparator: {
        padding: 4,
    },
    presetsContainer: {
        marginTop: 8,
    },
    presetsTitle: {
        fontSize: 13,
        color: Colors.textSecondary,
        fontWeight: '500',
        marginBottom: 8,
    },
    presetButtons: {
        flexDirection: 'row',
        gap: 8,
    },
    presetButton: {
        backgroundColor: Colors.primaryLight,
        paddingHorizontal: 12,
        paddingVertical: 6,
        borderRadius: 8,
        borderWidth: 1,
        borderColor: Colors.primaryBorder,
    },
    presetButtonText: {
        fontSize: 12,
        color: Colors.primaryText,
        fontWeight: '600',
    },
    filterButtons: {
        gap: 8,
    },
    filterButton: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        backgroundColor: Colors.background,
        borderRadius: 12,
        borderWidth: 1,
        borderColor: Colors.border,
        padding: 12,
    },
    filterButtonActive: {
        backgroundColor: Colors.primaryLight,
        borderColor: Colors.primary,
    },
    filterButtonLeft: {
        flexDirection: 'row',
        alignItems: 'center',
        flex: 1,
    },
    filterButtonIcon: {
        width: 40,
        height: 40,
        borderRadius: 10,
        justifyContent: 'center',
        alignItems: 'center',
        marginRight: 12,
    },
    filterButtonText: {
        flex: 1,
    },
    filterButtonLabel: {
        fontSize: 15,
        fontWeight: '600',
        color: Colors.textPrimary,
    },
    filterButtonLabelActive: {
        color: Colors.primaryText,
    },
    filterButtonDescription: {
        fontSize: 12,
        color: Colors.textSecondary,
        marginTop: 2,
    },
    // Report mode (summary / detailed) buttons
    modeButtons: {
        gap: 10,
    },
    modeButton: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        backgroundColor: Colors.surface,
        borderWidth: 1,
        borderColor: Colors.border,
        borderRadius: 12,
        padding: 16,
    },
    modeButtonActive: {
        borderColor: Colors.primary,
        backgroundColor: Colors.primaryLight,
    },
    // Advanced toggle
    advancedToggle: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        marginTop: 16,
        paddingVertical: 12,
        paddingHorizontal: 16,
        backgroundColor: Colors.background,
        borderRadius: 12,
        borderWidth: 1,
        borderColor: Colors.border,
    },
    advancedToggleLeft: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
    },
    advancedToggleText: {
        fontSize: 14,
        fontWeight: '700',
        color: Colors.textPrimary,
    },
    advancedToggleCount: {
        fontSize: 12,
        color: Colors.textSecondary,
        marginLeft: 4,
    },
    advancedPanel: {
        marginTop: 10,
        gap: 10,
    },
    advancedHint: {
        fontSize: 12,
        color: Colors.textTertiary,
        marginBottom: 2,
    },
    checkRow: {
        flexDirection: 'row',
        alignItems: 'center',
        backgroundColor: Colors.surface,
        borderWidth: 1,
        borderColor: Colors.border,
        borderRadius: 12,
        padding: 12,
        gap: 12,
    },
    checkRowText: {
        flex: 1,
    },
    checkRowLabel: {
        fontSize: 14,
        fontWeight: '600',
        color: Colors.textPrimary,
    },
    checkRowDescription: {
        fontSize: 12,
        color: Colors.textSecondary,
        marginTop: 2,
    },
    checkbox: {
        width: 24,
        height: 24,
        borderRadius: 6,
        borderWidth: 2,
        borderColor: Colors.border,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: Colors.surface,
    },
    checkboxChecked: {
        backgroundColor: Colors.primary,
        borderColor: Colors.primary,
    },
    previewCard: {
        backgroundColor: Colors.background,
        borderRadius: 12,
        borderWidth: 1,
        borderColor: Colors.border,
        padding: 16,
    },
    previewHeader: {
        flexDirection: 'row',
        alignItems: 'center',
        marginBottom: 12,
        gap: 8,
    },
    previewTitle: {
        fontSize: 16,
        fontWeight: '600',
        color: Colors.textPrimary,
    },
    previewDetails: {
        gap: 8,
    },
    previewRow: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'center',
    },
    previewLabel: {
        fontSize: 13,
        color: Colors.textSecondary,
        fontWeight: '500',
    },
    previewValue: {
        fontSize: 13,
        color: Colors.textPrimary,
        fontWeight: '600',
        flex: 1,
        textAlign: 'right',
    },
    footer: {
        flexDirection: 'row',
        paddingHorizontal: 20,
        paddingTop: 16,
        gap: 12,
        borderTopWidth: 1,
        borderTopColor: Colors.borderLight,
    },
    cancelButton: {
        flex: 1,
        paddingVertical: 16,
        borderRadius: 12,
        backgroundColor: Colors.fill,
        alignItems: 'center',
        justifyContent: 'center',
    },
    cancelButtonText: {
        fontSize: 16,
        fontWeight: '600',
        color: Colors.textSecondary,
    },
    generateButton: {
        flex: 2,
        paddingVertical: 16,
        borderRadius: 12,
        backgroundColor: Colors.primary,
        alignItems: 'center',
        justifyContent: 'center',
        flexDirection: 'row',
        gap: 8,
    },
    generateButtonDisabled: {
        backgroundColor: Colors.textTertiary,
    },
    generateButtonText: {
        fontSize: 16,
        fontWeight: '600',
        color: Colors.onPrimary,
    },
    loadingContainer: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 20,
        backgroundColor: Colors.background,
        borderRadius: 12,
        borderWidth: 1,
        borderColor: Colors.border,
    },
    loadingText: {
        marginLeft: 8,
        fontSize: 14,
        color: Colors.textSecondary,
    },
    projectButtons: {
        gap: 8,
    },
    projectButton: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        backgroundColor: Colors.background,
        borderRadius: 12,
        borderWidth: 1,
        borderColor: Colors.border,
        padding: 12,
    },
    projectButtonActive: {
        backgroundColor: Colors.primaryLight,
        borderColor: Colors.primary,
    },
    projectButtonLeft: {
        flexDirection: 'row',
        alignItems: 'center',
        flex: 1,
    },
    projectButtonIcon: {
        width: 40,
        height: 40,
        borderRadius: 10,
        justifyContent: 'center',
        alignItems: 'center',
        marginRight: 12,
    },
    projectButtonText: {
        flex: 1,
    },
    projectButtonLabel: {
        fontSize: 15,
        fontWeight: '600',
        color: Colors.textPrimary,
    },
    projectButtonLabelActive: {
        color: Colors.primaryText,
    },
    projectButtonDescription: {
        fontSize: 12,
        color: Colors.textSecondary,
        marginTop: 2,
    },
    noProjectsContainer: {
        alignItems: 'center',
        padding: 32,
        backgroundColor: Colors.background,
        borderRadius: 12,
        borderWidth: 1,
        borderColor: Colors.border,
    },
    noProjectsText: {
        fontSize: 16,
        fontWeight: '600',
        color: Colors.textSecondary,
        marginTop: 8,
    },
    noProjectsSubtext: {
        fontSize: 13,
        color: Colors.textTertiary,
        textAlign: 'center',
        marginTop: 4,
    },
    sectionHeader: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        alignItems: 'flex-start',
        marginBottom: 12,
    },
    selectAllButton: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
        paddingHorizontal: 12,
        paddingVertical: 6,
        backgroundColor: Colors.primaryLight,
        borderRadius: 8,
        borderWidth: 1,
        borderColor: Colors.primaryBorder,
    },
    selectAllText: {
        fontSize: 13,
        fontWeight: '600',
        color: Colors.primaryText,
    },
    sectionFilterNote: {
        flexDirection: 'row',
        alignItems: 'flex-start',
        gap: 8,
        backgroundColor: Colors.purpleLight,
        paddingHorizontal: 12,
        paddingVertical: 10,
        borderRadius: 8,
        marginBottom: 12,
        borderWidth: 1,
        borderColor: Colors.purpleBorder,
    },
    sectionFilterNoteText: {
        flex: 1,
        fontSize: 12,
        color: Colors.purpleText,
        lineHeight: 16,
    },
    sectionSelectionInfo: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
        backgroundColor: Colors.primaryLight,
        paddingHorizontal: 12,
        paddingVertical: 8,
        borderRadius: 8,
        marginBottom: 12,
    },
    sectionSelectionInfoText: {
        fontSize: 13,
        color: Colors.primaryText,
        fontWeight: '500',
    },
    sectionButtons: {
        gap: 8,
    },
    sectionButton: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        backgroundColor: Colors.background,
        borderRadius: 12,
        borderWidth: 1,
        borderColor: Colors.border,
        padding: 12,
    },
    sectionButtonActive: {
        backgroundColor: Colors.purpleLight,
        borderColor: Colors.primary,
    },
    sectionButtonLeft: {
        flexDirection: 'row',
        alignItems: 'center',
        flex: 1,
    },
    sectionButtonIcon: {
        width: 36,
        height: 36,
        borderRadius: 8,
        justifyContent: 'center',
        alignItems: 'center',
        marginRight: 12,
    },
    sectionButtonText: {
        flex: 1,
    },
    sectionButtonLabel: {
        fontSize: 14,
        fontWeight: '600',
        color: Colors.textPrimary,
    },
    sectionButtonLabelActive: {
        color: Colors.primaryText,
    },
    sectionButtonDescription: {
        fontSize: 11,
        color: Colors.textSecondary,
        marginTop: 2,
    },
})));

export default ReportGenerator;