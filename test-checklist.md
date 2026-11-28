# Test checklist

Three parts: the automated logic tests, the automated browser test, and a manual click-through. Serve the folder first (`python -m http.server 8000`) since modules don't load from `file://`. Click "Clear saved progress" in the footer before a manual pass so the counter starts at 0.

Readings are written red → black. The meter shows red minus black.

Last full pass: 109 logic tests and 187 browser checks, all passing, no console errors, no requests outside localhost.

## Nikhil's expected vs actual verification record

Expected values are hand calculations from V_B = V_A × R2 / (R1 + R2). Actual values come from `node tests/verify.mjs --record`, which runs `measureVoltage` on each circuit. Every row is also checked with the leads reversed, which gives the same number, negative.

| Circuit | Probe (red → black) | Expected | Actual | Result |
|---|---|---|---|---|
| Healthy (9 V, 100 Ω, 200 Ω) | A → C | 9.00 V | 9.00 V | Pass |
| Healthy (9 V, 100 Ω, 200 Ω) | B → C | 6.00 V | 6.00 V | Pass |
| Healthy (9 V, 100 Ω, 200 Ω) | A → B | 3.00 V | 3.00 V | Pass |
| Mission 1 (R2 = 800 Ω) | A → C | 9.00 V | 9.00 V | Pass |
| Mission 1 (R2 = 800 Ω) | B → C | 8.00 V | 8.00 V | Pass |
| Mission 1 (R2 = 800 Ω) | A → B | 1.00 V | 1.00 V | Pass |
| Mission 2 (R1 = 400 Ω) | A → C | 9.00 V | 9.00 V | Pass |
| Mission 2 (R1 = 400 Ω) | B → C | 3.00 V | 3.00 V | Pass |
| Mission 2 (R1 = 400 Ω) | A → B | 6.00 V | 6.00 V | Pass |
| Mission 3 (battery = 4.5 V) | A → C | 4.50 V | 4.50 V | Pass |
| Mission 3 (battery = 4.5 V) | B → C | 3.00 V | 3.00 V | Pass |
| Mission 3 (battery = 4.5 V) | A → B | 1.50 V | 1.50 V | Pass |

Also checked in `tests/verify.mjs`:

- [x] A → A, B → B and C → C read `0.00 V` on every board, never `-0.00`
- [x] `repairComponent` returns a new object and never changes `mission.initialCircuit`
- [x] Replacing a part that's already good leaves every mission broken (`isCircuitHealthy` stays false)

## Automated

- [x] `node tests/verify.mjs` finishes with `109 passed, 0 failed`
- [x] `npm run test:browser` finishes with `ALL PASSED` (187 checks)

## Mission selector and loading

- [x] The selector lists 1 Output Too High, 2 Output Too Low, 3 Weak Supply, then Practice fault
- [x] Loading a mission shows its description and a fresh copy of its circuit
- [x] Reset clears the readings, hints, diagnosis feedback, repair events, conditions and the review, and the fault comes back (Mission 1 B → C reads `8.00 V` again)

## Measurement history

- [x] Readings are numbered and oldest first: `1. Red A, black C: 9.00 V`, `2. Red B, black C: 8.00 V`
- [x] A repair adds a line in the same list without removing earlier readings: `R2 replaced with its specified 200 Ω component.`
- [x] A second swap adds its own line: `R1 replaced with its specified 100 Ω component.`

## Diagnosis

- [x] A wrong answer shows "That diagnosis doesn't match the fault. Check your measurements and try again." and you can try again
- [x] The right answer shows "Correct diagnosis. Replace the component, then verify the output." and the diagnosis locks

## Three conditions

- [x] Replacing R2 in Mission 1 shows "Circuit repaired. Measure the output to verify your repair." and only condition 2 ticks
- [x] A repair on its own doesn't complete the mission or change the counter
- [x] Repair plus a verified output, without a diagnosis, still isn't complete, and the message asks for the diagnosis
- [x] Diagnosis plus repair, without measuring, still isn't complete (Mission 3)
- [x] Another swap after the fix clears condition 3 until the output is measured again
- [x] Once all three are met, the mission completes and the counter goes up by one

## Output verification

- [x] Red B, black C after the repair reads `+6.00 V` and explains that red is on the output and black is on ground
- [x] Red C, black B after the repair reads `-6.00 V` and explains the leads are reversed, with 6.00 V still across the output
- [x] B → C on a broken board never counts as verifying

## Mission review

- [x] Shows only after all three conditions are met
- [x] Fault identified: `R2 (800 Ω instead of 200 Ω)`, `R1 (400 Ω instead of 100 Ω)`, `Battery (4.5 V instead of 9 V)`
- [x] Repair performed uses the repair sentence, and mentions any swaps that changed nothing
- [x] Measurements taken gives the count and the readings before and after the repair
- [x] Hints used counts what was shown (`0 of 3`, `3 of 3`)
- [x] Why the repair worked shows the mission's explanation, plus the telemetry (30.0 mA, 3.00 V + 6.00 V = 9.00 V)
- [x] The review's button opens the next unfinished mission, then offers practice once all three are done

## Schematic

- [x] Clicking a node moves the active lead there and takes a reading
- [x] The Active lead toggle switches which lead moves
- [x] Clicking R2 opens the inspector with spec values only, and Swap this component works from there
- [x] Current dashes and ΔV tags show once the board is healthy

## Practice mode

- [x] A practice board finishes through the same three conditions and shows a review naming its fault
- [x] Finishing adds 1 to the streak
- [x] A wrong diagnosis resets the streak to 0

## Opening 3D world

- [x] When the bench starts, the "didn't start" notice is removed and never shows
- [x] If the bench can't start (opened by double-clicking, or `app.js` missing), a notice appears after 3 seconds explaining how to open it
- [x] The canvas fills the whole window, with no navbar and no boxed panels
- [x] The world keeps drawing (the frame count climbs) and reports which renderer it's using
- [x] Fog hides where the land ends, so there's no hard horizon line
- [x] Callout lines are 1 px and follow A, B, C and the 9.00 V battery as the parts move
- [x] HUD corners: CircuitCoach, "// Voltage Divider Lab" and the credits top left; "/////// Mission Brief" and its 4 lines top right; Scroll to Inspect and Sound: Off bottom left; 3D Orbit: Drag and Enter Workbench bottom right
- [x] The HUD is 12 px JetBrains Mono in white with no boxes, and the wordmark is in capitals
- [x] Dragging orbits the camera, and it keeps gliding a little after you let go
- [x] Scroll to Inspect glides down to chapter 01 and moves keyboard focus there
- [x] Chapter labels read 01 / NOMINAL 9.00 V, 02 / OVER-VOLTAGE 8.00 V, 03 / POLARITY -8.00 V and 04 / CALIBRATION 6.00 V
- [x] Scrolling to each chapter moves the probes and the readout: A → C 9.00 V, B → C 8.00 V, C → B -8.00 V, B → C 6.00 V
- [x] The parts assemble as you scroll and are fully locked by chapter 04
- [x] The 3D stage stays pinned to the top through the chapters, and is completely gone once the bench is up
- [x] The mission brief fades out when the chapters start
- [x] Chapter text never covers A, B or C (the board moves to the other side)
- [x] Chapter headlines rise in a line at a time from behind their masks
- [x] After chapter 04 the fog fades into the paper color of the bench
- [x] On a phone (390 px) the whole board fits across, it lifts above the chapter text, and the text sits on a dark band so it's readable
- [x] The footer shows the real date the page last changed
- [x] With reduced motion on: the HUD and chapter text are simply there, the chapters still change the board and readout, and the 3D scene stops drawing once nothing is changing
- [x] With the GSAP files blocked: the HUD is visible, the chapters still step, and the bench still works
- [x] With `?nowebgl`: the flat vector board shows instead, Three.js is never downloaded, dragging spins the board, and it follows the chapters

## Sound (Sid)

- [x] Sound starts off, and the button reads "Sound: Off"
- [x] Pressing it reads "Sound: On"
- [x] With sound on, moving a probe and taking a reading each trigger a sound, and measuring 6.00 V on the output triggers the chime
- [ ] By ear: the background drone is quiet enough to talk over, the probe click and meter blips are short, and the chime is soft (the automated test can only see that a sound was triggered, not hear it)
- [ ] By ear: turning sound off fades the drone out without a pop

## Input checks (Nikhil)

- [x] A probe on anything other than A, B or C gives a readable error, not a number
- [x] A missing, non-numeric, zero or negative battery or resistor value gives a readable error
- [x] On screen (via `?debug`), a bad board shows `Err` on the meter, the error under it, the same error as the latest action, and "Reading failed: ..." in the history
- [x] The meter never shows `NaN` or `Infinity`
- [x] Reversed probes still give negative readings
- [x] Mission `initialCircuit` objects are frozen, and repairs, resets and switching missions never change them
- [x] Switching to another mission and back brings back the original fault

## Offline

- [x] No Google Fonts or other outside URLs in `index.html` or `style.css`
- [x] All three fonts load from `vendor/fonts/`
- [x] Three.js loads from `vendor/three/` through the import map, and no sound files are needed
- [x] A full run of the browser test makes zero requests outside localhost

## Guidance and status (Arjun)

- [x] How to play shows the six steps word for word
- [x] Circuit reference shows A, B and C, the intended 9 V, 100 Ω and 200 Ω, and the expected 6 V output
- [x] The Guide button and the `?` key open How to play in a drawer from the right, and the Specs button and the `S` key open the Circuit reference
- [x] Esc, the × button, or a click on the page beside a drawer closes it, and focus goes back to the button
- [x] Stage reads `Investigating`, then `Diagnosis correct`, `Repair complete — verify output` and `Mission complete` at the right moments
- [x] Probe selectors are labeled Red probe and Black probe
- [x] A negative reading shows "The red probe is at a lower voltage than the black probe."
- [x] The latest reading and the latest action stay at the top of the bench
- [x] Keyboard only: mission tabs, probe selectors, Measure, nodes, parts, diagnosis, replace, hint, the active lead toggle and reset all work with Tab plus Enter, Space or the arrow keys
- [x] Every bench control can take focus
- [x] No overlapping or cut-off controls at 1440 px or 375 px

## Saved progress (Sid)

- [x] The saved record is `{ version: 1, completedMissionIds, bestHintsByMission }`
- [x] A mission is saved only after all three conditions are met
- [x] The best hint count only goes down
- [x] Completed missions show a ✓ in the selector, and the summary reads "X of 3 missions completed."
- [x] Finished missions survive a reload, and a finished mission still starts with its original fault
- [x] Clear saved progress asks first. Cancel keeps everything, and OK removes the record and the check marks
- [x] With storage blocked, a notice explains progress won't be saved and the bench keeps working
- [x] A corrupted save shows a notice and starts from zero

## Layout

- [x] No sideways scroll at 900 px or 375 px
- [x] No errors in the console from load through all of the above
