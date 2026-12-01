import React, { useState } from 'react';
import { Alert, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { useStore } from '../store';
import { blankInput, REPEAT_LABEL, toInput } from '../lib/items';
import { Button, Chip, Input, Label, Segmented, Toggle } from '../components/ui';
import type { ActivityUnit, HabitInput, Repeat } from '../types';
import { useThemedStyles, type Theme } from '../theme';

type Kind = 'item' | 'activity' | 'cut_back';

/** Monday first, as the week runs. 0 = Sunday. */
const DAYS: { d: number; label: string }[] = [
  { d: 1, label: 'Mon' },
  { d: 2, label: 'Tue' },
  { d: 3, label: 'Wed' },
  { d: 4, label: 'Thu' },
  { d: 5, label: 'Fri' },
  { d: 6, label: 'Sat' },
  { d: 0, label: 'Sun' },
];

/** Add or edit an item, an activity, or a cut-back item (Tempted?). */
export function EditScreen() {
  const s = useThemedStyles(makeStyles);
  const params = useLocalSearchParams<{ kind?: string; id?: string }>();
  const { habits, addHabit, editHabit, removeHabit } = useStore();
  const existing = params.id ? habits.find((h) => h.id === Number(params.id)) : undefined;
  const kind: Kind = existing
    ? existing.kind === 'activity'
      ? 'activity'
      : existing.kind === 'item'
        ? 'item'
        : 'cut_back'
    : params.kind === 'activity' || params.kind === 'cut_back'
      ? params.kind
      : 'item';
  const [f, setF] = useState<HabitInput>(() => (existing ? toInput(existing) : blankInput(kind)));
  const set = (patch: Partial<HabitInput>) => setF((cur) => ({ ...cur, ...patch }));
  const days = f.frequency.days ?? [];

  const title =
    (existing ? 'Edit ' : 'New ') + (kind === 'item' ? 'item' : kind === 'activity' ? 'activity' : 'cut-back item');
  const canSave = f.name.trim().length > 0 && !(f.repeat === 'days' && days.length === 0);

  const save = async () => {
    if (!canSave) return;
    const input: HabitInput = {
      ...f,
      name: f.name.trim(),
      why: f.why?.trim() || null,
      left_off: f.left_off?.trim() || null,
    };
    if (existing) await editHabit(existing.id, input);
    else await addHabit(input);
    router.back();
  };

  const remove = () => {
    if (!existing) return;
    Alert.alert(`Delete ${existing.name}?`, 'Its history will be removed.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          await removeHabit(existing.id);
          router.back();
        },
      },
    ]);
  };

  const setRepeat = (repeat: Repeat) => {
    // "Some days" keeps its weekdays in the frequency, where they've always lived.
    if (repeat === 'days') set({ repeat, frequency: { type: 'specific_days', days } });
    else set({ repeat, frequency: repeat === 'daily' ? { type: 'daily' } : f.frequency });
  };
  const toggleDay = (d: number) => {
    const next = days.includes(d) ? days.filter((x) => x !== d) : [...days, d].sort();
    set({ frequency: { type: 'specific_days', days: next } });
  };

  return (
    <KeyboardAvoidingView style={s.screen} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <View style={s.bar}>
        <Pressable onPress={() => router.back()} hitSlop={10}>
          <Text style={s.barBtn}>Cancel</Text>
        </Pressable>
        <Text style={s.barTitle}>{title}</Text>
        <Pressable onPress={save} hitSlop={10} disabled={!canSave}>
          <Text style={[s.barBtn, s.barSave, !canSave && { opacity: 0.4 }]}>Save</Text>
        </Pressable>
      </View>
      <ScrollView contentContainerStyle={s.content} keyboardShouldPersistTaps="handled">
        <Label>Name</Label>
        <Input
          value={f.name}
          onChangeText={(name) => set({ name })}
          placeholder={kind === 'activity' ? 'e.g. Run' : kind === 'cut_back' ? 'e.g. Snacking' : 'e.g. Read'}
          autoFocus={!existing}
          returnKeyType="done"
        />

        {kind === 'item' && (
          <>
            <Label>Repeat</Label>
            <Segmented<Repeat>
              value={f.repeat ?? 'daily'}
              onChange={setRepeat}
              options={(['daily', 'days', 'once'] as const).map((value) => ({ value, label: REPEAT_LABEL[value] }))}
            />
            {f.repeat === 'days' && (
              <View style={s.days}>
                {DAYS.map(({ d, label }) => (
                  <Chip key={d} label={label} active={days.includes(d)} onPress={() => toggleDay(d)} />
                ))}
              </View>
            )}

            <View style={{ marginTop: 22 }}>
              <Toggle
                label="Tough"
                note="Something hard to start."
                value={f.tough}
                onChange={(tough) => set({ tough })}
              />
            </View>
            {f.tough && (
              <>
                <Label>Left off</Label>
                <Input
                  value={f.left_off ?? ''}
                  onChangeText={(left_off) => set({ left_off })}
                  placeholder="Where you stopped last time"
                />
              </>
            )}

            <Label>Why</Label>
            <Input value={f.why ?? ''} onChangeText={(why) => set({ why })} placeholder="Optional" multiline />
          </>
        )}

        {kind === 'activity' && (
          <>
            <Label>Count in</Label>
            <Segmented<ActivityUnit>
              value={f.unit ?? 'times'}
              onChange={(unit) => set({ unit })}
              options={[
                { value: 'times', label: 'Times' },
                { value: 'min', label: 'Minutes' },
              ]}
            />
          </>
        )}

        {kind === 'cut_back' && (
          <View style={{ marginTop: 22 }}>
            <Toggle label="Lock with Face ID" value={f.locked} onChange={(locked) => set({ locked })} />
          </View>
        )}

        {existing && (
          <View style={{ marginTop: 40 }}>
            <Button kind="danger" title="Delete" onPress={remove} />
          </View>
        )}
      </ScrollView>
    </KeyboardAvoidingView>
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
      paddingBottom: 8,
    },
    barTitle: { fontSize: 17, fontWeight: '600', color: t.text },
    barBtn: { fontSize: 16, color: t.accent },
    barSave: { fontWeight: '700' },
    content: { padding: 16, paddingBottom: 80 },
    days: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 12 },
  });
