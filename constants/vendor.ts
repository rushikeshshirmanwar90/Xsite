// Vendor (shop) sign-up and profile options. Keep these in step with the API:
//   categories → real-estate-apis/lib/services/vendorService.ts VENDOR_CATEGORIES
//   states     → real-estate-apis/lib/utils/gstin.ts GST_STATE_CODES
// The API refuses anything not in its lists, so a mismatch shows up as a clear error.

export const VENDOR_CATEGORIES = [
  'Cement',
  'Aggregates',
  'Bricks & Blocks',
  'Steel',
  'Chemicals',
  'Wood & Plywood',
  'Plumbing',
  'Electrical',
  'Tiles & Stone',
  'Paints',
  'Hardware',
  'Roofing',
  'Glass & Aluminium',
  'Tools & Safety',
] as const;

export type VendorCategory = (typeof VENDOR_CATEGORIES)[number];

/** The 28 states and 8 union territories, as the API names them */
export const INDIAN_STATES = [
  'Andaman and Nicobar Islands',
  'Andhra Pradesh',
  'Arunachal Pradesh',
  'Assam',
  'Bihar',
  'Chandigarh',
  'Chhattisgarh',
  'Dadra and Nagar Haveli and Daman and Diu',
  'Delhi',
  'Goa',
  'Gujarat',
  'Haryana',
  'Himachal Pradesh',
  'Jammu and Kashmir',
  'Jharkhand',
  'Karnataka',
  'Kerala',
  'Ladakh',
  'Lakshadweep',
  'Madhya Pradesh',
  'Maharashtra',
  'Manipur',
  'Meghalaya',
  'Mizoram',
  'Nagaland',
  'Odisha',
  'Puducherry',
  'Punjab',
  'Rajasthan',
  'Sikkim',
  'Tamil Nadu',
  'Telangana',
  'Tripura',
  'Uttar Pradesh',
  'Uttarakhand',
  'West Bengal',
] as const;

// Names phone geocoders sometimes use for a state
const STATE_ALIASES: Record<string, string> = {
  'nct of delhi': 'Delhi',
  'national capital territory of delhi': 'Delhi',
  orissa: 'Odisha',
  pondicherry: 'Puducherry',
  uttaranchal: 'Uttarakhand',
  'andaman & nicobar islands': 'Andaman and Nicobar Islands',
  'jammu & kashmir': 'Jammu and Kashmir',
  'dadra and nagar haveli': 'Dadra and Nagar Haveli and Daman and Diu',
  'daman and diu': 'Dadra and Nagar Haveli and Daman and Diu',
};

/** Matches a state name from the phone's geocoder to the list above, or null. */
export const matchIndianState = (name?: string | null): string | null => {
  if (!name) return null;
  const wanted = name.trim().replace(/\s+/g, ' ').toLowerCase();
  return INDIAN_STATES.find((s) => s.toLowerCase() === wanted) ?? STATE_ALIASES[wanted] ?? null;
};

/** Quick choices for how far the shop delivers; 15 km is the default (plan step 2) */
export const DELIVERY_RADIUS_OPTIONS = [5, 10, 15, 25, 50] as const;
export const DEFAULT_DELIVERY_RADIUS_KM = 15;

/** Shape check only; the API also checks the last (check) character and the state code */
export const GSTIN_FORMAT = /^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;

/** Icon for each product category (Stock tab grid, catalogue) */
export const CATEGORY_ICONS: Record<VendorCategory, string> = {
  Cement: 'cube-outline',
  Aggregates: 'layers-outline',
  'Bricks & Blocks': 'grid-outline',
  Steel: 'barbell-outline',
  Chemicals: 'flask-outline',
  'Wood & Plywood': 'leaf-outline',
  Plumbing: 'water-outline',
  Electrical: 'flash-outline',
  'Tiles & Stone': 'apps-outline',
  Paints: 'color-palette-outline',
  Hardware: 'hammer-outline',
  Roofing: 'home-outline',
  'Glass & Aluminium': 'albums-outline',
  'Tools & Safety': 'construct-outline',
};

/** GST rates a product can have (the API accepts only these) */
export const GST_RATES = [0, 5, 12, 18, 40] as const;

/** Units a product can be counted in (the app's material units) */
export const MATERIAL_UNITS = ['bags', 'kg', 'pieces', 'brass', 'cubic feet', 'cubic meter', 'liters', 'boxes', 'sqft', 'meter', 'sheets', 'tons'] as const;
