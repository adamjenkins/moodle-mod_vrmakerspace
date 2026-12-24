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


/**
 * Opening and saving the versions of a piece: one damaged version does not lock a group out, and a piece the site finds too
 * large is tried again without what people have selected.
 *
 * @module     mod_vrmakerspace/net/versions-lazy
 * @copyright  2026 Adam Jenkins <adam@wisecat.net>
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */

/**
 * The errors that mean this one file is damaged. Not among them: a browser that cannot unpack any version, and a file of
 * a newer release, where an older version would be opened, and saved again, over a piece with nothing wrong.
 */
const DAMAGED = /^(snapshotinvalid(?!:(nodecompression|version))|filesize)/;

/**
 * Open the newest version, or the newest one before it that can be read, or, when none can, no version at all (the
 * starting model). Any other failure, such as no connection, is thrown.
 *
 * @param {{version: number, url: string}} state The newest version and its address, '' when there is none.
 * @param {function(string): Promise<*>} open Opens the version at an address; '' opens the starting model.
 * @param {function(number): Promise<{version: number, url: string}>} before Gives the newest version before another.
 * @param {boolean} [skipped] Whether a newer version could not be read.
 * @returns {Promise<{version: number, skipped: boolean}>} The version opened (0 for none).
 */
export const openNewest = async(state, open, before, skipped = false) => {
    const url = state.url || '';
    const version = Number(state.version) || 0;
    try {
        await open(url);
        return {version, skipped};
    } catch (error) {
        if (!url || !DAMAGED.test(String(error && error.message))) {
            throw error;
        }
    }
    return openNewest(await before(version), open, before, true);
};

/**
 * Save a version; when the site refuses it for its size, once more without selections: the piece matters more than what
 * everybody has selected in it.
 *
 * @param {function(boolean): Promise<*>} upload Writes and sends a version, with the selections or without.
 * @returns {Promise<*>} What the upload that went through gave.
 */
export const saveFitting = (upload) => upload(true).catch((error) => {
    if (!error || error.errorcode !== 'snapshottoolarge') {
        throw error;
    }
    return upload(false);
});
