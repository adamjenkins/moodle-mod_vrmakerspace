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
 * What went wrong, in the reader's language. The scripts and the 3D engine throw short codes, never sentences; here a code
 * becomes a string of the language file. What Moodle's web services say comes translated and is shown as it is; what a
 * browser says does not, so it goes to the console only.
 *
 * It imports nothing, so that Node can test it.
 *
 * @module     mod_vrmakerspace/failures-lazy
 * @copyright  2026 Adam Jenkins <adam@wisecat.net>
 * @license    http://www.gnu.org/copyleft/gpl.html GNU GPL v3 or later
 */

/** Codes a person can be told something about: code (or its part before the colon) → string key. */
const KEYS = Object.freeze({
    'network': 'failure_network',
    'http': 'failure_file',
    'filesize': 'failure_file',
    'modelfetch': 'failure_file',
    'invalidresponse': 'failure_network',
    'socketclosed': 'failure_network',
    'nowebrtc': 'failure_nowebrtc',
    'notallowed': 'failure_notallowed',
    'enginestart': 'failure_engine',
    'enginestopped': 'failure_engine',
    'enginemessage': 'failure_engine',
    'modelbad': 'failure_modelbad',
    'modelempty': 'failure_modelempty',
    'modeltoobig': 'failure_modeltoobig',
    'modelunsupported': 'failure_modelunsupported',
    'snapshotinvalid': 'failure_snapshot',
    'snapshotinvalid:nodecompression': 'failure_oldbrowser',
    'nomolecule': 'failure_nomolecule',
    'vr': 'failure_vr',
});

/** For everything else. */
const OTHER = 'failure_other';

/** The strings failureText() asks for. */
export const FAILURE_STRING_KEYS = Object.freeze([...new Set(Object.values(KEYS)), OTHER]);

/** What a code looks like: words without spaces, with details after colons. */
const CODE = /^[a-z][a-z0-9]*(:\S*)?$/;

/**
 * An error with a code.
 *
 * @param {string} code Such as 'nowebrtc', or with a detail for the console 'http:404'. Anything else (a browser's own
 *     message) becomes 'unexpected', with what it was in cause.
 * @returns {Error} With errorcode, the part before the colon.
 */
export const failure = (code) => {
    const known = CODE.test(code);
    const error = new Error(known ? code : 'unexpected');
    error.errorcode = error.message.split(':')[0];
    if (!known) {
        error.cause = code;
    }
    return error;
};

/**
 * An error whose text is already in the reader's language.
 *
 * @param {string} errorcode Its code.
 * @param {string} text The text.
 * @returns {Error} With errorcode and shown.
 */
export const shownFailure = (errorcode, text) => {
    const error = failure(errorcode);
    error.shown = text;
    return error;
};

/**
 * What to tell a person about an error.
 *
 * @param {*} error An Error, a web service's exception or a detail {errorcode, message}.
 * @param {Function} text (key, a) => the string of the language file.
 * @returns {string}
 */
export const failureText = (error, text) => {
    if (error && error.shown) {
        return String(error.shown);
    }
    const message = error && typeof error.message === 'string' ? error.message : '';
    const errorcode = error && typeof error.errorcode === 'string' ? error.errorcode : '';
    if (errorcode && errorcode !== 'network' && message && !CODE.test(message)) {
        // A web service's exception: Moodle has put it into the reader's language.
        return message;
    }
    const code = CODE.test(message) && (!errorcode || message.split(':')[0] === errorcode) ? message : errorcode;
    const short = code.split(':')[0];
    const key = [code, short].find((name) => Object.prototype.hasOwnProperty.call(KEYS, name));
    return text(key ? KEYS[key] : OTHER, code.slice(short.length + 1));
};
