import { Colors, themed } from '@/constants/theme';
import { useAuth } from '@/contexts/AuthContext';
import { Alert, rawText, Text, toast, tr } from '@/i18n/native';
import { answerStaffRequest, getReceivedRequests, type ReceivedStaffRequest } from '@/services/staffRequestService';
import { serverMessage } from '@/utils/serverMessage';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect } from 'expo-router';
import React, { useCallback, useState } from 'react';
import { ActivityIndicator, AppState, Pressable, StyleSheet, View } from 'react-native';

const CHECK_EVERY_MS = 30000;

interface StaffRequestsCardProps {
  /** After joining a company, once the saved login has been updated */
  onJoined?: () => void;
}

/** For staff: companies asking them to join. Shows nothing when there are none. */
const StaffRequestsCard: React.FC<StaffRequestsCardProps> = ({ onJoined }) => {
  const { forceRefresh } = useAuth();
  const [requests, setRequests] = useState<ReceivedStaffRequest[]>([]);
  const [busy, setBusy] = useState<{ id: string; action: 'accept' | 'decline' } | null>(null);

  const load = useCallback(async () => {
    try {
      setRequests(await getReceivedRequests());
    } catch {
      // Checked again shortly; keep showing what we have
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      load();
      const timer = setInterval(load, CHECK_EVERY_MS);
      const appState = AppState.addEventListener('change', (state) => { if (state === 'active') load(); });
      return () => {
        clearInterval(timer);
        appState.remove();
      };
    }, [load])
  );

  const answer = async (request: ReceivedStaffRequest, action: 'accept' | 'decline') => {
    if (busy) return;
    setBusy({ id: request._id, action });
    try {
      await answerStaffRequest(request._id, action);
      setRequests((list) => list.filter((r) => r._id !== request._id));
      if (action === 'accept') {
        toast.success(`You joined ${request.company.name}`);
        await forceRefresh();
        onJoined?.();
      } else {
        toast.success('Request declined');
      }
    } catch (e) {
      toast.error(serverMessage(e, 'Could not send your answer. Please try again.'));
      load();
    } finally {
      setBusy(null);
    }
  };

  const confirmDecline = (request: ReceivedStaffRequest) =>
    Alert.alert('Decline request?', `You won't be added to ${request.company.name}. They can ask again.`, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Decline', style: 'destructive', onPress: () => answer(request, 'decline') },
    ]);

  if (requests.length === 0) return null;

  return (
    <View style={styles.wrap}>
      <Text style={styles.heading} accessibilityRole="header">Team requests</Text>
      {requests.map((request) => {
        const working = busy?.id === request._id ? busy.action : null;
        return (
          <View key={request._id} style={styles.card}>
            <View style={styles.top}>
              <View style={styles.icon}>
                <Ionicons name="business" size={22} color={Colors.primaryText} />
              </View>
              <View style={styles.text}>
                <Text style={styles.name}>{rawText(request.company.name)}</Text>
                {!!request.company.city && <Text style={styles.meta}>{rawText(request.company.city)}</Text>}
                <Text style={styles.meta}>wants to add you to their team</Text>
              </View>
            </View>
            <View style={styles.buttons}>
              <Pressable
                style={({ pressed }) => [styles.btn, styles.declineBtn, (pressed || !!busy) && styles.dim]}
                onPress={() => confirmDecline(request)}
                disabled={!!busy}
                accessibilityRole="button"
                accessibilityLabel={tr(`Decline ${request.company.name}`)}
              >
                {working === 'decline' ? <ActivityIndicator size="small" color={Colors.textPrimary} /> : <Text style={styles.declineText}>Decline</Text>}
              </Pressable>
              <Pressable
                style={({ pressed }) => [styles.btn, styles.acceptBtn, (pressed || !!busy) && styles.dim]}
                onPress={() => answer(request, 'accept')}
                disabled={!!busy}
                accessibilityRole="button"
                accessibilityLabel={tr(`Accept ${request.company.name}`)}
              >
                {working === 'accept' ? <ActivityIndicator size="small" color={Colors.onPrimary} /> : <Text style={styles.acceptText}>Accept</Text>}
              </Pressable>
            </View>
          </View>
        );
      })}
    </View>
  );
};

const styles = themed(() => (StyleSheet.create({
  wrap: { gap: 12, marginBottom: 16 },
  heading: { fontSize: 19, fontWeight: '700', color: Colors.textPrimary },
  card: { padding: 16, gap: 16, borderRadius: 16, borderWidth: 1, borderColor: Colors.primaryBorder, backgroundColor: Colors.surface },
  top: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  icon: { width: 44, height: 44, borderRadius: 12, backgroundColor: Colors.primaryLight, alignItems: 'center', justifyContent: 'center' },
  text: { flex: 1, gap: 2 },
  name: { fontSize: 17, fontWeight: '700', color: Colors.textPrimary },
  meta: { fontSize: 14, lineHeight: 20, color: Colors.textSecondary },
  buttons: { flexDirection: 'row', gap: 12 },
  btn: { flex: 1, minHeight: 48, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  declineBtn: { backgroundColor: Colors.fill },
  acceptBtn: { backgroundColor: Colors.primary },
  dim: { opacity: 0.6 },
  declineText: { fontSize: 15, fontWeight: '700', color: Colors.textPrimary },
  acceptText: { fontSize: 15, fontWeight: '700', color: Colors.onPrimary },
})));

export default StaffRequestsCard;
