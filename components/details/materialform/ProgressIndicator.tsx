import React from 'react';
import { StyleSheet, Text, TextStyle, View, ViewStyle } from 'react-native';

interface ProgressIndicatorProps {
  currentStep: number;
}

const STEPS = [
  { step: 0, label: 'Materials' },
  { step: 1, label: 'Photos' },
  { step: 2, label: 'Review' },
  { step: 3, label: 'Payment' },
];

const ProgressIndicator: React.FC<ProgressIndicatorProps> = ({ currentStep }) => {
  return (
    <View style={styles.progressContainer}>
      <View style={styles.progressBar}>
        {STEPS.map((s, idx) => (
          <React.Fragment key={s.step}>
            {idx > 0 && (
              <View
                style={[
                  styles.progressLine,
                  currentStep >= s.step && styles.progressLineActive,
                ]}
              />
            )}
            <View
              style={[
                styles.progressStep,
                currentStep >= s.step && styles.progressStepActive,
              ]}
            >
              <Text
                style={[
                  styles.progressStepNumber,
                  currentStep >= s.step && styles.progressStepNumberActive,
                ]}
              >
                {s.step + 1}
              </Text>
            </View>
          </React.Fragment>
        ))}
      </View>
      <View style={styles.progressLabels}>
        {STEPS.map((s) => (
          <Text
            key={s.step}
            style={[
              styles.progressLabel,
              currentStep >= s.step && styles.progressLabelActive,
            ]}
          >
            {s.label}
          </Text>
        ))}
      </View>
    </View>
  );
};

type Styles = {
  [key: string]: ViewStyle | TextStyle | any;
};

const styles = StyleSheet.create<Styles>({
  progressContainer: {
    backgroundColor: '#fff',
    paddingVertical: 14,
    paddingHorizontal: 16,
    borderBottomWidth: 1,
    borderBottomColor: '#E2E8F0',
  },
  progressBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 8,
  },
  progressStep: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: '#E2E8F0',
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
  },
  progressStepActive: {
    backgroundColor: '#3A78B5',
  },
  progressStepNumber: {
    fontSize: 14,
    fontWeight: '600' as const,
    color: '#64748B',
  },
  progressStepNumberActive: {
    color: '#fff',
  },
  progressLine: {
    flex: 1,
    maxWidth: 42,
    height: 2,
    backgroundColor: '#E2E8F0',
    marginHorizontal: 4,
  },
  progressLineActive: {
    backgroundColor: '#3A78B5',
  },
  progressLabels: {
    flexDirection: 'row' as const,
    justifyContent: 'space-between' as const,
  },
  progressLabel: {
    fontSize: 11,
    color: '#64748B',
    flex: 1,
    textAlign: 'center' as const,
    fontWeight: '500' as const,
  },
  progressLabelActive: {
    color: '#3A78B5',
    fontWeight: '700' as const,
  },
});

export default ProgressIndicator;
