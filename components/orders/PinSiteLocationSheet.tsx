import { signalError, signalSuccess } from '@/components/auth/AuthUI'
import { Colors, Radius, Spacing, Type, themed } from '@/constants/theme'
import { parseCoordinates, pinProjectSite } from '@/functions/marketplace'
import { mapsLink } from '@/functions/vendor'
import { getCurrentLocationWithStatus, openLocationSettings } from '@/utils/locationPhoto'
import { Ionicons } from '@expo/vector-icons'
import React, { useState } from 'react'
import { rawText, Text, TextInput, tr } from '@/i18n/native';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Linking,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  View,
} from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

// "Pin site location" (Xsite-Vendor-Plan.md step 16, plan Q5). Shown once for a
// project without coordinates, before searching for shops. Two ways to pin:
// standing at the site (phone location), or pasting a Google Maps link or
// coordinates from the office. The builder checks the pin on a map, then saves.
// Skipping is allowed: shops are then matched by the project's city.

type Point = { latitude: number; longitude: number; label?: string }

export default function PinSiteLocationSheet(props: {
  /** null hides the sheet */
  project: { _id: string; name: string; city?: string | null } | null
  onClose: () => void
  /** after a successful save */
  onPinned: (point: { latitude: number; longitude: number }) => void
  /** the builder chose to match by city; omit to hide that choice */
  onSkip?: () => void
}) {
  if (!props.project) return null
  // A new key each time, so every opening starts empty
  return <Sheet key={props.project._id} {...props} project={props.project} />
}

function Sheet({
  project,
  onClose,
  onPinned,
  onSkip,
}: {
  project: { _id: string; name: string; city?: string | null }
  onClose: () => void
  onPinned: (point: { latitude: number; longitude: number }) => void
  onSkip?: () => void
}) {
  const insets = useSafeAreaInsets()
  const [point, setPoint] = useState<Point | null>(null)
  const [locating, setLocating] = useState(false)
  const [saving, setSaving] = useState(false)
  const [pasted, setPasted] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [needsSettings, setNeedsSettings] = useState(false)

  const useCurrent = async () => {
    setLocating(true)
    setError(null)
    setNeedsSettings(false)
    const result = await getCurrentLocationWithStatus(project.name)
    setLocating(false)
    if (!result.location) {
      setNeedsSettings(result.reason === 'services_disabled' || (result.reason === 'permission_denied' && result.canAskAgain === false))
      setError(
        result.reason === 'permission_denied'
          ? 'Allow location access to use where you are now.'
          : result.reason === 'services_disabled'
            ? 'Turn on location on your phone, then try again.'
            : "Couldn't get your location. Try again outside, or paste a map link."
      )
      return
    }
    const { latitude, longitude, address } = result.location
    setPoint({ latitude, longitude, label: address || undefined })
  }

  const usePasted = (text: string) => {
    setPasted(text)
    setError(null)
    if (!text.trim()) return
    const parsed = parseCoordinates(text)
    if (parsed) setPoint(parsed)
    else if (/goo\.gl|maps\.app/.test(text)) setError('Short links hide the location. Open the link, then copy the full address from the browser, or long-press the pin and copy its numbers.')
    else setError('Paste a Google Maps link or numbers like 19.1383, 77.3210')
  }

  const save = async () => {
    if (!point) return
    setSaving(true)
    const res = await pinProjectSite(project._id, { latitude: point.latitude, longitude: point.longitude })
    setSaving(false)
    if (!res.success) {
      setError(res.error)
      signalError(res.error)
      return
    }
    signalSuccess(res.message)
    onPinned({ latitude: res.data.latitude, longitude: res.data.longitude })
  }

  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <Pressable style={styles.scrim} onPress={onClose} accessibilityLabel={tr("Close")} accessibilityRole="button" />
        <View style={[styles.sheet, { paddingBottom: insets.bottom + Spacing.md }]}>
          <View style={styles.handle} />
          <Text style={styles.title}>Pin the site location</Text>
          <Text style={styles.subtitle}>
            So we can show shops that deliver to {rawText(project.name)}. You only do this once for the project.
          </Text>

          <Pressable
            onPress={useCurrent}
            disabled={locating || saving}
            style={({ pressed }) => [styles.option, pressed && styles.pressed]}
            accessibilityRole="button"
            accessibilityHint={tr("Uses your phone's location. Best when you are at the site.")}
          >
            <View style={styles.optionIcon}>
              {locating ? <ActivityIndicator color={Colors.primary} /> : <Ionicons name="locate" size={22} color={Colors.primaryText} />}
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.optionTitle}>I&apos;m at the site now</Text>
              <Text style={styles.optionText}>Use my phone&apos;s location</Text>
            </View>
          </Pressable>

          <Text style={styles.or}>or paste a Google Maps link</Text>
          <TextInput
            style={styles.input}
            value={pasted}
            onChangeText={usePasted}
            placeholder="https://maps.google.com/… or 19.1383, 77.3210"
            placeholderTextColor={Colors.textTertiary}
            autoCapitalize="none"
            autoCorrect={false}
            accessibilityLabel={tr("Google Maps link or coordinates")}
          />

          {!!error && (
            <View style={styles.errorRow}>
              <Text style={styles.error}>{error}</Text>
              {needsSettings && (
                <Pressable onPress={openLocationSettings} accessibilityRole="button" hitSlop={8}>
                  <Text style={styles.link}>Open settings</Text>
                </Pressable>
              )}
            </View>
          )}

          {!!point && (
            <View style={styles.found}>
              <Ionicons name="location" size={20} color={Colors.successText} />
              <View style={{ flex: 1 }}>
                <Text style={styles.foundTitle} numberOfLines={2}>
                  {point.label || `${point.latitude.toFixed(5)}, ${point.longitude.toFixed(5)}`}
                </Text>
                <Pressable onPress={() => Linking.openURL(mapsLink(point.latitude, point.longitude))} accessibilityRole="link" hitSlop={6}>
                  <Text style={styles.link}>Check on map</Text>
                </Pressable>
              </View>
            </View>
          )}

          <Pressable
            onPress={save}
            disabled={!point || saving}
            style={({ pressed }) => [styles.save, pressed && styles.savePressed, (!point || saving) && styles.saveDisabled]}
            accessibilityRole="button"
            accessibilityState={{ disabled: !point || saving }}
          >
            {saving ? <ActivityIndicator color={Colors.onPrimary} /> : <Text style={styles.saveText}>Save site location</Text>}
          </Pressable>

          {!!onSkip && (
            <Pressable onPress={onSkip} style={styles.skip} accessibilityRole="button">
              <Text style={styles.skipText}>
                {project.city ? `Skip, show shops in ${project.city}` : 'Skip for now'}
              </Text>
            </Pressable>
          )}
        </View>
      </KeyboardAvoidingView>
    </Modal>
  )
}

const styles = themed(() =>
  StyleSheet.create({
    flex: { flex: 1, justifyContent: 'flex-end' },
    scrim: { ...StyleSheet.absoluteFill, backgroundColor: Colors.overlay },
    sheet: {
      backgroundColor: Colors.surfaceElevated,
      borderTopLeftRadius: Radius.xxl,
      borderTopRightRadius: Radius.xxl,
      paddingHorizontal: Spacing.md,
      paddingTop: Spacing.xs,
    },
    handle: { alignSelf: 'center', width: 40, height: 5, borderRadius: 3, backgroundColor: Colors.fillStrong, marginBottom: Spacing.sm },
    title: { ...Type.title3, color: Colors.textPrimary },
    subtitle: { ...Type.subhead, color: Colors.textSecondary, marginTop: 2 },
    option: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Spacing.sm,
      marginTop: Spacing.md,
      padding: Spacing.md,
      borderRadius: Radius.lg,
      borderWidth: 1.5,
      borderColor: Colors.primaryBorder,
      backgroundColor: Colors.primaryLight,
    },
    pressed: { opacity: 0.7 },
    optionIcon: { width: 36, alignItems: 'center' },
    optionTitle: { ...Type.headline, color: Colors.textPrimary },
    optionText: { ...Type.footnote, color: Colors.textSecondary },
    or: { ...Type.footnote, fontWeight: '600', color: Colors.textSecondary, marginTop: Spacing.md, marginBottom: Spacing.xs },
    input: {
      ...Type.body,
      color: Colors.textPrimary,
      borderWidth: 1.5,
      borderColor: Colors.border,
      borderRadius: Radius.lg,
      paddingHorizontal: Spacing.md,
      minHeight: 48,
      backgroundColor: Colors.surface,
    },
    errorRow: { marginTop: Spacing.xs, gap: 2 },
    error: { ...Type.footnote, color: Colors.errorText },
    link: { ...Type.footnote, fontWeight: '600', color: Colors.primaryText },
    found: {
      flexDirection: 'row',
      alignItems: 'flex-start',
      gap: Spacing.xs,
      marginTop: Spacing.sm,
      padding: Spacing.sm,
      borderRadius: Radius.md,
      backgroundColor: Colors.successLight,
    },
    foundTitle: { ...Type.subhead, color: Colors.textPrimary },
    save: { marginTop: Spacing.md, minHeight: 52, borderRadius: Radius.lg, backgroundColor: Colors.primary, alignItems: 'center', justifyContent: 'center' },
    savePressed: { backgroundColor: Colors.primaryDark },
    saveDisabled: { opacity: 0.5 },
    saveText: { ...Type.headline, color: Colors.onPrimary },
    skip: { minHeight: 44, alignItems: 'center', justifyContent: 'center', marginTop: Spacing.xs },
    skipText: { ...Type.subhead, fontWeight: '600', color: Colors.textSecondary },
  })
)
