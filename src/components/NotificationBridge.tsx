import { useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { router } from 'expo-router';
import { useStore } from '../store';
import { planNotifications } from '../lib/notify';
import { isCutBack } from '../lib/cutback';
import {
  initNotifications,
  listenForResponses,
  requestPermission,
  syncNotifications,
  type Response,
} from '../lib/notifications';

const SYNC_DEBOUNCE_MS = 400;

/**
 * Keeps scheduled notifications in step with the data: re-plans (lib/notify) whenever items,
 * check-offs, stars or settings change and when the app comes back, then logs what's scheduled.
 * Applies the buttons: Done (tough item), Roll to tomorrow (evening), an activity (catch-up), and
 * Tempted?'s follow-ups (Tempted? itself only opens while it's switched on).
 */
export function NotificationBridge() {
  const store = useStore();
  const { habits, records, starredToday, settings, today } = store;
  const [foreground, setForeground] = useState(0);
  const storeRef = useRef(store);
  useEffect(() => {
    storeRef.current = store;
  });

  useEffect(() => {
    initNotifications();
    const handled = new Set<string>(storeRef.current.settings.handledResponses);
    const apply = async (r: Response) => {
      if (handled.has(r.key)) return;
      handled.add(r.key);
      const s = storeRef.current;
      await s.updateSettings({ handledResponses: [...handled].slice(-40) });
      if (r.type === 'follow' && r.occurrenceId != null) {
        if (r.action === 'feel') await s.rateOccurrence(r.occurrenceId, { feeling: r.feeling });
        else if (r.action === 'note') await s.rateOccurrence(r.occurrenceId, { note: r.text });
        else if (s.settings.showTempted) router.push({ pathname: '/tempted', params: { occ: String(r.occurrenceId) } });
        return;
      }
      if (r.type === 'timer') return void (s.settings.showTempted && router.push('/tempted')); // Wait 10 min is up
      if (r.type !== 'plan' || !r.notifId) return;
      await s.markNotif(r.notifId);
      // Buttons act on the day the notification was for (it may be answered after midnight).
      const isToday = r.date === s.today;
      if (r.action === 'done' && isToday) {
        const h = s.habits.find((x) => x.id === r.habitIds[0]);
        if (h && !s.done.get(h.id)?.has(s.today)) await s.toggleDone(h);
      } else if (r.action === 'roll' && isToday) {
        await s.rollToTomorrow();
      } else if (r.action === 'log' && r.logId != null && r.date) {
        const a = s.habits.find((x) => x.id === r.logId);
        if (a) await s.logActivity(a, { date: r.date });
      }
    };
    const stop = listenForResponses((r) => {
      apply(r);
    });
    const sub = AppState.addEventListener('change', (st) => st === 'active' && setForeground((n) => n + 1));
    return () => {
      stop();
      sub.remove();
    };
  }, []);

  // Ask for permission once there's something to remind about.
  const wants = habits.some(
    (h) => h.kind === 'item' || h.kind === 'activity' || (settings.showTempted && isCutBack(h)),
  );
  useEffect(() => {
    if (wants) requestPermission();
  }, [wants]);

  // Debounced re-plan.
  useEffect(() => {
    const id = setTimeout(() => {
      const s = storeRef.current;
      const plan = planNotifications({
        habits: s.habits,
        records: s.records,
        done: s.done,
        rolled: s.rolled,
        starredToday: s.starredToday,
        settings: s.settings.notifications,
        log: s.notifLog,
        now: new Date(),
      });
      syncNotifications(plan).then(async (scheduled) => {
        if (scheduled) await s.syncNotifLog(plan);
      });
    }, SYNC_DEBOUNCE_MS);
    return () => clearTimeout(id);
  }, [habits, records, starredToday, settings.notifications, today, foreground]);

  return null;
}
