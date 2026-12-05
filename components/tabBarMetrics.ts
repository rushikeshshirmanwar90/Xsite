import { useSafeAreaInsets } from 'react-native-safe-area-context';

// Sizes shared by the floating tab bar, its raised Add button and the Reports menu.
// Golden-ratio steps (φ ≈ 1.618): 10 · 16 · 26 · 42 · 68, and 21 · 34 · 55.

export const TAB_BAR_HEIGHT = 68;   // icon + label + active underline
export const TAB_BAR_SIDE = 16;
export const TAB_BAR_RADIUS = 26;
export const TAB_BAR_FAB_SIZE = 55; // raised centre Add button
export const TAB_BAR_FAB_RISE = 21; // how far the Add button stands above the bar

/** Distance from the screen bottom to the bar's bottom edge. */
export const tabBarBottom = (insetBottom: number) => Math.max(insetBottom, 10);

/** Space content must leave at the bottom so the floating bar never covers it. */
export const useTabBarSpace = () => {
  const insets = useSafeAreaInsets();
  return TAB_BAR_HEIGHT + tabBarBottom(insets.bottom) + 10;
};
