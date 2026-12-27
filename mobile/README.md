# MealTracker for Android

A standalone app: its screens are inside the APK, and it does not use the website. It talks to a small JSON service
(`../api`) that runs as a Neon Function beside the database, so users, meals and recipes are the same as on the website.

## Build a new version (Node 24, JDK 21, Android SDK 37)

1. Raise `version` in `package.json`. Android only installs an update with a higher version.
2. `npm install && npm run sync`
3. `cd android && MEALTRACKER_KEYSTORE=/path/to/keystore.properties ./gradlew assembleRelease`
4. The APK is `android/app/build/outputs/apk/release/app-release.apk`.

The signing key is not in this repository. Without the same key, phones refuse the update.

- `src/i18n/he.json`, `en.json`: every text. A Hebrew text can have `m` / `f` / `n` forms. The build stops if a text is missing in one language.
- The look, fonts, icons and sample recipes come from the website's `public/` and `sample-recipes.js` at build time.

## The service (`../api`)

- `rules.js` holds the meal rules. They match the website's `server.js`; change both together.
- Tests: `TEST_DATABASE_URL=postgres://... npm test` (this wipes that database, so use an empty one).
- Try locally: `DATABASE_URL=... npm run local`, then build the app with `API_URL=http://localhost:4000 npm run build`.
- Release: `npm run build`, commit and push `dist/index.mjs`, then deploy to the function `app` of the MealTracker Neon project:
  either `neon functions deploy app --src api/neon.js`, or the ZIP printed by `make-loader.sh`. That ZIP holds a small loader
  that gets `dist/index.mjs` from this repository at one fixed commit and checks its SHA-256, so keep that commit reachable.
