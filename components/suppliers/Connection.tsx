import { signalError, signalSuccess } from '@/components/auth/AuthUI'
import CostSummaryProjectPicker from '@/components/CostSummaryProjectPicker'
import { Button, orderStyles } from '@/components/orders/OrderParts'
import { useReportsContext } from '@/components/reports/reportsStore'
import { orderMaterialHref } from '@/constants/orderRoutes'
import { Colors, Radius, Shadow, Spacing, Type, themed } from '@/constants/theme'
import { getProjectData } from '@/functions/project'
import { cancelConnectRequest, connectToShop, type Connection } from '@/functions/suppliers'
import { formatOrderDate } from '@/functions/orders'
import type { Project } from '@/types/project'
import { Ionicons } from '@expo/vector-icons'
import { useRouter } from 'expo-router'
import React, { useState } from 'react'
import { rawText, Text, TextInput, tr } from '@/i18n/native';
import { KeyboardAvoidingView, Modal, Platform, Pressable, StyleSheet, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

// Connecting a builder with a shop, shared by Find shops, the shop's page, the
// Vendors tab and the order screen. A builder orders only from connected shops:
//   none ──Send request──▶ Connection pending ──shop accepts──▶ Connected
//                              └──shop declines──▶ Not accepted (ask again after a day)

type IoniconName = keyof typeof Ionicons.glyphMap

export const CONNECTION_UI: Record<Connection, { label: string; icon: IoniconName; tone: 'good' | 'warn' | 'bad' | 'muted' }> = {
  connected: { label: 'Connected', icon: 'checkmark-circle', tone: 'good' },
  requested: { label: 'Connection pending', icon: 'time-outline', tone: 'warn' },
  declined: { label: 'Not accepted', icon: 'close-circle-outline', tone: 'bad' },
  none: { label: 'Not connected', icon: 'link-outline', tone: 'muted' },
}

const toneStyle = (tone: 'good' | 'warn' | 'bad' | 'muted') =>
  ({
    good: { bg: Colors.successLight, fg: Colors.successText },
    warn: { bg: Colors.warningLight, fg: Colors.warningText },
    bad: { bg: Colors.errorLight, fg: Colors.errorText },
    muted: { bg: Colors.fill, fg: Colors.textSecondary },
  })[tone]

/** Small status pill: Connected / Connection pending / Not accepted (nothing for "none" unless asked) */
export function ConnectionPill({ connection, showNone = false }: { connection: Connection; showNone?: boolean }) {
  if (connection === 'none' && !showNone) return null
  const ui = CONNECTION_UI[connection]
  const c = toneStyle(ui.tone)
  return (
    <View style={[styles.pill, { backgroundColor: c.bg }]} accessible accessibilityLabel={tr(ui.label)}>
      <Ionicons name={ui.icon} size={13} color={c.fg} />
      <Text style={[styles.pillText, { color: c.fg }]}>{ui.label}</Text>
    </View>
  )
}

/**
 * Sends or takes back a request, keeping the caller's copy of the status in step.
 * Returns the new status, or null when it failed (the error is already shown).
 */
export function useConnect(clientId: string | null) {
  const [busy, setBusy] = useState<string | null>(null)

  const request = async (vendorId: string, note?: string): Promise<Connection | null> => {
    if (!clientId || busy) return null
    setBusy(vendorId)
    const res = await connectToShop(clientId, vendorId, note)
    setBusy(null)
    if (!res.success) {
      signalError(res.error)
      return null
    }
    signalSuccess(res.message ?? 'Request sent')
    return res.data.connection
  }

  const cancel = async (vendorId: string): Promise<Connection | null> => {
    if (!clientId || busy) return null
    setBusy(vendorId)
    const res = await cancelConnectRequest(clientId, vendorId)
    setBusy(null)
    if (!res.success) {
      signalError(res.error)
      return null
    }
    signalSuccess(res.message ?? 'Request taken back')
    return 'none'
  }

  return { busy, request, cancel }
}

/**
 * Bottom sheet to send a request, with an optional note to the shop
 * (what you buy, how often, which sites).
 */
export function ConnectSheet({
  shopName,
  address,
  visible,
  busy,
  onClose,
  onSend,
}: {
  shopName: string
  address?: string
  visible: boolean
  busy: boolean
  onClose: () => void
  onSend: (note: string) => void
}) {
  const insets = useSafeAreaInsets()
  const [note, setNote] = useState('')
  const close = () => {
    setNote('')
    onClose()
  }
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={close}>
      <Pressable style={styles.backdrop} onPress={close} accessibilityLabel={tr("Close")} />
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <View style={[styles.sheet, { paddingBottom: insets.bottom + Spacing.md }]}>
          <View style={styles.grabber} />
          <View style={styles.sheetIcon}>
            <Ionicons name="link" size={24} color={Colors.primaryText} />
          </View>
          <Text style={styles.sheetTitle} accessibilityRole="header">
            Connect with {rawText(shopName)}
          </Text>
          {!!address && (
            <Text style={styles.sheetAddress} numberOfLines={2}>
              {rawText(address)}
            </Text>
          )}

          <View style={styles.steps}>
            <Step n={1} text="We send your request to the shop" />
            <Step n={2} text="The shop accepts it in the Xsite app" />
            <Step n={3} text="You can order material from them" />
          </View>

          <Text style={orderStyles.label}>Note to the shop (optional)</Text>
          <TextInput
            value={note}
            onChangeText={setNote}
            placeholder="e.g. We need cement and steel for 2 sites in Nanded"
            placeholderTextColor={Colors.textTertiary}
            style={[orderStyles.input, styles.noteInput]}
            multiline
            maxLength={300}
            accessibilityLabel={tr("Note to the shop")}
          />

          <View style={styles.sheetActions}>
            <Button label="Send request" icon="paper-plane-outline" busy={busy} onPress={() => onSend(note.trim())} />
            <Button label="Cancel" kind="secondary" onPress={close} disabled={busy} />
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  )
}

function Step({ n, text }: { n: number; text: string }) {
  return (
    <View style={styles.step}>
      <View style={styles.stepDot}>
        <Text style={styles.stepNum}>{n}</Text>
      </View>
      <Text style={styles.stepText}>{text}</Text>
    </View>
  )
}

/**
 * The connection card on a shop's page: what state the pair is in and the one
 * thing to do next (send a request, wait, ask again, or order).
 */
export function ConnectionPanel({
  shopName,
  connection,
  requestedAt,
  requestedByName,
  respondedAt,
  canManage,
  available,
  busy,
  onRequest,
  onCancel,
  onOrder,
}: {
  shopName: string
  connection: Connection
  requestedAt: string | null
  requestedByName: string | null
  respondedAt: string | null
  canManage: boolean
  available: boolean
  busy: boolean
  onRequest: () => void
  onCancel: () => void
  onOrder: () => void
}) {
  const ui = CONNECTION_UI[connection]
  const c = toneStyle(ui.tone)

  let title: string
  let body: string
  if (connection === 'connected') {
    title = 'Connected'
    body = available ? `You can order material from ${shopName}.` : `${shopName} isn't taking orders right now.`
  } else if (connection === 'requested') {
    title = 'Connection pending'
    body = `${shopName} has your request${requestedAt ? ` from ${formatOrderDate(requestedAt)}` : ''}${requestedByName ? `, sent by ${requestedByName}` : ''}. We'll let you know when they accept.`
  } else if (connection === 'declined') {
    title = 'Request not accepted'
    body = `${shopName} didn't accept${respondedAt ? ` on ${formatOrderDate(respondedAt)}` : ''}. You can ask again a day later.`
  } else {
    title = 'Connect to order'
    body = `Send ${shopName} a request. Once they accept, you can order material from them.`
  }

  return (
    <View style={styles.panel}>
      <View style={styles.panelHead}>
        <View style={[styles.panelIcon, { backgroundColor: c.bg }]}>
          <Ionicons name={ui.icon} size={20} color={c.fg} />
        </View>
        <View style={styles.flex}>
          <Text style={styles.panelTitle}>{title}</Text>
          <Text style={orderStyles.muted}>{body}</Text>
        </View>
      </View>

      {connection === 'connected' && available && (
        <Button label="Order material" icon="cart-outline" onPress={onOrder} />
      )}
      {canManage && (connection === 'none' || connection === 'declined') && available && (
        <Button label={connection === 'declined' ? 'Ask again' : 'Send request'} icon="paper-plane-outline" busy={busy} onPress={onRequest} />
      )}
      {canManage && connection === 'requested' && (
        <Button label="Take back request" kind="secondary" icon="arrow-undo-outline" busy={busy} onPress={onCancel} />
      )}
      {!canManage && connection !== 'connected' && (
        <Text style={styles.staffHint}>Ask your company owner or an admin to connect with this shop.</Text>
      )}
    </View>
  )
}

/**
 * "Order material": asks which project it's for (skipped when there's only one),
 * then opens the order screen, where every connected shop's prices can be
 * searched and compared. With a shop, the screen opens filtered to that shop.
 * Uses the projects Home already loaded, and fetches them when Home hasn't.
 */
export function useOrderMaterial(clientId: string | null) {
  const router = useRouter()
  const reports = useReportsContext()
  // null: picker closed; { shop: null }: any shop
  const [target, setTarget] = useState<{ shop: { vendorId: string; shopName: string } | null } | null>(null)
  const [projects, setProjects] = useState<Project[]>([])

  const go = (p: Project, shop: { vendorId: string; shopName: string } | null) => {
    if (!p._id) return
    router.push(
      orderMaterialHref({
        projectId: String(p._id),
        projectName: p.name,
        ...(shop ? { vendorId: shop.vendorId, shopName: shop.shopName } : {}),
      })
    )
  }

  const open = async (shop?: { vendorId: string; shopName: string }) => {
    let list = reports?.projects ?? []
    if (list.length === 0 && clientId) {
      try {
        const data = await getProjectData(clientId)
        list = Array.isArray(data) ? (data as Project[]) : []
      } catch {
        list = []
      }
    }
    // One site: no question to ask
    if (list.length === 1) {
      go(list[0], shop ?? null)
      return
    }
    setProjects(list)
    setTarget({ shop: shop ?? null })
  }

  const picker = (
    <CostSummaryProjectPicker
      visible={!!target}
      projects={projects}
      onClose={() => setTarget(null)}
      onSelect={(p) => {
        const shop = target?.shop ?? null
        setTarget(null)
        go(p, shop)
      }}
      title={target?.shop ? `Order from ${target.shop.shopName}` : 'Order material'}
      subtitle="Which site is this material for? Prices from your shops can be compared there."
      selectHint="Order material for this site"
      emptyBody="Add a project first, then order material for it."
    />
  )

  return { open, picker }
}

/** "Order material" from one shop (see useOrderMaterial) */
export function useOrderFromShop(clientId: string | null) {
  const { open, picker } = useOrderMaterial(clientId)
  return { open: (vendorId: string, shopName: string) => open({ vendorId, shopName }), picker }
}

const styles = themed(() =>
  StyleSheet.create({
    flex: { flex: 1 },
    pill: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 3,
      alignSelf: 'flex-start',
      borderRadius: Radius.full,
      paddingHorizontal: Spacing.xs + 2,
      paddingVertical: 2,
    },
    pillText: { ...Type.caption1, fontWeight: '700' },

    panel: {
      backgroundColor: Colors.surface,
      borderRadius: Radius.xl,
      borderWidth: 1,
      borderColor: Colors.border,
      padding: Spacing.md,
      gap: Spacing.sm,
    },
    panelHead: { flexDirection: 'row', gap: Spacing.sm, alignItems: 'flex-start' },
    panelIcon: { width: 40, height: 40, borderRadius: Radius.md, alignItems: 'center', justifyContent: 'center' },
    panelTitle: { ...Type.headline, color: Colors.textPrimary, marginBottom: 2 },
    staffHint: { ...Type.footnote, color: Colors.textSecondary, fontStyle: 'italic' },

    backdrop: { flex: 1, backgroundColor: 'rgba(15, 23, 42, 0.45)' },
    sheet: {
      backgroundColor: Colors.background,
      borderTopLeftRadius: Radius.xl,
      borderTopRightRadius: Radius.xl,
      paddingHorizontal: Spacing.md,
      paddingTop: Spacing.xs,
      ...Shadow.md,
    },
    grabber: { alignSelf: 'center', width: 40, height: 5, borderRadius: 3, backgroundColor: Colors.border, marginBottom: Spacing.md },
    sheetIcon: {
      width: 48,
      height: 48,
      borderRadius: Radius.lg,
      backgroundColor: Colors.primaryLight,
      alignItems: 'center',
      justifyContent: 'center',
      marginBottom: Spacing.sm,
    },
    sheetTitle: { ...Type.title3, color: Colors.textPrimary },
    sheetAddress: { ...Type.subhead, color: Colors.textSecondary, marginTop: 2 },
    steps: {
      marginTop: Spacing.md,
      gap: Spacing.xs,
      backgroundColor: Colors.surface,
      borderRadius: Radius.lg,
      borderWidth: 1,
      borderColor: Colors.border,
      padding: Spacing.sm,
    },
    step: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm },
    stepDot: { width: 22, height: 22, borderRadius: 11, backgroundColor: Colors.primaryLight, alignItems: 'center', justifyContent: 'center' },
    stepNum: { ...Type.caption1, fontWeight: '700', color: Colors.primaryText },
    stepText: { ...Type.subhead, color: Colors.textPrimary, flex: 1 },
    noteInput: { minHeight: 72, paddingTop: Spacing.sm, textAlignVertical: 'top' },
    sheetActions: { gap: Spacing.xs, marginTop: Spacing.md },
  })
)
