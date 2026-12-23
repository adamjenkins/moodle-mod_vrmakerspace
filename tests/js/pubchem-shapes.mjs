// This file is part of Moodle - https://moodle.org/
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
// along with Moodle.  If not, see <https://www.gnu.org/licenses/>.

/**
 * Three molecules as PubChem has them (3D conformers, public domain): element and place in ångström, bonds [a, b, order] by
 * number from 1. What the layout is measured against (molecule.test.mjs).
 *
 * @copyright  2026 Adam Jenkins <adam@wisecat.net>
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */

export const PUBCHEM = {
    acetamide: {
        cid: 178,
        atoms: [
            ['O', 0.61, -1.17, 0.0], ['N', 0.75, 1.13, 0.0], ['C', -1.43, 0.1, 0.0], ['C', 0.07, -0.06, -0.0],
            ['H', -1.88, -0.69, -0.61], ['H', -1.79, 0.01, 1.03], ['H', -1.73, 1.07, -0.41], ['H', 1.77, 1.15, 0.0],
            ['H', 0.28, 2.03, 0.01],
        ],
        bonds: [
            [1, 4, 2], [2, 4, 1], [2, 8, 1], [2, 9, 1],
            [3, 4, 1], [3, 5, 1], [3, 6, 1], [3, 7, 1],
        ],
    },
    uracil: {
        cid: 1174,
        atoms: [
            ['O', 2.33, 0.97, 0.0], ['O', -2.3, 1.02, 0.0], ['N', 0.02, 1.02, -0.0], ['N', 1.16, -1.02, 0.0],
            ['C', 1.25, 0.36, 0.0], ['C', -1.23, 0.41, -0.0], ['C', -0.03, -1.7, 0.0], ['C', -1.2, -1.07, -0.0],
            ['H', 0.04, 2.04, -0.0], ['H', 2.02, -1.57, 0.0], ['H', -2.14, -1.61, -0.0], ['H', 0.05, -2.78, 0.0],
        ],
        bonds: [
            [1, 5, 2], [2, 6, 2], [3, 5, 1], [3, 6, 1],
            [3, 9, 1], [4, 5, 1], [4, 7, 1], [4, 10, 1],
            [6, 8, 1], [7, 8, 2], [7, 12, 1], [8, 11, 1],
        ],
    },
    caffeine: {
        cid: 2519,
        atoms: [
            ['O', 0.47, 2.57, 0.0], ['O', -3.13, -0.44, -0.0], ['N', -0.97, -1.31, 0.0], ['N', 2.22, 0.14, -0.0],
            ['N', -1.35, 1.08, -0.0], ['N', 1.41, -1.94, 0.0], ['C', 0.86, 0.26, -0.0], ['C', 0.39, -1.03, -0.0],
            ['C', 0.03, 1.42, -0.0], ['C', -1.91, -0.25, -0.0], ['C', 2.5, -1.2, 0.0], ['C', -1.43, -2.7, 0.0],
            ['C', 3.19, 1.21, 0.0], ['C', -2.3, 2.19, 0.0], ['H', 3.52, -1.58, 0.0], ['H', -1.05, -3.2, -0.89],
            ['H', -2.52, -2.76, 0.0], ['H', -1.04, -3.2, 0.9], ['H', 4.2, 0.78, 0.0], ['H', 3.05, 1.81, -0.9],
            ['H', 3.05, 1.81, 0.9], ['H', -1.81, 3.17, -0.0], ['H', -2.93, 2.1, 0.89], ['H', -2.93, 2.1, -0.88],
        ],
        bonds: [
            [1, 9, 2], [2, 10, 2], [3, 8, 1], [3, 10, 1],
            [3, 12, 1], [4, 7, 1], [4, 11, 1], [4, 13, 1],
            [5, 9, 1], [5, 10, 1], [5, 14, 1], [6, 8, 1],
            [6, 11, 2], [7, 8, 2], [7, 9, 1], [11, 15, 1],
            [12, 16, 1], [12, 17, 1], [12, 18, 1], [13, 19, 1],
            [13, 20, 1], [13, 21, 1], [14, 22, 1], [14, 23, 1],
            [14, 24, 1],
        ],
    },
};
