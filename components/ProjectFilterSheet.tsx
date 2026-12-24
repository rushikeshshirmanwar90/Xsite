import { Colors, themed } from '@/constants/theme';
import { Ionicons } from '@expo/vector-icons';
import React from 'react';
import { Text, tr } from '@/i18n/native';
import { Modal, Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

export type ProjectFilter = 'active' | 'ongoing' | 'upcoming' | 'completed' | 'all';

export const PROJECT_FILTERS: { key: ProjectFilter; label: string; hint: string; icon: React.ComponentProps<typeof Ionicons>['name'] }[] = [
    { key: 'active', label: 'Active', hint: 'In progress and upcoming', icon: 'flash-outline' },
    { key: 'ongoing', label: 'In progress', hint: 'Work is underway', icon: 'construct-outline' },
    { key: 'upcoming', label: 'Upcoming', hint: 'Not started yet', icon: 'calendar-outline' },
    { key: 'completed', label: 'Completed', hint: 'Finished projects', icon: 'checkmark-done-outline' },
    { key: 'all', label: 'All projects', hint: 'Everything you can see', icon: 'albums-outline' },
];

interface Props {
    visible: boolean;
    value: ProjectFilter;
    counts: Record<ProjectFilter, number>;
    onSelect: (filter: ProjectFilter) => void;
    onClose: () => void;
}

/** Bottom sheet for choosing which projects Home lists. */
const ProjectFilterSheet: React.FC<Props> = ({ visible, value, counts, onSelect, onClose }) => {
    const insets = useSafeAreaInsets();
    return (
        <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose} statusBarTranslucent>
            <Pressable style={styles.backdrop} onPress={onClose} accessibilityRole="button" accessibilityLabel={tr("Close filters")} />
            <View style={[styles.sheet, { paddingBottom: Math.max(insets.bottom, 16) + 8 }]}>
                <View style={styles.handle} />
                <Text style={styles.title} accessibilityRole="header">Show projects</Text>
                {PROJECT_FILTERS.map((f) => {
                    const selected = f.key === value;
                    return (
                        <Pressable
                            key={f.key}
                            onPress={() => onSelect(f.key)}
                            style={({ pressed }) => [styles.row, selected && styles.rowSelected, pressed && !selected && styles.rowPressed]}
                            accessibilityRole="radio"
                            accessibilityState={{ selected }}
                            accessibilityLabel={tr(`${f.label}, ${counts[f.key]} projects`)}
                        >
                            <View style={[styles.iconTile, selected && styles.iconTileSelected]}>
                                <Ionicons name={f.icon} size={18} color={selected ? Colors.onPrimary : Colors.textSecondary} />
                            </View>
                            <View style={styles.rowText}>
                                <Text style={styles.rowLabel}>{f.label}</Text>
                                <Text style={styles.rowHint}>{f.hint}</Text>
                            </View>
                            <Text style={styles.count}>{counts[f.key]}</Text>
                            <Ionicons
                                name={selected ? 'radio-button-on' : 'radio-button-off'}
                                size={22}
                                color={selected ? Colors.primaryText : Colors.textTertiary}
                            />
                        </Pressable>
                    );
                })}
            </View>
        </Modal>
    );
};

export default ProjectFilterSheet;

const styles = themed(() =>
    StyleSheet.create({
        backdrop: {
            flex: 1,
            backgroundColor: 'rgba(15, 23, 42, 0.4)',
        },
        sheet: {
            backgroundColor: Colors.surfaceElevated,
            borderTopLeftRadius: 26,
            borderTopRightRadius: 26,
            paddingHorizontal: 16,
            paddingTop: 10,
            gap: 6,
        },
        handle: {
            alignSelf: 'center',
            width: 36,
            height: 5,
            borderRadius: 3,
            backgroundColor: Colors.fillStrong,
            marginBottom: 10,
        },
        title: {
            fontSize: 19,
            fontWeight: '700',
            color: Colors.textPrimary,
            marginBottom: 6,
            paddingHorizontal: 4,
        },
        row: {
            flexDirection: 'row',
            alignItems: 'center',
            gap: 12,
            minHeight: 60,
            paddingHorizontal: 10,
            borderRadius: 16,
        },
        rowSelected: {
            backgroundColor: Colors.primaryLight,
        },
        rowPressed: {
            backgroundColor: Colors.fill,
        },
        iconTile: {
            width: 38,
            height: 38,
            borderRadius: 12,
            alignItems: 'center',
            justifyContent: 'center',
            backgroundColor: Colors.fill,
        },
        iconTileSelected: {
            backgroundColor: Colors.primary,
        },
        rowText: {
            flex: 1,
            gap: 2,
        },
        rowLabel: {
            fontSize: 16,
            fontWeight: '600',
            color: Colors.textPrimary,
        },
        rowHint: {
            fontSize: 13,
            color: Colors.textSecondary,
        },
        count: {
            fontSize: 15,
            fontWeight: '600',
            color: Colors.textSecondary,
            fontVariant: ['tabular-nums'],
        },
    })
);
