import { Linking, Platform } from 'react-native';
import * as Location from 'expo-location';
import * as ImageManipulator from 'expo-image-manipulator';
import apiClient from './axiosConfig';

export interface LocationData {
  latitude: number;
  longitude: number;
  address: string;
  timestamp: string;
  projectName?: string;
}

export type LocationUnavailableReason =
  | 'permission_denied'
  | 'services_disabled'
  | 'unavailable';

export interface LocationFetchResult {
  location: LocationData | null;
  reason?: LocationUnavailableReason;
  canAskAgain?: boolean;
}

export interface MaterialSiteImage {
  url: string;
  publicId?: string;
  uploadedAt?: string;
  localUri?: string;
  location?: LocationData;
}

const MAX_UPLOAD_WIDTH = 1600;
const STAGING_MAX_WIDTH = 1200;
const UPLOAD_COMPRESSION = 0.78;
const STAGING_COMPRESSION = 0.85;
const GPS_TIMEOUT_MS = 7000;
const GEOCODE_TIMEOUT_MS = 4000;

/** Formats the date/time watermark printed on captured material site photos. */
export const formatPhotoTimestamp = (date: Date = new Date()): string => {
  const datePart = date.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
  const timePart = date.toLocaleTimeString('en-IN', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  });
  return `${datePart}, ${timePart}`;
};

const withTimeout = <T>(promise: Promise<T>, ms: number, fallback: T): Promise<T> => {
  return new Promise((resolve) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (!settled) {
        settled = true;
        resolve(fallback);
      }
    }, ms);

    promise
      .then((value) => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          resolve(value);
        }
      })
      .catch(() => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          resolve(fallback);
        }
      });
  });
};

const formatCoordinatesFallback = (latitude: number, longitude: number): string => {
  const latDir = latitude >= 0 ? '° N' : '° S';
  const lngDir = longitude >= 0 ? '° E' : '° W';
  return `${Math.abs(latitude).toFixed(5)}${latDir}, ${Math.abs(longitude).toFixed(5)}${lngDir}`;
};

/**
 * Prompts the user to enable device location services (GPS).
 * On Android, triggers the Google Play Services system prompt to enable GPS with one tap.
 * Returns true if services are now enabled, false otherwise.
 */
export const enableDeviceLocationServices = async (): Promise<boolean> => {
  try {
    const isEnabled = await Location.hasServicesEnabledAsync().catch(() => true);
    if (isEnabled) return true;

    if (Platform.OS === 'android') {
      try {
        await Location.enableNetworkProviderAsync();
        return await Location.hasServicesEnabledAsync().catch(() => true);
      } catch {
        // User dismissed Google Play Services prompt or unsupported
      }
    }
    return false;
  } catch {
    return false;
  }
};

/**
 * Directs the user to the device Location settings page (or app settings)
 * so they can toggle GPS hardware on.
 */
export const openLocationSettings = async (): Promise<void> => {
  if (Platform.OS === 'android') {
    try {
      await Linking.sendIntent('android.settings.LOCATION_SOURCE_SETTINGS');
      return;
    } catch {
      // Intent failed, fall through to app settings
    }
  }
  await Linking.openSettings().catch(() => {});
};

/**
 * Requests location permission and retrieves GPS coordinates with reverse-geocoded address.
 * Never throws or hangs indefinitely if GPS hardware is slow or unavailable.
 */
export const getCurrentLocationWithStatus = async (
  projectName?: string
): Promise<LocationFetchResult> => {
  try {
    const servicesEnabled = await Location.hasServicesEnabledAsync().catch(() => true);
    if (!servicesEnabled) {
      return { location: null, reason: 'services_disabled' };
    }

    const permission = await Location.requestForegroundPermissionsAsync();
    if (permission.status !== 'granted') {
      return {
        location: null,
        reason: 'permission_denied',
        canAskAgain: permission.canAskAgain,
      };
    }

    let pos = await withTimeout<Location.LocationObject | null>(
      Location.getCurrentPositionAsync({
        accuracy: Location.Accuracy.Balanced,
      }),
      GPS_TIMEOUT_MS,
      null
    );

    if (!pos) {
      pos = await Location.getLastKnownPositionAsync({
        maxAge: 10 * 60 * 1000,
      }).catch(() => null);
    }

    if (!pos) {
      pos = await Location.getLastKnownPositionAsync().catch(() => null);
    }

    if (!pos) {
      return { location: null, reason: 'unavailable' };
    }

    const { latitude, longitude } = pos.coords;
    let address = '';

    try {
      const geocode = await withTimeout<Location.LocationGeocodedAddress[]>(
        Location.reverseGeocodeAsync({ latitude, longitude }),
        GEOCODE_TIMEOUT_MS,
        []
      );

      if (geocode && geocode.length > 0) {
        const g = geocode[0];
        const parts = [
          g.name && g.name !== g.street ? g.name : null,
          g.street,
          g.district || g.subregion,
          g.city,
          g.region,
          g.postalCode,
        ].filter(Boolean);
        address = Array.from(new Set(parts)).join(', ');
      }
    } catch (geoError) {
      console.warn('Reverse geocoding failed:', geoError);
    }

    if (!address) {
      address = formatCoordinatesFallback(latitude, longitude);
    }

    return {
      location: {
        latitude,
        longitude,
        address,
        timestamp: formatPhotoTimestamp(),
        projectName,
      },
    };
  } catch (error) {
    console.error('Error fetching GPS location:', error);
    return { location: null, reason: 'unavailable' };
  }
};

/** Backwards-compatible helper returning only the resolved location or null. */
export const getCurrentLocation = async (projectName?: string): Promise<LocationData | null> => {
  const result = await getCurrentLocationWithStatus(projectName);
  return result.location;
};

/**
 * Downscales a raw camera photo before rendering it into `<Image>` / `<ViewShot>`,
 * keeping Android bitmap memory low so watermarking cannot trigger OOM kills.
 */
export const resizeCapturedPhoto = async (
  uri: string
): Promise<{ uri: string; width: number; height: number }> => {
  const result = await ImageManipulator.manipulateAsync(
    uri,
    [{ resize: { width: STAGING_MAX_WIDTH } }],
    {
      compress: STAGING_COMPRESSION,
      format: ImageManipulator.SaveFormat.JPEG,
    }
  );
  return {
    uri: result.uri,
    width: result.width,
    height: result.height,
  };
};

/**
 * Compresses and uploads the geotagged material photo to Cloudinary
 * via `/api/material/bill-upload` (`material-photos` folder).
 */
export const uploadMaterialSiteImage = async (
  uri: string,
  location?: LocationData | null,
  knownWidth?: number
): Promise<MaterialSiteImage> => {
  const actions: ImageManipulator.Action[] =
    typeof knownWidth === 'number' && knownWidth > 0 && knownWidth <= MAX_UPLOAD_WIDTH
      ? []
      : [{ resize: { width: MAX_UPLOAD_WIDTH } }];

  const processed = await ImageManipulator.manipulateAsync(uri, actions, {
    compress: UPLOAD_COMPRESSION,
    format: ImageManipulator.SaveFormat.JPEG,
  });

  const form = new FormData();
  form.append('file', {
    uri: processed.uri,
    name: `material-${Date.now()}.jpg`,
    type: 'image/jpeg',
  } as any);
  form.append('folder', 'material-photos');

  const res = await apiClient.post('/api/material/bill-upload', form, {
    headers: { 'Content-Type': 'multipart/form-data' },
    timeout: 60000,
  });

  const data = (res.data as any)?.data;
  if (!data?.url) {
    throw new Error((res.data as any)?.message || 'Failed to upload photo. Please try again.');
  }

  return {
    url: data.url,
    publicId: data.publicId,
    uploadedAt: data.uploadedAt,
    localUri: processed.uri,
    location: location || undefined,
  };
};
