import CustomTextInput from '@/components/common/CustomTextInput';
import PaidByPicker from '@/components/partnership/PaidByPicker';
import { Loading, Notice } from '@/components/progress/parts';
import VendorScreenHeader from '@/components/vendor/VendorScreenHeader';
import { Colors, themed } from '@/constants/theme';
import { errorMessage, formatRupees, PaidBy } from '@/functions/partnership';
import { useProjectPartnership } from '@/hooks/useProjectPartnership';
import { Alert, rawText, Text, toast, tr } from '@/i18n/native';
import { addWatchman, fetchWatchmen, paidFor, paySalary, updateWatchman, type Watchman } from '@/services/watchmanService';
import { Ionicons } from '@expo/vector-icons';
import { useLocalSearchParams } from 'expo-router';
import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Linking, Modal, Platform, Pressable, ScrollView, StyleSheet, TouchableOpacity, View } from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

const monthKey = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
const thisMonth = () => monthKey(new Date());
const shiftMonth = (month: string, by: number) => {
  const [y, m] = month.split('-').map(Number);
  return monthKey(new Date(y, m - 1 + by, 1));
};
const monthLabel = (month: string) => {
  const [y, m] = month.split('-').map(Number);
  return new Date(y, m - 1, 1).toLocaleDateString('en-IN', { month: 'long', year: 'numeric' });
};
const digits = (text: string) => text.replace(/[^\d]/g, '');

type Form = { kind: 'details'; watchman?: Watchman } | { kind: 'pay'; watchman: Watchman };

/** The project's watchman: salary, this month's payment and past payments */
export default function WatchmanScreen() {
  const params = useLocalSearchParams();
  const projectId = String(params.projectId ?? '');
  const projectName = String(params.projectName ?? '');
  const [watchmen, setWatchmen] = useState<Watchman[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [form, setForm] = useState<Form | null>(null);

  const load = useCallback(async () => {
    try {
      setWatchmen(await fetchWatchmen(projectId));
      setFailed(false);
    } catch {
      setFailed(true);
      toast.error("Couldn't load the watchman. Try again.");
    }
  }, [projectId]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- first load
    load();
  }, [load]);

  const setActive = async (watchman: Watchman, active: boolean) => {
    try {
      await updateWatchman(watchman._id, { active });
      await load();
    } catch (error) {
      toast.error(errorMessage(error, "Couldn't save. Try again."));
    }
  };

  const confirmLeft = (watchman: Watchman) =>
    Alert.alert('Watchman has left?', 'Past payments stay saved. You can bring the watchman back later.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Yes, left', style: 'destructive', onPress: () => setActive(watchman, false) },
    ]);

  const month = thisMonth();

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <VendorScreenHeader
        title="Watchman"
        fallback="/(tabs)"
        right={
          !!watchmen?.length && (
            <TouchableOpacity style={styles.iconBtn} onPress={() => setForm({ kind: 'details' })} accessibilityRole="button" accessibilityLabel={tr('Add watchman')}>
              <Ionicons name="add" size={26} color={Colors.primaryText} />
            </TouchableOpacity>
          )
        }
      />
      {!watchmen ? (
        failed ? <Notice icon="cloud-offline-outline" title="Couldn't load" text="Check your connection and try again." action="Retry" onAction={load} /> : <Loading />
      ) : watchmen.length === 0 ? (
        <Notice icon="shield-outline" title="No watchman yet" text="Add the watchman's name and monthly salary, then record each payment here." action="Add watchman" onAction={() => setForm({ kind: 'details' })} />
      ) : (
        <ScrollView contentContainerStyle={styles.content}>
          {watchmen.map((w) => {
            const paid = paidFor(w, month);
            const left = Math.max(0, w.monthlySalary - paid);
            return (
              <View key={w._id} style={[styles.card, !w.active && styles.cardLeft]}>
                <View style={styles.topRow}>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.name}>{rawText(w.name)}</Text>
                    <Text style={styles.muted}>{formatRupees(w.monthlySalary)} a month</Text>
                  </View>
                  {!!w.phone && (
                    <TouchableOpacity style={styles.iconBtn} onPress={() => Linking.openURL(`tel:${w.phone}`)} accessibilityRole="button" accessibilityLabel={tr('Call')}>
                      <Ionicons name="call-outline" size={22} color={Colors.primaryText} />
                    </TouchableOpacity>
                  )}
                  <TouchableOpacity style={styles.iconBtn} onPress={() => setForm({ kind: 'details', watchman: w })} accessibilityRole="button" accessibilityLabel={tr('Edit')}>
                    <Ionicons name="create-outline" size={22} color={Colors.primaryText} />
                  </TouchableOpacity>
                </View>

                {w.active ? (
                  <View style={styles.monthBox}>
                    <Text style={styles.muted}>{monthLabel(month)}</Text>
                    <View style={styles.line}>
                      <Text style={styles.label}>Paid</Text>
                      <Text style={styles.value}>{formatRupees(paid)}</Text>
                    </View>
                    <View style={styles.line}>
                      <Text style={styles.label}>Left to pay</Text>
                      <Text style={[styles.value, { color: left > 0 ? Colors.warningText : Colors.successText }]}>{formatRupees(left)}</Text>
                    </View>
                  </View>
                ) : (
                  <Text style={styles.muted}>Not working here now</Text>
                )}
                {/* Also after the watchman has left: the last salary may still be due */}
                <TouchableOpacity style={styles.primaryBtn} activeOpacity={0.85} onPress={() => setForm({ kind: 'pay', watchman: w })} accessibilityRole="button">
                  <Text style={styles.primaryText}>Add payment</Text>
                </TouchableOpacity>

                {w.payments.length > 0 && (
                  <View>
                    <Text style={styles.heading}>Payments</Text>
                    {w.payments.map((p) => (
                      <View key={p._id} style={styles.payment}>
                        <View style={{ flex: 1 }}>
                          <Text style={styles.label}>{monthLabel(p.salaryMonth)}</Text>
                          <Text style={styles.muted}>
                            Paid on {new Date(p.addedAt).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' })}
                          </Text>
                        </View>
                        <Text style={styles.value}>{formatRupees(p.amount)}</Text>
                      </View>
                    ))}
                  </View>
                )}

                <TouchableOpacity style={styles.textBtn} onPress={() => (w.active ? confirmLeft(w) : setActive(w, true))} accessibilityRole="button">
                  <Text style={styles.textBtnLabel}>{w.active ? 'Watchman has left' : 'Working here again'}</Text>
                </TouchableOpacity>
              </View>
            );
          })}
        </ScrollView>
      )}

      {form && (
        <Sheet title={form.kind === 'pay' ? 'Add payment' : form.watchman ? 'Edit watchman' : 'Add watchman'} onClose={() => setForm(null)}>
          {form.kind === 'pay' ? (
            <PayForm projectId={projectId} projectName={projectName} watchman={form.watchman} onDone={() => { setForm(null); load(); }} />
          ) : (
            <DetailsForm projectId={projectId} watchman={form.watchman} onDone={() => { setForm(null); load(); }} />
          )}
        </Sheet>
      )}
    </SafeAreaView>
  );
}

const Sheet = ({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) => {
  const insets = useSafeAreaInsets();
  return (
    <Modal visible transparent animationType="fade" statusBarTranslucent navigationBarTranslucent onRequestClose={onClose}>
      <KeyboardAvoidingView style={styles.overlay} behavior="padding" enabled={Platform.OS !== 'web'}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel={tr('Close')} />
        <View style={styles.sheet}>
          <View style={styles.topRow}>
            <Text style={[styles.name, { flex: 1 }]} accessibilityRole="header">{title}</Text>
            <TouchableOpacity style={styles.iconBtn} onPress={onClose} accessibilityRole="button" accessibilityLabel={tr('Close')}>
              <Ionicons name="close" size={24} color={Colors.textPrimary} />
            </TouchableOpacity>
          </View>
          <ScrollView style={{ flexGrow: 0, flexShrink: 1 }} keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 16, paddingTop: 8, paddingBottom: Math.max(insets.bottom, 16) }}>
            {children}
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
};

const SaveButton = ({ label, saving, onPress }: { label: string; saving: boolean; onPress: () => void }) => (
  <TouchableOpacity style={[styles.primaryBtn, saving && { opacity: 0.6 }]} activeOpacity={0.85} disabled={saving} onPress={onPress} accessibilityRole="button" accessibilityState={{ busy: saving, disabled: saving }}>
    {saving ? <ActivityIndicator color={Colors.onPrimary} /> : <Text style={styles.primaryText}>{label}</Text>}
  </TouchableOpacity>
);

const DetailsForm = ({ projectId, watchman, onDone }: { projectId: string; watchman?: Watchman; onDone: () => void }) => {
  const [name, setName] = useState(watchman?.name ?? '');
  const [phone, setPhone] = useState(watchman?.phone ?? '');
  const [salary, setSalary] = useState(watchman ? String(watchman.monthlySalary) : '');
  const [errors, setErrors] = useState<{ name?: string; phone?: string; salary?: string }>({});
  const [saving, setSaving] = useState(false);

  const save = async () => {
    const next = {
      ...(name.trim() ? {} : { name: "Enter the watchman's name" }),
      ...(phone && phone.length !== 10 ? { phone: 'Enter a 10-digit phone number' } : {}),
      ...(Number(salary) > 0 ? {} : { salary: 'Enter the monthly salary' }),
    };
    setErrors(next);
    if (Object.keys(next).length) return;
    setSaving(true);
    try {
      const fields = { name: name.trim(), phone, monthlySalary: Number(salary) };
      await (watchman ? updateWatchman(watchman._id, fields) : addWatchman(projectId, fields));
      onDone();
    } catch (error) {
      toast.error(errorMessage(error, "Couldn't save. Try again."));
      setSaving(false);
    }
  };

  return (
    <>
      <CustomTextInput label="Name" value={name} onChangeText={setName} error={errors.name} maxLength={80} />
      <CustomTextInput label="Phone (optional)" value={phone} onChangeText={(t: string) => setPhone(digits(t))} error={errors.phone} keyboardType="phone-pad" maxLength={10} />
      <CustomTextInput label="Monthly salary (₹)" value={salary} onChangeText={(t: string) => setSalary(digits(t))} error={errors.salary} keyboardType="number-pad" maxLength={7} />
      <SaveButton label="Save" saving={saving} onPress={save} />
    </>
  );
};

const PayForm = ({ projectId, projectName, watchman, onDone }: { projectId: string; projectName: string; watchman: Watchman; onDone: () => void }) => {
  const leftFor = (m: string) => Math.max(0, watchman.monthlySalary - paidFor(watchman, m));
  const [month, setMonth] = useState(thisMonth());
  // What is still owed for the month, until the user types something else
  const [typed, setTyped] = useState<string | null>(null);
  const amount = typed ?? (leftFor(month) ? String(leftFor(month)) : '');
  const [error, setError] = useState('');
  const [paidByError, setPaidByError] = useState('');
  const [saving, setSaving] = useState(false);
  const partnership = useProjectPartnership(projectId);
  const [paidByChoice, setPaidBy] = useState<PaidBy | null>(null);
  const paidBy = paidByChoice ?? partnership.defaultPaidBy;

  const move = (by: number) => {
    setMonth(shiftMonth(month, by));
    setTyped(null);
    setError('');
  };

  const pay = async () => {
    if (!(Number(amount) > 0)) return setError('Enter the amount paid');
    if (partnership.activePartnership && !paidBy) return setPaidByError('Choose who paid.');
    setSaving(true);
    try {
      await paySalary({
        projectId, projectName, watchman, month, monthLabel: monthLabel(month), amount: Number(amount),
        paidBy: partnership.activePartnership ? paidBy : null,
      });
      toast.success('Payment saved');
      onDone();
    } catch (e) {
      toast.error(errorMessage(e, "Couldn't save the payment. Try again."));
      setSaving(false);
    }
  };

  return (
    <>
      <Text style={styles.label}>{rawText(watchman.name)}</Text>
      <View style={styles.monthPicker}>
        <TouchableOpacity style={styles.iconBtn} onPress={() => move(-1)} accessibilityRole="button" accessibilityLabel={tr('Previous month')}>
          <Ionicons name="chevron-back" size={22} color={Colors.primaryText} />
        </TouchableOpacity>
        <View style={{ flex: 1, alignItems: 'center' }}>
          <Text style={styles.value}>{monthLabel(month)}</Text>
          <Text style={styles.muted}>Left to pay: {formatRupees(leftFor(month))}</Text>
        </View>
        <TouchableOpacity style={[styles.iconBtn, month >= thisMonth() && { opacity: 0.3 }]} disabled={month >= thisMonth()} onPress={() => move(1)} accessibilityRole="button" accessibilityLabel={tr('Next month')}>
          <Ionicons name="chevron-forward" size={22} color={Colors.primaryText} />
        </TouchableOpacity>
      </View>
      <CustomTextInput label="Amount paid (₹)" value={amount} onChangeText={(t: string) => { setTyped(digits(t)); setError(''); }} error={error} keyboardType="number-pad" maxLength={7} />
      <PaidByPicker
        partnership={partnership.activePartnership}
        value={paidBy}
        onChange={(value) => { setPaidBy(value); setPaidByError(''); }}
        myPartnerId={partnership.myPartnerId}
        poolBalance={partnership.summary?.pool.balance}
        error={paidByError}
      />
      <SaveButton label="Save payment" saving={saving} onPress={pay} />
    </>
  );
};

const styles = themed(() =>
  StyleSheet.create({
    safe: { flex: 1, backgroundColor: Colors.background },
    content: { padding: 16, gap: 12, paddingBottom: 48 },
    card: { backgroundColor: Colors.surface, borderRadius: 16, borderWidth: 1, borderColor: Colors.border, padding: 16, gap: 14 },
    cardLeft: { backgroundColor: Colors.background },
    topRow: { flexDirection: 'row', alignItems: 'center', gap: 4 },
    iconBtn: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
    name: { fontSize: 20, fontWeight: '700', color: Colors.textPrimary },
    muted: { fontSize: 14, color: Colors.textSecondary },
    label: { fontSize: 16, color: Colors.textPrimary },
    value: { fontSize: 17, fontWeight: '700', color: Colors.textPrimary, fontVariant: ['tabular-nums'] },
    heading: { fontSize: 16, fontWeight: '700', color: Colors.textPrimary, marginBottom: 4 },
    monthBox: { gap: 8, padding: 14, borderRadius: 12, backgroundColor: Colors.background },
    line: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 },
    payment: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: Colors.border },
    primaryBtn: { minHeight: 50, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: Colors.primary },
    primaryText: { fontSize: 16, fontWeight: '700', color: Colors.onPrimary },
    textBtn: { minHeight: 44, alignItems: 'center', justifyContent: 'center' },
    textBtnLabel: { fontSize: 15, fontWeight: '600', color: Colors.textSecondary },
    overlay: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(15,23,42,0.45)' },
    sheet: { maxHeight: '90%', backgroundColor: Colors.surface, borderTopLeftRadius: 24, borderTopRightRadius: 24, paddingHorizontal: 16, paddingTop: 16 },
    monthPicker: { flexDirection: 'row', alignItems: 'center', borderRadius: 14, borderWidth: 1, borderColor: Colors.border, paddingVertical: 8 },
  })
);
