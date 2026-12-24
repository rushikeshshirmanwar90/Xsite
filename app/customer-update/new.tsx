// "Update to Customer" compose screen (customerlogin.md §4.3), for the owner and every staff role.
// Params: sectionId (a Building: apartment building or row-house house), sectionName?, unitId? (preselects a flat)
import CustomerEmptyState from '@/components/customer/CustomerEmptyState'
import CustomerHeader from '@/components/customer/CustomerHeader'
import { customerUpdateHistoryHref } from '@/constants/customerRoutes'
import { Colors, Radius, Spacing, themed } from '@/constants/theme'
import {
  getUpdateRecipients,
  MAX_MESSAGE,
  MAX_TITLE,
  MAX_UPDATE_PHOTOS,
  sendCustomerUpdate,
  updateErrorMessage,
  uploadUpdatePhoto,
} from '@/services/customerUpdateService'
import type { UpdateImage, UpdateOwner, UpdateRecipients } from '@/types/customerUpdate'
import { Ionicons } from '@expo/vector-icons'
import { Image } from 'expo-image'
import * as ImagePicker from 'expo-image-picker'
import { type Href, router, useLocalSearchParams, useNavigation } from 'expo-router'
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Alert, rawText, Text, TextInput, toast, tr } from '@/i18n/native';
import {
  AccessibilityInfo,
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  useWindowDimensions,
  View,
} from 'react-native'
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context'

type Photo = {
  key: string
  localUri: string
  width?: number
  status: 'uploading' | 'done' | 'failed'
  progress: number
  uploaded?: UpdateImage
}

const STAFF_HOME = '/(tabs)' as Href
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) || ''

const floorShort = (n: number | null) =>
  n == null ? '' : n === 0 ? 'Ground floor' : n < 0 ? 'Basement' : `Floor ${n}`

export default function NewCustomerUpdateScreen() {
  const params = useLocalSearchParams<{ sectionId: string; sectionName?: string; unitId?: string }>()
  const sectionId = one(params.sectionId)
  const presetUnitId = one(params.unitId)
  const insets = useSafeAreaInsets()

  const [info, setInfo] = useState<UpdateRecipients | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)

  const [audience, setAudience] = useState<'section' | 'unit'>(presetUnitId ? 'unit' : 'section')
  const [unitId, setUnitId] = useState<string>(presetUnitId)
  const [photos, setPhotos] = useState<Photo[]>([])
  const [title, setTitle] = useState('')
  const [message, setMessage] = useState('')
  const [phaseName, setPhaseName] = useState<string | null>(null)
  const [titleError, setTitleError] = useState('')
  const [formError, setFormError] = useState('')
  const [sending, setSending] = useState(false)
  const mounted = useRef(true)
  // Set once the update is sent, so leaving the screen doesn't ask to discard it
  const sentRef = useRef(false)
  const navigation = useNavigation()
  const { width } = useWindowDimensions()
  // 3 tiles per row inside the 16pt page padding, with 8pt gaps
  const tile = Math.floor((Math.min(width, 600) - Spacing.md * 2 - Spacing.sm * 2) / 3)

  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])

  const load = useCallback(async () => {
    if (!sectionId) return
    try {
      const data = await getUpdateRecipients(sectionId)
      setInfo(data)
      setLoadError(null)
    } catch (e) {
      setLoadError(updateErrorMessage(e, "We couldn't load this building's buyers."))
    }
  }, [sectionId])

  // First load (Try again calls load directly)
  useEffect(() => {
    if (!sectionId) return
    let alive = true
    getUpdateRecipients(sectionId)
      .then((data) => alive && setInfo(data))
      .catch((e) => alive && setLoadError(updateErrorMessage(e, "We couldn't load this building's buyers.")))
    return () => {
      alive = false
    }
  }, [sectionId])

  const isHouse = info?.sectionKind === 'house'
  const sectionName = info?.sectionName || one(params.sectionName) || 'Building'
  const flatOwners = useMemo(() => (info?.owners || []).filter((o) => o.unitId), [info])
  const selectedOwner: UpdateOwner | undefined = flatOwners.find((o) => o.unitId === unitId)
  // A preset flat with no linked buyer (e.g. unlinked meanwhile) falls back to "all owners"
  const presetMissing = !!info && audience === 'unit' && !!presetUnitId && !selectedOwner && unitId === presetUnitId

  // Ask before throwing away photos or text that haven't been sent (back button, swipe, Android back)
  const dirty = photos.length > 0 || !!title.trim() || !!message.trim()
  useEffect(() => {
    // beforeRemove isn't in expo-router's generic event typing, but the native stack emits it
    const sub = (navigation as any).addListener('beforeRemove', (e: any) => {
      if (!dirty || sentRef.current) return
      e.preventDefault()
      Alert.alert('Discard this update?', "The photos and text you've added won't be sent.", [
        { text: 'Keep editing', style: 'cancel' },
        { text: 'Discard', style: 'destructive', onPress: () => navigation.dispatch(e.data.action) },
      ])
    })
    return sub
  }, [navigation, dirty])

  // ---- photos ----
  const updatePhoto = (key: string, patch: Partial<Photo>) => {
    if (!mounted.current) return
    setPhotos((prev) => prev.map((p) => (p.key === key ? { ...p, ...patch } : p)))
  }

  const startUpload = async (photo: Photo) => {
    updatePhoto(photo.key, { status: 'uploading', progress: 0 })
    try {
      const uploaded = await uploadUpdatePhoto(photo.localUri, photo.width, (f) => updatePhoto(photo.key, { progress: f }))
      updatePhoto(photo.key, { status: 'done', progress: 1, uploaded })
    } catch {
      updatePhoto(photo.key, { status: 'failed' })
    }
  }

  const addAssets = (assets: ImagePicker.ImagePickerAsset[]) => {
    const room = MAX_UPDATE_PHOTOS - photos.length
    if (room <= 0) return
    if (assets.length > room) toast.info(`Only ${room} more photo${room === 1 ? '' : 's'} can be added (max ${MAX_UPDATE_PHOTOS}).`)
    const added: Photo[] = assets.slice(0, room).map((a, i) => ({
      key: `${Date.now()}-${i}-${a.uri.slice(-12)}`,
      localUri: a.uri,
      width: a.width,
      status: 'uploading',
      progress: 0,
    }))
    setPhotos((prev) => [...prev, ...added])
    setFormError('')
    added.forEach(startUpload)
  }

  const pickFromCamera = async () => {
    const perm = await ImagePicker.requestCameraPermissionsAsync()
    if (!perm.granted) {
      toast.error('Camera access is needed to take a photo. You can turn it on in Settings.')
      return
    }
    const res = await ImagePicker.launchCameraAsync({ mediaTypes: ['images'], quality: 0.85, exif: false })
    if (!res.canceled && res.assets?.length) addAssets(res.assets)
  }

  const pickFromGallery = async () => {
    const res = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsMultipleSelection: true,
      selectionLimit: MAX_UPDATE_PHOTOS - photos.length,
      quality: 0.85,
      exif: false,
    })
    if (!res.canceled && res.assets?.length) addAssets(res.assets)
  }

  const removePhoto = (key: string) => setPhotos((prev) => prev.filter((p) => p.key !== key))

  const uploading = photos.some((p) => p.status === 'uploading')
  const failed = photos.filter((p) => p.status === 'failed').length
  const ready = photos.filter((p) => p.status === 'done' && p.uploaded)

  // ---- send ----
  const recipientLabel = isHouse
    ? (info?.owners[0]?.name ?? 'the owner')
    : audience === 'unit'
      ? selectedOwner
        ? `${selectedOwner.name} (Flat ${selectedOwner.unitNumber})`
        : 'a flat'
      : `all ${info?.ownerCount ?? ''} owner${info?.ownerCount === 1 ? '' : 's'} of ${sectionName}`.replace('  ', ' ')

  const handleSend = async () => {
    if (!info || sending) return
    let ok = true
    if (!title.trim()) {
      setTitleError('Add a short title, e.g. "3rd floor slab poured".')
      ok = false
    }
    if (audience === 'unit' && !isHouse && !selectedOwner) {
      setFormError('Choose which flat to send this to.')
      ok = false
    } else if (ready.length === 0) {
      setFormError('Add at least one photo.')
      ok = false
    } else if (uploading) {
      setFormError('Wait for the photos to finish uploading.')
      ok = false
    } else if (failed) {
      setFormError('Some photos failed to upload. Tap them to retry, or remove them.')
      ok = false
    }
    if (!ok) return

    setSending(true)
    setFormError('')
    try {
      const { sentTo } = await sendCustomerUpdate({
        sectionId: info.sectionId,
        audience: isHouse ? 'section' : audience,
        unitId: !isHouse && audience === 'unit' ? unitId : null,
        title: title.trim(),
        message: message.trim(),
        images: ready.map((p) => p.uploaded!),
        phaseName,
      })
      sentRef.current = true
      toast.success(`Sent to ${sentTo}`)
      AccessibilityInfo.announceForAccessibility?.(tr(`Update sent to ${sentTo}`))
      if (router.canGoBack()) router.back()
      else router.replace(customerUpdateHistoryHref({ sectionId: info.sectionId, sectionName }))
    } catch (e) {
      setFormError(updateErrorMessage(e, "The update didn't send. Please try again."))
    } finally {
      if (mounted.current) setSending(false)
    }
  }

  const historyButton = info ? (
    <Pressable
      onPress={() => router.push(customerUpdateHistoryHref({ sectionId: info.sectionId, sectionName }))}
      hitSlop={8}
      accessibilityRole="button"
      accessibilityLabel={tr("Sent updates")}
      style={styles.headerBtn}
    >
      <Ionicons name="time-outline" size={22} color={Colors.textPrimary} />
    </Pressable>
  ) : null

  // ---- render ----
  if (!info) {
    return (
      <SafeAreaView style={styles.safe} edges={['top']}>
        <CustomerHeader title="Update to Customer" fallback={STAFF_HOME} />
        <View style={styles.content}>
          {loadError ? (
            <>
              <CustomerEmptyState icon="cloud-offline-outline" title="Couldn't load" message={loadError} />
              <Pressable style={[styles.secondaryBtn, { marginTop: Spacing.md }]} onPress={() => { setLoadError(null); load() }} accessibilityRole="button">
                <Text style={styles.secondaryBtnText}>Try again</Text>
              </Pressable>
            </>
          ) : (
            <ActivityIndicator style={{ marginTop: Spacing.xxl }} color={Colors.primaryText} accessibilityLabel={tr("Loading")} />
          )}
        </View>
      </SafeAreaView>
    )
  }

  if (info.ownerCount === 0) {
    return (
      <SafeAreaView style={styles.safe} edges={['top']}>
        <CustomerHeader title="Update to Customer" fallback={STAFF_HOME} right={historyButton} />
        <View style={styles.content}>
          <CustomerEmptyState
            icon="person-add-outline"
            title={isHouse ? 'No buyer linked to this house' : 'No buyers linked yet'}
            message={
              isHouse
                ? `Link the buyer of ${sectionName} first (Link customer on the house). Then you can send them updates.`
                : `None of the flats in ${sectionName} has a buyer linked to the app yet. The owner can link buyers from Flats & Owners.`
            }
          />
        </View>
      </SafeAreaView>
    )
  }

  const canSend = !sending && !uploading && ready.length > 0 && failed === 0 && !!title.trim() && (isHouse || audience === 'section' || !!selectedOwner)

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <CustomerHeader title="Update to Customer" fallback={STAFF_HOME} right={historyButton} />
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag">
          <Text style={styles.context}>{rawText(info.projectName)} · {rawText(sectionName)}</Text>

          {/* 1. Send to */}
          <View style={styles.stepRow}><View style={styles.stepBadge}><Text style={styles.stepNum}>1</Text></View><Text style={styles.stepTitle} accessibilityRole="header">Send to</Text></View>
          {isHouse ? (
            <View style={[styles.card, styles.row]}>
              <View style={styles.iconBubble}><Ionicons name="home-outline" size={18} color={Colors.primaryText} /></View>
              <View style={{ flex: 1 }}>
                <Text style={styles.rowTitle}>{rawText(info.owners[0]?.name)}</Text>
                <Text style={styles.rowSub}>Owner of {rawText(sectionName)}</Text>
              </View>
            </View>
          ) : (
            <View style={styles.card} accessibilityRole="radiogroup">
              {([
                { key: 'section', title: `All owners of ${sectionName}`, sub: `${info.ownerCount} buyer${info.ownerCount === 1 ? '' : 's'} will see it under Building updates`, icon: 'business-outline' },
                { key: 'unit', title: 'A specific flat', sub: 'Only that flat’s owner sees it, under Updates for your flat', icon: 'key-outline' },
              ] as const).map((opt, i) => {
                const selected = audience === opt.key
                return (
                  <Pressable
                    key={opt.key}
                    onPress={() => { setAudience(opt.key); setFormError('') }}
                    style={({ pressed }) => [styles.row, styles.option, i > 0 && styles.divider, pressed && { opacity: 0.7 }]}
                    accessibilityRole="radio"
                    accessibilityState={{ checked: selected }}
                    accessibilityLabel={tr(`${opt.title}. ${opt.sub}`)}
                  >
                    <View style={styles.iconBubble}><Ionicons name={opt.icon} size={18} color={Colors.primaryText} /></View>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.rowTitle}>{opt.title}</Text>
                      <Text style={styles.rowSub}>{opt.sub}</Text>
                    </View>
                    <Ionicons name={selected ? 'radio-button-on' : 'radio-button-off'} size={22} color={selected ? Colors.primary : Colors.textTertiary} />
                  </Pressable>
                )
              })}
            </View>
          )}

          {!isHouse && audience === 'unit' && (
            <View style={[styles.card, { marginTop: Spacing.sm, paddingVertical: Spacing.xs }]} accessibilityRole="radiogroup">
              {presetMissing && (
                <Text style={[styles.inlineError, { paddingVertical: Spacing.sm }]}>
                  That flat no longer has a buyer linked. Choose another flat or send to all owners.
                </Text>
              )}
              {flatOwners.map((o, i) => {
                const selected = o.unitId === unitId
                return (
                  <Pressable
                    key={`${o.unitId}-${o.customerId}`}
                    onPress={() => { setUnitId(o.unitId!); setFormError('') }}
                    style={({ pressed }) => [styles.row, styles.flatRow, i > 0 && styles.divider, pressed && { opacity: 0.7 }]}
                    accessibilityRole="radio"
                    accessibilityState={{ checked: selected }}
                    accessibilityLabel={tr(`Flat ${o.unitNumber}, ${o.name}`)}
                  >
                    <View style={styles.flatBadge}><Text style={styles.flatBadgeText}>{o.unitNumber}</Text></View>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.rowTitle} numberOfLines={1}>{rawText(o.name)}</Text>
                      {o.floorNumber != null && <Text style={styles.rowSub}>{floorShort(o.floorNumber)}</Text>}
                    </View>
                    <Ionicons name={selected ? 'radio-button-on' : 'radio-button-off'} size={22} color={selected ? Colors.primary : Colors.textTertiary} />
                  </Pressable>
                )
              })}
            </View>
          )}

          {/* 2. Photos */}
          <View style={styles.labelRow}>
            <View style={styles.stepRow}><View style={styles.stepBadge}><Text style={styles.stepNum}>2</Text></View><Text style={styles.stepTitle} accessibilityRole="header">Photos</Text></View>
            <Text style={styles.counter}>{photos.length}/{MAX_UPDATE_PHOTOS}</Text>
          </View>
          <View style={styles.photoGrid}>
            {photos.map((p, idx) => (
              <View key={p.key} style={[styles.photoTile, { width: tile, height: tile }]}>
                <Pressable
                  onPress={p.status === 'failed' ? () => startUpload(p) : undefined}
                  disabled={p.status !== 'failed'}
                  style={StyleSheet.absoluteFill}
                  accessibilityRole={p.status === 'failed' ? 'button' : 'image'}
                  accessibilityLabel={
                    tr(p.status === 'failed' ? `Photo ${idx + 1} failed to upload. Tap to retry` : p.status === 'uploading' ? `Photo ${idx + 1} uploading` : `Photo ${idx + 1}`)
                  }
                >
                  <Image source={{ uri: p.localUri }} style={StyleSheet.absoluteFill} contentFit="cover" />
                  {p.status !== 'done' && (
                    <View style={[styles.photoOverlay, p.status === 'failed' && { backgroundColor: 'rgba(185,28,28,0.55)' }]}>
                      {p.status === 'uploading' ? (
                        <ActivityIndicator color={Colors.onPrimary} />
                      ) : (
                        <>
                          <Ionicons name="refresh" size={20} color={Colors.onPrimary} />
                          <Text style={styles.overlayText}>Retry</Text>
                        </>
                      )}
                    </View>
                  )}
                  {p.status === 'uploading' && (
                    <View style={styles.photoProgressTrack}>
                      <View style={[styles.photoProgressFill, { width: `${Math.max(5, Math.round(p.progress * 100))}%` }]} />
                    </View>
                  )}
                </Pressable>
                <Pressable
                  onPress={() => removePhoto(p.key)}
                  style={styles.removeBtn}
                  hitSlop={10}
                  accessibilityRole="button"
                  accessibilityLabel={tr(`Remove photo ${idx + 1}`)}
                >
                  <Ionicons name="close" size={14} color={Colors.onPrimary} />
                </Pressable>
              </View>
            ))}
            {photos.length < MAX_UPDATE_PHOTOS && (
              <>
                <Pressable style={({ pressed }) => [styles.photoTile, styles.addTile, { width: tile, height: tile }, pressed && { opacity: 0.7 }]} onPress={pickFromCamera} accessibilityRole="button" accessibilityLabel={tr("Take a photo")}>
                  <Ionicons name="camera-outline" size={24} color={Colors.primaryText} />
                  <Text style={styles.addTileText}>Camera</Text>
                </Pressable>
                <Pressable style={({ pressed }) => [styles.photoTile, styles.addTile, { width: tile, height: tile }, pressed && { opacity: 0.7 }]} onPress={pickFromGallery} accessibilityRole="button" accessibilityLabel={tr("Choose photos from the gallery")}>
                  <Ionicons name="images-outline" size={24} color={Colors.primaryText} />
                  <Text style={styles.addTileText}>Gallery</Text>
                </Pressable>
              </>
            )}
          </View>

          {/* 3. Title, message, phase */}
          <View style={styles.stepRow}><View style={styles.stepBadge}><Text style={styles.stepNum}>3</Text></View><Text style={styles.stepTitle} accessibilityRole="header">Details</Text></View>
          <View style={styles.labelRow}>
            <Text style={[styles.label, { marginTop: 0 }]} nativeID="titleLabel">Title</Text>
            {title.length > MAX_TITLE - 30 && <Text style={styles.counter}>{title.length}/{MAX_TITLE}</Text>}
          </View>
          <TextInput
            value={title}
            onChangeText={(t) => { setTitle(t); if (titleError) setTitleError('') }}
            placeholder="e.g. 3rd floor slab poured"
            placeholderTextColor={Colors.textTertiary}
            maxLength={MAX_TITLE}
            style={[styles.input, !!titleError && styles.inputError]}
            accessibilityLabelledBy="titleLabel"
            accessibilityLabel={tr("Title")}
            returnKeyType="next"
          />
          {!!titleError && <Text style={styles.inlineError}>{titleError}</Text>}

          <View style={styles.labelRow}>
            <Text style={styles.label} nativeID="messageLabel">Message <Text style={styles.optional}>(optional)</Text></Text>
            {message.length > MAX_MESSAGE - 200 && <Text style={styles.counter}>{message.length}/{MAX_MESSAGE}</Text>}
          </View>
          <TextInput
            value={message}
            onChangeText={setMessage}
            placeholder="What was done, what comes next…"
            placeholderTextColor={Colors.textTertiary}
            maxLength={MAX_MESSAGE}
            multiline
            textAlignVertical="top"
            style={[styles.input, styles.textArea]}
            accessibilityLabel={tr("Message, optional")}
          />

          {info.phaseNames.length > 0 && (
            <>
              <Text style={styles.label}>Work stage tag <Text style={styles.optional}>(optional)</Text></Text>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
                {info.phaseNames.map((n) => {
                  const selected = phaseName === n
                  return (
                    <Pressable
                      key={n}
                      onPress={() => setPhaseName(selected ? null : n)}
                      style={[styles.chip, selected && styles.chipSelected]}
                      accessibilityRole="checkbox"
                      accessibilityState={{ checked: selected }}
                    >
                      {selected && <Ionicons name="checkmark" size={14} color={Colors.primaryText} />}
                      <Text style={[styles.chipText, selected && styles.chipTextSelected]}>{n}</Text>
                    </Pressable>
                  )
                })}
              </ScrollView>
            </>
          )}

          {/* 4. Preview */}
          <View style={styles.stepRow}><View style={styles.stepBadge}><Text style={styles.stepNum}>4</Text></View><Text style={styles.stepTitle} accessibilityRole="header">Customer will see</Text></View>
          <View style={[styles.card, styles.preview]}>
            <View style={styles.previewTop}>
              {!isHouse && audience === 'unit' && <View style={styles.forFlat}><Text style={styles.forFlatText}>For your flat</Text></View>}
              {!!phaseName && <View style={styles.phaseTag}><Text style={styles.phaseTagText}>{phaseName}</Text></View>}
            </View>
            <Text style={[styles.previewTitle, !title.trim() && { color: Colors.textTertiary }]}>{title.trim() || 'Your title'}</Text>
            {!!message.trim() && <Text style={styles.previewMsg} numberOfLines={4}>{message.trim()}</Text>}
            {photos.length > 0 && (
              <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6, marginTop: Spacing.sm }}>
                {photos.map((p) => <Image key={p.key} source={{ uri: p.localUri }} style={styles.previewPhoto} contentFit="cover" />)}
              </ScrollView>
            )}
            <Text style={styles.previewMeta}>By you · just now</Text>
          </View>
        </ScrollView>

        {/* Footer */}
        <View style={[styles.footer, { paddingBottom: Math.max(insets.bottom, Spacing.md) }]}>
          {!!formError && <Text style={[styles.inlineError, { marginBottom: Spacing.sm }]} accessibilityLiveRegion="polite">{formError}</Text>}
          <Pressable
            onPress={handleSend}
            disabled={sending}
            style={({ pressed }) => [styles.sendBtn, !canSend && styles.sendBtnDisabled, pressed && canSend && { opacity: 0.85 }]}
            accessibilityRole="button"
            accessibilityState={{ disabled: !canSend, busy: sending }}
            accessibilityLabel={tr(`Send to ${recipientLabel}`)}
          >
            {sending ? <ActivityIndicator color={Colors.onPrimary} /> : <Ionicons name="paper-plane" size={18} color={Colors.onPrimary} />}
            <Text style={styles.sendText} numberOfLines={1}>
              {sending ? 'Sending…' : uploading ? 'Uploading photos…' : `Send to ${recipientLabel}`}
            </Text>
          </Pressable>
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  )
}

const TILE = 96

const styles = themed(() => StyleSheet.create({
  safe: { flex: 1, backgroundColor: Colors.background },
  content: { padding: Spacing.md, paddingBottom: Spacing.xl },
  headerBtn: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  context: { fontSize: 13, color: Colors.textSecondary },
  label: { fontSize: 14, fontWeight: '600', color: Colors.textPrimary, marginTop: Spacing.md, marginBottom: Spacing.sm },
  stepRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm, marginTop: Spacing.lg, marginBottom: Spacing.sm, flexShrink: 1 },
  stepBadge: { width: 24, height: 24, borderRadius: 12, backgroundColor: Colors.primary, alignItems: 'center', justifyContent: 'center' },
  stepNum: { fontSize: 12, fontWeight: '700', color: Colors.onPrimary },
  stepTitle: { fontSize: 16, fontWeight: '700', color: Colors.textPrimary },
  labelRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: Spacing.sm },
  optional: { fontWeight: '400', color: Colors.textSecondary },
  counter: { fontSize: 12, color: Colors.textSecondary, fontVariant: ['tabular-nums'] },
  card: { backgroundColor: Colors.surface, borderRadius: Radius.xl, borderWidth: 1, borderColor: Colors.border, paddingHorizontal: Spacing.md },
  row: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md, paddingVertical: Spacing.md },
  option: { minHeight: 64 },
  flatRow: { minHeight: 52, paddingVertical: Spacing.sm },
  divider: { borderTopWidth: 1, borderTopColor: Colors.borderLight },
  iconBubble: { width: 36, height: 36, borderRadius: Radius.md, backgroundColor: Colors.primaryLight, alignItems: 'center', justifyContent: 'center' },
  rowTitle: { fontSize: 15, fontWeight: '600', color: Colors.textPrimary },
  rowSub: { fontSize: 13, color: Colors.textSecondary, marginTop: 2, lineHeight: 18 },
  flatBadge: { minWidth: 48, height: 32, paddingHorizontal: 8, borderRadius: Radius.sm, backgroundColor: Colors.fill, alignItems: 'center', justifyContent: 'center' },
  flatBadgeText: { fontSize: 13, fontWeight: '700', color: Colors.textPrimary },
  photoGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.sm },
  photoTile: { width: TILE, height: TILE, borderRadius: Radius.lg, overflow: 'hidden', backgroundColor: Colors.fill },
  photoOverlay: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, backgroundColor: 'rgba(15,23,42,0.45)', alignItems: 'center', justifyContent: 'center' },
  overlayText: { color: Colors.onPrimary, fontSize: 12, fontWeight: '600', marginTop: 2 },
  photoProgressTrack: { position: 'absolute', left: 8, right: 8, bottom: 8, height: 4, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.35)' },
  photoProgressFill: { height: 4, borderRadius: 2, backgroundColor: '#FFFFFF' },
  removeBtn: { position: 'absolute', top: 6, right: 6, width: 24, height: 24, borderRadius: 12, backgroundColor: 'rgba(15,23,42,0.7)', alignItems: 'center', justifyContent: 'center' },
  addTile: { alignItems: 'center', justifyContent: 'center', borderWidth: 1.5, borderStyle: 'dashed', borderColor: Colors.primary, backgroundColor: Colors.primaryLight },
  addTileText: { fontSize: 12, fontWeight: '600', color: Colors.primaryText, marginTop: 4 },
  input: {
    backgroundColor: Colors.surface,
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: Radius.lg,
    paddingHorizontal: Spacing.md,
    paddingVertical: 12,
    fontSize: 16,
    color: Colors.textPrimary,
    minHeight: 48,
  },
  inputError: { borderColor: Colors.error },
  textArea: { minHeight: 110 },
  inlineError: { fontSize: 13, color: Colors.errorText, marginTop: 6 },
  chips: { gap: Spacing.sm, paddingRight: Spacing.md },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 36, paddingHorizontal: 14, borderRadius: Radius.full, borderWidth: 1, borderColor: Colors.border, backgroundColor: Colors.surface },
  chipSelected: { borderColor: Colors.primary, backgroundColor: Colors.primaryLight },
  chipText: { fontSize: 14, color: Colors.textPrimary },
  chipTextSelected: { color: Colors.primaryText, fontWeight: '600' },
  preview: { paddingVertical: Spacing.md },
  previewTop: { flexDirection: 'row', gap: 6, flexWrap: 'wrap' },
  forFlat: { backgroundColor: Colors.successLight, borderRadius: Radius.full, paddingHorizontal: 8, paddingVertical: 2, marginBottom: 6 },
  forFlatText: { fontSize: 12, fontWeight: '600', color: Colors.successText },
  phaseTag: { backgroundColor: Colors.fill, borderRadius: Radius.full, paddingHorizontal: 8, paddingVertical: 2, marginBottom: 6 },
  phaseTagText: { fontSize: 12, fontWeight: '600', color: Colors.textSecondary },
  previewTitle: { fontSize: 16, fontWeight: '700', color: Colors.textPrimary },
  previewMsg: { fontSize: 14, color: Colors.textSecondary, marginTop: 4, lineHeight: 20 },
  previewPhoto: { width: 64, height: 64, borderRadius: Radius.md, backgroundColor: Colors.fill },
  previewMeta: { fontSize: 12, color: Colors.textTertiary, marginTop: Spacing.sm },
  footer: { paddingHorizontal: Spacing.md, paddingTop: Spacing.sm, backgroundColor: Colors.surface, borderTopWidth: 1, borderTopColor: Colors.borderLight },
  sendBtn: { minHeight: 52, borderRadius: Radius.lg, backgroundColor: Colors.primary, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: Spacing.sm, paddingHorizontal: Spacing.md },
  sendBtnDisabled: { backgroundColor: Colors.textTertiary },
  sendText: { color: Colors.onPrimary, fontSize: 16, fontWeight: '700', flexShrink: 1 },
  secondaryBtn: { minHeight: 48, borderRadius: Radius.lg, borderWidth: 1, borderColor: Colors.primary, alignItems: 'center', justifyContent: 'center' },
  secondaryBtnText: { color: Colors.primaryText, fontSize: 15, fontWeight: '600' },
}))
