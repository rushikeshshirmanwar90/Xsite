// Drop-in versions of React Native's Text, TextInput and Alert, and of toast,
// that show the app's chosen language. Import these instead of the originals;
// screens keep writing plain English.
import React from 'react';
import {
  Alert as RNAlert,
  StyleSheet,
  Text as RNText,
  TextInput as RNTextInput,
  type AlertButton,
  type TextProps,
  type TextStyle,
} from 'react-native';
import { toast as sonnerToast } from 'sonner-native';
import { tr, translateTo, useLanguage, type Language } from './index';
import { SLOT_BASE } from './translate';

export { tr, typedText } from './index';

const DEVANAGARI = /[\u0900-\u097F]/;
const SLOTS = /([\uE000-\uE0FF])/;

/**
 * Translates what a <Text> holds. `Sent to {name}` reaches us as separate
 * children, so they are joined back into one sentence first; nested elements
 * hold their place and are put back where the translation wants them.
 */
function translateChildren(children: React.ReactNode, language: Language): React.ReactNode {
  if (typeof children === 'string') return translateTo(children, language);

  const elements: React.ReactNode[] = [];
  let sentence = '';
  React.Children.forEach(children, (child) => {
    if (child === null || child === undefined || typeof child === 'boolean') return;
    if (typeof child === 'string' || typeof child === 'number') sentence += child;
    else sentence += String.fromCharCode(SLOT_BASE + elements.push(child) - 1);
  });
  if (!elements.length) return translateTo(sentence, language);
  if (elements.length > 0xff) return children;

  let translated = translateTo(sentence, language);
  // No translation for the sentence as a whole: do the pieces around the elements
  if (translated === sentence) {
    translated = sentence.split(SLOTS).map((part) => translateTo(part, language)).join('');
  }
  return translated.split(SLOTS).map((part, i) => {
    if (i % 2 === 0) return part;
    return <React.Fragment key={part}>{elements[part.charCodeAt(0) - SLOT_BASE]}</React.Fragment>;
  });
}

const hasDevanagari = (node: React.ReactNode): boolean =>
  typeof node === 'string' ? DEVANAGARI.test(node) : Array.isArray(node) && node.some(hasDevanagari);

/** Letter spacing pulls joined Devanagari letters apart, and tight lines cut off the marks above and below. */
function devanagariStyle(style: TextProps['style']): TextStyle | null {
  const flat = StyleSheet.flatten(style) as TextStyle | undefined;
  if (!flat) return null;
  const fix: { letterSpacing?: number; lineHeight?: number } = {};
  if (flat.letterSpacing) fix.letterSpacing = 0;
  const { fontSize, lineHeight } = flat;
  if (typeof fontSize === 'number' && typeof lineHeight === 'number' && lineHeight < fontSize * 1.35) {
    fix.lineHeight = Math.ceil(fontSize * 1.35);
  }
  return fix;
}

/**
 * Marks something a person typed (a project, a shop, a note) inside <Text>, so
 * it is shown exactly as written: `<Text>Delete {rawText(project.name)}?</Text>`.
 */
export const rawText = (value: React.ReactNode): React.ReactNode => (value ? <React.Fragment>{value}</React.Fragment> : value);

type TranslatableTextProps = React.ComponentProps<typeof RNText> & {
  /** false: show the text exactly as given */
  translate?: boolean;
};

export function Text({ translate = true, children, style, ...props }: TranslatableTextProps) {
  const language = useLanguage();
  if (language === 'en') return <RNText {...props} style={style}>{children}</RNText>;
  const shown = translate ? translateChildren(children, language) : children;
  return (
    <RNText {...props} style={hasDevanagari(shown) ? [style, devanagariStyle(style)] : style}>
      {shown}
    </RNText>
  );
}
export type Text = RNText;

/** Only the placeholder is translated, never what the person types. */
export function TextInput({ placeholder, ...props }: React.ComponentProps<typeof RNTextInput>) {
  const language = useLanguage();
  return <RNTextInput {...props} placeholder={placeholder && translateTo(placeholder, language)} />;
}
export type TextInput = RNTextInput;

const button = (b: AlertButton): AlertButton => ({ ...b, text: tr(b.text) });

export const Alert = {
  alert: ((title, message, buttons, options) =>
    RNAlert.alert(tr(title), tr(message), buttons?.map(button), options)) as typeof RNAlert.alert,
  prompt: ((title, message, callbackOrButtons, ...rest) =>
    RNAlert.prompt(
      tr(title),
      tr(message),
      Array.isArray(callbackOrButtons) ? callbackOrButtons.map(button) : callbackOrButtons,
      ...rest,
    )) as typeof RNAlert.prompt,
};

type ToastOptions = Parameters<typeof sonnerToast>[1];

const toastOptions = (options: ToastOptions): ToastOptions => {
  if (!options) return options;
  const out = { ...options, description: tr(options.description) } as NonNullable<ToastOptions>;
  for (const key of ['action', 'cancel'] as const) {
    const value = out[key];
    if (value && typeof value === 'object' && 'label' in value) (out as any)[key] = { ...value, label: tr(value.label) };
  }
  return out;
};

const show =
  <F extends (message: string, options?: any) => string | number>(send: F) =>
  (message: string, options?: Parameters<F>[1]) =>
    send(tr(message), toastOptions(options));

export const toast = Object.assign(show(sonnerToast), {
  success: show(sonnerToast.success),
  error: show(sonnerToast.error),
  info: show(sonnerToast.info),
  warning: show(sonnerToast.warning),
  loading: show(sonnerToast.loading),
  dismiss: sonnerToast.dismiss,
});
