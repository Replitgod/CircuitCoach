# Testing notes: beginner trials on Mission 1

Status: trials not run yet. Everything below the "Trial 1" heading is blank on purpose. Fill it in from real sessions; don't write down what you think someone would have done.

## What we're testing

Can someone who has never troubleshot a circuit finish Mission 1 (Output Too High) without help, using only How to play (the Guide drawer) and the app's own messages?

A good tester is a classmate or family member who hasn't used CircuitCoach and hasn't done the voltage divider lab. Two people is enough to start. Each session takes about 15 minutes.

## How to run a session

1. Ask first, and use a code (T1, T2) instead of a name in these notes.
2. Open the app with saved progress cleared (footer, "Clear saved progress"), scrolled to the bench, Mission 1 open.
3. Say: "This is a broken circuit. Try to find and fix the bad part. Please think out loud. I can't help, but you can stop whenever you want."
4. Don't point, hint or explain. If they're stuck for 2 minutes, write that down, then say "What would you try next?" and nothing more.
5. Time each task. Write down what they say, especially when they hesitate or read something twice.
6. At the end, ask the three questions under the table.

## Tasks (these follow the six How to play steps)

| # | Task | Done when |
|---|---|---|
| 1 | Find out what the circuit should do | They say or point to "B to C should read 6.00 V" |
| 2 | Put the probes on two points | They place both leads (pills or clicking the schematic) |
| 3 | Take a reading and compare it with what's expected | They measure B to C and notice 8.00 V is too high |
| 4 | Submit a diagnosis | "Correct diagnosis" shows, however many tries it took |
| 5 | Replace the faulty part | "Circuit repaired. Measure the output to verify your repair." shows |
| 6 | Measure the output again | Stage says "Mission complete" |

## Trial 1

Tester: T1 · Date: ____ · Device and browser: ____ · Observer: ____
Experience with circuits or multimeters (their words): ____

| Task | Task outcome | Confusing step | Interface problem | Suggested fix | Follow-up |
|---|---|---|---|---|---|
| 1. Expected behavior | | | | | |
| 2. Place probes | | | | | |
| 3. Measure and compare | | | | | |
| 4. Diagnosis | | | | | |
| 5. Replace part | | | | | |
| 6. Verify output | | | | | |

Time to finish: ____ · Hints used: ____ · Wrong diagnoses: ____ · Asked for help: ____

After the session:

- What was the most confusing moment?
- What did the minus sign mean when you saw -8.00?
- If you did this again tomorrow, what would you do differently?

Answers: ____

## Trial 2

Tester: T2 · Date: ____ · Device and browser: ____ · Observer: ____
Experience with circuits or multimeters (their words): ____

| Task | Task outcome | Confusing step | Interface problem | Suggested fix | Follow-up |
|---|---|---|---|---|---|
| 1. Expected behavior | | | | | |
| 2. Place probes | | | | | |
| 3. Measure and compare | | | | | |
| 4. Diagnosis | | | | | |
| 5. Replace part | | | | | |
| 6. Verify output | | | | | |

Time to finish: ____ · Hints used: ____ · Wrong diagnoses: ____ · Asked for help: ____

Answers to the three questions: ____

## Fix list

These came from our own review before any user trials, so they're guesses about what might trip people up. Watch for them in the sessions, then re-rank the list using what actually happened. Strike anything nobody struggled with and add whatever the trials turn up.

| Priority | Problem we noticed | Watch for in trials | Fix we'd try | Owner |
|---|---|---|---|---|
| 1 | How to play and Circuit reference now sit behind the Guide and Specs buttons instead of above the bench. A beginner who doesn't notice the buttons never sees the six steps. | Does T1 or T2 open Guide on their own? Do they get stuck on task 1 without it? | Open the guide by itself the first time someone reaches the bench, or show step 1 above the board until the first reading. | Arjun |
| 1b | The 3D intro is six screens of scrolling before the bench. On a phone that's a lot of swiping if you don't spot Enter Workbench in the corner. | Not part of these sessions (we start them on the bench). Ask at the end: "Did you notice how to skip to the bench?" | Make Enter Workbench larger on phones, or start returning visitors on the bench. | Arjun |
| 2 | There are two ways to move a probe. Clicking a node on the schematic measures straight away; changing the Red probe or Black probe pills clears the display until you press Measure. | Does anyone change a pill and wait for a number that never comes? | Show "Press Measure to read" on the display when a pill changes, or make the pills measure too. | Arjun |
| 3 | If someone repairs the board and measures the output before diagnosing, the stage badge says "Investigating" even though only the diagnosis is left. The checklist shows it, but the badge doesn't. | Does anyone repair first? Do they understand why the mission isn't finished? | Add a line under the badge naming whatever's still missing. | Sid |
| 4 | With only voltage readings, "R1 too small" and "R2 too big" look the same. That can't come up in Mission 1, but it can in practice mode. | Not testable in Mission 1. Try one practice board at the end if there's time. | Add an ohmmeter mode so a pulled part can be checked. | Nikhil |
| 5 | "Best hints" is only visible in the mission review, after you finish. | Does anyone ask how they did or whether hints count against them? | Show the best count on each completed mission tab. | Sid |
| 6 | The validation errors ("R2 has to be more than 0 Ω...") can't happen with the three missions, so testers won't see them. | Nothing to watch in these trials. | Keep covering them in `tests/browser.cjs` with the `?debug` board. | Nikhil |

## What changed after testing

Write each fix here once it's made, with the date and who did it, so the portfolio's bug log can point back to a real session.

| Date | Fix | From trial | Who |
|---|---|---|---|
| | | | |
