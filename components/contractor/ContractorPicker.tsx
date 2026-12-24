import MatchedName from '@/components/staff/MatchedName';
import { Colors, themed } from '@/constants/theme';
import { useStaffSearch } from '@/hooks/useStaffSearch';
import { rawText, Text, TextInput, tr } from '@/i18n/native';
import { roleLabel } from '@/services/staffRequestService';
import { filterTeam, initialsOf } from '@/utils/staffSearch';
import { Ionicons } from '@expo/vector-icons';
import React, { useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';

// Who gets the contract: someone on the team, or (owner and admins) anyone registered in the app.
// A person who is not on the team joins it when the contract is saved; the server does that.

export interface PickedPerson {
  _id: string;
  name: string;
  role: string;
  /** full for the team, last digits only for others */
  phone: string;
  onTeam: boolean;
}

interface Props {
  team: PickedPerson[];
  loadingTeam: boolean;
  /** Owner and admins also find people who are not on the team */
  canSearchAll: boolean;
  value: PickedPerson | null;
  onChange: (person: PickedPerson | null) => void;
  error?: string;
}

const TEAM_SHOWN = 5;

const PersonRow = ({ person, query, onPress }: { person: PickedPerson; query: string; onPress: () => void }) => (
  <Pressable
    style={({ pressed }) => [styles.row, pressed && styles.pressed]}
    onPress={onPress}
    accessibilityRole="button"
    accessibilityLabel={tr(`Choose ${person.name}`)}
  >
    <View style={styles.avatar}><Text style={styles.initials} translate={false}>{initialsOf(person.name)}</Text></View>
    <View style={styles.rowText}>
      <MatchedName name={person.name} query={query} />
      <Text style={styles.meta}>{roleLabel(person.role)}{person.phone ? <>{'  ·  '}{rawText(person.phone)}</> : null}</Text>
    </View>
    <Ionicons name="add-circle-outline" size={24} color={Colors.primaryText} />
  </Pressable>
);

const ContractorPicker: React.FC<Props> = ({ team, loadingTeam, canSearchAll, value, onChange, error }) => {
  const [text, setText] = useState('');
  const { query, hint, failed, searching, shown, retry } = useStaffSearch(text, canSearchAll);

  if (value) {
    return (
      <View>
        <View style={[styles.row, styles.chosen]}>
          <View style={styles.avatar}><Text style={styles.initials} translate={false}>{initialsOf(value.name)}</Text></View>
          <View style={styles.rowText}>
            <Text style={styles.name}>{rawText(value.name)}</Text>
            <Text style={styles.meta}>{roleLabel(value.role)}{value.phone ? <>{'  ·  '}{rawText(value.phone)}</> : null}</Text>
          </View>
          <Pressable style={({ pressed }) => [styles.change, pressed && styles.pressed]} onPress={() => { onChange(null); setText(''); }} accessibilityRole="button" accessibilityLabel={tr('Change contractor')}>
            <Text style={styles.changeText}>Change</Text>
          </Pressable>
        </View>
        {!value.onTeam && (
          <View style={styles.note}>
            <Ionicons name="information-circle-outline" size={18} color={Colors.primaryText} />
            <Text style={styles.noteText}>Not on your team yet. They join your team when you add this contract.</Text>
          </View>
        )}
      </View>
    );
  }

  const matches = filterTeam(team, query);
  const mine = query ? matches : matches.slice(0, TEAM_SHOWN);
  const onTeam = new Set(team.map((p) => p._id));
  const others = (shown?.staff ?? [])
    .filter((p) => !onTeam.has(p._id))
    .map((p): PickedPerson => ({ _id: p._id, name: p.name, role: p.role, phone: p.phone, onTeam: p.state === 'member' }));
  const nobody = !!query && !loadingTeam && !searching && !failed && mine.length === 0 && others.length === 0;

  return (
    <View>
      <View style={[styles.field, !!error && styles.fieldError]}>
        <Ionicons name="search" size={20} color={Colors.textSecondary} />
        <TextInput
          style={styles.input}
          value={text}
          onChangeText={setText}
          placeholder="Search by name or phone number"
          placeholderTextColor={Colors.textSecondary}
          autoCorrect={false}
          autoCapitalize="none"
          returnKeyType="search"
          maxLength={80}
          accessibilityLabel={tr('Search by name or phone number')}
        />
        {searching && <ActivityIndicator size="small" color={Colors.primaryText} />}
        {text.length > 0 && (
          <Pressable onPress={() => setText('')} hitSlop={12} accessibilityRole="button" accessibilityLabel={tr('Clear search')}>
            <Ionicons name="close-circle" size={20} color={Colors.textSecondary} />
          </Pressable>
        )}
      </View>
      {!!error && <Text style={styles.error}>{error}</Text>}

      {loadingTeam && <ActivityIndicator style={styles.loading} color={Colors.primaryText} />}
      {mine.length > 0 && (
        <>
          <Text style={styles.group}>Your team</Text>
          <View style={styles.list}>
            {mine.map((p) => <PersonRow key={p._id} person={p} query={query} onPress={() => onChange(p)} />)}
          </View>
          {mine.length < matches.length && <Text style={styles.help}>{matches.length - mine.length} more. Type a name to find them.</Text>}
        </>
      )}
      {others.length > 0 && (
        <>
          <Text style={styles.group}>Registered on Xsite, not on your team</Text>
          <View style={styles.list}>
            {others.map((p) => <PersonRow key={p._id} person={p} query={query} onPress={() => onChange(p)} />)}
          </View>
        </>
      )}
      {canSearchAll && !!failed && (
        <Pressable onPress={retry} accessibilityRole="button" style={styles.retry}>
          <Text style={styles.error}>{failed}</Text>
          <Text style={styles.changeText}>Try again</Text>
        </Pressable>
      )}
      {nobody && (
        <Text style={styles.help}>
          {!canSearchAll ? 'Nobody on your team matches. The owner or an admin can add someone new.'
            : hint ? 'Nobody on your team matches. Keep typing to search everyone on Xsite.'
              : 'Nobody found. Ask the contractor to register in the app as staff, then search again.'}
        </Text>
      )}
      {canSearchAll && !!hint && <Text style={styles.help} accessibilityLiveRegion="polite">{hint}</Text>}
    </View>
  );
};

const styles = themed(() => StyleSheet.create({
  field: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 50, paddingHorizontal: 12, borderRadius: 12, borderWidth: 1, borderColor: Colors.border, backgroundColor: Colors.surface },
  fieldError: { borderColor: Colors.errorText },
  input: { flex: 1, fontSize: 16, color: Colors.textPrimary, paddingVertical: 10 },
  loading: { marginTop: 12 },
  group: { fontSize: 13, fontWeight: '600', color: Colors.textSecondary, marginTop: 14, marginBottom: 6 },
  list: { borderRadius: 12, borderWidth: 1, borderColor: Colors.border, backgroundColor: Colors.surface, overflow: 'hidden' },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 60, paddingHorizontal: 12, paddingVertical: 8 },
  chosen: { borderRadius: 12, borderWidth: 1.5, borderColor: Colors.primary, backgroundColor: Colors.surface },
  pressed: { opacity: 0.6 },
  avatar: { width: 40, height: 40, borderRadius: 20, backgroundColor: Colors.primaryLight, alignItems: 'center', justifyContent: 'center' },
  initials: { fontSize: 14, fontWeight: '700', color: Colors.primaryText },
  rowText: { flex: 1, gap: 2 },
  name: { fontSize: 16, fontWeight: '600', color: Colors.textPrimary },
  meta: { fontSize: 13, color: Colors.textSecondary },
  change: { minHeight: 44, paddingHorizontal: 12, alignItems: 'center', justifyContent: 'center' },
  changeText: { fontSize: 14, fontWeight: '700', color: Colors.primaryText },
  note: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 8, padding: 12, borderRadius: 10, backgroundColor: Colors.primaryLight },
  noteText: { flex: 1, fontSize: 14, lineHeight: 20, color: Colors.primaryText },
  help: { fontSize: 14, lineHeight: 20, color: Colors.textSecondary, marginTop: 8 },
  retry: { minHeight: 44, justifyContent: 'center', gap: 2 },
  error: { fontSize: 13, color: Colors.errorText, marginTop: 6 },
}));

export default ContractorPicker;
