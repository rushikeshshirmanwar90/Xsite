import React, { useState, useRef } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  Alert,
  ScrollView,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import { useSimpleNotifications } from '@/hooks/useSimpleNotifications';
import { useAuth } from '@/contexts/AuthContext';
import { Colors, themed } from '@/constants/theme';

interface MaterialAddFormProps {
  projectId: string;
  projectName: string;
  onMaterialAdded?: () => void;
}

const MaterialAddForm: React.FC<MaterialAddFormProps> = ({
  projectId,
  projectName,
  onMaterialAdded,
}) => {
  const [materialName, setMaterialName] = useState('');
  const [quantity, setQuantity] = useState('');
  const [unit, setUnit] = useState('');
  const [cost, setCost] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  
  // Refs for keyboard navigation
  const quantityRef = useRef<TextInput>(null);
  const unitRef = useRef<TextInput>(null);
  const costRef = useRef<TextInput>(null);
  
  const { user, clientId } = useAuth();
  const { sendProjectNotification } = useSimpleNotifications();

  const handleAddMaterial = async () => {
    if (!materialName || !quantity || !unit) {
      Alert.alert('Error', 'Please fill all required fields');
      return;
    }

    setIsLoading(true);
    try {
      // 1. Save material to your database (replace with your API call)
      const materialData = {
        projectId,
        name: materialName,
        quantity: parseFloat(quantity),
        unit,
        cost: cost ? parseFloat(cost) : 0,
        addedBy: user?._id,
        addedAt: new Date(),
      };

      // TODO: Replace this with your actual API call
      // await saveMaterialToDatabase(materialData);
      console.log('📦 Material to save:', materialData);

      // 2. Send notification to project admins
      console.log('📤 Preparing to send notification with user data:', {
        userId: user?._id,
        userRole: user?.role,
        userType: user?.userType,
        userClients: user?.clients?.length || 0,
        projectId,
        projectName,
      });

      // ✅ Send notification to admins - let backend get clientId from project
      console.log('📤 Preparing to send notification...');
      console.log('📤 Project ID:', projectId);
      console.log('📤 Staff ID:', user?._id);
      console.log('📤 Backend will get clientId from project automatically');

      const notificationSent = await sendProjectNotification({
        projectId,
        clientId: clientId || undefined,
        activityType: 'material_added',
        staffName: user?.firstName || user?.name || 'Staff Member',
        projectName,
        details: `Added ${quantity} ${unit} of ${materialName}${cost ? ` (₹${cost})` : ''}`,
        performerId: user?._id,
        performerRole: user?.role,
        recipientType: 'admins',
      });

      console.log('📤 Notification send result:', notificationSent);

      if (notificationSent) {
        console.log('✅ Notification sent to admins');
      } else {
        console.log('⚠️ Notification failed, but material was added');
      }

      // 3. Show success and reset form
      Alert.alert(
        'Success',
        `Material "${materialName}" added successfully!\n${notificationSent ? 'Admins have been notified.' : 'Note: Notification failed.'}`,
        [
          {
            text: 'OK',
            onPress: () => {
              // Reset form
              setMaterialName('');
              setQuantity('');
              setUnit('');
              setCost('');
              
              // Call callback if provided
              onMaterialAdded?.();
            },
          },
        ]
      );

    } catch (error) {
      console.error('❌ Error adding material:', error);
      Alert.alert('Error', 'Failed to add material. Please try again.');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      style={{ flex: 1 }}
    >
      <ScrollView 
        style={styles.container}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <Text style={styles.title}>📦 Add Material</Text>
        
        <View style={styles.form}>
          <Text style={styles.label}>Material Name *</Text>
          <TextInput
            style={styles.input}
            value={materialName}
            onChangeText={setMaterialName}
            placeholder="e.g., Cement, Steel, Bricks"
            placeholderTextColor={Colors.textTertiary}
            returnKeyType="next"
            onSubmitEditing={() => quantityRef.current?.focus()}
            blurOnSubmit={false}
            editable={!isLoading}
          />

          <Text style={styles.label}>Quantity *</Text>
          <TextInput
            ref={quantityRef}
            style={styles.input}
            value={quantity}
            onChangeText={setQuantity}
            placeholder="e.g., 50"
            keyboardType="numeric"
            placeholderTextColor={Colors.textTertiary}
            returnKeyType="next"
            onSubmitEditing={() => unitRef.current?.focus()}
            blurOnSubmit={false}
            editable={!isLoading}
          />

          <Text style={styles.label}>Unit *</Text>
          <TextInput
            ref={unitRef}
            style={styles.input}
            value={unit}
            onChangeText={setUnit}
            placeholder="e.g., bags, tons, pieces"
            placeholderTextColor={Colors.textTertiary}
            returnKeyType="next"
            onSubmitEditing={() => costRef.current?.focus()}
            blurOnSubmit={false}
            editable={!isLoading}
          />

          <Text style={styles.label}>Cost (Optional)</Text>
          <TextInput
            ref={costRef}
            style={styles.input}
            value={cost}
            onChangeText={setCost}
            placeholder="e.g., 5000"
            keyboardType="numeric"
            placeholderTextColor={Colors.textTertiary}
            returnKeyType="done"
            onSubmitEditing={handleAddMaterial}
            blurOnSubmit={true}
            editable={!isLoading}
          />

          <TouchableOpacity
            style={[styles.button, isLoading && styles.buttonDisabled]}
            onPress={handleAddMaterial}
            disabled={isLoading}
          >
            <Text style={styles.buttonText}>
              {isLoading ? 'Adding Material...' : '📦 Add Material & Notify Admins'}
            </Text>
          </TouchableOpacity>

          <View style={styles.info}>
            <Text style={styles.infoText}>
              ℹ️ When you add material, all project admins will be automatically notified.
            </Text>
          </View>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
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
  button: {
    backgroundColor: Colors.success,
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
    backgroundColor: Colors.successLight,
    padding: 12,
    borderRadius: 8,
    marginTop: 16,
    borderLeftWidth: 4,
    borderLeftColor: Colors.success,
  },
  infoText: {
    color: Colors.successText,
    fontSize: 14,
  },
})));

export default MaterialAddForm;