import axios from 'axios';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { API_BASE_URL } from '@/lib/domain';

// The signed-in user's token, issued by /api/login or /api/password.
// Kept in memory so every request (and getAuthHeaders) can read it synchronously,
// and persisted under AUTH_TOKEN_KEY so it survives app restarts.
export const AUTH_TOKEN_KEY = 'auth_token';
let authToken: string | null = null;
let tokenTouched = false; // set/cleared during this run, so the startup load must not overwrite it

// Load the saved token once at startup; requests wait for this before sending
const initialLoad: Promise<void> = AsyncStorage.getItem(AUTH_TOKEN_KEY)
  .then((saved) => {
    if (!tokenTouched) authToken = saved;
  })
  .catch(() => {});

// Called whenever the API rejects the token (revoked, user removed, etc.)
let onUnauthorized: (() => void) | null = null;

export const setAuthToken = async (token: string) => {
  tokenTouched = true;
  authToken = token;
  await AsyncStorage.setItem(AUTH_TOKEN_KEY, token);
};

export const clearAuthToken = async () => {
  tokenTouched = true;
  authToken = null;
  await AsyncStorage.removeItem(AUTH_TOKEN_KEY);
};

// Load the saved token into memory. Call once at startup before any API call.
export const loadAuthToken = async (): Promise<string | null> => {
  await initialLoad;
  if (!tokenTouched) {
    authToken = await AsyncStorage.getItem(AUTH_TOKEN_KEY);
  }
  return authToken;
};

export const getAuthToken = () => authToken;

export const setUnauthorizedHandler = (handler: (() => void) | null) => {
  onUnauthorized = handler;
};

const apiClient = axios.create({
  baseURL: API_BASE_URL,
  timeout: 15000,
  headers: {
    'Content-Type': 'application/json',
  },
});

apiClient.interceptors.request.use(
  async (config: any) => {
    await initialLoad;

    // Block calls built with a missing id (e.g. /api/project?id=undefined)
    if (config.url && config.url.includes('undefined')) {
      console.error('❌ API call blocked: URL contains undefined parameter', config.url);
      return Promise.reject(new Error(`API call blocked: URL contains undefined parameter (${config.url})`));
    }

    config.headers = config.headers || {};
    // Sign-in calls (findUser, OTP, password, login) run before a token exists
    if (authToken) {
      config.headers.Authorization = `Bearer ${authToken}`;
    }
    if (typeof document === 'undefined') {
      config.headers['X-App-Version'] = '1.0.0';
      config.headers['X-Platform'] = 'mobile';
    } else {
      // Browsers refuse the whole request if it has a header the API's CORS list doesn't name
      delete config.headers['Cache-Control'];
      delete config.headers['Pragma'];
      delete config.headers['Expires'];
    }

    return config;
  },
  (error: any) => Promise.reject(error)
);

apiClient.interceptors.response.use(
  (response: any) => response,
  (error: any) => {
    const status = error.response?.status;
    const url = error.config?.url;

    if (status === 401 && authToken) {
      // Token no longer accepted: sign the user out
      console.warn(`🚫 401 from ${url} - signing out`);
      onUnauthorized?.();
    } else if (status === 404) {
      // 404s are often expected (e.g. checking if a contractor exists)
      console.log(`📝 API Not Found (404): ${url}`, error.response?.data?.message || '');
    } else if (status >= 500) {
      console.error(`🔥 Server Error (${status}): ${url}`, error.response?.data);
    } else if (status) {
      console.warn(`⚠️ API Error: ${status} ${url}`, error.response?.data);
    }

    return Promise.reject(error);
  }
);

// Headers for fetch() calls
export const getAuthHeaders = (): Record<string, string> => {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'X-App-Version': '1.0.0',
    'X-Platform': 'mobile',
  };
  if (authToken) {
    headers.Authorization = `Bearer ${authToken}`;
  }
  return headers;
};

export default apiClient;
