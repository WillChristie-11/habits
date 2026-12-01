import React, { useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { Text } from '../components/Text';
import { router } from 'expo-router';
import * as Clipboard from 'expo-clipboard';
import { exportBackup, pickBackup, restoreBackup } from '../lib/backup';
import { SHORTCUT_HOW_TO, shortcutLines } from '../lib/notify';
import { useStore } from '../store';
import { Button, Help, Toggle } from '../components/ui';
import type { MigrationReport } from '../db/migrate';
import { useThemedStyles, type Theme } from '../theme';

export function SettingsScreen() {
  const s = useThemedStyles(makeStyles);
  const { settings, reloadAll, habits, updateSettings } = useStore();
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState<'export' | 'import' | null>(null);

  return (
    <View style={s.screen}>
      <View style={s.bar}>
        <Text style={s.barTitle}>Settings</Text>
        <Pressable onPress={() => router.back()} hitSlop={10}>
          <Text style={s.barBtn}>Done</Text>
        </Pressable>
      </View>
      <ScrollView contentContainerStyle={s.content}>
        <Text style={s.group}>Backup</Text>
        <View style={{ marginTop: 8, marginBottom: 10 }}>
          <Help>
            Everything lives only on this phone. Export saves one JSON file with all of it, including the data the app
            no longer shows (journal, anchors, goals and the rest). Restoring replaces everything with that file; an
            older backup is moved to items the same way the update did.
          </Help>
        </View>
        <View style={{ gap: 10 }}>
          <Button
            kind="secondary"
            title={busy === 'export' ? 'Preparing…' : 'Export backup'}
            disabled={!!busy}
            onPress={async () => {
              setBusy('export');
              try {
                await exportBackup();
              } catch (e) {
                Alert.alert('Export failed', String((e as Error).message ?? e));
              } finally {
                setBusy(null);
              }
            }}
          />
          <Button
            kind="secondary"
            title={busy === 'import' ? 'Restoring…' : 'Restore from backup'}
            disabled={!!busy}
            onPress={async () => {
              try {
                const picked = await pickBackup();
                if (!picked) return;
                const { habits, records, occurrences } = picked.counts;
                Alert.alert(
                  'Replace everything?',
                  `${picked.name}\n${habits} items and activities, ${records} check-offs and logs, ${occurrences} cut-back logs.\n\nThis replaces all data on this phone.`,
                  [
                    { text: 'Cancel', style: 'cancel' },
                    {
                      text: 'Replace',
                      style: 'destructive',
                      onPress: async () => {
                        setBusy('import');
                        try {
                          await restoreBackup(picked.backup);
                          await reloadAll();
                          Alert.alert('Restored', 'Your backup is back in place.');
                        } catch (e) {
                          Alert.alert('Restore failed', String((e as Error).message ?? e));
                        } finally {
                          setBusy(null);
                        }
                      },
                    },
                  ],
                );
              } catch (e) {
                Alert.alert('Can’t use that file', String((e as Error).message ?? e));
              }
            }}
          />
        </View>

        <Text style={[s.group, { marginTop: 32 }]}>Reminders</Text>
        <Pressable
          onPress={() => router.push('/reminders')}
          style={({ pressed }) => [s.box, pressed && { opacity: 0.7 }]}
          accessibilityRole="button"
        >
          <Text style={s.boxTitle}>Reminders ›</Text>
          <Text style={s.boxLine}>Morning, midday, tough item, timed items, evening, catch-up. At most 5 a day.</Text>
        </Pressable>

        <Text style={[s.group, { marginTop: 32 }]}>Shortcuts</Text>
        <View style={s.box}>
          <Text style={s.boxLine}>
            A nudge in your own words when you open a distracting app. Copy the list, then set it up once in the
            Shortcuts app:
          </Text>
          {SHORTCUT_HOW_TO.map((step, i) => (
            <Text key={step} style={s.boxLine}>
              {i + 1}. {step}
            </Text>
          ))}
        </View>
        <View style={{ marginTop: 10 }}>
          <Button
            kind="secondary"
            title={copied ? 'Copied' : 'Copy my whys for Shortcuts'}
            onPress={async () => {
              const lines = shortcutLines(habits);
              if (!lines.length) {
                Alert.alert('Nothing to copy yet', 'Give an item a why, or add an activity, first.');
                return;
              }
              await Clipboard.setStringAsync(lines.join('\n'));
              setCopied(true);
              setTimeout(() => setCopied(false), 2000);
            }}
          />
        </View>

        {settings.migration && <MigrationSummary report={settings.migration} />}

        <Text style={[s.group, { marginTop: 32 }]}>Appearance</Text>
        <View style={{ marginTop: 8 }}>
          <Help>Follows your phone: light when it’s light, dark when it’s dark.</Help>
        </View>

        {/* Switched-off features: their data is kept and they can come back. */}
        <Text style={[s.group, s.hidden]}>Switched off</Text>
        <View style={{ marginTop: 8 }}>
          <Toggle
            label="Show Tempted?"
            note="Things you want to do less of. Off: hidden from the app; its logs stay in the database and in backups."
            value={settings.showTempted}
            onChange={(v) => updateSettings({ showTempted: v })}
          />
        </View>
      </ScrollView>
    </View>
  );
}

/** What the redesign moved, in numbers, so it can be checked against what was there before. */
function MigrationSummary({ report: r }: { report: MigrationReport }) {
  const s = useThemedStyles(makeStyles);
  const habits = r.items.daily + r.items.specificDays + r.items.weeklyToDaily + r.items.everyNToDaily;
  const kept = Object.entries(r.kept).filter(([, n]) => n > 0);
  const lines = [
    `${habits} habits became items: ${r.items.daily} every day, ${r.items.specificDays} on some days` +
      (r.items.weeklyToDaily + r.items.everyNToDaily
        ? `, ${r.items.weeklyToDaily + r.items.everyNToDaily} weekly or every-N-days now every day`
        : ''),
    `${r.items.tough} tough (were avoid habits), ${r.items.leftOff} with a “left off” line from their ladder`,
    `${r.itemRecords} check-offs on them kept`,
    `${r.once} priorities became one-off items (${r.onceDone} done)`,
    `${r.activities} activities, ${r.activityLogs} logs kept; ${r.activitiesToTimes} switched to times, ${r.amountsDropped} amounts dropped`,
    `${r.cutBack} cut-back items and ${r.cutBackLogs} logs, unchanged`,
  ];
  return (
    <>
      <Text style={[s.group, { marginTop: 32 }]}>Your data</Text>
      <View style={s.box}>
        <Text style={s.boxTitle}>
          Moved on {new Date(r.at).toLocaleDateString(undefined, { month: 'long', day: 'numeric' })}
        </Text>
        {lines.map((l) => (
          <Text key={l} style={s.boxLine}>
            · {l}
          </Text>
        ))}
        {kept.length > 0 && (
          <Text style={[s.boxLine, { marginTop: 6 }]}>
            Kept but not shown: {kept.map(([t, n]) => `${n} ${t.replace(/_/g, ' ')}`).join(', ')}.
          </Text>
        )}
      </View>
    </>
  );
}

const makeStyles = (t: Theme) =>
  StyleSheet.create({
    screen: { flex: 1, backgroundColor: t.background },
    bar: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: 16,
      paddingTop: 18,
      paddingBottom: 12,
    },
    barTitle: { fontSize: 22, fontWeight: '700', color: t.text },
    barBtn: { fontSize: 16, color: t.accent, fontWeight: '600' },
    content: { padding: 16, paddingBottom: 80 },
    group: { fontSize: 17, fontWeight: '600', color: t.text },
    hidden: { marginTop: 48, fontSize: 14, color: t.textMuted },
    box: { backgroundColor: t.surface, borderRadius: 12, padding: 12, marginTop: 10, gap: 3 },
    boxTitle: { fontSize: 15, fontWeight: '600', color: t.text, marginBottom: 4 },
    boxLine: { fontSize: 14, color: t.textMuted, lineHeight: 19 },
  });
