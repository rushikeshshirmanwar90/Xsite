import AnalyticsView from '@/components/insights/AnalyticsView'
import ReportsView from '@/components/insights/ReportsView'
import { useReportsContext } from '@/components/reports/reportsStore'
import { Colors, Spacing, Type, themed } from '@/constants/theme'
import { useAuth } from '@/contexts/AuthContext'
import { Ionicons } from '@expo/vector-icons'
import * as Haptics from 'expo-haptics'
import { useLocalSearchParams } from 'expo-router'
import React, { useState } from 'react'
import { Text, tr } from '@/i18n/native';
import { Platform, Pressable, StyleSheet, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'

// Insights tab: Analytics (cost analysis and project phases) and Reports (open or
// download any proj ect's reports) under one tab, so the bar has room for Vendors.
//
// Who sees what:
//   owners and admins       Analytics and Reports, switched at the top
//   staff who are partners  Reports only (staff never had Analytics)
// Open a part directly with /insights?view=analytics or ?view=reports.

type InsightView = 'analytics' | 'reports'

const PARTS: { key: InsightView; label: string; icon: keyof typeof Ionicons.glyphMap; iconActive: keyof typeof Ionicons.glyphMap; subtitle: string }[] = [
  { key: 'analytics', label: 'Analytics', icon: 'pie-chart-outline', iconActive: 'pie-chart', subtitle: 'Where the money goes and how far each project is' },
  { key: 'reports', label: 'Reports', icon: 'document-text-outline', iconActive: 'document-text', subtitle: 'Open, share or download project reports' },
]

export default function InsightsTab() {
  const { user } = useAuth()
  const reports = useReportsContext()
  const params = useLocalSearchParams<{ view?: string }>()

  const isStaff = user?.userType === 'staff' || 'role' in (user || {})
  const available = PARTS.filter((p) => (p.key === 'analytics' ? !isStaff : !!reports))
  const fallback: InsightView = available[0]?.key ?? 'analytics'

  const linked: InsightView | null = params.view === 'reports' || params.view === 'analytics' ? params.view : null
  const [view, setView] = useState<InsightView>(linked ?? fallback)

  // A link to a part (e.g. Profile's Total Spent) switches to it, also when the
  // tab is already open: adjust state while rendering, when the link changes
  const [lastLinked, setLastLinked] = useState(linked)
  if (linked !== lastLinked) {
    setLastLinked(linked)
    if (linked) setView(linked)
  }

  // Reports becomes available once Home has loaded the projects
  const current = available.some((p) => p.key === view) ? view : fallback
  const part = PARTS.find((p) => p.key === current)!

  const choose = (key: InsightView) => {
    if (key === current) return
    if (Platform.OS !== 'web') Haptics.selectionAsync().catch(() => {})
    setView(key)
  }

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'left', 'right']}>
      <View style={[styles.header, available.length > 1 && styles.headerTabs]}>
        <Text style={styles.title} accessibilityRole="header">
          Insights
        </Text>
        <Text style={styles.subtitle}>{part.subtitle}</Text>

        {available.length > 1 && (
          <View style={styles.segment} accessibilityRole="tablist">
            {available.map((p) => {
              const active = p.key === current
              return (
                <Pressable
                  key={p.key}
                  onPress={() => choose(p.key)}
                  style={({ pressed }) => [styles.segmentItem, pressed && !active && styles.segmentPressed]}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: active }}
                  accessibilityLabel={tr(p.label)}
                >
                  <View style={styles.segmentLabel}>
                    <Ionicons name={active ? p.iconActive : p.icon} size={18} color={active ? Colors.primaryText : Colors.textSecondary} />
                    <Text style={[styles.segmentText, active && styles.segmentTextActive]}>{p.label}</Text>
                  </View>
                  <View style={[styles.indicator, active && styles.indicatorActive]} />
                </Pressable>
              )
            })}
          </View>
        )}
      </View>

      <View style={styles.body}>{current === 'analytics' ? <AnalyticsView embedded /> : <ReportsView embedded />}</View>
    </SafeAreaView>
  )
}

const styles = themed(() =>
  StyleSheet.create({
    safe: { flex: 1, backgroundColor: Colors.background },
    header: { paddingHorizontal: Spacing.md, paddingTop: Spacing.sm, paddingBottom: Spacing.sm, gap: Spacing.xxs },
    // With the switch, the header ends on its hairline and the part starts below it
    headerTabs: { paddingBottom: 0, marginBottom: Spacing.sm },
    title: { ...Type.largeTitle, color: Colors.textPrimary },
    subtitle: { ...Type.subhead, color: Colors.textSecondary },
    // Top tabs with an underline: the main switch. Analytics keeps its own pill
    // switch (Cost analysis | Project phases) one level below, so the two read
    // as different levels instead of two stacked pill bars.
    segment: {
      flexDirection: 'row',
      marginTop: Spacing.sm,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: Colors.border,
    },
    segmentItem: { flex: 1, minHeight: 44, alignItems: 'center', justifyContent: 'flex-end' },
    segmentPressed: { opacity: 0.6 },
    segmentLabel: { flexDirection: 'row', alignItems: 'center', gap: Spacing.xs, paddingBottom: Spacing.xs + 2 },
    segmentText: { ...Type.callout, fontWeight: '600', color: Colors.textSecondary },
    segmentTextActive: { color: Colors.primaryText, fontWeight: '700' },
    indicator: { alignSelf: 'stretch', height: 3, borderTopLeftRadius: 3, borderTopRightRadius: 3, backgroundColor: 'transparent' },
    indicatorActive: { backgroundColor: Colors.primary },
    body: { flex: 1 },
  })
)
