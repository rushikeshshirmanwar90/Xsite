import React, { useState } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  Alert,
  ScrollView,
} from 'react-native';
import { useSimpleNotifications } from '@/hooks/useSimpleNotifications';
import { useAuth } from '@/contexts/AuthContext';
import { Colors, themed } from '@/constants/theme';

interface UsageUpdateFormProps {
  projectId: string;
  projectName: string;
  onUsageUpdated?: () => void;
}

const UsageUpdateForm: React.FC<UsageUpdateFormProps> = ({
  projectId,
  projectName,
  onUsageUpdated,
}) => {
  const [activity, setActivity] = useState('');
  const [materialUsed, setMaterialUsed] = useState('');
  const [quantityUsed, setQuantityUsed] = useState('');
  const [notes, setNotes] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  
  const { user, clientId } = useAuth();
  const { sendProjectNotification } = useSimpleNotifications();

  const handleUpdateUsage = async () => {
    if (!activity || !materialUsed || !quantityUsed) {
      Alert.alert('Error', 'Please fill all required fields');
      return;
    }

    setIsLoading(true);
    try {
      // 1. Save usage data to your database (replace with your API call)
      const usageData = {
        projectId,
        activity,
        materialUsed,
        quantityUsed: parseFloat(quantityUsed),
        notes,
        updatedBy: user?._id,
        updatedAt: new Date(),
      };

      // TODO: Replace this with your actual API call
      // await saveUsageToDatabase(usageData);
      console.log('📊 Usage to save:', usageData);

      // 2. Send notification to project admins
      console.log('📤 Preparing to send usage notification with user data:', {
        userId: user?._id,
        userRole: user?.role,
        userType: user?.userType,
        userClients: user?.clients?.length || 0,
        projectId,
        projectName,
      });

      // ✅ Send notification to admins - let backend get clientId from project
      console.log('📤 Preparing to send usage notification...');
      console.log('📤 Project ID:', projectId);
      console.log('📤 Staff ID:', user?._id);
      console.log('📤 Backend will get clientId from project automatically');

      const notificationSent = await sendProjectNotification({
        projectId,
        clientId: clientId || undefined,
        activityType: 'usage_added',
        staffName: user?.firstName || user?.name || 'Staff Member',
        projectName,
        details: `Updated usage: ${quantityUsed} ${materialUsed} for ${activity}${notes ? ` (${notes})` : ''}`,
        performerId: user?._id,
        performerRole: user?.role,
        recipientType: 'admins',
      });

      console.log('📤 Usage notification send result:', notificationSent);

      if (notificationSent) {
        console.log('✅ Notification sent to admins');
      } else {
        console.log('⚠️ Notification failed, but usage was updated');
      }

      // 3. Show success and reset form
      Alert.alert(
        'Success',
        `Usage updated successfully for "${activity}"!\n${notificationSent ? 'Admins have been notified.' : 'Note: Notification failed.'}`,
        [
          {
            text: 'OK',
            onPress: () => {
              // Reset form
              setActivity('');
              setMaterialUsed('');
              setQuantityUsed('');
              setNotes('');
              
              // Call callback if provided
              onUsageUpdated?.();
            },
          },
        ]
      );

    } catch (error) {
      console.error('❌ Error updating usage:', error);
      Alert.alert('Error', 'Failed to update usage. Please try again.');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <ScrollView style={styles.container}>
      <Text style={styles.title}>📊 Update Material Usage</Text>
      
      <View style={styles.form}>
        <Text style={styles.label}>Activity/Work Type *</Text>
        <TextInput
          style={styles.input}
          value={activity}
          onChangeText={setActivity}
          placeholder="e.g., Foundation work, Wall construction"
          placeholderTextColor={Colors.textTertiary}
        />

        <Text style={styles.label}>Material Used *</Text>
        <TextInput
          style={styles.input}
          value={materialUsed}
          onChangeText={setMaterialUsed}
          placeholder="e.g., Cement, Steel bars, Bricks"
          placeholderTextColor={Colors.textTertiary}
        />

        <Text style={styles.label}>Quantity Used *</Text>
        <TextInput
          style={styles.input}
          value={quantityUsed}
          onChangeText={setQuantityUsed}
          placeholder="e.g., 25 bags, 2 tons"
          placeholderTextColor={Colors.textTertiary}
        />

        <Text style={styles.label}>Notes (Optional)</Text>
        <TextInput
          style={[styles.input, styles.textArea]}
          value={notes}
          onChangeText={setNotes}
          placeholder="Additional notes about the usage..."
          placeholderTextColor={Colors.textTertiary}
          multiline
          numberOfLines={3}
        />

        <TouchableOpacity
          style={[styles.button, isLoading && styles.buttonDisabled]}
          onPress={handleUpdateUsage}
          disabled={isLoading}
        >
          <Text style={styles.buttonText}>
            {isLoading ? 'Updating Usage...' : '📊 Update Usage & Notify Admins'}
          </Text>
        </TouchableOpacity>

        <View style={styles.info}>
          <Text style={styles.infoText}>
            ℹ️ When you update material usage, all project admins will be automatically notified.
          </Text>
        </View>
      </View>
    </ScrollView>
  );
};

const styles = themed(() => (StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Colors.background,
  },
  title: {
    fontSize: 22,
    fontWeight: '700',
    color: Colors.textPrimary,
    textAlign: 'center',
    marginBottom: 20,
  },
  form: {
    padding: 16,
  },
  label: {
    fontSize: 16,
    fontWeight: '600',
    color: Colors.textPrimary,
    marginBottom: 8,
    marginTop: 16,
  },
  input: {
    backgroundColor: 'white',
    borderWidth: 1,
    borderColor: Colors.border,
    borderRadius: 8,
    padding: 12,
    fontSize: 16,
    color: Colors.textPrimary,
  },
  textArea: {
    height: 80,
    textAlignVertical: 'top',
  },
  button: {
    backgroundColor: Colors.primary,
    padding: 16,
    borderRadius: 12,
    alignItems: 'center',
    marginTop: 26,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 4,
    elevation: 3,
  },
  buttonDisabled: {
    opacity: 0.6,
  },
  buttonText: {
    color: 'white',
    fontSize: 16,
    fontWeight: '700',
  },
  info: {
    backgroundColor: Colors.primaryLight,
    padding: 12,
    borderRadius: 8,
    marginTop: 16,
    borderLeftWidth: 4,
    borderLeftColor: Colors.primary,
  },
  infoText: {
    color: Colors.primaryText,
    fontSize: 14,
  },
})));

export default UsageUpdateForm;