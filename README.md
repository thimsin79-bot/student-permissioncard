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
