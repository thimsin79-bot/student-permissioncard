# Student ID Cards · Vehicle Permission

A static web app for printing student ID / vehicle permission cards from the school's
vehicle permission roster. It runs in any modern browser by opening `index.html`; no
server or install is needed.

## Features

- **Dashboard:** headline numbers and charts (permission, sex, grades, print activity).
- **Student list:** search, filter by grade / permission / status / sex, select students.
- **ID card:** template layout with logo, Khmer and English labels, pledge, signature,
  and photo. Size, position and side of the photo are adjustable.
- **Printing:** print one card, selected cards, or all shown (A4, two per row). Every print is logged.
- **Student entry:** add, edit and delete students, with a photo. Changes are saved in the browser.
- **Reports:** summary, by grade, vehicle list, not allowed, motorbike with no plate, full roster, print log. Each can be exported to CSV or printed.
- **Card settings:** school name, year, signer, pledge, font, logo, signature, photo layout.
- **Backup:** export and import manual entries as JSON.

## Project structure

```
index.html            App page (sidebar, list, dialogs)
styles.css            All styles, including the card and print layout
app.js                Main logic: roster, list, cards, printing, entry form, settings
dashboard.js          Dashboard view and SVG charts
reports.js            Reports module (tables, CSV export, print)
data/students.js      Generated student roster (not committed; see below)
assets/               Optional logo.png and signature.png (place your own files here)
photos/               Optional student photos named <ID>.jpg (not committed)
tools/build_students.py   Builds data/students.js from the Excel workbook
```

## Setup

1. Put the roster workbook (`Vehicle List 2026-27 Update Photo Final.xlsx`) in the project folder.
2. Generate the roster data:

   ```
   python tools/build_students.py "Vehicle List 2026-27 Update Photo Final.xlsx"
   ```

   This reads the sheet **"Updated 26-27"** (current roster). Plate numbers and parent
   details are taken from the sheet **"Updated 26-27 Sample"**, matched by admission
   number. A yellow row means **Not allowed**.
3. Open `index.html` in a browser.
4. Optional: save `assets/logo.png` and `assets/signature.png`, and add photos as
   `photos/<ID>.jpg`. Settings and manual entries are stored per browser.

## Data and privacy

The roster workbook, `data/students.js`, photos, and entry backups contain personal
information about students and parents. They are excluded by `.gitignore` and must not be
committed or published. Share the app code, not the data.

## Notes

- Admission numbers are shown as six digits (for example `005802`), as on the school list.
- Print logs, settings, manual entries and photos are stored in the browser's local
  storage, so they are per browser and per address.
- Print counts are recorded when Print is pressed, even if the print dialog is cancelled.

## Database (Neon Postgres) — prepared, not yet connected to the app

The database layer is in place. The browser app still keeps its data in the browser until
its data layer is switched to the API routes below.

Files:

```
db/schema.sql              Tables: students, print_events, activity_log
lib/db.js                  Neon connection, validation, shared helpers
api/students.js            GET / POST / DELETE students      (/api/students)
api/prints.js              GET / POST print events           (/api/prints)
api/log.js                 GET / POST / DELETE activity log  (/api/log)
scripts/import-roster.mjs  Load data/students.js into the database
.env.example               Environment variable template
```

Setup:

1. Create a Neon project and copy its connection string.
2. Run `db/schema.sql` in the Neon SQL editor.
3. Set two environment variables, in Vercel (Project Settings > Environment Variables) and
   locally in `.env.local` (never commit these):
   - `DATABASE_URL`: the Neon connection string.
   - `API_TOKEN`: a long random secret. Every API route refuses requests without
     `Authorization: Bearer <API_TOKEN>`. If it is not set, all routes refuse.
4. Load the roster: `DATABASE_URL=... node scripts/import-roster.mjs`.

Before the app uses the API in the browser, a safer sign-in than a token in the page is needed
(for example server-side sessions), because the browser must not hold `API_TOKEN`.
