// components/StaffHeader.tsx
import { Colors, themed } from '@/constants/theme';
import { Ionicons } from '@expo/vector-icons';
import React from 'react';
import { Text, TextInput, tr } from '@/i18n/native';
import { StyleSheet, TouchableOpacity, View } from 'react-native';


interface StaffHeaderProps {
    searchQuery: string;
    onSearchChange: (query: string) => void;
    onAddPress?: () => void;
    isAdmin?: boolean;
}

// Counts live on the section headers below, which already leave out the signed-in
// user — repeating different totals up here only made the two disagree.
const StaffHeader: React.FC<StaffHeaderProps> = ({
    searchQuery,
    onSearchChange,
    onAddPress,
    isAdmin = true,
}) => {
    return (
        <View style={styles.header}>
            <Text style={styles.headerTitle} accessibilityRole="header">Team</Text>

            <View style={styles.searchRow}>
                <View style={styles.searchContainer}>
                    <Ionicons name="search" size={18} color={Colors.textSecondary} />
                    <TextInput
                        style={styles.searchInput}
                        placeholder="Search your team"
                        placeholderTextColor={Colors.textSecondary}
                        value={searchQuery}
                        onChangeText={onSearchChange}
                        returnKeyType="search"
                        autoCorrect={false}
                        autoCapitalize="none"
                        clearButtonMode="never"
                        accessibilityLabel={tr("Search team")}
                    />
                    {searchQuery.length > 0 && (
                        <TouchableOpacity
                            onPress={() => onSearchChange('')}
                            style={styles.clearButton}
                            hitSlop={8}
                            accessibilityRole="button"
                            accessibilityLabel={tr("Clear search")}
                        >
                            <Ionicons name="close-circle" size={18} color={Colors.textSecondary} />
                        </TouchableOpacity>
                    )}
                </View>
            </View>

            {isAdmin && onAddPress && (
                <TouchableOpacity style={styles.addButton} onPress={onAddPress} activeOpacity={0.8} accessibilityRole="button">
                    <Ionicons name="person-add" size={20} color={Colors.onPrimary} />
                    <Text style={styles.addButtonText}>Add staff</Text>
                </TouchableOpacity>
            )}

            {!isAdmin && (
                <View style={styles.viewOnlyRow}>
                    <Ionicons name="lock-closed-outline" size={14} color={Colors.textSecondary} />
                    <Text style={styles.viewOnlyText}>View only. Ask an admin to add or change staff.</Text>
                </View>
            )}
        </View>
    );
};

const styles = themed(() => (StyleSheet.create({
    header: {
        backgroundColor: Colors.surface,
        paddingHorizontal: 20,
        paddingTop: 12,
        paddingBottom: 16,
        borderBottomWidth: StyleSheet.hairlineWidth,
        borderBottomColor: Colors.border,
    },
    headerTitle: {
        fontSize: 28,
        fontWeight: '700',
        color: Colors.textPrimary,
        letterSpacing: -0.7,
        marginBottom: 12,
    },
    searchRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 10,
    },
    searchContainer: {
        flex: 1,
        flexDirection: 'row',
        alignItems: 'center',
        gap: 8,
        backgroundColor: Colors.fill,
        borderRadius: 12,
        paddingHorizontal: 12,
        minHeight: 44,
    },
    searchInput: {
        flex: 1,
        fontSize: 16,
        color: Colors.textPrimary,
        paddingVertical: 10,
    },
    clearButton: {
        padding: 2,
    },
    addButton: {
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 8,
        minHeight: 48,
        marginTop: 12,
        borderRadius: 12,
        backgroundColor: Colors.primary,
    },
    addButtonText: {
        fontSize: 16,
        fontWeight: '700',
        color: Colors.onPrimary,
    },
    viewOnlyRow: {
        flexDirection: 'row',
        alignItems: 'center',
        gap: 6,
        marginTop: 10,
    },
    viewOnlyText: {
        flexShrink: 1,
        fontSize: 13,
        fontWeight: '500',
        color: Colors.textSecondary,
    },
})));

export default StaffHeader;
