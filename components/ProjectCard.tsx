import { Colors, themed } from '@/constants/theme';
import { Project } from '@/types/project';
import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import React, { useState, useEffect } from 'react';
import { Alert, rawText, Text, toast, tr } from '@/i18n/native';
import { StyleSheet, Pressable, View, Modal, FlatList } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import apiClient from '@/utils/axiosConfig';
import { PROJECT_STATUS_LABEL, projectStatus } from '@/utils/projectStatus';

// Photo area width : height
const MEDIA_RATIO = 2.618; // φ²: photo is the smaller golden part of the card, details the larger

interface ProjectCardProps {
    project: Project;
    onViewDetails: (project: Project) => void;
    userType?: string; // Add userType prop to determine if user is admin or staff
    onPinToggle?: (projectId: string, isPinned: boolean) => void; // Add pin toggle callback
    onFeaturedToggle?: (projectId: string, isFeatured: boolean) => void; // Add featured toggle callback
    featured?: boolean; // Initial featured state, toggleable from the options menu
    onStatusChange?: (projectId: string, patch: { isCompleted: boolean; projectType?: string }) => void; // after complete / reopen
}

const ProjectCard: React.FC<ProjectCardProps> = ({ project, onViewDetails, userType = 'admin', onPinToggle, onFeaturedToggle, featured = false, onStatusChange }) => {
    // Seed from the list's already-loaded status so the pill doesn't flash "In progress" first
    const [projectCompleted, setProjectCompleted] = useState(Boolean(project.isCompleted));
    // ongoing / upcoming / completed as set in the owner portal
    const [projectType, setProjectType] = useState(project.projectType);
    const [isUpdatingCompletion, setIsUpdatingCompletion] = useState(false);
    const [showOptionsMenu, setShowOptionsMenu] = useState(false);
    const [projectPinned, setProjectPinned] = useState(project.isPinned || false);
    const [isUpdatingPin, setIsUpdatingPin] = useState(false);
    const [cardWidth, setCardWidth] = useState(0);
    const insets = useSafeAreaInsets();

    const formatCurrency = (amount: number): string => {
        return new Intl.NumberFormat('en-IN', {
            style: 'currency',
            currency: 'INR',
            minimumFractionDigits: 0,
            maximumFractionDigits: 0,
        }).format(amount);
    };

    // Use the spent attribute from project for total expenses
    const totalExpenses = project?.spent || 0;
    const expectedBudget = project?.budget || 0;
    const budgetProgress = expectedBudget > 0 ? (totalExpenses / expectedBudget) * 100 : 0;

    // Helper function to validate MongoDB ObjectId
    const isValidMongoId = (id: string) => {
        return /^[0-9a-fA-F]{24}$/.test(id);
    };
    
    // Load project completion status on mount
    const loadProjectCompletionStatus = async () => {
        if (!project._id || !isValidMongoId(project._id)) {
            return;
        }
        
        try {
            const response = await apiClient.get(`/api/completion?updateType=project&id=${project._id}`);
            const responseData = response.data as any;
            if (responseData.success && responseData.data) {
                const isCompleted = Boolean(responseData.data.isCompleted);
                setProjectCompleted(isCompleted);
                if (typeof responseData.data.projectType === 'string') setProjectType(responseData.data.projectType);
            }
        } catch (error) {
            console.warn('Could not load project completion status:', error);
        }
    };

    useEffect(() => {
        loadProjectCompletionStatus();
    }, [project._id]);

    useEffect(() => {
        setProjectCompleted(Boolean(project.isCompleted));
        setProjectType(project.projectType);
    }, [project.isCompleted, project.projectType]);

    // Function to toggle project completion
    const toggleProjectCompletion = async () => {
        if (isUpdatingCompletion) return;
        
        setIsUpdatingCompletion(true);
        try {
            console.log('🎯 Toggling project completion...');
            console.log('Project ID:', project._id);
            console.log('Current status:', projectCompleted);
            
            const response = await apiClient.patch(`/api/completion`, {
                updateType: 'project',
                id: project._id,
                isCompleted: !projectCompleted
            });
            
            const responseData = response.data as any;
            if (responseData.success) {
                const newCompletionStatus = responseData.data?.isCompleted;
                if (typeof newCompletionStatus === 'boolean') {
                    // Mirrors the server: completing sets the status to completed,
                    // reopening a completed project puts it back to ongoing
                    const nextType = newCompletionStatus ? 'completed' : projectType === 'completed' ? 'ongoing' : projectType;
                    setProjectCompleted(newCompletionStatus);
                    setProjectType(nextType);
                    if (project._id) onStatusChange?.(project._id, { isCompleted: newCompletionStatus, projectType: nextType });
                    toast.success(responseData.message || `Project ${newCompletionStatus ? 'completed' : 'reopened'} successfully`);
                } else {
                    // Fallback to toggle logic if API doesn't return the new status
                    setProjectCompleted(!projectCompleted);
                    if (project._id) onStatusChange?.(project._id, { isCompleted: !projectCompleted });
                    toast.success(responseData.message || `Project completion updated successfully`);
                }
            } else {
                console.error('❌ Failed to update project completion:', responseData.message);
                toast.error(responseData.message || 'Failed to update project completion');
            }
        } catch (error: any) {
            console.error('❌ Error updating project completion:', error);
            const errorMessage = error?.response?.data?.message || error?.message || 'Unknown error';
            
            if (error?.code === 'ECONNABORTED' || error?.message?.includes('timeout')) {
                toast.error('Request timeout. Please check your connection and try again.');
            } else if (error?.response?.status === 404) {
                toast.error('Completion feature not available for this project.');
            } else {
                toast.error(`Failed to update project completion: ${errorMessage}`);
            }
        } finally {
            setIsUpdatingCompletion(false);
            setShowOptionsMenu(false);
        }
    };

    // Function to toggle project pin status
    const toggleProjectPin = async () => {
        if (isUpdatingPin || !project._id) return;
        
        setIsUpdatingPin(true);
        try {
            console.log('📌 Toggling project pin status...');
            console.log('Project ID:', project._id);
            console.log('Current pin status:', projectPinned);
            
            const newPinStatus = !projectPinned;
            setProjectPinned(newPinStatus);
            
            // Call the parent callback to update the project list
            if (onPinToggle) {
                onPinToggle(project._id, newPinStatus);
            }
            
            toast.success(`Project ${newPinStatus ? 'pinned' : 'unpinned'} successfully`);
            
        } catch (error: any) {
            console.error('❌ Error updating project pin status:', error);
            // Revert the pin status on error
            setProjectPinned(projectPinned);
            toast.error('Failed to update project pin status');
        } finally {
            setIsUpdatingPin(false);
            setShowOptionsMenu(false);
        }
    };

    const isBlocked = project.isAccessible === false;
    const status = projectStatus({ isCompleted: projectCompleted, projectType });
    const statusLabel = isBlocked ? 'Blocked' : PROJECT_STATUS_LABEL[status];
    const statusTone = isBlocked
        ? { bg: Colors.errorLight, fg: Colors.errorText }
        : projectCompleted
            ? { bg: Colors.successLight, fg: Colors.successText }
            : { bg: Colors.primaryLight, fg: Colors.primaryText };

    // Bar fill can use the bright tone; the percentage text needs the darker one for contrast
    const progressTone = budgetProgress > 90
        ? { bar: Colors.error, text: Colors.errorText }
        : budgetProgress > 70
            ? { bar: Colors.warning, text: Colors.warningText }
            : { bar: Colors.success, text: Colors.successText };
    const isOverBudget = totalExpenses > expectedBudget;
    const percentLabel = `${Math.min(budgetProgress, 999).toFixed(1)}%`;

    const isStaffArray = Array.isArray(project.assignedStaff);
    const staffNames = isStaffArray
        ? project.assignedStaff.map((staff) =>
            typeof staff === 'string'
                ? staff
                : staff.fullName // adjust property as needed
        ).join(', ')
        : (project.assignedStaff as unknown as string);
    const staffCount = isStaffArray ? project.assignedStaff.length : (project.assignedStaff ? 1 : 0);
    const managerCaption = staffCount > 1 ? 'Team' : staffCount === 1 ? 'Project manager' : '';

    // Photos uploaded from the owner portal; the first one is the cover
    const photos = (project.images ?? []).filter(Boolean);
    const coverImage = photos[0];

    const handleOpen = () => {
        if (isBlocked) {
            Alert.alert(
                "Project Blocked",
                project.blockReason || "This project's client license has expired. Please contact the client to renew their subscription.",
                [{ text: "OK" }]
            );
        } else {
            onViewDetails(project);
        }
    };

    const compactCurrency = (amount: number): string => {
        const v = Math.abs(amount);
        if (v >= 1e7) return `₹${Number((amount / 1e7).toFixed(2))} Cr`;
        if (v >= 1e5) return `₹${Number((amount / 1e5).toFixed(2))} L`;
        return formatCurrency(amount);
    };
    const teamLabel = staffCount === 0 ? 'Unassigned' : staffCount === 1 ? (staffNames || '1 member') : `${staffCount} Members`;

    // Status pill over the photo: its own colour and mark per status
    const pillTone = isBlocked
        ? { bg: 'rgba(180, 39, 29, 0.92)', icon: 'lock-closed' as const, dot: null }
        : status === 'completed'
            ? { bg: 'rgba(36, 87, 138, 0.92)', icon: 'checkmark-circle' as const, dot: null }
            : status === 'upcoming'
                ? { bg: 'rgba(194, 126, 5, 0.94)', icon: 'time-outline' as const, dot: null }
                : { bg: 'rgba(6, 95, 70, 0.92)', icon: null, dot: '#4ADE80' };

    // Chip beside the name: what matters for this status
    const daysToStart = (() => {
        if (!project.startDate) return null;
        const start = new Date(project.startDate);
        if (isNaN(start.getTime())) return null;
        const today = new Date();
        today.setHours(0, 0, 0, 0);
        start.setHours(0, 0, 0, 0);
        return Math.round((start.getTime() - today.getTime()) / 86400000);
    })();
    const infoChip = isBlocked
        ? { icon: 'lock-closed-outline' as const, text: 'Blocked', tone: { bg: Colors.errorLight, fg: Colors.errorText } }
        : status === 'upcoming'
            ? {
                icon: 'calendar-outline' as const,
                text: daysToStart == null ? 'Not started'
                    : daysToStart > 1 ? `Starts in ${daysToStart} days`
                    : daysToStart === 1 ? 'Starts tomorrow'
                    : daysToStart === 0 ? 'Starts today'
                    : 'Start overdue',
                tone: { bg: Colors.warningLight, fg: Colors.warningText },
            }
            : status === 'completed'
                ? { icon: 'checkmark-done-outline' as const, text: 'Completed', tone: { bg: Colors.successLight, fg: Colors.successText } }
                : {
                    icon: 'pie-chart-outline' as const,
                    text: `${Math.min(Math.round(budgetProgress), 999)}% Used`,
                    tone: isOverBudget && expectedBudget > 0
                        ? { bg: Colors.errorLight, fg: Colors.errorText }
                        : { bg: Colors.fill, fg: Colors.textPrimary },
                };

    return (
        <View style={styles.cardShadowWrap}>
            <Pressable
                style={({ pressed }) => [styles.card, pressed && styles.cardPressed]}
                onPress={handleOpen}
                onLayout={(e) => setCardWidth(e.nativeEvent.layout.width)}
                accessibilityRole="button"
                accessibilityLabel={tr(`${project.name}${project.address ? `, ${project.address}` : ''}, ${statusLabel}, ${compactCurrency(totalExpenses)} spent, ${percentLabel} of budget`)}
                accessibilityHint={tr(isBlocked ? 'Shows why this project is blocked' : 'Opens the project')}
            >
                <View style={styles.media}>
                    {photos.length > 0 && cardWidth > 0 ? (
                        <FlatList
                            style={StyleSheet.absoluteFill}
                            data={photos}
                            horizontal
                            pagingEnabled
                            scrollEnabled={photos.length > 1}
                            showsHorizontalScrollIndicator={false}
                            keyExtractor={(uri, i) => `${uri}-${i}`}
                            renderItem={({ item }) => (
                                <Image
                                    source={{ uri: item }}
                                    style={{ width: cardWidth, height: cardWidth / MEDIA_RATIO }}
                                    contentFit="cover"
                                    transition={200}
                                    cachePolicy="memory-disk"
                                    recyclingKey={item}
                                    accessibilityIgnoresInvertColors
                                    accessible={false}
                                />
                            )}
                        />
                    ) : (
                        // No photos yet: a branded backdrop so every card reads the same way
                        <LinearGradient colors={[Colors.primary, Colors.primaryDark]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill}>
                            <Ionicons name="business" size={89} color="rgba(255,255,255,0.12)" style={styles.placeholderMark} />
                        </LinearGradient>
                    )}

                    {/* Status pill: a plain photo with just the status on it */}
                    <View style={styles.chipRow} pointerEvents="none">
                        <View style={[styles.statusChip, { backgroundColor: pillTone.bg }]}>
                            {pillTone.dot ? (
                                <View style={[styles.statusDot, { backgroundColor: pillTone.dot }]} />
                            ) : pillTone.icon ? (
                                <Ionicons name={pillTone.icon} size={13} color="#FFFFFF" />
                            ) : null}
                            <Text style={styles.statusChipText} numberOfLines={1}>{statusLabel}</Text>
                        </View>
                        {projectPinned && userType === 'admin' && (
                            <View style={[styles.statusChip, styles.pinChip]} accessibilityLabel={tr("Pinned")}>
                                <Ionicons name="bookmark" size={12} color="#FFFFFF" />
                            </View>
                        )}
                    </View>

                </View>

                {/* Details on the white surface: easier to read in sunlight than text over a photo */}
                <View style={styles.body}>
                    <View style={styles.titleRow}>
                        <View style={styles.titleBlock}>
                            <Text style={styles.title} numberOfLines={2}>{rawText(project.name)}</Text>
                            {!!project.address && (
                                <View style={styles.metaLine}>
                                    <Ionicons name="location-outline" size={16} color={Colors.textSecondary} />
                                    <Text style={styles.metaText} numberOfLines={1}>{rawText(project.address)}</Text>
                                </View>
                            )}
                        </View>
                        <View style={[styles.infoChip, { backgroundColor: infoChip.tone.bg }]}>
                            <Ionicons name={infoChip.icon} size={14} color={infoChip.tone.fg} />
                            <Text style={[styles.infoChipText, { color: infoChip.tone.fg }]} numberOfLines={1}>{infoChip.text}</Text>
                        </View>
                    </View>

                    <View style={styles.stats}>
                        <View style={styles.statCol}>
                            <Text style={styles.statLabel}>Spent</Text>
                            <Text style={styles.statValue} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>
                                {formatCurrency(totalExpenses)}
                            </Text>
                        </View>
                        <View style={styles.statDivider} />
                        <View style={styles.statCol}>
                            <Text style={styles.statLabel}>Budget</Text>
                            <Text style={styles.statValue} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>
                                {expectedBudget ? formatCurrency(expectedBudget) : '—'}
                            </Text>
                        </View>
                        <View style={styles.statDivider} />
                        <View style={styles.statCol}>
                            <Text style={styles.statLabel}>Utilization</Text>
                            <Text style={[styles.statValue, { color: budgetProgress > 70 ? progressTone.text : Colors.textPrimary }]} numberOfLines={1}>
                                {expectedBudget ? percentLabel : '—'}
                            </Text>
                        </View>
                    </View>

                    <View style={styles.progressTrack}>
                        <View style={[styles.progressFill, {
                            width: `${Math.min(Math.max(budgetProgress, budgetProgress > 0 ? 1.5 : 0), 100)}%`,
                            backgroundColor: progressTone.bar,
                        }]} />
                    </View>

                    <View style={styles.footer}>
                        <View style={styles.footerPerson}>
                            <Ionicons name={staffCount > 1 ? 'people-outline' : 'person-outline'} size={18} color={Colors.textSecondary} />
                            <Text style={styles.footerText} numberOfLines={1}>{teamLabel}</Text>
                        </View>
                        <View style={styles.viewDetails}>
                            <Text style={styles.viewDetailsText}>View Details</Text>
                            <Ionicons name="arrow-forward" size={16} color={Colors.textPrimary} />
                        </View>
                    </View>
                </View>

                {/* Blocked projects explain why, on the card surface below the photo */}
                {isBlocked && (
                    <View style={styles.blockReasonContainer}>
                        <Ionicons name="lock-closed" size={16} color={Colors.errorText} />
                        <Text style={styles.blockReasonText}>{project.blockReason || 'Project blocked'}</Text>
                    </View>
                )}
            </Pressable>

            {userType === 'admin' && (
                <Pressable
                    style={({ pressed }) => [styles.optionsBubble, pressed && styles.optionsBubblePressed]}
                    onPress={() => setShowOptionsMenu(true)}
                    hitSlop={6}
                    accessibilityRole="button"
                    accessibilityLabel={tr(`More actions for ${project.name}`)}
                >
                    <Ionicons name="ellipsis-horizontal" size={18} color="#14202E" />
                </Pressable>
            )}

            {/* Options sheet - Only for admin users */}
            {userType === 'admin' && (
                <Modal
                    visible={showOptionsMenu}
                    transparent={true}
                    animationType="fade"
                    statusBarTranslucent
                    onRequestClose={() => setShowOptionsMenu(false)}
                >
                    <Pressable
                        style={styles.optionsOverlay}
                        onPress={() => setShowOptionsMenu(false)}
                        accessibilityLabel={tr("Close actions")}
                    >
                        <Pressable style={[styles.optionsSheet, { paddingBottom: Math.max(insets.bottom, 12) + 8 }]}>
                            <View style={styles.sheetGrabber} />
                            <Text style={styles.sheetTitle} numberOfLines={1}>{rawText(project.name)}</Text>

                            <View style={styles.sheetGroup}>
                                <Pressable
                                    style={({ pressed }) => [styles.optionItem, pressed && styles.optionItemPressed, isUpdatingPin && styles.optionItemDisabled]}
                                    onPress={toggleProjectPin}
                                    disabled={isUpdatingPin}
                                    accessibilityRole="button"
                                >
                                    <Ionicons
                                        name={projectPinned ? "bookmark" : "bookmark-outline"}
                                        size={20}
                                        color={Colors.primaryText}
                                    />
                                    <Text style={styles.optionText}>
                                        {isUpdatingPin ? 'Updating...' : (projectPinned ? 'Unpin Project' : 'Pin Project')}
                                    </Text>
                                </Pressable>
                                <View style={styles.optionDivider} />
                                <Pressable
                                    style={({ pressed }) => [styles.optionItem, pressed && styles.optionItemPressed, isUpdatingCompletion && styles.optionItemDisabled]}
                                    onPress={toggleProjectCompletion}
                                    disabled={isUpdatingCompletion}
                                    accessibilityRole="button"
                                >
                                    <Ionicons
                                        name={projectCompleted ? "arrow-undo-outline" : "checkmark-circle-outline"}
                                        size={20}
                                        color={projectCompleted ? Colors.textSecondary : Colors.successText}
                                    />
                                    <Text style={styles.optionText}>
                                        {isUpdatingCompletion ? 'Updating...' : (projectCompleted ? 'Mark as Incomplete' : 'Mark as Complete')}
                                    </Text>
                                </Pressable>
                            </View>

                            <Pressable
                                style={({ pressed }) => [styles.cancelButton, pressed && styles.optionItemPressed]}
                                onPress={() => setShowOptionsMenu(false)}
                                accessibilityRole="button"
                            >
                                <Text style={styles.cancelText}>Cancel</Text>
                            </Pressable>
                        </Pressable>
                    </Pressable>
                </Modal>
            )}
        </View>
    );
};
export default ProjectCard;

// Golden-ratio scale (φ ≈ 1.618): spacing 6 · 10 · 16 · 26, radii 10 · 13 · 21,
// type 13 · 17 · 22 (theme tokens), photo : details ≈ 1 : φ.
const styles = themed(() => (StyleSheet.create({
    cardShadowWrap: {
        borderRadius: 21,
        backgroundColor: Colors.surface,
        shadowColor: '#0F172A',
        shadowOffset: { width: 0, height: 6 },
        shadowOpacity: 0.06,
        shadowRadius: 16,
        elevation: 3,
    },
    card: {
        borderRadius: 21,
        overflow: 'hidden',
        backgroundColor: Colors.surface,
    },
    cardPressed: {
        opacity: 0.92,
    },

    // ── Photo ───────────────────────────────────────────────────────────────
    media: {
        aspectRatio: MEDIA_RATIO,
        backgroundColor: Colors.fill,
    },
    placeholderMark: {
        position: 'absolute',
        right: -10,
        top: 10,
    },
    chipRow: {
        position: 'absolute',
        top: 13,
        left: 13,
        right: 68,
        flexDirection: 'row',
        gap: 6,
    },
    statusChip: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
        height: 29,
        paddingHorizontal: 13,
        borderRadius: 15,
    },
    pinChip: {
        paddingHorizontal: 10,
        backgroundColor: 'rgba(15, 23, 42, 0.6)',
    },
    statusDot: {
        width: 8,
        height: 8,
        borderRadius: 4,
    },
    statusChipText: {
        color: '#FFFFFF',
        fontSize: 13,
        fontWeight: '700',
    },
    // White bubble over the photo
    optionsBubble: {
        position: 'absolute',
        top: 10,
        right: 10,
        width: 42,
        height: 42,
        borderRadius: 21,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: '#FFFFFF',
        shadowColor: '#000000',
        shadowOffset: { width: 0, height: 2 },
        shadowOpacity: 0.18,
        shadowRadius: 6,
        elevation: 4,
    },
    optionsBubblePressed: {
        backgroundColor: '#E9EEF4',
    },

    // ── Details ─────────────────────────────────────────────────────────────
    body: {
        paddingHorizontal: 16,
        paddingTop: 16,
        paddingBottom: 6,
    },
    titleRow: {
        flexDirection: 'row',
        alignItems: 'flex-start',
        gap: 10,
    },
    titleBlock: {
        flex: 1,
        gap: 6,
    },
    title: {
        fontSize: 22,
        lineHeight: 28,
        fontWeight: '700',
        color: Colors.textPrimary,
        letterSpacing: -0.3,
    },
    metaLine: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
    },
    metaText: {
        flexShrink: 1,
        fontSize: 15,
        color: Colors.textSecondary,
        fontWeight: '500',
    },
    infoChip: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
        height: 32,
        paddingHorizontal: 13,
        borderRadius: 16,
        maxWidth: '48%',
        marginTop: -2,
    },
    infoChipText: {
        fontSize: 13,
        fontWeight: '600',
        flexShrink: 1,
    },

    stats: {
        flexDirection: 'row',
        alignItems: 'stretch',
        marginTop: 16,
        paddingTop: 16,
        borderTopWidth: StyleSheet.hairlineWidth,
        borderTopColor: Colors.border,
    },
    statCol: {
        flex: 1,
        gap: 3,
        paddingRight: 6,
    },
    statDivider: {
        width: StyleSheet.hairlineWidth,
        backgroundColor: Colors.border,
        marginRight: 16,
    },
    statLabel: {
        fontSize: 13,
        fontWeight: '500',
        color: Colors.textSecondary,
    },
    statValue: {
        fontSize: 17,
        lineHeight: 22,
        fontWeight: '700',
        color: Colors.textPrimary,
        fontVariant: ['tabular-nums'],
        letterSpacing: -0.2,
    },
    progressTrack: {
        height: 6,
        marginTop: 16,
        backgroundColor: Colors.fill,
        borderRadius: 3,
        overflow: 'hidden',
    },
    progressFill: {
        height: '100%',
        borderRadius: 3,
    },

    footer: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: 10,
        minHeight: 42,
        marginTop: 10,
    },
    footerPerson: {
        flex: 1,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
    },
    footerText: {
        flexShrink: 1,
        fontSize: 15,
        fontWeight: '500',
        color: Colors.textPrimary,
    },
    viewDetails: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
    },
    viewDetailsText: {
        fontSize: 15,
        fontWeight: '700',
        color: Colors.textPrimary,
    },

    // Block reason
    blockReasonContainer: {
        flexDirection: 'row',
        alignItems: 'flex-start',
        marginHorizontal: 16,
        marginBottom: 16,
        padding: 10,
        backgroundColor: Colors.errorLight,
        borderRadius: 13,
        gap: 6,
    },
    blockReasonText: {
        flex: 1,
        fontSize: 13,
        color: Colors.errorText,
        lineHeight: 18,
        fontWeight: '500',
    },

    // ── Options sheet ───────────────────────────────────────────────────────
    optionsOverlay: {
        flex: 1,
        backgroundColor: 'rgba(15, 23, 42, 0.45)',
        justifyContent: 'flex-end',
    },
    optionsSheet: {
        backgroundColor: Colors.background,
        borderTopLeftRadius: 26,
        borderTopRightRadius: 26,
        paddingHorizontal: 16,
        paddingTop: 10,
    },
    sheetGrabber: {
        alignSelf: 'center',
        width: 34,
        height: 5,
        borderRadius: 3,
        backgroundColor: Colors.fillStrong,
        marginBottom: 16,
    },
    sheetTitle: {
        fontSize: 13,
        fontWeight: '600',
        color: Colors.textSecondary,
        textAlign: 'center',
        marginBottom: 10,
    },
    sheetGroup: {
        backgroundColor: Colors.surface,
        borderRadius: 16,
        overflow: 'hidden',
    },
    optionItem: {
        flexDirection: 'row',
        alignItems: 'center',
        minHeight: 55,
        paddingHorizontal: 16,
        gap: 16,
    },
    optionItemPressed: {
        backgroundColor: Colors.fill,
    },
    optionItemDisabled: {
        opacity: 0.5,
    },
    optionDivider: {
        height: StyleSheet.hairlineWidth,
        backgroundColor: Colors.border,
        marginLeft: 52,
    },
    optionText: {
        fontSize: 16,
        fontWeight: '500',
        color: Colors.textPrimary,
    },
    cancelButton: {
        marginTop: 10,
        minHeight: 55,
        borderRadius: 16,
        backgroundColor: Colors.surface,
        alignItems: 'center',
        justifyContent: 'center',
    },
    cancelText: {
        fontSize: 16,
        fontWeight: '600',
        color: Colors.primaryText,
    },
})));
