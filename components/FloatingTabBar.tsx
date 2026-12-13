import { Colors, themed } from '@/constants/theme';
import { useReportsContext } from '@/components/reports/reportsStore';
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
import React, { useState } from 'react';
import { Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import * as Haptics from 'expo-haptics';

export { TAB_BAR_FAB_SIZE, TAB_BAR_HEIGHT, TAB_BAR_SIDE, tabBarBottom, useTabBarSpace } from '@/components/tabBarMetrics';

// Floating tab bar: every tab shows its icon and label; the active one sits in a
// filled tile with an underline. The Add tab is a round button raised above the
// middle of the bar. Reports (admins and active partners) opens the Reports tab,
// which sits last in the bar and only appears once Home says the user has reports.

const ADD_ROUTE = 'add-project';
const REPORTS_ROUTE = 'reports';

const haptic = () => {
  if (Platform.OS !== 'web') Haptics.selectionAsync().catch(() => {});
};

export function FloatingTabBar({ state, descriptors, emitter, navigateToTab, insets }: BottomTabBarProps) {
  const reports = useReportsContext();
  // Where the Add slot sits in the bar, so the raised button lines up over it
  const [addSlot, setAddSlot] = useState<{ x: number; width: number } | null>(null);
  // `href: null` screens aren't listed, so nothing may be focused
  const current = state.routes[state.index] as (typeof state.routes)[number] | undefined;
  const reportsRoute = reports ? state.routes.find((r) => r.name === REPORTS_ROUTE) : undefined;
  const reportsFocused = !!reportsRoute && current?.key === reportsRoute.key;

  // Reports is drawn separately at the end of the bar
  const visibleRoutes = state.routes.filter(
    (route) =>
      route.name !== REPORTS_ROUTE &&
      StyleSheet.flatten(descriptors[route.key].options.tabBarItemStyle)?.display !== 'none'
  );
  const addRoute = visibleRoutes.find((r) => r.name === ADD_ROUTE);

  const pressRoute = (routeKey: string, focused: boolean) => {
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
    badge?: string | number;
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
      <View style={[styles.iconTile, opts.focused && styles.iconTileActive]}>
        {opts.icon}
        {opts.badge !== undefined && opts.badge !== '' && (
          <View style={styles.badge} accessibilityElementsHidden importantForAccessibility="no">
            <Text style={styles.badgeText}>{opts.badge}</Text>
          </View>
        )}
      </View>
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
            const focused = current?.key === route.key;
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
              accessibilityLabel: (options.tabBarAccessibilityLabel ?? label) + (options.tabBarBadge !== undefined ? `, ${options.tabBarBadge} new` : ''),
              badge: options.tabBarBadge,
            });
          })}

          {reportsRoute &&
            renderItem({
              key: reportsRoute.key,
              label: 'Reports',
              focused: reportsFocused,
              icon: (
                <Ionicons
                  name={reportsFocused ? 'stats-chart' : 'stats-chart-outline'}
                  size={20}
                  color={String(reportsFocused ? Colors.textInverse : Colors.textSecondary)}
                />
              ),
              onPress: () => pressRoute(reportsRoute.key, reportsFocused),
              accessibilityLabel: 'Reports',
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
    badge: {
      position: 'absolute',
      top: -4,
      right: -8,
      minWidth: 18,
      height: 18,
      paddingHorizontal: 5,
      borderRadius: 9,
      backgroundColor: Colors.error,
      alignItems: 'center',
      justifyContent: 'center',
      borderWidth: 2,
      borderColor: Colors.surface,
    },
    badgeText: { fontSize: 10, fontWeight: '700', color: Colors.onPrimary },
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
