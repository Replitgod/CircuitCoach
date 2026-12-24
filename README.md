# CircuitCoach

A voltage divider troubleshooting bench that runs in the browser. Each mission hands you a broken board. You put the red and black probes on points A, B and C, read the meter, decide which part is bad, replace it, and then measure the output to prove the repair worked. After the three missions, practice mode makes new broken boards for as long as you want to keep going.

The page opens on a 3D model of the circuit, pulled apart and floating in fog. Scrolling snaps it together and walks through the method in four readings, then drops you on the bench.

## Problem and theme alignment

This year's TSA Software Development theme asks for software that improves how people learn, teach, practice, or develop new skills.

Most students meet the voltage divider on a worksheet that gives them every value and asks them to calculate the output. On a real bench nobody tells you which part is bad. You have to decide where to put the probes, read the meter, notice that a number is wrong, and reason back to the cause. That's a skill, and worksheets don't practice it.

CircuitCoach practices it. Every board has one hidden fault, and the schematic only ever shows the specified values, so the meter is the only way to find it. A mission only counts when you've done what a technician does: named the bad part, replaced it, and measured the output again to prove the fix. Hints go from a nudge to the answer, and a review at the end explains why the repair worked, with the loop current and both voltage drops.

It's built for high school students in an intro electronics or physics class, and for anyone who's about to use a real multimeter for the first time.

## How it works

Every board is a battery feeding R1 and R2 in series:

- A is the battery's positive terminal. C is its negative terminal, defined as 0 V.
- B is the junction between R1 and R2, the divider's output.

$$V_B = V_A \times \frac{R_2}{R_1 + R_2}$$

The meter reads red minus black, like a real one. Swap the leads and the sign flips. A healthy board is 9 V, 100 Ω and 200 Ω, which puts B to C at 6.00 V.

| Mission | Battery | R1 | R2 | A to C | B to C | Faulty part |
|---|---|---|---|---|---|---|
| 1. Output Too High | 9 V | 100 Ω | 800 Ω | 9.00 V | 8.00 V | R2 |
| 2. Output Too Low | 9 V | 400 Ω | 200 Ω | 9.00 V | 3.00 V | R1 |
| 3. Weak Supply | 4.5 V | 100 Ω | 200 Ω | 4.50 V | 3.00 V | Battery |

A mission is finished only when all three are true: the right part was diagnosed, the board is back to spec, and B to C was measured after the last repair. The stage badge reads `Investigating`, `Diagnosis correct`, `Repair complete — verify output`, then `Mission complete`. Practice mode picks from 28 fault values, each chosen so the output lands at least 0.5 V away from 6.00 V and the fault always shows on the meter.

**Guide** (or the `?` key) slides in the six How to play steps. **Specs** (or `S`) slides in the circuit reference.

## System architecture

Plain HTML, CSS and JavaScript modules. No framework and no build step: the browser loads our files directly.

| File | Owner | What it does |
|---|---|---|
| `circuit.js` | Nikhil | The physics: node voltages, the meter reading, input checks, repairs, telemetry, practice faults |
| `scene-data.js` | Nikhil | The 3D story's numbers: chapter readings (from `circuit.js`), part positions, camera path |
| `missions.js` | Sid | The three missions, hints, and the rules for finishing one |
| `progress.js` | Sid | Saving finished missions and best hint counts in `localStorage` |
| `audio.js` | Sid | Optional sound, generated with the Web Audio API (no sound files) |
| `app.js` | Sid | The bench: runs the rules above and draws the results |
| `index.html`, `style.css` | Arjun | The page, the SVG schematic, the layout |
| `scene.js` | Arjun | The 3D world, drawn with Three.js |
| `story.js` | Arjun | The four scroll chapters and the HUD around the 3D world |

```
   circuit.js ◀── missions.js ◀── app.js ──▶ index.html (the bench)
       ▲                            │  └──▶ progress.js ──▶ localStorage
       │                            └── events: cc:probe, cc:reading, cc:verified ──▶ audio.js
   scene-data.js ◀── scene.js ◀── story.js
```

The rules we kept to:

- **Logic never touches the page.** `circuit.js`, `missions.js`, `progress.js` and `scene-data.js` have no DOM code, so the whole test suite runs them in Node without a browser.
- **Nothing gets edited in place.** Each rule in `missions.js` takes an attempt and returns a new one, and the mission data is frozen, so restarting always brings back the original fault.
- **Bad input gets a sentence, not a crash.** `circuit.js` checks every value before doing any math. The meter shows `Err` and something like "R2 has to be more than 0 Ω. It's set to -5 Ω.", never `NaN`.
- **The 3D intro is optional.** No WebGL: a flat vector board takes its place. GSAP missing: the chapters still step. Reduced motion: no floating parts or smooth scrolling. The bench depends on none of it.
- **Sound is listening, not wired in.** `app.js` announces events, and `audio.js` reacts if sound is on. With sound off, nothing changes.

`TSA_PORTFOLIO.md` has the full data flow, the design decisions and our bug log.

## Quick setup (works with Wi-Fi off)

Everything is in this folder: Three.js in `vendor/three/`, GSAP in `vendor/`, the fonts in `vendor/fonts/`. The page makes zero requests outside your own computer, and the browser test fails if it ever does.

The app has to be opened through a local web server, because browsers won't load JavaScript modules from a double-clicked file. If you do double-click `index.html`, a red notice explains this after a few seconds.

1. Open a terminal in the CircuitCoach folder.
2. Run `python -m http.server 8000`. On Windows, if that opens the Microsoft Store, use `py -m http.server 8000`. On some Macs it's `python3`.
3. Open http://localhost:8000 in Chrome, Edge, Firefox or Safari.

No Python? In VS Code, install the Live Server extension (while you have internet), right-click `index.html` and pick "Open with Live Server".

Two address options for checking things: `?nowebgl` shows the page as a computer without WebGL sees it, and `?debug` lets the browser test load boards with bad values.

## Testing

```
node tests/verify.mjs            # 109 logic tests, no install needed
node tests/verify.mjs --record   # same, plus Nikhil's expected vs actual table
npm install                      # once, with internet, for the browser test
npm run test:browser             # 187 checks in headless Chrome
```

Both exit with code 1 if anything fails. You need Node 18 or newer. The browser test uses the Chrome already on your computer (set `BROWSER_CHANNEL=msedge` for Edge), and `npm run test:browser -- --shots` saves screenshots in `tests/screenshots/`.

- **Logic tests** cover node voltages, reversed and same-point readings, input checks, repairs, frozen mission data, the three completion conditions, both directions of output verification, the mission review, hints, telemetry, saved progress (including blocked and corrupted storage), the 3D story data, the sound engine (against a fake audio system), and 2,000 seeded random faults.
- **The browser test** clicks through the 3D intro and its chapters, sound, the drawers, all three missions, practice mode, error messages, saved progress, keyboard-only use, layouts at 1440 px and 375 px, reduced motion, the page with GSAP blocked, the flat board without WebGL, and the "didn't start" notice. It fails on any console error or any request that leaves localhost.
- **`test-checklist.md`** is the manual pass, with Nikhil's verification record. **`testing-notes.md`** is where we write up sessions with real beginners.

## Current limitations

- Every board is the same two-resistor divider with exactly one bad part.
- The parts are ideal: no battery resistance, no resistor tolerance, and a meter that draws no current.
- Readings are steady-state DC only. No capacitors, AC, or a battery that drains.
- The meter only measures volts, so R1 too small and R2 too big give the same readings and can't be told apart without guessing. An ohmmeter mode is next on our list.

## Team

- **Karthik:** Captain of the team, planned out the project including the idea, assigned roles, and assisted in coding all parts
- **Nikhil:** circuit physics, input checks, telemetry, practice faults, the verification record, and the 3D story data.
- **Arjun:** the interface, the SVG schematic, the 3D world and scroll chapters, the drawers, accessibility and the responsive layout.
- **Sid:** missions, hints and the finishing rules, the bench logic in `app.js`, saved progress, sound, and all of the testing.

## Credits

Three.js (MIT license, `vendor/three/LICENSE-three.txt`), GSAP with ScrollTrigger and SplitText (free under GreenSock's standard license), and the fonts Bricolage Grotesque, Plus Jakarta Sans and JetBrains Mono (SIL Open Font License). Everything else, including the 3D board and the sounds, is made in code by us.
