// Thin wrapper over expo-notifications. What to send is decided in lib/notify.ts (the planner);
// this schedules it, registers the buttons, and reads taps back. Tempted? also schedules its
// follow-ups and the Wait 10 min alert here; re-planning leaves those alone.
import { Platform } from 'react-native';
import * as Notifications from 'expo-notifications';
import type { NotifType, PlannedNotif } from './notify';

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

/** Catch-up categories already registered, by id → their buttons (so they're set once). */
const registered = new Map<string, string>();

async function ensureCategory(n: PlannedNotif) {
  if (!n.category || !n.buttons?.length || n.category === 'tough' || n.category === 'evening') return;
  const sig = n.buttons.map((b) => `${b.id}:${b.title}`).join('|');
  if (registered.get(n.category) === sig) return;
  try {
    await Notifications.setNotificationCategoryAsync(
      n.category,
      n.buttons.map((b) => ({ identifier: b.id, buttonTitle: b.title, options: { opensAppToForeground: false } })),
    );
    registered.set(n.category, sig);
  } catch (e) {
    console.warn('Could not register buttons', e);
  }
}

// Syncs run one at a time so overlapping calls can't interleave cancel / schedule.
let chain: Promise<void> = Promise.resolve();

/**
 * Replace everything scheduled with `plan`. Follow-ups and timer alerts stay. (This also clears
 * whatever the app scheduled before the redesign.) Resolves true if it was scheduled (permission
 * granted), so only what iOS will actually deliver goes in the log.
 */
export function syncNotifications(plan: PlannedNotif[]): Promise<boolean> {
  if (!supported) return Promise.resolve(false);
  const run = chain
    .then(async () => {
      if ((await getPermission()) !== 'granted') return false;
      const pending = await Notifications.getAllScheduledNotificationsAsync();
      for (const n of pending)
        if (!n.identifier.startsWith(TIMER_PREFIX) && !n.identifier.startsWith(FOLLOW_PREFIX))
          await Notifications.cancelScheduledNotificationAsync(n.identifier);
      for (const n of plan) {
        await ensureCategory(n);
        await Notifications.scheduleNotificationAsync({
          identifier: n.id,
          content: {
            title: n.title,
            body: n.body,
            sound: true,
            data: { type: 'plan', notifId: n.id, ntype: n.type, date: n.date, habitIds: n.habitIds },
            ...(n.category ? { categoryIdentifier: n.category } : {}),
          },
          trigger: { type: Notifications.SchedulableTriggerInputTypes.DATE, date: n.at },
        });
      }
      return true;
    })
    .catch((e) => {
      console.warn('Notification sync failed', e);
      return false;
    });
  chain = run.then(() => {});
  return run;
}

let initialised = false;

/** Call once at startup: foreground presentation and the follow-up's 1–5 buttons. */
export async function initNotifications() {
  if (!supported || initialised) return;
  initialised = true;
  Notifications.setNotificationHandler({
    handleNotification: async (n) => {
      const type = (n.request.content.data as { type?: string } | undefined)?.type;
      const show = type === 'timer' || type === 'follow' || type === 'plan';
      return { shouldShowBanner: show, shouldShowList: true, shouldPlaySound: show, shouldSetBadge: false };
    },
  });
  try {
    // Answered without opening the app.
    await Notifications.setNotificationCategoryAsync('tough', [
      { identifier: 'done', buttonTitle: 'Done', options: { opensAppToForeground: false } },
    ]);
    await Notifications.setNotificationCategoryAsync('evening', [
      { identifier: 'roll', buttonTitle: 'Roll to tomorrow', options: { opensAppToForeground: false } },
    ]);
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
  /** feel / note: cut-back follow-up; done / roll / log: planned notifications' buttons */
  action: 'feel' | 'note' | 'done' | 'roll' | 'log' | 'open';
  /** 'plan' (lib/notify), 'follow', 'timer' */
  type: string | null;
  occurrenceId: number | null;
  feeling: number | null;
  text: string | null;
  /** planned notifications */
  notifId: string | null;
  ntype: NotifType | null;
  date: string | null;
  habitIds: number[];
  /** catch-up: which activity to log */
  logId: number | null;
}

export function parseResponse(r: Notifications.NotificationResponse): Response {
  const data = (r.notification.request.content.data ?? {}) as {
    type?: string;
    occurrenceId?: number;
    notifId?: string;
    ntype?: NotifType;
    date?: string;
    habitIds?: unknown;
  };
  const a = r.actionIdentifier;
  const feel = a.match(FEEL_ACTION);
  const log = a.match(/^log-(\d+)$/);
  return {
    key: `${r.notification.request.identifier}|${r.notification.date}|${a}`,
    action: feel
      ? 'feel'
      : a === ACTION_NOTE
        ? 'note'
        : a === 'done'
          ? 'done'
          : a === 'roll'
            ? 'roll'
            : log
              ? 'log'
              : 'open',
    type: typeof data.type === 'string' ? data.type : null,
    occurrenceId: typeof data.occurrenceId === 'number' ? data.occurrenceId : null,
    feeling: feel ? Number(feel[1]) : null,
    text: typeof r.userText === 'string' && r.userText.trim() ? r.userText.trim() : null,
    notifId: typeof data.notifId === 'string' ? data.notifId : null,
    ntype: typeof data.ntype === 'string' ? data.ntype : null,
    date: typeof data.date === 'string' ? data.date : null,
    habitIds: Array.isArray(data.habitIds) ? data.habitIds.filter((x): x is number => typeof x === 'number') : [],
    logId: log ? Number(log[1]) : null,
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
