// components/customer/CustomerQRScannerModal.tsx
// Owner/admin: scan a buyer's customer QR (xsite customer Profile tab or real-estate-app)
// and hand the matching customer back to the caller.
import { Colors, Radius, Spacing, themed } from '@/constants/theme'
import {
  type DirectoryCustomer,
  linkErrorMessage,
  lookupCustomerByQr,
  parseCustomerQr,
} from '@/services/customerLinkService'
import { Ionicons } from '@expo/vector-icons'
import { CameraView, useCameraPermissions } from 'expo-camera'
import React, { useEffect, useRef, useState } from 'react'
import { Text, tr } from '@/i18n/native';
import { ActivityIndicator, Linking, Modal, Pressable, StyleSheet, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'

interface Props {
  visible: boolean
  onClose: () => void
  onFound: (customer: DirectoryCustomer) => void
}

const CustomerQRScannerModal: React.FC<Props> = ({ visible, onClose, onFound }) => {
  const [permission, requestPermission] = useCameraPermissions()
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  // The camera fires many times per second; only handle one code at a time
  const handling = useRef(false)

  useEffect(() => {
    if (visible) {
      handling.current = false
      setBusy(false)
      setMessage(null)
      if (permission && !permission.granted && permission.canAskAgain) requestPermission()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible])

  const handleScan = async ({ data }: { data: string }) => {
    if (handling.current) return
    handling.current = true

    const qr = parseCustomerQr(data)
    if (!qr) {
      setMessage("That isn't a customer QR code. Ask the buyer to open Profile in their app.")
      setTimeout(() => (handling.current = false), 1500)
      return
    }
    setBusy(true)
    setMessage(null)
    try {
      const customer = await lookupCustomerByQr(qr)
      onFound(customer)
    } catch (error) {
      setMessage(linkErrorMessage(error, "Couldn't look up this customer. Check your connection and try again."))
      setTimeout(() => (handling.current = false), 1500)
    } finally {
      setBusy(false)
    }
  }

  const renderBody = () => {
    if (!permission) return <ActivityIndicator color={Colors.onPrimary} />
    if (!permission.granted) {
      return (
        <View style={styles.permission}>
          <Ionicons name="camera-outline" size={40} color={Colors.onPrimary} />
          <Text style={styles.permissionTitle}>Camera access needed</Text>
          <Text style={styles.permissionText}>Allow the camera to scan the buyer's QR code.</Text>
          <Pressable
            style={styles.permissionBtn}
            onPress={() => (permission.canAskAgain ? requestPermission() : Linking.openSettings())}
            accessibilityRole="button"
          >
            <Text style={styles.permissionBtnText}>{permission.canAskAgain ? 'Allow camera' : 'Open settings'}</Text>
          </Pressable>
        </View>
      )
    }
    return (
      <>
        <CameraView
          style={StyleSheet.absoluteFill}
          facing="back"
          barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
          onBarcodeScanned={busy ? undefined : handleScan}
        />
        <View style={styles.frameWrap} pointerEvents="none">
          <View style={styles.frame} />
          <Text style={styles.hint}>Point at the QR code on the buyer's Profile screen</Text>
        </View>
      </>
    )
  }

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <View style={styles.root}>
        {renderBody()}
        <SafeAreaView style={styles.top} edges={['top']}>
          <Pressable onPress={onClose} style={styles.close} accessibilityRole="button" accessibilityLabel={tr("Close scanner")}>
            <Ionicons name="close" size={26} color={Colors.onPrimary} />
          </Pressable>
          <Text style={styles.title}>Scan customer QR</Text>
          <View style={styles.close} />
        </SafeAreaView>
        {(busy || message) && (
          <SafeAreaView style={styles.bottom} edges={['bottom']}>
            <View style={styles.status} accessibilityLiveRegion="polite">
              {busy ? (
                <>
                  <ActivityIndicator color={Colors.primaryText} />
                  <Text style={styles.statusText}>Looking up customer…</Text>
                </>
              ) : (
                <>
                  <Ionicons name="alert-circle" size={20} color={Colors.errorText} />
                  <Text style={[styles.statusText, { color: Colors.errorText }]}>{message}</Text>
                </>
              )}
            </View>
          </SafeAreaView>
        )}
      </View>
    </Modal>
  )
}

const FRAME = 240

const styles = themed(() => StyleSheet.create({
  root: { flex: 1, backgroundColor: '#000000', justifyContent: 'center', alignItems: 'center' },
  top: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Spacing.sm,
  },
  close: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  title: { color: Colors.onPrimary, fontSize: 17, fontWeight: '600' },
  frameWrap: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center' },
  frame: { width: FRAME, height: FRAME, borderRadius: Radius.xl, borderWidth: 3, borderColor: '#FFFFFF' },
  hint: {
    color: Colors.onPrimary,
    fontSize: 14,
    marginTop: Spacing.lg,
    textAlign: 'center',
    paddingHorizontal: Spacing.xl,
    textShadowColor: 'rgba(0,0,0,0.6)',
    textShadowRadius: 4,
  },
  bottom: { position: 'absolute', bottom: 0, left: 0, right: 0, padding: Spacing.md },
  status: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.sm,
    backgroundColor: Colors.surface,
    borderRadius: Radius.lg,
    padding: Spacing.md,
  },
  statusText: { flex: 1, fontSize: 14, lineHeight: 20, color: Colors.textPrimary },
  permission: { alignItems: 'center', paddingHorizontal: Spacing.xl, gap: Spacing.sm },
  permissionTitle: { color: Colors.onPrimary, fontSize: 18, fontWeight: '600', marginTop: Spacing.sm },
  permissionText: { color: '#CBD5E1', fontSize: 14, textAlign: 'center' },
  permissionBtn: {
    marginTop: Spacing.md,
    backgroundColor: '#FFFFFF',
    paddingVertical: 12,
    paddingHorizontal: Spacing.lg,
    borderRadius: Radius.md,
  },
  permissionBtnText: { color: Colors.textPrimary, fontSize: 15, fontWeight: '600' },
}))

export default CustomerQRScannerModal
