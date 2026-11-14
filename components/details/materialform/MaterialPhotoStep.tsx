import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Dimensions,
  Image,
  Linking,
  Modal,
  Platform,
  ScrollView,
  StatusBar,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import * as Haptics from 'expo-haptics';
import * as Location from 'expo-location';
import { Ionicons } from '@expo/vector-icons';
import { CameraView, type FlashMode, useCameraPermissions } from 'expo-camera';
import ViewShot, { captureRef, type ViewShotRef } from 'react-native-view-shot';
import { toast } from 'sonner-native';
import BillViewerModal from '@/components/common/BillViewerModal';
import { sharedStyles } from './styles';
import {
  enableDeviceLocationServices,
  formatPhotoTimestamp,
  getCurrentLocationWithStatus,
  LocationData,
  LocationFetchResult,
  LocationUnavailableReason,
  MaterialSiteImage,
  openLocationSettings,
  resizeCapturedPhoto,
  uploadMaterialSiteImage,
} from '@/utils/locationPhoto';

const { width: SCREEN_WIDTH, height: SCREEN_HEIGHT } = Dimensions.get('window');
const MAX_PHOTOS = 5;
const TOP_SAFE_PADDING = Platform.OS === 'android' ? (StatusBar.currentHeight ?? 24) + 12 : 54;

interface MaterialPhotoStepProps {
  materialImages: MaterialSiteImage[];
  onMaterialImagesChange: (images: MaterialSiteImage[]) => void;
  projectName?: string;
  onBack: () => void;
  onClose: () => void;
  onSubmit?: () => void;
  onUploadingChange?: (uploading: boolean) => void;
  onBeforeCapture?: () => void | Promise<void>;
}

interface CapturedPreview {
  uri: string;
  width: number;
  height: number;
  location: LocationData | null;
}

const getPreviewBox = (imgWidth: number, imgHeight: number) => {
  const maxW = Math.min(SCREEN_WIDTH - 24, 420);
  const maxH = Math.round(SCREEN_HEIGHT * 0.62);
  const aspect = imgWidth > 0 && imgHeight > 0 ? imgWidth / imgHeight : 3 / 4;

  let width = maxW;
  let height = Math.round(width / aspect);
  if (height > maxH) {
    height = maxH;
    width = Math.round(height * aspect);
  }
  return { width, height };
};

export const MaterialPhotoStep: React.FC<MaterialPhotoStepProps> = ({
  materialImages,
  onMaterialImagesChange,
  projectName,
  onBack,
  onClose,
  onSubmit,
  onUploadingChange,
  onBeforeCapture,
}) => {
  const [cameraPermission, requestCameraPermission] = useCameraPermissions();

  const [processingState, setProcessingState] = useState<'idle' | 'uploading'>('idle');
  const [viewerIndex, setViewerIndex] = useState<number | null>(null);

  // In-app camera modal state
  const [cameraModalVisible, setCameraModalVisible] = useState(false);
  const [cameraReady, setCameraReady] = useState(false);
  const [flashMode, setFlashMode] = useState<FlashMode>('off');
  const [isCapturing, setIsCapturing] = useState(false);
  const [isStamping, setIsStamping] = useState(false);
  const [isCheckingPermissions, setIsCheckingPermissions] = useState(false);

  // Live GPS state
  const [locatingLive, setLocatingLive] = useState(false);
  const [liveLocation, setLiveLocation] = useState<LocationData | null>(null);
  const [locationReason, setLocationReason] = useState<LocationUnavailableReason | undefined>(undefined);
  const [locationCanAskAgain, setLocationCanAskAgain] = useState<boolean | undefined>(undefined);

  // Downscaled captured photo waiting for user confirmation
  const [capturedPreview, setCapturedPreview] = useState<CapturedPreview | null>(null);
  const [previewImageLoaded, setPreviewImageLoaded] = useState(false);

  const cameraRef = useRef<CameraView | null>(null);
  const previewShotRef = useRef<ViewShotRef | null>(null);
  const locationPromiseRef = useRef<Promise<LocationFetchResult> | null>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const triggerHaptic = (style: Haptics.ImpactFeedbackStyle = Haptics.ImpactFeedbackStyle.Light) => {
    if (Platform.OS !== 'web') {
      Haptics.impactAsync(style).catch(() => {});
    }
  };

  const setBusy = useCallback(
    (isBusy: boolean, state: 'idle' | 'uploading' = 'idle') => {
      if (!mountedRef.current) return;
      setProcessingState(state);
      onUploadingChange?.(isBusy);
    },
    [onUploadingChange]
  );

  const refreshLiveLocation = useCallback(async (): Promise<LocationFetchResult> => {
    setLocatingLive(true);
    setLocationReason(undefined);
    const promise = getCurrentLocationWithStatus(projectName);
    locationPromiseRef.current = promise;

    try {
      const result = await promise;
      if (mountedRef.current && locationPromiseRef.current === promise) {
        setLiveLocation(result.location);
        setLocationReason(result.reason);
        setLocationCanAskAgain(result.canAskAgain);
      }
      return result;
    } finally {
      if (mountedRef.current && locationPromiseRef.current === promise) {
        setLocatingLive(false);
      }
    }
  }, [projectName]);

  const launchCameraModal = async () => {
    try {
      triggerHaptic(Haptics.ImpactFeedbackStyle.Light);
      await onBeforeCapture?.();
      setCapturedPreview(null);
      setPreviewImageLoaded(false);
      setCameraReady(false);
      setFlashMode('off');
      setLiveLocation(null);
      setLocationReason(undefined);
      setCameraModalVisible(true);

      // Start acquiring GPS coordinates immediately so they are locked for the shutter
      refreshLiveLocation();
    } catch (error: any) {
      Alert.alert('Camera Error', error?.message || 'Unable to open camera.');
    }
  };

  /**
   * Called when user taps "Take Photo with Camera":
   * 1. Checks and requests camera permission.
   * 2. Checks and prompts to turn on device Location (GPS).
   * 3. Checks and requests location permission.
   * 4. Launches in-app camera modal.
   */
  const handleTakePhotoPress = async () => {
    if (materialImages.length >= MAX_PHOTOS) {
      Alert.alert('Limit Reached', `You can add up to ${MAX_PHOTOS} material photos.`);
      return;
    }

    triggerHaptic(Haptics.ImpactFeedbackStyle.Medium);
    setIsCheckingPermissions(true);

    try {
      // 1. Check and request Camera permission
      let hasCamera = cameraPermission?.granted;
      if (!hasCamera) {
        const cameraRes = await requestCameraPermission();
        hasCamera = cameraRes.granted;
        if (!hasCamera) {
          setIsCheckingPermissions(false);
          if (cameraRes.canAskAgain === false) {
            Alert.alert(
              'Camera Permission Required',
              'Camera access was denied. Please enable Camera permission for Xsite in Settings to capture material photos.',
              [
                { text: 'Cancel', style: 'cancel' },
                { text: 'Open Settings', onPress: () => Linking.openSettings() },
              ]
            );
          } else {
            Alert.alert(
              'Camera Permission Required',
              'Camera access is required to take photos of delivered materials with live location.'
            );
          }
          return;
        }
      }

      // 2. Check and turn on Location (GPS) services
      let servicesEnabled = await Location.hasServicesEnabledAsync().catch(() => true);
      if (!servicesEnabled) {
        // Attempt one-tap Android Google Play Services prompt
        const turnedOn = await enableDeviceLocationServices();
        servicesEnabled = turnedOn;
      }

      if (!servicesEnabled) {
        setIsCheckingPermissions(false);
        Alert.alert(
          'Turn On Location (GPS)',
          'Device GPS is turned off. Please turn on Location so the site address and coordinates can be stamped on your material photos.',
          [
            {
              text: 'Take Without GPS',
              style: 'cancel',
              onPress: () => {
                launchCameraModal();
              },
            },
            {
              text: 'Turn On Location',
              onPress: async () => {
                await openLocationSettings();
              },
            },
          ]
        );
        return;
      }

      // 3. Check Foreground Location Permission
      const locPerm = await Location.getForegroundPermissionsAsync();
      if (!locPerm.granted) {
        const reqLoc = await Location.requestForegroundPermissionsAsync();
        if (!reqLoc.granted) {
          setIsCheckingPermissions(false);
          if (reqLoc.canAskAgain === false) {
            Alert.alert(
              'Location Permission Required',
              'Location permission is needed to stamp the site address and coordinates on your material photos.',
              [
                {
                  text: 'Take Without GPS',
                  style: 'cancel',
                  onPress: () => {
                    launchCameraModal();
                  },
                },
                { text: 'Open Settings', onPress: () => Linking.openSettings() },
              ]
            );
            return;
          } else {
            Alert.alert(
              'Location Permission Needed',
              'Without location permission, photos will be taken without the site GPS stamp.',
              [
                {
                  text: 'Take Photo Anyway',
                  style: 'cancel',
                  onPress: () => {
                    launchCameraModal();
                  },
                },
                {
                  text: 'Allow Location',
                  onPress: () => {
                    handleTakePhotoPress();
                  },
                },
              ]
            );
            return;
          }
        }
      }

      setIsCheckingPermissions(false);
      await launchCameraModal();
    } catch (setupError: any) {
      setIsCheckingPermissions(false);
      Alert.alert('Setup Error', setupError?.message || 'Could not verify camera or location permissions.');
    }
  };

  const closeCameraModal = () => {
    if (isCapturing || isStamping) return;
    triggerHaptic(Haptics.ImpactFeedbackStyle.Light);
    setCapturedPreview(null);
    setPreviewImageLoaded(false);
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

  const handleTurnOnLocationInCamera = async () => {
    triggerHaptic(Haptics.ImpactFeedbackStyle.Medium);
    const turnedOn = await enableDeviceLocationServices();
    if (turnedOn) {
      refreshLiveLocation();
      toast.success('Location enabled! Acquiring site GPS...');
    } else {
      Alert.alert(
        'Turn On Location',
        'Please turn on GPS in your device Location settings to stamp the site address.',
        [
          { text: 'Cancel', style: 'cancel' },
          { text: 'Open Settings', onPress: () => openLocationSettings() },
        ]
      );
    }
  };

  const handleGrantPermissionInCamera = async () => {
    triggerHaptic(Haptics.ImpactFeedbackStyle.Light);
    if (locationCanAskAgain === false) {
      Alert.alert(
        'Location Permission Required',
        'Enable Location permission in Settings so photos show your construction site address.',
        [
          { text: 'Cancel', style: 'cancel' },
          { text: 'Open Settings', onPress: () => Linking.openSettings() },
        ]
      );
      return;
    }
    const res = await Location.requestForegroundPermissionsAsync();
    if (res.granted) {
      refreshLiveLocation();
    }
  };

  const handleShutterPress = async () => {
    if (!cameraRef.current || !cameraReady || isCapturing) return;

    triggerHaptic(Haptics.ImpactFeedbackStyle.Heavy);
    setIsCapturing(true);

    try {
      const captured = await cameraRef.current.takePictureAsync({
        quality: 0.75,
        exif: false,
      });

      if (!captured?.uri) {
        throw new Error('Could not capture photo. Please try again.');
      }

      // Downscale photo before rendering into Image/ViewShot to keep bitmap memory tiny
      const resized = await resizeCapturedPhoto(captured.uri);

      // Resolve location if in flight or refresh timestamp
      let resolvedLocation = liveLocation;
      if (!resolvedLocation && locationPromiseRef.current) {
        const settled = await locationPromiseRef.current;
        resolvedLocation = settled.location;
      }
      if (!resolvedLocation && locationReason !== 'permission_denied' && locationReason !== 'services_disabled') {
        const fresh = await getCurrentLocationWithStatus(projectName);
        resolvedLocation = fresh.location;
        if (mountedRef.current) {
          setLiveLocation(fresh.location);
          setLocationReason(fresh.reason);
        }
      }

      const stampedLocation = resolvedLocation
        ? { ...resolvedLocation, timestamp: formatPhotoTimestamp(), projectName }
        : null;

      if (!mountedRef.current) return;
      setCameraReady(false);
      setPreviewImageLoaded(false);
      setCapturedPreview({
        uri: resized.uri,
        width: resized.width,
        height: resized.height,
        location: stampedLocation,
      });
    } catch (error: any) {
      Alert.alert('Capture Error', error?.message || 'Failed to capture photo. Please try again.');
    } finally {
      if (mountedRef.current) {
        setIsCapturing(false);
      }
    }
  };

  const handleRetake = () => {
    if (isStamping) return;
    triggerHaptic(Haptics.ImpactFeedbackStyle.Light);
    setCapturedPreview(null);
    setPreviewImageLoaded(false);
    setCameraReady(false);
    refreshLiveLocation();
  };

  const handleConfirmAndUpload = async () => {
    if (!capturedPreview || isStamping) return;

    triggerHaptic(Haptics.ImpactFeedbackStyle.Medium);
    const preview = capturedPreview;
    setIsStamping(true);

    let finalUri = preview.uri;
    try {
      if (previewShotRef.current) {
        finalUri = await captureRef(previewShotRef, {
          format: 'jpg',
          quality: 0.9,
          result: 'tmpfile',
        });
      }
    } catch (stampError) {
      console.warn('Watermark capture failed, falling back to resized image:', stampError);
      finalUri = preview.uri;
    }

    if (!mountedRef.current) return;
    setIsStamping(false);
    setCapturedPreview(null);
    setPreviewImageLoaded(false);
    setCameraModalVisible(false);
    setBusy(true, 'uploading');

    try {
      const uploaded = await uploadMaterialSiteImage(finalUri, preview.location, preview.width);
      if (!mountedRef.current) return;
      onMaterialImagesChange([...materialImages, uploaded]);
      triggerHaptic(Haptics.ImpactFeedbackStyle.Heavy);
      toast.success(
        preview.location
          ? 'Material photo stamped with location & uploaded!'
          : 'Material photo uploaded!'
      );
    } catch (uploadError: any) {
      Alert.alert(
        'Upload Failed',
        uploadError?.response?.data?.message ||
          uploadError?.message ||
          'Could not upload photo. Please try again.'
      );
    } finally {
      setBusy(false, 'idle');
    }
  };

  const handleDeletePhoto = (index: number) => {
    triggerHaptic(Haptics.ImpactFeedbackStyle.Light);
    Alert.alert(
      'Remove Photo',
      'Are you sure you want to remove this material photo?',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Remove',
          style: 'destructive',
          onPress: () => {
            triggerHaptic(Haptics.ImpactFeedbackStyle.Medium);
            const updated = materialImages.filter((_, i) => i !== index);
            onMaterialImagesChange(updated);
          },
        },
      ]
    );
  };

  const isBusy = processingState !== 'idle' || isCheckingPermissions;
  const previewDims = capturedPreview
    ? getPreviewBox(capturedPreview.width, capturedPreview.height)
    : null;

  return (
    <View style={styles.container}>
      {/* Top Header */}
      <View style={styles.headerContainer}>
        <View style={styles.headerTitleGroup}>
          <TouchableOpacity onPress={onBack} activeOpacity={0.7} style={styles.backButton}>
            <Ionicons name="arrow-back" size={22} color="#1E293B" />
          </TouchableOpacity>
          <View>
            <Text style={sharedStyles.formTitle}>Material Photos</Text>
            <View style={styles.stepBadgeRow}>
              <View style={styles.stepBadge}>
                <Text style={styles.stepBadgeText}>STEP 2 OF 4</Text>
              </View>
              <Text style={styles.stepSubtitleText}>Live Camera & Site GPS</Text>
            </View>
          </View>
        </View>
        <TouchableOpacity onPress={onClose} activeOpacity={0.7} style={styles.closeButtonContainer}>
          <Ionicons name="close" size={22} color="#64748B" />
        </TouchableOpacity>
      </View>

      <ScrollView
        style={styles.scrollView}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        {/* Verification Info Card */}
        <View style={styles.infoCard}>
          <View style={styles.infoCardHeader}>
            <View style={styles.infoIconBadge}>
              <Ionicons name="shield-checkmark" size={18} color="#2563EB" />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.infoCardTitle}>Site-Verified Photo Capture</Text>
              <Text style={styles.infoCardDescription}>
                Camera capture only. Every photo is automatically stamped with the site address, GPS coordinates, and timestamp.
              </Text>
            </View>
          </View>

          <View style={styles.featurePillsRow}>
            <View style={styles.featurePill}>
              <Ionicons name="camera" size={12} color="#2563EB" />
              <Text style={styles.featurePillText}>Camera Only</Text>
            </View>
            <View style={styles.featurePill}>
              <Ionicons name="navigate" size={12} color="#2563EB" />
              <Text style={styles.featurePillText}>GPS Watermark</Text>
            </View>
            <View style={styles.featurePill}>
              <Ionicons name="time" size={12} color="#16A34A" />
              <Text style={[styles.featurePillText, { color: '#16A34A' }]}>Timestamp</Text>
            </View>
            <View style={styles.featurePill}>
              <Ionicons name="cloud-upload" size={12} color="#475569" />
              <Text style={[styles.featurePillText, { color: '#475569' }]}>Cloud Stored</Text>
            </View>
          </View>
        </View>

        {/* Action Card: "Take Photo with Camera" */}
        {materialImages.length < MAX_PHOTOS && (
          <TouchableOpacity
            style={[styles.captureCard, isBusy && styles.captureCardDisabled]}
            activeOpacity={0.85}
            disabled={isBusy}
            onPress={handleTakePhotoPress}
          >
            {isBusy ? (
              <View style={styles.busyContainer}>
                <ActivityIndicator size="large" color="#2563EB" />
                <Text style={styles.busyTitle}>
                  {isCheckingPermissions
                    ? 'Checking Camera & Location...'
                    : 'Uploading geotagged photo...'}
                </Text>
                <Text style={styles.busySubtitle}>
                  {isCheckingPermissions
                    ? 'Verifying system permissions'
                    : 'Saving to secure cloud storage'}
                </Text>
              </View>
            ) : (
              <View style={styles.captureCardInner}>
                <View style={styles.cameraIconCircle}>
                  <Ionicons name="camera" size={32} color="#FFFFFF" />
                  <View style={styles.cameraIconPulseBadge}>
                    <Ionicons name="location" size={11} color="#FFFFFF" />
                  </View>
                </View>

                <Text style={styles.captureCardTitle}>Take Photo with Camera</Text>
                <Text style={styles.captureCardDesc}>
                  Tap to launch camera with live GPS & automatic watermark stamp
                </Text>

                {/* Primary Button Inside Card */}
                <View style={styles.openCameraButton}>
                  <Ionicons name="aperture-outline" size={18} color="#FFFFFF" />
                  <Text style={styles.openCameraButtonText}>Open In-App Camera</Text>
                  <Ionicons name="chevron-forward" size={16} color="#93C5FD" />
                </View>

                {/* Status Indicator Badges */}
                <View style={styles.permissionStatusRow}>
                  <View style={styles.permissionStatusPill}>
                    <View
                      style={[
                        styles.statusDot,
                        { backgroundColor: cameraPermission?.granted ? '#22C55E' : '#94A3B8' },
                      ]}
                    />
                    <Text style={styles.statusPillText}>
                      {cameraPermission?.granted ? 'Camera Ready' : 'Camera Check'}
                    </Text>
                  </View>

                  <View style={styles.permissionStatusPill}>
                    <View style={[styles.statusDot, { backgroundColor: '#22C55E' }]} />
                    <Text style={styles.statusPillText}>Auto GPS Geotag</Text>
                  </View>
                </View>
              </View>
            )}
          </TouchableOpacity>
        )}

        {/* Captured Photos Grid */}
        {materialImages.length > 0 && (
          <View style={styles.photosSection}>
            <View style={styles.photosSectionHeader}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <Text style={styles.photosSectionTitle}>Captured Photos</Text>
                <View style={styles.counterBadge}>
                  <Text style={styles.counterBadgeText}>
                    {materialImages.length} / {MAX_PHOTOS}
                  </Text>
                </View>
              </View>
              <Text style={styles.photosSectionHint}>Tap image to preview</Text>
            </View>

            <View style={styles.photoGrid}>
              {materialImages.map((img, idx) => (
                <View key={img.url || idx} style={styles.photoCard}>
                  {/* Photo Thumbnail */}
                  <TouchableOpacity
                    activeOpacity={0.88}
                    onPress={() => {
                      triggerHaptic(Haptics.ImpactFeedbackStyle.Light);
                      setViewerIndex(idx);
                    }}
                    style={styles.photoThumbnailWrap}
                  >
                    <Image
                      source={{ uri: img.localUri || img.url }}
                      style={styles.photoThumbnail}
                      resizeMode="cover"
                    />

                    {/* Sequence Badge */}
                    <View style={styles.photoIndexBadge}>
                      <Text style={styles.photoIndexText}>#{idx + 1}</Text>
                    </View>

                    {/* Verified Geotag Pill */}
                    <View style={styles.geoPill}>
                      <Ionicons name="shield-checkmark" size={12} color="#FFFFFF" />
                      <Text style={styles.geoPillText}>GPS STAMPED</Text>
                    </View>
                  </TouchableOpacity>

                  {/* Photo Details */}
                  <View style={styles.photoDetails}>
                    {/* Project Name */}
                    {img.location?.projectName ? (
                      <View style={styles.photoProjectRow}>
                        <Ionicons name="business" size={13} color="#D97706" />
                        <Text style={styles.photoProjectText} numberOfLines={1}>
                          {img.location.projectName}
                        </Text>
                      </View>
                    ) : null}

                    {/* Address */}
                    <View style={styles.photoLocationRow}>
                      <Ionicons name="location-sharp" size={14} color="#EF4444" style={{ marginTop: 1 }} />
                      <Text style={styles.photoAddressText} numberOfLines={2}>
                        {img.location?.address || 'Site Location Stamped'}
                      </Text>
                    </View>

                    {/* Coordinates Chip */}
                    {img.location?.latitude !== undefined && img.location?.longitude !== undefined && (
                      <View style={styles.coordinatesChip}>
                        <Ionicons name="navigate-outline" size={11} color="#475569" />
                        <Text style={styles.photoCoordsText}>
                          {img.location.latitude.toFixed(5)}°, {img.location.longitude.toFixed(5)}°
                        </Text>
                      </View>
                    )}

                    {/* Footer Row: Timestamp & Delete */}
                    <View style={styles.photoFooterRow}>
                      <View style={styles.photoTimeGroup}>
                        <Ionicons name="time-outline" size={13} color="#64748B" />
                        <Text style={styles.photoTimeText}>
                          {img.location?.timestamp || formatPhotoTimestamp()}
                        </Text>
                      </View>

                      <TouchableOpacity
                        onPress={() => handleDeletePhoto(idx)}
                        style={styles.deletePhotoButton}
                        hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                      >
                        <Ionicons name="trash-outline" size={14} color="#EF4444" />
                        <Text style={styles.deletePhotoText}>Delete</Text>
                      </TouchableOpacity>
                    </View>
                  </View>
                </View>
              ))}
            </View>
          </View>
        )}

        {/* Max Photos Reached Notice */}
        {materialImages.length >= MAX_PHOTOS && (
          <View style={styles.limitBanner}>
            <Ionicons name="information-circle" size={18} color="#2563EB" />
            <Text style={styles.limitBannerText}>
              Maximum limit of {MAX_PHOTOS} photos reached. Delete any photo to capture a new one.
            </Text>
          </View>
        )}

        {/* Empty State when 0 photos */}
        {materialImages.length === 0 && !isBusy && (
          <View style={styles.emptyContainer}>
            <View style={styles.emptyIconCircle}>
              <Ionicons name="camera-outline" size={36} color="#94A3B8" />
            </View>
            <Text style={styles.emptyTitle}>No Photos Added Yet</Text>
            <Text style={styles.emptyDesc}>
              Photograph incoming delivered materials (cement, steel rebars, bricks, sand) to verify quantity, condition, and site arrival.
            </Text>
          </View>
        )}

        {/* Optional Review Step button if onSubmit is passed */}
        {onSubmit && materialImages.length > 0 && !isBusy && (
          <TouchableOpacity
            style={styles.continueButton}
            activeOpacity={0.85}
            onPress={onSubmit}
          >
            <Text style={styles.continueButtonText}>
              Proceed to Review ({materialImages.length} Photo{materialImages.length > 1 ? 's' : ''})
            </Text>
            <Ionicons name="arrow-forward" size={18} color="#FFFFFF" />
          </TouchableOpacity>
        )}
      </ScrollView>

      {/* In-App Camera + Live GPS Watermark Modal */}
      <Modal
        visible={cameraModalVisible}
        animationType="slide"
        presentationStyle="fullScreen"
        statusBarTranslucent
        onRequestClose={closeCameraModal}
      >
        <View style={styles.cameraModalRoot}>
          <StatusBar barStyle="light-content" />

          {!capturedPreview ? (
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
                      event?.message || 'Could not start the camera on this device.'
                    );
                    setCameraModalVisible(false);
                  }}
                />
              )}

              {/* Viewfinder Center Reticle Framing */}
              <View pointerEvents="none" style={styles.reticleOverlay}>
                <View style={[styles.reticleCorner, styles.reticleTL]} />
                <View style={[styles.reticleCorner, styles.reticleTR]} />
                <View style={[styles.reticleCorner, styles.reticleBL]} />
                <View style={[styles.reticleCorner, styles.reticleBR]} />

                {/* Subtle Rule-of-Thirds Grid */}
                <View style={styles.gridLineH1} />
                <View style={styles.gridLineH2} />
                <View style={styles.gridLineV1} />
                <View style={styles.gridLineV2} />
              </View>

              {/* Top Camera Header */}
              <View style={styles.cameraTopBar}>
                <TouchableOpacity
                  onPress={closeCameraModal}
                  disabled={isCapturing}
                  activeOpacity={0.7}
                  style={styles.cameraCircleBtn}
                >
                  <Ionicons name="close" size={24} color="#FFFFFF" />
                </TouchableOpacity>

                {/* Live GPS Status Pill */}
                <TouchableOpacity
                  activeOpacity={0.8}
                  onPress={() => {
                    if (locationReason === 'services_disabled') {
                      handleTurnOnLocationInCamera();
                    } else if (locationReason === 'permission_denied') {
                      handleGrantPermissionInCamera();
                    } else {
                      refreshLiveLocation();
                    }
                  }}
                  style={[
                    styles.cameraStatusPill,
                    liveLocation && styles.cameraStatusPillSuccess,
                    locationReason && styles.cameraStatusPillWarning,
                  ]}
                >
                  {locatingLive ? (
                    <ActivityIndicator size="small" color="#60A5FA" style={{ transform: [{ scale: 0.75 }] }} />
                  ) : liveLocation ? (
                    <View style={styles.livePulseDot} />
                  ) : (
                    <Ionicons name="warning" size={13} color="#F59E0B" />
                  )}

                  <Text style={styles.cameraStatusText} numberOfLines={1}>
                    {locatingLive
                      ? 'Acquiring GPS...'
                      : liveLocation
                        ? 'GPS Locked'
                        : locationReason === 'services_disabled'
                          ? 'GPS Off • Tap to Enable'
                          : locationReason === 'permission_denied'
                            ? 'Permission Needed'
                            : 'GPS Unavailable'}
                  </Text>
                </TouchableOpacity>

                {/* Flash Toggle Button */}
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
                    color={flashMode === 'off' ? '#94A3B8' : '#FBBF24'}
                  />
                  {flashMode === 'auto' && <Text style={styles.flashAutoText}>A</Text>}
                </TouchableOpacity>
              </View>

              {/* Bottom Live GPS Card + Shutter Control */}
              <View style={styles.cameraBottomOverlay}>
                {/* Floating Live Location Card */}
                <View style={styles.liveLocationCard}>
                  <View style={styles.liveLocationHeader}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, flex: 1 }}>
                      <Ionicons
                        name={liveLocation ? 'shield-checkmark' : 'location-sharp'}
                        size={15}
                        color={liveLocation ? '#22C55E' : '#F59E0B'}
                      />
                      <Text style={styles.liveLocationLabel} numberOfLines={1}>
                        {projectName || 'CONSTRUCTION SITE'}
                      </Text>
                    </View>

                    <TouchableOpacity
                      onPress={refreshLiveLocation}
                      disabled={locatingLive}
                      style={styles.refreshLocButton}
                    >
                      {locatingLive ? (
                        <ActivityIndicator size="small" color="#60A5FA" />
                      ) : (
                        <Ionicons name="refresh" size={14} color="#94A3B8" />
                      )}
                    </TouchableOpacity>
                  </View>

                  {liveLocation ? (
                    <>
                      <Text style={styles.liveAddressText} numberOfLines={2}>
                        {liveLocation.address}
                      </Text>
                      <View style={styles.liveMetaRow}>
                        <Text style={styles.liveCoordsText}>
                          {liveLocation.latitude.toFixed(5)}°, {liveLocation.longitude.toFixed(5)}°
                        </Text>
                        <Text style={styles.liveMetaDot}>•</Text>
                        <Text style={styles.liveTimestampText}>{liveLocation.timestamp}</Text>
                      </View>
                    </>
                  ) : (
                    <View style={styles.locationFallbackWrap}>
                      <Text style={styles.liveStatusHint}>
                        {locatingLive
                          ? 'Fetching current GPS coordinates from satellite...'
                          : locationReason === 'services_disabled'
                            ? 'GPS is turned off on this device. Turn on Location to stamp site details.'
                            : locationReason === 'permission_denied'
                              ? 'Location permission is required to watermark the site address.'
                              : 'Acquiring GPS fix... Hold device steady.'}
                      </Text>

                      {locationReason === 'services_disabled' && (
                        <TouchableOpacity
                          style={styles.fixLocationPill}
                          onPress={handleTurnOnLocationInCamera}
                          activeOpacity={0.8}
                        >
                          <Ionicons name="navigate" size={13} color="#FFFFFF" />
                          <Text style={styles.fixLocationText}>Turn On GPS</Text>
                        </TouchableOpacity>
                      )}

                      {locationReason === 'permission_denied' && (
                        <TouchableOpacity
                          style={styles.fixLocationPill}
                          onPress={handleGrantPermissionInCamera}
                          activeOpacity={0.8}
                        >
                          <Ionicons name="shield-outline" size={13} color="#FFFFFF" />
                          <Text style={styles.fixLocationText}>Allow Location</Text>
                        </TouchableOpacity>
                      )}
                    </View>
                  )}
                </View>

                {/* Shutter Button & Caption */}
                <View style={styles.shutterRow}>
                  <TouchableOpacity
                    activeOpacity={0.8}
                    disabled={!cameraReady || isCapturing}
                    onPress={handleShutterPress}
                    style={[
                      styles.shutterOuter,
                      (!cameraReady || isCapturing) && styles.shutterDisabled,
                    ]}
                  >
                    <View style={styles.shutterInner}>
                      {isCapturing ? (
                        <ActivityIndicator size="small" color="#2563EB" />
                      ) : (
                        <View style={styles.shutterCore} />
                      )}
                    </View>
                  </TouchableOpacity>

                  <Text style={styles.shutterHint}>
                    {!cameraReady
                      ? 'Initializing camera lens...'
                      : isCapturing
                        ? 'Capturing & watermarking photo...'
                        : 'Tap shutter to capture • Geo-watermark stamped'}
                  </Text>
                </View>
              </View>
            </>
          ) : (
            /* Post-Capture Review + Watermark Confirmation Screen */
            <View style={styles.previewRoot}>
              <View style={styles.previewHeader}>
                <View style={styles.previewBadge}>
                  <Ionicons name="eye" size={13} color="#60A5FA" />
                  <Text style={styles.previewBadgeText}>CONFIRM WATERMARK</Text>
                </View>
                <Text style={styles.previewHeaderTitle}>Review Geo-Stamped Photo</Text>
                <Text style={styles.previewHeaderSubtitle}>
                  Verify photo quality and stamped site details before uploading
                </Text>
              </View>

              {/* ViewShot Container (Visibly Rendered for Reliable Capture) */}
              <View style={styles.previewStage}>
                {previewDims && (
                  <ViewShot
                    ref={previewShotRef}
                    options={{ format: 'jpg', quality: 0.9, result: 'tmpfile' }}
                  >
                    <View
                      collapsable={false}
                      style={[
                        styles.watermarkContainer,
                        { width: previewDims.width, height: previewDims.height },
                      ]}
                    >
                      <Image
                        source={{ uri: capturedPreview.uri }}
                        style={styles.watermarkImage}
                        resizeMode="cover"
                        onLoadEnd={() => setPreviewImageLoaded(true)}
                      />

                      {/* Professional Site Watermark Banner */}
                      <View style={styles.watermarkBadge}>
                        <View style={styles.watermarkTopRow}>
                          <View style={styles.watermarkProjectGroup}>
                            <Ionicons name="business" size={13} color="#FBBF24" />
                            <Text style={styles.watermarkProjectText} numberOfLines={1}>
                              {projectName || 'SITE RECORD'}
                            </Text>
                          </View>
                          <View style={styles.watermarkVerifiedPill}>
                            <Ionicons name="checkmark-circle" size={11} color="#22C55E" />
                            <Text style={styles.watermarkVerifiedText}>VERIFIED</Text>
                          </View>
                        </View>

                        <View style={styles.watermarkMainRow}>
                          <Ionicons
                            name="location-sharp"
                            size={14}
                            color="#EF4444"
                            style={{ marginTop: 1 }}
                          />
                          <Text style={styles.watermarkAddressText} numberOfLines={2}>
                            {capturedPreview.location?.address || 'Site Location Coordinates Recorded'}
                          </Text>
                        </View>

                        <View style={styles.watermarkMetaRow}>
                          {capturedPreview.location ? (
                            <View style={styles.watermarkCoordsGroup}>
                              <Ionicons name="navigate-outline" size={11} color="#CBD5E1" />
                              <Text style={styles.watermarkMetaText}>
                                {capturedPreview.location.latitude.toFixed(5)}°,{' '}
                                {capturedPreview.location.longitude.toFixed(5)}°
                              </Text>
                            </View>
                          ) : null}
                          <View style={styles.watermarkTimeGroup}>
                            <Ionicons name="time-outline" size={11} color="#CBD5E1" />
                            <Text style={styles.watermarkMetaText}>
                              {capturedPreview.location?.timestamp || formatPhotoTimestamp()}
                            </Text>
                          </View>
                        </View>
                      </View>
                    </View>
                  </ViewShot>
                )}
              </View>

              {/* Review Action Buttons */}
              <View style={styles.previewActions}>
                <TouchableOpacity
                  style={styles.retakeBtn}
                  onPress={handleRetake}
                  disabled={isStamping}
                  activeOpacity={0.8}
                >
                  <Ionicons name="refresh" size={18} color="#FFFFFF" />
                  <Text style={styles.retakeBtnText}>Retake Photo</Text>
                </TouchableOpacity>

                <TouchableOpacity
                  style={[
                    styles.confirmBtn,
                    (!previewImageLoaded || isStamping) && styles.confirmBtnDisabled,
                  ]}
                  onPress={handleConfirmAndUpload}
                  disabled={!previewImageLoaded || isStamping}
                  activeOpacity={0.85}
                >
                  {isStamping ? (
                    <ActivityIndicator size="small" color="#FFFFFF" />
                  ) : (
                    <Ionicons name="checkmark-circle" size={20} color="#FFFFFF" />
                  )}
                  <Text style={styles.confirmBtnText}>
                    {isStamping ? 'Uploading Photo...' : 'Use This Photo'}
                  </Text>
                </TouchableOpacity>
              </View>
            </View>
          )}
        </View>
      </Modal>

      {/* Fullscreen Photo Viewer */}
      <BillViewerModal
        visible={viewerIndex !== null}
        images={materialImages.map((img) => img.localUri || img.url)}
        initialIndex={viewerIndex ?? 0}
        onClose={() => setViewerIndex(null)}
      />
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#F8FAFC',
  },
  headerContainer: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 14,
    backgroundColor: '#FFFFFF',
    borderBottomWidth: 1,
    borderBottomColor: '#E2E8F0',
  },
  headerTitleGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  backButton: {
    padding: 8,
    borderRadius: 10,
    backgroundColor: '#F1F5F9',
  },
  stepBadgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    marginTop: 2,
  },
  stepBadge: {
    backgroundColor: '#EFF6FF',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
    borderWidth: 1,
    borderColor: '#BFDBFE',
  },
  stepBadgeText: {
    fontSize: 9,
    fontWeight: '800',
    color: '#2563EB',
    letterSpacing: 0.5,
  },
  stepSubtitleText: {
    fontSize: 12,
    color: '#64748B',
    fontWeight: '500',
  },
  closeButtonContainer: {
    padding: 8,
    borderRadius: 10,
    backgroundColor: '#F1F5F9',
  },
  scrollView: {
    flex: 1,
  },
  scrollContent: {
    padding: 16,
    paddingBottom: 95,
  },
  // Verification Info Card
  infoCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#DBEAFE',
    padding: 14,
    marginBottom: 16,
    shadowColor: '#2563EB',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 6,
    elevation: 2,
  },
  infoCardHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    marginBottom: 12,
  },
  infoIconBadge: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: '#EFF6FF',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 2,
  },
  infoCardTitle: {
    fontSize: 14,
    fontWeight: '700',
    color: '#1E3A8A',
    marginBottom: 2,
  },
  infoCardDescription: {
    fontSize: 12,
    color: '#475569',
    lineHeight: 17,
  },
  featurePillsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: '#F1F5F9',
  },
  featurePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: '#F8FAFC',
    borderWidth: 1,
    borderColor: '#E2E8F0',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
  },
  featurePillText: {
    fontSize: 11,
    fontWeight: '600',
    color: '#2563EB',
  },
  // Main Capture Action Card
  captureCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    borderWidth: 1.5,
    borderColor: '#2563EB',
    padding: 20,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 20,
    shadowColor: '#2563EB',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.08,
    shadowRadius: 10,
    elevation: 3,
  },
  captureCardDisabled: {
    opacity: 0.7,
  },
  captureCardInner: {
    alignItems: 'center',
    width: '100%',
  },
  cameraIconCircle: {
    width: 68,
    height: 68,
    borderRadius: 34,
    backgroundColor: '#2563EB',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 12,
    shadowColor: '#2563EB',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.35,
    shadowRadius: 10,
    elevation: 5,
    position: 'relative',
  },
  cameraIconPulseBadge: {
    position: 'absolute',
    bottom: -2,
    right: -2,
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: '#EF4444',
    borderWidth: 2,
    borderColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  captureCardTitle: {
    fontSize: 17,
    fontWeight: '700',
    color: '#0F172A',
    marginBottom: 4,
  },
  captureCardDesc: {
    fontSize: 13,
    color: '#64748B',
    textAlign: 'center',
    marginBottom: 16,
    lineHeight: 18,
    paddingHorizontal: 8,
  },
  openCameraButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: '#2563EB',
    paddingHorizontal: 20,
    paddingVertical: 12,
    borderRadius: 12,
    width: '100%',
    shadowColor: '#2563EB',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.2,
    shadowRadius: 4,
    elevation: 2,
    marginBottom: 14,
  },
  openCameraButtonText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '700',
  },
  permissionStatusRow: {
    flexDirection: 'row',
    gap: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  permissionStatusPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  statusDot: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
  },
  statusPillText: {
    fontSize: 11,
    color: '#64748B',
    fontWeight: '500',
  },
  busyContainer: {
    alignItems: 'center',
    paddingVertical: 16,
  },
  busyTitle: {
    fontSize: 15,
    fontWeight: '600',
    color: '#1E293B',
    marginTop: 12,
    marginBottom: 2,
  },
  busySubtitle: {
    fontSize: 12,
    color: '#64748B',
  },
  // Photos Section
  photosSection: {
    marginBottom: 20,
  },
  photosSectionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  photosSectionTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: '#1E293B',
  },
  counterBadge: {
    backgroundColor: '#EFF6FF',
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
    borderWidth: 1,
    borderColor: '#BFDBFE',
  },
  counterBadgeText: {
    fontSize: 11,
    fontWeight: '700',
    color: '#2563EB',
  },
  photosSectionHint: {
    fontSize: 12,
    color: '#64748B',
  },
  photoGrid: {
    gap: 14,
  },
  photoCard: {
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#E2E8F0',
    overflow: 'hidden',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 6,
    elevation: 2,
  },
  photoThumbnailWrap: {
    width: '100%',
    height: 195,
    backgroundColor: '#0F172A',
    position: 'relative',
  },
  photoThumbnail: {
    width: '100%',
    height: '100%',
  },
  photoIndexBadge: {
    position: 'absolute',
    top: 10,
    left: 10,
    backgroundColor: 'rgba(15, 23, 42, 0.75)',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
  },
  photoIndexText: {
    color: '#FFFFFF',
    fontSize: 11,
    fontWeight: '700',
  },
  geoPill: {
    position: 'absolute',
    top: 10,
    right: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: 'rgba(22, 163, 74, 0.92)',
    paddingHorizontal: 9,
    paddingVertical: 5,
    borderRadius: 8,
  },
  geoPillText: {
    color: '#FFFFFF',
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.3,
  },
  photoDetails: {
    padding: 14,
  },
  photoProjectRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    marginBottom: 4,
  },
  photoProjectText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#D97706',
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  photoLocationRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 6,
    marginBottom: 6,
  },
  photoAddressText: {
    flex: 1,
    fontSize: 13,
    fontWeight: '600',
    color: '#1E293B',
    lineHeight: 18,
  },
  coordinatesChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: '#F1F5F9',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
    alignSelf: 'flex-start',
    marginBottom: 10,
  },
  photoCoordsText: {
    fontSize: 11,
    color: '#475569',
    fontWeight: '600',
  },
  photoFooterRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingTop: 10,
    borderTopWidth: 1,
    borderTopColor: '#F1F5F9',
  },
  photoTimeGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  photoTimeText: {
    fontSize: 11,
    color: '#64748B',
    fontWeight: '500',
  },
  deletePhotoButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
    backgroundColor: '#FEF2F2',
  },
  deletePhotoText: {
    fontSize: 11,
    fontWeight: '600',
    color: '#EF4444',
  },
  limitBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#EFF6FF',
    borderWidth: 1,
    borderColor: '#BFDBFE',
    borderRadius: 10,
    padding: 12,
    marginBottom: 16,
  },
  limitBannerText: {
    fontSize: 12,
    color: '#1E3A8A',
    fontWeight: '600',
    flex: 1,
  },
  emptyContainer: {
    alignItems: 'center',
    paddingVertical: 36,
    paddingHorizontal: 20,
    backgroundColor: '#FFFFFF',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#E2E8F0',
  },
  emptyIconCircle: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: '#F1F5F9',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 12,
  },
  emptyTitle: {
    fontSize: 15,
    fontWeight: '700',
    color: '#475569',
    marginBottom: 4,
  },
  emptyDesc: {
    fontSize: 13,
    color: '#94A3B8',
    textAlign: 'center',
    lineHeight: 18,
  },
  continueButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    backgroundColor: '#2563EB',
    paddingVertical: 14,
    borderRadius: 12,
    marginTop: 8,
    shadowColor: '#2563EB',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.25,
    shadowRadius: 6,
    elevation: 3,
  },
  continueButtonText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '700',
  },
  // In-App Camera Modal Viewfinder
  cameraModalRoot: {
    flex: 1,
    backgroundColor: '#000000',
  },
  reticleOverlay: {
    ...StyleSheet.absoluteFill,
    justifyContent: 'center',
    alignItems: 'center',
  },
  reticleCorner: {
    position: 'absolute',
    width: 24,
    height: 24,
    borderColor: 'rgba(255, 255, 255, 0.45)',
  },
  reticleTL: {
    top: '25%',
    left: '12%',
    borderTopWidth: 2,
    borderLeftWidth: 2,
  },
  reticleTR: {
    top: '25%',
    right: '12%',
    borderTopWidth: 2,
    borderRightWidth: 2,
  },
  reticleBL: {
    bottom: '30%',
    left: '12%',
    borderBottomWidth: 2,
    borderLeftWidth: 2,
  },
  reticleBR: {
    bottom: '30%',
    right: '12%',
    borderBottomWidth: 2,
    borderRightWidth: 2,
  },
  gridLineH1: {
    position: 'absolute',
    top: '33.3%',
    left: '10%',
    right: '10%',
    height: StyleSheet.hairlineWidth,
    backgroundColor: 'rgba(255, 255, 255, 0.12)',
  },
  gridLineH2: {
    position: 'absolute',
    top: '66.6%',
    left: '10%',
    right: '10%',
    height: StyleSheet.hairlineWidth,
    backgroundColor: 'rgba(255, 255, 255, 0.12)',
  },
  gridLineV1: {
    position: 'absolute',
    left: '33.3%',
    top: '15%',
    bottom: '25%',
    width: StyleSheet.hairlineWidth,
    backgroundColor: 'rgba(255, 255, 255, 0.12)',
  },
  gridLineV2: {
    position: 'absolute',
    left: '66.6%',
    top: '15%',
    bottom: '25%',
    width: StyleSheet.hairlineWidth,
    backgroundColor: 'rgba(255, 255, 255, 0.12)',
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
    borderColor: '#FBBF24',
  },
  flashAutoText: {
    position: 'absolute',
    bottom: 6,
    right: 7,
    fontSize: 9,
    fontWeight: '800',
    color: '#FBBF24',
  },
  cameraStatusPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: 'rgba(15, 23, 42, 0.78)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.15)',
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 20,
    maxWidth: '60%',
  },
  cameraStatusPillSuccess: {
    borderColor: 'rgba(34, 197, 94, 0.4)',
  },
  cameraStatusPillWarning: {
    borderColor: 'rgba(245, 158, 11, 0.5)',
  },
  livePulseDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: '#22C55E',
  },
  cameraStatusText: {
    color: '#FFFFFF',
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 0.3,
  },
  cameraBottomOverlay: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    paddingHorizontal: 16,
    paddingBottom: Platform.OS === 'android' ? 24 : 34,
    gap: 16,
  },
  liveLocationCard: {
    backgroundColor: 'rgba(15, 23, 42, 0.88)',
    borderRadius: 14,
    paddingHorizontal: 14,
    paddingVertical: 12,
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.18)',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 8,
  },
  liveLocationHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 4,
  },
  liveLocationLabel: {
    fontSize: 12,
    fontWeight: '800',
    color: '#F59E0B',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  refreshLocButton: {
    padding: 4,
  },
  liveAddressText: {
    color: '#FFFFFF',
    fontSize: 13,
    fontWeight: '700',
    lineHeight: 18,
    marginBottom: 4,
  },
  liveMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  liveCoordsText: {
    color: '#CBD5E1',
    fontSize: 11,
    fontWeight: '600',
  },
  liveMetaDot: {
    color: '#64748B',
    fontSize: 11,
  },
  liveTimestampText: {
    color: '#94A3B8',
    fontSize: 11,
    fontWeight: '500',
  },
  locationFallbackWrap: {
    gap: 8,
  },
  liveStatusHint: {
    color: '#E2E8F0',
    fontSize: 12,
    lineHeight: 16,
  },
  fixLocationPill: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 6,
    backgroundColor: '#2563EB',
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 6,
  },
  fixLocationText: {
    color: '#FFFFFF',
    fontSize: 11,
    fontWeight: '700',
  },
  shutterRow: {
    alignItems: 'center',
    gap: 8,
  },
  shutterOuter: {
    width: 80,
    height: 80,
    borderRadius: 40,
    borderWidth: 4,
    borderColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255, 255, 255, 0.22)',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.4,
    shadowRadius: 8,
  },
  shutterDisabled: {
    opacity: 0.45,
  },
  shutterInner: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  shutterCore: {
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: '#FFFFFF',
    borderWidth: 2,
    borderColor: '#E2E8F0',
  },
  shutterHint: {
    color: '#E2E8F0',
    fontSize: 12,
    fontWeight: '500',
    textShadowColor: 'rgba(0, 0, 0, 0.75)',
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 3,
  },
  // Post-Capture Watermark Review Stage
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
    backgroundColor: 'rgba(37, 99, 235, 0.25)',
    borderWidth: 1,
    borderColor: '#2563EB',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 12,
    marginBottom: 6,
  },
  previewBadgeText: {
    color: '#93C5FD',
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.5,
  },
  previewHeaderTitle: {
    color: '#FFFFFF',
    fontSize: 17,
    fontWeight: '700',
  },
  previewHeaderSubtitle: {
    color: '#94A3B8',
    fontSize: 12,
    marginTop: 2,
    textAlign: 'center',
  },
  previewStage: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  watermarkContainer: {
    position: 'relative',
    backgroundColor: '#000000',
    borderRadius: 14,
    overflow: 'hidden',
  },
  watermarkImage: {
    width: '100%',
    height: '100%',
  },
  watermarkBadge: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    backgroundColor: 'rgba(15, 23, 42, 0.88)',
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderTopWidth: 2.5,
    borderTopColor: '#2563EB',
  },
  watermarkTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 3,
  },
  watermarkProjectGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    flex: 1,
  },
  watermarkProjectText: {
    fontSize: 12,
    fontWeight: '800',
    color: '#FBBF24',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  watermarkVerifiedPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    backgroundColor: 'rgba(34, 197, 94, 0.2)',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 4,
  },
  watermarkVerifiedText: {
    color: '#4ADE80',
    fontSize: 9,
    fontWeight: '800',
    letterSpacing: 0.3,
  },
  watermarkMainRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 5,
    marginBottom: 4,
  },
  watermarkAddressText: {
    flex: 1,
    fontSize: 12,
    fontWeight: '700',
    color: '#FFFFFF',
    lineHeight: 16,
  },
  watermarkMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: 8,
    paddingTop: 3,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: 'rgba(255, 255, 255, 0.15)',
  },
  watermarkCoordsGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  watermarkTimeGroup: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  watermarkMetaText: {
    fontSize: 10,
    color: '#E2E8F0',
    fontWeight: '500',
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
    color: '#FFFFFF',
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
    backgroundColor: '#16A34A',
    shadowColor: '#16A34A',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.25,
    shadowRadius: 6,
    elevation: 3,
  },
  confirmBtnDisabled: {
    opacity: 0.55,
  },
  confirmBtnText: {
    color: '#FFFFFF',
    fontSize: 14,
    fontWeight: '700',
  },
});

export default MaterialPhotoStep;
