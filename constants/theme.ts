import { Platform } from 'react-native';

// ─── Design system ──────────────────────────────────────────────────────────
// One semantic palette with light and dark values. The app follows the phone's
// appearance setting (there is deliberately no in-app switch). Screens read
// colours through `Colors` and build styles with `themed(...)`, so both always
// resolve to the active appearance.

export type ColorScheme = 'light' | 'dark';

const light = {
  // Brand
  primary:         '#2F6DAA', // fills: buttons, selected states, progress
  primaryText:     '#24578A', // brand-coloured text and icons on surfaces
  primaryDark:     '#24578A', // pressed fills
  primaryLight:    '#E6F0FA', // tinted backgrounds
  primaryBorder:   '#C4DAF1',
  onPrimary:       '#FFFFFF', // text and icons on brand fills

  // Surfaces (ascending elevation)
  background:      '#F5F7FA',
  surface:         '#FFFFFF',
  surfaceElevated: '#FFFFFF', // sheets, modals, menus
  fill:            '#EEF2F7', // tracks, segmented controls, pressed rows
  fillStrong:      '#E3E9F1',
  overlay:         'rgba(15, 23, 42, 0.45)', // modal scrim

  // Text
  textPrimary:     '#14202E',
  textSecondary:   '#5B6878',
  textTertiary:    '#687485',
  textInverse:     '#FFFFFF',

  // Lines
  border:          '#DFE5EC',
  borderLight:     '#EDF1F5',
  separator:       '#E6EBF1',

  // Status
  success:         '#12A06B',
  successText:     '#0B7350',
  successLight:    '#E8F7F0',
  successBorder:   '#BDE8D4',
  warning:         '#C27E05',
  warningText:     '#9A5B05',
  warningLight:    '#FFF6E3',
  warningBorder:   '#F6DDA6',
  error:           '#E0453A',
  errorText:       '#B4271D',
  errorLight:      '#FDECEB',
  errorBorder:     '#F7C9C5',

  // Accents (categories, charts)
  purple:          '#7C4DDB',
  purpleText:      '#6D3FD0',
  purpleLight:     '#F2EDFD',
  purpleBorder:    '#DCCFF8',
  orange:          '#E8661A',
  orangeText:      '#B34C0C',
  orangeLight:     '#FFF1E6',
  orangeBorder:    '#FBD3B5',
  teal:            '#0E9A92',
  tealText:        '#0B7A74',
  tealLight:       '#E5F6F5',
  tealBorder:      '#B5E6E2',
  pink:            '#D63384',
  pinkText:        '#B8266E',
  pinkLight:       '#FCEBF3',
  pinkBorder:      '#F5C4DC',

  shadow:          '#0F172A',
};

export type Palette = typeof light;

const dark: Palette = {
  primary:         '#3576B5',
  primaryText:     '#8EBDEA',
  primaryDark:     '#2C659C',
  primaryLight:    '#15263A',
  primaryBorder:   '#24405E',
  onPrimary:       '#FFFFFF',

  background:      '#0B0F14',
  surface:         '#141A21',
  surfaceElevated: '#1B222B',
  fill:            '#1F2731',
  fillStrong:      '#29323E',
  overlay:         'rgba(0, 0, 0, 0.6)',

  textPrimary:     '#E9EEF4',
  textSecondary:   '#9AA6B5',
  textTertiary:    '#7F8B9A',
  textInverse:     '#0B0F14',

  border:          '#28303B',
  borderLight:     '#1E252E',
  separator:       '#222A34',

  success:         '#2FBF85',
  successText:     '#5AD6A2',
  successLight:    '#0F2A20',
  successBorder:   '#1C4A37',
  warning:         '#F0B13A',
  warningText:     '#F5C566',
  warningLight:    '#2D2410',
  warningBorder:   '#4D3D16',
  error:           '#F0665C',
  errorText:       '#F69A93',
  errorLight:      '#2E1615',
  errorBorder:     '#542624',

  purple:          '#9F7AEA',
  purpleText:      '#B79CF7',
  purpleLight:     '#221B36',
  purpleBorder:    '#3A2E5C',
  orange:          '#F08A45',
  orangeText:      '#F5A266',
  orangeLight:     '#2D1E12',
  orangeBorder:    '#4D3320',
  teal:            '#2DBDB2',
  tealText:        '#5CD3C8',
  tealLight:       '#0F2826',
  tealBorder:      '#1D4744',
  pink:            '#E86AA6',
  pinkText:        '#F28CBE',
  pinkLight:       '#2E1623',
  pinkBorder:      '#55283F',

  shadow:          '#000000',
};

const palettes: Record<ColorScheme, Palette> = { light, dark };

// The active appearance. The app is light-only: it ignores the phone's dark
// mode setting. (The dark palette above is kept for a possible future switch;
// to follow the phone again, read Appearance.getColorScheme() here and in ThemeRoot.)
let currentScheme: ColorScheme = 'light';

export const getColorScheme = (): ColorScheme => currentScheme;
export const setColorScheme = (scheme: ColorScheme) => {
  currentScheme = scheme;
};
export const getPalette = (scheme: ColorScheme = currentScheme): Palette => palettes[scheme];

// Legacy expo-template keys, still read by a few components
const legacy = {
  light: {
    text: light.textPrimary,
    background: light.background,
    tint: light.primary,
    icon: light.textSecondary,
    tabIconDefault: light.textTertiary,
    tabIconSelected: light.primary,
  },
  dark: {
    text: dark.textPrimary,
    background: dark.background,
    tint: dark.primaryText,
    icon: dark.textSecondary,
    tabIconDefault: dark.textTertiary,
    tabIconSelected: dark.primaryText,
  },
};

type ColorsShape = Palette & typeof legacy;

const readColor = (key: string) =>
  key in legacy ? legacy[key as keyof typeof legacy] : palettes[currentScheme][key as keyof Palette];

/** The active palette. Read it at render time (or inside `themed`), never copy it into a module constant. */
export const Colors = new Proxy({} as ColorsShape, {
  get: (_t, key: string) => readColor(key),
  has: (_t, key) => key in light || key in legacy,
  ownKeys: () => [...Object.keys(light), ...Object.keys(legacy)],
  getOwnPropertyDescriptor: (_t, key: string) => ({ enumerable: true, configurable: true, value: readColor(key) }),
});

/**
 * Builds a value (usually a StyleSheet, or a map of colours) once per
 * appearance and always returns the one for the active appearance.
 *
 *   const styles = themed(() => StyleSheet.create({ card: { backgroundColor: Colors.surface } }));
 */
export function themed<T extends object>(factory: () => T): T {
  const cache: Partial<Record<ColorScheme, T>> = {};
  const resolve = (): T => {
    if (!cache[currentScheme]) cache[currentScheme] = factory();
    return cache[currentScheme] as T;
  };
  const target = (Array.isArray(resolve()) ? [] : {}) as T;
  return new Proxy(target, {
    get: (_t, prop) => {
      const value = Reflect.get(resolve(), prop);
      return typeof value === 'function' ? value.bind(resolve()) : value;
    },
    has: (_t, prop) => prop in resolve(),
    ownKeys: () => Reflect.ownKeys(resolve()),
    getOwnPropertyDescriptor: (_t, prop) => {
      const desc = Reflect.getOwnPropertyDescriptor(resolve(), prop);
      if (desc && prop !== 'length') desc.configurable = true;
      return desc;
    },
  });
}

// ─── Typography ─────────────────────────────────────────────────────────────
// System font (San Francisco / Roboto), as Apple recommends for interface text.
// The scale sits where Apple's iOS text styles and golden-ratio steps from a
// 17pt body coincide. Line height tightens as size grows.

export const Type = {
  largeTitle: { fontSize: 34, lineHeight: 41, fontWeight: '700' as const, letterSpacing: -0.4 },
  title1:     { fontSize: 28, lineHeight: 34, fontWeight: '700' as const, letterSpacing: -0.35 },
  title2:     { fontSize: 22, lineHeight: 28, fontWeight: '700' as const, letterSpacing: -0.26 },
  title3:     { fontSize: 19, lineHeight: 24, fontWeight: '600' as const, letterSpacing: -0.2 },
  headline:   { fontSize: 17, lineHeight: 22, fontWeight: '600' as const, letterSpacing: -0.4 },
  body:       { fontSize: 17, lineHeight: 24, fontWeight: '400' as const, letterSpacing: -0.4 },
  callout:    { fontSize: 16, lineHeight: 21, fontWeight: '400' as const, letterSpacing: -0.3 },
  subhead:    { fontSize: 15, lineHeight: 20, fontWeight: '400' as const, letterSpacing: -0.2 },
  footnote:   { fontSize: 13, lineHeight: 18, fontWeight: '400' as const, letterSpacing: -0.08 },
  caption1:   { fontSize: 12, lineHeight: 16, fontWeight: '400' as const, letterSpacing: 0 },
  caption2:   { fontSize: 11, lineHeight: 13, fontWeight: '400' as const, letterSpacing: 0.06 },
};

// ─── Spacing ────────────────────────────────────────────────────────────────
// 16pt base, scaled up and down in consistent steps.

export const Spacing = {
  xxs:  4,
  xs:   6,
  sm:   10,
  md:   16,
  lg:   26,
  xl:   42,
  xxl:  68,
};

export const Radius = {
  sm:   8,
  md:   12,
  lg:   16,
  xl:   20,
  xxl:  24,
  full: 999,
};

export const Shadow = themed(() => ({
  sm: {
    shadowColor:   Colors.shadow,
    shadowOffset:  { width: 0, height: 1 },
    shadowOpacity: currentScheme === 'dark' ? 0.3 : 0.04,
    shadowRadius:  4,
    elevation:     2,
  },
  md: {
    shadowColor:   Colors.shadow,
    shadowOffset:  { width: 0, height: 4 },
    shadowOpacity: currentScheme === 'dark' ? 0.35 : 0.06,
    shadowRadius:  10,
    elevation:     4,
  },
  lg: {
    shadowColor:   Colors.shadow,
    shadowOffset:  { width: 0, height: 8 },
    shadowOpacity: currentScheme === 'dark' ? 0.4 : 0.08,
    shadowRadius:  20,
    elevation:     8,
  },
}));

export const Fonts = Platform.select({
  ios: {
    sans:    'system-ui',
    serif:   'ui-serif',
    rounded: 'ui-rounded',
    mono:    'ui-monospace',
  },
  default: {
    sans:    'normal',
    serif:   'serif',
    rounded: 'normal',
    mono:    'monospace',
  },
  web: {
    sans:    "system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif",
    serif:   "Georgia, 'Times New Roman', serif",
    rounded: "'SF Pro Rounded', 'Hiragino Maru Gothic ProN', Meiryo, 'MS PGothic', sans-serif",
    mono:    "SFMono-Regular, Menlo, Monaco, Consolas, 'Liberation Mono', 'Courier New', monospace",
  },
});
