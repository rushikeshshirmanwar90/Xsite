import Constants from "expo-constants";

// const rawDomain = "https://xsite.tech";
const rawDomain = "http://192.168.31.131:8080";

// While developing, the API runs on the same computer as Expo, and that computer's
// address changes with the Wi-Fi. Use the address the app itself was loaded from.
const isLocal = /^http:\/\/(192\.168|10|172)\./.test(rawDomain);
const appHost = () =>
  typeof window !== "undefined" && window.location?.hostname
    ? window.location.hostname // web
    : Constants.expoConfig?.hostUri?.split(":")[0]; // phone
const devHost = __DEV__ && isLocal ? appHost() : undefined;
const activeDomain = devHost ? rawDomain.replace(/\/\/[^:/]+/, `//${devHost}`) : rawDomain;

// No trailing slash, so `${domain}/api/...` works
export const domain = activeDomain.replace(/\/+$/, "");

// With trailing slash, for axios baseURL
export const API_BASE_URL = domain + "/";