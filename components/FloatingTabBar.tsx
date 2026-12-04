import { Colors, themed } from '@/constants/theme';
import FloatingActionMenu, { type FloatingAction } from '@/components/FloatingActionMenu';
import { TAB_BAR_FAB_GAP, TAB_BAR_FAB_SIZE, TAB_BAR_HEIGHT, TAB_BAR_SIDE, tabBarBottom } from '@/components/tabBarMetrics';
import type { BottomTabBarProps } from 'expo-router/build/layouts/Tabs';
import React, { useSyncExternalStore } from 'react';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import * as Haptics from 'expo-haptics';

export { TAB_BAR_FAB_SIZE, TAB_BAR_HEIGHT, TAB_BAR_SIDE, tabBarBottom, useTabBarSpace } from '@/components/tabBarMetrics';

// Floating pill tab bar: the active tab is a solid pill with its label, the
// others are icons. The round analytics button sits in the same row to the
// right of the pill, on every tab, for admins and active partners.

// Home owns the analytics actions (they open its project pickers), so it hands
// them to the bar. null = this user has no analytics menu.
let barActions: FloatingAction[] | null = null;
const listeners = new Set<() => void>();
export const setTabBarActions = (actions: FloatingAction[] | null) => {
  if (barActions === actions) return;
  barActions = actions;
  listeners.forEach((l) => l());
};
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};
const useTabBarActions = () => useSyncExternalStore(subscribe, () => barActions, () => barActions);

// Time for Home to come into view before its picker opens
const SWITCH_TO_HOME_DELAY = 280;

export function FloatingTabBar({ state, descriptors, emitter, navigateToTab, insets }: BottomTabBarProps) {
  const actions = useTabBarActions();
  // `href: null` screens aren't listed, so nothing may be focused
  const current = state.routes[state.index] as (typeof state.routes)[number] | undefined;
  const homeRoute = state.routes.find((r) => r.name === 'index');

  // Run each action on Home, switching there first when another tab is open
  const menuActions = actions?.map((action) => ({
    ...action,
    onPress: () => {
      if (current?.name === 'index' || !homeRoute) {
        action.onPress();
        return;
      }
      navigateToTab(homeRoute.key);
      setTimeout(action.onPress, SWITCH_TO_HOME_DELAY);
    },
  }));

  return (
    <>
      <View pointerEvents="box-none" style={[styles.wrap, { bottom: tabBarBottom(insets.bottom) }]}>
        <View style={[styles.pill, !!actions && { marginRight: TAB_BAR_FAB_SIZE + TAB_BAR_FAB_GAP }]} accessibilityRole="tablist">
          {state.routes.map((route) => {
            const { options } = descriptors[route.key];
            // Screens reachable from elsewhere (Profile) keep their route but have no button
            if (StyleSheet.flatten(options.tabBarItemStyle)?.display === 'none') return null;
            const focused = current?.key === route.key;
            const label = typeof options.title === 'string' ? options.title : route.name;
            const color = String(focused ? Colors.textInverse : Colors.textSecondary);

            const onPress = () => {
              const event = emitter.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
              if (!focused && !event.defaultPrevented) {
                if (Platform.OS !== 'web') Haptics.selectionAsync().catch(() => {});
                navigateToTab(route.key);
              }
            };
            const onLongPress = () => emitter.emit({ type: 'tabLongPress', target: route.key });

            return (
              <Pressable
                key={route.key}
                onPress={onPress}
                onLongPress={onLongPress}
                accessibilityRole="tab"
                accessibilityState={{ selected: focused }}
                accessibilityLabel={options.tabBarAccessibilityLabel ?? label}
                style={({ pressed }) => [styles.item, focused && styles.itemActive, pressed && !focused && styles.itemPressed]}
              >
                {options.tabBarIcon?.({ focused, color, size: 21 })}
                {focused && (
                  <Text style={styles.label} numberOfLines={1}>
                    {label}
                  </Text>
                )}
              </Pressable>
            );
          })}
        </View>
      </View>

      {/* After the bar so its backdrop dims the bar too */}
      {menuActions && <FloatingActionMenu actions={menuActions} />}
    </>
  );
}

const styles = themed(() =>
  StyleSheet.create({
    wrap: {
      position: 'absolute',
      left: TAB_BAR_SIDE,
      right: TAB_BAR_SIDE,
      flexDirection: 'row',
    },
    pill: {
      flex: 1,
      height: TAB_BAR_HEIGHT,
      borderRadius: TAB_BAR_HEIGHT / 2,
      paddingHorizontal: 6,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 2,
      backgroundColor: Colors.surfaceElevated,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: Colors.border,
      shadowColor: '#0F172A',
      shadowOffset: { width: 0, height: 8 },
      shadowOpacity: 0.12,
      shadowRadius: 20,
      elevation: 12,
    },
    item: {
      height: 44,
      minWidth: 42,
      paddingHorizontal: 10,
      borderRadius: 22,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 6,
    },
    itemActive: {
      flexShrink: 1,
      paddingHorizontal: 12,
      backgroundColor: Colors.textPrimary, // inverse pill: dark on light, light on dark
    },
    itemPressed: {
      backgroundColor: Colors.fill,
    },
    label: {
      flexShrink: 1,
      color: Colors.textInverse,
      fontSize: 14,
      fontWeight: '600',
      letterSpacing: -0.2,
    },
  })
);
