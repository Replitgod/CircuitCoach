# CircuitCoach: TSA Software Development Portfolio

Team: Nikhil, Arjun and Sid
Chapter [chapter number], [school name]

> Before exporting: fill in the bracketed fields, the dates in section 3, and the screenshots in the appendix. Delete this note.

## 1. Problem statement and educational value

### The problem

Most intro electronics students meet the voltage divider on a worksheet. They get R1, R2 and a supply voltage, plug them into V_out = V_in × R2 / (R1 + R2), and write down a number. The worksheet tells them every value up front, so they never have to find anything out.

Real troubleshooting works the other way round. On a bench, nobody tells you that R2 drifted to 800 Ω. You see an output that's wrong, you pick two points, you read a voltage, and you decide where to probe next. Students who have only done worksheets tend to stall the first time they hold a multimeter, because the skill they practiced (computing from known values) isn't the skill the bench needs (working backward from readings).

Lab time doesn't fix this on its own either. A school lab might have one meter per pair of students and a single class period. Parts get broken on purpose once and then fixed, so each student sees one fault, maybe two.

### What CircuitCoach does

CircuitCoach puts a broken voltage divider on screen and hides the real part values. The schematic only shows what each part is supposed to be (9 V, 100 Ω, 200 Ω), just like a printed schematic in a lab. To find the fault, the student has to:

1. Choose where the red and black leads go (points A, B and C)
2. Read the meter, which shows red minus black, the same as a real DMM
3. Decide which part could explain that reading, and submit that diagnosis
4. Replace the part
5. Measure the output again to prove the repair worked

A mission only counts once all three are true: the diagnosis was right, the circuit is back to spec, and the output was measured after the last repair. Swapping parts until something works doesn't finish anything on its own.

Reversing the leads gives a negative number, and both leads on one point read 0.00 V. These are the readings that confuse students the first time on a real meter, so we wanted them to see them here first.

After the three guided missions, practice mode builds new broken boards at random, so a student can keep going until the method sticks. When a mission is finished, a review shows the fault, the repair, the readings taken before and after, how many hints were used, and why the repair worked. It also shows the loop current and the drop across each resistor, so the student can check that the 3 V and 6 V they measured add up to the 9 V supply.

The page opens with a short scrolling walkthrough of the same method on a 3D model of the board, then hands the student to the bench.

### Who it's for

High school students in an intro electronics or physics class, and teachers who want a warm-up before a real lab. It runs in any modern browser with no install, which matters on school Chromebooks.

## 2. System architecture and data flow

### Files

```
CircuitCoach/
├── index.html          3D opening world, HUD, chapters, bench, SVG schematic, drawers
├── style.css           layout and visual design
├── scene.js            the WebGL world: fog, terrain, the 15-part board, callouts, orbit
├── scene-data.js       chapter readings, part positions, camera path (no Three.js, no DOM)
├── story.js            chapters, scroll progress, HUD, line reveals
├── audio.js            optional sound, made with Web Audio (no sound files)
├── app.js              bench UI: renders the attempt, handles clicks
├── circuit.js          physics, repairs, telemetry, random faults
├── missions.js         missions, hints, the rules for finishing one
├── progress.js         saved progress: completions and best hint counts
├── vendor/             GSAP, ScrollTrigger and SplitText, stored locally
├── vendor/three/       Three.js r186 and the few add-ons we use (MIT)
├── vendor/fonts/       the three fonts, stored locally (SIL OFL)
├── tests/verify.mjs    109 logic tests (Node, no dependencies)
├── tests/browser.cjs   187 checks in a real headless Chrome
├── testing-notes.md    beginner trial plan, results table, fix list
├── test-checklist.md   manual pass + Nikhil's verification record
└── package.json        npm test / npm run test:browser
```

There's no framework and no build step. Our JS files are ES modules loaded straight by the browser. An import map in `index.html` points `three` at `vendor/three/`, so `scene.js` imports Three.js by name and the browser fetches it from our own folder. Everything in `vendor/` is only used by the opening world, and it's stored in the repo so a demo works without internet.

### How the modules talk

```
   missions.js                          circuit.js
   ┌──────────────────────────────┐ uses ┌────────────────────────────────┐
   │ missions[3], getHint         │─────▶│ getNodeVoltages(circuit)       │
   │ startAttempt(mission)        │      │ measureVoltage(c, red, black)  │
   │ submitDiagnosis(a, part)     │      │ repairComponent(c, part)       │
   │ applyRepair(a, part)         │      │ isCircuitHealthy(c)            │
   │ recordReading(a, red, black) │      │ getTelemetry(c)                │
   │ completionStatus(a)          │      │ generateRandomFault(rng)       │
   │ buildMissionReview(m, a)     │      └───────────────┬────────────────┘
   └──────────────┬───────────────┘                      │
                  │ every function returns a new attempt │ pure functions
                  ▼                                      ▼
              ┌───────────────────────────────────────────────┐
              │ app.js                                        │
              │ holds one `attempt`, passes it through the    │
              │ rules above, and draws whatever comes back    │
              └──────┬─────────────────────────────▲──────────┘
         renders DOM │                             │ clicks, keys
                     ▼                             │
              ┌───────────────────────────────────────────────┐
              │ index.html + style.css                        │
              │ schematic, meter, diagnosis, repair, review   │
              └───────────────────────────────────────────────┘
                     │
                     ▼
   progress.js ──▶ localStorage  { version: 1, completedMissionIds, bestHintsByMission }
```

The arrows only go one way. `missions.js` uses `circuit.js` for the physics, and neither of them imports anything from the UI or touches the page, so the test suite loads both in Node with no browser. `app.js` is the only bench file that knows the DOM exists.

### The opening world

```
   circuit.js ──▶ scene-data.js ──▶ scene.js (Three.js)      app.js
   measureVoltage   CHAPTERS          builds the board,          │ cc:probe
                    partPose          draws each frame           │ cc:reading
                    cameraAt               ▲                     │ cc:verified
                                           │ setProgress(p)      ▼
                                           │ setStep(n, side) audio.js
                    story.js ──────────────┘                  (off until
                    scroll position, chapters, HUD,            you turn it on)
                    line reveals
```

The chapter readings come from the same physics as the bench. `scene-data.js` runs Mission 1 through `measureVoltage` to get 9.00, 8.00, -8.00 and, after the R2 swap, 6.00 V, so the story can't disagree with the meter. It also says where each part floats before assembly and where it lands, and both ends of the camera path. It has no Three.js and no DOM in it, so it's tested in Node like `circuit.js`.

`story.js` watches the scroll. It works out which chapter is in the middle of the screen and how far through the section you are (0 to 1), and hands both to `scene.js`, which eases toward them every frame. `scene.js` only knows how to draw; it doesn't read the page.

`audio.js` never talks to the bench directly. `app.js` sends three small events (a probe moved, the meter read, the output was verified), and the sound engine listens for them. With sound off, nothing is listening, and the bench works exactly the same.

Each layer fails on its own. If WebGL isn't there, `scene.js` returns nothing and `story.js` shows the flat vector board instead. If GSAP doesn't load, the chapters still change the board and the readout as you scroll. The bench depends on none of it. The browser test checks all three cases on purpose.

### The circuit model

A board is three numbers: `{ batteryVoltage, r1, r2 }`. Every function in `circuit.js` takes that object and returns a new value without changing it. For example, `repairComponent` returns a new object rather than editing the old one, which makes "reset to the original fault" a one-line copy.

```
V_A = batteryVoltage
V_B = batteryVoltage × r2 / (r1 + r2)
V_C = 0
reading = V_red − V_black, rounded to 0.01 V
```

Rounding happens once, inside `measureVoltage`, because that's the meter's resolution. It also turns `-0` into `0`, since JavaScript would otherwise display `-0.00` for B to B.

### What happens on a click

Measuring (click node B with the red lead active):

```
click B → clickPoint("B") → moveLead("red", "B")
        → probe slides onto B, red pill updates
        → measure() → measureVoltage(circuit, "B", "C") → 8.00
        → display, status light, measurement log, screen reader text
```

Diagnosing, repairing and verifying:

```
Submit diagnosis "r2" → submitDiagnosis(attempt, "r2")
                      → "Correct diagnosis. Replace the component, then verify the output."
                      → condition 1 ticks

Swap R2               → applyRepair(attempt, "r2")
                      → repairComponent(...) returns a new circuit object
                      → timeline: "R2 replaced with its specified 200 Ω component."
                      → condition 2 ticks, condition 3 resets
                      → "Circuit repaired. Measure the output to verify your repair."

Measure B → C         → recordReading(attempt, "B", "C")
  (or C → B)          → checkOutputVerification → +6.00 V (or -6.00 V, leads reversed)
                      → condition 3 ticks
                      → all three true → mission complete
                      → buildMissionReview → the five-item review + telemetry
                      → save progress to localStorage
```

### Finishing a mission

Sid's rules live in `missions.js` as plain functions. Each one takes the current attempt and returns a new one, so the whole history of a try is just a chain of function calls, and the tests can replay any order of events without a browser.

The three conditions are tracked separately: `diagnosisSubmitted` (a correct diagnosis), `isCircuitHealthy(circuit)`, and `outputVerifiedAfterRepair`. Any swap, even of a part that was already fine, resets the third one, because the board you measured is no longer the board on the bench. Measuring B to C counts in either direction. Red on B and black on C gives +6.00 V. Reversed leads give -6.00 V, and the app explains that the sign only shows which lead is on the higher point.

### Practice fault generator

`generateRandomFault(rng)` works in four steps:

1. Pick one of six fault types: battery low, battery high, R1 high, R1 low, R2 high, R2 low.
2. Pick a value for it from that type's list, for example R2 at 300, 330, 470, 680 or 1000 Ω.
3. Build the broken circuit and run it through `measureVoltage` to get the readings this board will give.
4. Write three hints and an explanation from those readings, so the numbers in the text always match what the student sees on the meter.

The result has the same shape as a hand-written mission, so the rest of the app doesn't care which kind it's running.

The value lists hold 28 boards in total. We used a fixed table instead of random decimals on purpose. Each value is a real standard resistor or battery value, and each one moves B to C at least 0.5 V away from 6.00 V. A random value like 205 Ω would only move the output by 0.05 V, which is a fault you can't fairly expect a student to find. The test suite checks every entry in the table against that 0.5 V rule.

`rng` defaults to `Math.random`, but the tests pass in a seeded generator so a failing case can be replayed exactly.

## 3. Plan of work and role ownership

### Who owned what

**Nikhil: circuit physics and telemetry** (`circuit.js`)

- Node voltage model and the red-minus-black measurement, including reversed leads and the `-0.00` fix
- `repairComponent` and `isCircuitHealthy`
- `getTelemetry`: loop current and resistor drops, and the check that they add up to the supply
- `generateRandomFault` and the fault table, including the 0.5 V rule, with hints built from each board's real readings
- The expected vs actual verification record: twelve readings across the healthy board and all three missions, each checked forward and reversed
- `scene-data.js`: the four chapter readings computed from the circuit, where every part sits pulled apart and assembled, the staggered assembly, the camera path, and the resistor color code

**Arjun: interface and schematic** (`index.html`, `style.css`)

- The two-column layout and the visual design (three versions, see section 4)
- The opening 3D world in `scene.js`: fog and terrain, the board built from 15 parts, the warm core light and bloom, callout lines tracked to the parts, drag to orbit, and adaptive quality
- `story.js`: the four scroll chapters, the four-corner HUD, masked headline reveals, and the fallbacks for no WebGL, no libraries and reduced motion
- The Guide and Specs slide-over drawers with their keyboard shortcuts
- The numbered mission selector, the diagnosis control, and the measurement timeline with repair events
- The SVG schematic: IEEE resistor and battery symbols, measurement points, sliding probes, current flow and ΔV tags
- Click-to-probe and click-to-inspect on the schematic, with keyboard support
- Responsive layout down to 375 px, focus rings, reduced-motion support, contrast checks

**Sid: missions, hints and testing** (`missions.js`, `app.js`, `tests/`, `test-checklist.md`)

- The three missions, their descriptions and explanations
- Three-step hints that go from a nudge to the answer, and the hint clamping
- The three-condition completion rules, diagnosis feedback, two-way output verification, and the five-item mission review
- `app.js`: app state, practice mode and streak, saved progress
- `progress.js`: the versioned save format, best hint counts, and the fallbacks for blocked or corrupted storage
- `audio.js`: the optional sound (a quiet drone, probe clicks, meter blips and the 6.00 V chime), all synthesized, with tests that run against a fake audio system
- `tests/verify.mjs` (109 tests), `tests/browser.cjs` (187 checks), the checklist, and the beginner trial plan in `testing-notes.md`

### Timeline

| Phase | What got done | Owner | Dates |
|---|---|---|---|
| 1. Plan | Picked the voltage divider, agreed on the three faults and the 6.00 V target | All | [dates] |
| 2. Core model | Node voltages, measurement, repairs | Nikhil | [dates] |
| 3. First UI | Dark-theme workbench, three missions playable end to end | Arjun, Sid | [dates] |
| 4. Assignment spec | Switched to A/B/C points, red and black leads, the Measure button, the log | All | [dates] |
| 5. Redesign | Light lab-sheet look, then the final warm paper layout | Arjun | [dates] |
| 6. Depth | Practice mode, telemetry, saved progress | Nikhil, Sid | [dates] |
| 7. Interaction | Click to probe, inspector, current flow | Arjun | [dates] |
| 8. Testing | Automated suite, full browser pass, bug fixes | Sid | [dates] |
| 8b. Finishing rules | Diagnosis step, three conditions, mission review, timeline | Sid, Arjun | [dates] |
| 8c. Story page | Pinned hero, 3D model, scroll walkthrough | Arjun | [dates] |
| 8d. 3D world | WebGL world, four chapters, HUD, sound, Guide and Specs drawers | Arjun, Nikhil, Sid | [dates] |
| 9. Docs | README, checklist, this portfolio | All | [dates] |

We met [how often] and tracked work in [where you tracked it: a shared doc, GitHub issues, etc.].

## 4. Engineering iterations and bug log

These are real problems we hit, in roughly the order we hit them.

**The page loaded blank.** `app.js` imported `./missions.js`, but the file was saved as `mission.js`. With ES modules, one bad import stops the whole module graph, so nothing ran and there was no visible error on the page. We renamed the file. Since then, the first thing on our checklist is "no errors in the console".

**Students could solve it without measuring.** Our first board drew real color bands on the resistors and printed their actual values, so mission 1 showed "800 Ω" right on the screen. That skipped the whole point. Now the schematic only ever shows spec values (9 V, 100 Ω, 200 Ω), and the inspector does the same. A drifted resistor looks exactly like a good one, which is also true on a real board.

**"Fixed!" for the wrong part.** In all three missions, two of the three possible swaps replace a part with one of the same value. After a board was fixed, clicking a wrong part still showed "Fixed!", because the board was still healthy. First, a swap that changes nothing now says so: "R1 was already the specified 100 Ω, so swapping it didn't do anything." The bigger fix came later (next entry).

**A repair finished the mission by itself.** For a while, the moment the board became healthy, the mission was marked done. That let a student click through Battery, R1 and R2 until one worked, without measuring or thinking. Now a mission needs a correct diagnosis, a healthy circuit, and a fresh output reading taken after the last repair. A swap after the fact resets that last condition. The tests cover every order these can happen in, including "repair first, diagnose last".

**Reversed leads and -0.00.** The assignment asks for red minus black, so C to B has to read -8.00 V. That part was easy. The surprise was B to B: 6.000000000000001 minus itself, rounded, came out as `-0` in JavaScript, and the meter showed "-0.00". `measureVoltage` now normalizes `-0` to `0`, and a test checks every same-point pair on every board.

**Stale readings.** If you moved a lead and didn't press Measure, the old number stayed on the display next to the new lead position. That's the kind of thing that teaches a wrong lesson. Moving a lead with the pills now clears the display to `--.--`. Later, when we made the schematic clickable, a click on a node measures right away, since the student clearly wants a reading there.

**Probe covering the label.** The red probe leans up and to the right, and on point A it sat right on top of the "A" label. We moved every point label below its pad. The probes only point upward, so they can't cover a label now.

**Lost keyboard focus.** When a keyboard user fixed the board, the button they had just pressed got disabled, and focus fell back to the top of the page. Now focus moves to something useful: the Replace button after a correct diagnosis, or the mission review once the mission is done.

**Hover that only worked in some browsers.** Our first hover effect on the points changed the SVG `r` attribute from CSS, which isn't supported everywhere. We switched to `transform: scale()`, which works in every modern browser.

**Random faults you couldn't see.** The obvious way to build practice mode was random resistor values in a range, but some of those barely move the output. R2 at 210 Ω gives 6.10 V, which is easy to dismiss as noise. That's why we went with the fixed table and the 0.5 V rule described in section 2, plus a test that checks every value.

**Two faults that look the same.** R1 getting smaller and R2 getting bigger both push B up, and with only A, B and C to probe, the readings can't tell them apart. We didn't hide this. Hint 2 for those boards says "Either R1 got smaller or R2 got bigger," and a wrong swap just says "No change." We think that's an honest picture of real troubleshooting, where you'd pull the part and check it with an ohmmeter.

**Visual design, three times.** The first version was a dark theme with an orange multimeter, a sticky note and a lot of decoration. It looked busy, and the numbers that matter didn't stand out. The second was a light lab-sheet look with a taped-down drawing, which was better but still had extras that didn't help anyone learn. The final version keeps one warm paper background, white cards, one teal accent for actions, and red and black only for the probes. Every color now means something.

**The demo needed Wi-Fi.** Our fonts came from Google Fonts, so a venue with no internet would have shown the bench in fallback fonts. We moved all three into `vendor/fonts/`, and the browser test now fails if any request leaves localhost.

**A story page that could break the tool.** When we added the scrolling intro, we didn't want the bench to depend on it. The animation libraries load from local files, the motion code is a separate module, and nothing is hidden in CSS waiting for JavaScript to reveal it. With reduced motion on, or with the libraries missing, the story still changes step as you scroll. Our browser test blocks the libraries on purpose to make sure. When the intro became a WebGL scene, we added a third case: with no WebGL, the old vector board comes back, and the test loads the page with `?nowebgl` to check it.

**A one-second freeze after the intro.** The first version of the 3D world built a studio reflection map for the metal parts. On our Windows laptops the page froze for 1.4 seconds right after it loaded. We timed each step: building the reflection map took about 830 ms and the first frame about 520 ms, and almost all of it was the graphics driver compiling shaders. (The same work took 9 ms the second time.) We made three changes. The metals now use matcaps, a small painted sphere drawn on a canvas, which look close to the same without the reflection map. The scene's shaders compile in the background where the browser supports it. The build also waits for a quiet moment after the page first paints. The longest freeze dropped from 1383 ms to about 150 ms.

**The bench was hiding under the 3D world.** The 3D stage sticks to the top of the screen while the chapters scroll over it. Our first try used a negative bottom margin, and in a screenshot of the bench the 3D board was still showing through behind the mission cards. A sticky element with a negative margin is allowed to hang past the end of its section. We moved the negative margin to the spacer after the stage instead, and the browser test now checks that the stage is fully out of view once the bench is up.

**A board too wide for a phone.** On a 390 px screen the finished board ran off both sides, and point B was cut off. We added one rule to the camera: it never comes closer than the distance where the whole board fits across. Desktop screens never hit that limit, so only phones are affected.

**Cutting what we couldn't defend.** Before State we went through the code asking one question about every feature: could each of us explain it to a judge, and does it help someone learn? Six things failed. A 00 to 100 loading counter that didn't track any real loading. A smooth-scrolling library. A cursor badge and buttons that leaned toward the mouse. A film grain overlay. A hook for loading someone else's 3D model, which was the only code in the project that needed internet. And code to convert saves from a format no real user ever had. We removed all six, about 430 lines of our code and four library files, and replaced the smooth scrolling with ten lines that use the browser's own `scrollIntoView`. Every test still passed, and the page has nothing left that needs Wi-Fi.

**A test that passed by accident.** One reduced-motion check compared the frame count before and after a pause to prove the 3D scene stops drawing when nothing changes. It passed, but the output said "frames held at undefined": the count was only written every 10 frames, and the scene had stopped before 10. Comparing nothing to nothing proved nothing. The scene now writes its exact count when it goes idle, and the test checks for a real number (3 frames, then nothing).

## 5. Semifinal live demo script and judge Q&A

### 60-second demo

Before the demo: click "Clear saved progress" in the footer, then reload so the page starts at the top.

| Time | Say | Do |
|---|---|---|
| 0:00 | "Students learn voltage dividers from worksheets that give them every value. On a real bench you have to find the fault yourself." | The 3D board is floating apart. Drag it once so it orbits. |
| 0:06 | "Here's the method in four readings." | Scroll through the four chapters. The board assembles, the probes land, and the readout goes 9, 8, -8, 6. |
| 0:12 | "Now the real thing. B to C should read 6 volts." | Click "Try it yourself". On Mission 1, click node B. Reads 8.00. |
| 0:18 | "Too high. Is it the battery?" | Click A. Reads 9.00. "Battery's fine, so it's the divider." |
| 0:24 | "R2 is too big. I have to diagnose it before I fix it." | Pick R2, Submit diagnosis. "Correct diagnosis." |
| 0:30 | "Swap it. The app still won't count it until I prove it." | Click R2 on the schematic, Swap this component. Point at the checklist. |
| 0:37 | "I'll measure with the leads reversed on purpose." | Red C, black B, Measure. Reads -6.00. Mission complete. |
| 0:44 | "Minus 6, still 6 volts across the output. And here's the review." | Point at fault, repair, readings, hints, explanation, and the 30 mA telemetry. |
| 0:52 | "Practice mode builds new faults from 28 boards. 109 logic tests and a 187-step browser test back all of this up, and it runs with the Wi-Fi off. Happy to take questions." | Click Practice fault. |

If time is short, skip the chapters and click Enter Workbench in the bottom-right corner.

### Likely judge questions

**How do you know the physics is right?**
`tests/verify.mjs` checks every node voltage for the healthy board and all three missions against hand calculations, and checks that every reversed pair is the exact negative of the forward pair. It also checks that the two resistor drops always add up to the supply (Kirchhoff's voltage law), and that the telemetry drops match what the meter reads. It runs 2,000 seeded random faults and confirms each one has exactly one bad part that only one repair fixes. `node tests/verify.mjs --record` prints Nikhil's expected vs actual table from a live run.

**Why can't a student tell "R1 too small" from "R2 too big"?**
Both raise the voltage at B, and with only three probe points the readings come out the same. That's true on a real board too. The hints say so honestly, and a wrong guess costs nothing but a "No change" message. A real technician would pull the part and measure its resistance. Adding an ohmmeter mode is on our list.

**Is the random generator really random, or just more hardcoded boards?**
It picks a fault type and a value at random from a table of 28 combinations, then computes the readings and writes the hints from them. We chose a table over continuous random values because some random values barely change the output and would make an unfair puzzle. The table also uses real standard values (220 Ω, 470 Ω and so on) like the parts in a school kit.

**What does your simulation leave out?**
It treats the parts as ideal. The battery has no internal resistance, and the meter draws no current. A real meter has about 10 MΩ of input resistance, which barely changes readings on a 300 Ω divider, but it would matter with megohm resistors. Resistor tolerance (±5%) is also ignored, so a healthy board reads exactly 6.00 V.

**Why plain JavaScript and no framework?**
The app has about a dozen pieces of state. A framework would add a build step and a lot of code we don't need, and plain ES modules run directly on a school Chromebook. Keeping `circuit.js` free of any UI code also means the whole test suite runs in Node in well under a second.

**What happens if localStorage is blocked?**
`progress.js` wraps every read and write in try/catch. If storage is blocked, as in some private windows, the app keeps working and shows a short notice that progress won't be kept. A save that can't be read (bad JSON, the wrong version, unknown mission ids) is ignored with a notice instead of crashing the page. The tests feed it a fake storage that throws on purpose.

**What happens if a value is wrong, like a negative resistor?**
`circuit.js` checks every value and both probe points before it does any math. Instead of `NaN` or `Infinity`, the meter shows `Err` and a sentence like "R2 has to be more than 0 Ω. It's set to -5 Ω." The three missions can't produce bad values, so the browser test loads broken boards through a `?debug` hook to make sure the message really shows up.

**Is it accessible?**
Every point and part on the schematic can be reached with Tab and used with Enter or Space. Readings are announced to screen readers, and focus rings are visible. The Guide and Specs drawers are native dialogs, so Esc closes them and focus goes back to the button you came from. Turning on reduced motion stops the meter flicker, the moving current dashes, the gliding links and the floating parts; the 3D board still assembles, but each change happens at once. Bench text meets 4.5:1 contrast. The HUD over the 3D scene sits on darkened corners with a text shadow, because the fog behind it changes as you scroll. The layout works down to 375 px wide.

**Why make students diagnose before the repair counts?**
Without it, a student can swap parts until one works and learn nothing about why. The diagnosis makes them commit to a reason first. The final measurement makes them check their own work, the same way a technician would before handing a board back.

**Why does a reversed reading count as verifying the output?**
The size of the voltage across B and C is what proves the repair. -6.00 V with the leads reversed is the same 6 volts measured from the other side. We accept it and explain the sign, because getting confused by a negative reading is one of the most common beginner mistakes on a real meter.

**Is the 3D board a real 3D model?**
Yes. It's drawn live with WebGL through Three.js, and we built it in code from 15 parts instead of downloading one. That way it matches our circuit exactly: the bus bars run where the wires are on the schematic, the pads sit at A, B and C, and the color bands on R1 and R2 are worked out from their real values (brown black brown gold is 100 Ω). It also means each part can fly in on its own and lock into place as you scroll, which a single downloaded mesh couldn't do. If a computer has no WebGL, the page shows the flat vector board we had before.

**Won't the 3D world be slow on a school Chromebook?**
It's built to back off. It lets the page paint first, then builds the scene, compiling shaders in the background where the browser can. If frames take longer than 1/30 of a second, it lowers the resolution, then turns off the glow. It stops drawing when you scroll past it or switch tabs. With reduced motion on, it only draws when something changes. And with no WebGL at all, you get the flat board and Three.js is never downloaded.

**Does the 3D page need internet?**
No. Three.js is in `vendor/three/`, GSAP is in `vendor/`, the fonts are in `vendor/fonts/`, and the sounds are generated in code, so the page makes zero requests outside the computer it's served from. The browser test records every request and fails if one leaves localhost. If someone opens the file without a server, a notice explains what to do instead of showing a dead page.

**Why is there sound in a learning app?**
It's off until you turn it on, and it's quiet when it is. The sounds are tied to what you did: a click when a probe touches down, a blip when the meter reads, and a chime only when the output reads 6.00 V. That gives a little feedback without having to look away from the board. There are no sound files; `audio.js` builds each sound from oscillators and a burst of noise, so there's nothing to download or license. Students who keep it muted miss nothing, because every sound matches something already on screen.

**Isn't all that motion bad for some users?**
It can be, so it turns off when the operating system asks for reduced motion. The parts stop floating, links jump instead of gliding, the current dashes stop moving, and each chapter changes the 3D board at once. The scene only draws a frame when something changes. Links still move keyboard focus to where they point.

**What would you add next?**
An ohmmeter mode so students can check a pulled part, faults with two bad parts, and a teacher view that shows which missions a class has finished.

## Appendix: screenshots

[Insert: The opening 3D world with the board pulled apart and the four HUD corners]
[Insert: Chapter 03 with the leads flipped and the readout at -8.00 V]
[Insert: Mission 1 before the fix with the meter reading 8.00 V]
[Insert: The mission review after Mission 1]
[Insert: Mission 1 after the fix with telemetry and current flow]
[Insert: Practice mode with the streak counter]
[Insert: Phone layout at 375 px]

## Appendix: running it

```
python -m http.server 8000     # then open http://localhost:8000
node tests/verify.mjs          # 109 tests, exits 1 on any failure
node tests/verify.mjs --record # also prints Nikhil's expected vs actual table
npm install                    # once, for the browser test
npm run test:browser           # 187 checks in headless Chrome
```
