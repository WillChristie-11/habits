import React, { useCallback, useMemo, useState } from 'react';
import { FlatList, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Text } from '../components/Text';
import { ReorderList } from '../components/ReorderList';
import { useStore } from '../store';
import { activitiesOf, activityTint, firstWeek, weekStarts, weekSummary } from '../lib/items';
import { addDays, fromKey, weekStart } from '../lib/dates';
import { useTheme, useThemedStyles, type Theme } from '../theme';

const DAY_LETTERS = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];
/** Weeks loaded at first and on each scroll to the end. */
const PAGE = 8;

/** "Nov 30 – Dec 6", or "Nov 23 – 29" within one month. */
function rangeLabel(start: string): string {
  const a = fromKey(start);
  const b = fromKey(addDays(start, 6));
  const month = (d: Date) => d.toLocaleDateString(undefined, { month: 'short' });
  return a.getMonth() === b.getMonth()
    ? `${month(a)} ${a.getDate()} – ${b.getDate()}`
    : `${month(a)} ${a.getDate()} – ${month(b)} ${b.getDate()}`;
}

/**
 * Weeks, newest first, scrolling back to the first week with anything in it. Each card: one row
 * per activity (a dot per day logged, the week's total) and how the starred items went. Swipe
 * down to close (it's a sheet).
 */
export function WeeksScreen() {
  const s = useThemedStyles(makeStyles);
  const insets = useSafeAreaInsets();
  const { habits, records, stars, today } = useStore();
  const [count, setCount] = useState(PAGE);
  const [scrollEnabled, setScrollEnabled] = useState(true);
  const oldest = useMemo(() => firstWeek(habits, records, stars), [habits, records, stars]);
  const weeks = useMemo(() => {
    const all = weekStarts(today, count);
    // This week and last always; nothing before the first week with data.
    return all.filter((w, i) => i < 2 || (oldest != null && w >= oldest));
  }, [today, count, oldest]);
  const more = useCallback(() => {
    if (weeks.length === count) setCount((c) => c + PAGE);
  }, [weeks.length, count]);

  return (
    <View style={s.screen}>
      <View style={s.grabber} />
      <FlatList
        data={weeks}
        keyExtractor={(w) => w}
        scrollEnabled={scrollEnabled}
        renderItem={({ item, index }) => <WeekCard start={item} index={index} setScrollEnabled={setScrollEnabled} />}
        onEndReached={more}
        onEndReachedThreshold={0.6}
        contentContainerStyle={[s.content, { paddingBottom: insets.bottom + 40 }]}
        ItemSeparatorComponent={() => <View style={{ height: 16 }} />}
        ListHeaderComponent={
          <View style={s.head}>
            <Text style={s.title}>Weeks</Text>
            <Text style={s.hint}>Scroll to compare</Text>
          </View>
        }
      />
    </View>
  );
}

function WeekCard({
  start,
  index,
  setScrollEnabled,
}: {
  start: string;
  index: number;
  setScrollEnabled(v: boolean): void;
}) {
  const s = useThemedStyles(makeStyles);
  const t = useTheme();
  const { habits, done, stars, today, reorder } = useStore();
  const week = useMemo(() => weekSummary(habits, done, stars, start, today), [habits, done, stars, start, today]);
  const activities = activitiesOf(habits);
  const name = start === weekStart(today) ? 'This week' : index === 1 ? 'Last week' : null;
  const range = rangeLabel(start);
  return (
    <View style={s.card}>
      <View style={s.cardHead}>
        <Text style={s.cardTitle}>{name ?? range}</Text>
        {name && <Text style={s.range}>{range}</Text>}
      </View>

      {week.rows.length > 0 ? (
        <>
          <View style={s.row}>
            <View style={s.nameCol} />
            <View style={s.dots}>
              {DAY_LETTERS.map((d, i) => (
                <Text key={i} style={s.dayLetter}>
                  {d}
                </Text>
              ))}
            </View>
            <View style={s.totalCol} />
          </View>
          {/* Hold a row to lift it, drag to reorder: the same order as the pills on Today. */}
          <ReorderList
            items={week.rows}
            keyOf={(r) => r.habit.id}
            setScrollEnabled={setScrollEnabled}
            onReorder={(ids) => reorder([...ids, ...activities.map((a) => a.id).filter((id) => !ids.includes(id))])}
            renderItem={(r) => {
              const c = t.activity[activityTint(r.habit, activities)];
              return (
                <View style={[s.row, s.activityRow]}>
                  <View style={s.nameCol}>
                    <View style={[s.key, { backgroundColor: c.dot }]} />
                    <Text style={s.name} numberOfLines={1}>
                      {r.habit.name}
                    </Text>
                  </View>
                  <View style={s.dots}>
                    {r.days.map((on, i) => (
                      <View key={i} style={[s.dot, { backgroundColor: on ? c.dot : t.fill }]} />
                    ))}
                  </View>
                  <Text style={s.total} numberOfLines={1}>
                    {r.total}
                  </Text>
                </View>
              );
            }}
          />
        </>
      ) : (
        <Text style={s.none}>{activities.length ? 'Nothing logged.' : 'No activities yet.'}</Text>
      )}

      {week.starred.total > 0 && (
        <View style={s.foot}>
          <Text style={s.footLabel}>Starred</Text>
          <Text style={s.footValue}>
            {week.starred.done} of {week.starred.total} done
          </Text>
        </View>
      )}
    </View>
  );
}

const makeStyles = (t: Theme) =>
  StyleSheet.create({
    screen: { flex: 1, backgroundColor: t.bg },
    grabber: { alignSelf: 'center', width: 36, height: 5, borderRadius: 3, backgroundColor: t.ring, marginTop: 10 },
    content: { paddingHorizontal: 16, paddingTop: 16 },
    head: {
      flexDirection: 'row',
      alignItems: 'baseline',
      justifyContent: 'space-between',
      paddingHorizontal: 4,
      marginBottom: 16,
    },
    title: { fontSize: 36, fontWeight: '600', color: t.text, letterSpacing: -0.7 },
    hint: { fontSize: 15, color: t.muted },
    card: { backgroundColor: t.card, borderRadius: 22, padding: 18, gap: 4 },
    cardHead: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', marginBottom: 10 },
    cardTitle: { fontSize: 18, fontWeight: '600', color: t.text },
    range: { fontSize: 14, color: t.muted, fontVariant: ['tabular-nums'] },
    row: { flexDirection: 'row', alignItems: 'center' },
    // Opaque, so a lifted row covers the ones it passes.
    activityRow: { paddingVertical: 7, backgroundColor: t.card },
    nameCol: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8 },
    key: { width: 8, height: 8, borderRadius: 4 },
    name: { fontSize: 16, color: t.text, flexShrink: 1 },
    dots: { width: 144, flexDirection: 'row', justifyContent: 'space-between' },
    dayLetter: { width: 14, textAlign: 'center', fontSize: 12, color: t.muted },
    dot: { width: 14, height: 14, borderRadius: 7 },
    totalCol: { width: 100 },
    total: { width: 100, textAlign: 'right', fontSize: 14, color: t.muted, fontVariant: ['tabular-nums'] },
    none: { fontSize: 14, color: t.muted },
    foot: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: t.line,
      marginTop: 10,
      paddingTop: 12,
    },
    footLabel: { fontSize: 15, color: t.muted },
    footValue: { fontSize: 15, color: t.text, fontVariant: ['tabular-nums'] },
  });
