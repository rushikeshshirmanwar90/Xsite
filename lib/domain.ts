import Constants from "expo-constants";

// Where the app finds the Xsite API, in order:
//   1. EXPO_PUBLIC_API_URL from .env, if set (e.g. a staging server)
//   2. In development: the computer running `npx expo start`, on port 8080
//      (the API's `npm run dev` port). Expo already knows that computer's LAN
//      address, so this keeps working when the router hands it a new IP.
//   3. Production: https://xsite.tech
const PRODUCTION_API = "http://10.232.157.135:8080";
const DEV_API_PORT = 8080;

const devServerApi = (): string | null => {
  if (!__DEV__) return null;
  // e.g. "192.168.31.13:8081" — the Metro bundler's host and port
  const hostUri = Constants.expoConfig?.hostUri;
  const host = hostUri?.split(":")[0];
  // Only a LAN IP or localhost also runs the API; a tunnel host (expo start --tunnel) doesn't
  if (!host || !/^(\d{1,3}(\.\d{1,3}){3}|localhost)$/.test(host)) return null;
  return `http://${host}:${DEV_API_PORT}`;
};

const rawDomain = process.env.EXPO_PUBLIC_API_URL || devServerApi() || PRODUCTION_API;

// No trailing slash, so `${domain}/api/...` works
export const domain = rawDomain.replace(/\/+$/, "");

// With trailing slash, for axios baseURL
export const API_BASE_URL = domain + "/";

if (__DEV__) console.log(`[Xsite] API: ${domain}`);
