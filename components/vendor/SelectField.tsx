import { Colors, Radius, Spacing, Type, themed } from '@/constants/theme'
import { Ionicons } from '@expo/vector-icons'
import React, { useMemo, useState } from 'react'
import { FlatList, Modal, Pressable, StyleSheet, Text, TextInput, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

// A dropdown box: shows the chosen value; tapping opens a bottom-sheet list
// (with a search box when the list is long). Used by the vendor catalogue filter.

export interface SelectOption {
  value: string
  label: string
  count?: number
}

const SEARCH_FROM = 10

export default function SelectField({
  label,
  value,
  options,
  allLabel,
  onChange,
  disabled,
  disabledHint,
}: {
  label: string
  value: string | null
  options: SelectOption[]
  /** Text for "no filter", e.g. "All categories" */
  allLabel: string
  onChange: (value: string | null) => void
  disabled?: boolean
  disabledHint?: string
}) {
  const insets = useSafeAreaInsets()
  const [open, setOpen] = useState(false)
  const [search, setSearch] = useState('')

  const selected = options.find((o) => o.value === value)
  const shown = useMemo(() => {
    const q = search.trim().toLowerCase()
    return q ? options.filter((o) => o.label.toLowerCase().includes(q)) : options
  }, [options, search])

  const choose = (v: string | null) => {
    onChange(v)
    setOpen(false)
    setSearch('')
  }

  return (
    <View style={styles.wrap}>
      <Text style={styles.label}>{label}</Text>
      <Pressable
        onPress={() => setOpen(true)}
        disabled={disabled}
        style={({ pressed }) => [styles.box, !!selected && styles.boxActive, disabled && styles.boxDisabled, pressed && styles.pressed]}
        accessibilityRole="combobox"
        accessibilityLabel={`${label}: ${selected?.label ?? (disabled && disabledHint ? disabledHint : allLabel)}`}
        accessibilityState={{ disabled: !!disabled, expanded: open }}
      >
        <Text style={[styles.value, !selected && styles.placeholder]} numberOfLines={1}>
          {selected?.label ?? (disabled && disabledHint ? disabledHint : allLabel)}
        </Text>
        <Ionicons name="chevron-down" size={18} color={disabled ? Colors.textTertiary : Colors.textSecondary} />
      </Pressable>

      <Modal visible={open} transparent animationType="slide" onRequestClose={() => setOpen(false)} statusBarTranslucent>
        <Pressable style={styles.backdrop} onPress={() => setOpen(false)} accessibilityRole="button" accessibilityLabel="Close" />
        <View style={[styles.sheet, { paddingBottom: Math.max(insets.bottom, 16) }]}>
          <View style={styles.handle} />
          <Text style={styles.sheetTitle} accessibilityRole="header">
            {label}
          </Text>
          {options.length >= SEARCH_FROM && (
            <View style={styles.searchBox}>
              <Ionicons name="search" size={16} color={Colors.textSecondary} />
              <TextInput
                value={search}
                onChangeText={setSearch}
                placeholder={`Search ${label.toLowerCase()}`}
                placeholderTextColor={Colors.textSecondary}
                style={styles.searchInput}
                autoCorrect={false}
                accessibilityLabel={`Search ${label.toLowerCase()}`}
              />
            </View>
          )}
          <FlatList
            data={shown}
            keyExtractor={(o) => o.value}
            keyboardShouldPersistTaps="handled"
            style={styles.list}
            ListHeaderComponent={search ? undefined : <Option label={allLabel} selected={value === null} onPress={() => choose(null)} />}
            renderItem={({ item }) => <Option label={item.label} count={item.count} selected={item.value === value} onPress={() => choose(item.value)} />}
            ListEmptyComponent={<Text style={styles.empty}>Nothing matches “{search}”.</Text>}
          />
        </View>
      </Modal>
    </View>
  )
}

function Option({ label, count, selected, onPress }: { label: string; count?: number; selected: boolean; onPress: () => void }) {
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [styles.option, selected && styles.optionSelected, pressed && styles.optionPressed]}
      accessibilityRole="radio"
      accessibilityState={{ checked: selected }}
    >
      <Text style={[styles.optionText, selected && styles.optionTextSelected]} numberOfLines={2}>
        {label}
      </Text>
      {count !== undefined && <Text style={styles.count}>{count.toLocaleString('en-IN')}</Text>}
      {selected && <Ionicons name="checkmark" size={20} color={Colors.primaryText} />}
    </Pressable>
  )
}

const styles = themed(() =>
  StyleSheet.create({
    wrap: { flex: 1, minWidth: 0 },
    label: { ...Type.caption1, fontWeight: '600', color: Colors.textSecondary, marginBottom: 4, marginLeft: 2 },
    box: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      minHeight: 46,
      paddingHorizontal: Spacing.sm + 2,
      borderRadius: Radius.lg,
      borderWidth: 1,
      borderColor: Colors.border,
      backgroundColor: Colors.surface,
    },
    boxActive: { borderColor: Colors.primaryBorder, backgroundColor: Colors.primaryLight },
    boxDisabled: { opacity: 0.6 },
    pressed: { opacity: 0.75 },
    value: { flex: 1, ...Type.subhead, fontWeight: '600', color: Colors.textPrimary },
    placeholder: { fontWeight: '400', color: Colors.textSecondary },
    backdrop: { flex: 1, backgroundColor: 'rgba(15, 23, 42, 0.4)' },
    sheet: {
      maxHeight: '75%',
      backgroundColor: Colors.surfaceElevated,
      borderTopLeftRadius: 26,
      borderTopRightRadius: 26,
      paddingHorizontal: Spacing.md,
      paddingTop: Spacing.sm,
    },
    handle: { alignSelf: 'center', width: 36, height: 5, borderRadius: 3, backgroundColor: Colors.fillStrong, marginBottom: Spacing.sm },
    sheetTitle: { ...Type.title3, color: Colors.textPrimary, marginBottom: Spacing.sm },
    searchBox: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Spacing.xs,
      minHeight: 42,
      paddingHorizontal: Spacing.sm,
      borderRadius: Radius.md,
      backgroundColor: Colors.fill,
      marginBottom: Spacing.xs,
    },
    searchInput: { flex: 1, ...Type.callout, color: Colors.textPrimary, paddingVertical: 6 },
    list: { flexGrow: 0 },
    option: { flexDirection: 'row', alignItems: 'center', gap: Spacing.sm, minHeight: 50, paddingHorizontal: Spacing.sm, borderRadius: Radius.md },
    optionSelected: { backgroundColor: Colors.primaryLight },
    optionPressed: { backgroundColor: Colors.fill },
    optionText: { flex: 1, ...Type.callout, color: Colors.textPrimary },
    optionTextSelected: { fontWeight: '700', color: Colors.primaryText },
    count: { ...Type.footnote, color: Colors.textSecondary, fontVariant: ['tabular-nums'] },
    empty: { ...Type.subhead, color: Colors.textSecondary, textAlign: 'center', padding: Spacing.lg },
  })
)
