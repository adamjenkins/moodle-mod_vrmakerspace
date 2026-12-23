# Changes

## Unreleased

- A third way of making: **Molecules**. Build molecules by hand from H, C, N, O, F, Cl, Br, I, S and P; the bonds snap
  to their real angles, double and triple bonds follow each atom's valence, and the formula is shown as you build
  (drawn by ChemJax where that filter is on). On the desktop, on touch screens and in VR.
- The ways of making gain *Molecules only* and *Sculpting, modelling and molecules*.
- A teacher can set a **molecule to build**, such as C2H6O: students see it as their task, and any structure with
  that formula and every bond filled counts. The grading page shows each piece's formula and whether it matches.
- Export includes the molecule as one printable solid, with an option for a flat base.
- A molecule can be saved as an **SDF** file for chemistry programs, and with ChemJax's 3D models put into any course page.
- When something goes wrong (a piece that cannot be saved, a starting model that cannot be read, no connection), the message is
  in the site's language; parts of it were always in English. Thanks to Volodymyr Dovhan (volodymyrdovhan) for the report (#1).
- The activity form's script is a module of its own and the tables' links come from templates, as Moodle's guidelines ask.
  Thanks to Volodymyr Dovhan (volodymyrdovhan) for the report (#2).

## 0.2.3 (2026-12-11) — BETA

- Every table can be sorted by clicking a column heading: the versions of a piece, all the pieces, the contributions on the grading page and the course's list of makerspaces. Each person's choice is remembered.
- On a phone, a wide table scrolls inside its own box instead of widening the page, and the activity's details fit the screen.
- With all the tools shown (More), the piece is drawn in the space under the tool bar, no longer partly hidden behind it.
- A question to the tutor may contain "<" or "&" (for example "is radius<3 cm too thin?"); before, it was refused. An error from the AI service that quotes the question is shown as text.
- The teacher's list of pieces links to each piece's file as "Backup file", the same as the student's list, with the same explanation.
- The help for contribution tracking says the shares are reported by each member's browser: a guide for grading, not a proof.
- The studio's settings are passed in the page rather than in the JavaScript call, so long names or longer languages no longer cause a developer warning.

Known gaps: no issues were reported on GitHub for this release. Tested on Moodle 5.3 in Chromium, desktop and phone width; not yet tested with real voice audio, in a VR headset, or in Firefox.

## 0.2.2 (2026-12-06) — BETA

- Moodle 5.3 only: Moodle 5.2 is no longer supported. VR room 0.2.1 or later is needed.
- On a phone, the More sheet takes about a third of the screen and scrolls, so most of the piece stays in view.
- On a phone, the pictures of the controls and the help button sit under the top bar, no longer half hidden behind it, and the More sheet uses the whole width.
- The studio's JavaScript loads only on the pages that use it, no longer on every page of the site.
- Fixes from the release pre-flight:
  - only students who make a piece may use the tutor and its speech services;
  - a recording's length is checked from its own format;
  - questions sent at once count towards the tutor's hourly limit;
  - the privacy description covers the browser's read-aloud;
  - a restore skips grades outside the activity's range and keeps each person's selections in the restored versions as theirs;
  - uninstalling removes the speech consent answers;
  - fewer database queries on the activity and grading pages;
  - the speech services do not follow redirects (the API key stays with the service);
  - a failed save is undone cleanly.

Known gaps: no issues were reported on GitHub for this release. Tested on Moodle 5.3 in Chromium, desktop and phone width; not yet tested with real voice audio (speech input and the server voices), in a VR headset, or in Firefox.

## 0.2.1 (2026-12-01) — BETA

- Maturity: beta. Nothing else changed since 0.2.0, described below.

## 0.2.0 (2026-11-27)

The studio is easier to understand the first time you open it.

**For students**
- The studio opens with the basic tools only. **More** shows every tool, and **Less** puts them away again. Every tool has a picture as well as a name.
- A strip above the 3D view says what the task is, that the work saves itself, and when it was last saved. **Show me how** gives the next step in one sentence.
- The help panel is a table of pictures, one row per tool.
- **Brush** holds the brush size and strength in a small pop-up, and the brush outline on the piece fades with a gentler strength.
- The piece stands on a glass stand in a softly lit studio. The camera frames the piece on entry and keeps it in view.
- In group work, the people in the group are shown, and the ones who are in the studio now are marked.
- On a phone, the tools sit in a sheet under the 3D view, with a hint when there are more below.
- The activity page says in plain words what the student does, that the work saves itself, and whether it is graded. "Download" is now **Backup file**.

**Tutorial mode**
- The tutorial's steps sit in a panel beside the 3D view on a computer and in a sheet under it on a phone, so they never cover the tools or the way back.
- The site's AI usage policy is shown first, on its own, when the tutor's AI is on.
- A step about a tool behind More opens More, and the next step that needs only the basic tools closes it.

**AI**
- Features that need an AI appear only when the site has one: without one there is no Ask box, no AI policy and no speech input, and Read aloud uses only the browser's own voice.
- If the AI service does not answer (it cannot be reached, is overloaded or fails), the student sees one calm line ("Tinker can't answer questions right now. The steps still work."), and for 10 minutes nobody on the site is offered the Ask box. The first answer after that clears it. A question the service refuses affects only the student who asked it.
- In the activity settings, teachers see one line when the site has no AI provider, or when the AI service did not answer recently.

**Security and privacy**
- In separate groups, a teacher without access to all groups can open only the pieces of their own groups and of those groups' members, by any route: the studio, a version's file, the piece's state and closing or reopening it. Before, the lists were filtered but a piece opened by its address was not.
- Saved versions are limited on the server. A save within 10 seconds of the same student's newest version updates that version instead of adding one, so the newest work is always kept. Each piece keeps at most 100 versions: beyond that the oldest are removed, never the first or the newest.
- Deleting a student's data also removes what they had selected in a group piece's saved versions when the group worked through the companion service, and their data export now includes those selections.
- The grading page reads grades as numbers in the teacher's own format (a decimal comma too) and checks each against the grade range.

**For administrators**
- Upgrade: a new application cache, `aistatus` ("When the AI last failed to answer the tutor"), is registered. The upgrade also removes two plugin settings that pre-release builds used for the same purpose. There are no database changes.
