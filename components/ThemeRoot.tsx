import { getColorScheme, getPalette, setColorScheme, type ColorScheme } from '@/constants/theme';
import { useLanguage } from '@/i18n';
import { DarkTheme, DefaultTheme, ThemeProvider, type Theme } from '@react-navigation/native';
import * as SystemUI from 'expo-system-ui';
import React, { createContext, useContext, useEffect, useMemo } from 'react';

// The app uses the light theme only; the phone's dark mode setting is ignored.
// (Screens still build styles with themed(), so a dark mode could return later.)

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
  // Light only: the app keeps its light look even when the phone is in dark mode
  const scheme: ColorScheme = 'light';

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

// Routes that hold a navigator of their own. They stay mounted when the language
// changes (so the current tab and the licence check are kept); their inner
// screens are wrapped with schemeScreenLayout instead.
// The screens with the language picker also stay: they update in place, without a
// reload ('use no memo' in those files keeps tr() up to date).
const KEPT_ROUTES = new Set(['(tabs)', 'customer', 'vendor', 'login', 'profile']);

/**
 * Wraps each navigator screen. When the appearance or the language changes, the
 * screen's content is rebuilt while the navigation stack (the current screen and
 * back history) stays as it was.
 */
export function SchemeBoundary({ children, keep }: { children: React.ReactNode; keep?: boolean }) {
  const scheme = useScheme();
  const language = useLanguage();
  return <React.Fragment key={keep ? scheme : `${scheme}-${language}`}>{children}</React.Fragment>;
}

export const schemeScreenLayout = ({ children, route }: { children: React.ReactElement; route: { name: string } }) => (
  <SchemeBoundary keep={KEPT_ROUTES.has(route.name)}>{children}</SchemeBoundary>
);
