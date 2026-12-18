// Log secret redactor: mask API keys, emails and card numbers, in that order,
// leaving every other byte untouched. Reads /input/<id>.in, writes /output/<id>.out.
//
// Speed notes (measured, see NOTES.md): the brief's email regex is the slow
// pass (it probes every word character), so emails are found by hopping
// between '@' signs with indexOf and expanding only around each one. Keys and
// cards stay as regex replaces, with quantifiers unrolled where that measured
// faster. The file is handled as latin1: every pattern character is ASCII and
// non-ASCII bytes are never inside a match, so byte i is char i and the
// output bytes are exactly the input bytes outside the replacements.
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';

const name = readdirSync('/input')[0];
let text = readFileSync('/input/' + name, 'latin1');

// (1) Keys: /(sk|pk|mfk)_[A-Za-z0-9_-]{12,}/g, rewritten equivalently:
// [-\w] is [A-Za-z0-9_-], (?:mfk|[sp]k) is the same three prefixes, and
// twelve single classes plus [-\w]* is {12,} with the same greedy extent.
text = text.replace(
  /(?:mfk|[sp]k)_[-\w][-\w][-\w][-\w][-\w][-\w][-\w][-\w][-\w][-\w][-\w][-\w][-\w]*/g,
  '[KEY]',
);

// (2) Emails: /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, found per '@'.
// For a given '@' the local part is the maximal run of local characters ending
// at it (clamped to the end of the previous match, where the regex search
// resumes), and the domain part is decided by the last dot that has at least
// one domain character before it and at least two letters after it: the regex
// backtracks its greedy domain run to exactly that dot, and the match ends
// after the letter run following it. An '@' with no local run or no such dot
// cannot be the '@' of any match, so the search moves to the next one.
// Character classes as bit flags: 1 = local, 2 = domain, 4 = letter.
const cls = new Uint8Array(256);
for (let c = 0; c < 256; c++) {
  const letter = (c >= 65 && c <= 90) || (c >= 97 && c <= 122);
  const alnum = letter || (c >= 48 && c <= 57);
  cls[c] =
    (alnum || c === 95 || c === 46 || c === 37 || c === 43 || c === 45 ? 1 : 0) |
    (alnum || c === 46 || c === 45 ? 2 : 0) |
    (letter ? 4 : 0);
}
let at = text.indexOf('@');
if (at >= 0) {
  const n = text.length;
  let out = '';
  let last = 0; // start of the not-yet-copied span
  let resume = 0; // end of the previous match
  let found = false;
  while (at >= 0) {
    let start = at;
    while (start > resume && (cls[text.charCodeAt(start - 1)] & 1) !== 0) start--;
    let end = -1;
    if (start < at) {
      let letters = -1; // letters since the latest usable dot; -1 = none/broken
      for (let j = at + 1; j < n; j++) {
        const c = text.charCodeAt(j);
        const f = cls[c];
        if ((f & 2) === 0) break;
        if (c === 46) letters = j >= at + 2 ? 0 : -1;
        else if ((f & 4) !== 0) {
          if (letters >= 0 && ++letters >= 2) end = j + 1;
        } else letters = -1;
      }
    }
    if (end > 0) {
      out += text.slice(last, start) + '[EMAIL]';
      last = end;
      resume = end;
      found = true;
      at = text.indexOf('@', end);
    } else {
      at = text.indexOf('@', at + 1);
    }
  }
  if (found) text = out + text.slice(last);
}

// (3) Cards: /\b(?:\d{4}[- ]?){3}\d{4}\b/g with the {4} groups unrolled,
// which measured much faster than the counted quantifiers.
text = text.replace(
  /\b\d\d\d\d[- ]?\d\d\d\d[- ]?\d\d\d\d[- ]?\d\d\d\d\b/g,
  '[CARD]',
);

writeFileSync('/output/' + name.slice(0, -3) + '.out', text, 'latin1');
