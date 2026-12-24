import { Colors, themed } from '@/constants/theme';
import { rawText, Text, TextInput, toast, tr } from '@/i18n/native';
import MatchedName from '@/components/staff/MatchedName';
import { useStaffSearch } from '@/hooks/useStaffSearch';
import { type FoundStaff, roleLabel, sendStaffRequest } from '@/services/staffRequestService';
import { serverMessage } from '@/utils/serverMessage';
import { initialsOf } from '@/utils/staffSearch';
import { Ionicons } from '@expo/vector-icons';
import React, { useRef, useState } from 'react';
import { ActivityIndicator, Keyboard, Modal, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

interface AddStaffModalProps {
  visible: boolean;
  /** What was already typed in the team search */
  initialQuery?: string;
  onClose: () => void;
  /** A request was sent, so the waiting list has changed */
  onSent: () => void;
}

const LoadingRows = () => (
  <View style={styles.list} accessibilityLabel={tr('Searching')}>
    {[0, 1, 2, 3].map((i) => (
      <View key={i} style={styles.card}>
        <View style={[styles.avatar, styles.bone]} />
        <View style={styles.cardText}>
          <View style={[styles.bone, styles.boneName]} />
          <View style={[styles.bone, styles.boneMeta]} />
        </View>
      </View>
    ))}
  </View>
);

const Message = ({ icon, title, body, children }: { icon: React.ComponentProps<typeof Ionicons>['name']; title: string; body: string; children?: React.ReactNode }) => (
  <View style={styles.message}>
    <View style={styles.messageIcon}><Ionicons name={icon} size={30} color={Colors.primaryText} /></View>
    <Text style={styles.messageTitle}>{title}</Text>
    <Text style={styles.messageBody}>{body}</Text>
    {children}
  </View>
);

// Mounted only while the modal is open, so each visit starts fresh
const StaffSearch: React.FC<Omit<AddStaffModalProps, 'visible'>> = ({ initialQuery = '', onClose, onSent }) => {
  const insets = useSafeAreaInsets();
  const [text, setText] = useState(initialQuery);
  const [sendingId, setSendingId] = useState<string | null>(null);
  const sending = useRef(false);

  const { query, hint, failed, searching, shown, setResults, retry } = useStaffSearch(text);

  const send = async (person: FoundStaff) => {
    if (sending.current) return;
    sending.current = true;
    setSendingId(person._id);
    try {
      await sendStaffRequest(person._id);
      setResults((r) => r && { ...r, staff: r.staff.map((s) => (s._id === person._id ? { ...s, state: 'pending' } : s)) });
      toast.success('Request sent. They join your team when they accept.');
      onSent();
    } catch (e) {
      toast.error(serverMessage(e, 'Could not send the request. Please try again.'));
    } finally {
      sending.current = false;
      setSendingId(null);
    }
  };

  return (
    <View style={[styles.screen, { paddingTop: insets.top }]}>
      <View style={styles.bar}>
        <Pressable style={({ pressed }) => [styles.back, pressed && styles.dim]} onPress={onClose} accessibilityRole="button" accessibilityLabel={tr('Back')}>
          <Ionicons name="arrow-back" size={24} color={Colors.textPrimary} />
        </Pressable>
        <View style={styles.field}>
          <Ionicons name="search" size={20} color={Colors.textSecondary} />
          <TextInput
            style={styles.input}
            value={text}
            onChangeText={setText}
            onSubmitEditing={() => Keyboard.dismiss()}
            placeholder="Search by name or phone number"
            placeholderTextColor={Colors.textSecondary}
            autoFocus
            returnKeyType="search"
            autoCorrect={false}
            autoCapitalize="none"
            maxLength={80}
            accessibilityLabel={tr('Search by name or phone number')}
          />
          {searching && <ActivityIndicator size="small" color={Colors.primaryText} />}
          {text.length > 0 && (
            <Pressable style={styles.clear} onPress={() => setText('')} hitSlop={8} accessibilityRole="button" accessibilityLabel={tr('Clear search')}>
              <Ionicons name="close-circle" size={20} color={Colors.textSecondary} />
            </Pressable>
          )}
        </View>
      </View>
      {!!hint && <Text style={styles.hint} accessibilityLiveRegion="polite">{hint}</Text>}

      <ScrollView
        style={styles.scroll}
        contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 24 }]}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        automaticallyAdjustKeyboardInsets
      >
        {!query ? (
          <Message icon="people-outline" title="Find staff to add" body="Type a name or phone number. Results show as you type. Tap Add to send a request; they join when they accept." />
        ) : failed ? (
          <Message icon="cloud-offline-outline" title="Search didn't work" body={failed}>
            <Pressable style={({ pressed }) => [styles.addBtn, pressed && styles.dim]} onPress={retry} accessibilityRole="button">
              <Text style={styles.addText}>Try again</Text>
            </Pressable>
          </Message>
        ) : searching && !shown?.staff.length ? (
          <LoadingRows />
        ) : shown && shown.staff.length === 0 ? (
          <Message icon="search" title="No registered staff found" body="Check the number or name. If they are new, ask them to register as staff in the app first." />
        ) : shown ? (
          <View style={[styles.list, searching && styles.dim]}>
            <Text style={styles.count}>{shown.staff.length === 1 ? '1 person found' : `${shown.staff.length} people found`}</Text>
            {shown.staff.map((person) => (
              <View key={person._id} style={styles.card}>
                <View style={styles.avatar}><Text style={styles.initials} translate={false}>{initialsOf(person.name)}</Text></View>
                <View style={styles.cardText}>
                  <MatchedName name={person.name} query={shown.query} />
                  <Text style={styles.meta}>{roleLabel(person.role)}</Text>
                  {!!person.phone && <Text style={styles.meta}>{rawText(person.phone)}</Text>}
                </View>
                {person.state === 'none' ? (
                  <Pressable
                    style={({ pressed }) => [styles.addBtn, (pressed || !!sendingId) && styles.dim]}
                    onPress={() => send(person)}
                    disabled={!!sendingId}
                    accessibilityRole="button"
                    accessibilityLabel={tr(`Send request to ${person.name}`)}
                  >
                    {sendingId === person._id ? <ActivityIndicator size="small" color={Colors.onPrimary} /> : (
                      <>
                        <Ionicons name="add" size={18} color={Colors.onPrimary} />
                        <Text style={styles.addText}>Add</Text>
                      </>
                    )}
                  </Pressable>
                ) : (
                  <View style={[styles.state, person.state === 'member' && styles.stateMember]}>
                    <Ionicons name={person.state === 'member' ? 'checkmark-circle' : 'time-outline'} size={16} color={person.state === 'member' ? Colors.successText : Colors.warningText} />
                    <Text style={[styles.stateText, person.state === 'member' && styles.stateTextMember]}>
                      {person.state === 'member' ? 'On your team' : 'Request sent'}
                    </Text>
                  </View>
                )}
              </View>
            ))}
          </View>
        ) : null}
      </ScrollView>
    </View>
  );
};

/** Full-screen search for registered staff, by name or phone number. Add sends them a request. */
const AddStaffModal: React.FC<AddStaffModalProps> = ({ visible, ...search }) => (
  <Modal visible={visible} animationType="slide" statusBarTranslucent onRequestClose={search.onClose}>
    {visible && <StaffSearch {...search} />}
  </Modal>
);

const styles = themed(() => (StyleSheet.create({
  screen: { flex: 1, backgroundColor: Colors.background },
  bar: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingLeft: 4, paddingRight: 16, paddingVertical: 8, backgroundColor: Colors.surface },
  back: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  field: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 48, paddingHorizontal: 12, borderRadius: 14, borderWidth: 1.5, borderColor: Colors.primary, backgroundColor: Colors.surface },
  input: { flex: 1, fontSize: 16, color: Colors.textPrimary, paddingVertical: 10 },
  clear: { padding: 4 },
  hint: { paddingHorizontal: 20, paddingBottom: 10, fontSize: 14, fontWeight: '500', color: Colors.textSecondary, backgroundColor: Colors.surface },
  scroll: { flex: 1, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: Colors.border },
  content: { padding: 16 },
  dim: { opacity: 0.6 },
  list: { gap: 10 },
  count: { fontSize: 14, fontWeight: '500', color: Colors.textSecondary },
  card: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderRadius: 16, borderWidth: 1, borderColor: Colors.border, backgroundColor: Colors.surface },
  avatar: { width: 48, height: 48, borderRadius: 24, backgroundColor: Colors.primaryLight, alignItems: 'center', justifyContent: 'center' },
  initials: { fontSize: 16, fontWeight: '700', color: Colors.primaryText },
  cardText: { flex: 1, gap: 2 },
  meta: { fontSize: 14, color: Colors.textSecondary },
  addBtn: { flexDirection: 'row', gap: 4, minHeight: 44, minWidth: 80, paddingHorizontal: 14, borderRadius: 12, backgroundColor: Colors.primary, alignItems: 'center', justifyContent: 'center' },
  addText: { fontSize: 15, fontWeight: '700', color: Colors.onPrimary },
  state: { flexDirection: 'row', alignItems: 'center', gap: 4, maxWidth: 130, paddingHorizontal: 10, paddingVertical: 8, borderRadius: 10, backgroundColor: Colors.warningLight },
  stateMember: { backgroundColor: Colors.successLight },
  stateText: { flexShrink: 1, fontSize: 13, fontWeight: '600', color: Colors.warningText },
  stateTextMember: { color: Colors.successText },
  bone: { backgroundColor: Colors.fillStrong },
  boneName: { height: 14, width: '60%', borderRadius: 7 },
  boneMeta: { height: 12, width: '35%', borderRadius: 6, marginTop: 6 },
  message: { alignItems: 'center', gap: 10, paddingTop: 48, paddingHorizontal: 16 },
  messageIcon: { width: 64, height: 64, borderRadius: 20, backgroundColor: Colors.primaryLight, alignItems: 'center', justifyContent: 'center' },
  messageTitle: { fontSize: 18, fontWeight: '700', color: Colors.textPrimary, textAlign: 'center' },
  messageBody: { fontSize: 15, lineHeight: 22, color: Colors.textSecondary, textAlign: 'center' },
})));

export default AddStaffModal;
