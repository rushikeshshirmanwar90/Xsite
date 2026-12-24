import { ChartCard, Line, Page, styles, Summary, useLoaded } from '@/components/insights/workScreen';
import { fetchWorkCosts } from '@/functions/contractWork';
import { formatCurrency } from '@/utils/analytics';
import { projectSummary, restRows, rupees } from '@/utils/workCostView';
import { useLocalSearchParams, useRouter } from 'expo-router';
import React, { useCallback, useState } from 'react';
import { Text, typedText } from '@/i18n/native';
import { View } from 'react-native';

// Insights → a project: the total and its parts, then a pie of the works its contractors do (Finishing, RCC, Civil…).
// A work opens to its material, bills and attendance. Money outside any work is below the works.

export default function WorkAnalytics() {
    const router = useRouter();
    const { projectId, projectName } = useLocalSearchParams<{ projectId: string; projectName?: string }>();
    const load = useCallback(() => fetchWorkCosts(projectId), [projectId]);
    const { data, error, refreshing, refresh } = useLoaded(load);
    const [showMaterials, setShowMaterials] = useState(false);

    const open = (key: string) => {
        if (key === 'noWork') return setShowMaterials((v) => !v);
        const w = data?.works.find((x) => `work:${x.key}` === key);
        if (w) router.push({ pathname: '/analytics/work-detail', params: { projectId, projectName, work: w.key, workName: w.name } });
    };

    const name = projectName || 'Project';
    const summary = data ? projectSummary(data) : null;
    const rest = data ? restRows(data.rest).map((r) => ({ key: r.key, name: r.name, paise: r.value })) : [];

    return (
        <Page title={typedText(name)} subtitle="Contractor works" error={error} loading={!data} refreshing={refreshing} onRefresh={refresh}>
            {data && summary && (
                <>
                    <Summary
                        total={formatCurrency(data.total / 100)}
                        parts={[
                            { label: 'Material', paise: summary.material },
                            { label: 'Labour', paise: summary.labour },
                            { label: 'Unused stock', paise: summary.stock },
                            { label: 'Equipment', paise: summary.equipment },
                            { label: 'Other costs', paise: summary.otherCost },
                        ]
                            .filter((p, i) => i < 2 || p.paise > 0)
                            .map((p) => ({ label: p.label, value: formatCurrency(p.paise / 100) }))}
                    />

                    {data.works.length === 0 && <Text style={styles.note}>No contractor works on this project yet.</Text>}
                    {(data.works.length > 0 || rest.length > 0) && (
                        <ChartCard
                            title="Contractor works"
                            subtitle="Material and labour cost"
                            hint="Tap a work to see its details"
                            centre={`${data.works.length} ${data.works.length === 1 ? 'Work' : 'Works'}`}
                            onPress={open}
                            groups={[
                                {
                                    opens: true,
                                    slices: data.works.map((w) => ({
                                        key: `work:${w.key}`,
                                        name: w.name,
                                        paise: w.total,
                                        description: `Material ${formatCurrency(w.material / 100)}  ·  Labour ${formatCurrency((w.contractorCost + w.teamLabour) / 100)}\n${w.contractors.join(', ')}`,
                                    })),
                                },
                                { title: 'Other Costs', opens: true, slices: rest.filter((r) => r.key === 'noWork') },
                                { title: rest.some((r) => r.key === 'noWork') ? undefined : 'Other Costs', slices: rest.filter((r) => r.key !== 'noWork') },
                            ]}
                        />
                    )}

                    {showMaterials && data.rest.noWork.materials.length > 0 && (
                        <View style={[styles.card, styles.cardBody]}>
                            <Text style={[styles.text, styles.strong]}>Material with no contractor work</Text>
                            <Text style={styles.muted}>To move these under a work, open the material in the project and use “Add the missing work”.</Text>
                            {data.rest.noWork.materials.map((m) => (
                                <View key={`${m.name}|${m.unit}`} style={styles.divided}>
                                    <Line label={typedText(m.name)} sub={`${m.qty} ${m.unit}`} value={rupees(m.cost)} />
                                </View>
                            ))}
                        </View>
                    )}
                </>
            )}
        </Page>
    );
}
