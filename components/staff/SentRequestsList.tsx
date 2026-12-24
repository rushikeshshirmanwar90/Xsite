import { Colors, themed } from '@/constants/theme';
import { Alert, rawText, Text, toast, tr } from '@/i18n/native';
import { cancelStaffRequest, roleLabel, type SentStaffRequest } from '@/services/staffRequestService';
import { serverMessage } from '@/utils/serverMessage';
import React, { useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';

interface SentRequestsListProps {
  requests: SentStaffRequest[];
  onChanged: () => void;
}

/** For the owner/admin: people asked to join who haven't said yes. */
const SentRequestsList: React.FC<SentRequestsListProps> = ({ requests, onChanged }) => {
  const [cancellingId, setCancellingId] = useState<string | null>(null);

  const cancel = async (request: SentStaffRequest) => {
    setCancellingId(request._id);
    try {
      await cancelStaffRequest(request._id);
    } catch (e) {
      toast.error(serverMessage(e, 'Could not cancel the request. Please try again.'));
    } finally {
      setCancellingId(null);
      onChanged();
    }
  };

  const confirmCancel = (request: SentStaffRequest) =>
    Alert.alert('Cancel request?', `${request.staff.name} will no longer be able to accept it.`, [
      { text: 'Keep', style: 'cancel' },
      { text: 'Cancel request', style: 'destructive', onPress: () => cancel(request) },
    ]);

  return (
    <View style={styles.card}>
      {requests.map((request, i) => (
        <View key={request._id} style={[styles.row, i > 0 && styles.divider]}>
          <View style={styles.text}>
            <Text style={styles.name}>{rawText(request.staff.name)}</Text>
            <Text style={styles.meta}>{roleLabel(request.staff.role)}</Text>
            <Text style={[styles.status, request.status === 'declined' && styles.declined]}>
              {request.status === 'declined' ? 'Declined' : 'Waiting for their answer'}
            </Text>
          </View>
          {request.status === 'pending' && (
            <Pressable
              style={({ pressed }) => [styles.cancelBtn, pressed && { opacity: 0.6 }]}
              onPress={() => confirmCancel(request)}
              disabled={!!cancellingId}
              accessibilityRole="button"
              accessibilityLabel={tr(`Cancel request to ${request.staff.name}`)}
            >
              {cancellingId === request._id
                ? <ActivityIndicator size="small" color={Colors.textPrimary} />
                : <Text style={styles.cancelText}>Cancel</Text>}
            </Pressable>
          )}
        </View>
      ))}
    </View>
  );
};

const styles = themed(() => (StyleSheet.create({
  card: { borderRadius: 16, borderWidth: 1, borderColor: Colors.border, backgroundColor: Colors.surface, marginBottom: 10 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14 },
  divider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: Colors.border },
  text: { flex: 1, gap: 2 },
  name: { fontSize: 16, fontWeight: '600', color: Colors.textPrimary },
  meta: { fontSize: 14, color: Colors.textSecondary },
  status: { fontSize: 14, fontWeight: '600', color: Colors.warningText },
  declined: { color: Colors.errorText },
  cancelBtn: { minHeight: 44, minWidth: 80, paddingHorizontal: 14, borderRadius: 12, backgroundColor: Colors.fill, alignItems: 'center', justifyContent: 'center' },
  cancelText: { fontSize: 14, fontWeight: '700', color: Colors.textPrimary },
})));

export default SentRequestsList;
