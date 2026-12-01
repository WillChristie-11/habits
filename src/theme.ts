// The only place colours and fonts are defined. Components get them through useTheme() /
// useThemedStyles(). Light and dark follow the phone.
import { useMemo } from 'react';
import { useColorScheme } from 'react-native';
import type { TintName } from './types';

/** A tinted tile: background, text, and the stronger tone for its labels and check ring. */
export interface Tint {
  bg: string;
  ink: string;
  strong: string;
}

export interface Theme {
  id: 'light' | 'dark';
  dark: boolean;
  bg: string;
  card: string;
  text: string;
  /** secondary text */
  muted: string;
  /** hairlines between rows */
  line: string;
  /** an unchecked circle */
  ring: string;
  /** tough items */
  sand: Tint;
  /** other starred items */
  lavender: Tint;
  /** done, "soon" */
  sage: string;
  /** row tint while an item is due within the hour */
  soonTint: string;
  /** past due, the ＋ button, Delete */
  clay: string;
  star: string;
  /** text on sage / clay */
  onColor: string;
  /** pressed / secondary control fill */
  fill: string;
  scrim: string;
  shadow: string;
  /** The short-lived bar at the bottom ("Logged Run · Undo"): inverted colours. */
  toast: { bg: string; text: string; chip: string; action: string };
  /** Activity pills and Weeks dots: pill background, label (a deeper shade), dot. */
  activity: Record<TintName, { bg: string; ink: string; dot: string }>;

  // Older names still used by Settings, Tempted? and the form controls.
  background: string;
  surface: string;
  textMuted: string;
  border: string;
  accent: string;
  onAccent: string;
  accentSoft: string;
}

const light = {
  id: 'light',
  dark: false,
  bg: '#F4F2EE',
  card: '#FFFFFF',
  text: '#1C1B19',
  muted: '#7D776D',
  line: '#E7E3DC',
  ring: '#C9C3B8',
  sand: { bg: '#F3E3CC', ink: '#3B2509', strong: '#8A5414' },
  lavender: { bg: '#E2E0F0', ink: '#221E45', strong: '#4A4580' },
  sage: '#5E7A55',
  soonTint: '#EEF3EA',
  clay: '#B5583F',
  star: '#C98A2E',
  onColor: '#FFFFFF',
  fill: '#EAE6DF',
  toast: { bg: '#1C1B19', text: '#F4F2EE', chip: '#3A3833', action: '#F1C2B1' },
  scrim: 'rgba(0,0,0,0.30)',
  shadow: '#000000',
  activity: {
    sage: { bg: '#E2EADC', ink: '#33472C', dot: '#5E7A55' },
    lavender: { bg: '#E5E3F3', ink: '#2F2A5C', dot: '#6C64B8' },
    clay: { bg: '#F3E0D7', ink: '#6B2E19', dot: '#B5583F' },
    slate: { bg: '#DEE5EB', ink: '#2D3D49', dot: '#5B7085' },
    sand: { bg: '#F3E6D0', ink: '#5E3B0E', dot: '#C98A2E' },
    teal: { bg: '#DCEBE8', ink: '#234A45', dot: '#4E8C83' },
  },
} as const;

const dark = {
  id: 'dark',
  dark: true,
  bg: '#141311',
  card: '#211F1C',
  text: '#F2EFE9',
  muted: '#A39C90',
  line: '#33302B',
  ring: '#5A554D',
  sand: { bg: '#3A2E1E', ink: '#F6E3C6', strong: '#E8B97A' },
  lavender: { bg: '#2A2840', ink: '#E7E4FB', strong: '#B7B1EE' },
  sage: '#8FAE84',
  soonTint: '#232A20',
  clay: '#C9715A',
  star: '#E0A84E',
  onColor: '#141311',
  fill: '#2C2925',
  toast: { bg: '#F2EFE9', text: '#141311', chip: '#E0DBD2', action: '#B5583F' },
  scrim: 'rgba(0,0,0,0.55)',
  shadow: '#000000',
  activity: {
    sage: { bg: '#27301F', ink: '#BCD5B1', dot: '#8FAE84' },
    lavender: { bg: '#2A2842', ink: '#D2CDF7', dot: '#ADA6EE' },
    clay: { bg: '#3A2721', ink: '#F1C2B1', dot: '#E08C70' },
    slate: { bg: '#222B34', ink: '#C2D2DF', dot: '#93A9BD' },
    sand: { bg: '#3A2E1E', ink: '#F0D3A2', dot: '#E0A84E' },
    teal: { bg: '#1F302D', ink: '#B0DAD3', dot: '#75B5AB' },
  },
} as const;

function withAliases(p: typeof light | typeof dark): Theme {
  return {
    ...p,
    sand: { ...p.sand },
    lavender: { ...p.lavender },
    toast: { ...p.toast },
    activity: { ...p.activity },
    background: p.bg,
    surface: p.card,
    textMuted: p.muted,
    border: p.line,
    accent: p.sage,
    onAccent: p.onColor,
    accentSoft: p.soonTint,
  };
}

export const themes = { light: withAliases(light), dark: withAliases(dark) };

/** Shared by both themes. */
export const status = {
  deadline: '#B5583F', // clay – destructive (delete)
  deadlineSoft: 'rgba(181,88,63,0.14)',
  onStatus: '#FFFFFF',
} as const;

/** Instrument Sans, loaded in the root layout. Text picks the face from its fontWeight. */
export const fonts = {
  regular: 'InstrumentSans_400Regular',
  medium: 'InstrumentSans_500Medium',
  semibold: 'InstrumentSans_600SemiBold',
  bold: 'InstrumentSans_700Bold',
} as const;

export function fontForWeight(weight: string | number | undefined): string {
  const w = Number(weight === 'bold' ? 700 : weight === 'normal' || weight == null ? 400 : weight);
  if (w >= 700) return fonts.bold;
  if (w >= 600) return fonts.semibold;
  if (w >= 500) return fonts.medium;
  return fonts.regular;
}

/** Light when the phone is light, dark when it's dark. */
export function useTheme(): Theme {
  return useColorScheme() === 'dark' ? themes.dark : themes.light;
}

/** `const s = useThemedStyles(makeStyles)` where makeStyles = (t: Theme) => StyleSheet.create({...}); memoised per theme. */
export function useThemedStyles<T>(factory: (t: Theme) => T): T {
  const t = useTheme();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return useMemo(() => factory(t), [t.id]);
}
