// Owner/admin: add a buyer as a customer and link them to their flat or house in one go.
// Reached from Profile → Customers ("Scan QR" or "Add manually").
import CustomerHeader from '@/components/customer/CustomerHeader'
import CustomerQRScannerModal from '@/components/customer/CustomerQRScannerModal'
import { Colors, Radius, Spacing, themed } from '@/constants/theme'
import { useAuth } from '@/contexts/AuthContext'
import { getProjectData } from '@/functions/project'
import { type DirectoryCustomer, linkCustomer, linkErrorMessage } from '@/services/customerLinkService'
import apiClient from '@/utils/axiosConfig'
import { Ionicons } from '@expo/vector-icons'
import { router, useLocalSearchParams } from 'expo-router'
import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { rawText, Text, TextInput, toast, tr } from '@/i18n/native';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'

type SectionRef = { id: string; name: string; kind: 'building' | 'rowhouse' }
type ProjectRef = { id: string; name: string; sections: SectionRef[] }
type HomeOption = {
  key: string
  buildingId: string
  unitId?: string
  label: string
  group: string
  detail?: string
  /** Linked to some customer already (id), or null */
  linkedTo: string | null
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

const sectionKind = (type?: string): SectionRef['kind'] | null => {
  const t = (type || '').toLowerCase()
  if (t === 'building' || t === 'buildings') return 'building'
  if (t === 'row house' || t === 'rowhouse' || t === 'row-house') return 'rowhouse'
  return null
}

const floorTitle = (f: any) => f.floorName || (f.floorNumber === 0 ? 'Ground floor' : `Floor ${f.floorNumber}`)

export default function AddCustomerScreen() {
  const params = useLocalSearchParams<{ scan?: string }>()
  const { clientId } = useAuth()

  // ---- buyer ----
  const [scanned, setScanned] = useState<DirectoryCustomer | null>(null)
  const [scannerOpen, setScannerOpen] = useState(params.scan === '1')
  const [firstName, setFirstName] = useState('')
  const [lastName, setLastName] = useState('')
  const [phone, setPhone] = useState('')
  const [email, setEmail] = useState('')
  const [errors, setErrors] = useState<Record<string, string>>({})

  // ---- home ----
  const [projects, setProjects] = useState<ProjectRef[] | null>(null)
  const [projectsError, setProjectsError] = useState<string | null>(null)
  const [project, setProject] = useState<ProjectRef | null>(null)
  const [section, setSection] = useState<SectionRef | null>(null)
  const [homes, setHomes] = useState<HomeOption[] | null>(null)
  const [homesError, setHomesError] = useState<string | null>(null)
  const [home, setHome] = useState<HomeOption | null>(null)
  const [homeError, setHomeError] = useState('')
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (!clientId) return
    getProjectData(clientId)
      .then((list: any[]) => {
        setProjects(
          (list || []).map((p) => ({
            id: String(p._id),
            name: p.name,
            sections: (p.section || [])
              .map((s: any) => ({ id: String(s.sectionId || s._id), name: s.name, kind: sectionKind(s.type) }))
              .filter((s: any) => s.kind) as SectionRef[],
          }))
        )
      })
      .catch((e) => setProjectsError(linkErrorMessage(e, "Couldn't load your projects.")))
  }, [clientId])

  const loadHomes = useCallback(async (s: SectionRef) => {
    setHomes(null)
    setHomesError(null)
    try {
      if (s.kind === 'building') {
        const res = await apiClient.get(`/api/floors?buildingId=${s.id}`)
        const floors = ((res.data as any)?.data || []).sort((a: any, b: any) => a.floorNumber - b.floorNumber)
        const options: HomeOption[] = []
        for (const f of floors) {
          for (const u of f.units || []) {
            options.push({
              key: String(u._id),
              buildingId: s.id,
              unitId: String(u._id),
              label: u.unitNumber,
              group: floorTitle(f),
              detail: [u.type, u.status !== 'Available' ? u.status : null].filter(Boolean).join(' · '),
              linkedTo: u.customerInfo?.customerId ? String(u.customerInfo.customerId) : null,
            })
          }
        }
        setHomes(options)
      } else {
        const res = await apiClient.get(`/api/building?rowHouseId=${s.id}`)
        const list = (res.data as any)?.data || []
        const num = (n: string) => parseInt((n.match(/\d+/) || ['0'])[0], 10)
        setHomes(
          list
            .map((b: any) => ({
              key: String(b._id),
              buildingId: String(b._id),
              label: (b.name || '').replace(/buildings?/i, 'House').trim() || b.name,
              group: s.name,
              linkedTo: b.ownerInfo?.customerId ? String(b.ownerInfo.customerId) : null,
            }))
            .sort((a: HomeOption, b: HomeOption) => num(a.label) - num(b.label))
        )
      }
    } catch (e) {
      setHomesError(linkErrorMessage(e, "Couldn't load the homes in this section."))
    }
  }, [])

  const pickProject = (p: ProjectRef) => {
    setProject(p)
    setSection(null)
    setHomes(null)
    setHome(null)
  }
  const pickSection = (s: SectionRef) => {
    setSection(s)
    setHome(null)
    loadHomes(s)
  }

  const onScanned = (c: DirectoryCustomer) => {
    setScannerOpen(false)
    setScanned(c)
    setErrors({})
    toast.success(`Found ${c.firstName} ${c.lastName}`)
  }

  const groupedHomes = useMemo(() => {
    const groups: { title: string; items: HomeOption[] }[] = []
    for (const h of homes || []) {
      const g = groups.find((x) => x.title === h.group)
      if (g) g.items.push(h)
      else groups.push({ title: h.group, items: [h] })
    }
    return groups
  }, [homes])

  const validate = () => {
    if (scanned) return true
    const next: Record<string, string> = {}
    if (!firstName.trim()) next.firstName = 'Enter the first name'
    if (!lastName.trim()) next.lastName = 'Enter the last name'
    if (phone.replace(/\D/g, '').length < 10) next.phone = 'Enter a 10-digit mobile number'
    if (!EMAIL_RE.test(email.trim())) next.email = 'Enter a valid email address'
    setErrors(next)
    return Object.keys(next).length === 0
  }

  const submit = async () => {
    if (saving) return
    if (!validate()) return
    if (!home) {
      setHomeError(project ? 'Choose the flat or house this buyer owns.' : 'Choose the project, then the flat or house.')
      return
    }
    setSaving(true)
    try {
      const buyer = scanned
        ? { firstName: scanned.firstName, lastName: scanned.lastName, phoneNumber: scanned.phoneNumber, email: scanned.email }
        : {
            firstName: firstName.trim(),
            lastName: lastName.trim(),
            phoneNumber: phone.replace(/\D/g, '').slice(-10),
            email: email.trim().toLowerCase(),
          }
      const { data, message } = await linkCustomer({ buildingId: home.buildingId, unitId: home.unitId, ...buyer })
      toast.success(message || 'Customer added', {
        description:
          data?.customer?.hasLogin === false
            ? `${buyer.email} can now sign in to the app. They'll verify their email with a code.`
            : undefined,
      })
      router.back()
    } catch (e) {
      toast.error(linkErrorMessage(e, 'Could not add the customer'))
    } finally {
      setSaving(false)
    }
  }

  const buyerName = scanned ? `${scanned.firstName} ${scanned.lastName}` : `${firstName.trim()} ${lastName.trim()}`.trim()
  const buyerDone = !!scanned || (!!firstName.trim() && !!lastName.trim() && phone.replace(/\D/g, '').length >= 10 && EMAIL_RE.test(email.trim()))
  const homeDone = !!home

  const stepHeader = (n: number, title: string, done: boolean) => (
    <View style={styles.stepRow} accessible accessibilityRole="header" accessibilityLabel={tr(`Step ${n}, ${title}${done ? ', done' : ''}`)}>
      <View style={[styles.stepBadge, done && styles.stepBadgeDone]}>
        {done ? <Ionicons name="checkmark" size={14} color={Colors.onPrimary} /> : <Text style={styles.stepNum}>{n}</Text>}
      </View>
      <Text style={styles.step}>{title}</Text>
    </View>
  )

  const input = (
    label: string,
    key: string,
    value: string,
    onChange: (v: string) => void,
    extra: Partial<React.ComponentProps<typeof TextInput>> = {}
  ) => (
    <View style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      <TextInput
        style={[styles.input, !!errors[key] && styles.inputError]}
        value={value}
        onChangeText={(v) => {
          onChange(v)
          if (errors[key]) setErrors((p) => ({ ...p, [key]: '' }))
        }}
        placeholderTextColor={Colors.textTertiary}
        accessibilityLabel={tr(label)}
        editable={!saving}
        {...extra}
      />
      {!!errors[key] && <Text style={styles.error}>{errors[key]}</Text>}
    </View>
  )

  const chip = (selected: boolean, label: string, onPress: () => void, icon?: keyof typeof Ionicons.glyphMap) => (
    <Pressable
      key={label}
      onPress={onPress}
      style={[styles.chip, selected && styles.chipOn]}
      accessibilityRole="radio"
      accessibilityState={{ checked: selected }}
    >
      {icon && <Ionicons name={icon} size={16} color={selected ? Colors.onPrimary : Colors.primaryText} />}
      <Text style={[styles.chipText, selected && styles.chipTextOn]} numberOfLines={1}>{label}</Text>
    </Pressable>
  )

  return (
    <SafeAreaView style={styles.safe} edges={['top', 'bottom']}>
      <CustomerHeader title="Add customer" fallback="/(tabs)/profile" />
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          {/* 1. Buyer */}
          {stepHeader(1, 'Buyer', buyerDone)}
          {scanned ? (
            <View style={styles.card}>
              <View style={styles.buyerRow}>
                <View style={styles.avatar}>
                  <Text style={styles.avatarText}>
                    {(scanned.firstName[0] || '').toUpperCase()}
                    {(scanned.lastName[0] || '').toUpperCase()}
                  </Text>
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.buyerName}>{rawText(scanned.firstName)} {rawText(scanned.lastName)}</Text>
                  <Text style={styles.buyerMeta}>{scanned.phoneNumber} · {rawText(scanned.email)}</Text>
                </View>
                <Pressable onPress={() => setScanned(null)} hitSlop={8} accessibilityRole="button" accessibilityLabel={tr("Use a different buyer")}>
                  <Text style={styles.link}>Change</Text>
                </Pressable>
              </View>
              {scanned.homes.length > 0 && (
                <Text style={styles.note}>Already owns: {scanned.homes.map((h) => `${h.label} (${h.projectName})`).join(', ')}</Text>
              )}
            </View>
          ) : (
            <View style={styles.card}>
              <Pressable style={styles.scanBtn} onPress={() => setScannerOpen(true)} accessibilityRole="button">
                <Ionicons name="qr-code-outline" size={20} color={Colors.primaryText} />
                <Text style={styles.scanText}>Scan the buyer&apos;s QR code</Text>
              </Pressable>
              <Text style={styles.or}>or enter their details</Text>
              <View style={styles.row}>
                <View style={{ flex: 1 }}>{input('First name', 'firstName', firstName, setFirstName, { autoCapitalize: 'words' })}</View>
                <View style={{ flex: 1 }}>{input('Last name', 'lastName', lastName, setLastName, { autoCapitalize: 'words' })}</View>
              </View>
              {input('Mobile number', 'phone', phone, setPhone, { keyboardType: 'phone-pad', maxLength: 14, placeholder: '10-digit mobile' })}
              {input('Email', 'email', email, setEmail, {
                keyboardType: 'email-address',
                autoCapitalize: 'none',
                autoCorrect: false,
                placeholder: 'buyer@example.com',
              })}
              <Text style={styles.hintText}>They&apos;ll sign in to this app with this email to follow their home&apos;s progress.</Text>
            </View>
          )}

          {/* 2. Home */}
          {stepHeader(2, 'Home they bought', homeDone)}
          <View style={styles.card}>
            <Text style={styles.label}>Project</Text>
            {projects === null && !projectsError ? (
              <View style={styles.chips} accessible accessibilityLabel={tr("Loading projects")}>
                {[96, 120, 80].map((w) => <View key={w} style={[styles.chipBone, { width: w }]} />)}
              </View>
            ) : projectsError ? (
              <Text style={styles.error}>{projectsError}</Text>
            ) : projects!.length === 0 ? (
              <Text style={styles.muted}>No projects yet.</Text>
            ) : (
              <View style={styles.chips}>{projects!.map((p) => chip(project?.id === p.id, p.name, () => pickProject(p)))}</View>
            )}

            {project && (
              <>
                <Text style={[styles.label, styles.gapTop]}>Building or row house</Text>
                {project.sections.length === 0 ? (
                  <Text style={styles.muted}>This project has no buildings or row houses yet.</Text>
                ) : (
                  <View style={styles.chips}>
                    {project.sections.map((s) =>
                      chip(section?.id === s.id, s.name, () => pickSection(s), s.kind === 'building' ? 'business-outline' : 'home-outline')
                    )}
                  </View>
                )}
              </>
            )}

            {section && (
              <>
                <Text style={[styles.label, styles.gapTop]}>{section.kind === 'building' ? 'Flat' : 'House'}</Text>
                {homes === null && !homesError ? (
                  <View style={styles.chips} accessible accessibilityLabel={tr("Loading homes")}>
                    {[0, 1, 2, 3].map((i) => <View key={i} style={[styles.chipBone, { width: 72, height: 52, borderRadius: Radius.md }]} />)}
                  </View>
                ) : homesError ? (
                  <Text style={styles.error}>{homesError}</Text>
                ) : homes!.length === 0 ? (
                  <Text style={styles.muted}>
                    {section.kind === 'building'
                      ? 'No flats yet. Add them from the project: Flats & Owners → a floor → Add Unit.'
                      : 'No houses in this row house yet.'}
                  </Text>
                ) : (
                  groupedHomes.map((g) => (
                    <View key={g.title} style={{ marginBottom: Spacing.sm }}>
                      {section.kind === 'building' && <Text style={styles.groupTitle}>{g.title}</Text>}
                      <View style={styles.chips}>
                        {g.items.map((h) => {
                          const takenByOther = !!h.linkedTo && h.linkedTo !== scanned?._id
                          const selected = home?.key === h.key
                          return (
                            <Pressable
                              key={h.key}
                              disabled={takenByOther}
                              onPress={() => { setHome(h); setHomeError('') }}
                              style={[styles.homeChip, selected && styles.chipOn, takenByOther && styles.homeTaken]}
                              accessibilityRole="button"
                              accessibilityState={{ selected, disabled: takenByOther }}
                              accessibilityLabel={tr(`${h.label}${takenByOther ? ', already linked to a customer' : ''}`)}
                            >
                              <Text style={[styles.homeLabel, selected && styles.chipTextOn, takenByOther && styles.takenText]}>{h.label}</Text>
                              {(takenByOther || !!h.detail) && (
                                <Text style={[styles.homeDetail, selected && styles.chipTextOn]} numberOfLines={1}>
                                  {takenByOther ? 'Has owner' : h.detail}
                                </Text>
                              )}
                            </Pressable>
                          )
                        })}
                      </View>
                    </View>
                  ))
                )}
              </>
            )}
            {!!homeError && (
              <View style={styles.homeErrorRow} accessibilityLiveRegion="polite">
                <Ionicons name="alert-circle" size={16} color={Colors.errorText} />
                <Text style={[styles.error, { marginTop: 0, flex: 1 }]}>{homeError}</Text>
              </View>
            )}
          </View>
        </ScrollView>

        <View style={styles.footer}>
          {(buyerName || home) && (
            <View style={styles.summary} accessible accessibilityLabel={tr(`Adding ${buyerName || 'a buyer'}${home ? ` to ${home.label}` : ''}`)}>
              <Ionicons name="person-outline" size={14} color={Colors.textSecondary} />
              <Text style={styles.summaryText} numberOfLines={1}>{rawText(buyerName) || 'Buyer'}</Text>
              <Ionicons name="arrow-forward" size={14} color={Colors.textTertiary} />
              <Ionicons name={section?.kind === 'rowhouse' ? 'home-outline' : 'business-outline'} size={14} color={Colors.textSecondary} />
              <Text style={styles.summaryText} numberOfLines={1}>
                {home ? [home.label, section?.name].filter(Boolean).join(' · ') : 'Choose a home'}
              </Text>
            </View>
          )}
          <Pressable
            style={({ pressed }) => [styles.submit, (!home || !buyerDone) && styles.submitIdle, pressed && { opacity: 0.85 }]}
            onPress={submit}
            disabled={saving}
            accessibilityRole="button"
            accessibilityState={{ busy: saving }}
          >
            {saving ? (
              <ActivityIndicator color={Colors.onPrimary} />
            ) : (
              <Text style={styles.submitText}>{home ? `Add customer to ${home.label}` : 'Add customer'}</Text>
            )}
          </Pressable>
        </View>
      </KeyboardAvoidingView>

      <CustomerQRScannerModal visible={scannerOpen} onClose={() => setScannerOpen(false)} onFound={onScanned} />
    </SafeAreaView>
  )
}

const styles = themed(() => StyleSheet.create({
  safe: { flex: 1, backgroundColor: Colors.background },
  content: { padding: Spacing.md, paddingBottom: Spacing.xl },
  stepRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm, marginTop: Spacing.sm, marginBottom: Spacing.sm },
  stepBadge: { width: 26, height: 26, borderRadius: 13, backgroundColor: Colors.primaryLight, alignItems: 'center', justifyContent: 'center' },
  stepBadgeDone: { backgroundColor: Colors.success },
  stepNum: { fontSize: 13, fontWeight: '700', color: Colors.primaryText },
  step: { fontSize: 17, fontWeight: '700', color: Colors.textPrimary },
  chipBone: { height: 42, borderRadius: Radius.full, backgroundColor: Colors.fill },
  homeErrorRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: Spacing.sm },
  summary: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: Spacing.sm },
  summaryText: { flexShrink: 1, fontSize: 13, fontWeight: '600', color: Colors.textPrimary },
  submitIdle: { backgroundColor: Colors.textTertiary },
  card: {
    backgroundColor: Colors.surface,
    borderRadius: Radius.xl,
    borderWidth: 1,
    borderColor: Colors.border,
    padding: Spacing.md,
    marginBottom: Spacing.md,
  },
  scanBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.sm,
    backgroundColor: Colors.primaryLight,
    borderRadius: Radius.md,
    minHeight: 52,
  },
  scanText: { fontSize: 15, fontWeight: '600', color: Colors.primaryText },
  or: { textAlign: 'center', fontSize: 13, color: Colors.textSecondary, marginVertical: Spacing.md },
  row: { flexDirection: 'row', gap: Spacing.sm },
  field: { marginBottom: Spacing.sm + 4 },
  label: { fontSize: 13, fontWeight: '600', color: Colors.textPrimary, marginBottom: 6 },
  input: {
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: Radius.md,
    paddingHorizontal: 12,
    paddingVertical: Platform.OS === 'ios' ? 12 : 10,
    minHeight: 48,
    fontSize: 16,
    color: Colors.textPrimary,
  },
  inputError: { borderColor: Colors.error },
  error: { fontSize: 13, color: Colors.errorText, marginTop: 4 },
  hintText: { fontSize: 12, color: Colors.textSecondary, lineHeight: 17 },
  muted: { fontSize: 13, color: Colors.textSecondary, lineHeight: 18 },
  note: { fontSize: 13, color: Colors.textSecondary, marginTop: Spacing.sm, lineHeight: 18 },
  buyerRow: { flexDirection: 'row', alignItems: 'center', gap: Spacing.md },
  avatar: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: Colors.primaryLight,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: { fontSize: 15, fontWeight: '700', color: Colors.primaryText },
  buyerName: { fontSize: 16, fontWeight: '600', color: Colors.textPrimary },
  buyerMeta: { fontSize: 13, color: Colors.textSecondary, marginTop: 2 },
  link: { fontSize: 14, fontWeight: '600', color: Colors.primaryText, paddingVertical: 12, paddingHorizontal: 4 },
  gapTop: { marginTop: Spacing.md },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.sm },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 10,
    minHeight: 42,
    borderRadius: Radius.full,
    borderWidth: 1,
    borderColor: Colors.border,
    backgroundColor: Colors.surface,
    maxWidth: '100%',
  },
  chipOn: { backgroundColor: Colors.primary, borderColor: Colors.primary },
  chipText: { fontSize: 14, fontWeight: '600', color: Colors.primaryText },
  chipTextOn: { color: Colors.onPrimary },
  groupTitle: { fontSize: 12, fontWeight: '600', color: Colors.textSecondary, marginBottom: 6, textTransform: 'uppercase' },
  homeChip: {
    minWidth: 72,
    minHeight: 52,
    justifyContent: 'center',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: Colors.border,
    backgroundColor: Colors.surface,
    alignItems: 'center',
  },
  homeTaken: { backgroundColor: Colors.fill, borderColor: Colors.fill },
  homeLabel: { fontSize: 15, fontWeight: '600', color: Colors.textPrimary },
  takenText: { color: Colors.textTertiary },
  homeDetail: { fontSize: 12, color: Colors.textSecondary, marginTop: 2 },
  footer: {
    padding: Spacing.md,
    borderTopWidth: 1,
    borderTopColor: Colors.borderLight,
    backgroundColor: Colors.surface,
  },
  submit: {
    backgroundColor: Colors.primary,
    borderRadius: Radius.lg,
    minHeight: 52,
    paddingVertical: 15,
    alignItems: 'center',
    justifyContent: 'center',
  },
  submitText: { color: Colors.onPrimary, fontSize: 16, fontWeight: '700' },
}))
