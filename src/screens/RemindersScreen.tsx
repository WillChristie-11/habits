import React, { useMemo } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { router } from 'expo-router';
import { Text } from '../components/Text';
import { Help, Toggle } from '../components/ui';
import { TimeField } from '../components/TimeField';
import { useStore } from '../store';
import {
  cadenceNote,
  cadences,
  DAILY_MAX,
  NOTIF_LABEL,
  NOTIF_TYPES,
  type NotifSettings,
  type NotifType,
} from '../lib/notify';
import { useThemedStyles, type Theme } from '../theme';

/** What each type is, in a line. */
const ABOUT: Record<NotifType, string> = {
  morning: 'How many things today, and one of them with its why. Not sent when nothing is open.',
  midday: 'One open starred item, with its why.',
  tough: 'Where you left off on a tough item, once a day. Done right from the notification.',
  timed: '10 minutes before each item with a time. Switch one off in its edit sheet.',
  evening: 'What’s left, with Roll to tomorrow. Not sent when everything is done.',
  catchup: 'Activities still under their weekly goal; a button logs each.',
};

/** Settings → Reminders: each type on or off with its time, and Pause all today. */
export function RemindersScreen() {
  const s = useThemedStyles(makeStyles);
  const { settings, updateNotifications, notifLog, records, today, now } = useStore();
  const n = settings.notifications;
  const paused = n.pausedOn === today;
  const cad = useMemo(() => cadences(notifLog, records, now), [notifLog, records, now]);
  const notes = NOTIF_TYPES.map((t) => cadenceNote(t, cad[t])).filter((x): x is string => !!x);

  return (
    <View style={s.screen}>
      <View style={s.bar}>
        <Text style={s.barTitle}>Reminders</Text>
        <Pressable onPress={() => router.back()} hitSlop={10}>
          <Text style={s.barBtn}>Done</Text>
        </Pressable>
      </View>
      <ScrollView contentContainerStyle={s.content}>
        <Toggle
          label="Pause all today"
          note={paused ? 'Nothing more today. Back to normal tomorrow.' : undefined}
          value={paused}
          onChange={(v) => updateNotifications({ pausedOn: v ? today : null })}
        />
        <View style={{ marginTop: 10 }}>
          <Help>At most {DAILY_MAX} a day. On a busy day, midday goes first, then the tough item, then morning.</Help>
        </View>

        {NOTIF_TYPES.map((type) => {
          const cur = n[type] as NotifSettings[NotifType];
          const timed = 'time' in cur;
          return (
            <View key={type} style={s.group}>
              <Toggle
                label={NOTIF_LABEL[type]}
                note={ABOUT[type]}
                value={cur.on}
                onChange={(on) => updateNotifications({ [type]: { ...cur, on } } as Partial<NotifSettings>)}
              />
              {timed && cur.on && (
                <View style={s.timeRow}>
                  <Text style={s.timeLabel}>At</Text>
                  <TimeField
                    value={cur.time}
                    onChange={(time) => updateNotifications({ [type]: { ...cur, time } } as Partial<NotifSettings>)}
                  />
                </View>
              )}
            </View>
          );
        })}

        {notes.length > 0 && (
          <View style={s.notes}>
            {notes.map((line) => (
              <Text key={line} style={s.note}>
                {line}
              </Text>
            ))}
            <Text style={s.note}>Act on one and it goes back to daily.</Text>
          </View>
        )}
      </ScrollView>
    </View>
  );
}

const makeStyles = (t: Theme) =>
  StyleSheet.create({
    screen: { flex: 1, backgroundColor: t.bg },
    bar: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: 16,
      paddingTop: 18,
      paddingBottom: 12,
    },
    barTitle: { fontSize: 22, fontWeight: '600', color: t.text },
    barBtn: { fontSize: 16, color: t.sage, fontWeight: '600' },
    content: { padding: 16, paddingBottom: 80 },
    group: { marginTop: 18, gap: 6 },
    timeRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      backgroundColor: t.card,
      borderRadius: 10,
      paddingHorizontal: 12,
      paddingVertical: 6,
    },
    timeLabel: { fontSize: 16, color: t.text },
    notes: { marginTop: 28, gap: 4 },
    note: { fontSize: 13, color: t.muted, lineHeight: 18 },
  });
