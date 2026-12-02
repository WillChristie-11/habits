import React, { useState } from 'react';
import { Alert, KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { Text } from '../components/Text';
import { useStore } from '../store';
import { activitiesOf, activityTint, blankInput, nextTint, scheduleLabel, toInput, weeklyGoal } from '../lib/items';
import { Button, Chip, Input, Label, Segmented, Stepper, Toggle } from '../components/ui';
import { TimeField } from '../components/TimeField';
import { TINTS, type ActivityUnit, type HabitInput, type Repeat, type TintName } from '../types';
import { useTheme, useThemedStyles, type Theme } from '../theme';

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

/** Default weekly goal when it's first switched on, by unit. */
const GOAL_DEFAULT = { times: 3, min: 120 } as const;

/**
 * The add sheet (from the ＋ menu: New item / New activity) and the edit sheet (tap a row or a
 * tile; hold an activity pill → Edit). Cut-back items from Tempted? use it too.
 */
export function EditScreen() {
  const s = useThemedStyles(makeStyles);
  const t = useTheme();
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
  const kind = initialKind;
  const activities = activitiesOf(habits);
  const [f, setF] = useState<HabitInput>(() => {
    if (existing) return toInput(existing);
    const blank = blankInput(initialKind);
    return initialKind === 'activity' ? { ...blank, meta: { tint: nextTint(activities) } } : blank;
  });
  const [starToday, setStarToday] = useState(existing ? starredToday.has(existing.id) : false);
  const set = (patch: Partial<HabitInput>) => setF((cur) => ({ ...cur, ...patch }));
  const days = f.frequency.days ?? [];
  // Activities: the tint shown (chosen, or the default it would get) and the weekly goal.
  const tint: TintName = activityTint({ id: existing?.id ?? -1, name: f.name, meta: f.meta }, activities);
  const unit: ActivityUnit = f.unit ?? 'times';
  const goal = weeklyGoal(f);

  const title = existing
    ? kind === 'cut_back'
      ? 'Edit cut-back item'
      : `Edit ${kind}`
    : kind === 'cut_back'
      ? 'New cut-back item'
      : kind === 'item'
        ? 'New item'
        : 'New activity';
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
        <Label>{kind === 'item' ? 'What' : 'Name'}</Label>
        <Input
          value={f.name}
          onChangeText={(name) => set({ name })}
          placeholder={
            kind === 'activity'
              ? 'Name this activity'
              : kind === 'cut_back'
                ? 'What do you want to do less of?'
                : 'What do you want to do?'
          }
          autoFocus={!existing}
          returnKeyType="done"
        />

        {kind === 'item' && (
          <>
            {/* The full schedule (tiles only show ↻ and today's time). */}
            <Text style={s.schedule}>{scheduleLabel(f)}</Text>

            <Label>Why</Label>
            <Input
              value={f.why ?? ''}
              onChangeText={(why) => set({ why })}
              placeholder="Why does this matter to you?"
            />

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
              {f.scheduled_time != null && (
                <Toggle
                  label="Remind me 10 min before"
                  value={f.meta?.remind !== false}
                  onChange={(on) => set({ meta: { ...(f.meta ?? {}), remind: on } })}
                />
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
            <Label>Tint</Label>
            <View style={s.tints}>
              {TINTS.map((name) => {
                const c = t.activity[name];
                const on = tint === name;
                return (
                  <Pressable
                    key={name}
                    onPress={() => set({ meta: { ...(f.meta ?? {}), tint: name } })}
                    style={[s.swatch, { backgroundColor: c.bg, borderColor: on ? c.ink : 'transparent' }]}
                    accessibilityRole="radio"
                    accessibilityState={{ selected: on }}
                    accessibilityLabel={name}
                  >
                    <View style={[s.swatchDot, { backgroundColor: c.dot }]} />
                  </Pressable>
                );
              })}
            </View>

            <Label>Count in</Label>
            <Segmented<ActivityUnit>
              value={f.unit ?? 'times'}
              onChange={(unit) =>
                // A goal is in the unit, so switching unit starts the goal over.
                set({
                  unit,
                  target_max: goal ? GOAL_DEFAULT[unit] : f.target_max,
                  meta: { ...(f.meta ?? {}), goalIn: unit },
                })
              }
              options={[
                { value: 'times', label: 'Times' },
                { value: 'min', label: 'Minutes' },
              ]}
            />

            <View style={{ marginTop: 22, gap: 8 }}>
              <Toggle
                label="Weekly goal"
                value={!!goal}
                onChange={(on) =>
                  set({
                    target_max: on ? GOAL_DEFAULT[unit] : null,
                    meta: { ...(f.meta ?? {}), goalIn: unit },
                  })
                }
              />
              {goal && (
                <View style={s.goalRow}>
                  <Stepper
                    value={goal.value}
                    min={unit === 'min' ? 15 : 1}
                    max={unit === 'min' ? 1200 : 14}
                    step={unit === 'min' ? 15 : 1}
                    suffix={goal.in === 'min' ? 'min a week' : goal.value === 1 ? 'time a week' : 'times a week'}
                    onChange={(target_max) => set({ target_max })}
                  />
                </View>
              )}
            </View>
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
    schedule: { fontSize: 14, color: t.muted, marginTop: 8, marginLeft: 2, fontVariant: ['tabular-nums'] },
    toggles: { gap: 8, marginTop: 22 },
    timeRow: { backgroundColor: t.card, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 8 },
    tints: { flexDirection: 'row', gap: 10 },
    swatch: {
      width: 44,
      height: 44,
      borderRadius: 22,
      borderWidth: 2,
      alignItems: 'center',
      justifyContent: 'center',
    },
    swatchDot: { width: 14, height: 14, borderRadius: 7 },
    goalRow: { backgroundColor: t.card, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10 },
  });
