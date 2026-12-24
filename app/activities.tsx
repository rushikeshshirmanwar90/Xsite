import React, { useState } from 'react';
import { Text } from '@/i18n/native';
import {
  View,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  RefreshControl,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useUnifiedActivities, UnifiedActivity } from '../hooks/useUnifiedActivities';
import UnifiedActivityCard from '../components/UnifiedActivityCard';
import { Colors, themed } from '@/constants/theme';

const ActivitiesScreen: React.FC = () => {
  const router = useRouter();
  const { activities, isLoading, error, refresh } = useUnifiedActivities();
  const [refreshing, setRefreshing] = useState(false);
  const [filter, setFilter] = useState<'all' | 'material' | 'completion'>('all');

  const filteredActivities = activities.filter(activity => {
    if (filter === 'all') return true;
    return activity.type === filter;
  });

  const materialCount = activities.filter(a => a.type === 'material').length;
  const completionCount = activities.filter(a => a.type === 'completion').length;

  const onRefresh = async () => {
    setRefreshing(true);
    try {
      await refresh();
    } finally {
      setRefreshing(false);
    }
  };

  const handleActivityPress = (activity: UnifiedActivity) => {
    // Navigate based on activity data
    if (activity.projectId) {
      if (activity.sectionId) {
        // Navigate to section details
        router.push({
          pathname: '/details',
          params: {
            projectId: activity.projectId,
            projectName: activity.projectName || 'Project',
            sectionId: activity.sectionId,
            sectionName: activity.sectionName || 'Section',
          }
        });
      } else {
        // Navigate to project
        router.push(`/project/${activity.projectId}`);
      }
    }
  };

  return (
    <SafeAreaView style={styles.container}>
      {/* Header */}
      <View style={styles.header}>
        <TouchableOpacity onPress={() => router.back()} style={styles.backButton}>
          <Ionicons name="arrow-back" size={24} color={Colors.textPrimary} />
        </TouchableOpacity>
        
        <View style={styles.headerContent}>
          <Text style={styles.headerTitle}>Activities</Text>
          <View style={styles.totalBadge}>
            <Text style={styles.totalBadgeText}>{activities.length}</Text>
          </View>
        </View>

        <TouchableOpacity onPress={onRefresh} style={styles.refreshButton}>
          <Ionicons name="refresh" size={20} color={Colors.primaryText} />
        </TouchableOpacity>
      </View>

      {/* Filter Tabs */}
      <View style={styles.filterContainer}>
        <TouchableOpacity
          style={[styles.filterTab, filter === 'all' && styles.filterTabActive]}
          onPress={() => setFilter('all')}
        >
          <Text style={[styles.filterTabText, filter === 'all' && styles.filterTabTextActive]}>
            All ({activities.length})
          </Text>
        </TouchableOpacity>
        
        <TouchableOpacity
          style={[styles.filterTab, filter === 'material' && styles.filterTabActive]}
          onPress={() => setFilter('material')}
        >
          <Text style={[styles.filterTabText, filter === 'material' && styles.filterTabTextActive]}>
            Materials ({materialCount})
          </Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={[styles.filterTab, filter === 'completion' && styles.filterTabActive]}
          onPress={() => setFilter('completion')}
        >
          <Text style={[styles.filterTabText, filter === 'completion' && styles.filterTabTextActive]}>
            Completion ({completionCount})
          </Text>
        </TouchableOpacity>
      </View>

      {/* Activities List */}
      <ScrollView
        style={styles.scrollView}
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            colors={[Colors.primary]}
            tintColor={Colors.primaryText}
          />
        }
      >
        {error ? (
          <View style={styles.errorState}>
            <View style={styles.errorIconContainer}>
              <Ionicons name="alert-circle" size={64} color={Colors.errorText} />
            </View>
            <Text style={styles.errorTitle}>Error Loading Activities</Text>
            <Text style={styles.errorSubtitle}>{error}</Text>
            <TouchableOpacity 
              style={styles.retryButton}
              onPress={onRefresh}
            >
              <Text style={styles.retryButtonText}>Try Again</Text>
            </TouchableOpacity>
          </View>
        ) : isLoading ? (
          <View style={styles.loadingState}>
            <View style={styles.loadingIconContainer}>
              <Ionicons name="hourglass" size={64} color={Colors.textSecondary} />
            </View>
            <Text style={styles.loadingTitle}>Loading Activities...</Text>
            <Text style={styles.loadingSubtitle}>Please wait while we load your activities.</Text>
          </View>
        ) : filteredActivities.length === 0 ? (
          <View style={styles.emptyState}>
            <View style={styles.emptyIconContainer}>
              <Ionicons 
                name={filter === 'material' ? 'cube-outline' : filter === 'completion' ? 'checkmark-circle-outline' : 'list-outline'} 
                size={64} 
                color={Colors.textTertiary} 
              />
            </View>
            <Text style={styles.emptyTitle}>
              {filter === 'all' ? 'No activities yet' : `No ${filter} activities`}
            </Text>
            <Text style={styles.emptySubtitle}>
              {filter === 'all' 
                ? 'When activities occur in your projects, they will appear here.' 
                : `When ${filter} activities occur, they will appear here.`
              }
            </Text>
          </View>
        ) : (
          <View style={styles.activitiesList}>
            {/* Summary Stats */}
            {filter === 'all' && (
              <View style={styles.summaryContainer}>
                <View style={styles.summaryCard}>
                  <View style={styles.summaryIconContainer}>
                    <Ionicons name="cube" size={20} color={Colors.tealText} />
                  </View>
                  <View style={styles.summaryContent}>
                    <Text style={styles.summaryNumber}>{materialCount}</Text>
                    <Text style={styles.summaryLabel}>Material Activities</Text>
                  </View>
                </View>

                <View style={styles.summaryCard}>
                  <View style={styles.summaryIconContainer}>
                    <Ionicons name="checkmark-circle" size={20} color={Colors.successText} />
                  </View>
                  <View style={styles.summaryContent}>
                    <Text style={styles.summaryNumber}>{completionCount}</Text>
                    <Text style={styles.summaryLabel}>Completion Activities</Text>
                  </View>
                </View>
              </View>
            )}

            {/* Activities */}
            {filteredActivities.map((activity) => (
              <UnifiedActivityCard
                key={activity._id}
                activity={activity}
                onPress={handleActivityPress}
              />
            ))}
          </View>
        )}
      </ScrollView>
    </SafeAreaView>
  );
};

const styles = themed(() => (StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: Colors.background,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingVertical: 16,
    backgroundColor: Colors.surface,
    borderBottomWidth: 1,
    borderBottomColor: Colors.borderLight,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.08,
    shadowRadius: 12,
    elevation: 5,
  },
  backButton: {
    padding: 8,
    marginRight: 12,
  },
  headerContent: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
  },
  headerTitle: {
    fontSize: 19,
    fontWeight: '700',
    color: Colors.textPrimary,
    marginRight: 8,
  },
  totalBadge: {
    backgroundColor: Colors.primary,
    borderRadius: 12,
    paddingHorizontal: 8,
    paddingVertical: 2,
    minWidth: 24,
    alignItems: 'center',
  },
  totalBadgeText: {
    color: Colors.onPrimary,
    fontSize: 12,
    fontWeight: '700',
  },
  refreshButton: {
    padding: 8,
  },
  filterContainer: {
    flexDirection: 'row',
    backgroundColor: Colors.surface,
    paddingHorizontal: 16,
    borderBottomWidth: 1,
    borderBottomColor: Colors.borderLight,
  },
  filterTab: {
    flex: 1,
    paddingVertical: 16,
    alignItems: 'center',
    borderBottomWidth: 3,
    borderBottomColor: 'transparent',
  },
  filterTabActive: {
    borderBottomColor: Colors.primary,
  },
  filterTabText: {
    fontSize: 14,
    fontWeight: '500',
    color: Colors.textSecondary,
  },
  filterTabTextActive: {
    color: Colors.primaryText,
    fontWeight: '600',
  },
  scrollView: {
    flex: 1,
  },
  activitiesList: {
    padding: 16,
  },
  summaryContainer: {
    flexDirection: 'row',
    gap: 12,
    marginBottom: 20,
  },
  summaryCard: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: Colors.surface,
    padding: 16,
    borderRadius: 12,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 4,
    elevation: 2,
  },
  summaryIconContainer: {
    width: 40,
    height: 40,
    borderRadius: 10,
    backgroundColor: Colors.background,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 12,
  },
  summaryContent: {
    flex: 1,
  },
  summaryNumber: {
    fontSize: 19,
    fontWeight: '700',
    color: Colors.textPrimary,
  },
  summaryLabel: {
    fontSize: 12,
    color: Colors.textSecondary,
    fontWeight: '500',
  },
  // Error, loading, and empty states (same as notifications)
  emptyState: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingVertical: 100,
    paddingHorizontal: 42,
  },
  emptyIconContainer: {
    width: 120,
    height: 120,
    borderRadius: 60,
    backgroundColor: Colors.fill,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 26,
  },
  emptyTitle: {
    fontSize: 19,
    fontWeight: '700',
    color: Colors.textPrimary,
    marginBottom: 8,
    textAlign: 'center',
  },
  emptySubtitle: {
    fontSize: 15,
    color: Colors.textSecondary,
    textAlign: 'center',
    lineHeight: 22,
  },
  errorState: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingVertical: 100,
    paddingHorizontal: 42,
  },
  errorIconContainer: {
    width: 120,
    height: 120,
    borderRadius: 60,
    backgroundColor: Colors.errorLight,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 26,
  },
  errorTitle: {
    fontSize: 19,
    fontWeight: '700',
    color: Colors.errorText,
    marginBottom: 8,
    textAlign: 'center',
  },
  errorSubtitle: {
    fontSize: 15,
    color: Colors.textSecondary,
    textAlign: 'center',
    lineHeight: 22,
    marginBottom: 26,
  },
  retryButton: {
    backgroundColor: Colors.primary,
    paddingHorizontal: 26,
    paddingVertical: 12,
    borderRadius: 8,
  },
  retryButtonText: {
    color: Colors.onPrimary,
    fontSize: 16,
    fontWeight: '600',
  },
  loadingState: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingVertical: 100,
    paddingHorizontal: 42,
  },
  loadingIconContainer: {
    width: 120,
    height: 120,
    borderRadius: 60,
    backgroundColor: Colors.fill,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 26,
  },
  loadingTitle: {
    fontSize: 19,
    fontWeight: '700',
    color: Colors.textPrimary,
    marginBottom: 8,
    textAlign: 'center',
  },
  loadingSubtitle: {
    fontSize: 15,
    color: Colors.textSecondary,
    textAlign: 'center',
    lineHeight: 22,
  },
})));

export default ActivitiesScreen;