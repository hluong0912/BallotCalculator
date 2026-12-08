# Ballot Calculator

A simple, large-print calculator for the **Register of Official Ballot for Early Voting at Branch Location** form.

Poll workers type whole numbers into lines 1 to 4:

1. Number of ballots voted in person (voters on the ePollBook)
2. Number of spoiled ballots (voided)
3. Number of provisional ballots voted
4. Number of unused ballot paper (unsigned and unstamped)

Line 5, shown in blue, adds them up as you type. It should equal the total number of ballot paper received at the Vote Center.

Line 6, **Number of ballots received**, is a separate box for the hand count of ballot paper received. It is saved with the record and shown in the report, but it is not added into any total.

## Use it

Open `index.html` in any web browser. There is nothing to install. It also works when hosted on GitHub Pages.

## Saved records

The app keeps every count on the device it was typed on (in the browser's built-in database). Nothing is sent anywhere.

- **Count**: pick the date and branch location, then type lines 1 to 4. The numbers are kept as a **draft** while you type, so nothing is lost if the app closes.
- **Save as official** asks you to confirm, then locks the count.
- An official record can be **changed back to a draft** (to fix a number, then save again) or **deleted**. Both ask you to confirm first, and both take it out of the report.
- **Records** lists drafts (continue or delete them) and official records (view only).
- **Report** adds up **official records only**, for today, the last 7 days, or all dates. Drafts are never counted.

Branch locations are picked from a list. "+ Create new branch…" adds a new one. Names must be different, ignoring capital letters and extra spaces; if a name already exists, **Close** picks the existing one and **Rename** lets you type a different name.

**Good to know:** records stay in the browser or home-screen app where they were saved. On iPhone, the home-screen app and Safari keep separate records, so pick one and stick with it (the home-screen app is best). Clearing the browser's website data deletes the records.

## Designed for everyone

- Large text and high contrast, with light and dark modes
- Big boxes and buttons that are easy to tap
- Phones and tablets show the number keypad
- Only whole numbers are accepted; decimals, minus signs and letters are refused with a friendly note
- A big **Next** button beside each box (or the keyboard's Enter/Next key) moves to the next box; after box 4 it jumps to the total
- "Clear all boxes" with an Undo button in case it was tapped by mistake

## Put it on an iPhone or iPad home screen

1. Open the page in Safari.
2. Tap the Share button, then **Add to Home Screen**.
3. Tap **Add**. The calculator now opens full screen from its own blue icon, like an app.

On Android, open it in Chrome and choose **Add to Home screen** (or **Install app**) from the menu.

## Free hosting with GitHub Pages

The app is plain static files, so GitHub Pages hosts it for free.

1. Go to the repository's **Settings → Pages**.
2. Under **Build and deployment**, set **Source** to **Deploy from a branch**.
3. Pick **main** and **/ (root)**, then **Save**.

After a minute or two the app is live at **https://hluong0912.github.io/BallotCalculator/**.
Every change merged into `main` goes live automatically.

## Tests

`node tests/app.test.js` runs end-to-end checks in a headless browser (needs Node and Playwright with Chromium; set `CHROMIUM_PATH` to use a specific Chromium). It covers the totals, Next buttons, whole-number checks, saving and undoing official records, branch names, and records saved by earlier versions of the app.
