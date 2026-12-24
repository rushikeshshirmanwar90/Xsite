import { Colors, themed } from '@/constants/theme';
import { LANGUAGES, setLanguage, useLanguage } from '@/i18n';
import { Text, tr } from '@/i18n/native';
import React from 'react';
import { Pressable, StyleProp, StyleSheet, View, ViewStyle } from 'react-native';

/** English | हिन्दी | मराठी. Changes the whole app straight away and is remembered on this phone. */
export function LanguagePicker({ style }: { style?: StyleProp<ViewStyle> }) {
    const language = useLanguage();
    return (
        <View style={[styles.track, style]} accessibilityRole="radiogroup" accessibilityLabel={tr('Language')}>
            {LANGUAGES.map(({ code, name, englishName }) => {
                const selected = code === language;
                return (
                    <Pressable
                        key={code}
                        onPress={() => setLanguage(code)}
                        style={({ pressed }) => [styles.option, selected && styles.selected, pressed && !selected && styles.pressed]}
                        accessibilityRole="radio"
                        accessibilityState={{ checked: selected }}
                        accessibilityLabel={code === 'en' ? name : `${name}, ${englishName}`}
                    >
                        <Text translate={false} numberOfLines={1} style={[styles.label, selected && styles.labelSelected]}>
                            {name}
                        </Text>
                    </Pressable>
                );
            })}
        </View>
    );
}

const styles = themed(() => (StyleSheet.create({
    track: {
        flexDirection: 'row',
        padding: 3,
        gap: 2,
        borderRadius: 12,
        backgroundColor: Colors.fill,
    },
    option: {
        flexGrow: 1,
        minHeight: 44,
        paddingHorizontal: 12,
        alignItems: 'center',
        justifyContent: 'center',
        borderRadius: 9,
    },
    selected: {
        backgroundColor: Colors.surface,
        boxShadow: '0 1px 3px rgba(20, 32, 46, 0.14)',
    },
    pressed: {
        opacity: 0.6,
    },
    label: {
        fontSize: 15,
        lineHeight: 22,
        fontWeight: '500',
        color: Colors.textSecondary,
    },
    labelSelected: {
        fontWeight: '700',
        color: Colors.textPrimary,
    },
})));
