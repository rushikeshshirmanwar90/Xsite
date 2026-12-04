import { useSafeAreaInsets } from 'react-native-safe-area-context';

// Sizes shared by the floating tab bar and the analytics button that sits in its row.

export const TAB_BAR_HEIGHT = 56;
export const TAB_BAR_SIDE = 16;
export const TAB_BAR_FAB_SIZE = 66;
export const TAB_BAR_FAB_GAP = 10;

/** Distance from the screen bottom to the bar's bottom edge. */
export const tabBarBottom = (insetBottom: number) => Math.max(insetBottom, 12);

/** Space content must leave at the bottom so the floating bar never covers it. */
export const useTabBarSpace = () => {
  const insets = useSafeAreaInsets();
  return TAB_BAR_HEIGHT + tabBarBottom(insets.bottom) + 12;
};
