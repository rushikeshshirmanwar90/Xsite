import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSyncExternalStore } from 'react';
import { STRINGS, UNIT_WORDS } from './strings';
import { createTranslator, type Language } from './translate';

export type { Language } from './translate';

/** Languages offered in the app, each named in its own script. */
export const LANGUAGES: { code: Language; name: string; englishName: string }[] = [
  { code: 'en', name: 'English', englishName: 'English' },
  { code: 'hi', name: 'हिन्दी', englishName: 'Hindi' },
  { code: 'mr', name: 'मराठी', englishName: 'Marathi' },
];

export const LANGUAGE_KEY = 'appLanguage';

const lookUp = createTranslator(STRINGS, UNIT_WORDS);

// Invisible mark carried by text a person typed, so no component translates it
const TYPED = '\u2060';

export function translateTo(text: string, language: Language): string {
  if (!text.includes(TYPED)) return lookUp(text, language);
  const clean = text.replaceAll(TYPED, '');
  return text.startsWith(TYPED) ? clean : lookUp(clean, language);
}

/**
 * For a name or note handed to another component as plain text, such as
 * `title={typedText(project.name)}`: it is shown as the person wrote it. Only for
 * text that is displayed. Inside <Text>, use rawText() from `@/i18n/native`.
 */
export function typedText(text: string): string;
export function typedText<T>(text: T): T;
export function typedText(text: unknown) {
  return typeof text === 'string' && text && current !== 'en' ? TYPED + text : text;
}

const listeners = new Set<() => void>();
let current: Language = 'en';

const isLanguage = (value: unknown): value is Language => LANGUAGES.some((l) => l.code === value);

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

export const getLanguage = (): Language => current;

const apply = (language: Language) => {
  if (language === current) return;
  current = language;
  listeners.forEach((listener) => listener());
};

/** Switches the whole app and remembers the choice on this phone. */
export function setLanguage(language: Language) {
  apply(language);
  AsyncStorage.setItem(LANGUAGE_KEY, language).catch((error) => console.error('Could not save the language:', error));
}

/** Reads the saved choice. Called once, before the first screen is drawn. */
export async function loadLanguage() {
  try {
    const saved = await AsyncStorage.getItem(LANGUAGE_KEY);
    if (isLanguage(saved)) apply(saved);
  } catch (error) {
    console.error('Could not read the language:', error);
  }
}

export const useLanguage = (): Language => useSyncExternalStore(subscribe, getLanguage, () => 'en' as const);

/**
 * Translates text that isn't drawn by <Text>: accessibility labels, picker
 * items, system menus. Text, TextInput, Alert and toast from `@/i18n/native`
 * already do this themselves.
 */
export function tr(text: string): string;
export function tr<T>(text: T): T;
export function tr(text: unknown) {
  return typeof text === 'string' ? translateTo(text, current) : text;
}
