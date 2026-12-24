import { Colors, Radius, themed } from '@/constants/theme';
import { INDIAN_STATES } from '@/constants/vendor';
import { Ionicons } from '@expo/vector-icons';
import React, { useMemo, useState } from 'react';
import { Text, TextInput, tr } from '@/i18n/native';
import { FlatList, Modal, Pressable, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

// Searchable list of Indian states, used by vendor sign-up and the shop details editor.
export default function StatePicker({
    visible,
    selected,
    onClose,
    onSelect,
}: {
    visible: boolean;
    selected: string;
    onClose: () => void;
    onSelect: (state: string) => void;
}) {
    const [query, setQuery] = useState('');
    const states = useMemo(() => {
        const q = query.trim().toLowerCase();
        return q ? INDIAN_STATES.filter((s) => s.toLowerCase().includes(q)) : [...INDIAN_STATES];
    }, [query]);

    return (
        <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
            <SafeAreaView style={styles.pickerScreen} edges={['top', 'bottom']}>
                <View style={styles.pickerHeader}>
                    <Text style={styles.pickerTitle} accessibilityRole="header">Choose State</Text>
                    <Pressable onPress={onClose} hitSlop={8} accessibilityRole="button" style={styles.pickerClose}>
                        <Text style={styles.pickerCloseText}>Cancel</Text>
                    </Pressable>
                </View>
                <View style={styles.pickerSearch}>
                    <Ionicons name="search" size={18} color={Colors.textSecondary} />
                    <TextInput
                        value={query}
                        onChangeText={setQuery}
                        placeholder="Search states"
                        placeholderTextColor={Colors.textSecondary}
                        style={styles.pickerSearchInput}
                        autoCorrect={false}
                        accessibilityLabel={tr("Search states")}
                    />
                </View>
                <FlatList
                    data={states}
                    keyExtractor={(s) => s}
                    keyboardShouldPersistTaps="handled"
                    ItemSeparatorComponent={() => <View style={styles.pickerSeparator} />}
                    renderItem={({ item }) => {
                        const isSelected = item === selected;
                        return (
                            <Pressable
                                onPress={() => onSelect(item)}
                                style={({ pressed }) => [styles.pickerRow, pressed && styles.pickerRowPressed]}
                                accessibilityRole="button"
                                accessibilityState={{ selected: isSelected }}
                            >
                                <Text style={[styles.pickerRowText, isSelected && styles.pickerRowTextSelected]}>{item}</Text>
                                {isSelected && <Ionicons name="checkmark" size={20} color={Colors.primaryText} />}
                            </Pressable>
                        );
                    }}
                    ListEmptyComponent={<Text style={styles.pickerEmpty}>No state matches “{query.trim()}”.</Text>}
                />
            </SafeAreaView>
        </Modal>
    );
}

const styles = themed(() =>
    StyleSheet.create({
        pickerScreen: { flex: 1, backgroundColor: Colors.background },
        pickerHeader: {
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
            paddingHorizontal: 16,
            paddingVertical: 12,
        },
        pickerTitle: { fontSize: 20, fontWeight: '700', color: Colors.textPrimary },
        pickerClose: { minHeight: 44, justifyContent: 'center' },
        pickerCloseText: { fontSize: 17, color: Colors.primaryText, fontWeight: '600' },
        pickerSearch: {
            flexDirection: 'row',
            alignItems: 'center',
            gap: 8,
            marginHorizontal: 16,
            marginBottom: 8,
            paddingHorizontal: 12,
            minHeight: 44,
            borderRadius: Radius.md,
            backgroundColor: Colors.fill,
        },
        pickerSearchInput: { flex: 1, fontSize: 16, color: Colors.textPrimary, paddingVertical: 8 },
        pickerRow: {
            minHeight: 52,
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
            paddingHorizontal: 16,
        },
        pickerRowPressed: { backgroundColor: Colors.fill },
        pickerRowText: { fontSize: 17, color: Colors.textPrimary },
        pickerRowTextSelected: { fontWeight: '600', color: Colors.primaryText },
        pickerSeparator: { height: StyleSheet.hairlineWidth, backgroundColor: Colors.separator, marginLeft: 16 },
        pickerEmpty: { textAlign: 'center', color: Colors.textSecondary, padding: 24, fontSize: 15 },
    })
);
