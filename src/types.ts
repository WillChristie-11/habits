/**
 * Every row of the habits table is one of:
 * - "item": something to do, repeating daily, on some days, or once (v19: habits and priorities)
 * - "activity": something you just log when it happens (Run, Sketching), in times or minutes
 * - "habit": since v19 only cut-back habits, which live on the Tempted? screen
 * - "anchor": no longer shown (kept in the database, unused)
 */
export type ItemKind = 'item' | 'activity' | 'habit' | 'anchor';

/** How an item repeats. "once" = a one-off task: shown until done, then only on the day it was done. */
export type Repeat = 'daily' | 'days' | 'once';

/** What an activity counts. */
export type ActivityUnit = 'times' | 'min';

/** An activity's colour (pill, dots). Colours per theme live in theme.ts. */
export const TINTS = ['sage', 'lavender', 'clay', 'slate', 'sand', 'teal'] as const;
export type TintName = (typeof TINTS)[number];

/** Kept from before v19: cut_back marks the Tempted? items; want / avoid are history. */
export type HabitKind = 'want' | 'avoid' | 'cut_back';

export type FrequencyType = 'daily' | 'weekly_count' | 'specific_days' | 'every_n_days';

export interface Frequency {
  type: FrequencyType;
  count?: number;
  /** weekdays, 0 = Sunday … 6 = Saturday (repeat = "days" reads these) */
  days?: number[];
  n?: number;
}

export type Meta = Record<string, unknown>;

export interface Habit {
  id: number;
  kind: ItemKind;
  name: string;
  /** Items: how it repeats (null on rows that aren't items). */
  repeat: Repeat | null;
  /** Items: something hard to start (was an avoid habit). */
  tough: boolean;
  /** Tough items: where you left off. */
  left_off: string | null;
  why: string | null;
  frequency: Frequency;
  order: number;
  habit_kind: HabitKind;
  /** Activities */
  unit: ActivityUnit | null;
  /** Cut-back: minutes after a log to ask "How do you feel now?" (default 45). */
  check_minutes: number;
  /** Cut-back: Tempted? needs Face ID; the name is hidden elsewhere. */
  locked: boolean;
  created_at: string; // ISO timestamp
  meta: Meta | null;
  // Columns kept from before v19 and no longer shown. They're carried through edits unchanged.
  minimum_version: string | null;
  messages: string[];
  session_minutes: number;
  ready_minutes: number;
  ladder: string[];
  ladder_index: number;
  pair_with: string | null;
  ask_note: boolean;
  target_min: number | null;
  target_max: number | null;
  plan_when: string | null;
  plan_action: string | null;
  obstacle: string | null;
  stack_after: number | null;
  scheduled_time: string | null;
  end_time: string | null;
  reminder: boolean;
  remind_before: number;
  paused_from: string | null;
  paused_until: string | null;
}

export type RecordStatus = 'done' | 'skipped' | 'missed' | 'paused';

export interface DayRecord {
  habit_id: number;
  date: string; // YYYY-MM-DD (local)
  status: RecordStatus;
  feeling: number | null;
  timestamp: string; // ISO
  meta: Meta | null;
}

/** One cut-back log ("it happened"), with the follow-up feeling and note if given. */
export interface Occurrence {
  id: number;
  habit_id: number;
  at: string; // ISO
  feeling: number | null;
  note: string | null;
}

export const FEELINGS = ['Drained', 'Meh', 'Okay', 'Good', 'Great'] as const;

export type HabitInput = Omit<Habit, 'id' | 'order' | 'created_at' | 'paused_from' | 'paused_until'>;
