import React from 'react';
import { Text } from '@/i18n/native';
import { View, TouchableOpacity, StyleSheet } from 'react-native';
import { Colors, themed } from '@/constants/theme';

interface State {
  hasError: boolean;
  error: Error | null;
}

class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  State
> {
  constructor(props: any) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, error };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    console.error('[ErrorBoundary] App crashed:', error);
    console.error('[ErrorBoundary] Component stack:', info.componentStack);
    // TODO: send to your crash reporting service (Sentry, etc.)
  }

  handleReset = () => {
    this.setState({ hasError: false, error: null });
  };

  render() {
    if (this.state.hasError) {
      return (
        <View style={styles.container}>
          <Text style={styles.title}>Something went wrong</Text>
          <Text style={styles.message}>
            {this.state.error?.message ?? 'An unexpected error occurred.'}
          </Text>
          <TouchableOpacity style={styles.button} onPress={this.handleReset}>
            <Text style={styles.buttonText}>Try Again</Text>
          </TouchableOpacity>
        </View>
      );
    }
    return this.props.children;
  }
}

const styles = themed(() => (StyleSheet.create({
  container: { 
    flex: 1, 
    justifyContent: 'center', 
    alignItems: 'center', 
    padding: 26,
    backgroundColor: Colors.surface
  },
  title: { 
    fontSize: 19, 
    fontWeight: '600', 
    marginBottom: 12, 
    color: Colors.textPrimary 
  },
  message: { 
    fontSize: 14, 
    color: Colors.textSecondary, 
    textAlign: 'center', 
    marginBottom: 26 
  },
  button: { 
    backgroundColor: Colors.primary, 
    paddingHorizontal: 26, 
    paddingVertical: 12, 
    borderRadius: 8 
  },
  buttonText: { 
    color: Colors.onPrimary, 
    fontWeight: '600' 
  },
})));

export default ErrorBoundary;
