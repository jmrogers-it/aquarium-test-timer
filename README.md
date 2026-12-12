# Test Kit Timers

One-tap timers for the **API Freshwater Master Test Kit**. Works on phones, tablets, laptops and desktops, and offline after the first visit.

**Open the app: https://jmrogers-it.github.io/aquarium-test-timer/**

| Timer | Length | When to start |
|---|---|---|
| Ammonia | 5:00 | After 8 drops of #1, 8 drops of #2 and a 5-second shake |
| Nitrite | 5:00 | After 5 drops and a 5-second shake |
| Nitrate | 5:00 | After the 1-minute tube shake |
| Mix 30 sec | 0:30 | Shaking Nitrate bottle #2 |
| Mix 1 min | 1:00 | Shaking the Nitrate test tube |

pH and High Range pH are read right away, so they have no timer.

## Using it
- **Tap** a timer to start it. Several can run at once, and each one runs on its own.
- To cancel a running timer, **press and hold** it until it says "Release to cancel" (about a second), then let go. A quick tap does nothing, so a stray tap can't wipe it out. Slide your finger off before letting go to keep it running.
- When a timer finishes, a soft chime repeats and a glowing banner appears at the top. Android phones also vibrate. The other timers stay visible, and you can keep using them.
  - Tap a finished timer's card to stop just that one.
  - Tap **Stop** on the banner to stop every finished timer. Timers that are still counting keep going.
- The screen stays on while the page is open. The line under the title shows whether that's working (green dot = on).
- Tap the 🔊 button at the top right once before you start, to check your volume.
- On iPhone, the app follows your text size, light/dark mode, Reduce Motion, Reduce Transparency and Increase Contrast settings. Starting, stopping and cancelling give a light haptic tick (iPhone: needs Settings → Sounds & Haptics → System Haptics on).

### Limits of a web page
- The alarm plays through the iPhone silent switch (iOS 16.4+), but no web page can get past volume at zero or Do Not Disturb.
- Keep the page open in front. If you switch apps or lock the phone, the browser may pause it. The timers still keep the right time and ring as soon as you come back.

## Add to your home screen
- **iPhone/iPad (Safari):** Share → Add to Home Screen
- **Android (Chrome):** ⋮ menu → Add to Home screen / Install app
- **Desktop (Chrome/Edge):** install icon in the address bar

## Changing timers
Edit the `TIMERS` list at the top of `app.js`. After changing any file, bump `CACHE` in `sw.js` (e.g. `v1` → `v2`) so installed copies pick up the update.

Add `?debug` to the URL to make every timer 3–6 seconds long for testing.

## Hosting on GitHub Pages
Repo → Settings → Pages → Source: *Deploy from a branch* → `main` / `(root)`. This copy is live at https://jmrogers-it.github.io/aquarium-test-timer/.

Run it locally with `python3 -m http.server` and open http://localhost:8000.
