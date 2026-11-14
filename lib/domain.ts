// const rawDomain = "https://xsite.tech";
const rawDomain = "http://192.168.31.159:8080";

// No trailing slash, so `${domain}/api/...` works
export const domain = rawDomain.replace(/\/+$/, "");

// With trailing slash, for axios baseURL
export const API_BASE_URL = domain + "/"; 