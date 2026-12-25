# Changes

## 0.2.5 (2026-12-26) — BETA

Version 2026122600, with a database change: `vrmakerspace.lostfiles` and `vrmakerspace_snapshots.losthash`.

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

VR room 0.2.1 or later is needed, as before.

Known gaps: tested on Moodle 5.3 in Chromium only; not yet tested in a VR headset, in Firefox or Safari, or with real voice
audio. Molecules have no automatic grade, and the tutorial has no chapter about them. Building molecules together works with
one partner, from browser to browser; over the companion service it needs companion server 0.2.4 or newer: an older one
drops those edits.
