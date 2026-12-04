import { getColorScheme, getPalette, setColorScheme, type ColorScheme } from '@/constants/theme';
import { DarkTheme, DefaultTheme, ThemeProvider, type Theme } from '@react-navigation/native';
import * as SystemUI from 'expo-system-ui';
import React, { createContext, useContext, useEffect, useMemo } from 'react';
import { useColorScheme } from 'react-native';

// Follows the phone's appearance (light / dark). There is deliberately no
// in-app switch: people set this once for the whole system.

const SchemeContext = createContext<ColorScheme>(getColorScheme());

export const useScheme = () => useContext(SchemeContext);

const navigationTheme = (scheme: ColorScheme): Theme => {
  const p = getPalette(scheme);
  const base = scheme === 'dark' ? DarkTheme : DefaultTheme;
  return {
    ...base,
    dark: scheme === 'dark',
    colors: {
      ...base.colors,
      primary: p.primary,
      background: p.background,
      card: p.surface,
      text: p.textPrimary,
      border: p.separator,
      notification: p.error,
    },
  };
};

export function ThemeRoot({ children }: { children: React.ReactNode }) {
  const system = useColorScheme();
  const scheme: ColorScheme = system === 'dark' ? 'dark' : 'light';

  // Set before anything below renders, so every Colors / themed() read this
  // render already resolves to the new appearance
  if (getColorScheme() !== scheme) setColorScheme(scheme);

  useEffect(() => {
    // Root view colour: shows behind screens during transitions and under the
    // Android navigation bar
    SystemUI.setBackgroundColorAsync(getPalette(scheme).background).catch(() => {});
  }, [scheme]);

  const theme = useMemo(() => navigationTheme(scheme), [scheme]);

  return (
    <SchemeContext.Provider value={scheme}>
      <ThemeProvider value={theme}>{children}</ThemeProvider>
    </SchemeContext.Provider>
  );
}

/**
 * Wraps each navigator screen. When the appearance changes, the screen's
 * content is rebuilt with the new colours while the navigation stack (the
 * current screen and back history) stays as it was.
 */
export function SchemeBoundary({ children }: { children: React.ReactNode }) {
  const scheme = useScheme();
  return <React.Fragment key={scheme}>{children}</React.Fragment>;
}

export const schemeScreenLayout = ({ children }: { children: React.ReactElement }) => (
  <SchemeBoundary>{children}</SchemeBoundary>
);
