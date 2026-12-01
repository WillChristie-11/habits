import React from 'react';
import { Modal, Pressable, StyleSheet } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Text } from './Text';
import { useTheme, useThemedStyles, type Theme } from '../theme';

/** The fade-out of the sheet. */
const CLOSE_MS = 320;

export interface SheetOption {
  label: string;
  note?: string;
  onPress(): void;
  destructive?: boolean;
}

/** A bottom sheet over a dimmed backdrop: an optional title, options or custom content, Cancel. */
export function Sheet({
  visible,
  onClose,
  title,
  options,
  children,
}: {
  visible: boolean;
  onClose(): void;
  title?: string;
  options?: SheetOption[];
  children?: React.ReactNode;
}) {
  const s = useThemedStyles(makeStyles);
  const t = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable style={s.scrim} onPress={onClose} accessibilityLabel="Close">
        {/* Taps on the sheet itself shouldn't fall through to the backdrop. */}
        <Pressable style={[s.sheet, { paddingBottom: insets.bottom + 12 }]} onPress={() => {}}>
          {!!title && <Text style={s.title}>{title}</Text>}
          {options?.map((o) => (
            <Pressable
              key={o.label}
              onPress={() => {
                onClose();
                // Let the sheet finish closing first: iOS won't present a sheet, alert or screen
                // over a modal that's still on its way out.
                setTimeout(o.onPress, CLOSE_MS);
              }}
              style={({ pressed }) => [s.option, pressed && { opacity: 0.6 }]}
              accessibilityRole="button"
            >
              <Text style={[s.label, o.destructive && { color: t.clay }]}>{o.label}</Text>
              {!!o.note && <Text style={s.note}>{o.note}</Text>}
            </Pressable>
          ))}
          {children}
          <Pressable onPress={onClose} style={s.cancel} accessibilityRole="button">
            <Text style={s.cancelText}>Cancel</Text>
          </Pressable>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const makeStyles = (t: Theme) =>
  StyleSheet.create({
    scrim: { flex: 1, backgroundColor: t.scrim, justifyContent: 'flex-end' },
    sheet: {
      backgroundColor: t.bg,
      borderTopLeftRadius: 22,
      borderTopRightRadius: 22,
      paddingHorizontal: 16,
      paddingTop: 16,
      gap: 8,
    },
    title: { fontSize: 15, fontWeight: '600', color: t.muted, marginLeft: 4, marginBottom: 2 },
    option: { backgroundColor: t.card, borderRadius: 16, paddingHorizontal: 16, paddingVertical: 14, gap: 2 },
    label: { fontSize: 17, fontWeight: '500', color: t.text },
    note: { fontSize: 13, color: t.muted },
    cancel: { alignItems: 'center', paddingVertical: 14 },
    cancelText: { fontSize: 16, fontWeight: '600', color: t.sage },
  });
