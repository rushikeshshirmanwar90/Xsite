import { signalError, signalSuccess } from '@/components/auth/AuthUI'
import { Colors, Radius, Spacing, Type, themed } from '@/constants/theme'
import { importProductsCsv, shareCsv, type ImportResult, type ImportRow } from '@/functions/vendorStock'
import { Ionicons } from '@expo/vector-icons'
import * as DocumentPicker from 'expo-document-picker'
import { useRouter } from 'expo-router'
import React, { useState } from 'react'
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'
import { toast } from 'sonner-native'

// Spreadsheet import / export (Xsite-Vendor-Plan.md step 11-12):
//   1. Download the template (or export the current list) and fill it in Excel
//   2. Pick the CSV: the API checks every row first and nothing is saved
//   3. Review what will be added, updated and what has problems, then import

type Picked = { uri: string; name: string; mimeType?: string | null; size?: number | null }

const ACTION_LABEL: Record<ImportRow['action'], string> = { add: 'New', update: 'Update', unchanged: 'No change', error: 'Problem' }

export default function VendorImport() {
  const router = useRouter()
  const [file, setFile] = useState<Picked | null>(null)
  const [preview, setPreview] = useState<ImportResult | null>(null)
  const [checking, setChecking] = useState(false)
  const [importing, setImporting] = useState(false)
  const [sharing, setSharing] = useState<'template' | 'export' | null>(null)
  const [error, setError] = useState('')

  const share = async (which: 'template' | 'export') => {
    setSharing(which)
    const result = await shareCsv(which)
    setSharing(null)
    if (!result.success) toast.error(result.error)
  }

  const pick = async () => {
    const picked = await DocumentPicker.getDocumentAsync({
      type: ['text/csv', 'text/comma-separated-values', 'application/csv', 'text/plain', 'application/vnd.ms-excel'],
      copyToCacheDirectory: true,
      multiple: false,
    })
    if (picked.canceled || !picked.assets?.length) return
    const asset = picked.assets[0]
    if (/\.xlsx?$/i.test(asset.name)) {
      setError('This is an Excel file. In Excel use File › Save As › CSV, then pick the CSV file.')
      return
    }
    const next = { uri: asset.uri, name: asset.name, mimeType: asset.mimeType, size: asset.size }
    setFile(next)
    setPreview(null)
    setError('')
    setChecking(true)
    const result = await importProductsCsv(next, true)
    setChecking(false)
    if (!result.success) {
      setError(result.error)
      signalError(result.error)
      return
    }
    setPreview(result.data)
  }

  const runImport = async () => {
    if (!file || !preview) return
    setImporting(true)
    const result = await importProductsCsv(file, false)
    setImporting(false)
    if (!result.success) {
      setError(result.error)
      signalError(result.error)
      return
    }
    signalSuccess('Imported')
    const s = result.data.summary
    toast.success(
      [s.add && `${s.add} added`, s.update && `${s.update} updated`, s.errors && `${s.errors} skipped`].filter(Boolean).join(', ') || 'Nothing to change'
    )
    router.back()
  }

  const s = preview?.summary
  const toApply = s ? s.add + s.update : 0
  const problems = preview?.rows.filter((r) => r.action === 'error') ?? []
  const changes = preview?.rows.filter((r) => r.action === 'add' || r.action === 'update') ?? []

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'left', 'right', 'bottom']}>
      <View style={styles.topBar}>
        <Pressable onPress={() => router.back()} hitSlop={8} style={styles.backButton} accessibilityRole="button" accessibilityLabel="Back">
          <Ionicons name="chevron-back" size={24} color={Colors.textPrimary} />
        </Pressable>
        <Text style={styles.topTitle} accessibilityRole="header">
          Import / export
        </Text>
      </View>

      <ScrollView contentContainerStyle={styles.content}>
        {/* Step 1 */}
        <View style={styles.card}>
          <Text style={styles.step}>1. Get the spreadsheet</Text>
          <Text style={styles.body}>
            Fill the template in Excel or Google Sheets, one product per row. Use the masterSku column for catalogue products, or just a name,
            category and unit for your own. To change prices or stock in bulk, export your products, edit, and import back.
          </Text>
          <View style={styles.buttonRow}>
            <ShareButton label="Template" icon="download-outline" busy={sharing === 'template'} onPress={() => share('template')} />
            <ShareButton label="Export my products" icon="share-outline" busy={sharing === 'export'} onPress={() => share('export')} />
          </View>
        </View>

        {/* Step 2 */}
        <View style={styles.card}>
          <Text style={styles.step}>2. Pick the CSV file</Text>
          <Text style={styles.body}>We check every row first. Nothing is saved until you press Import.</Text>
          <Pressable
            onPress={pick}
            disabled={checking || importing}
            style={({ pressed }) => [styles.pickButton, pressed && styles.pressed, (checking || importing) && styles.disabled]}
            accessibilityRole="button"
            accessibilityState={{ busy: checking }}
          >
            {checking ? <ActivityIndicator color={Colors.primary} /> : <Ionicons name="document-attach-outline" size={20} color={Colors.primaryText} />}
            <Text style={styles.pickText} numberOfLines={1}>
              {checking ? 'Checking…' : file ? file.name : 'Choose file'}
            </Text>
          </Pressable>
          {!!error && (
            <Text style={styles.error} accessibilityLiveRegion="polite">
              {error}
            </Text>
          )}
        </View>

        {/* Step 3 */}
        {s && preview && (
          <View style={styles.card}>
            <Text style={styles.step}>3. Check and import</Text>
            <View style={styles.summary}>
              <Stat n={s.add} label="New" color={Colors.successText} />
              <Stat n={s.update} label="Update" color={Colors.primaryText} />
              <Stat n={s.unchanged} label="No change" color={Colors.textSecondary} />
              <Stat n={s.errors} label="Problems" color={Colors.errorText} />
            </View>
            {s.addsToCatalogue > 0 && (
              <Text style={styles.body}>
                {s.addsToCatalogue} product{s.addsToCatalogue === 1 ? " isn't" : "s aren't"} in the catalogue yet and will be added to it for every shop.
              </Text>
            )}
            {preview.ignoredColumns.length > 0 && <Text style={styles.muted}>Columns not used: {preview.ignoredColumns.join(', ')}</Text>}

            {problems.length > 0 && (
              <>
                <Text style={styles.listTitle}>Problems (these rows are skipped)</Text>
                {problems.slice(0, 50).map((r) => (
                  <RowLine key={r.row} r={r} />
                ))}
                {problems.length > 50 && <Text style={styles.muted}>…and {problems.length - 50} more</Text>}
              </>
            )}
            {changes.length > 0 && (
              <>
                <Text style={styles.listTitle}>Changes</Text>
                {changes.slice(0, 50).map((r) => (
                  <RowLine key={r.row} r={r} />
                ))}
                {changes.length > 50 && <Text style={styles.muted}>…and {changes.length - 50} more</Text>}
              </>
            )}

            <Pressable
              onPress={runImport}
              disabled={importing || toApply === 0}
              style={({ pressed }) => [styles.importButton, pressed && styles.pressed, (importing || toApply === 0) && styles.disabled]}
              accessibilityRole="button"
              accessibilityState={{ busy: importing, disabled: importing || toApply === 0 }}
            >
              {importing && <ActivityIndicator color={Colors.onPrimary} />}
              <Text style={styles.importText}>
                {importing ? 'Importing…' : toApply === 0 ? 'Nothing to import' : `Import ${toApply} product${toApply === 1 ? '' : 's'}`}
              </Text>
            </Pressable>
          </View>
        )}
      </ScrollView>
    </SafeAreaView>
  )
}

function ShareButton({ label, icon, busy, onPress }: { label: string; icon: keyof typeof Ionicons.glyphMap; busy: boolean; onPress: () => void }) {
  return (
    <Pressable
      onPress={onPress}
      disabled={busy}
      style={({ pressed }) => [styles.shareButton, pressed && styles.pressed]}
      accessibilityRole="button"
      accessibilityState={{ busy }}
    >
      {busy ? <ActivityIndicator color={Colors.primary} /> : <Ionicons name={icon} size={18} color={Colors.primaryText} />}
      <Text style={styles.shareText}>{label}</Text>
    </Pressable>
  )
}

function Stat({ n, label, color }: { n: number; label: string; color: string }) {
  return (
    <View style={styles.stat}>
      <Text style={[styles.statN, { color }]}>{n}</Text>
      <Text style={styles.statLabel}>{label}</Text>
    </View>
  )
}

function RowLine({ r }: { r: ImportRow }) {
  const isError = r.action === 'error'
  return (
    <View style={styles.rowLine}>
      <Text style={styles.rowNo}>Row {r.row}</Text>
      <View style={styles.rowBody}>
        <Text style={styles.rowName} numberOfLines={1}>
          {r.name || r.masterSku || '—'}
          <Text style={[styles.rowAction, { color: isError ? Colors.errorText : r.action === 'add' ? Colors.successText : Colors.primaryText }]}>
            {'  '}
            {ACTION_LABEL[r.action]}
          </Text>
        </Text>
        <Text style={[styles.rowDetail, isError && { color: Colors.errorText }]} numberOfLines={2}>
          {isError ? r.message : [r.changes.join(', '), r.addsToCatalogue ? 'adds to catalogue' : null].filter(Boolean).join(' · ')}
        </Text>
      </View>
    </View>
  )
}

const styles = themed(() =>
  StyleSheet.create({
    safe: { flex: 1, backgroundColor: Colors.background },
    topBar: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: Spacing.xs, minHeight: 48 },
    backButton: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
    topTitle: { ...Type.headline, color: Colors.textPrimary },
    content: { padding: Spacing.md, gap: Spacing.md, paddingBottom: Spacing.xl },
    card: { padding: Spacing.md, gap: Spacing.sm, borderRadius: Radius.xl, borderWidth: 1, borderColor: Colors.border, backgroundColor: Colors.surface },
    step: { ...Type.headline, color: Colors.textPrimary },
    body: { ...Type.subhead, color: Colors.textSecondary },
    muted: { ...Type.footnote, color: Colors.textSecondary },
    error: { ...Type.footnote, color: Colors.errorText },
    pressed: { opacity: 0.75 },
    disabled: { opacity: 0.5 },
    buttonRow: { flexDirection: 'row', gap: Spacing.xs },
    shareButton: {
      flex: 1,
      minHeight: 48,
      flexDirection: 'row',
      gap: 6,
      alignItems: 'center',
      justifyContent: 'center',
      paddingHorizontal: Spacing.sm,
      borderRadius: Radius.lg,
      borderWidth: 1,
      borderColor: Colors.primaryBorder,
      backgroundColor: Colors.primaryLight,
    },
    shareText: { ...Type.subhead, fontWeight: '700', color: Colors.primaryText },
    pickButton: {
      minHeight: 56,
      flexDirection: 'row',
      gap: Spacing.xs,
      alignItems: 'center',
      justifyContent: 'center',
      paddingHorizontal: Spacing.md,
      borderRadius: Radius.lg,
      borderWidth: 1,
      borderStyle: 'dashed',
      borderColor: Colors.primaryBorder,
      backgroundColor: Colors.primaryLight,
    },
    pickText: { ...Type.callout, fontWeight: '600', color: Colors.primaryText, flexShrink: 1 },
    summary: { flexDirection: 'row', gap: Spacing.xs },
    stat: { flex: 1, alignItems: 'center', paddingVertical: Spacing.sm, borderRadius: Radius.md, backgroundColor: Colors.fill },
    statN: { ...Type.title2, fontVariant: ['tabular-nums'] },
    statLabel: { ...Type.caption1, color: Colors.textSecondary },
    listTitle: { ...Type.footnote, fontWeight: '700', color: Colors.textSecondary, textTransform: 'uppercase', letterSpacing: 0.5, marginTop: Spacing.xs },
    rowLine: { flexDirection: 'row', gap: Spacing.sm, paddingVertical: 6, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: Colors.separator },
    rowNo: { ...Type.footnote, color: Colors.textTertiary, width: 56, fontVariant: ['tabular-nums'] },
    rowBody: { flex: 1, minWidth: 0 },
    rowName: { ...Type.subhead, fontWeight: '600', color: Colors.textPrimary },
    rowAction: { ...Type.caption1, fontWeight: '700' },
    rowDetail: { ...Type.footnote, color: Colors.textSecondary },
    importButton: {
      minHeight: 52,
      flexDirection: 'row',
      gap: Spacing.xs,
      alignItems: 'center',
      justifyContent: 'center',
      marginTop: Spacing.sm,
      borderRadius: Radius.lg,
      backgroundColor: Colors.primary,
    },
    importText: { ...Type.headline, color: Colors.onPrimary },
  })
)
