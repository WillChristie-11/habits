// Thin wrapper over expo-notifications. Since the v19 redesign only Tempted? sends anything:
// the "How do you feel now?" follow-up after a cut-back log, and the Wait 10 min alert.
import { Platform } from 'react-native';
import * as Notifications from 'expo-notifications';

const TIMER_PREFIX = 'timer-';
const FOLLOW_PREFIX = 'follow-';
export const FEEL_CATEGORY = 'cutback-feel';
const ACTION_NOTE = 'note';
const FEEL_ACTION = /^feel-([1-5])$/;

const supported = Platform.OS === 'ios' || Platform.OS === 'android';

export interface TimerAlertOptions {
  /** 'background' = only shown when the app isn't open. */
  when?: 'always' | 'background';
}

export async function scheduleTimerEnd(
  key: string,
  at: Date,
  title: string,
  body: string,
  opts: TimerAlertOptions = {},
) {
  if (!supported || (await getPermission()) !== 'granted') return;
  await Notifications.scheduleNotificationAsync({
    identifier: `${TIMER_PREFIX}${key}`,
    content: {
      title,
      body,
      sound: true,
      data: { type: opts.when === 'background' ? 'timer-quiet' : 'timer', timerKey: key },
    },
    trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: at },
  });
}

export async function cancelTimerEnd(key: string) {
  if (!supported) return;
  await Notifications.cancelScheduledNotificationAsync(`${TIMER_PREFIX}${key}`).catch(() => {});
}

/** "How do you feel now?" N minutes after a cut-back log, with 1–5 buttons and a note field. */
export async function scheduleFollowUp(occurrenceId: number, at: Date, title: string) {
  if (!supported || (await getPermission()) !== 'granted') return;
  await Notifications.scheduleNotificationAsync({
    identifier: `${FOLLOW_PREFIX}${occurrenceId}`,
    content: {
      title,
      body: 'Long-press to answer 1–5, or add a short note.',
      sound: true,
      categoryIdentifier: FEEL_CATEGORY,
      data: { type: 'follow', occurrenceId },
    },
    trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: at },
  });
}

export async function cancelFollowUp(occurrenceId: number) {
  if (!supported) return;
  await Notifications.cancelScheduledNotificationAsync(`${FOLLOW_PREFIX}${occurrenceId}`).catch(() => {});
}

/**
 * Cancel everything the old planner scheduled (item reminders, morning reminder, evening nudge,
 * check-ins, nudges, Close the day, catch-up). Follow-ups and timer alerts stay.
 */
export async function cancelRetiredNotifications() {
  if (!supported) return;
  try {
    const pending = await Notifications.getAllScheduledNotificationsAsync();
    for (const n of pending) {
      if (!n.identifier.startsWith(TIMER_PREFIX) && !n.identifier.startsWith(FOLLOW_PREFIX))
        await Notifications.cancelScheduledNotificationAsync(n.identifier);
    }
  } catch (e) {
    console.warn('Could not clear old notifications', e);
  }
}

let initialised = false;

/** Call once at startup: foreground presentation and the follow-up's 1–5 buttons. */
export async function initNotifications() {
  if (!supported || initialised) return;
  initialised = true;
  Notifications.setNotificationHandler({
    handleNotification: async (n) => {
      const type = (n.request.content.data as { type?: string } | undefined)?.type;
      const show = type === 'timer' || type === 'follow';
      return { shouldShowBanner: show, shouldShowList: true, shouldPlaySound: show, shouldSetBadge: false };
    },
  });
  try {
    await Notifications.setNotificationCategoryAsync(FEEL_CATEGORY, [
      ...['Drained', 'Meh', 'Okay', 'Good', 'Great'].map((label, i) => ({
        identifier: `feel-${i + 1}`,
        buttonTitle: `${i + 1} · ${label}`,
        options: { opensAppToForeground: false },
      })),
      {
        identifier: ACTION_NOTE,
        buttonTitle: 'Add a note',
        textInput: { submitButtonTitle: 'Save', placeholder: 'A few words' },
        options: { opensAppToForeground: false },
      },
    ]);
  } catch (e) {
    console.warn('Could not register notification actions', e);
  }
}

export type PermissionState = 'granted' | 'denied' | 'undetermined' | 'unsupported';

export async function getPermission(): Promise<PermissionState> {
  if (!supported) return 'unsupported';
  const p = await Notifications.getPermissionsAsync();
  if (p.granted) return 'granted';
  return p.canAskAgain ? 'undetermined' : 'denied';
}

/** Ask only if iOS will still show the prompt. */
export async function requestPermission(): Promise<PermissionState> {
  if (!supported) return 'unsupported';
  const current = await getPermission();
  if (current !== 'undetermined') return current;
  const p = await Notifications.requestPermissionsAsync({
    ios: { allowAlert: true, allowSound: true, allowBadge: false },
  });
  return p.granted ? 'granted' : 'denied';
}

export interface Response {
  /** unique per tap, for de-duplication */
  key: string;
  action: 'feel' | 'note' | 'open';
  type: string | null;
  occurrenceId: number | null;
  feeling: number | null;
  text: string | null;
}

export function parseResponse(r: Notifications.NotificationResponse): Response {
  const data = (r.notification.request.content.data ?? {}) as { type?: string; occurrenceId?: number };
  const a = r.actionIdentifier;
  const feel = a.match(FEEL_ACTION);
  return {
    key: `${r.notification.request.identifier}|${r.notification.date}|${a}`,
    action: feel ? 'feel' : a === ACTION_NOTE ? 'note' : 'open',
    type: typeof data.type === 'string' ? data.type : null,
    occurrenceId: typeof data.occurrenceId === 'number' ? data.occurrenceId : null,
    feeling: feel ? Number(feel[1]) : null,
    text: typeof r.userText === 'string' && r.userText.trim() ? r.userText.trim() : null,
  };
}

/** Listen for taps / action buttons. Also replays the response that launched the app, if any. */
export function listenForResponses(handler: (r: Response) => void): () => void {
  if (!supported) return () => {};
  const sub = Notifications.addNotificationResponseReceivedListener((r) => handler(parseResponse(r)));
  const last = Notifications.getLastNotificationResponse();
  if (last) {
    handler(parseResponse(last));
    Notifications.clearLastNotificationResponse();
  }
  return () => sub.remove();
}
