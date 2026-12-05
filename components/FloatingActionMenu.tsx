import { Ionicons } from '@expo/vector-icons';
import React, { useEffect, useRef } from 'react';
import { ActivityIndicator, Animated, Pressable, StyleSheet, Text, View } from 'react-native';
import { Colors, themed } from '@/constants/theme';
import { TAB_BAR_HEIGHT, TAB_BAR_SIDE, tabBarBottom } from '@/components/tabBarMetrics';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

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
    open: boolean;
    onClose: () => void;
}

// Golden-ratio steps: 10 · 16 · 26 · 42
const ITEM_HEIGHT = 58;
const ITEM_GAP = 10;
const FIRST_GAP = 10; // distance from the tab bar's top edge to the nearest item
const ITEM_RISE = 16; // how far each item slides up as it appears

const DELAY_STEP = 0.16;
const ANIM_SPAN = 0.62;

/**
 * Reports menu: opened from the Reports tab, it fans out a short list of actions
 * above the right end of the tab bar; tapping an action (or anywhere outside) closes it.
 *
 * Layout note: the action items are laid out normally inside a container that
 * really contains them (and only fade/slide a few points). Android doesn't deliver
 * touches to views that sit outside their parent's bounds.
 */
const FloatingActionMenu: React.FC<FloatingActionMenuProps> = ({ actions, open, onClose }) => {
    const insets = useSafeAreaInsets();
    const progress = useRef(new Animated.Value(0)).current;

    useEffect(() => {
        Animated.spring(progress, {
            toValue: open ? 1 : 0,
            useNativeDriver: true,
            friction: 7,
            tension: 55,
        }).start();
    }, [open, progress]);

    const runAction = (action: FloatingAction) => {
        if (action.busy) return;
        onClose();
        action.onPress();
    };

    const backdropOpacity = progress.interpolate({
        inputRange: [0, 1],
        outputRange: [0, 1],
        extrapolate: 'clamp',
    });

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
                    onPress={onClose}
                    accessibilityRole="button"
                    accessibilityLabel="Close reports menu"
                />
            </Animated.View>

            <View
                style={[styles.anchor, { bottom: tabBarBottom(insets.bottom) + TAB_BAR_HEIGHT + FIRST_GAP }]}
                pointerEvents={open ? 'box-none' : 'none'}
            >
                {/* column-reverse: the first action sits nearest the bar */}
                <View style={styles.actionList} pointerEvents={open ? 'box-none' : 'none'}>
                    {actions.map((action, index) => {
                        // Item nearest the bar animates first, then each one above it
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
                                    <Ionicons name="chevron-forward" size={16} color={Colors.textTertiary} />
                                </Pressable>
                            </Animated.View>
                        );
                    })}
                </View>
            </View>
        </View>
    );
};

export default FloatingActionMenu;

const styles = themed(() => (StyleSheet.create({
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
        right: TAB_BAR_SIDE,
        alignItems: 'flex-end',
    },
    actionList: {
        flexDirection: 'column-reverse',
        alignItems: 'flex-end',
        gap: ITEM_GAP,
    },
    item: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 10,
        width: 236,
        minHeight: ITEM_HEIGHT,
        paddingVertical: 10,
        paddingLeft: 10,
        paddingRight: 10,
        borderRadius: 16,
        backgroundColor: Colors.surface,
        borderWidth: 1,
        borderColor: Colors.borderLight,
        shadowColor: '#1E293B',
        shadowOffset: { width: 0, height: 6 },
        shadowOpacity: 0.12,
        shadowRadius: 16,
        elevation: 6,
    },
    itemPressed: {
        backgroundColor: Colors.background,
    },
    iconCircle: {
        width: 34,
        height: 34,
        borderRadius: 10,
        alignItems: 'center',
        justifyContent: 'center',
    },
    textBlock: {
        flex: 1,
    },
    label: {
        fontSize: 15,
        fontWeight: '700',
        color: Colors.textPrimary,
    },
    subtitle: {
        fontSize: 12,
        fontWeight: '500',
        color: Colors.textSecondary,
        marginTop: 1,
    },
})));
