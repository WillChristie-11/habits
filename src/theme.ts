// The only place colours are defined. Components get them through useTheme()/useThemedStyles().
import { useMemo } from 'react';
import { useColorScheme } from 'react-native';

export interface Theme {
  id: ThemeId;
  name: string;
  dark: boolean;
  background: string;
  surface: string;
  text: string;
  textMuted: string;
  /** done dots, check circle, progress ring */
  accent: string;
  /** missed / not-yet-done dots, empty ring track */
  dotEmpty: string;
  border: string;
  /** text/icons drawn on top of `accent` */
  onAccent: string;
  /** subtle tint (translucent) for highlights drawn over a surface */
  accentSoft: string;
  /** opaque highlighted row fill (rows must be opaque so swipe actions never show through) */
  rowHighlight: string;
  /** pressed / secondary control fill */
  muted: string;
  shadow: string;
  /** dimmed backdrop behind dialogs */
  scrim: string;
}

/** Status colours: identical in every theme, and never reused for anything else. */
export const status = {
  deadline: '#D9534F', // red – destructive (delete)
  deadlineSoft: 'rgba(217,83,79,0.14)',
  /** text on a solid status colour */
  onStatus: '#FFFFFF',
} as const;

export const themes = {
  forest: {
    id: 'forest',
    name: 'Forest',
    dark: false,
    background: '#F6F5F1',
    surface: '#FFFFFF',
    text: '#1F2A24',
    textMuted: '#5C6B62',
    accent: '#2F6B4F',
    dotEmpty: '#B9C4BC',
    border: '#E3E1D9',
    onAccent: '#FFFFFF',
    accentSoft: 'rgba(47,107,79,0.10)',
    rowHighlight: '#EAF0ED',
    muted: '#ECEBE5',
    shadow: '#000000',
    scrim: 'rgba(0,0,0,0.30)',
  },
  midnight: {
    id: 'midnight',
    name: 'Midnight',
    dark: true,
    background: '#12151B',
    surface: '#1C2029',
    text: '#E8EAED',
    textMuted: '#9AA3B2',
    accent: '#7AA2F7',
    dotEmpty: '#3A4250',
    border: '#2A303B',
    onAccent: '#12151B',
    accentSoft: 'rgba(122,162,247,0.14)',
    rowHighlight: '#293246',
    muted: '#262B36',
    shadow: '#000000',
    scrim: 'rgba(0,0,0,0.55)',
  },
} satisfies Record<string, Omit<Theme, 'id'> & { id: string }>;

export type ThemeId = keyof typeof themes;

/** Forest when the phone is light, Midnight when it's dark. */
export function useTheme(): Theme {
  return (useColorScheme() === 'dark' ? themes.midnight : themes.forest) as Theme;
}

/** `const s = useThemedStyles(makeStyles)` where makeStyles = (t: Theme) => StyleSheet.create({...}); memoised per theme. */
export function useThemedStyles<T>(factory: (t: Theme) => T): T {
  const t = useTheme();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return useMemo(() => factory(t), [t.id]);
}

export const radius = 12;
