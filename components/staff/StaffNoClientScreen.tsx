import { LanguagePicker } from '@/components/LanguagePicker';
import React, { useState, useEffect } from 'react';
import { Alert, rawText, Text, toast } from '@/i18n/native';
import {
  View,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  Share,
} from 'react-native';
import { useAuth } from '@/contexts/AuthContext';
import { AlertCircle, RefreshCw, LogOut } from 'lucide-react-native';
import StaffRequestsCard from './StaffRequestsCard';
import { Colors, themed } from '@/constants/theme';

interface StaffNoClientScreenProps {
  staffData: any;
}

const StaffNoClientScreen: React.FC<StaffNoClientScreenProps> = ({ staffData }) => {
  const { logout, forceRefresh } = useAuth();
  const [isRefreshing, setIsRefreshing] = useState(false);

  // Auto-refresh every 30 seconds to check for assignment updates
  useEffect(() => {
    console.log('🔄 Setting up auto-refresh for staff assignment check...');
    
    const autoRefreshInterval = setInterval(async () => {
      if (!isRefreshing) {
        console.log('🔄 Auto-refresh: Checking for assignment updates...');
        try {
          await forceRefresh();
        } catch (error) {
          console.error('❌ Auto-refresh error:', error);
        }
      }
    }, 30000); // Check every 30 seconds

    // Cleanup interval on unmount
    return () => {
      console.log('🧹 Cleaning up auto-refresh interval');
      clearInterval(autoRefreshInterval);
    };
  }, [forceRefresh, isRefreshing]);

  const handleRefresh = async () => {
    setIsRefreshing(true);
    try {
      console.log('🔄 Staff refresh initiated...');
      toast.info('Checking for assignment updates...');
      
      await forceRefresh();
      
      // Add a small delay to ensure the auth context has time to update
      setTimeout(() => {
        console.log('✅ Staff refresh completed');
        toast.success('Status updated successfully');
      }, 1000);
      
    } catch (error) {
      console.error('Error refreshing:', error);
      toast.error('Failed to refresh status. Please try again.');
    } finally {
      setIsRefreshing(false);
    }
  };

  const handleLogout = async () => {
    Alert.alert(
      'Logout',
      'Are you sure you want to logout?',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Logout',
          style: 'destructive',
          onPress: async () => {
            await logout();
          },
        },
      ]
    );
  };

  const handleShareDetails = async () => {
    try {
      await Share.share({
        message: `I've registered on Xsite as staff.\n\nName: ${staffData.firstName} ${staffData.lastName}\nPhone: ${staffData.phoneNumber}\n\nOpen Team in Xsite, search for my number and send me a request.`,
      });
    } catch (error) {
      console.error('Error sharing:', error);
    }
  };

  return (
    <ScrollView style={styles.container} contentContainerStyle={styles.contentContainer}>
      {/* Header */}
      <View style={styles.header}>
        <View style={styles.iconContainer}>
          <AlertCircle size={48} color={Colors.warningText} />
        </View>
        <Text style={styles.title}>You're not on a team yet</Text>
        <Text style={styles.subtitle}>
          Ask your company to search for your contact number or name in Xsite and send you a request.
        </Text>
      </View>

      <StaffRequestsCard />

      {/* Staff Details Card */}
      <View style={styles.card}>
        <Text style={styles.cardTitle}>Your Details</Text>
        
        <View style={styles.detailRow}>
          <Text style={styles.detailLabel}>Name:</Text>
          <Text style={styles.detailValue}>
            {rawText(staffData.firstName)} {rawText(staffData.lastName)}
          </Text>
        </View>

        <View style={styles.detailRow}>
          <Text style={styles.detailLabel}>Email:</Text>
          <Text style={styles.detailValue}>{rawText(staffData.email)}</Text>
        </View>

        <View style={styles.detailRow}>
          <Text style={styles.detailLabel}>Phone:</Text>
          <Text style={styles.detailValue}>{staffData.phoneNumber}</Text>
        </View>

        <View style={styles.detailRow}>
          <Text style={styles.detailLabel}>Role:</Text>
          <Text style={styles.detailValue}>
            {staffData.role?.replace('-', ' ').toUpperCase()}
          </Text>
        </View>
      </View>

      <LanguagePicker style={{ marginBottom: 16 }} />

      {/* Action Buttons */}
      <View style={styles.buttonContainer}>
        <TouchableOpacity
          style={[styles.button, styles.primaryButton]}
          onPress={handleShareDetails}
        >
          <Text style={styles.primaryButtonText}>Share Details</Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={[styles.button, styles.secondaryButton]}
          onPress={handleRefresh}
          disabled={isRefreshing}
        >
          <RefreshCw
            size={20}
            color={Colors.primaryText}
            style={isRefreshing ? styles.rotating : undefined}
          />
          <Text style={styles.secondaryButtonText}>
            {isRefreshing ? 'Refreshing...' : 'Refresh Status'}
          </Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={[styles.button, styles.logoutButton]}
          onPress={handleLogout}
        >
          <LogOut size={20} color={Colors.errorText} />
          <Text style={styles.logoutButtonText}>Logout</Text>
        </TouchableOpacity>
      </View>

      {/* Instructions */}
      <View style={styles.instructionsCard}>
        <Text style={styles.instructionsTitle}>What to do next?</Text>
        <Text style={styles.instructionText}>
          1. Your company searches for your contact number or name and sends you a request
        </Text>
        <Text style={styles.instructionText}>
          2. The request shows up here, and you get a notification
        </Text>
        <Text style={styles.instructionText}>
          3. Tap Accept to join their team and open the app
        </Text>
      </View>
    </ScrollView>
  );
};

const styles = themed(() => (StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Colors.background,
  },
  contentContainer: {
    padding: 20,
    paddingBottom: 42,
  },
  header: {
    alignItems: 'center',
    marginBottom: 26,
    marginTop: 42,
  },
  iconContainer: {
    width: 80,
    height: 80,
    borderRadius: 40,
    backgroundColor: Colors.warningBorder,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 16,
  },
  title: {
    fontSize: 22,
    fontWeight: '700',
    color: Colors.textPrimary,
    marginBottom: 8,
  },
  subtitle: {
    fontSize: 14,
    color: Colors.textSecondary,
    textAlign: 'center',
    paddingHorizontal: 20,
    lineHeight: 20,
  },
  card: {
    backgroundColor: 'white',
    borderRadius: 12,
    padding: 20,
    marginBottom: 16,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 4,
    elevation: 2,
  },
  cardTitle: {
    fontSize: 19,
    fontWeight: '600',
    color: Colors.textPrimary,
    marginBottom: 16,
  },
  detailRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  detailLabel: {
    fontSize: 14,
    color: Colors.textSecondary,
    fontWeight: '500',
    flex: 1,
  },
  detailValue: {
    fontSize: 14,
    color: Colors.textPrimary,
    fontWeight: '600',
    flex: 2,
    textAlign: 'right',
  },
  buttonContainer: {
    gap: 12,
    marginBottom: 16,
  },
  button: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 16,
    paddingHorizontal: 20,
    borderRadius: 10,
    gap: 8,
  },
  primaryButton: {
    backgroundColor: Colors.primary,
  },
  primaryButtonText: {
    color: 'white',
    fontSize: 16,
    fontWeight: '600',
  },
  secondaryButton: {
    backgroundColor: Colors.primaryLight,
    borderWidth: 1,
    borderColor: Colors.primaryBorder,
  },
  secondaryButtonText: {
    color: Colors.primaryText,
    fontSize: 16,
    fontWeight: '600',
  },
  logoutButton: {
    backgroundColor: Colors.errorLight,
    borderWidth: 1,
    borderColor: Colors.errorBorder,
  },
  logoutButtonText: {
    color: Colors.errorText,
    fontSize: 16,
    fontWeight: '600',
  },
  rotating: {
    // Add rotation animation if needed
  },
  instructionsCard: {
    backgroundColor: Colors.primaryLight,
    borderRadius: 12,
    padding: 20,
    borderWidth: 1,
    borderColor: Colors.primaryBorder,
  },
  instructionsTitle: {
    fontSize: 16,
    fontWeight: '600',
    color: Colors.primaryText,
    marginBottom: 12,
  },
  instructionText: {
    fontSize: 14,
    color: Colors.primaryText,
    marginBottom: 8,
    lineHeight: 20,
  },
})));

export default StaffNoClientScreen;
