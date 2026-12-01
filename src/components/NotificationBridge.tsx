import { useEffect, useRef } from 'react';
import { router } from 'expo-router';
import { useStore } from '../store';
import { isCutBack } from '../lib/cutback';
import {
  cancelRetiredNotifications,
  initNotifications,
  listenForResponses,
  requestPermission,
  type Response,
} from '../lib/notifications';

/**
 * Notifications since the redesign: only Tempted?'s follow-ups ("How do you feel now?", answered
 * 1–5 or with a note right from the notification) and its Wait 10 min alert. On start it also
 * clears anything the old planner left scheduled (reminders, nudges, check-ins).
 */
export function NotificationBridge() {
  const store = useStore();
  const storeRef = useRef(store);
  useEffect(() => {
    storeRef.current = store;
  });

  useEffect(() => {
    initNotifications();
    cancelRetiredNotifications();
    const handled = new Set<string>(storeRef.current.settings.handledResponses);
    const apply = async (r: Response) => {
      if (handled.has(r.key)) return;
      handled.add(r.key);
      const s = storeRef.current;
      await s.updateSettings({ handledResponses: [...handled].slice(-40) });
      if (r.type === 'follow' && r.occurrenceId != null) {
        if (r.action === 'feel') await s.rateOccurrence(r.occurrenceId, { feeling: r.feeling });
        else if (r.action === 'note') await s.rateOccurrence(r.occurrenceId, { note: r.text });
        else router.push({ pathname: '/tempted', params: { occ: String(r.occurrenceId) } });
        return;
      }
      if (r.type === 'timer') router.push('/tempted'); // Wait 10 min is up
    };
    return listenForResponses((r) => {
      apply(r);
    });
  }, []);

  // Follow-ups need permission; ask once there's something to follow up on.
  const hasCutBacks = store.habits.some(isCutBack);
  useEffect(() => {
    if (hasCutBacks) requestPermission();
  }, [hasCutBacks]);

  return null;
}
