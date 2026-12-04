import React, { useEffect, useState } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  Alert,
  ActivityIndicator,
  ScrollView,
} from 'react-native';
import { usePushNotifications } from '@/hooks/usePushNotifications';
import { Colors, themed } from '@/constants/theme';

interface PushNotificationSetupProps {
  onSetupComplete?: (success: boolean) => void;
  showTestButton?: boolean;
}

const PushNotificationSetup: React.FC<PushNotificationSetupProps> = ({
  onSetupComplete,
  showTestButton = true,
}) => {
  const {
    isInitialized,
    isRegistered,
    hasPermission,
    token,
    error,
    isLoading,
    initialize,
    reregister,
    unregister,
    test,
  } = usePushNotifications();

  const [showDetails, setShowDetails] = useState(false);

  useEffect(() => {
    if (onSetupComplete) {
      onSetupComplete(isInitialized && isRegistered);
    }
  }, [isInitialized, isRegistered, onSetupComplete]);

  const handleInitialize = async () => {
    const success = await initialize();
    if (success) {
      Alert.alert(
        'Success',
        'Push notifications have been set up successfully! You will now receive notifications when materials are added or used.',
        [{ text: 'OK' }]
      );
    } else {
      Alert.alert(
        'Setup Failed',
        'Failed to set up push notifications. Please check your device settings and try again.',
        [{ text: 'OK' }]
      );
    }
  };

  const handleReregister = async () => {
    const success = await reregister();
    if (success) {
      Alert.alert('Success', 'Push token re-registered successfully!');
    } else {
      Alert.alert('Error', 'Failed to re-register push token.');
    }
  };

  const handleUnregister = async () => {
    Alert.alert(
      'Unregister Push Notifications',
      'Are you sure you want to stop receiving push notifications?',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Unregister',
          style: 'destructive',
          onPress: async () => {
            const success = await unregister();
            if (success) {
              Alert.alert('Success', 'Push notifications have been disabled.');
            } else {
              Alert.alert('Error', 'Failed to unregister push notifications.');
            }
          },
        },
      ]
    );
  };

  const handleTest = async () => {
    await test();
    Alert.alert(
      'Test Complete',
      'Check the console logs for detailed test results.',
      [{ text: 'OK' }]
    );
  };

  const getStatusColor = () => {
    if (isLoading) return Colors.warning; // Orange
    if (error) return Colors.error; // Red
    if (isInitialized && isRegistered) return Colors.success; // Green
    return Colors.textSecondary; // Gray
  };

  const getStatusText = () => {
    if (isLoading) return 'Setting up...';
    if (error) return 'Setup failed';
    if (isInitialized && isRegistered) return 'Active';
    if (isInitialized && !isRegistered) return 'Not registered';
    return 'Not set up';
  };

  return (
    <ScrollView style={styles.container}>
      <View style={styles.header}>
        <Text style={styles.title}>Push Notifications</Text>
        <View style={[styles.statusBadge, { backgroundColor: getStatusColor() }]}>
          <Text style={styles.statusText}>{getStatusText()}</Text>
        </View>
      </View>

      <View style={styles.infoContainer}>
        <Text style={styles.infoText}>
          Enable push notifications to receive real-time alerts when materials are added, used, or transferred in your projects.
        </Text>
      </View>

      <View style={styles.statusContainer}>
        <View style={styles.statusRow}>
          <Text style={styles.statusLabel}>Initialized:</Text>
          <Text style={[styles.statusValue, { color: isInitialized ? Colors.successText : Colors.errorText }]}>
            {isInitialized ? 'Yes' : 'No'}
          </Text>
        </View>
        
        <View style={styles.statusRow}>
          <Text style={styles.statusLabel}>Registered:</Text>
          <Text style={[styles.statusValue, { color: isRegistered ? Colors.successText : Colors.errorText }]}>
            {isRegistered ? 'Yes' : 'No'}
          </Text>
        </View>
        
        <View style={styles.statusRow}>
          <Text style={styles.statusLabel}>Permission:</Text>
          <Text style={[styles.statusValue, { color: hasPermission ? Colors.successText : Colors.errorText }]}>
            {hasPermission ? 'Granted' : 'Not granted'}
          </Text>
        </View>

        {token && (
          <TouchableOpacity
            style={styles.detailsButton}
            onPress={() => setShowDetails(!showDetails)}
          >
            <Text style={styles.detailsButtonText}>
              {showDetails ? 'Hide Details' : 'Show Details'}
            </Text>
          </TouchableOpacity>
        )}

        {showDetails && token && (
          <View style={styles.tokenContainer}>
            <Text style={styles.tokenLabel}>Push Token:</Text>
            <Text style={styles.tokenText}>{token.substring(0, 50)}...</Text>
          </View>
        )}
      </View>

      {error && (
        <View style={styles.errorContainer}>
          <Text style={styles.errorText}>{error}</Text>
        </View>
      )}

      <View style={styles.buttonContainer}>
        {!isInitialized && (
          <TouchableOpacity
            style={[styles.button, styles.primaryButton]}
            onPress={handleInitialize}
            disabled={isLoading}
          >
            {isLoading ? (
              <ActivityIndicator color={Colors.onPrimary} size="small" />
            ) : (
              <Text style={styles.buttonText}>Set Up Push Notifications</Text>
            )}
          </TouchableOpacity>
        )}

        {isInitialized && !isRegistered && (
          <TouchableOpacity
            style={[styles.button, styles.primaryButton]}
            onPress={handleReregister}
            disabled={isLoading}
          >
            {isLoading ? (
              <ActivityIndicator color={Colors.onPrimary} size="small" />
            ) : (
              <Text style={styles.buttonText}>Register Push Token</Text>
            )}
          </TouchableOpacity>
        )}

        {isInitialized && isRegistered && (
          <TouchableOpacity
            style={[styles.button, styles.secondaryButton]}
            onPress={handleReregister}
            disabled={isLoading}
          >
            {isLoading ? (
              <ActivityIndicator color={Colors.primaryText} size="small" />
            ) : (
              <Text style={[styles.buttonText, styles.secondaryButtonText]}>
                Re-register Token
              </Text>
            )}
          </TouchableOpacity>
        )}

        {isInitialized && (
          <TouchableOpacity
            style={[styles.button, styles.dangerButton]}
            onPress={handleUnregister}
            disabled={isLoading}
          >
            <Text style={styles.buttonText}>Disable Notifications</Text>
          </TouchableOpacity>
        )}

        {showTestButton && (
          <TouchableOpacity
            style={[styles.button, styles.testButton]}
            onPress={handleTest}
            disabled={isLoading}
          >
            <Text style={[styles.buttonText, styles.testButtonText]}>Test Setup</Text>
          </TouchableOpacity>
        )}
      </View>
    </ScrollView>
  );
};

const styles = themed(() => (StyleSheet.create({
  container: {
    flex: 1,
    padding: 20,
    backgroundColor: Colors.fill,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 20,
  },
  title: {
    fontSize: 22,
    fontWeight: '700',
    color: Colors.textPrimary,
  },
  statusBadge: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 12,
  },
  statusText: {
    color: Colors.onPrimary,
    fontSize: 12,
    fontWeight: '700',
  },
  infoContainer: {
    backgroundColor: Colors.primaryLight,
    padding: 15,
    borderRadius: 8,
    marginBottom: 20,
  },
  infoText: {
    fontSize: 14,
    color: Colors.primaryText,
    lineHeight: 20,
  },
  statusContainer: {
    backgroundColor: Colors.surface,
    padding: 15,
    borderRadius: 8,
    marginBottom: 20,
  },
  statusRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 8,
  },
  statusLabel: {
    fontSize: 16,
    color: Colors.textPrimary,
    fontWeight: '500',
  },
  statusValue: {
    fontSize: 16,
    fontWeight: '700',
  },
  detailsButton: {
    marginTop: 10,
    padding: 10,
    backgroundColor: Colors.fill,
    borderRadius: 6,
    alignItems: 'center',
  },
  detailsButtonText: {
    color: Colors.primaryText,
    fontSize: 14,
    fontWeight: '500',
  },
  tokenContainer: {
    marginTop: 15,
    padding: 10,
    backgroundColor: Colors.fill,
    borderRadius: 6,
  },
  tokenLabel: {
    fontSize: 12,
    color: Colors.textSecondary,
    marginBottom: 5,
  },
  tokenText: {
    fontSize: 11,
    color: Colors.textPrimary,
    fontFamily: 'monospace',
  },
  errorContainer: {
    backgroundColor: Colors.errorLight,
    padding: 15,
    borderRadius: 8,
    marginBottom: 20,
  },
  errorText: {
    color: Colors.errorText,
    fontSize: 14,
    lineHeight: 20,
  },
  buttonContainer: {
    gap: 12,
  },
  button: {
    padding: 15,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 50,
  },
  primaryButton: {
    backgroundColor: Colors.primary,
  },
  secondaryButton: {
    backgroundColor: Colors.surface,
    borderWidth: 1,
    borderColor: Colors.primary,
  },
  dangerButton: {
    backgroundColor: Colors.error,
  },
  testButton: {
    backgroundColor: Colors.surface,
    borderWidth: 1,
    borderColor: Colors.success,
  },
  buttonText: {
    fontSize: 16,
    fontWeight: '600',
    color: Colors.onPrimary,
  },
  secondaryButtonText: {
    color: Colors.primaryText,
  },
  testButtonText: {
    color: Colors.successText,
  },
})));

export default PushNotificationSetup;