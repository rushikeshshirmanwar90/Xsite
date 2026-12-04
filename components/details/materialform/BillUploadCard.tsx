import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Dimensions,
  Image,
  Linking,
  Modal,
  Platform,
  StatusBar,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import * as Haptics from 'expo-haptics';
import * as ImageManipulator from 'expo-image-manipulator';
import { Ionicons } from '@expo/vector-icons';
import { CameraView, type FlashMode, useCameraPermissions } from 'expo-camera';
import { toast } from 'sonner-native';
import BillViewerModal from '@/components/common/BillViewerModal';
import {
  BillImage,
  pickBillImage,
  recoverPendingBillImage,
  uploadBillImage,
} from '@/utils/billUpload';
import { Colors, themed } from '@/constants/theme';

const { width: SCREEN_WIDTH } = Dimensions.get('window');
const TOP_SAFE_PADDING = Platform.OS === 'android' ? (StatusBar.currentHeight ?? 24) + 12 : 54;
const FRAME_WIDTH = Math.min(SCREEN_WIDTH - 44, 350);
const FRAME_HEIGHT = Math.round(FRAME_WIDTH * 1.35); // Portrait bill/receipt aspect ratio
const MAX_BILLS = 5;

interface BillUploadCardProps {
  bills: BillImage[];
  onBillsChange: (bills: BillImage[]) => void;
  /** Blocks the submit button while a photo is still uploading. */
  onUploadingChange?: (uploading: boolean) => void;
  /**
   * Fired just before the camera/gallery opens to snapshot form draft state.
   */
  onBeforeCapture?: () => void | Promise<void>;
}

/**
 * "Upload Bill" control on the payment step of the Add Material form.
 *
 * Uses an embedded in-app `<CameraView>` from expo-camera so Xsite's MainActivity
 * stays in the foreground and Android never terminates the process (which previously
 * caused the app to restart when returning from an external camera intent).
 */
const BillUploadCard: React.FC<BillUploadCardProps> = ({
  bills,
  onBillsChange,
  onUploadingChange,
  onBeforeCapture,
}) => {
  const [cameraPermission, requestCameraPermission] = useCameraPermissions();

  const [uploading, setUploading] = useState(false);
  const [showSourceSheet, setShowSourceSheet] = useState(false);
  const [viewerIndex, setViewerIndex] = useState<number | null>(null);

  // In-app bill camera state
  const [cameraModalVisible, setCameraModalVisible] = useState(false);
  const [cameraReady, setCameraReady] = useState(false);
  const [flashMode, setFlashMode] = useState<FlashMode>('off');
  const [isCapturing, setIsCapturing] = useState(false);
  const [capturedPreviewUri, setCapturedPreviewUri] = useState<string | null>(null);

  const cameraRef = useRef<CameraView | null>(null);
  const billsRef = useRef(bills);

  useEffect(() => {
    billsRef.current = bills;
  }, [bills]);

  const triggerHaptic = (style: Haptics.ImpactFeedbackStyle = Haptics.ImpactFeedbackStyle.Light) => {
    if (Platform.OS !== 'web') {
      Haptics.impactAsync(style).catch(() => {});
    }
  };

  const setBusy = (busy: boolean) => {
    setUploading(busy);
    onUploadingChange?.(busy);
  };

  const attachUploaded = async (uri: string) => {
    setBusy(true);
    try {
      const uploaded = await uploadBillImage(uri);
      onBillsChange([...billsRef.current, uploaded]);
      if (Platform.OS !== 'web') {
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      }
      return uploaded;
    } finally {
      setBusy(false);
    }
  };

  // Recover any legacy pending bill photo if the OS restarted earlier
  useEffect(() => {
    let cancelled = false;

    (async () => {
      const pending = await recoverPendingBillImage();
      if (!pending || cancelled) return;
      if (billsRef.current.length >= MAX_BILLS) return;

      try {
        await attachUploaded(pending.uri);
        if (!cancelled) toast.success('Recovered your bill photo');
      } catch (error) {
        console.error('❌ Pending bill recovery failed:', error);
      }
    })();

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const openInAppBillCamera = async () => {
    setShowSourceSheet(false);

    if (bills.length >= MAX_BILLS) {
      Alert.alert('Limit Reached', `You can attach up to ${MAX_BILLS} bill photos.`);
      return;
    }

    triggerHaptic(Haptics.ImpactFeedbackStyle.Light);

    // 1. Verify / Request camera permission
    let granted = cameraPermission?.granted;
    if (!granted) {
      const res = await requestCameraPermission();
      granted = res.granted;
      if (!granted) {
        if (res.canAskAgain === false) {
          Alert.alert(
            'Camera Permission Required',
            'Camera access was denied. Please enable Camera permission for Xsite in Settings to photograph vendor bills.',
            [
              { text: 'Cancel', style: 'cancel' },
              { text: 'Open Settings', onPress: () => Linking.openSettings() },
            ]
          );
        } else {
          Alert.alert(
            'Camera Permission Required',
            'Camera access is required to capture vendor bills and receipts.'
          );
        }
        return;
      }
    }

    try {
      await onBeforeCapture?.();
      setCapturedPreviewUri(null);
      setCameraReady(false);
      setFlashMode('off');
      setCameraModalVisible(true);
    } catch (error: any) {
      Alert.alert('Camera Error', error?.message || 'Could not launch camera.');
    }
  };

  const closeCameraModal = () => {
    if (isCapturing) return;
    triggerHaptic(Haptics.ImpactFeedbackStyle.Light);
    setCapturedPreviewUri(null);
    setCameraReady(false);
    setCameraModalVisible(false);
  };

  const cycleFlashMode = () => {
    triggerHaptic(Haptics.ImpactFeedbackStyle.Light);
    setFlashMode((prev) => {
      if (prev === 'off') return 'on';
      if (prev === 'on') return 'auto';
      return 'off';
    });
  };

  const handleCaptureBill = async () => {
    if (!cameraRef.current || !cameraReady || isCapturing) return;

    triggerHaptic(Haptics.ImpactFeedbackStyle.Heavy);
    setIsCapturing(true);

    try {
      const captured = await cameraRef.current.takePictureAsync({
        quality: 0.75,
        exif: false,
      });

      if (!captured?.uri) {
        throw new Error('Could not capture bill photo. Please try again.');
      }

      // Downscale photo right away to prevent large bitmap heap allocation
      const resized = await ImageManipulator.manipulateAsync(
        captured.uri,
        [{ resize: { width: 1600 } }],
        {
          compress: 0.75,
          format: ImageManipulator.SaveFormat.JPEG,
        }
      );

      setCameraReady(false);
      setCapturedPreviewUri(resized.uri);
    } catch (error: any) {
      Alert.alert('Capture Error', error?.message || 'Failed to capture bill photo. Please try again.');
    } finally {
      setIsCapturing(false);
    }
  };

  const handleRetakeBill = () => {
    triggerHaptic(Haptics.ImpactFeedbackStyle.Light);
    setCapturedPreviewUri(null);
    setCameraReady(false);
  };

  const handleConfirmBillUpload = async () => {
    if (!capturedPreviewUri) return;

    const uri = capturedPreviewUri;
    triggerHaptic(Haptics.ImpactFeedbackStyle.Medium);
    setCapturedPreviewUri(null);
    setCameraModalVisible(false);

    try {
      await attachUploaded(uri);
      toast.success('Bill photo uploaded successfully!');
    } catch (uploadError: any) {
      Alert.alert(
        'Upload Failed',
        uploadError?.response?.data?.message ||
          uploadError?.message ||
          'Could not upload bill photo. Please check your connection and try again.'
      );
    }
  };

  const handlePickFromGallery = async () => {
    setShowSourceSheet(false);

    if (bills.length >= MAX_BILLS) {
      Alert.alert('Limit Reached', `You can attach up to ${MAX_BILLS} bill photos.`);
      return;
    }

    try {
      await onBeforeCapture?.();
      const picked = await pickBillImage('library');
      if (!picked) return; // user cancelled

      await attachUploaded(picked.uri);
      toast.success('Bill photo uploaded');
    } catch (error: any) {
      console.error('❌ Bill gallery error:', error);
      Alert.alert(
        'Upload Failed',
        error?.response?.data?.message ||
          error?.message ||
          'Could not upload the bill. Please check your connection and try again.'
      );
    }
  };

  const handleRemove = (index: number) => {
    triggerHaptic(Haptics.ImpactFeedbackStyle.Light);
    Alert.alert('Remove Bill?', 'This bill photo will not be attached to the material.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Remove',
        style: 'destructive',
        onPress: () => {
          triggerHaptic(Haptics.ImpactFeedbackStyle.Medium);
          onBillsChange(bills.filter((_, i) => i !== index));
        },
      },
    ]);
  };

  return (
    <View style={styles.card}>
      <View style={styles.headerRow}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <Ionicons name="receipt" size={16} color={Colors.primaryText} />
          <Text style={styles.label}>Bill / Receipt Photos</Text>
        </View>
        <Text style={styles.optional}>Optional</Text>
      </View>

      {/* Thumbnail strip of already-uploaded bills */}
      {bills.length > 0 && (
        <View style={styles.thumbRow}>
          {bills.map((bill, index) => (
            <View key={bill.url || index} style={styles.thumbWrap}>
              <TouchableOpacity
                onPress={() => {
                  triggerHaptic(Haptics.ImpactFeedbackStyle.Light);
                  setViewerIndex(index);
                }}
                activeOpacity={0.8}
              >
                <Image
                  source={{ uri: bill.localUri || bill.url }}
                  style={styles.thumb}
                  resizeMode="cover"
                />
                <View style={styles.thumbPill}>
                  <Text style={styles.thumbPillText}>#{index + 1}</Text>
                </View>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.removeBtn}
                onPress={() => handleRemove(index)}
                hitSlop={8}
              >
                <Ionicons name="close" size={12} color={Colors.onPrimary} />
              </TouchableOpacity>
            </View>
          ))}
        </View>
      )}

      {/* Upload button */}
      <TouchableOpacity
        style={[styles.uploadBtn, uploading && styles.uploadBtnDisabled]}
        onPress={() => {
          triggerHaptic(Haptics.ImpactFeedbackStyle.Light);
          setShowSourceSheet(true);
        }}
        activeOpacity={0.8}
        disabled={uploading || bills.length >= MAX_BILLS}
      >
        {uploading ? (
          <>
            <ActivityIndicator size="small" color={Colors.primaryText} />
            <Text style={styles.uploadBtnText}>Uploading bill photo…</Text>
          </>
        ) : (
          <>
            <Ionicons name="camera-outline" size={18} color={Colors.primaryText} />
            <Text style={styles.uploadBtnText}>
              {bills.length === 0 ? 'Upload Bill / Receipt' : `Add Another Bill (${bills.length}/${MAX_BILLS})`}
            </Text>
          </>
        )}
      </TouchableOpacity>

      <Text style={styles.hint}>
        {bills.length > 0
          ? `${bills.length} bill photo${bills.length > 1 ? 's' : ''} attached — stored securely in cloud for admin verification.`
          : 'Photograph or select the vendor invoice/receipt so the admin can verify this delivery.'}
      </Text>

      {/* Source picker Sheet */}
      <Modal
        visible={showSourceSheet}
        transparent
        animationType="fade"
        onRequestClose={() => setShowSourceSheet(false)}
      >
        <TouchableOpacity
          style={styles.sheetBackdrop}
          activeOpacity={1}
          onPress={() => setShowSourceSheet(false)}
        >
          <View style={styles.sheet}>
            <View style={styles.sheetHeader}>
              <Text style={styles.sheetTitle}>Add Bill / Receipt Photo</Text>
              <Text style={styles.sheetSubtitle}>Choose how you want to attach the document</Text>
            </View>

            <TouchableOpacity
              style={styles.sheetOption}
              onPress={openInAppBillCamera}
              activeOpacity={0.7}
            >
              <View style={[styles.sheetIcon, { backgroundColor: Colors.fill }]}>
                <Ionicons name="camera" size={20} color={Colors.primaryText} />
              </View>
              <View style={styles.sheetTextWrap}>
                <Text style={styles.sheetOptionLabel}>Take Photo with Camera</Text>
                <Text style={styles.sheetOptionDesc}>Photograph the bill directly in-app (no restart)</Text>
              </View>
              <Ionicons name="chevron-forward" size={18} color={Colors.textTertiary} />
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.sheetOption}
              onPress={handlePickFromGallery}
              activeOpacity={0.7}
            >
              <View style={[styles.sheetIcon, { backgroundColor: Colors.successLight }]}>
                <Ionicons name="images" size={20} color={Colors.successText} />
              </View>
              <View style={styles.sheetTextWrap}>
                <Text style={styles.sheetOptionLabel}>Choose from Gallery</Text>
                <Text style={styles.sheetOptionDesc}>Select an existing receipt from device</Text>
              </View>
              <Ionicons name="chevron-forward" size={18} color={Colors.textTertiary} />
            </TouchableOpacity>

            <TouchableOpacity
              style={styles.sheetCancel}
              onPress={() => setShowSourceSheet(false)}
              activeOpacity={0.7}
            >
              <Text style={styles.sheetCancelText}>Cancel</Text>
            </TouchableOpacity>
          </View>
        </TouchableOpacity>
      </Modal>

      {/* In-App Bill Camera Viewfinder & Review Modal */}
      <Modal
        visible={cameraModalVisible}
        animationType="slide"
        presentationStyle="fullScreen"
        statusBarTranslucent
        onRequestClose={closeCameraModal}
      >
        <View style={styles.cameraModalRoot}>
          <StatusBar barStyle="light-content" />

          {!capturedPreviewUri ? (
            <>
              {cameraModalVisible && cameraPermission?.granted && (
                <CameraView
                  ref={cameraRef}
                  style={StyleSheet.absoluteFill}
                  facing="back"
                  flash={flashMode}
                  mode="picture"
                  animateShutter
                  onCameraReady={() => setCameraReady(true)}
                  onMountError={(event) => {
                    Alert.alert(
                      'Camera Unavailable',
                      event?.message || 'Could not start camera on this device.'
                    );
                    setCameraModalVisible(false);
                  }}
                />
              )}

              {/* Document Alignment Frame Reticle */}
              <View pointerEvents="none" style={styles.docFrameOverlay}>
                <View style={styles.docFrame}>
                  {/* Corner Brackets */}
                  <View style={[styles.docCorner, styles.docTL]} />
                  <View style={[styles.docCorner, styles.docTR]} />
                  <View style={[styles.docCorner, styles.docBL]} />
                  <View style={[styles.docCorner, styles.docBR]} />

                  <View style={styles.docHintBadge}>
                    <Ionicons name="scan-outline" size={14} color={Colors.onPrimary} />
                    <Text style={styles.docHintText}>Align bill or receipt within frame</Text>
                  </View>
                </View>
              </View>

              {/* Top Camera Bar */}
              <View style={styles.cameraTopBar}>
                <TouchableOpacity
                  onPress={closeCameraModal}
                  disabled={isCapturing}
                  activeOpacity={0.7}
                  style={styles.cameraCircleBtn}
                >
                  <Ionicons name="close" size={24} color={Colors.onPrimary} />
                </TouchableOpacity>

                <View style={styles.cameraTitlePill}>
                  <Ionicons name="receipt-outline" size={14} color={Colors.primaryText} />
                  <Text style={styles.cameraTitleText}>Bill Camera</Text>
                </View>

                <TouchableOpacity
                  onPress={cycleFlashMode}
                  disabled={isCapturing}
                  activeOpacity={0.7}
                  style={[
                    styles.cameraCircleBtn,
                    flashMode !== 'off' && styles.cameraCircleBtnActive,
                  ]}
                >
                  <Ionicons
                    name={flashMode === 'off' ? 'flash-off' : 'flash'}
                    size={20}
                    color={flashMode === 'off' ? Colors.textTertiary : Colors.warning}
                  />
                  {flashMode === 'auto' && <Text style={styles.flashAutoText}>A</Text>}
                </TouchableOpacity>
              </View>

              {/* Bottom Shutter Controls */}
              <View style={styles.cameraBottomOverlay}>
                <View style={styles.shutterRow}>
                  <TouchableOpacity
                    activeOpacity={0.8}
                    disabled={!cameraReady || isCapturing}
                    onPress={handleCaptureBill}
                    style={[
                      styles.shutterOuter,
                      (!cameraReady || isCapturing) && styles.shutterDisabled,
                    ]}
                  >
                    <View style={styles.shutterInner}>
                      {isCapturing ? (
                        <ActivityIndicator size="small" color={Colors.primaryText} />
                      ) : (
                        <Ionicons name="camera" size={28} color={Colors.textPrimary} />
                      )}
                    </View>
                  </TouchableOpacity>

                  <Text style={styles.shutterHint}>
                    {!cameraReady
                      ? 'Initializing camera...'
                      : isCapturing
                        ? 'Capturing bill...'
                        : 'Tap shutter to capture vendor bill'}
                  </Text>
                </View>
              </View>
            </>
          ) : (
            /* Post-Capture Confirmation Review */
            <View style={styles.previewRoot}>
              <View style={styles.previewHeader}>
                <View style={styles.previewBadge}>
                  <Ionicons name="checkmark-circle" size={13} color={Colors.successText} />
                  <Text style={styles.previewBadgeText}>BILL PHOTO CAPTURED</Text>
                </View>
                <Text style={styles.previewHeaderTitle}>Confirm Bill Photo</Text>
                <Text style={styles.previewHeaderSubtitle}>
                  Make sure vendor name, item quantities, and total amount are clearly readable
                </Text>
              </View>

              <View style={styles.previewImageStage}>
                <Image
                  source={{ uri: capturedPreviewUri }}
                  style={styles.previewImage}
                  resizeMode="contain"
                />
              </View>

              <View style={styles.previewActions}>
                <TouchableOpacity
                  style={styles.retakeBtn}
                  onPress={handleRetakeBill}
                  activeOpacity={0.8}
                >
                  <Ionicons name="refresh" size={18} color={Colors.onPrimary} />
                  <Text style={styles.retakeBtnText}>Retake Photo</Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={styles.confirmBtn}
                  onPress={handleConfirmBillUpload}
                  activeOpacity={0.85}
                >
                  <Ionicons name="checkmark-circle" size={20} color={Colors.onPrimary} />
                  <Text style={styles.confirmBtnText}>Use Bill Photo</Text>
                </TouchableOpacity>
              </View>
            </View>
          )}
        </View>
      </Modal>

      {/* Fullscreen Photo Viewer */}
      <BillViewerModal
        visible={viewerIndex !== null}
        images={bills.map((b) => b.localUri || b.url)}
        initialIndex={viewerIndex ?? 0}
        onClose={() => setViewerIndex(null)}
      />
    </View>
  );
};

const styles = themed(() => (StyleSheet.create({
  card: {
    backgroundColor: Colors.surface,
    borderRadius: 14,
    padding: 16,
    borderWidth: 1,
    borderColor: Colors.border,
    gap: 12,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  label: {
    fontSize: 13,
    fontWeight: '700',
    color: Colors.textPrimary,
  },
  optional: {
    fontSize: 11,
    fontWeight: '700',
    color: Colors.textTertiary,
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  thumbRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  thumbWrap: {
    position: 'relative',
  },
  thumb: {
    width: 68,
    height: 68,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: Colors.border,
    backgroundColor: Colors.fill,
  },
  thumbPill: {
    position: 'absolute',
    bottom: 4,
    left: 4,
    backgroundColor: 'rgba(15, 23, 42, 0.75)',
    paddingHorizontal: 5,
    paddingVertical: 1,
    borderRadius: 4,
  },
  thumbPillText: {
    color: Colors.onPrimary,
    fontSize: 11,
    fontWeight: '700',
  },
  removeBtn: {
    position: 'absolute',
    top: -6,
    right: -6,
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: Colors.error,
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 2,
    borderColor: Colors.surface,
  },
  uploadBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    borderWidth: 1.5,
    borderColor: Colors.primary,
    borderStyle: 'dashed',
    borderRadius: 12,
    paddingVertical: 13,
    backgroundColor: Colors.background,
  },
  uploadBtnDisabled: {
    opacity: 0.65,
  },
  uploadBtnText: {
    fontSize: 14,
    fontWeight: '700',
    color: Colors.primaryText,
  },
  hint: {
    fontSize: 11,
    color: Colors.textSecondary,
    lineHeight: 16,
  },
  sheetBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.5)',
    justifyContent: 'flex-end',
  },
  sheet: {
    backgroundColor: Colors.surface,
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    padding: 20,
    paddingBottom: 34,
    gap: 12,
  },
  sheetHeader: {
    marginBottom: 4,
  },
  sheetTitle: {
    fontSize: 16,
    fontWeight: '700',
    color: Colors.textPrimary,
    marginBottom: 2,
  },
  sheetSubtitle: {
    fontSize: 12,
    color: Colors.textSecondary,
  },
  sheetOption: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: 12,
    padding: 14,
  },
  sheetIcon: {
    width: 40,
    height: 40,
    borderRadius: 10,
    justifyContent: 'center',
    alignItems: 'center',
  },
  sheetTextWrap: {
    flex: 1,
  },
  sheetOptionLabel: {
    fontSize: 14,
    fontWeight: '700',
    color: Colors.textPrimary,
  },
  sheetOptionDesc: {
    fontSize: 12,
    color: Colors.textSecondary,
    marginTop: 1,
  },
  sheetCancel: {
    alignItems: 'center',
    paddingVertical: 12,
    marginTop: 2,
  },
  sheetCancelText: {
    fontSize: 15,
    fontWeight: '600',
    color: Colors.textSecondary,
  },
  // In-App Bill Camera Modal
  cameraModalRoot: {
    flex: 1,
    backgroundColor: '#000000',
  },
  docFrameOverlay: {
    ...StyleSheet.absoluteFill,
    justifyContent: 'center',
    alignItems: 'center',
  },
  docFrame: {
    width: FRAME_WIDTH,
    height: FRAME_HEIGHT,
    position: 'relative',
    justifyContent: 'center',
    alignItems: 'center',
  },
  docCorner: {
    position: 'absolute',
    width: 28,
    height: 28,
    borderColor: Colors.primary,
  },
  docTL: {
    top: 0,
    left: 0,
    borderTopWidth: 3,
    borderLeftWidth: 3,
    borderTopLeftRadius: 6,
  },
  docTR: {
    top: 0,
    right: 0,
    borderTopWidth: 3,
    borderRightWidth: 3,
    borderTopRightRadius: 6,
  },
  docBL: {
    bottom: 0,
    left: 0,
    borderBottomWidth: 3,
    borderLeftWidth: 3,
    borderBottomLeftRadius: 6,
  },
  docBR: {
    bottom: 0,
    right: 0,
    borderBottomWidth: 3,
    borderRightWidth: 3,
    borderBottomRightRadius: 6,
  },
  docHintBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: 'rgba(15, 23, 42, 0.75)',
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.2)',
  },
  docHintText: {
    color: Colors.onPrimary,
    fontSize: 12,
    fontWeight: '600',
  },
  cameraTopBar: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    paddingTop: TOP_SAFE_PADDING,
    paddingHorizontal: 16,
    paddingBottom: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    zIndex: 10,
  },
  cameraCircleBtn: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: 'rgba(15, 23, 42, 0.7)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.15)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  cameraCircleBtnActive: {
    backgroundColor: 'rgba(15, 23, 42, 0.9)',
    borderColor: Colors.warning,
  },
  flashAutoText: {
    position: 'absolute',
    bottom: 6,
    right: 7,
    fontSize: 11,
    fontWeight: '700',
    color: Colors.warningText,
  },
  cameraTitlePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: 'rgba(15, 23, 42, 0.78)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.15)',
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 20,
  },
  cameraTitleText: {
    color: Colors.onPrimary,
    fontSize: 13,
    fontWeight: '700',
  },
  cameraBottomOverlay: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    paddingHorizontal: 16,
    paddingBottom: Platform.OS === 'android' ? 24 : 34,
  },
  shutterRow: {
    alignItems: 'center',
    gap: 10,
  },
  shutterOuter: {
    width: 80,
    height: 80,
    borderRadius: 40,
    borderWidth: 4,
    borderColor: Colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255, 255, 255, 0.22)',
  },
  shutterDisabled: {
    opacity: 0.45,
  },
  shutterInner: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: Colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  shutterHint: {
    color: '#E2E8F0',
    fontSize: 12,
    fontWeight: '500',
    textShadowColor: 'rgba(0, 0, 0, 0.8)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 3,
  },
  // Post-Capture Bill Preview Screen
  previewRoot: {
    flex: 1,
    backgroundColor: '#0F172A',
    paddingTop: TOP_SAFE_PADDING,
    paddingBottom: Platform.OS === 'android' ? 24 : 34,
    paddingHorizontal: 14,
    justifyContent: 'space-between',
  },
  previewHeader: {
    alignItems: 'center',
    paddingBottom: 8,
  },
  previewBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: 'rgba(34, 197, 94, 0.2)',
    borderWidth: 1,
    borderColor: Colors.success,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 12,
    marginBottom: 6,
  },
  previewBadgeText: {
    color: Colors.successText,
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.5,
  },
  previewHeaderTitle: {
    color: Colors.onPrimary,
    fontSize: 17,
    fontWeight: '700',
  },
  previewHeaderSubtitle: {
    color: Colors.textTertiary,
    fontSize: 12,
    marginTop: 2,
    textAlign: 'center',
    paddingHorizontal: 12,
  },
  previewImageStage: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 12,
  },
  previewImage: {
    width: '100%',
    height: '100%',
    borderRadius: 12,
    backgroundColor: '#000000',
  },
  previewActions: {
    flexDirection: 'row',
    gap: 12,
    paddingTop: 12,
  },
  retakeBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 14,
    borderRadius: 12,
    backgroundColor: '#334155',
  },
  retakeBtnText: {
    color: Colors.onPrimary,
    fontSize: 14,
    fontWeight: '600',
  },
  confirmBtn: {
    flex: 1.5,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingVertical: 14,
    borderRadius: 12,
    backgroundColor: Colors.success,
    shadowColor: '#16A34A',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.25,
    shadowRadius: 6,
    elevation: 3,
  },
  confirmBtnText: {
    color: Colors.onPrimary,
    fontSize: 14,
    fontWeight: '700',
  },
})));

export default BillUploadCard;
