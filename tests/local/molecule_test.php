<?php
// This file is part of Moodle - http://moodle.org/
//
// Moodle is free software: you can redistribute it and/or modify
// it under the terms of the GNU General Public License as published by
// the Free Software Foundation, either version 3 of the License, or
// (at your option) any later version.
//
// Moodle is distributed in the hope that it will be useful,
// but WITHOUT ANY WARRANTY; without even the implied warranty of
// MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
// GNU General Public License for more details.
//
// You should have received a copy of the GNU General Public License
// along with Moodle.  If not, see <http://www.gnu.org/licenses/>.

namespace mod_vrmakerspace\local;

/**
 * Tests of molecules on the server: the formula parser and Hill order, a molecule's summary, reading it from a saved
 * version (raw and compressed), and the grading page's Molecule line.
 *
 * @package    mod_vrmakerspace
 * @copyright  2026 Adam Jenkins <adam@wisecat.net>
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */
#[\PHPUnit\Framework\Attributes\CoversClass(\mod_vrmakerspace\local\molecule::class)]
#[\PHPUnit\Framework\Attributes\CoversClass(\mod_vrmakerspace\local\mesh_section::class)]
final class molecule_test extends \advanced_testcase {
    /** @var array Ethanol, CH3-CH2-OH: atoms [id, element]. */
    private const ETHANOL_ATOMS = [[1, 'C'], [2, 'C'], [3, 'O'], [4, 'H'], [5, 'H'], [6, 'H'], [7, 'H'], [8, 'H'], [9, 'H']];

    /** @var array Ethanol's bonds [lo, hi, order]. */
    private const ETHANOL_BONDS = [[1, 2, 1], [2, 3, 1], [1, 4, 1], [1, 5, 1], [1, 6, 1], [2, 7, 1], [2, 8, 1], [3, 9, 1]];

    /** @var array Dimethyl ether, CH3-O-CH3: atoms. */
    private const ETHER_ATOMS = [[1, 'C'], [2, 'O'], [3, 'C'], [4, 'H'], [5, 'H'], [6, 'H'], [7, 'H'], [8, 'H'], [9, 'H']];

    /** @var array Dimethyl ether's bonds. */
    private const ETHER_BONDS = [[1, 2, 1], [2, 3, 1], [1, 4, 1], [1, 5, 1], [1, 6, 1], [3, 7, 1], [3, 8, 1], [3, 9, 1]];

    /** @var array Two separate water molecules: atoms. */
    private const WATERS_ATOMS = [[1, 'O'], [2, 'H'], [3, 'H'], [4, 'O'], [5, 'H'], [6, 'H']];

    /** @var array Two separate water molecules: bonds. */
    private const WATERS_BONDS = [[1, 2, 1], [1, 3, 1], [4, 5, 1], [4, 6, 1]];

    /**
     * A molecule as from_document() gives it.
     *
     * @param array $atoms [id, element] pairs
     * @param array $bonds [lo, hi, order] triples
     * @return array
     */
    private static function molecule(array $atoms, array $bonds): array {
        $result = ['atoms' => [], 'bonds' => $bonds];
        foreach ($atoms as [$id, $element]) {
            $result['atoms'][$id] = $element;
        }
        return $result;
    }

    /**
     * Formulas as typed, in Hill order: null when the parser refuses them.
     *
     * @param string $text the formula
     * @param string|null $hill the expected Hill formula, or null
     */
    #[\PHPUnit\Framework\Attributes\DataProvider('formula_provider')]
    public function test_parse_and_hill(string $text, ?string $hill): void {
        $counts = molecule::parse_formula($text);
        if ($hill === null) {
            $this->assertNull($counts);
            $this->assertSame('', molecule::clean_target($text));
            return;
        }
        $this->assertNotNull($counts);
        $this->assertSame($hill, molecule::hill($counts));
        $this->assertSame($hill, molecule::clean_target($text));
    }

    /**
     * Formulas and their Hill order.
     *
     * @return array
     */
    public static function formula_provider(): array {
        return [
            'ethanol' => ['C2H6O', 'C2H6O'],
            'ethanol written as a chain' => ['CH3CH2OH', 'C2H6O'],
            'spaces' => [' C2 H6 O ', 'C2H6O'],
            'order as written does not matter' => ['OH6C2', 'C2H6O'],
            'water: no carbon, alphabetical' => ['H2O', 'H2O'],
            'ammonia' => ['NH3', 'H3N'],
            'sulfuric acid' => ['H2SO4', 'H2O4S'],
            'hydrogen chloride' => ['HCl', 'ClH'],
            'carbon, no hydrogen' => ['CCl4', 'CCl4'],
            'carbon first, hydrogen second, the rest alphabetical' => ['BrCH3', 'CH3Br'],
            'count of one is not written' => ['C1H4', 'CH4'],
            'every element' => ['HCNOFClBrISP', 'CHBrClFINOPS'],
            'empty' => ['', null],
            'lower case' => ['h2o', null],
            'unknown element' => ['NaCl', null],
            'a count of zero' => ['C0', null],
            'a count first' => ['2H2O', null],
            'punctuation' => ['H2O.', null],
            'more atoms than a piece holds' => ['C121', null],
            'a count too long' => ['H0002', null],
        ];
    }

    /**
     * Hill order straight from counts: zero counts are left out; nothing gives ''.
     */
    public function test_hill_counts(): void {
        $this->assertSame('', molecule::hill([]));
        $this->assertSame('H2O', molecule::hill(['O' => 1, 'H' => 2, 'C' => 0]));
        $this->assertSame('C6H6', molecule::hill(['H' => 6, 'C' => 6]));
    }

    /**
     * The summary: formula, completeness, separate molecules and atoms with free bonds.
     */
    public function test_summary(): void {
        $ethanol = molecule::summary(self::molecule(self::ETHANOL_ATOMS, self::ETHANOL_BONDS));
        $this->assertSame(['formula' => 'C2H6O', 'complete' => true, 'components' => 1, 'free' => 0, 'atoms' => 9], $ethanol);

        // The skeleton without hydrogens: every heavy atom has free bonds.
        $skeleton = molecule::summary(self::molecule([[1, 'C'], [2, 'C'], [3, 'O']], [[1, 2, 1], [2, 3, 1]]));
        $this->assertSame(['formula' => 'C2O', 'complete' => false, 'components' => 1, 'free' => 3, 'atoms' => 3], $skeleton);

        // Two waters: complete, but two molecules.
        $waters = molecule::summary(self::molecule(self::WATERS_ATOMS, self::WATERS_BONDS));
        $this->assertSame(['formula' => 'H4O2', 'complete' => true, 'components' => 2, 'free' => 0, 'atoms' => 6], $waters);

        // Sulfuric acid: sulfur with six bonds (two double), one of its normal valences.
        $acid = molecule::summary(self::molecule(
            [[1, 'S'], [2, 'O'], [3, 'O'], [4, 'O'], [5, 'O'], [6, 'H'], [7, 'H']],
            [[1, 2, 2], [1, 3, 2], [1, 4, 1], [1, 5, 1], [4, 6, 1], [5, 7, 1]]
        ));
        $this->assertSame(['formula' => 'H2O4S', 'complete' => true, 'components' => 1, 'free' => 0, 'atoms' => 7], $acid);

        // Sulfur with three bonds is between its normal valences: not complete, one free bond (to 4).
        $this->assertSame(1, molecule::free_valence('S', 3));
        $odd = molecule::summary(self::molecule([[1, 'S'], [2, 'H'], [3, 'H'], [4, 'H']], [[1, 2, 1], [1, 3, 1], [1, 4, 1]]));
        $this->assertFalse($odd['complete']);
        $this->assertSame(1, $odd['free']);

        // Carbon dioxide: two double bonds.
        $co2 = molecule::summary(self::molecule([[1, 'C'], [2, 'O'], [3, 'O']], [[1, 2, 2], [1, 3, 2]]));
        $this->assertTrue($co2['complete']);

        // Nothing: not complete, no molecules.
        $this->assertSame(
            ['formula' => '', 'complete' => false, 'components' => 0, 'free' => 0, 'atoms' => 0],
            molecule::summary(['atoms' => [], 'bonds' => []])
        );
    }

    /**
     * The task: one molecule, the target's formula, every bond filled. Isomers both count.
     */
    public function test_matches(): void {
        $ethanol = molecule::summary(self::molecule(self::ETHANOL_ATOMS, self::ETHANOL_BONDS));
        $ether = molecule::summary(self::molecule(self::ETHER_ATOMS, self::ETHER_BONDS));
        $this->assertSame(['target' => 'C2H6O', 'match' => true], molecule::matches($ethanol, 'C2H6O'));
        $this->assertSame(['target' => 'C2H6O', 'match' => true], molecule::matches($ether, 'CH3OCH3'));
        $this->assertSame(['target' => 'H2O', 'match' => false], molecule::matches($ethanol, 'H2O'));
        $this->assertSame(['target' => null, 'match' => false], molecule::matches($ethanol, ''));
        $this->assertSame(['target' => null, 'match' => false], molecule::matches($ethanol, 'ethanol'));

        $skeleton = molecule::summary(self::molecule([[1, 'C'], [2, 'C'], [3, 'O']], [[1, 2, 1], [2, 3, 1]]));
        $this->assertFalse(molecule::matches($skeleton, 'C2O')['match']);
        $waters = molecule::summary(self::molecule(self::WATERS_ATOMS, self::WATERS_BONDS));
        $this->assertFalse(molecule::matches($waters, 'H4O2')['match']);
    }

    /**
     * A malformed molecule section is refused as a whole; a document without one has no atoms.
     */
    public function test_from_document(): void {
        $this->assertSame(['atoms' => [], 'bonds' => []], molecule::from_document(['v' => [], 'f' => [], 's' => []]));
        $good = ['a' => [[1, 'O', 0, 0, 0], [2, 'H', 0, 0, 0]], 'b' => [[1, 2, 1]]];
        $this->assertSame(['atoms' => [1 => 'O', 2 => 'H'], 'bonds' => [[1, 2, 1]]], molecule::from_document(['q' => $good]));

        $bad = [
            'not an object' => 'q',
            'unknown element' => ['a' => [[1, 'Na', 0, 0, 0]], 'b' => []],
            'id twice' => ['a' => [[1, 'H', 0, 0, 0], [1, 'H', 0, 0, 0]], 'b' => []],
            'id not a number' => ['a' => [['1', 'H', 0, 0, 0]], 'b' => []],
            'short atom' => ['a' => [[1, 'H']], 'b' => []],
            'bond to a missing atom' => ['a' => [[1, 'H', 0, 0, 0]], 'b' => [[1, 2, 1]]],
            'bond the wrong way round' => ['a' => [[1, 'H', 0, 0, 0], [2, 'H', 0, 0, 0]], 'b' => [[2, 1, 1]]],
            'bond order 4' => ['a' => [[1, 'C', 0, 0, 0], [2, 'C', 0, 0, 0]], 'b' => [[1, 2, 4]]],
            'bond twice' => ['a' => [[1, 'H', 0, 0, 0], [2, 'H', 0, 0, 0]], 'b' => [[1, 2, 1], [1, 2, 1]]],
            'too many atoms' => ['a' => array_map(fn($i) => [$i, 'H', 0, 0, 0], range(1, 121)), 'b' => []],
        ];
        foreach ($bad as $name => $q) {
            $this->assertNull(molecule::from_document(['q' => $q]), $name);
        }
    }

    /**
     * Reading the molecule from a saved version: uncompressed, deflate-raw as the studio writes it, and zlib; versions
     * with no molecule, clay-only versions and broken files.
     */
    public function test_from_snapshot(): void {
        $this->resetAfterTest();
        $gen = $this->getDataGenerator()->get_plugin_generator('mod_vrmakerspace');
        $mesh = $gen->molecule_mesh(self::ETHANOL_ATOMS, self::ETHANOL_BONDS);
        $expected = ['formula' => 'C2H6O', 'complete' => true, 'components' => 1, 'free' => 0, 'atoms' => 9];
        foreach (['', 'deflate-raw', 'zlib'] as $compression) {
            $data = $gen->snapshot_data_with_mesh($mesh, $compression);
            // The fixture is a snapshot the server would store (this throws otherwise).
            $this->assertSame(2, session_manager::validate_snapshot($data)['version']);
            $this->assertSame($expected, molecule::from_snapshot($data), $compression ?: 'raw');
        }

        $nomolecule = $gen->snapshot_data_with_mesh('{"v":[],"f":[],"s":[]}', 'deflate-raw');
        $this->assertSame(0, molecule::from_snapshot($nomolecule)['atoms']);
        $this->assertSame(0, molecule::from_snapshot($gen->snapshot_data('plain'))['atoms']);
        $this->assertNull(molecule::from_snapshot($gen->snapshot_data('clay', 1, 8, session_manager::SNAPSHOT_VERSION_CLAY)));
        $this->assertNull(molecule::from_snapshot('VRSC not a snapshot at all, but long enough to have a header.'));
        $this->assertNull(molecule::from_snapshot($gen->snapshot_data_with_mesh('{"q":{"a":[[1,"Xx",0,0,0]],"b":[]}}')));
        $this->assertNull(molecule::from_snapshot($gen->snapshot_data_with_mesh('not json')));

        // A compressed mesh section that is not compressed data in any form.
        $broken = $gen->snapshot_data_with_mesh('', 'deflate-raw') . "\xff\xfe\xfd";
        $broken = substr($broken, 0, 44) . pack('V', strlen($broken) - 48) . substr($broken, 48);
        $this->assertNull(molecule::from_snapshot($broken));
    }

    /**
     * Inflating: deflate-raw, zlib and gzip are read; anything else is null, with no warning.
     */
    public function test_inflate(): void {
        $text = str_repeat('{"q":{"a":[]}}', 20);
        $this->assertSame($text, mesh_section::inflate(gzdeflate($text)));
        $this->assertSame($text, mesh_section::inflate(gzcompress($text)));
        $this->assertSame($text, mesh_section::inflate(gzencode($text)));
        $this->assertNull(mesh_section::inflate("\xff\xfe\xfd plain text, not compressed"));
    }

    /**
     * The formula as HTML: subscripts without ChemJax, the ChemJax label with it.
     */
    public function test_formula_html(): void {
        $this->resetAfterTest();
        $context = \context_system::instance();
        $this->assertSame('C<sub>2</sub>H<sub>6</sub>O', molecule::formula_html('C2H6O', $context, false));
        $this->assertSame('ClH', molecule::formula_html('ClH', $context, false));
        $this->assertSame('C_2H_6O', molecule::chemjax_label('C2H6O'));
        $this->assertSame('H_2O_4S', molecule::chemjax_label('H2O4S'));
        if (!class_exists('\filter_chemjax\text_filter')) {
            $this->assertFalse(molecule::chemjax_active($context));
        }
    }

    /**
     * With ChemJax, the formula is inline maths: a bare \cjx{} is display maths, drawn as a centred block on a line of its
     * own, which put the grading page's formula under "Molecule:" instead of beside it (seen on the 5.3 site, 2026-12-22).
     */
    public function test_formula_html_chemjax_inline(): void {
        $this->resetAfterTest();
        // The filter off where it is installed, so the source the filter would read comes back as text.
        if (class_exists('\filter_chemjax\text_filter')) {
            filter_set_global_state('chemjax', TEXTFILTER_DISABLED);
        }
        $html = molecule::formula_html('C2H6O', \context_system::instance(), true);
        $this->assertStringContainsString('\(\cjx{C_2H_6O}\)', $html);
    }

    /**
     * The grading page: a Molecule line for each piece of an activity with molecules (the formula of its latest version
     * and whether it matches the task), and none for an activity without them.
     */
    public function test_grading_page(): void {
        global $PAGE;
        $this->resetAfterTest();
        $gen = $this->getDataGenerator();
        $course = $gen->create_course(['summary' => '']);
        $vrmakerspace = $gen->create_module('vrmakerspace', ['course' => $course->id, 'methods' => 'all',
            'moltarget' => 'C2H6O']);
        $cm = get_fast_modinfo($course)->get_cm($vrmakerspace->cmid);
        $context = \context_module::instance($cm->id);
        $one = $gen->create_and_enrol($course, 'student');
        $two = $gen->create_and_enrol($course, 'student');
        $three = $gen->create_and_enrol($course, 'student');
        $teacher = $gen->create_and_enrol($course, 'editingteacher');
        $maker = $gen->get_plugin_generator('mod_vrmakerspace');
        $s1 = $maker->create_session(['vrmakerspaceid' => $vrmakerspace->id, 'userid' => $one->id]);
        $s2 = $maker->create_session(['vrmakerspaceid' => $vrmakerspace->id, 'userid' => $two->id]);
        $s3 = $maker->create_session(['vrmakerspaceid' => $vrmakerspace->id, 'userid' => $three->id]);
        // One: dimethyl ether (an isomer: it matches). Two: the ethanol skeleton without hydrogens. Three: no version.
        $ether = $maker->snapshot_data_with_mesh($maker->molecule_mesh(self::ETHER_ATOMS, self::ETHER_BONDS), 'deflate-raw');
        session_manager::save_snapshot($s1, $context, (int)$one->id, $ether);
        $skeleton = $maker->snapshot_data_with_mesh(
            $maker->molecule_mesh([[1, 'C'], [2, 'C'], [3, 'O']], [[1, 2, 1], [2, 3, 1]])
        );
        session_manager::save_snapshot($s2, $context, (int)$two->id, $skeleton);
        $this->setUser($teacher);

        $gradable = grading_helper::gradable($vrmakerspace, $cm, $context);
        $data = grading_helper::template_data($vrmakerspace, $context, $gradable);
        $this->assertTrue($data['hasmolecules']);
        $pieces = [];
        foreach ($data['sculptures'] as $sculpture) {
            $pieces[$sculpture['sessionid']] = $sculpture['molecule'];
        }
        $this->assertTrue($pieces[(int)$s1->id]['hasmolecule']);
        $this->assertTrue($pieces[(int)$s1->id]['matches']);
        $this->assertSame('Matches C2H6O', $pieces[(int)$s1->id]['matchtext']);
        if (!molecule::chemjax_active($context)) {
            $this->assertSame('C<sub>2</sub>H<sub>6</sub>O', $pieces[(int)$s1->id]['formula']);
            $this->assertSame('C<sub>2</sub>O', $pieces[(int)$s2->id]['formula']);
        }
        $this->assertFalse($pieces[(int)$s2->id]['matches']);
        $this->assertSame('Does not match C2H6O', $pieces[(int)$s2->id]['matchtext']);
        $this->assertFalse($pieces[(int)$s3->id]['hasmolecule']);
        $this->assertSame('No molecule', $pieces[(int)$s3->id]['nonetext']);

        // The page renders the line, with no missing strings.
        $html = $PAGE->get_renderer('core')->render_from_template('mod_vrmakerspace/grade', $data);
        $this->assertStringContainsString('Molecule:', $html);
        $this->assertStringContainsString('Matches C2H6O', $html);
        $this->assertStringContainsString('No molecule', $html);
        $this->assertStringNotContainsString('[[', $html);

        // One piece whose file cannot be read says so; the other pieces are shown as before.
        $latest = session_manager::get_latest_snapshot((int)$s2->id);
        $maker->replace_file($latest, $context, $maker->snapshot_data_with_mesh($maker->overfull_mesh(), 'deflate-raw'));
        $data = grading_helper::template_data($vrmakerspace, $context, grading_helper::gradable($vrmakerspace, $cm, $context));
        $pieces = array_column($data['sculptures'], 'molecule', 'sessionid');
        $this->assertSame('This version cannot be read', $pieces[(int)$s2->id]['nonetext']);
        $this->assertTrue($pieces[(int)$s1->id]['matches']);

        // Sculpting and modelling only: the target is not kept, and there is no Molecule line.
        $both = $gen->create_module('vrmakerspace', ['course' => $course->id, 'methods' => 'both', 'moltarget' => 'C2H6O']);
        $this->assertSame('', (string)$both->moltarget);
        $bothcm = get_fast_modinfo($course)->get_cm($both->cmid);
        $bothcontext = \context_module::instance($bothcm->id);
        $b1 = $maker->create_session(['vrmakerspaceid' => $both->id, 'userid' => $one->id]);
        session_manager::save_snapshot($b1, $bothcontext, (int)$one->id, $ether);
        $data = grading_helper::template_data($both, $bothcontext, grading_helper::gradable($both, $bothcm, $bothcontext));
        $this->assertFalse($data['hasmolecules']);
        $this->assertNull($data['sculptures'][0]['molecule']);
        $html = $PAGE->get_renderer('core')->render_from_template('mod_vrmakerspace/grade', $data);
        $this->assertStringNotContainsString('Molecule:', $html);
    }
}
