import ContractorPicker, { type PickedPerson } from '@/components/contractor/ContractorPicker';
import WorkItemsEditor from '@/components/contractor/WorkItemsEditor';
import PaidByPicker from '@/components/partnership/PaidByPicker';
import { Colors, themed } from '@/constants/theme';
import { type PaidBy, reportLedgerResult } from '@/functions/partnership';
import { invalidateProjectPartnership, useProjectPartnership } from '@/hooks/useProjectPartnership';
import { isAdmin, useUser } from '@/hooks/useUser';
import { rawText, Text, TextInput, toast, tr } from '@/i18n/native';
import apiClient from '@/utils/axiosConfig';
import type { Place } from '@/utils/buildings';
import {
  editorBody, editorTotal, hasWorkRates, parseRupeesToPaise, rememberRate, shareText, validateAdvance, validateEditor, type EditorRow,
} from '@/utils/contractWork';
import { METHODS, methodLabel, moneyText, newRequestId } from '@/utils/payments';
import { todayYmd } from '@/utils/recordPayment';
import { isNoAnswer, serverMessage } from '@/utils/serverMessage';
import { Ionicons } from '@expo/vector-icons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Haptics from 'expo-haptics';
import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

// Add a contractor: who, what work, the price, and the advance if one is given. The contract and
// its advance are saved together. Also edits the work type, amount and schedule of a contract.

interface ContractorFormModalProps {
  visible: boolean;
  onClose: () => void;
  projectId: string;
  clientId: string;
  /** The project's buildings; with none, a contract covers the whole project */
  places: Place[];
  /** Building chosen before the form opened, if any */
  defaultPlaceId?: string;
  onSuccess?: () => void;
  contractorToEdit?: any;
}

const OTHER_WORK = 'Other Works';
const WORK_TYPES = [
  'Civil / Structural Works',
  'RCC contractor',
  'Electrical Works',
  'Plumbing & Sanitary Works',
  'Finishing Works',
  'Waterproofing & Treatment Works',
  'Mechanical & HVAC Works',
  'Fire Fighting & Safety Works',
  'External & Infrastructure Works',
  'Site Management & Support Staff',
  'Equipment Operators',
  'Security & Housekeeping',
  OTHER_WORK,
];
const SCHEDULES = [
  { key: 'daily', label: 'Daily' },
  { key: 'weekly', label: 'Weekly' },
  { key: 'monthly', label: 'Monthly' },
];
const SHARES = [10, 20, 25];
const LAST_RATES = 'contractor_last_rates';

type Errors = Partial<Record<'person' | 'type' | 'price' | 'where' | 'advance' | 'method' | 'date' | 'paidBy' | 'server', string>>;

const cleanMoney = (t: string) => t.replace(/[^0-9.,]/g, '');
const dayBefore = () => {
  const d = new Date();
  d.setDate(d.getDate() - 1);
  return todayYmd(d);
};

const Choice = ({ label, active, onPress, grow }: { label: React.ReactNode; active: boolean; onPress: () => void; grow?: boolean }) => (
  <Pressable
    onPress={onPress}
    style={({ pressed }) => [styles.choice, grow && styles.grow, active && styles.choiceActive, pressed && styles.pressed]}
    accessibilityRole="radio"
    accessibilityState={{ checked: active }}
  >
    <Text style={[styles.choiceText, active && styles.choiceTextActive]}>{label}</Text>
  </Pressable>
);

const Section = ({ title, children, onLayout }: { title: string; children: React.ReactNode; onLayout?: (y: number) => void }) => (
  <View style={styles.section} onLayout={(e) => onLayout?.(e.nativeEvent.layout.y)}>
    <Text style={styles.sectionTitle} accessibilityRole="header">{title}</Text>
    {children}
  </View>
);

const Problem = ({ text }: { text?: string }) => (text ? <Text style={styles.error} accessibilityLiveRegion="polite">{text}</Text> : null);

// Mounted only while the form is open, so each visit starts fresh
const Form: React.FC<Omit<ContractorFormModalProps, 'visible'>> = ({
  onClose, projectId, clientId, places, defaultPlaceId, onSuccess, contractorToEdit,
}) => {
  const insets = useSafeAreaInsets();
  const { user } = useUser();
  const editing = !!contractorToEdit;
  const rated = hasWorkRates(contractorToEdit);

  const [team, setTeam] = useState<PickedPerson[]>([]);
  const [loadingTeam, setLoadingTeam] = useState(!editing);
  const [person, setPerson] = useState<PickedPerson | null>(null);

  const savedType: string = contractorToEdit?.contractType ?? '';
  const [workType, setWorkType] = useState(savedType && !WORK_TYPES.includes(savedType) ? OTHER_WORK : savedType);
  const [customType, setCustomType] = useState(savedType && !WORK_TYPES.includes(savedType) ? savedType : '');
  const [typesOpen, setTypesOpen] = useState(false);

  const [priceBy, setPriceBy] = useState<'total' | 'rates'>('total');
  const [amountText, setAmountText] = useState(contractorToEdit?.totalAmount ? String(contractorToEdit.totalAmount) : '');
  const [rows, setRows] = useState<EditorRow[]>([{ name: '', unit: 'sqft', qtyText: '', rateText: '' }]);
  const [remembered, setRemembered] = useState<Record<string, number>>({});
  // A building's id, 'project', or '' until the user chooses
  const [where, setWhere] = useState(defaultPlaceId ?? '');
  const [schedule, setSchedule] = useState<string>(contractorToEdit?.paymentSchedule ?? 'weekly');

  const [advanceText, setAdvanceText] = useState('');
  const [method, setMethod] = useState<string | null>(null);
  const [dateText, setDateText] = useState(todayYmd());
  const [note, setNote] = useState('');
  const partnershipInfo = useProjectPartnership(editing ? undefined : projectId);
  const partnership = partnershipInfo.activePartnership;
  const [paidByChoice, setPaidByChoice] = useState<PaidBy | null>(null);
  const paidBy = paidByChoice ?? partnershipInfo.defaultPaidBy ?? null;

  const [errors, setErrors] = useState<Errors>({});
  const [saving, setSaving] = useState(false);
  const busy = useRef(false);
  // The same form sent again after a lost answer keeps its request id, so it is saved once
  const lastSent = useRef({ body: '', requestId: '' });
  const scroll = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const tops = useRef<Record<string, number>>({});

  useEffect(() => {
    if (editing) return;
    let open = true;
    AsyncStorage.getItem(LAST_RATES).then((v) => open && v && setRemembered(JSON.parse(v))).catch(() => undefined);
    apiClient.get('/api/staff', { params: { clientId } })
      .then((res) => {
        const list = ((res.data as { data?: any[] }).data ?? []).map((s): PickedPerson => ({
          _id: String(s._id), name: `${s.firstName ?? ''} ${s.lastName ?? ''}`.trim() || 'Staff', role: s.role ?? '', phone: String(s.phoneNumber ?? ''), onTeam: true,
        }));
        if (open) setTeam(list);
      })
      .catch(() => open && toast.error("Couldn't load your team. Go back and try again."))
      .finally(() => open && setLoadingTeam(false));
    return () => { open = false; };
  }, [clientId, editing]);

  const contractType = (workType === OTHER_WORK ? customType.trim().replace(/\s+/g, ' ') || (editing ? '' : OTHER_WORK) : workType);
  const contractPaise = priceBy === 'rates' && !editing ? editorTotal(rows) : parseRupeesToPaise(amountText) ?? 0;
  const advancePaise = parseRupeesToPaise(advanceText) ?? 0;
  const clear = (...keys: (keyof Errors)[]) => setErrors((e) => ({ ...e, server: undefined, ...Object.fromEntries(keys.map((k) => [k, undefined])) }));

  const check = (): Errors => {
    const found: Errors = {};
    if (!editing && !person) found.person = 'Choose the contractor';
    if (!contractType) found.type = 'Choose the type of work';
    if (editing ? !rated : priceBy === 'total') {
      if (contractPaise <= 0) found.price = 'Enter the contract amount';
    } else if (!editing) {
      const problem = validateEditor(rows);
      if (problem) found.price = problem;
    }
    if (editing) return found;
    if (places.length > 0 && !where) found.where = 'Choose a building or the whole project';
    // The advance is compared with the contract amount, so that comes first
    const advance = validateAdvance({ amountText: advanceText, method, dateText, missingPaidBy: !!partnership && !paidBy }, contractPaise, todayYmd());
    return found.price ? { ...found, ...advance, advance: undefined } : { ...found, ...advance };
  };

  const send = () => {
    if (editing) {
      return apiClient.patch('/api/contractor', {
        contractorId: contractorToEdit._id,
        action: 'edit_contractor',
        contractType,
        ...(rated ? {} : { totalAmount: contractPaise / 100 }),
        paymentSchedule: schedule,
      });
    }
    const place = places.find((p) => p.id === where);
    const body = {
      projectId,
      sectionId: place?.id,
      sectionIds: place ? [place.id] : [],
      staffId: person!._id,
      contractType,
      workItems: priceBy === 'rates' ? editorBody(rows) : [{ name: contractType, unit: 'fixed', amount: contractPaise }],
      paymentSchedule: schedule,
      ...(advancePaise > 0
        ? {
            advance: { amount: advancePaise, paymentDate: dateText, notes: [methodLabel(method), note.trim()].filter(Boolean).join('. ') },
            ...(partnership && paidBy ? { paidBy } : {}),
          }
        : {}),
    };
    const text = JSON.stringify(body);
    if (lastSent.current.body !== text) lastSent.current = { body: text, requestId: newRequestId('contract') };
    return apiClient.post('/api/contractor', { ...body, requestId: lastSent.current.requestId });
  };

  const save = async () => {
    if (busy.current) return;
    const found = check();
    setErrors(found);
    const first = (['person', 'type', 'price', 'where', 'advance', 'method', 'date', 'paidBy'] as const).find((k) => found[k]);
    if (first) {
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
      const section = first === 'method' || first === 'date' || first === 'paidBy' ? 'advance' : first;
      scroll.current?.scrollTo({ y: Math.max(0, (tops.current[section] ?? 0) - 12), animated: true });
      return;
    }
    busy.current = true;
    setSaving(true);
    try {
      const res = await send();
      const answer = res.data as { success?: boolean; message?: string; data?: { existing?: boolean; addedToTeam?: boolean; partnershipLedger?: Parameters<typeof reportLedgerResult>[0] } };
      if (!answer.success) throw new Error(answer.message);
      if (answer.data?.existing) {
        setErrors({ server: 'This person already has this work here. Open their contract to change it, or choose another type of work.' });
        return;
      }
      if (!editing && priceBy === 'rates') {
        let memory = remembered;
        for (const r of rows) {
          const rupees = (parseRupeesToPaise(r.rateText) ?? 0) / 100;
          if (r.unit !== 'fixed' && rupees > 0) memory = rememberRate(memory, r.name, r.unit, rupees);
        }
        AsyncStorage.setItem(LAST_RATES, JSON.stringify(memory)).catch(() => undefined);
      }
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      if (editing) toast.success('Contract updated');
      else toast.success(answer.data?.addedToTeam ? `${person!.name} is added as a contractor and is on your team` : `${person!.name} is added as a contractor`);
      if (advancePaise > 0) {
        reportLedgerResult(answer.data?.partnershipLedger);
        if (partnership) invalidateProjectPartnership(projectId);
      }
      onSuccess?.();
      onClose();
    } catch (e) {
      setErrors({
        server: isNoAnswer(e)
          ? 'No answer from the server. Tap the button again: it is saved only once.'
          : serverMessage(e, 'Could not save the contract. Please try again.'),
      });
    } finally {
      busy.current = false;
      setSaving(false);
    }
  };

  const editedName = [contractorToEdit?.staffId?.firstName, contractorToEdit?.staffId?.lastName].filter(Boolean).join(' ');

  return (
    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={[styles.screen, { paddingTop: insets.top }]}>
      <View style={styles.header}>
        <Pressable style={({ pressed }) => [styles.back, pressed && styles.pressed]} onPress={onClose} accessibilityRole="button" accessibilityLabel={tr('Back')}>
          <Ionicons name="arrow-back" size={24} color={Colors.textPrimary} />
        </Pressable>
        <View style={styles.grow}>
          <Text style={styles.title}>{editing ? 'Edit contract' : 'Add contractor'}</Text>
          {editing && !!editedName && <Text style={styles.subtitle}>{rawText(editedName)}</Text>}
        </View>
      </View>

      <ScrollView ref={scroll} contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag">
        {!editing && (
          <Section title="Contractor" onLayout={(y) => { tops.current.person = y; }}>
            <ContractorPicker team={team.filter((p) => p._id !== user?._id)} loadingTeam={loadingTeam} canSearchAll={isAdmin(user)} value={person} onChange={(p) => { setPerson(p); clear('person'); }} error={errors.person} />
          </Section>
        )}

        <Section title="Type of work" onLayout={(y) => { tops.current.type = y; }}>
          <Pressable
            style={({ pressed }) => [styles.select, !!errors.type && styles.inputError, pressed && styles.pressed]}
            onPress={() => setTypesOpen(!typesOpen)}
            accessibilityRole="button"
            accessibilityState={{ expanded: typesOpen }}
          >
            <Text style={[styles.selectText, !workType && styles.placeholder]}>{workType || 'Choose the type of work'}</Text>
            <Ionicons name={typesOpen ? 'chevron-up' : 'chevron-down'} size={20} color={Colors.textSecondary} />
          </Pressable>
          {typesOpen && (
            <View style={styles.options}>
              {WORK_TYPES.map((t, i) => (
                <Pressable
                  key={t}
                  style={({ pressed }) => [styles.option, i > 0 && styles.optionLine, pressed && styles.pressed]}
                  onPress={() => { setWorkType(t); setTypesOpen(false); clear('type'); }}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: workType === t }}
                >
                  <Text style={[styles.optionText, workType === t && styles.optionTextActive]}>{t}</Text>
                  {workType === t && <Ionicons name="checkmark" size={20} color={Colors.primaryText} />}
                </Pressable>
              ))}
            </View>
          )}
          {workType === OTHER_WORK && !typesOpen && (
            <TextInput style={styles.input} value={customType} onChangeText={(t) => { setCustomType(t); clear('type'); }} placeholder="Name the work, for example: Gate and grill" placeholderTextColor={Colors.textTertiary} maxLength={100} accessibilityLabel={tr('Name of the work')} />
          )}
          <Problem text={errors.type} />
        </Section>

        <Section title="Contract amount" onLayout={(y) => { tops.current.price = y; }}>
          {editing && rated ? (
            <Text style={styles.help}>This contract has a rate for each work. Change the rates in its account.</Text>
          ) : (
            <>
              {!editing && (
                <View style={styles.choices} accessibilityRole="radiogroup">
                  <Choice grow label="Total amount" active={priceBy === 'total'} onPress={() => { setPriceBy('total'); clear('price', 'advance'); }} />
                  <Choice grow label="Rate for each work" active={priceBy === 'rates'} onPress={() => { setPriceBy('rates'); clear('price', 'advance'); }} />
                </View>
              )}
              {editing || priceBy === 'total' ? (
                <View style={[styles.moneyField, !!errors.price && styles.inputError]}>
                  <Text style={styles.rupee}>₹</Text>
                  <TextInput style={styles.moneyInput} value={amountText} onChangeText={(t) => { setAmountText(cleanMoney(t)); clear('price', 'advance'); }} keyboardType="decimal-pad" placeholder="Total for the whole work" placeholderTextColor={Colors.textTertiary} accessibilityLabel={tr('Contract amount in rupees')} />
                </View>
              ) : (
                <WorkItemsEditor rows={rows} onChange={(r) => { setRows(r); clear('price', 'advance'); }} remembered={remembered} />
              )}
              <Problem text={errors.price} />
            </>
          )}
        </Section>

        {!editing && places.length > 0 && (
          <Section title="Where is the work?" onLayout={(y) => { tops.current.where = y; }}>
            <View style={styles.choices} accessibilityRole="radiogroup">
              <Choice label="Whole project" active={where === 'project'} onPress={() => { setWhere('project'); clear('where'); }} />
              {places.map((p) => <Choice key={p.id} label={rawText(p.name)} active={where === p.id} onPress={() => { setWhere(p.id); clear('where'); }} />)}
            </View>
            <Problem text={errors.where} />
          </Section>
        )}

        {!editing && (
          <Section title="Advance payment (optional)" onLayout={(y) => { tops.current.advance = y; }}>
            <Text style={styles.help}>Only if you have already given money. It is on top of the work bills and counts toward the contract amount.</Text>
            <View style={[styles.moneyField, !!errors.advance && styles.inputError]}>
              <Text style={styles.rupee}>₹</Text>
              <TextInput style={styles.moneyInput} value={advanceText} onChangeText={(t) => { setAdvanceText(cleanMoney(t)); clear('advance', 'method', 'date', 'paidBy'); }} keyboardType="decimal-pad" placeholder="Advance given" placeholderTextColor={Colors.textTertiary} accessibilityLabel={tr('Advance in rupees')} />
              {advanceText.length > 0 && (
                <Pressable onPress={() => { setAdvanceText(''); clear('advance', 'method', 'date', 'paidBy'); }} hitSlop={12} accessibilityRole="button" accessibilityLabel={tr('Remove the advance')}>
                  <Ionicons name="close-circle" size={20} color={Colors.textSecondary} />
                </Pressable>
              )}
            </View>
            {contractPaise > 0 && (
              <View style={styles.choices}>
                {SHARES.map((s) => (
                  <Choice key={s} label={`${s}%`} active={advanceText === shareText(contractPaise, s)} onPress={() => { setAdvanceText(shareText(contractPaise, s)); clear('advance'); }} />
                ))}
              </View>
            )}
            <Problem text={errors.advance} />

            {advancePaise > 0 && (
              <>
                <Text style={styles.label}>How was it paid?</Text>
                <View style={styles.choices} accessibilityRole="radiogroup">
                  {METHODS.map((m) => <Choice key={m.key} label={m.label} active={method === m.key} onPress={() => { setMethod(m.key); clear('method'); }} />)}
                </View>
                <Problem text={errors.method} />

                <PaidByPicker
                  partnership={partnership}
                  value={paidBy}
                  onChange={(v) => { setPaidByChoice(v); clear('paidBy'); }}
                  myPartnerId={partnershipInfo.myPartnerId}
                  poolBalance={partnershipInfo.summary?.pool.balance}
                  error={errors.paidBy}
                  style={styles.paidBy}
                />

                <Text style={styles.label}>Date paid</Text>
                <View style={styles.choices}>
                  <Choice label="Today" active={dateText === todayYmd()} onPress={() => { setDateText(todayYmd()); clear('date'); }} />
                  <Choice label="Yesterday" active={dateText === dayBefore()} onPress={() => { setDateText(dayBefore()); clear('date'); }} />
                  <TextInput
                    style={[styles.input, styles.dateInput, !!errors.date && styles.inputError]}
                    value={dateText}
                    onChangeText={(t) => { setDateText(t.replace(/[^0-9-]/g, '').slice(0, 10)); clear('date'); }}
                    placeholder="YYYY-MM-DD"
                    placeholderTextColor={Colors.textTertiary}
                    keyboardType="numbers-and-punctuation"
                    accessibilityLabel={tr('Date paid, year-month-day')}
                  />
                </View>
                <Problem text={errors.date} />

                <TextInput style={styles.input} value={note} onChangeText={setNote} placeholder="Note or reference (optional)" placeholderTextColor={Colors.textTertiary} maxLength={300} accessibilityLabel={tr('Note or reference')} />

                {contractPaise >= advancePaise && (
                  <View style={styles.sum}>
                    <View style={styles.sumLine}><Text style={styles.sumLabel}>Contract amount</Text><Text style={styles.sumValue}>{moneyText(contractPaise)}</Text></View>
                    <View style={styles.sumLine}><Text style={styles.sumLabel}>Advance given</Text><Text style={styles.sumValue}>- {moneyText(advancePaise)}</Text></View>
                    <View style={[styles.sumLine, styles.sumTotal]}><Text style={styles.sumLabel}>Left to pay</Text><Text style={styles.sumStrong}>{moneyText(contractPaise - advancePaise)}</Text></View>
                  </View>
                )}
              </>
            )}
          </Section>
        )}

        <Section title="How often do you pay?">
          <View style={styles.choices} accessibilityRole="radiogroup">
            {SCHEDULES.map((s) => <Choice grow key={s.key} label={s.label} active={schedule === s.key} onPress={() => setSchedule(s.key)} />)}
          </View>
        </Section>
      </ScrollView>

      <View style={[styles.footer, { paddingBottom: insets.bottom + 12 }]}>
        <Problem text={errors.server} />
        <Pressable style={({ pressed }) => [styles.save, (pressed || saving) && styles.pressed]} onPress={save} disabled={saving} accessibilityRole="button" accessibilityState={{ busy: saving }}>
          {saving ? <ActivityIndicator color={Colors.onPrimary} /> : (
            <Text style={styles.saveText}>
              {editing ? 'Save changes' : advancePaise > 0 ? `Add contractor with ${moneyText(advancePaise)} advance` : 'Add contractor'}
            </Text>
          )}
        </Pressable>
      </View>
    </KeyboardAvoidingView>
  );
};

export const ContractorFormModal: React.FC<ContractorFormModalProps> = ({ visible, ...form }) => (
  <Modal visible={visible} animationType="slide" statusBarTranslucent onRequestClose={form.onClose}>
    {visible && <Form {...form} />}
  </Modal>
);

const styles = themed(() => StyleSheet.create({
  screen: { flex: 1, backgroundColor: Colors.background },
  grow: { flex: 1 },
  pressed: { opacity: 0.6 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 4, minHeight: 56, backgroundColor: Colors.surface, borderBottomWidth: 1, borderBottomColor: Colors.border },
  back: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  title: { fontSize: 20, fontWeight: '700', color: Colors.textPrimary },
  subtitle: { fontSize: 14, color: Colors.textSecondary },
  body: { padding: 16, paddingBottom: 32, gap: 24 },
  section: { gap: 10 },
  sectionTitle: { fontSize: 16, fontWeight: '700', color: Colors.textPrimary },
  label: { fontSize: 14, fontWeight: '600', color: Colors.textSecondary, marginTop: 6 },
  help: { fontSize: 14, lineHeight: 20, color: Colors.textSecondary },
  error: { fontSize: 14, lineHeight: 20, color: Colors.errorText },
  select: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 50, paddingHorizontal: 14, borderRadius: 12, borderWidth: 1, borderColor: Colors.border, backgroundColor: Colors.surface },
  selectText: { flex: 1, fontSize: 16, color: Colors.textPrimary },
  placeholder: { color: Colors.textTertiary },
  options: { borderRadius: 12, borderWidth: 1, borderColor: Colors.border, backgroundColor: Colors.surface, overflow: 'hidden' },
  option: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 48, paddingHorizontal: 14 },
  optionLine: { borderTopWidth: 1, borderTopColor: Colors.borderLight },
  optionText: { flex: 1, fontSize: 15, color: Colors.textPrimary },
  optionTextActive: { fontWeight: '700', color: Colors.primaryText },
  input: { minHeight: 48, paddingHorizontal: 14, paddingVertical: 10, borderRadius: 12, borderWidth: 1, borderColor: Colors.border, backgroundColor: Colors.surface, fontSize: 16, color: Colors.textPrimary },
  inputError: { borderColor: Colors.errorText },
  dateInput: { flexGrow: 1, minWidth: 130, minHeight: 44, paddingVertical: 6 },
  moneyField: { flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 54, paddingHorizontal: 14, borderRadius: 12, borderWidth: 1, borderColor: Colors.border, backgroundColor: Colors.surface },
  rupee: { fontSize: 20, fontWeight: '700', color: Colors.textSecondary },
  moneyInput: { flex: 1, fontSize: 20, fontWeight: '700', color: Colors.textPrimary, paddingVertical: 10 },
  choices: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  choice: { minHeight: 44, minWidth: 64, paddingHorizontal: 14, paddingVertical: 8, borderRadius: 12, borderWidth: 1, borderColor: Colors.border, backgroundColor: Colors.surface, alignItems: 'center', justifyContent: 'center' },
  choiceActive: { borderColor: Colors.primary, backgroundColor: Colors.primaryLight },
  choiceText: { fontSize: 14, fontWeight: '600', color: Colors.textSecondary, textAlign: 'center' },
  choiceTextActive: { color: Colors.primaryText, fontWeight: '700' },
  paidBy: { marginTop: 6 },
  sum: { marginTop: 4, padding: 14, gap: 8, borderRadius: 12, backgroundColor: Colors.fill },
  sumLine: { flexDirection: 'row', justifyContent: 'space-between', gap: 12 },
  sumTotal: { paddingTop: 8, borderTopWidth: 1, borderTopColor: Colors.border },
  sumLabel: { flexShrink: 1, fontSize: 14, color: Colors.textSecondary },
  sumValue: { fontSize: 14, fontWeight: '600', color: Colors.textPrimary },
  sumStrong: { fontSize: 17, fontWeight: '800', color: Colors.textPrimary },
  footer: { gap: 8, paddingHorizontal: 16, paddingTop: 12, borderTopWidth: 1, borderTopColor: Colors.border, backgroundColor: Colors.surface },
  save: { minHeight: 52, paddingHorizontal: 16, borderRadius: 14, backgroundColor: Colors.primary, alignItems: 'center', justifyContent: 'center' },
  saveText: { fontSize: 16, fontWeight: '700', color: Colors.onPrimary, textAlign: 'center' },
}));
