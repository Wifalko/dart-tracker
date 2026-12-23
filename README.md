# Dart Tracker

An X01 darts scorer for iPad with matches, tournaments, leagues and statistics. It works offline, and player data stays on the device. The app interface is in Polish.

## Features

- **Match:** 301/501/701 or a custom start score, double/single/master out, optional double in. 1 to 8 players.
- **Format:** best of N or first to N legs.
- **Scoring:** enter the three-dart total, with checkout suggestions and unlimited undo. Enter 0 for a bust. Each score is read aloud in Polish, with a mute button.
- **Tournaments:** knockout, double elimination, groups + knockout, groups of four with a second chance, and leagues with playoffs. Separate format and start score for each round, random draw, custom templates.
- **Statistics:** three-dart and first-nine averages, checkout percentage, highest checkout, best leg, 60+/100+/140+/180 counts, head-to-head records and an average-over-time chart.

## Install on iPad

1. Open the GitHub Pages address in Safari.
2. Choose **Share → Add to Home Screen**.
3. Launch the app from its icon. Stay online for the first launch.

## Data and backups

Players and results are stored only on the device. Deleting the app deletes the history, so save a backup from time to time: **Gracze → Zapisz kopię** (Players → Save backup). To restore: **Gracze → Wczytaj kopię** (Players → Load backup), which replaces the current data.

## Development

Plain JavaScript with no dependencies and no build step. Tests need Node 22+, and the local server needs Python 3.

```bash
npm start   # http://localhost:8080
npm test
```

| File | Purpose |
|---|---|
| `js/engine.js` | X01 rules and checkout suggestions |
| `js/stats.js` | statistics |
| `js/tournament.js` | brackets, groups, tables |
| `js/db.js` | IndexedDB storage and backups |
| `js/app.js` | screens |
| `sw.js` | offline support |

After changing app files, `npm test` prints the new `VERSION` value to paste into `sw.js`. Without it, installed apps will not pick up the update.

To publish: **Settings → Pages → Deploy from a branch → `main` / `(root)`**.

## License

Code: [MIT](LICENSE). Anton and Barlow fonts: [SIL OFL](fonts/OFL.txt).
