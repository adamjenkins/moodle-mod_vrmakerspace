# Changes

## [Unreleased]

Version 2026122501, with a database change: `vrmakerspace.lostfiles` and `vrmakerspace_snapshots.losthash`.

### Fixed

- A course restored from a backup made without "Include files" showed empty or broken pieces and said nothing. Teachers now
  read on the activity's page and the grading page which files were not in the backup and what helps; students read that the
  work, or the starting model, is not here yet, and are not sent into an empty studio. When a backup with files is restored
  on the same site, the lost files are put back in the courses that miss them. Mesh selections in a piece put back this way
  are left out.
- A backup made without "Include files" says in its log which activity's files it leaves out, and a restore which activity
  came without them.
- "Turn into clay" on a mesh that would keep everybody's browser busy for minutes is refused at once.
- A damaged GLB starting model that the studio could not finish loading is refused with a message.

### Security

- Saved versions are checked more strictly when they are saved and opened, so that one altered by hand cannot overload the
  browser of a teacher or a partner. The limits lie above anything the studio makes. Found in our own audit.
- In group work the studio ignores messages about who works where that make no sense. Found in our own audit.
- **Privacy:** the file of a saved version no longer keeps the id of who saved it, so that nothing is left of it after a data
  deletion. The upgrade takes it off the files there are.

## 0.2.4 (2026-12-24) — BETA

- A third way of making: **Molecules**. Build molecules by hand from H, C, N, O, F, Cl, Br, I, S and P; the bonds snap
  to the ideal angles of the VSEPR model, double and triple bonds follow each atom's valence, and the formula is shown as
  you build (as text, or drawn where the separate plugin ChemJax, `filter_chemjax`, is installed and on).
  On the desktop, on touch screens and in VR.
- The ways of making gain *Molecules only* and *Sculpting, modelling and molecules*. An activity you already have keeps
  its own.
- A teacher can set a **molecule to build**, such as C2H6O: students see it as their task, and any structure with
  that formula and every bond filled counts. The grading page shows each piece's formula and whether it matches.
- Molecules can be built with the **keyboard alone**: letters add atoms, the arrows go from one to the next, and a screen
  reader hears each step.
- Export includes the molecule as one printable solid, with an option for a flat base. A molecule can also be saved as an
  **SDF** file for chemistry programs.
- The help ("?") shows pictures and keys instead of paragraphs, can be read at every window size, and opens with the ? key.
- **Tab on the 3D view now moves on to the next button**, as everywhere else in Moodle; it used to switch between the ways of
  making and could not be left with the keyboard. The buttons switch.
- In Full screen the Export menu opens where it can be seen.
- When something goes wrong (a piece that cannot be saved, a starting model that cannot be read, no connection), the message is
  in the language of the page; parts of it were always in English. Thanks to Volodymyr Dovhan (volodymyrdovhan) for the
  report (#1).
- The activity form's script is a module of its own and the tables' links come from templates, as Moodle's guidelines ask.
  Thanks to Volodymyr Dovhan (volodymyrdovhan) for the report (#2).
- **Security:** saved pieces are checked more strictly, when they are saved and whenever the server reads them. A piece that
  cannot be read no longer affects the grading page, the export or deletion of personal data, or a restore: the grading page
  says so for that piece. The tutor's speech services have limits per person for the hour and the day as well as the minute.
  We recommend the update to every site.
- **Groups:** only groups that are for activities ("Show group in dropdown menu for activities in group mode" in the
  group's settings) get a new shared piece. A group that already has a saved piece keeps it and goes on working on it.
- If the newest version of a piece cannot be read, the studio opens the newest one that can, for the people
  working on the piece, and says so. The read-only view says that the piece cannot be read.
- A group piece is saved however many people have something selected in it.
- When one student has asked the tutor too much, only that student is told to wait; the tutor stays there for the others.
- Privacy: group members who only selected something in a piece are found when they ask for their data or its deletion. The
  upgrade queues one task that looks through the group pieces saved so far. The STUN and TURN servers that pair work may
  use are named in the privacy description.
- Formulas drawn by ChemJax on the grading page show counts of two digits right, as in C8H10N4O2.
- The studio's tips go by what is in the piece now: a piece that holds shapes is no longer called empty.
- VR room 0.2.1 or later is needed, as before.

Known gaps: tested on Moodle 5.3 in Chromium only; not yet tested in a VR headset, in Firefox or Safari, or with real voice
audio. Molecules have no automatic grade, and the tutorial has no chapter about them. Building molecules together works with
one partner, from browser to browser; over the companion service it needs companion server 0.2.4 or newer: an older one
drops those edits.
