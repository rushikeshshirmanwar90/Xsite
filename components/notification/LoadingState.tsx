import React from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import { Colors, themed } from '@/constants/theme';

const LoadingState: React.FC = () => {
    return (
        <View style={styles.loadingState}>
            <ActivityIndicator size="large" color={Colors.primaryText} />
            <Text style={styles.loadingTitle}>Loading notifications...</Text>
            <Text style={styles.loadingMessage}>
                Fetching material requests and updates
            </Text>
        </View>
    );
};

const styles = themed(() => (StyleSheet.create({
    loadingState: {
        alignItems: 'center',
        justifyContent: 'center',
        paddingVertical: 80,
        paddingHorizontal: 32,
        flex: 1,
    },
    loadingTitle: {
        fontSize: 19,
        fontWeight: '600',
        color: Colors.textPrimary,
        marginTop: 16,
        marginBottom: 8,
    },
    loadingMessage: {
        fontSize: 14,
        color: Colors.textSecondary,
        textAlign: 'center',
        lineHeight: 20,
    },
})));

export default LoadingState;