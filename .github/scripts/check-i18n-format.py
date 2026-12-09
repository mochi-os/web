#!/usr/bin/env python3
# Copyright © 2026 Mochisoft OÜ
# SPDX-License-Identifier: AGPL-3.0-only
# This file is part of Mochi, licensed under the GNU AGPL v3 with the
# Mochi Application Interface Exception - see license.txt and license-exception.md.

"""Locale-aware formatting audit for Mochi web code: flags TS/TSX that bypasses
`useFormat()` from `@mochi/web` - .toFixed(...), .toLocaleString,
.toLocaleDateString, .toLocaleTimeString, Intl.DateTimeFormat / NumberFormat /
RelativeTimeFormat / ListFormat / PluralRules (with or without `new`), and
imports of moment, date-fns, dayjs or luxon. Also flags Intl.DisplayNames,
whose replacement is `nativeName()` rather than a formatter. Exits non-zero on
any hit.

Allowlist with `// i18n-format-ok: <reason>` at the end of the line or on the
line above (Prettier moves a long call onto a line of its own). The files that
wire up the formatters themselves are skipped, recognised by their path inside
the @mochi/web package, so a worktree or copy of lib/web skips them too.
"""
import argparse
import json
import re
import sys
from pathlib import Path

REPO = Path(__file__).resolve().parents[2]
GATE = 'check-i18n-format'

# The marker must sit inside a line comment and carry a reason. A bare token,
# or one inside a string, a URL or a variable name, must not suppress the check.
ALLOW = re.compile(r'//.*i18n-format-ok:\s*\S')

PATTERNS = [
    (re.compile(r'\.toFixed\('), 'toFixed'),
    (re.compile(r'\.toLocaleString\b'), 'toLocaleString'),
    (re.compile(r'\.toLocaleDateString\b'), 'toLocaleDateString'),
    (re.compile(r'\.toLocaleTimeString\b'), 'toLocaleTimeString'),
    # Callable without new, and every Intl formatter the format hook wraps.
    # Reading the browser's time zone (Intl.DateTimeFormat().resolvedOptions())
    # formats nothing.
    (re.compile(r'\bIntl\.(DateTimeFormat|NumberFormat|RelativeTimeFormat|ListFormat|PluralRules)\b'
                r'(?!\s*\(\s*\)\s*\.\s*resolvedOptions\b)'),
     'Intl.*Format'),
    # Intl.DisplayNames ships data for only a subset of tags and returns a
    # lowercase autonym where it has any, so a bare call renders "français"
    # beside the picker's "Français" and the English exonym for the rest.
    # nativeName() from @mochi/web consults an autonym table first.
    (re.compile(r'Intl\.DisplayNames\b'), 'Intl.DisplayNames'),
    (re.compile(r'\bmoment\('), 'moment()'),
    (re.compile(r'''(?:\bfrom\s+|\bimport\s*\(\s*|\brequire\s*\(\s*|^\s*import\s+)['"](?:moment|date-fns|dayjs|luxon)(?:/[^'"]*)?['"]'''),
     'date library'),
]

INFRA_FILES = {
    # The autonym table's own fallback: nativeName is what every other caller
    # is meant to use, so this is the one place Intl.DisplayNames belongs.
    'lib/web/src/components/language-picker.tsx',
    'lib/web/src/hooks/use-format.ts',
    'lib/web/src/lib/locale-format.ts',
    'lib/web/src/context/locale-provider.tsx',
    'lib/web/src/context/i18n-provider.tsx',
}

SKIP_DIRS = {'node_modules', 'dist', '.next', 'build'}

LIBRARY = 'lib/web/'

# Tests format numbers to compare them, and never ship a string to a user.
TEST_FILE = re.compile(r'\.(test|spec)\.tsx?$')


def allowed(lines, index, start):
    """Whether the hit at lines[index], column start, carries the marker: on
    its line, in the comment lines directly above it, or on a later line of
    the same call up to its closing parenthesis (Prettier puts a long call's
    arguments, and a trailing comment, on lines of their own)."""
    if ALLOW.search(lines[index]):
        return True
    above = index - 1
    while above >= 0 and lines[above].strip().startswith('//'):
        if ALLOW.search(lines[above]):
            return True
        above -= 1
    rest = lines[index][start:]
    depth = rest.count('(') - rest.count(')')
    following = index + 1
    while depth > 0 and following < len(lines) and following <= index + 8:
        if ALLOW.search(lines[following]):
            return True
        depth += lines[following].count('(') - lines[following].count(')')
        following += 1
    return False


def infrastructure(path):
    """Whether a file is one of INFRA_FILES: its path inside the nearest
    package holding it, when that package is @mochi/web, is the entry's path
    inside lib/web. So lib/web in the monorepo, a worktree of it, or a copy
    under any other root is judged alike."""
    for directory in path.parents:
        manifest = directory / 'package.json'
        if not manifest.is_file():
            continue
        try:
            name = json.loads(manifest.read_text(encoding='utf-8')).get('name')
        except (OSError, ValueError):
            return False
        if name != '@mochi/web':
            return False
        inside = path.relative_to(directory).as_posix()
        return any(entry == LIBRARY + inside for entry in INFRA_FILES)
    return False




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
        roots = resolve(args.paths, [REPO / 'lib/web/src'] + sorted((REPO / 'apps').glob('*/web/src')))
    except FileNotFoundError as e:
        print(f'{GATE}: no such path: {e}', file=sys.stderr)
        return 2

    issues = []
    scanned = 0
    for src in roots:
        for ext in ('*.ts', '*.tsx'):
            for path in src.rglob(ext):
                if any(s in path.parts for s in SKIP_DIRS):
                    continue
                rel = path.relative_to(REPO) if path.is_relative_to(REPO) else path
                if infrastructure(path) or TEST_FILE.search(path.name):
                    continue
                try:
                    text = path.read_text(errors='replace')
                except OSError:
                    continue
                scanned += 1
                lines = text.splitlines()
                for n, line in enumerate(lines, 1):
                    if line.strip().startswith('//'):
                        continue
                    for pat, kind in PATTERNS:
                        match = pat.search(line)
                        if match:
                            if not allowed(lines, n - 1, match.start()):
                                issues.append((rel, n, kind, line.strip()[:120]))
                            break

    if scanned == 0:
        print(f'{GATE}: scanned 0 files - nothing was checked', file=sys.stderr)
        return 2
    print(f'{GATE}: scanned {scanned} files', file=sys.stderr)

    if issues:
        print(f'Locale-aware formatting violations ({len(issues)}):')
        for rel, n, kind, snippet in issues:
            print(f'  {rel}:{n} [{kind}] {snippet}')
        print('  -> use useFormat() from @mochi/web (formatNumber / formatDate / formatTime / formatDateTime)')
        print('  -> or add a trailing `// i18n-format-ok: <reason>` if intentional')
        return 1
    return 0


if __name__ == '__main__':
    sys.exit(main(sys.argv))
