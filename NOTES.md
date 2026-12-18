# Notes

Task: read `/input/<id>.in`, write `/output/<id>.out`, replacing in order
(1) `/(sk|pk|mfk)_[A-Za-z0-9_-]{12,}/g` -> `[KEY]`,
(2) `/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g` -> `[EMAIL]`,
(3) `/\b(?:\d{4}[- ]?){3}\d{4}\b/g` -> `[CARD]`, byte-for-byte otherwise.

## Approach

- The file is read and written as latin1. Every pattern character is ASCII
  and non-ASCII bytes never occur inside a match, so byte i is char i, word
  boundaries behave identically (bytes >= 128 are non-word either way), and
  output bytes outside replacements are exactly the input bytes. This also
  guarantees a one-byte string and skips UTF-8 decode/encode.
- Keys: regex replace, equivalently rewritten as
  `/(?:mfk|[sp]k)_[-\w]{12}[-\w]*/g` with the twelve classes unrolled
  (`[-\w]` = `[A-Za-z0-9_-]`; twelve singles plus `*` = `{12,}`, same greedy
  extent). A trigger scan over `_` was measured slower than the regex.
- Emails: the email regex was by far the slowest pass (it probes every word
  character and backtracks over runs with no `@`). Instead, hop between `@`
  signs with `indexOf` and expand only around each one. For a given `@`, the
  local part is the maximal local-character run ending at it, clamped to the
  end of the previous match (where the regex search resumes). The domain is
  decided by the last dot with at least one domain character before it and at
  least two letters after it, which is exactly where the regex's greedy
  domain run backtracks to; the match ends after that letter run. An `@` with
  no local run or no such dot cannot belong to any match. Character classes
  are a 256-entry bit-flag table.
- Cards: regex replace with `{4}` groups unrolled to `\d\d\d\d`, which
  measured roughly 2.5x faster than the counted quantifiers.

## Verification (local, synthetic data only, no real secrets)

- 80,000 fuzz strings built from tricky pieces (prefixes in words, keys
  inside emails, email glued to a card, double dots, `a@.com`, five card
  groups, non-ASCII next to matches, CR LF, ...) compared against the brief's
  three replace calls: 0 mismatches. A further 80,000 fuzz strings checked
  the email pass alone: 0 mismatches.
- The built `main.ts` was run end-to-end on the brief's sample, a hand-built
  edge-case file, an empty-lines file, an empty file, 250 fuzz files and a
  synthetic 1.8 MB mixed log (JSON / key=value / access / free text, CRLF
  mixed in): 255/255 byte-identical to the reference replaces.

## Benchmark (local VM, in-process medians, synthetic logs)

1.8 MB mixed log, whole transform from the decoded string:

- brief's three replaces (UTF-8): ~26 ms (full pipeline from Buffer ~38 ms)
- this version (latin1): ~6 ms (from Buffer ~6.6-7.2 ms)

Per pass on that log: key regex ~1 ms, email trigger pass ~1 ms vs ~19-21 ms
for the email regex, card regex ~1.5 ms unrolled vs ~4.3 ms with `{4}`.
End-to-end process runs are dominated by Node startup on this VM
(~150-165 ms vs ~177-179 ms for the reference program), so treat the
in-process numbers as the comparison that matters. Absolute numbers will
differ on the grader; the email-pass gap is structural, not tuning noise.
