import apiClient from '@/utils/axiosConfig';
import type { MaterialPurchasesAnswer } from '@/utils/materialPurchases';

// Payments screens. API: GET /api/material/purchases (payments plan, Step 6).

export interface MaterialRef {
    name: string;
    unit: string;
    specs?: Record<string, unknown>;
}

/**
 * One material's vendors on one site, with quantity and amounts (paise). Staff
 * who may not see amounts get names and quantities only. Throws when the request
 * fails, so the screen can show its error and a retry button.
 */
export const fetchMaterialPurchases = async (
    clientId: string,
    projectId: string,
    material: MaterialRef
): Promise<MaterialPurchasesAnswer> => {
    const res = await apiClient.get('/api/material/purchases', {
        params: {
            clientId,
            projectId,
            name: material.name,
            unit: material.unit,
            specs: JSON.stringify(material.specs ?? {}),
        },
    });
    const data = (res.data as { data?: MaterialPurchasesAnswer })?.data;
    if (!data || !Array.isArray(data.vendors)) throw new Error('Unexpected answer from the server');
    return data;
};
