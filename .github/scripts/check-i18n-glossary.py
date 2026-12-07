#!/usr/bin/env python3
# Copyright © 2026 Mochisoft OÜ
# SPDX-License-Identifier: AGPL-3.0-only
# This file is part of Mochi, licensed under the GNU AGPL v3 with the
# Mochi Application Interface Exception - see license.txt and license-exception.md.

"""Glossary brand-term guard: every brand term the English source carries must
appear verbatim, in Latin script, in each translation. Covers web PO catalogs and
.conf labels (apps, templates, core); the Android catalogues are held to the
same rule by clients/android/tools/check-locales.py, the one gate the Android
build runs. Exits non-zero on any violation.

Usage: check-i18n-glossary.py [--check] [path ...]   (defaults to apps/ and core/)

Allowlist an intentional transliteration in a .conf catalogue with a trailing
`# i18n-glossary-ok: <reason>` on the offending line. PO entries have no
allowlist: Lingui regenerates the catalogue on extraction, so a comment there
would not survive, and the brand term stays verbatim in every translation.
"""
import argparse
import os
import re
import sys
from pathlib import Path

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from i18n_glossary import BRAND as GLOSSARY  # noqa: E402

REPO = Path(__file__).resolve().parents[2]
GATE = 'check-i18n-glossary'

# A comment marker with a reason. A bare token anywhere on the line must not
# suppress the check.
ALLOW = re.compile(r'#.*i18n-glossary-ok:\s*\S')

# GLOSSARY (brand/protocol terms that must appear verbatim) is imported from
# i18n_glossary.py above so it is shared with conf-refresh.py's residue gate.
# Generic technical terms (URL, HTTP, JSON, API) are deliberately not brand
# terms — many languages translate them naturally (Icelandic "Slóð" for URL).

# Substring matching, not word-boundary: Python's \b treats non-Latin letters as
# \w, so "URLは" or "Stripe까지" would not match. The glossary is small enough that
# a term inside a longer word is not a realistic false positive.
GLOSSARY_PATTERNS = [(term, re.compile(re.escape(term))) for term in GLOSSARY]


# PO file entry parser. Captures msgid + msgstr, multi-line tolerant.
PO_ENTRY = re.compile(
    r'msgid\s+(?P<msgid>"(?:[^"\\]|\\.)*"(?:\n"(?:[^"\\]|\\.)*")*)\n'
    r'msgstr\s+(?P<msgstr>"(?:[^"\\]|\\.)*"(?:\n"(?:[^"\\]|\\.)*")*)',
    re.M,
)


def parse_po_string(s):
    """Decode a possibly-multiline PO quoted string."""
    parts = re.findall(r'"((?:[^"\\]|\\.)*)"', s)
    return ''.join(parts).replace('\\n', '\n').replace('\\"', '"').replace('\\\\', '\\')


# The decoded text of each raw PO msgid and the glossary terms it holds. One
# English source recurs in every locale catalogue of its app, about a hundred
# of them, and decoding it and testing every term against it each time was
# most of the gate's run: 17-26 s of every make gates.
TERMS = {}


def source_terms(raw):
    """(msgid, [(term, pattern), ...]) for a raw PO msgid: its decoded text and
    the glossary terms it contains, worked out once per distinct source."""
    found = TERMS.get(raw)
    if found is None:
        msgid = parse_po_string(raw)
        present = [(term, pat) for term, pat in GLOSSARY_PATTERNS if pat.search(msgid)] if msgid else []
        found = TERMS[raw] = (msgid, present)
    return found


def check_po(path):
    """Yield (line, msgid, msgstr, missing_terms) for each violating PO entry."""
    try:
        text = path.read_text(errors='replace')
    except (OSError, UnicodeDecodeError):
        return
    for m in PO_ENTRY.finditer(text):
        msgid, present = source_terms(m.group('msgid'))
        # Most sources name no brand term, and their translation is not read.
        if not present:
            continue
        msgstr = parse_po_string(m.group('msgstr'))
        if not msgstr:
            continue
        missing = [term for term, pat in present if not pat.search(msgstr)]
        if missing:
            line = text[:m.start()].count('\n') + 1
            yield line, msgid, msgstr, missing


def parse_conf_lines(text):
    """Yield (line_no, key, value) for each translatable line of a .conf file."""
    for n, line in enumerate(text.splitlines(), 1):
        s = line.strip()
        if not s or s.startswith('#') or s.startswith('['):
            continue
        if '=' not in line:
            continue
        key, _, value = line.partition('=')
        yield n, key.strip(), value.strip(), line


def check_conf(path, en_values):
    try:
        text = path.read_text(errors='replace')
    except (OSError, UnicodeDecodeError):
        return
    for n, key, value, raw_line in parse_conf_lines(text):
        if ALLOW.search(raw_line):
            continue
        en_val = en_values.get(key)
        if not en_val:
            continue
        missing = []
        for term, pat in GLOSSARY_PATTERNS:
            if pat.search(en_val) and not pat.search(value):
                missing.append(term)
        if missing:
            yield n, key, value, missing


def conf_files_to_check(roots):
    """Yield (en_path, locale_path) for each conf bundle: apps/<app>/labels,
    apps/<app>/templates/<t>/labels, and core/server/labels."""
    seen_dirs = set()
    for root in roots:
        for en in Path(root).rglob('labels/en.conf'):
            label_dir = en.parent
            if label_dir in seen_dirs:
                continue
            seen_dirs.add(label_dir)
            for loc in label_dir.glob('*.conf'):
                if loc.stem == 'en':
                    continue
                yield en, loc


def po_files_to_check(roots):
    """Yield each per-locale PO file under apps/*/web/src/locales/<lang>/messages.po."""
    for root in roots:
        for po in Path(root).rglob('web/src/locales/*/messages.po'):
            # Skip en/en-US base catalogs
            locale = po.parent.name
            if locale in ('en', 'en-US'):
                continue
            yield po




def resolve(paths, defaults):
    """Roots to scan: the given paths, a relative one anchored at the repo root
    so a run from an app directory scans the same tree as one from the root;
    else the defaults. Every named path must exist - a flag or a typo that
    became a "path" used to scan nothing and pass."""
    if not paths:
        return list(defaults)
    roots = [Path(p) if Path(p).is_absolute() else REPO / p for p in paths]
    missing = [str(p) for p in roots if not p.exists()]
    if missing:
        raise FileNotFoundError(', '.join(missing))
    return roots


def main(argv):
    parser = argparse.ArgumentParser(prog=GATE)
    parser.add_argument('--check', action='store_true',
                        help='accepted for parity with the other gates; a finding fails either way')
    parser.add_argument('paths', nargs='*')
    args = parser.parse_args(argv[1:])
    try:
        roots = resolve(args.paths, [REPO / 'apps', REPO / 'core'])
    except FileNotFoundError as e:
        print(f'{GATE}: no such path: {e}', file=sys.stderr)
        return 2

    violations_conf = []
    violations_po = []
    scanned = 0

    for en, loc in conf_files_to_check(roots):
        scanned += 1
        en_text = en.read_text(errors='replace')
        en_values = {k: v for _, k, v, _ in parse_conf_lines(en_text)}
        for n, key, value, missing in check_conf(loc, en_values):
            violations_conf.append((loc, n, key, value, missing))

    for po in po_files_to_check(roots):
        scanned += 1
        for line, msgid, msgstr, missing in check_po(po):
            violations_po.append((po, line, msgid, msgstr, missing))

    if scanned == 0:
        print(f'{GATE}: scanned 0 files - nothing was checked', file=sys.stderr)
        return 2
    print(f'{GATE}: scanned {scanned} files', file=sys.stderr)

    if violations_conf:
        print(f'Server-label glossary violations ({len(violations_conf)}):')
        for path, n, key, value, missing in violations_conf[:50]:
            rel = path.relative_to(REPO) if path.is_relative_to(REPO) else path
            terms = ', '.join(missing)
            print(f'  {rel}:{n} [{key}] missing {terms}: {value[:80]}')
        if len(violations_conf) > 50:
            print(f'  ... {len(violations_conf) - 50} more')
        print()

    if violations_po:
        print(f'Web PO glossary violations ({len(violations_po)}):')
        for path, line, msgid, msgstr, missing in violations_po[:50]:
            rel = path.relative_to(REPO) if path.is_relative_to(REPO) else path
            terms = ', '.join(missing)
            print(f'  {rel}:{line} missing {terms}: {msgstr[:80]}')
            print(f'      en: {msgid[:80]}')
        if len(violations_po) > 50:
            print(f'  ... {len(violations_po) - 50} more')
        print()

    return 1 if (violations_conf or violations_po) else 0


if __name__ == '__main__':
    sys.exit(main(sys.argv))
