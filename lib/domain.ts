// API base URL.
// Production builds use https://xsite.tech. For local development, set
// EXPO_PUBLIC_API_URL in .env.local (e.g. http://192.168.1.10:8080).
const rawDomain = process.env.EXPO_PUBLIC_API_URL || "https://xsite.tech";

// No trailing slash, so `${domain}/api/...` works
export const domain = rawDomain.replace(/\/+$/, "");

// With trailing slash, for axios baseURL
export const API_BASE_URL = domain + "/";
