import React, { useState } from 'react';
import { Alert, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { Text } from '../components/Text';
import { useStore } from '../store';
import { blankInput, toInput } from '../lib/items';
import { Button, Chip, Input, Label, Segmented, Toggle } from '../components/ui';
import { TimeField } from '../components/TimeField';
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

const REPEATS: { value: Repeat; label: string }[] = [
  { value: 'once', label: 'Once' },
  { value: 'daily', label: 'Daily' },
  { value: 'days', label: 'Some days' },
];

/**
 * The add sheet (from ＋: Item or Activity) and the edit sheet (tap a row, tile or chip).
 * Cut-back items from Tempted? use it too.
 */
export function EditScreen() {
  const s = useThemedStyles(makeStyles);
  const params = useLocalSearchParams<{ kind?: string; id?: string }>();
  const { habits, addHabit, editHabit, removeHabit, starredToday, setStar } = useStore();
  const existing = params.id ? habits.find((h) => h.id === Number(params.id)) : undefined;
  const initialKind: Kind = existing
    ? existing.kind === 'activity'
      ? 'activity'
      : existing.kind === 'item'
        ? 'item'
        : 'cut_back'
    : params.kind === 'activity' || params.kind === 'cut_back'
      ? params.kind
      : 'item';
  const [kind, setKind] = useState<Kind>(initialKind);
  const [f, setF] = useState<HabitInput>(() => (existing ? toInput(existing) : blankInput(initialKind)));
  const [starToday, setStarToday] = useState(existing ? starredToday.has(existing.id) : false);
  const set = (patch: Partial<HabitInput>) => setF((cur) => ({ ...cur, ...patch }));
  const days = f.frequency.days ?? [];

  const switchKind = (k: Kind) => {
    setKind(k);
    setF((cur) => ({ ...blankInput(k), name: cur.name }));
  };

  const title = existing
    ? kind === 'cut_back'
      ? 'Edit cut-back item'
      : `Edit ${kind}`
    : kind === 'cut_back'
      ? 'New cut-back item'
      : 'New';
  const canSave = f.name.trim().length > 0 && !(f.repeat === 'days' && days.length === 0);

  const save = async () => {
    if (!canSave) return;
    const input: HabitInput = {
      ...f,
      name: f.name.trim(),
      why: f.why?.trim() || null,
      left_off: f.left_off?.trim() || null,
    };
    let id = existing?.id;
    if (existing) await editHabit(existing.id, input);
    else id = await addHabit(input);
    if (kind === 'item' && id != null && starToday !== (existing ? starredToday.has(existing.id) : false))
      await setStar(id, starToday);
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
        {!existing && kind !== 'cut_back' && (
          <Segmented<'item' | 'activity'>
            value={kind}
            onChange={switchKind}
            options={[
              { value: 'item', label: 'Item' },
              { value: 'activity', label: 'Activity' },
            ]}
          />
        )}

        <Label>{kind === 'item' ? 'What' : 'Name'}</Label>
        <Input
          value={f.name}
          onChangeText={(name) => set({ name })}
          placeholder={kind === 'activity' ? 'e.g. Run' : kind === 'cut_back' ? 'e.g. Snacking' : 'e.g. Laundry'}
          autoFocus={!existing}
          returnKeyType="done"
        />

        {kind === 'item' && (
          <>
            <Label>Why</Label>
            <Input value={f.why ?? ''} onChangeText={(why) => set({ why })} placeholder="Optional, in your words" />

            <View style={{ marginTop: 22 }}>
              <Segmented<Repeat> value={f.repeat ?? 'daily'} onChange={setRepeat} options={REPEATS} />
            </View>
            {f.repeat === 'days' && (
              <View style={s.days}>
                {DAYS.map(({ d, label }) => (
                  <Chip key={d} label={label} active={days.includes(d)} onPress={() => toggleDay(d)} />
                ))}
              </View>
            )}

            <View style={s.toggles}>
              <Toggle label="Tough" value={f.tough} onChange={(tough) => set({ tough })} />
              <Toggle label="Star today" value={starToday} onChange={setStarToday} />
              <Toggle
                label="Time"
                value={f.scheduled_time != null}
                onChange={(on) => set({ scheduled_time: on ? (f.scheduled_time ?? '09:00') : null })}
              />
              {f.scheduled_time != null && (
                <View style={s.timeRow}>
                  <TimeField value={f.scheduled_time} onChange={(scheduled_time) => set({ scheduled_time })} />
                </View>
              )}
            </View>

            {/* Only when editing: where you stopped on a tough one. */}
            {existing && f.tough && (
              <>
                <Label>Left off at…</Label>
                <Input
                  value={f.left_off ?? ''}
                  onChangeText={(left_off) => set({ left_off })}
                  placeholder="Where you stopped last time"
                />
              </>
            )}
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

        {!existing && kind !== 'cut_back' && (
          <Pressable
            onPress={() => {
              router.back();
              router.push('/tempted');
            }}
            style={s.tempted}
            accessibilityRole="button"
          >
            <Text style={s.temptedText}>Tempted? ›</Text>
          </Pressable>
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
    screen: { flex: 1, backgroundColor: t.bg },
    bar: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: 16,
      paddingTop: 18,
      paddingBottom: 8,
    },
    barTitle: { fontSize: 17, fontWeight: '600', color: t.text },
    barBtn: { fontSize: 16, color: t.sage },
    barSave: { fontWeight: '700' },
    content: { padding: 16, paddingBottom: 80 },
    days: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 12 },
    toggles: { gap: 8, marginTop: 22 },
    timeRow: { backgroundColor: t.card, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 8 },
    tempted: { alignSelf: 'center', marginTop: 36, padding: 8 },
    temptedText: { fontSize: 15, color: t.muted, fontWeight: '500' },
  });
