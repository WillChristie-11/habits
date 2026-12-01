import React, { useMemo } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Text } from '../components/Text';
import { useStore } from '../store';
import { activitiesOf, activitySlot, totalLabel, weekSummary, weeksToShow, type WeekSummary } from '../lib/items';
import { fromKey, weekStart } from '../lib/dates';
import { useTheme, useThemedStyles, type Theme } from '../theme';

const DAY_LETTERS = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];

/** "Nov 30 – Dec 6", or "Nov 23 – 29" within one month. */
function rangeLabel(start: string, end: string): string {
  const a = fromKey(start);
  const b = fromKey(end);
  const month = (d: Date) => d.toLocaleDateString(undefined, { month: 'short' });
  return a.getMonth() === b.getMonth()
    ? `${month(a)} ${a.getDate()} – ${b.getDate()}`
    : `${month(a)} ${a.getDate()} – ${month(b)} ${b.getDate()}`;
}

/** Weeks side by side, newest first: what each activity got, and how the starred items went. */
export function WeeksScreen() {
  const s = useThemedStyles(makeStyles);
  const insets = useSafeAreaInsets();
  const { habits, done, stars, today } = useStore();
  const weeks = useMemo(
    () => weeksToShow(habits, done, stars, today).map((w) => weekSummary(habits, done, stars, w, today)),
    [habits, done, stars, today],
  );
  const thisWeek = weekStart(today);

  return (
    <View style={s.screen}>
      <View style={s.grabber} />
      <ScrollView contentContainerStyle={[s.content, { paddingBottom: insets.bottom + 40 }]}>
        <View style={s.head}>
          <Text style={s.title}>Weeks</Text>
          <Text style={s.hint}>Scroll to compare</Text>
        </View>
        {weeks.map((w, i) => (
          <WeekCard key={w.start} week={w} name={w.start === thisWeek ? 'This week' : i === 1 ? 'Last week' : null} />
        ))}
      </ScrollView>
    </View>
  );
}

function WeekCard({ week, name }: { week: WeekSummary; name: string | null }) {
  const s = useThemedStyles(makeStyles);
  const t = useTheme();
  const { habits } = useStore();
  const activities = activitiesOf(habits);
  const range = rangeLabel(week.start, week.end);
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
          {week.rows.map((r) => {
            const c = t.activity[activitySlot(r.habit, activities) % t.activity.length];
            return (
              <View key={r.habit.id} style={[s.row, s.activityRow]}>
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
                <Text style={s.total}>
                  {r.count ? `${r.count}×${r.minutes ? ` · ${totalLabel(r.minutes)}` : ''}` : ''}
                </Text>
              </View>
            );
          })}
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
    content: { paddingHorizontal: 16, paddingTop: 16, gap: 16 },
    head: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', paddingHorizontal: 4 },
    title: { fontSize: 36, fontWeight: '600', color: t.text, letterSpacing: -0.7 },
    hint: { fontSize: 15, color: t.muted },
    card: { backgroundColor: t.card, borderRadius: 22, padding: 18, gap: 4 },
    cardHead: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', marginBottom: 10 },
    cardTitle: { fontSize: 18, fontWeight: '600', color: t.text },
    range: { fontSize: 14, color: t.muted, fontVariant: ['tabular-nums'] },
    row: { flexDirection: 'row', alignItems: 'center' },
    activityRow: { paddingVertical: 7 },
    nameCol: { flex: 1, minWidth: 80, flexDirection: 'row', alignItems: 'center', gap: 8 },
    key: { width: 8, height: 8, borderRadius: 4 },
    name: { fontSize: 16, color: t.text, flexShrink: 1 },
    dots: { width: 182, flexDirection: 'row', justifyContent: 'space-between' },
    dayLetter: { width: 14, textAlign: 'center', fontSize: 12, color: t.muted },
    dot: { width: 14, height: 14, borderRadius: 7 },
    totalCol: { width: 84 },
    total: { width: 84, textAlign: 'right', fontSize: 14, color: t.muted, fontVariant: ['tabular-nums'] },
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
