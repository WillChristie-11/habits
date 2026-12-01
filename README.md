# Habits

A personal, local-only habit tracker for iPhone (Expo / React Native, Expo SDK 58).

## Run it on your iPhone (Expo Go)

1. Install **Expo Go** from the App Store (it must support SDK 58).
2. On your computer (Node 20+), in this folder:

   ```bash
   npm install
   npx expo start
   ```

3. Scan the QR code with the iPhone Camera app. Phone and computer need to be on the
   same Wi‑Fi; if they can't see each other, use `npx expo start --tunnel`.

## Develop

```bash
npm test          # scheduling / progress logic tests
npm run typecheck
npx expo lint
```

## Layout

- `src/app/` – Expo Router routes: `index` = Today (one screen, no tabs); `edit`, `weeks`, `settings`,
  `reminders` and `tempted` = modals
- `src/types.ts` – the item / activity / cut-back model (old columns kept, unused)
- `src/db/schema.ts` – SQLite schema and upgrades, versioned with `PRAGMA user_version`
  (v19 = the redesign; `src/db/migrate.ts` moves habits and priorities to items; v20 = stars, one row
  per item per day; v21 = notif_log)
- `src/db/db.ts` – the only code that touches SQLite
- `src/lib/items.ts` – what shows on Today (starred tiles, the list, Done) and in Weeks
- `src/lib/notify.ts` – the notification planner (max 5 a day, wording, every-other-day learning);
  `src/components/NotificationBridge.tsx` schedules its plan and applies the buttons
- `src/theme.ts` – every colour and the Instrument Sans faces (light / dark follow the phone);
  use `Text` / `TextInput` from `src/components/Text` so the font applies
- `src/store.tsx` – app state (React context over SQLite)
- `src/screens`, `src/components` – UI

The `pre-redesign` tag marks the last commit before the redesign.
