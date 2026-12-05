import { Colors, themed } from '@/constants/theme';
import FloatingActionMenu, { type FloatingAction } from '@/components/FloatingActionMenu';
import {
  TAB_BAR_FAB_RISE,
  TAB_BAR_FAB_SIZE,
  TAB_BAR_HEIGHT,
  TAB_BAR_RADIUS,
  TAB_BAR_SIDE,
  tabBarBottom,
} from '@/components/tabBarMetrics';
import { Ionicons } from '@expo/vector-icons';
import type { BottomTabBarProps } from 'expo-router/build/layouts/Tabs';
import React, { useState, useSyncExternalStore } from 'react';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import * as Haptics from 'expo-haptics';

export { TAB_BAR_FAB_SIZE, TAB_BAR_HEIGHT, TAB_BAR_SIDE, tabBarBottom, useTabBarSpace } from '@/components/tabBarMetrics';

// Floating tab bar: every tab shows its icon and label; the active one sits in a
// filled tile with an underline. The Add tab is a round button raised above the
// middle of the bar. Reports (admins and active partners) opens the analytics menu.

// Home owns the analytics actions (they open its project pickers), so it hands
// them to the bar. null = this user has no Reports menu.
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
const ADD_ROUTE = 'add-project';

const haptic = () => {
  if (Platform.OS !== 'web') Haptics.selectionAsync().catch(() => {});
};

export function FloatingTabBar({ state, descriptors, emitter, navigateToTab, insets }: BottomTabBarProps) {
  const actions = useTabBarActions();
  const [menuOpen, setMenuOpen] = useState(false);
  // Where the Add slot sits in the bar, so the raised button lines up over it
  const [addSlot, setAddSlot] = useState<{ x: number; width: number } | null>(null);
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

  const visibleRoutes = state.routes.filter(
    (route) => StyleSheet.flatten(descriptors[route.key].options.tabBarItemStyle)?.display !== 'none'
  );
  const addRoute = visibleRoutes.find((r) => r.name === ADD_ROUTE);

  const pressRoute = (routeKey: string, focused: boolean) => {
    setMenuOpen(false);
    const event = emitter.emit({ type: 'tabPress', target: routeKey, canPreventDefault: true });
    if (!focused && !event.defaultPrevented) {
      haptic();
      navigateToTab(routeKey);
    }
  };

  const renderItem = (opts: {
    key: string;
    label: string;
    focused: boolean;
    icon: React.ReactNode;
    onPress: () => void;
    onLongPress?: () => void;
    accessibilityLabel: string;
    role?: 'tab' | 'button';
  }) => (
    <Pressable
      key={opts.key}
      onPress={opts.onPress}
      onLongPress={opts.onLongPress}
      accessibilityRole={opts.role ?? 'tab'}
      accessibilityState={opts.role === 'button' ? { expanded: opts.focused } : { selected: opts.focused }}
      accessibilityLabel={opts.accessibilityLabel}
      style={({ pressed }) => [styles.item, pressed && !opts.focused && styles.itemPressed]}
    >
      <View style={[styles.iconTile, opts.focused && styles.iconTileActive]}>{opts.icon}</View>
      <Text style={[styles.label, opts.focused && styles.labelActive]} numberOfLines={1}>
        {opts.label}
      </Text>
      <View style={[styles.underline, opts.focused && styles.underlineActive]} />
    </Pressable>
  );

  return (
    <>
      <View pointerEvents="box-none" style={[styles.wrap, { bottom: tabBarBottom(insets.bottom) }]}>
        <View style={styles.bar} accessibilityRole="tablist">
          {visibleRoutes.map((route) => {
            const { options } = descriptors[route.key];
            const focused = current?.key === route.key && !menuOpen;
            const label = typeof options.title === 'string' ? options.title : route.name;
            const onLongPress = () => emitter.emit({ type: 'tabLongPress', target: route.key });

            // The Add slot keeps the label in the bar; its round button is drawn above
            if (route.name === ADD_ROUTE) {
              return (
                <Pressable
                  key={route.key}
                  onLayout={(e) => setAddSlot({ x: e.nativeEvent.layout.x, width: e.nativeEvent.layout.width })}
                  onPress={() => pressRoute(route.key, current?.key === route.key)}
                  onLongPress={onLongPress}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: current?.key === route.key }}
                  accessibilityLabel={options.tabBarAccessibilityLabel ?? label}
                  style={styles.item}
                >
                  <View style={styles.addSpacer} />
                  <Text style={[styles.label, current?.key === route.key && styles.labelActive]} numberOfLines={1}>
                    {label}
                  </Text>
                  <View style={styles.underline} />
                </Pressable>
              );
            }

            const color = String(focused ? Colors.textInverse : Colors.textSecondary);
            return renderItem({
              key: route.key,
              label,
              focused,
              icon: options.tabBarIcon?.({ focused, color, size: 21 }),
              onPress: () => pressRoute(route.key, current?.key === route.key),
              onLongPress,
              accessibilityLabel: options.tabBarAccessibilityLabel ?? label,
            });
          })}

          {menuActions &&
            renderItem({
              key: 'reports',
              label: 'Reports',
              focused: menuOpen,
              role: 'button',
              icon: (
                <Ionicons
                  name={menuOpen ? 'stats-chart' : 'stats-chart-outline'}
                  size={20}
                  color={String(menuOpen ? Colors.textInverse : Colors.textSecondary)}
                />
              ),
              onPress: () => {
                haptic();
                setMenuOpen((o) => !o);
              },
              accessibilityLabel: menuOpen ? 'Close reports menu' : 'Reports',
            })}
        </View>

        {/* Raised Add button, centred over its slot. Inside `wrap` so Android delivers its touches. */}
        {addRoute && addSlot && (
          <Pressable
            onPress={() => pressRoute(addRoute.key, current?.key === addRoute.key)}
            accessibilityRole="button"
            accessibilityLabel={descriptors[addRoute.key].options.tabBarAccessibilityLabel ?? 'Add'}
            style={({ pressed }) => [
              styles.fab,
              { left: addSlot.x + addSlot.width / 2 - TAB_BAR_FAB_SIZE / 2 },
              pressed && styles.fabPressed,
            ]}
          >
            <Ionicons name="add" size={30} color={String(Colors.textInverse)} />
          </Pressable>
        )}
      </View>

      {/* After the bar so its backdrop dims the bar too */}
      {menuActions && <FloatingActionMenu actions={menuActions} open={menuOpen} onClose={() => setMenuOpen(false)} />}
    </>
  );
}

const styles = themed(() =>
  StyleSheet.create({
    wrap: {
      position: 'absolute',
      left: TAB_BAR_SIDE,
      right: TAB_BAR_SIDE,
      // Tall enough to contain the raised Add button, so it stays tappable on Android
      height: TAB_BAR_HEIGHT + TAB_BAR_FAB_RISE,
      justifyContent: 'flex-end',
    },
    bar: {
      height: TAB_BAR_HEIGHT,
      borderRadius: TAB_BAR_RADIUS,
      paddingHorizontal: 6,
      flexDirection: 'row',
      alignItems: 'center',
      backgroundColor: Colors.surfaceElevated,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: Colors.border,
      shadowColor: '#0F172A',
      shadowOffset: { width: 0, height: 10 },
      shadowOpacity: 0.1,
      shadowRadius: 26,
      elevation: 12,
    },
    item: {
      flex: 1,
      height: TAB_BAR_HEIGHT,
      alignItems: 'center',
      justifyContent: 'center',
      gap: 3,
      borderRadius: 16,
    },
    itemPressed: {
      opacity: 0.6,
    },
    // 42 × 26: golden-ratio tile
    iconTile: {
      width: 42,
      height: 26,
      borderRadius: 10,
      alignItems: 'center',
      justifyContent: 'center',
    },
    iconTileActive: {
      backgroundColor: Colors.textPrimary, // inverse tile: dark on light, light on dark
    },
    addSpacer: {
      height: 26,
    },
    label: {
      fontSize: 11,
      lineHeight: 13,
      fontWeight: '500',
      color: Colors.textSecondary,
    },
    labelActive: {
      fontWeight: '700',
      color: Colors.textPrimary,
    },
    underline: {
      width: 16,
      height: 2.5,
      borderRadius: 2,
      backgroundColor: 'transparent',
    },
    underlineActive: {
      backgroundColor: Colors.textPrimary,
    },
    fab: {
      position: 'absolute',
      top: 0,
      width: TAB_BAR_FAB_SIZE,
      height: TAB_BAR_FAB_SIZE,
      borderRadius: TAB_BAR_FAB_SIZE / 2,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: Colors.textPrimary, // navy in light mode, light in dark mode (matches the active tile)
      // ring in the page colour so it reads as cut out of the bar
      borderWidth: 4,
      borderColor: Colors.background,
      shadowColor: '#0F172A',
      shadowOffset: { width: 0, height: 6 },
      shadowOpacity: 0.28,
      shadowRadius: 10,
      elevation: 14,
    },
    fabPressed: {
      transform: [{ scale: 0.94 }],
    },
  })
);
