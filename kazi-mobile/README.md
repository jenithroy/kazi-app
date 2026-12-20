# Kazi Mobile

The Kazi ERP on the phone: an Expo (React Native) app for Android and iOS. It reads and writes the same Supabase database as the website. Bundle id on both platforms: `com.kazimanufacturing.kazimobile`.

## Tech Stack

- Expo SDK 57 (`expo ~57`), React Native 0.86, React 19, TypeScript
- Expo Router (file-based routing), React Query, react-native-reanimated
- Supabase for data; mock data is used when no `.env` is present

## Prerequisites

- Node.js 20+ and npm 10+
- For running: Expo Go on a phone (most screens work), or a development or store build (push notifications and some native modules are not in Expo Go)
- A `.env` file in this folder (git-ignored). Ask the owner for the values:
  - `EXPO_PUBLIC_SUPABASE_URL`, `EXPO_PUBLIC_SUPABASE_ANON_KEY`: the database
  - `EXPO_PUBLIC_API_URL`: the Cloudflare Worker
  - `EXPO_PUBLIC_WORK_SITE_NAME`, `_LAT`, `_LNG`, `EXPO_PUBLIC_GEOFENCE_RADIUS_M`: the clock-in location

## Run the App

```bash
npm install
npm run start
```

Then press `a` (Android), `i` (iOS, macOS only) or `w` (web) in the terminal, or run `npm run android`, `npm run ios`, `npm run web`.

## Type Checking and Checks

```bash
npx tsc --noEmit          # must report no errors before a release
npm run lint
npm run check:work-rules  # compares the attendance rules with the website's workRules.js
npm run check:payroll-math
node --test scripts/requests/*.test.mjs  # quote and sample requests (Node 23.6+)
```

## Releasing to the Team

Two kinds of release reach people in different ways:

- **Update (over the air):** JavaScript, styles, images and text. Installed apps download it in the background and use it the next time they open the app. Nobody reinstalls.
- **New build:** anything native. That means a new or upgraded native package, a new permission, a change to a plugin in `app.json`, an Expo SDK upgrade, or a bumped `version` in `app.json`. These need a new Android APK or a new iOS build, which goes out through the store or TestFlight.

Over-the-air updates only reach builds with the same `runtimeVersion`. The app uses the `appVersion` policy, so the runtime is the `version` in `app.json` (currently `2.0.0`). Bump `version` whenever you ship a new build that changes native code.

### One-time setup (the owner)

```bash
npx eas-cli@latest login                      # the Expo account that owns the project
npx eas-cli@latest update:configure           # writes the update URL into app.json; commit that change
```

### Send a new build to the team (only when a new build is needed)

- **Android:** `npx eas-cli@latest build --platform android --profile preview` produces an APK with an install link. Send the link to the team. The `preview` profile is internal distribution, so it is not on the Play Store.
- **iOS:** `npx eas-cli@latest build --platform ios --profile production`, then `npx eas-cli@latest submit --platform ios --latest`. Testers get the build through TestFlight. Before submitting, fix `submit.production.ios.ascApiKeyPath` in `eas.json`: it points to a Windows path, so submitting from another computer will fail until that is changed.

### Publish an update (most changes)

```bash
npx eas-cli@latest update --branch production --environment production --message "What changed, in a sentence"
```

- Test on your own phone first, on a build with the same `runtimeVersion`.
- Installed apps check for the update when they open and download it then. They use it from the next open (the default, `fallbackToCacheTimeout: 0`).
- To take back a bad update, roll the branch back to the build that was shipped:
  `npx eas-cli@latest update:roll-back-to-embedded --branch production`
- Add a line to the Changelog page (More → Changelog) for each release, so people can see what changed.

### Getting feedback from the team

- Testers report problems in the app: **More → Bug report**.
- Use the Changelog page to say what changed in each update, so the feedback refers to the right version.

## Project Structure

- `src/app`: Expo Router routes and layouts
- `src/screens`: screen-level UI, by module
- `src/data`: per-module data (Supabase, React Query hooks, mock fallbacks, types)
- `src/components`: shared UI primitives and app components
- `src/theme`: design tokens and the theme provider
- `phone-build-2026-11-27/`: the saved development bundle of the 27 Nov build, and the changes made on top of it (see its `CHANGES.md`)

## Current Progress

This app is a port of the website. It is not yet at full parity: Meta Ads is missing and running payroll stays on the website. The team chat has been removed. The Chat tab offers the Leads inbox and a Kazi AI page that is not built yet.

The attendance rules the memo asks for start on **2026-11-04** (`NEW_RULES_FROM` in `src/data/attendance/work-rules.ts`, the same date as the website's `src/lib/workRules.js`). Everyone needs a build containing that rule.

What is done, what is not and in what order: [BUILD_PLAN.md](BUILD_PLAN.md).
