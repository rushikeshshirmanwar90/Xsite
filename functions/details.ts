import { domain } from "@/lib/domain";
import { Section } from "@/types/details";
import apiClient from "@/utils/axiosConfig";
import { getClientId } from "@/functions/clientId";
import { sortSlabs } from "@/utils/workProgress";
// Remove direct service import - we'll use callback pattern
// import SimpleNotificationService from '@/services/SimpleNotificationService';
import AsyncStorage from '@react-native-async-storage/async-storage';

interface SectionResponse {
    success: boolean;
    message: string;
    data: Section[];
}

export const getSection = async (sectionId: string): Promise<Section[]> => {
    try {
        console.log('🔍 Fetching mini-sections for parent sectionId:', sectionId);
        const res = await apiClient.get<SectionResponse>(`/api/mini-section?sectionId=${sectionId}`);
        console.log('✅ Mini-sections fetched successfully:', res.data.data?.length || 0, 'sections');
        // The API returns { success, message, data }
        // We need to return the data array
        return res.data.data || [];
    } catch (error) {
        console.error('❌ Error fetching mini-sections:', error);
        return [];
    }
}

// A section can be stored under more than one id (the project's section `_id` vs the
// `sectionId` its slabs point at), so slabs are looked up under every one of them.
// Throws when slabs can't be loaded, so an error is never shown as "no slabs".
export const getSlabs = async (projectId: string, sectionId: string): Promise<Section[]> => {
    let aliases = [sectionId];
    try {
        const clientId = await getClientId();
        if (clientId && clientId.length === 24) {
            const res = await apiClient.get<any>(`/api/project/${projectId}?clientId=${clientId}`);
            const project = res.data?.project || res.data?.data?.project || res.data?.data || res.data;
            const section = project?.section?.find((s: any) =>
                String(s._id) === sectionId || String(s.sectionId) === sectionId
            );
            aliases = [...new Set([sectionId, section?._id, section?.sectionId]
                .filter(Boolean).map(String))].filter(id => id.length === 24);
        }
    } catch (error) {
        console.warn('⚠️ Failed to resolve section aliases:', error);
    }

    const lists = await Promise.all(
        aliases.map(async (alias) => (await apiClient.get<SectionResponse>(`/api/mini-section?sectionId=${alias}`)).data.data || [])
    );
    const byId = new Map<string, Section>();
    for (const slab of lists.flat()) {
        if (slab?._id && !byId.has(slab._id)) byId.set(slab._id, slab);
    }
    return sortSlabs([...byId.values()]);
}

// Whether the whole section is marked complete. Row-house houses aren't project
// sections, so a failed lookup means "not completed".
export const isSectionCompleted = async (projectId: string, sectionId: string): Promise<boolean> => {
    try {
        const res = await apiClient.get<any>(`/api/completion?updateType=project-section&id=${sectionId}&projectId=${projectId}`);
        return Boolean(res.data?.success && res.data?.data?.isCompleted);
    } catch {
        return false;
    }
}

export const addSection = async (data: any, notificationCallback?: (data: any) => Promise<boolean>) => {
    try {
        const res = await apiClient.post(`/api/mini-section`, data);

        if (res && res.data) {
            // 🔔 Send section creation notification using callback
            if (notificationCallback) {
                try {
                    // Get user data for notification
                    const userString = await AsyncStorage.getItem('user');
                    let userInfo = null;
                    
                    if (userString) {
                        const userData = JSON.parse(userString);
                        userInfo = {
                            fullName: `${userData.firstName || ''} ${userData.lastName || ''}`.trim() || userData.name || userData.username || 'Unknown User',
                        };
                    }

                    await notificationCallback({
                        projectId: data.projectDetails?.projectId || data.projectId,
                        activityType: 'mini_section_created',
                        staffName: userInfo?.fullName || 'User',
                        projectName: data.projectDetails?.projectName || data.projectName || 'Project',
                        sectionName: data.mainSectionDetails?.sectionName || data.sectionName || 'Section',
                        miniSectionName: data.name || 'Mini-Section',
                        details: `Created mini-section "${data.name || 'Mini-Section'}"`,
                        category: 'mini_section',
                        recipientType: 'admins', // ✅ CRITICAL FIX: Add required recipientType field
                    });
                } catch (notificationError: any) {
                    console.error('Error sending section creation notification:', notificationError);
                    // Don't fail the whole operation if notification fails
                }
            }

            return res.data; // Return the full response data including the new section
        } else {
            return null;
        }
    } catch (error) {
        console.error('Error adding section:', error);
        return null;
    }
}

export const updateSection = async (sectionId: string, data: any, notificationCallback?: (data: any) => Promise<boolean>) => {
    try {
        const res = await apiClient.put(`/api/mini-section?id=${sectionId}`, data);

        if (res && res.data) {
            // 🔔 Send section update notification using callback
            if (notificationCallback) {
                try {
                    // Get user data for notification
                    const userString = await AsyncStorage.getItem('user');
                    let userInfo = null;
                    
                    if (userString) {
                        const userData = JSON.parse(userString);
                        userInfo = {
                            fullName: `${userData.firstName || ''} ${userData.lastName || ''}`.trim() || userData.name || userData.username || 'Unknown User',
                        };
                    }

                    await notificationCallback({
                        projectId: data.projectDetails?.projectId || data.projectId,
                        activityType: 'mini_section_updated',
                        staffName: userInfo?.fullName || 'User',
                        projectName: data.projectDetails?.projectName || data.projectName || 'Project',
                        sectionName: data.mainSectionDetails?.sectionName || data.sectionName || 'Section',
                        miniSectionName: data.name || 'Mini-Section',
                        details: `Updated mini-section "${data.name || 'Mini-Section'}"`,
                        category: 'mini_section',
                        recipientType: 'admins', // ✅ CRITICAL FIX: Add required recipientType field
                    });
                } catch (notificationError: any) {
                    console.error('Error sending section update notification:', notificationError);
                    // Don't fail the whole operation if notification fails
                }
            }

            return res.data;
        } else {
            return null;
        }
    } catch (error) {
        console.log('Error updating section:', error);
        return null;
    }
}

export const deleteSection = async (sectionId: string, sectionData?: { name?: string; projectId?: string; projectName?: string }, notificationCallback?: (data: any) => Promise<boolean>) => {
    try {
        const res = await apiClient.delete(`/api/mini-section?id=${sectionId}`);

        if (res && res.data) {
            // 🔔 Send section deletion notification using callback
            if (notificationCallback && sectionData?.projectId) {
                try {
                    // Get user data for notification
                    const userString = await AsyncStorage.getItem('user');
                    let userInfo = null;
                    
                    if (userString) {
                        const userData = JSON.parse(userString);
                        userInfo = {
                            fullName: `${userData.firstName || ''} ${userData.lastName || ''}`.trim() || userData.name || userData.username || 'Unknown User',
                        };
                    }

                    await notificationCallback({
                        projectId: sectionData.projectId,
                        activityType: 'mini_section_deleted',
                        staffName: userInfo?.fullName || 'User',
                        projectName: sectionData.projectName || 'Project',
                        miniSectionName: sectionData.name || 'Mini-Section',
                        details: `Deleted mini-section "${sectionData.name || 'Mini-Section'}"`,
                        category: 'mini_section',
                        recipientType: 'admins', // ✅ CRITICAL FIX: Add required recipientType field
                    });
                } catch (notificationError: any) {
                    console.error('Error sending section deletion notification:', notificationError);
                    // Don't fail the whole operation if notification fails
                }
            }

            return res.data;
        } else {
            return null;
        }
    } catch (error) {
        console.log('Error deleting section:', error);
        return null;
    }
}

// Mini-section management functions with notifications
export const addMiniSection = async (data: any, notificationCallback?: (data: any) => Promise<boolean>) => {
    try {
        const res = await apiClient.post(`/api/mini-section`, data);

        if (res && res.data) {
            // 🔔 Send mini-section creation notification using callback
            if (notificationCallback) {
                try {
                    // Get user data for notification
                    const userString = await AsyncStorage.getItem('user');
                    let userInfo = null;
                    
                    if (userString) {
                        const userData = JSON.parse(userString);
                        userInfo = {
                            fullName: `${userData.firstName || ''} ${userData.lastName || ''}`.trim() || userData.name || userData.username || 'Unknown User',
                        };
                    }

                    await notificationCallback({
                        projectId: data.projectId,
                        activityType: 'mini_section_created',
                        staffName: userInfo?.fullName || 'User',
                        projectName: data.projectName || 'Project',
                        sectionName: data.sectionName || 'Section',
                        miniSectionName: data.name || 'Mini-Section',
                        details: `Created mini-section "${data.name || 'Mini-Section'}" in ${data.sectionName || 'Section'}`,
                        category: 'mini_section',
                    });
                } catch (notificationError: any) {
                    console.error('Error sending mini-section creation notification:', notificationError);
                    // Don't fail the whole operation if notification fails
                }
            }

            return res.data;
        } else {
            return null;
        }
    } catch (error) {
        console.error('Error adding mini-section:', error);
        return null;
    }
}

export const updateMiniSection = async (miniSectionId: string, data: any, notificationCallback?: (data: any) => Promise<boolean>) => {
    try {
        const res = await apiClient.put(`/api/mini-section?id=${miniSectionId}`, data);

        if (res && res.data) {
            // 🔔 Send mini-section update notification using callback
            if (notificationCallback) {
                try {
                    // Get user data for notification
                    const userString = await AsyncStorage.getItem('user');
                    let userInfo = null;
                    
                    if (userString) {
                        const userData = JSON.parse(userString);
                        userInfo = {
                            fullName: `${userData.firstName || ''} ${userData.lastName || ''}`.trim() || userData.name || userData.username || 'Unknown User',
                        };
                    }

                    await notificationCallback({
                        projectId: data.projectId,
                        activityType: 'mini_section_updated',
                        staffName: userInfo?.fullName || 'User',
                        projectName: data.projectName || 'Project',
                        sectionName: data.sectionName || 'Section',
                        miniSectionName: data.name || 'Mini-Section',
                        details: `Updated mini-section "${data.name || 'Mini-Section'}" in ${data.sectionName || 'Section'}`,
                        category: 'mini_section',
                    });
                } catch (notificationError: any) {
                    console.error('Error sending mini-section update notification:', notificationError);
                    // Don't fail the whole operation if notification fails
                }
            }

            return res.data;
        } else {
            return null;
        }
    } catch (error) {
        console.error('Error updating mini-section:', error);
        return null;
    }
}

export const deleteMiniSection = async (miniSectionId: string, miniSectionData?: { name?: string; sectionName?: string; projectId?: string; projectName?: string }, notificationCallback?: (data: any) => Promise<boolean>) => {
    try {
        const res = await apiClient.delete(`/api/mini-section?id=${miniSectionId}`);

        if (res && res.data) {
            // 🔔 Send mini-section deletion notification using callback
            if (notificationCallback && miniSectionData?.projectId) {
                try {
                    // Get user data for notification
                    const userString = await AsyncStorage.getItem('user');
                    let userInfo = null;
                    
                    if (userString) {
                        const userData = JSON.parse(userString);
                        userInfo = {
                            fullName: `${userData.firstName || ''} ${userData.lastName || ''}`.trim() || userData.name || userData.username || 'Unknown User',
                        };
                    }

                    await notificationCallback({
                        projectId: miniSectionData.projectId,
                        activityType: 'mini_section_deleted',
                        staffName: userInfo?.fullName || 'User',
                        projectName: miniSectionData.projectName || 'Project',
                        sectionName: miniSectionData.sectionName || 'Section',
                        miniSectionName: miniSectionData.name || 'Mini-Section',
                        details: `Deleted mini-section "${miniSectionData.name || 'Mini-Section'}" from ${miniSectionData.sectionName || 'Section'}`,
                        category: 'mini_section',
                    });
                } catch (notificationError: any) {
                    console.error('Error sending mini-section deletion notification:', notificationError);
                    // Don't fail the whole operation if notification fails
                }
            }

            return res.data;
        } else {
            return null;
        }
    } catch (error) {
        console.error('Error deleting mini-section:', error);
        return null;
    }
}
