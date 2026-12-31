# Call the score

A 3D tennis scoring game for junior players. Points play themselves from the player's first-person view; after each point the player calls the score, says whether a game was decided, and picks where to stand next (singles and doubles). Rules default to the USTA Atlanta 12U regular season.

Play it: https://radneurodad.github.io/call-the-score/

## Put it on an Android phone, full screen

1. Open the link above in Chrome.
2. Tap ⋮ (top right), then **Add to Home screen** (or **Install app**), then **Install**.
3. Open it from the new home-screen icon. It runs full screen, held sideways, and works offline after the first visit.

## Files

- `index.html` – page and layout
- `js/phys.js` – ball physics and point simulation
- `js/score.js` – scoring rules and questions
- `js/world.js` – 3D court, players, cameras (three.js r128, bundled as `js/three.min.js`, MIT licence)
- `js/audio.js` – synthesized sound
- `js/app.js` – game flow and settings
- `manifest.webmanifest`, `sw.js`, `icons/` – install and offline support
