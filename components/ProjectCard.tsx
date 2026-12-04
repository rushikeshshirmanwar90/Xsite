import { Colors, themed } from '@/constants/theme';
import { Project } from '@/types/project';
import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import React, { useState, useEffect } from 'react';
import { StyleSheet, Text, Pressable, View, Alert, Modal, FlatList } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import apiClient from '@/utils/axiosConfig';
import { toast } from 'sonner-native';
import { PROJECT_STATUS_LABEL, projectStatus } from '@/utils/projectStatus';

// Photo area width : height
const MEDIA_RATIO = 1.128;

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
    const [photoIndex, setPhotoIndex] = useState(0);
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
    const teamLabel = staffCount === 0 ? 'Unassigned' : staffCount === 1 ? (staffNames || '1 person') : `${staffCount} people`;

    return (
        <View style={styles.cardShadowWrap}>
            <Pressable
                style={({ pressed }) => [styles.card, pressed && styles.cardPressed]}
                onPress={handleOpen}
                onLayout={(e) => setCardWidth(e.nativeEvent.layout.width)}
                accessibilityRole="button"
                accessibilityLabel={`${project.name}${project.address ? `, ${project.address}` : ''}, ${statusLabel}, ${compactCurrency(totalExpenses)} spent, ${percentLabel} of budget`}
                accessibilityHint={isBlocked ? 'Shows why this project is blocked' : 'Opens the project'}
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
                            onMomentumScrollEnd={(e) => setPhotoIndex(Math.round(e.nativeEvent.contentOffset.x / cardWidth))}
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
                            <Ionicons name="business" size={132} color="rgba(255,255,255,0.12)" style={styles.placeholderMark} />
                        </LinearGradient>
                    )}

                    {/* Scrim: keeps the overlaid text readable on any photo */}
                    <LinearGradient
                        pointerEvents="none"
                        colors={['rgba(8,12,18,0)', 'rgba(8,12,18,0.55)', 'rgba(8,12,18,0.9)']}
                        locations={[0.3, 0.62, 1]}
                        style={StyleSheet.absoluteFill}
                    />

                    <View style={styles.chipRow} pointerEvents="none">
                        <View style={styles.statusChip}>
                            <View style={[styles.statusDot, { backgroundColor: isBlocked ? Colors.error : status === 'completed' ? Colors.success : status === 'upcoming' ? '#FBBF24' : '#7CC4FF' }]} />
                            <Text style={styles.statusChipText} numberOfLines={1}>{statusLabel}</Text>
                        </View>
                        {projectPinned && userType === 'admin' && (
                            <View style={styles.statusChip} accessibilityLabel="Pinned">
                                <Ionicons name="bookmark" size={12} color="#FFFFFF" />
                            </View>
                        )}
                    </View>

                    <View style={styles.overlay} pointerEvents="none">
                        <View style={styles.overlayTop}>
                            <View style={styles.overlayTitleBlock}>
                                <Text style={styles.overlayTitle} numberOfLines={2}>{project.name}</Text>
                                {!!project.address && (
                                    <View style={styles.overlayMeta}>
                                        <Ionicons name="location-outline" size={13} color="rgba(255,255,255,0.82)" />
                                        <Text style={styles.overlayMetaText} numberOfLines={1}>{project.address}</Text>
                                    </View>
                                )}
                            </View>
                            <View style={styles.amountBlock}>
                                <Text style={styles.amount} numberOfLines={1}>{compactCurrency(totalExpenses)}</Text>
                                <Text style={styles.amountCaption}>spent</Text>
                            </View>
                        </View>

                        <View style={styles.statsRow}>
                            <View style={styles.stat}>
                                <Ionicons name={staffCount > 1 ? 'people-outline' : 'person-outline'} size={14} color="rgba(255,255,255,0.82)" />
                                <Text style={styles.statText} numberOfLines={1}>{teamLabel}</Text>
                            </View>
                            <View style={styles.stat}>
                                <Ionicons name="wallet-outline" size={14} color="rgba(255,255,255,0.82)" />
                                <Text style={styles.statText} numberOfLines={1}>{expectedBudget ? `of ${compactCurrency(expectedBudget)}` : 'No budget'}</Text>
                            </View>
                            <View style={styles.stat}>
                                <Ionicons name="pie-chart-outline" size={14} color="rgba(255,255,255,0.82)" />
                                <Text style={[styles.statText, isOverBudget && styles.statTextAlert]} numberOfLines={1}>{percentLabel} used</Text>
                            </View>
                        </View>

                        <View style={styles.overlayTrack}>
                            <View style={[styles.overlayFill, {
                                width: `${Math.min(Math.max(budgetProgress, budgetProgress > 0 ? 1.5 : 0), 100)}%`,
                                backgroundColor: progressTone.bar,
                            }]} />
                        </View>

                        {photos.length > 1 && (
                            <View style={styles.dots}>
                                {photos.map((_, i) => (
                                    <View key={i} style={[styles.dot, i === photoIndex && styles.dotActive]} />
                                ))}
                            </View>
                        )}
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
                    accessibilityLabel={`More actions for ${project.name}`}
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
                        accessibilityLabel="Close actions"
                    >
                        <Pressable style={[styles.optionsSheet, { paddingBottom: Math.max(insets.bottom, 12) + 8 }]}>
                            <View style={styles.sheetGrabber} />
                            <Text style={styles.sheetTitle} numberOfLines={1}>{project.name}</Text>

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

const styles = themed(() => (StyleSheet.create({
    cardShadowWrap: {
        borderRadius: 24,
        backgroundColor: Colors.surface,
        shadowColor: '#0F172A',
        shadowOffset: { width: 0, height: 6 },
        shadowOpacity: 0.06,
        shadowRadius: 16,
        elevation: 3,
    },
    card: {
        borderRadius: 24,
        overflow: 'hidden',
        backgroundColor: Colors.surface,
    },
    cardPressed: {
        opacity: 0.92,
    },

    // Cover photo: full-bleed across the top of the card, golden-rectangle proportions
    cover: {
        marginTop: -16,
        marginHorizontal: -16,
        marginBottom: 16,
        aspectRatio: 1.618,
        maxHeight: 220,
        backgroundColor: Colors.fill,
    },
    photoCount: {
        position: 'absolute',
        left: 12,
        bottom: 12,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 4,
        paddingHorizontal: 8,
        paddingVertical: 4,
        borderRadius: 999,
        backgroundColor: 'rgba(15, 23, 42, 0.6)',
    },
    photoCountText: {
        color: Colors.onPrimary,
        fontSize: 12,
        fontWeight: '600',
    },

    // Header
    headerRow: {
        flexDirection: 'row',
        alignItems: 'flex-start',
        gap: 12,
    },
    titleBlock: {
        flex: 1,
        gap: 4,
    },
    titleLine: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
    },
    title: {
        fontSize: 19,
        lineHeight: 23,
        fontWeight: '700',
        color: Colors.textPrimary,
        letterSpacing: -0.35,
        flexShrink: 1,
    },
    pinIcon: {
        marginTop: 1,
    },
    headerRight: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 2,
        marginRight: -10,
        marginTop: -2,
    },
    statusPill: {
        flexDirection: 'row',
        alignItems: 'center',
        borderRadius: 999,
        paddingHorizontal: 10,
        paddingVertical: 5,
        gap: 6,
    },
    statusDot: {
        width: 6,
        height: 6,
        borderRadius: 3,
    },
    statusPillText: {
        fontSize: 12,
        fontWeight: '600',
    },
    optionsButtonSpacer: {
        width: 36,
        height: 36,
    },
    optionsButton: {
        // Overlays optionsButtonSpacer: card border (1) + paddingTop (18) + headerRight offset (-2)
        position: 'absolute',
        top: 17,
        right: 9,
        width: 36,
        height: 36,
        borderRadius: 18,
        alignItems: 'center',
        justifyContent: 'center',
    },
    // Over a cover photo the button floats on the image instead of beside the title
    optionsButtonOnPhoto: {
        top: 10,
        right: 10,
        backgroundColor: 'rgba(15, 23, 42, 0.45)',
    },
    optionsButtonOnPhotoPressed: {
        backgroundColor: 'rgba(15, 23, 42, 0.65)',
    },
    optionsButtonPressed: {
        backgroundColor: Colors.fill,
    },

    // Meta rows (address, people, client)
    metaLine: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
    },
    metaText: {
        flexShrink: 1,
        fontSize: 14,
        color: Colors.textSecondary,
        fontWeight: '500',
    },
    peopleBlock: {
        marginTop: 16,
        gap: 6,
    },
    peopleText: {
        flexShrink: 1,
        fontSize: 14,
        color: Colors.textPrimary,
        fontWeight: '600',
    },
    peopleCaption: {
        color: Colors.textSecondary,
        fontWeight: '500',
    },

    // Budget
    budget: {
        marginTop: 16,
        paddingTop: 16,
        borderTopWidth: StyleSheet.hairlineWidth,
        borderTopColor: Colors.border,
    },
    budgetTopRow: {
        flexDirection: 'row',
        alignItems: 'baseline',
        justifyContent: 'space-between',
        gap: 12,
        marginBottom: 10,
    },
    budgetSpent: {
        flexShrink: 1,
        fontSize: 22,
        fontWeight: '700',
        color: Colors.textPrimary,
        letterSpacing: -0.5,
        fontVariant: ['tabular-nums'],
    },
    budgetSpentLabel: {
        fontSize: 14,
        fontWeight: '500',
        letterSpacing: 0,
        color: Colors.textSecondary,
    },
    budgetPercent: {
        fontSize: 14,
        fontWeight: '700',
        fontVariant: ['tabular-nums'],
    },
    progressTrack: {
        height: 6,
        backgroundColor: Colors.fill,
        borderRadius: 3,
        overflow: 'hidden',
    },
    progressFill: {
        height: '100%',
        borderRadius: 3,
    },
    budgetBottomRow: {
        flexDirection: 'row',
        justifyContent: 'space-between',
        gap: 12,
        marginTop: 8,
    },
    budgetCaption: {
        flexShrink: 1,
        fontSize: 13,
        color: Colors.textSecondary,
        fontWeight: '500',
        fontVariant: ['tabular-nums'],
    },
    budgetRemaining: {
        color: Colors.textPrimary,
        fontWeight: '600',
    },

    // Footer
    footer: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: 8,
        minHeight: 52,
        marginTop: 16,
        borderTopWidth: StyleSheet.hairlineWidth,
        borderTopColor: Colors.border,
    },
    footerText: {
        flex: 1,
        fontSize: 15,
        fontWeight: '600',
        color: Colors.primaryText,
    },

    // Block reason styles
    blockReasonContainer: {
        flexDirection: 'row',
        alignItems: 'flex-start',
        margin: 12,
        padding: 12,
        backgroundColor: Colors.errorLight,
        borderRadius: 12,
        gap: 8,
    },
    blockReasonText: {
        flex: 1,
        fontSize: 13,
        color: Colors.errorText,
        lineHeight: 18,
        fontWeight: '500',
    },

    // Options sheet
    optionsOverlay: {
        flex: 1,
        backgroundColor: 'rgba(15, 23, 42, 0.45)',
        justifyContent: 'flex-end',
    },
    optionsSheet: {
        backgroundColor: Colors.background,
        borderTopLeftRadius: 24,
        borderTopRightRadius: 24,
        paddingHorizontal: 16,
        paddingTop: 8,
    },
    sheetGrabber: {
        alignSelf: 'center',
        width: 36,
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
        marginBottom: 12,
    },
    sheetGroup: {
        backgroundColor: Colors.surface,
        borderRadius: 16,
        overflow: 'hidden',
    },
    optionItem: {
        flexDirection: 'row',
        alignItems: 'center',
        minHeight: 54,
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
        marginLeft: 50,
    },
    optionText: {
        fontSize: 16,
        fontWeight: '500',
        color: Colors.textPrimary,
    },
    cancelButton: {
        marginTop: 10,
        minHeight: 54,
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

    // ── Photo card ───────────────────────────────────────────────────────────
    // Full-bleed photo with the details over a scrim
    media: {
        aspectRatio: MEDIA_RATIO,
        backgroundColor: Colors.fill,
    },
    placeholderMark: {
        position: 'absolute',
        right: -18,
        top: 12,
    },
    chipRow: {
        position: 'absolute',
        top: 14,
        left: 14,
        right: 64,
        flexDirection: 'row',
        gap: 6,
    },
    statusChip: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
        height: 28,
        paddingHorizontal: 10,
        borderRadius: 14,
        backgroundColor: 'rgba(15, 23, 42, 0.55)',
        borderWidth: StyleSheet.hairlineWidth,
        borderColor: 'rgba(255, 255, 255, 0.18)',
    },
    statusChipText: {
        color: '#FFFFFF',
        fontSize: 12,
        fontWeight: '600',
    },
    overlay: {
        position: 'absolute',
        left: 0,
        right: 0,
        bottom: 0,
        paddingHorizontal: 16,
        paddingBottom: 14,
        gap: 10,
    },
    overlayTop: {
        flexDirection: 'row',
        alignItems: 'flex-end',
        gap: 12,
    },
    overlayTitleBlock: {
        flex: 1,
        gap: 4,
    },
    overlayTitle: {
        color: '#FFFFFF',
        fontSize: 19,
        lineHeight: 24,
        fontWeight: '700',
        letterSpacing: -0.2,
    },
    overlayMeta: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 4,
    },
    overlayMetaText: {
        flex: 1,
        color: 'rgba(255, 255, 255, 0.82)',
        fontSize: 13,
    },
    amountBlock: {
        alignItems: 'flex-end',
    },
    amount: {
        color: '#FFFFFF',
        fontSize: 19,
        lineHeight: 24,
        fontWeight: '700',
        fontVariant: ['tabular-nums'],
    },
    amountCaption: {
        color: 'rgba(255, 255, 255, 0.75)',
        fontSize: 12,
    },
    statsRow: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: 10,
    },
    stat: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 5,
        flexShrink: 1,
    },
    statText: {
        color: 'rgba(255, 255, 255, 0.92)',
        fontSize: 12,
        fontWeight: '500',
        flexShrink: 1,
    },
    statTextAlert: {
        color: '#FFB4AE',
        fontWeight: '700',
    },
    overlayTrack: {
        height: 4,
        borderRadius: 2,
        backgroundColor: 'rgba(255, 255, 255, 0.22)',
        overflow: 'hidden',
    },
    overlayFill: {
        height: '100%',
        borderRadius: 2,
    },
    dots: {
        flexDirection: 'row',
        justifyContent: 'center',
        gap: 5,
    },
    dot: {
        width: 5,
        height: 5,
        borderRadius: 3,
        backgroundColor: 'rgba(255, 255, 255, 0.45)',
    },
    dotActive: {
        width: 14,
        backgroundColor: '#FFFFFF',
    },
    // White bubble over the photo, like the reference's favourite button
    optionsBubble: {
        position: 'absolute',
        top: 12,
        right: 12,
        width: 38,
        height: 38,
        borderRadius: 19,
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
})));
