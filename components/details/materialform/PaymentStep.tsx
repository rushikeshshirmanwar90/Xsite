import { Ionicons } from '@expo/vector-icons';
import React, { useState } from 'react';
import { Text, TextInput } from '@/i18n/native';
import { ScrollView, StyleSheet, TouchableOpacity, View } from 'react-native';
import { BillImage } from '@/utils/billUpload';
import CommitmentDateModal from '@/components/common/CommitmentDateModal';
import PaidByPicker from '@/components/partnership/PaidByPicker';
import { PaidBy, Partnership } from '@/functions/partnership';
import BillingDateModal from './BillingDateModal';
import BillUploadCard from './BillUploadCard';
import { Colors, themed } from '@/constants/theme';

export type PaymentStatus = 'full' | 'partial' | 'unpaid';

interface PaymentStepProps {
  // undefined = no payment recorded; no option pre-selected
  paymentStatus: PaymentStatus | undefined;
  amountPaid: string;
  // ISO date string (YYYY-MM-DD) or '' when no billing date entered
  billingDate: string;
  // ISO date string (YYYY-MM-DD) or '' — required once paymentStatus is
  // 'partial'/'unpaid'; when the outstanding balance will be paid.
  commitmentDate: string;
  totalCost: number;
  // Uploaded vendor bill photos for this batch
  billImages: BillImage[];
  onPaymentStatusChange: (status: PaymentStatus) => void;
  onAmountPaidChange: (amount: string) => void;
  onBillingDateChange: (isoDate: string) => void;
  onCommitmentDateChange: (isoDate: string) => void;
  onBillImagesChange: (bills: BillImage[]) => void;
  onBillUploadingChange?: (uploading: boolean) => void;
  /** Lets the form snapshot itself before the camera takes over the screen. */
  onBeforeBillCapture?: () => void | Promise<void>;
  onBack: () => void;
  onClose: (skip?: boolean) => void;
  // Who paid — shown only when the project has an active partnership
  partnership?: Partnership | null;
  myPartnerId?: string | null;
  poolBalance?: number | null;
  paidBy?: PaidBy | null;
  paidByError?: string;
  onPaidByChange?: (value: PaidBy) => void;
}

// "2026-07-06" → "06/07/2026" for display
const formatBillingDate = (iso: string) => {
  const [y, m, d] = iso.split('-');
  return `${d}/${m}/${y}`;
};

const PAYMENT_OPTIONS: {
  key: PaymentStatus;
  label: string;
  description: string;
  icon: React.ComponentProps<typeof Ionicons>['name'];
  color: string;
  bg: string;
}[] = [
  {
    key: 'full',
    label: 'Full Paid',
    description: 'Total amount has been paid',
    icon: 'checkmark-circle',
    color: Colors.successText,
    bg: Colors.successLight,
  },
  {
    key: 'partial',
    label: 'Partially Paid',
    description: 'Part of the amount has been paid',
    icon: 'time-outline',
    color: Colors.warningText,
    bg: Colors.warningLight,
  },
  {
    key: 'unpaid',
    label: 'Unpaid',
    description: 'No payment has been made yet',
    icon: 'close-circle-outline',
    color: Colors.errorText,
    bg: Colors.errorLight,
  },
];

const PaymentStep: React.FC<PaymentStepProps> = ({
  paymentStatus,
  amountPaid,
  billingDate,
  commitmentDate,
  totalCost,
  billImages,
  onPaymentStatusChange,
  onAmountPaidChange,
  onBillingDateChange,
  onCommitmentDateChange,
  onBillImagesChange,
  onBillUploadingChange,
  onBeforeBillCapture,
  onBack,
  onClose,
  partnership,
  myPartnerId,
  poolBalance,
  paidBy,
  paidByError,
  onPaidByChange,
}) => {
  const paidNum = parseFloat(amountPaid) || 0;
  const overLimit = paymentStatus === 'partial' && paidNum > totalCost;
  const [showDateModal, setShowDateModal] = useState(false);
  const [showCommitmentModal, setShowCommitmentModal] = useState(false);
  const commitmentRequired = paymentStatus === 'partial' || paymentStatus === 'unpaid';

  return (
    <View style={{ flex: 1, backgroundColor: Colors.background }}>
      {/* Header */}
      <View style={styles.header}>
        <TouchableOpacity onPress={onBack} style={styles.headerBtn}>
          <Ionicons name="arrow-back" size={22} color={Colors.textPrimary} />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Payment Status</Text>
        <TouchableOpacity onPress={() => onClose(false)} style={styles.headerBtn}>
          <Ionicons name="close" size={22} color={Colors.textSecondary} />
        </TouchableOpacity>
      </View>

      <ScrollView
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <Text style={styles.subtitle}>
          How has this material purchase been paid?
        </Text>

        {/* Total cost card */}
        <View style={styles.totalCard}>
          <View>
            <Text style={styles.totalLabel}>Total Material Cost</Text>
            <Text style={styles.totalSub}>Sum of all materials in this batch</Text>
          </View>
          <Text style={styles.totalAmount}>
            ₹{totalCost.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
          </Text>
        </View>

        {/* Payment option cards */}
        <View style={styles.optionsGroup}>
          {PAYMENT_OPTIONS.map((opt) => {
            const selected = paymentStatus === opt.key;
            return (
              <TouchableOpacity
                key={opt.key}
                style={[
                  styles.optionCard,
                  selected && { borderColor: opt.color, backgroundColor: opt.bg },
                ]}
                onPress={() => onPaymentStatusChange(opt.key)}
                activeOpacity={0.8}
              >
                <View
                  style={[
                    styles.optionIcon,
                    { backgroundColor: selected ? opt.color : '#E2E8F0' },
                  ]}
                >
                  <Ionicons
                    name={opt.icon}
                    size={20}
                    color={selected ? Colors.onPrimary : Colors.textSecondary}
                  />
                </View>
                <View style={styles.optionText}>
                  <Text
                    style={[
                      styles.optionLabel,
                      selected && { color: opt.color },
                    ]}
                  >
                    {opt.label}
                  </Text>
                  <Text style={styles.optionDesc}>{opt.description}</Text>
                </View>
                {selected && (
                  <Ionicons name="checkmark-circle" size={20} color={opt.color} />
                )}
              </TouchableOpacity>
            );
          })}
        </View>

        {/* Amount input — only for partial */}
        {paymentStatus === 'partial' && (
          <View style={[styles.amountCard, overLimit && styles.amountCardError]}>
            <Text style={styles.amountLabel}>Amount Paid (₹)</Text>
            <View style={[styles.amountRow, overLimit && styles.amountRowError]}>
              <Text style={styles.rupee}>₹</Text>
              <TextInput
                style={styles.amountInput}
                value={amountPaid}
                onChangeText={onAmountPaidChange}
                keyboardType="decimal-pad"
                placeholder="0.00"
                placeholderTextColor={Colors.textTertiary}
              />
            </View>
            {overLimit && (
              <Text style={styles.errorText}>
                Amount paid cannot exceed total cost (₹
                {totalCost.toLocaleString('en-IN', { minimumFractionDigits: 2 })})
              </Text>
            )}
            {!overLimit && paidNum > 0 && (
              <Text style={styles.remainText}>
                Remaining: ₹
                {(totalCost - paidNum).toLocaleString('en-IN', {
                  minimumFractionDigits: 2,
                })}
              </Text>
            )}
          </View>
        )}

        {/* Who paid — partnership projects only, once some money has been paid */}
        {(paymentStatus === 'full' || paymentStatus === 'partial') && onPaidByChange && (
          <PaidByPicker
            partnership={partnership ?? null}
            value={paidBy ?? null}
            onChange={onPaidByChange}
            myPartnerId={myPartnerId}
            poolBalance={poolBalance}
            error={paidByError}
          />
        )}

        {/* Commitment date — required whenever the vendor is left partial/unpaid */}
        {commitmentRequired && (
          <View style={[styles.billingCard, !commitmentDate && styles.commitmentCardRequired]}>
            <View style={styles.billingHeader}>
              <Text style={styles.billingLabel}>Commitment Date</Text>
              <Text style={styles.commitmentRequiredTag}>Required</Text>
            </View>
            <TouchableOpacity
              style={styles.billingRow}
              onPress={() => setShowCommitmentModal(true)}
              activeOpacity={0.7}
            >
              <View style={styles.billingIcon}>
                <Ionicons name="alarm-outline" size={18} color={Colors.primaryText} />
              </View>
              <Text
                style={[
                  styles.billingValue,
                  !commitmentDate && styles.billingPlaceholder,
                ]}
              >
                {commitmentDate
                  ? formatBillingDate(commitmentDate)
                  : 'When will this be paid?'}
              </Text>
              <Ionicons name="chevron-forward" size={18} color={Colors.textTertiary} />
            </TouchableOpacity>
            <Text style={styles.commitmentNote}>
              We&apos;ll remind you 2 days before, and flag it if the date passes unpaid.
            </Text>
          </View>
        )}

        {/* Billing date — optional, entered via custom modal */}
        <View style={styles.billingCard}>
          <View style={styles.billingHeader}>
            <Text style={styles.billingLabel}>Billing Date</Text>
            <Text style={styles.billingOptional}>Optional</Text>
          </View>
          <TouchableOpacity
            style={styles.billingRow}
            onPress={() => setShowDateModal(true)}
            activeOpacity={0.7}
          >
            <View style={styles.billingIcon}>
              <Ionicons name="calendar-outline" size={18} color={Colors.primaryText} />
            </View>
            <Text
              style={[
                styles.billingValue,
                !billingDate && styles.billingPlaceholder,
              ]}
            >
              {billingDate
                ? formatBillingDate(billingDate)
                : 'Enter the vendor bill date'}
            </Text>
            <Ionicons name="chevron-forward" size={18} color={Colors.textTertiary} />
          </TouchableOpacity>
        </View>

        {/* Bill photo — shown once a payment status (full / partial / unpaid) is
            chosen, so the user can attach proof of the vendor bill for the admin. */}
        {paymentStatus !== undefined && (
          <BillUploadCard
            bills={billImages}
            onBillsChange={onBillImagesChange}
            onUploadingChange={onBillUploadingChange}
            onBeforeCapture={onBeforeBillCapture}
          />
        )}
      </ScrollView>

      <BillingDateModal
        visible={showDateModal}
        value={billingDate}
        onConfirm={onBillingDateChange}
        onClear={() => onBillingDateChange('')}
        onClose={() => setShowDateModal(false)}
      />

      <CommitmentDateModal
        visible={showCommitmentModal}
        value={commitmentDate}
        onConfirm={onCommitmentDateChange}
        onClose={() => setShowCommitmentModal(false)}
      />
    </View>
  );
};

const styles = themed(() => (StyleSheet.create({
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 16,
    backgroundColor: Colors.surface,
    borderBottomWidth: 1,
    borderBottomColor: Colors.border,
  },
  headerBtn: {
    padding: 6,
  },
  headerTitle: {
    flex: 1,
    fontSize: 17,
    fontWeight: '700',
    color: Colors.textPrimary,
    marginHorizontal: 8,
  },
  content: {
    padding: 20,
    gap: 16,
    // Room for the floating "Submit Materials" bar so the last card
    // (billing date) can scroll fully into view above it.
    paddingBottom: 140,
  },
  subtitle: {
    fontSize: 14,
    color: Colors.textSecondary,
  },
  totalCard: {
    backgroundColor: Colors.surface,
    borderRadius: 14,
    padding: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderWidth: 1,
    borderColor: Colors.border,
  },
  totalLabel: {
    fontSize: 13,
    fontWeight: '600',
    color: Colors.textPrimary,
    marginBottom: 2,
  },
  totalSub: {
    fontSize: 11,
    color: Colors.textTertiary,
  },
  totalAmount: {
    fontSize: 19,
    fontWeight: '700',
    color: Colors.textPrimary,
  },
  optionsGroup: {
    gap: 10,
  },
  optionCard: {
    backgroundColor: Colors.surface,
    borderRadius: 14,
    padding: 16,
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1.5,
    borderColor: Colors.border,
    gap: 16,
  },
  optionIcon: {
    width: 42,
    height: 42,
    borderRadius: 12,
    justifyContent: 'center',
    alignItems: 'center',
  },
  optionText: {
    flex: 1,
  },
  optionLabel: {
    fontSize: 15,
    fontWeight: '700',
    color: Colors.textPrimary,
    marginBottom: 2,
  },
  optionDesc: {
    fontSize: 12,
    color: Colors.textSecondary,
  },
  amountCard: {
    backgroundColor: Colors.surface,
    borderRadius: 14,
    padding: 16,
    borderWidth: 1,
    borderColor: Colors.border,
    gap: 10,
  },
  amountCardError: {
    borderColor: Colors.error,
  },
  amountLabel: {
    fontSize: 13,
    fontWeight: '600',
    color: Colors.textPrimary,
  },
  amountRow: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1.5,
    borderColor: Colors.border,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    gap: 6,
  },
  amountRowError: {
    borderColor: Colors.error,
  },
  rupee: {
    fontSize: 19,
    fontWeight: '700',
    color: Colors.textPrimary,
  },
  amountInput: {
    flex: 1,
    fontSize: 19,
    fontWeight: '600',
    color: Colors.textPrimary,
    padding: 0,
  },
  errorText: {
    fontSize: 12,
    color: Colors.errorText,
    fontWeight: '500',
  },
  remainText: {
    fontSize: 12,
    color: Colors.successText,
    fontWeight: '500',
  },
  billingCard: {
    backgroundColor: Colors.surface,
    borderRadius: 14,
    padding: 16,
    borderWidth: 1,
    borderColor: Colors.border,
    gap: 10,
  },
  billingHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  billingLabel: {
    fontSize: 13,
    fontWeight: '600',
    color: Colors.textPrimary,
  },
  billingOptional: {
    fontSize: 11,
    fontWeight: '600',
    color: Colors.textTertiary,
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  commitmentCardRequired: {
    borderColor: Colors.warning,
  },
  commitmentRequiredTag: {
    fontSize: 11,
    fontWeight: '700',
    color: Colors.warningText,
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  commitmentNote: {
    fontSize: 11,
    color: Colors.textTertiary,
    lineHeight: 15,
  },
  billingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1.5,
    borderColor: Colors.border,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    gap: 10,
  },
  billingIcon: {
    width: 30,
    height: 30,
    borderRadius: 8,
    backgroundColor: Colors.fill,
    justifyContent: 'center',
    alignItems: 'center',
  },
  billingValue: {
    flex: 1,
    fontSize: 15,
    fontWeight: '600',
    color: Colors.textPrimary,
  },
  billingPlaceholder: {
    color: Colors.textTertiary,
    fontWeight: '400',
  },
})));

export default PaymentStep;
