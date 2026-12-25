# Changelog

All notable changes to this plugin are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## [0.2.5] - 2026-12-26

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

## [0.2.4] - 2026-12-24

### Added

- Molecules can be built with the keyboard alone, on the 3D view (`amd/src/molkeys-lazy.js`): a circle marks the current atom
  or bond and shows through the atoms in front of it; the arrows go to the nearest one that way, Page Up and Page Down
  to the one before and after; a letter (C N O F S P I, B bromine, L chlorine) puts an atom there and goes to it, so C C
  O H is ethanol; 1 2 3 set the bond, Space on two atoms joins them, Escape and a letter start a new piece, Delete
  removes. Ctrl+arrows slide the view, + and - zoom. Each step and the state of the task are said to screen readers.
- Export > SDF (chemistry programs), shown when the piece has atoms: `moleculeSDF()` (`js/engine/molecule.js`) writes a V2000
  record in ångström from the layout as drawn, all molecules in one record, the piece's name and the formulas in the
  header, and the valence of atoms with open bonds, so that no program adds hydrogens to them.
- "?" on the 3D view opens the help and Escape closes it; the keyboard goes into the help and back where it was.
- Molecules (MOLECULES-CONTRACT 2026-12-22): `methods` gains `molecule` and `all` (`session_manager::METHODS_MOLECULE`,
  `METHODS_ALL`, with `has_sculpt()`, `has_model()`, `has_molecules()`); molecules only starts from `empty`
  (`startmodel_needsnothing`).
- `vrmakerspace.moltarget` (CHAR 40, nullable; upgrade step 2026122200): the formula to build, stored in Hill order by
  `vrmakerspace_clean_instance_data()` and dropped when it is not a formula or the activity has no molecules. Form field
  with help and validation (`mod_vrmakerspace_mod_form::moltarget_error()`), backup and restore (restore cleans it).
- `classes/local/molecule.php`: the formula parser and Hill order (as `js/engine/molecule.js`), the molecule of a
  saved version (the mesh section's `q`, deflate-raw as the studio writes it), its summary (formula, complete,
  components, free) and the task match.
- The studio configuration gains `moltarget` and `chemjax`; with ChemJax on, the studio page loads
  `filter_chemjax/loader`. `studio_helper::methods_context()` gains `canmolecule` and `moleculefirst`.
- Grading page: a Molecule line per piece for activities with molecules (formula, through ChemJax where the filter is
  on, and Matches / Does not match). It is computed from the file, so it cannot be sorted. The activity page shows
  the molecule to build.
- Tests: `tests/local/molecule_test.php`, additions to `mod_form_test`, `lib_test`, `studio_helper_test`,
  `backup_restore_test`; Behat scenarios in `activity.feature` and `studio.feature`.

### Changed

- The activity form's inline JavaScript is an AMD module (`amd/src/startmodel-lazy.js`), and the links and boxes put together in
  PHP are templates (`formnote`, `indexname`, `piecelinks`, `table`); `styles.css` has the licence header. In the versions table
  a gap replaces the dot between the two links. Thanks to Volodymyr Dovhan (volodymyrdovhan) for the report (#2).
- **Tab on the 3D view no longer switches between Clay, Shapes and Molecules: it moves on, as everywhere else.** It was a
  trap for people without a mouse. The buttons switch, and the keyboard reaches them. If you were used to it: Shift+Tab
  to the buttons, then Enter.
- The picked atom has a circle round it that always faces the viewer, in place of a net over it.
- Shift+arrows turn the view about six degrees a press; it was under one.
- The help panel ("?"): Molecules' paragraph of keys is now a list of strips (what to click, what comes of it) with a
  few words and the key, first in the panel; rows of key caps replace the three "In VR" paragraphs; the string
  `molshortcuts` is gone. The keys 1, 2 and 3 are named on the bond buttons only. Every picture has its words for
  screen readers. More closes the help, which covered the buttons More brings.
- Tutorial steps and `tutorial::model_first()` read the ways of making through `has_sculpt()`/`has_model()`, so
  *Sculpting, modelling and molecules* gets both chapters and molecules only gets neither.

### Fixed

- The studio opens the newest version that can be read (`amd/src/net/versions-lazy.js`; the web service
  `mod_vrmakerspace_get_session_state` has a new optional parameter `before`) and says so when it is not the newest.
- "Too many requests" (429) from the AI service no longer counts as an outage: only the student who asked is told to wait
  (`error_tutorbusy`).
- Group pieces: only groups that are for activities (`participation`) get one. A group that already has a saved piece keeps it, and its
  members go on working on it.
- Privacy: a group member whose only trace is a selection in a saved version is found (`contribution_manager::note_selections()`;
  the upgrade step 2026122400 queues `\mod_vrmakerspace\task\note_selections` for the versions saved before, and a restore does the same for an
  older backup). People who had left
  the group by then are not. The STUN and TURN servers of pair work are declared.
- **No English sentence is left in the scripts** (`amd/src`, `js/engine`): errors carry short codes and `amd/src/failures-lazy.js`
  turns them into strings of the language file (14 new `failure_*` strings, `studio_failedplain`). This covers what the
  studio, the live status, saving, exporting, the quick view, the tutor and the VR button say when something fails; what Moodle's web
  services answer is shown as before, what a browser says goes to the console only. Thanks to Volodymyr Dovhan
  (volodymyrdovhan) for the report (#1).
- `molecule::chemjax_label()` puts counts of two digits in braces; ChemJax lowered only their first digit.
- `tipFor()` (`amd/src/guide-lazy.js`) goes by what is in the piece now, not by how it began: a piece with only shapes was called empty.
- In Full screen the Export menu opens inside the studio; it opened behind the 3D view (30d9eed).
- The help panel is below the tool bar at every size and is no longer empty in Full screen (c35701c).

### Security

- Saved pieces are checked more strictly when they are saved, and by one shared reader (`classes/local/mesh_section.php`)
  wherever the server reads them: the grading page, the export and deletion of personal data, and restore. A version that
  cannot be read says so on the grading page; when a person's data is deleted, or a course restored, its mesh part is emptied
  and its clay stays. The restore's log and the deletion task's output name such versions. Affects all releases up to 0.2.3.
- A version is saved only when its clay and its mesh can be opened again. The limits are
  the studio's own; the studio leaves selections out before it reaches them, or when a
  version is too large for the site, and never points, faces or atoms.
- The tutor: answers have at most 1,200 characters, a spoken part at most 300; speech has limits per person for the hour and
  the day (speaking 240 and 600, transcribing 60 and 150); recordings are checked more strictly.

## [0.2.3] - 2026-12-11

### Added

- Sortable columns (core `flexible_table`, sort kept in user preferences) on the versions, all-pieces, contributions and index tables: new `classes/local/table_helper.php`, `view_helper::versions_table()`, `pieces_table()`, `contributions_table()`; `index.php` gains a sortable Section column. Action columns are not sortable. Tests: `tests/local/table_helper_test.php`, Behat "A teacher sorts the pieces by a column".

### Changed

- The studio's configuration goes in the root's `data-config` (template-escaped JSON) instead of the `js_call_amd()` arguments, which measured 969 characters on a tutorial page and grow with the language and group names (core warns past 1024).
- The teacher's pieces table labels the file link "Backup file" with the `versionbackup_title` explanation, as the student's versions table does (was "Download").
- `trackcontributions_help` says the shares are reported by each member's browser and capped per report by the server.

### Fixed

- `ask_tutor`: `question` is `PARAM_RAW` (was `PARAM_TEXT`, which made `validate_parameters()` refuse a question containing `<`); it goes to the AI provider as plain text only and is length-capped on the server. A provider refusal quoting the question is escaped with `s()` before it reaches the student's error. Tests `test_question_with_angle_bracket`, `test_question_with_script_tag_is_not_shown_as_html` (both failed on 0.2.2 before the fix).
- With More open, the docked tool bar covered the top of the 3D view and the piece's top: the camera now centres the picture in the part under the bar (`camera.setViewOffset`, `coveredHeight()`), and the auto-framing fits the piece into that part.
- Phone width: tables scroll in a `.table-responsive` box; the details list (`dl.row`) no longer overflows by its negative margins (`mx-0`).

## [0.2.2] - 2026-12-06

### Changed

- Moodle 5.3 only: `requires` 2026100500 (5.3.0), `supported` [503, 503], composer `moodle/moodle >=5.3 <5.4`. The dependency is `vrroomruntime_builtin` 2026112901 (VR room 0.2.1), the first with `three-lazy`, which `studio-lazy.js` and `quickview-lazy.js` now import instead of the `three` re-export.
- Every AMD module is renamed `*-lazy` (34 files), so none is bundled into `core/first.js` on every page of the site (438 KB before). `studio.php` and `grade.php` call `studio-lazy` and `quickview-lazy`.
- Phone More sheet: `max-height: 40%` of the 3D view, about a third of the screen (was 48% and 55%).
- The four tutorial services require `mod/vrmakerspace:make` as well as `:view` (`ask_tutor`, `tutor_speak`, `tutor_transcribe`, `save_tutorial_progress`; `db/services.php` lists both).
- `PARAM_RAW` external values: each remaining one states its reason; MIME types are `PARAM_TEXT` and display names `PARAM_NOTAGS`.
- The activity page's teacher list (`view_helper::all_pieces()`) and the grading page read the newest versions (`session_manager::latest_snapshots()`), the shares (`contribution_manager::summaries()`), the names (`view_helper::prefetch_names()`) and the group members in a fixed number of queries.

### Fixed

- `tutor_transcribe::is_short_wav()` works out the byte rate from the format and refuses a header whose byte rate or block size disagrees.
- The tutor's question limit is reserved under a lock as each question is sent (`tutorial::reserve_question()`, cache `tutorquestions`); the speech rate limiter counts under a lock too.
- Privacy: `browserspeech` declares `readaloud`.
- Restore: a grade outside 0 to the activity's maximum is skipped; mesh selections in restored versions are kept under the restored users' ids and companion peer ids (`map_selection_authors()`, `session_manager::map_snapshot_authors()`), others dropped.
- `db/uninstall.php` deletes the `mod_vrmakerspace_speechconsent` preference.
- Speech engines post with `allow_redirects` off.
- `save_snapshot()` and `replace_snapshot()` roll their transaction back on any error; `replace_snapshot()` and `grader::save_grade()` update only the columns they change.
- The legend (the "?" and the pictures of the controls) and the help panel are placed under the docked bar from its measured height (`--mod-vrmakerspace-barheight`, set by `guide-lazy.js`); the bar takes two rows on a phone and covered them.
- The More sheet's grid uses the full width (the 4rem right padding is now 3.5rem at the bottom, so the last row scrolls clear of a floating corner button); its "more below" fade stays at the sheet's bottom edge.

### Known gaps

- No GitHub issues or pull requests since 0.2.1, so no reporters to credit.
- Tested on Moodle 5.3 in Chromium (desktop and 390 px phone width). Not tested: real voice audio (speech input, the server voices), a VR headset, Firefox.

## [0.2.1] - 2026-12-01

### Changed

- Maturity: beta (`MATURITY_BETA` in `version.php`); the README's status line says so. No code change since 0.2.0.

## [0.2.0] - 2026-11-27

### Added

- First-use help (`amd/src/guide.js`): a task strip with the saved state (`guide_context()` in `studio_helper`), **Show me how** (`tipFor()`), the group's members with who is present, pictured tool buttons, scroll hints on the phone's tool sheet, and a **Brush** pop-up for size and strength.
- The studio starts with the basic tools (`mod_vrmakerspace-basic`); **More** / **Less** switch to all tools (`mod_vrmakerspace:alltools`, `mod_vrmakerspace:basictools`).
- A studio stage (`studio.js`): PMREM soft-box environment, ACES tone mapping, a turntable, and a glass stand under the piece, sized from the piece's bounds (the tutor robot is left out of the bounds and of the camera framing).
- The activity page's plain summary (`intro_*` strings) and the **Backup file** link (`versionbackup`).
- The `aistatus` application cache: when the AI last failed to answer the tutor (`tutorial::mark_ai_down()`, `ai_down()`, `ai_down_since()`, `is_outage()`, `mark_ai_up()`).
- Strings `tutorai_noprovider`, `tutorai_offline`, `tutorial_offline`, `error_tutoroffline`, `cachedef_aistatus`, and the strings of the guide and help panel.

### Changed

- The tutorial bubble is a glass side panel beside the stage on wide windows and a sheet under a 40vh stage on narrow ones; the site's AI policy is shown on its own before the first step; a step whose target is behind More opens More and the next basic step closes it; on a phone a target in the tool sheet is centred in it.
- AI-only features follow the AI (owner's rule, 2026-11-26): `canask` is true only when the tutor's AI is available; without it the voice config drops speech input and the server voices.
- `ask_tutor`: a provider exception or an outage (no answer, error code 0 or below, 429, 5xx) throws `error_tutoroffline` and marks the AI down for 600 s for the whole site; a refusal of one question (other 4xx) keeps `error_tutorfailed` and marks nothing. The first answer clears the mark.
- The help panel is a table of pictures; the toolbar is one glass bar docked into the stage.
- The engine tests moved to `tests/speech/engine/`, matching their namespace.

### Security

- `session_manager::can_view()` applies separate groups: without `moodle/site:accessallgroups`, a viewer who is not an owner sees only pieces of the groups `groups_get_activity_allowed_groups()` gives them, or of those groups' members. This covers every direct-id path: `pluginfile` snapshots (`lib.php`), `studio.php?session=`, `manage.php`, `get_session_state` and `set_session_status`. `view_helper::visible_sessions()` uses the same `visible_groups()` and `in_visible_groups()` (VRS-1).
- `session_manager::save_snapshot()`: a save within `MIN_VERSION_INTERVAL` (10 s) of the same user's newest version (not version 1) replaces that version's file (`replace_snapshot()`), and `prune_versions()` keeps at most `MAX_VERSIONS` (100) per piece, removing the oldest except version 1 and the newest (VRS-2).
- Privacy: `session_manager::author_ids()` gives `'u'.userid` and, with the companion plugin installed, `companion_manager::peer_id()`. Deleting users removes selections under both from every version (each file rewritten once), and the export lists them as `yourselections` (F1).
- `grade.php` reads `savegrades` as `PARAM_BOOL` and the grade arrays as `PARAM_LOCALISEDFLOAT`; `grading_helper::save()` takes float, null (clear) or false (invalid), and `grader::save_grade()` checks the range.

### Removed

- Upgrade step 2026112700 unsets the plugin settings `aidownat` and `aidownuntil`, which pre-release builds used before the `aistatus` cache.

## [0.1.4] - 2026-11-23

### Fixed

- `studio.js`: a frame whose update fails is still drawn (an undrawn frame shows as a black flash in a headset); the first error is logged.
- `bottombar.js` does not measure the page while in VR; `vrpalette.js` redraws the board at most every 100 ms while only the brush size or strength changes (each redraw re-uploads a 1024 px texture).

## [0.1.3] - 2026-11-18

### Changed

- The tour's order follows the starting model: `tutorial::model_first()` and `applicable_steps($methods, $modelfirst)` put the modelling steps, then `bake` and the sculpting steps first for both ways of making with the `meshcube` start (without `switchmodel`); the client keeps the server's order (`tutorialsteps.js` `stepsFor()`).
- The steps that open the other way of making (`switchmodel`, or `bake` before the sculpting steps) are offers (`offerAt()`, `offersIn()`): Not now (`tutorial_notnow`) passes over that way's steps, and changing the way of making later opens the tour at them (`tutorial_offer_model`, `tutorial_offer_sculpt`).

### Fixed

- README: the default largest saved piece is 32 MB (`DEFAULT_MAX_SNAPSHOT_SIZE`), not 16 MB.
- Controls under a bar fixed to the window (the navbar, Moodle 5.3's `course-linear-navigation` footer) could not be clicked: `amd/src/bottombar.js` measures both bars, starts the tools just below the top bar, scrolls focused controls, opened menus and the docked tour bubble between them, and sets `--mod-vrmakerspace-bottombar`, which the stage's `max-height` subtracts. Adapted from mod_talkwithai's conversation page.

## [0.1.2] - 2026-11-18

### Added

- Tutorial mode (`tutorial`), with a guided tour of the studio (`amd/src/tutorial.js`, `tutorialsteps.js`), the tutor robot and its demonstrations (`tutor.js`, `tutordemos.js`), saved progress (table `vrmakerspace_tutorial`), the completion rule `completiontutorial` and the event `tutorial_completed`.
- Asking the tutor: `mod_vrmakerspace_ask_tutor` (core_ai `generate_text`, an answer and an optional demonstration), browser-side matching without AI (`tutormatch.js`), activity switch `tutorai`.
- Speech for the tutor: `mod_vrmakerspace_tutor_speak` and `mod_vrmakerspace_tutor_transcribe`, speech engines (browser, Ollama, OpenAI-style, ElevenLabs, Google) ranked in the plugin settings, activity switches `tutorspeak` and `tutorlisten`, caches `speechrate` and `tutoranswer`. Adapted from mod_talkwithai's speech code.

## [0.1.1] - 2026-11-15

The first tagged release.

### Added

- `composer.json` (package `adamjenkins/moodle-mod_vrmakerspace`, type `moodle-mod`, requiring `moodle/moodle` `>=5.2 <5.4` and `moodle/composer-installer` `^1.0`, plus `adamjenkins/moodle-mod_vrroom` `^0.1`) for installing from Packagist.
- Activity skeleton (milestone 1): settings form, `vrmakerspace`, `vrmakerspace_sessions`,
  `vrmakerspace_snapshots` and `vrmakerspace_grades` tables, the `snapshots` file area, capabilities,
  web services `mod_vrmakerspace_save_snapshot` and `mod_vrmakerspace_get_session_state`, grade callbacks,
  privacy provider, backup and restore, course reset, the `maxsnapshotsize` site setting.
- The sculpting studio (`studio.php`, `amd/src/studio.js` and its modules): signed distance field
  engine and surface-nets mesher in a module Web Worker (`js/engine/`), the five tools, per-author
  undo and redo, desktop and WebXR input, presence, STL, 3MF and glTF binary export.
- Group work connections: the `vrmakerspace.connection` field (`pair` or `companion`); pair work with the
  `vrmakerspace_peers` and `vrmakerspace_signals` tables and the web services `mod_vrmakerspace_pair_join`,
  `mod_vrmakerspace_pair_signal`, `mod_vrmakerspace_pair_poll` and `mod_vrmakerspace_pair_leave`; companion work
  with `mod_vrmakerspace_companion_join` (soft dependency on `vrroomruntime_companion`).
- Contribution tracking: the `vrmakerspace_contrib` table and `mod_vrmakerspace_report_contribution`.
- Grading page (`grade.php`), management page (`manage.php`: close, reopen, reset) and
  `mod_vrmakerspace_set_session_status`; studio and 3D-view links on the activity page.
- Scheduled task `\mod_vrmakerspace\task\cleanup` (expired pair-work connections).
- Dependency on `vrroomruntime_builtin` 2026101100.
- More sculpting tools and the shape tools: op kinds `inflate`, `pinch`, `flatten`, `shape` and `cutshape`,
  op keys `m` (mirror), `sh` (shape) and `tx` (letters) (`js/engine/ops.js`, `js/engine/shapes.js`,
  `js/engine/font.js`); the start model `empty`; the toolbar's shape group, shape and letters fields
  and Mirror switch; ten tools in two rows on the VR palette, with Mirror. Needs the matching
  `vrroom-sync` for companion work.
- Grading page quick view: `amd/src/quickview.js` and `templates/quickview.mustache` (a core modal
  with the engine worker's mesh and three.js OrbitControls), `studio_helper::worker_url()`, the
  grading rows' `snapshoturl` and `quickviewtitle`; Behat generator entity `mod_vrmakerspace > versions`.
- Uploaded starting models: `startmodel` value `upload`, the `startmodel` file area (one STL, OBJ or
  glTF binary file, backed up and restored), served by `vrmakerspace_pluginfile()` to users who may view
  the activity, and read and voxelised in the engine worker by `js/engine/meshimport.js`.
- Polygon modelling: a mesh layer beside the clay (`js/engine/polymesh.js`, `polyprims.js`, `polyops.js`),
  with shared per-author selections, op kinds `msel`, `mprim`, `mxf`, `mext`, `minset`, `mbevel`, `mloop`,
  `mmerge`, `mdel`, `mfill`, `mflip`, `mmirror` and `mbake` (turn the mesh into clay), op keys `md`, `sm`,
  `ids`, `e`, `n` and `sc`; the studio's method switch, Model panel, keys and VR palette page
  (`amd/src/modeltools.js`, `modelinput.js`, `polyview.js`, `polypick.js`). Needs the matching
  `vrroom-sync` for companion work.
- The `vrmakerspace.methods` field (`both`, `sculpt` or `model`), its form setting and the studio's
  `methods` configuration; the form and `vrmakerspace_clean_instance_data()` keep the starting model to
  what suits the ways of making (forms refuse, saving and restoring correct it).
- The start model `meshcube` (no clay, a polygon cube in the mesh layer).
- The capability `mod/vrmakerspace:make`.

### Changed

- Renamed the plugin from `mod_vrsculpt` to `mod_vrmakerspace`, "VR Makerspace", and its words from
  "sculpture" to "piece" except for the sculpting method itself. Tables, web services, capabilities and
  file areas follow the new component name. No site has the old component: there is no migration.
- Saved snapshots must have a valid "VRSC" header, version 1 (clay only, still read) or version 2 (the
  version the studio writes: `u32 gridLength`, the grid section, the mesh section); a version's operation
  count is the header's sequence number.
- Saved versions are stored as `piece-v<n>.vrsc`.
- `mod_vrmakerspace_get_session_state` and `mod_vrmakerspace_save_snapshot` return the activity's
  `connection`.
