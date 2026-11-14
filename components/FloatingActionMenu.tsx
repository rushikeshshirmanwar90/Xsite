import { Ionicons } from '@expo/vector-icons';
import * as Haptics from 'expo-haptics';
import React, { useRef, useState } from 'react';
import { ActivityIndicator, Animated, Platform, Pressable, StyleSheet, Text, View } from 'react-native';

export interface FloatingAction {
    key: string;
    icon: React.ComponentProps<typeof Ionicons>['name'];
    color: string;
    label: string;
    subtitle?: string;
    busy?: boolean; // shows a spinner and blocks taps while the action is running
    onPress: () => void;
}

interface FloatingActionMenuProps {
    actions: FloatingAction[];
}

const FAB_SIZE = 56;
const ITEM_HEIGHT = 60;
const ITEM_GAP = 10;
const FIRST_GAP = 16; // distance from the FAB's top edge to the nearest item's bottom edge
const ITEM_RISE = 18; // how far each item slides up as it appears

const DELAY_STEP = 0.16;
const ANIM_SPAN = 0.62;

/**
 * Bottom-right analytics button. Tapping it fans out a short list of actions
 * stacked above it; tapping an action (or anywhere outside) closes the menu.
 *
 * Layout note: the action items are laid out normally inside a container that
 * really contains them (and only fade/slide a few points). Android doesn't deliver
 * touches to views that sit outside their parent's bounds, so moving the items out
 * of a FAB-sized box with transforms would leave them visible but untappable.
 */
const FloatingActionMenu: React.FC<FloatingActionMenuProps> = ({ actions }) => {
    const [open, setOpen] = useState(false);
    const progress = useRef(new Animated.Value(0)).current;

    const animateTo = (next: boolean) => {
        setOpen(next);
        Animated.spring(progress, {
            toValue: next ? 1 : 0,
            useNativeDriver: true,
            friction: 7,
            tension: 55,
        }).start();
    };

    const toggle = () => {
        if (Platform.OS !== 'web') Haptics.selectionAsync().catch(() => {});
        animateTo(!open);
    };

    const runAction = (action: FloatingAction) => {
        if (action.busy) return;
        animateTo(false);
        action.onPress();
    };

    const rotate = progress.interpolate({
        inputRange: [0, 1],
        outputRange: ['0deg', '180deg'],
    });
    const chartIconOpacity = progress.interpolate({
        inputRange: [0, 0.4, 1],
        outputRange: [1, 0, 0],
        extrapolate: 'clamp',
    });
    const closeIconOpacity = progress.interpolate({
        inputRange: [0, 0.4, 1],
        outputRange: [0, 0, 1],
        extrapolate: 'clamp',
    });
    const backdropOpacity = progress.interpolate({
        inputRange: [0, 1],
        outputRange: [0, 1],
        extrapolate: 'clamp',
    });

    const anyBusy = actions.some(a => a.busy);

    return (
        <View style={styles.overlay} pointerEvents="box-none">
            {/* Dim the page behind the menu; tapping it closes the menu.
                No elevation here: on Android a translucent view with elevation shows
                its own shadow through itself as a dark, blotchy frame. */}
            <Animated.View
                style={[StyleSheet.absoluteFill, styles.backdrop, { opacity: backdropOpacity }]}
                pointerEvents={open ? 'auto' : 'none'}
            >
                <Pressable
                    style={StyleSheet.absoluteFill}
                    onPress={() => animateTo(false)}
                    accessibilityRole="button"
                    accessibilityLabel="Close menu"
                />
            </Animated.View>

            <View style={styles.anchor} pointerEvents="box-none">
                {/* column-reverse: the first action sits nearest the button */}
                <View style={styles.actionList} pointerEvents={open ? 'box-none' : 'none'}>
                    {actions.map((action, index) => {
                        // Item nearest the button animates first, then each one above it
                        const start = Math.min(index * DELAY_STEP, 1 - ANIM_SPAN);
                        const end = start + ANIM_SPAN;

                        const itemOpacity = progress.interpolate({
                            inputRange: [start, end],
                            outputRange: [0, 1],
                            extrapolate: 'clamp',
                        });
                        const translateY = progress.interpolate({
                            inputRange: [start, end],
                            outputRange: [ITEM_RISE, 0],
                            extrapolate: 'clamp',
                        });
                        const scale = progress.interpolate({
                            inputRange: [start, end],
                            outputRange: [0.9, 1],
                            extrapolate: 'clamp',
                        });

                        return (
                            <Animated.View
                                key={action.key}
                                style={{ opacity: itemOpacity, transform: [{ translateY }, { scale }] }}
                            >
                                <Pressable
                                    style={({ pressed }) => [styles.item, pressed && styles.itemPressed]}
                                    onPress={() => runAction(action)}
                                    disabled={!open || action.busy}
                                    accessibilityRole="button"
                                    accessibilityLabel={action.label}
                                    accessibilityHint={action.subtitle}
                                    accessibilityState={{ busy: !!action.busy, disabled: !!action.busy }}
                                    accessibilityElementsHidden={!open}
                                    importantForAccessibility={open ? 'auto' : 'no-hide-descendants'}
                                >
                                    <View style={[styles.iconCircle, { backgroundColor: `${action.color}1A` }]}>
                                        {action.busy ? (
                                            <ActivityIndicator size="small" color={action.color} />
                                        ) : (
                                            <Ionicons name={action.icon} size={18} color={action.color} />
                                        )}
                                    </View>
                                    <View style={styles.textBlock}>
                                        <Text style={styles.label} numberOfLines={1}>{action.label}</Text>
                                        {!!action.subtitle && (
                                            <Text style={styles.subtitle} numberOfLines={1}>{action.subtitle}</Text>
                                        )}
                                    </View>
                                    <Ionicons name="chevron-forward" size={16} color="#94A3B8" />
                                </Pressable>
                            </Animated.View>
                        );
                    })}
                </View>

                <Pressable
                    style={({ pressed }) => [styles.fab, pressed && styles.fabPressed]}
                    onPress={toggle}
                    accessibilityRole="button"
                    accessibilityLabel={open ? 'Close analytics menu' : 'Analytics menu'}
                    accessibilityHint={open ? undefined : 'Shows Cost Summary and Excel export'}
                    accessibilityState={{ expanded: open, busy: anyBusy }}
                >
                    {anyBusy && !open ? (
                        <ActivityIndicator size="small" color="#FFFFFF" />
                    ) : (
                        <Animated.View style={[styles.iconRotateWrap, { transform: [{ rotate }] }]}>
                            <Animated.View style={[styles.iconLayer, { opacity: chartIconOpacity }]}>
                                <Ionicons name="stats-chart" size={22} color="#FFFFFF" />
                            </Animated.View>
                            <Animated.View style={[styles.iconLayer, { opacity: closeIconOpacity }]}>
                                <Ionicons name="close" size={24} color="#FFFFFF" />
                            </Animated.View>
                        </Animated.View>
                    )}
                </Pressable>
            </View>
        </View>
    );
};

export default FloatingActionMenu;

const styles = StyleSheet.create({
    // Full-screen layer above the page; lets taps through except where the menu is
    overlay: {
        position: 'absolute',
        top: 0,
        left: 0,
        right: 0,
        bottom: 0,
        zIndex: 50,
    },
    backdrop: {
        backgroundColor: 'rgba(15, 23, 42, 0.22)',
    },
    anchor: {
        position: 'absolute',
        bottom: 24,
        right: 24,
        alignItems: 'flex-end',
    },
    actionList: {
        flexDirection: 'column-reverse',
        alignItems: 'flex-end',
        gap: ITEM_GAP,
        marginBottom: FIRST_GAP,
    },
    fab: {
        width: FAB_SIZE,
        height: FAB_SIZE,
        borderRadius: FAB_SIZE / 2,
        backgroundColor: '#3A78B5',
        alignItems: 'center',
        justifyContent: 'center',
        shadowColor: '#3A78B5',
        shadowOffset: { width: 0, height: 6 },
        shadowOpacity: 0.35,
        shadowRadius: 12,
        elevation: 10,
    },
    fabPressed: {
        backgroundColor: '#295E94',
    },
    iconRotateWrap: {
        width: 24,
        height: 24,
        alignItems: 'center',
        justifyContent: 'center',
    },
    iconLayer: {
        position: 'absolute',
        width: 24,
        height: 24,
        alignItems: 'center',
        justifyContent: 'center',
    },
    item: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 10,
        width: 236,
        minHeight: ITEM_HEIGHT,
        paddingVertical: 10,
        paddingLeft: 12,
        paddingRight: 10,
        borderRadius: 16,
        backgroundColor: '#FFFFFF',
        borderWidth: 1,
        borderColor: '#F1F5F9',
        shadowColor: '#1E293B',
        shadowOffset: { width: 0, height: 6 },
        shadowOpacity: 0.12,
        shadowRadius: 14,
        elevation: 6,
    },
    itemPressed: {
        backgroundColor: '#F8FAFC',
    },
    iconCircle: {
        width: 36,
        height: 36,
        borderRadius: 11,
        alignItems: 'center',
        justifyContent: 'center',
    },
    textBlock: {
        flex: 1,
    },
    label: {
        fontSize: 15,
        fontWeight: '700',
        color: '#0F172A',
    },
    subtitle: {
        fontSize: 12,
        fontWeight: '500',
        color: '#64748B',
        marginTop: 1,
    },
});
