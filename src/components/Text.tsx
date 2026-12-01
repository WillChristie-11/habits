// Text and TextInput in Instrument Sans. A custom font on iOS needs the exact face per weight,
// so the style's fontWeight picks the face (400 / 500 / 600 / 700). Use these, not React Native's.
import React from 'react';
import { StyleSheet, Text as RNText, TextInput as RNTextInput, type TextProps } from 'react-native';
import { fontForWeight } from '../theme';

function withFont(style: TextProps['style']) {
  const flat = StyleSheet.flatten(style) ?? {};
  const { fontWeight, ...rest } = flat;
  return [rest, { fontFamily: fontForWeight(fontWeight) }];
}

export function Text({ style, ...props }: TextProps) {
  return <RNText {...props} style={withFont(style)} />;
}

// React 19 passes ref as an ordinary prop, so it comes through with the rest.
export function TextInput({ style, ...props }: React.ComponentProps<typeof RNTextInput>) {
  return <RNTextInput {...props} style={withFont(style)} />;
}
