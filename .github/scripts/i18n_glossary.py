#!/usr/bin/env python3
# Copyright © 2026 Mochisoft OÜ
# SPDX-License-Identifier: AGPL-3.0-only
# This file is part of Mochi, licensed under the GNU AGPL v3 with the
# Mochi Application Interface Exception - see license.txt and license-exception.md.

"""Canonical i18n term policy, shared across the Mochi translation checks.

BRAND holds the brand and protocol identifiers that must appear verbatim, in
Latin script, inside any translation containing them; check-i18n-glossary.py
enforces it. is_keep_english(source) is true when every alphabetic word is a
keep-word - brand nouns, loanwords, colour names - so a standalone brand label
is not a gap while "Mochi server" or "Order shipped" still is.

Each repo's .github/scripts/check-labels.py carries a copy of KEEP_WORDS,
KEEP_ENGLISH and KEEP_LOCALE, because it cannot import across git repos;
sync-mirrors.py generates them from here, so run it after an edit.
clients/android/tools/check-locales.py carries its own copy of BRAND; keep that
in sync. Add a term here only when it is genuinely a loanword in most locales.
"""
import re

# Brand / protocol terms that must survive verbatim inside larger strings.
BRAND = [
    'Mochi',
    'Stripe',
    'GitHub',
    'Pushbullet',
    'ntfy',
    'OAuth',
    'OIDC',
    'PKCE',
    'JWT',
    'SAML',
    'libp2p',
    # Calendar and address-book protocols, formats and the clients the help
    # pages name. Transliterating any of these breaks the instruction.
    'CalDAV',
    'CardDAV',
    'WebDAV',
    'vCard',
    'iCalendar',
    'ICS',
    'DAVx5',
    'Thunderbird',
    # The networks of the federation plan and their protocols, clients and
    # encryption: brand and protocol names kept verbatim in every language.
    'ActivityPub',
    'WebFinger',
    'NodeInfo',
    'Mastodon',
    'Lemmy',
    'Mbin',
    'PieFed',
    'Bluesky',
    'Matrix',
    'Element',
    'XMPP',
    'Jabber',
    'DID',
    'OMEMO',
    'Olm',
    'Megolm',
]

# Brand / product nouns that appear as standalone label values. Not protocol
# terms the glossary guard enforces verbatim inside sentences, but legitimately
# English on their own.
_BRAND_NOUNS = [
    'CRM',
    'Comptroller',
    # The dogfighting app's own name (renamed from Furball). A product name,
    # not the noun - "Air quality" would still be flagged, because the
    # word-level test only exempts a label whose every word is a keep-word.
    'Air',
    'Git',
    'Google',
    # The sign-in and calendar providers a connected account names. "X" is
    # the brand, kept as an exact string; its one-letter keep-word is inert.
    'Apple',
    'Android',
    'Mac',
    'Microsoft',
    'Facebook',
    'X',
    'PayPal',
    'API',
    'URL',
    'ID',
    'P2P',
    'RSS',
    'QR',
    'SGF',
    'PGN',
    'SHA',
]

# Loanwords, colour names and single-word app / feature names that many
# languages keep in English. Leaving one of these untranslated in a locale is
# acceptable and must not fail the completeness gate.
_LOANWORDS = [
    'Apps',
    'Chat',
    'Chess',
    'Disputes',
    'Email',
    'Feeds',
    'Forums',
    'Go',
    'Help',
    'Home',
    'Invitations',
    'Market',
    'Matcha',
    'Mentions',
    'Menu',
    # "Normal" is the same word in many languages (de, es, sv, tr, id, ...);
    # the seeded category label legitimately stays identical there.
    'Normal',
    'Messages',
    # Translated in every full locale, but the correct German and Danish word is
    # the identical loanword, which the identical-means-untranslated heuristics
    # would otherwise flag.
    'Moderation',
    'Notifications',
    'Offline',
    'Replica',
    'Rose',
    'Steel',
    'Teal',
    'Terracotta',
    'Violet',
    'Wiki',
    'Wikis',
    # Identical in French (and a near cognate almost everywhere); the
    # identical form is acceptable, not required - de "Kontakte", fi
    # "Yhteystiedot" stay translated.
    'Contacts',
    # The default address book's name. The same word in es, ca and ro, and
    # the borrowed form in Aymara and Guarani; de "Persönlich", fr
    # "Personnel" stay translated.
    'Personal',
    # "Data" is the same word in af, cs, da, id, ms, sv, sw and others - it
    # is Latin, and most languages borrowed it whole. Same rule as Version
    # and Server below: the identical form is ACCEPTABLE, not required.
    'Data',
    # "Version" is the same word in da, de, fr and sv, and a close cognate
    # elsewhere. Like Normal and Server below, marking it keep-English says
    # the identical form is ACCEPTABLE there, not that a language preferring
    # a native form (fi "Versio", pl "Wersja") should stop using one.
    'Version',
    # "server" is a near-universal loanword (az "serverə", bs "serverom",
    # et "serverisse", de "Server"). Languages that prefer a native form
    # (fr "serveur", es "servidor") still may — keep-words only mark English
    # as *acceptable*, never required. "Mochi server" = brand + loanword.
    'Server',
    # The fediverse is a common noun the languages make their own (es
    # "Fediverso", ru "Федиверс"), so it is acceptable in English, not
    # required verbatim like the network names in BRAND.
    'Fediverse',
    # The vocabulary of the methods the project and CRM templates follow,
    # which engineering and sales software in most Latin-script languages
    # writes as English does (the /locale skill's loanword policy: Jira,
    # Linear and Trello in French, German or Polish say "Sprint", "Backlog",
    # "Epic", "Lead"). Acceptable, not required: fr "Affaire" for a deal and
    # the non-Latin scripts' own words stay.
    'Backlog',
    'Bug',
    'Epic',
    'Feature',
    'Kanban',
    'Lead',
    'Pipeline',
    'Points',
    'Roadmap',
    'Sprint',
    'Story',
    'Ticket',
    'Tickets',
]

# Exact-string allowlist (covers digit-bearing tokens like P2P and any
# explicitly-accepted multi-word phrase added in future).
KEEP_ENGLISH = frozenset(BRAND) | frozenset(_BRAND_NOUNS) | frozenset(_LOANWORDS)

# Word-level allowlist used by is_keep_english. Lowercased, alphabetic only.
KEEP_WORDS = {w.lower() for w in (BRAND + _BRAND_NOUNS + _LOANWORDS) if w.isalpha()}

_WORD = re.compile(r'[A-Za-z]+')


def strip_placeholders(s):
    """Remove every {...} group, including nested ICU constructs.

    A regex stops at the first closing brace, so `{count, plural, one {#m} other
    {#m}}` leaves ` other {#m}}` behind, which then reads as English prose.
    Depth counting is the only way to match nested braces."""
    out = []
    depth = 0
    for c in s:
        if c == '{':
            depth += 1
        elif c == '}':
            if depth:
                depth -= 1
            else:
                out.append(c)   # stray closer: keep it, it is literal text
        elif not depth:
            out.append(c)
    return ''.join(out)


# Cells where the English spelling IS the target language's word, so a value
# equal to the source is finished rather than missing. Scoped to one (locale,
# source) pair each, never to a word: "Interval" is Danish and Czech, but
# Polish wants "Interwał", Turkish "Aralık" and Finnish "Aikaväli", and a
# word-level entry would stop the gate ever asking them. That is why these
# live apart from KEEP_WORDS, which is for brand and protocol terms that stay
# English everywhere.
#
# Add a pair only after checking the word in that language. Everything not
# listed here is still a gap.
KEEP_LOCALE = frozenset({
    ('ca', 'Interval'), ('cs', 'Interval'), ('da', 'Interval'),
    ('id', 'Interval'), ('jv', 'Interval'), ('nl', 'Interval'),
    ('nl-be', 'Interval'), ('ro', 'Interval'), ('sk', 'Interval'),
    ('sl', 'Interval'), ('su', 'Interval'),
    ('da', 'Region'), ('de', 'Region'), ('nb', 'Region'),
    ('nn', 'Region'), ('sv', 'Region'),
    # Polish "region" and the Welsh loanword "tag" are the languages' own words.
    ('pl', 'Region'), ('cy', 'Tag'),
    ('da', 'Type'), ('fr', 'Type'), ('nb', 'Type'), ('nn', 'Type'),
    ('fr', 'Description'), ('fr', 'Notes'), ('sv', 'Information'),
    # "Error" is the Catalan and Spanish word, and the loanword Filipino UI
    # uses; Javanese has "Kesalahan".
    ('ca', 'Error'), ('es', 'Error'), ('es-419', 'Error'), ('tl', 'Error'),
    # Italian, Maltese and Filipino UI keep "Password" (and Filipino
    # "Username") as loanwords, as every catalogue of theirs in the repo does.
    ('it', 'Password'), ('mt', 'Password'), ('tl', 'Password'), ('tl', 'Username'),
    # "Handle", an account's @-name on another network, is the loanword German,
    # Italian and Dutch social-network UI use; "Domain" is the German word and
    # the loanword Filipino UI keeps.
    ('de', 'Handle'), ('it', 'Handle'), ('nl', 'Handle'), ('de', 'Domain'), ('tl', 'Domain'),
    # "Passkey" is the word German, Italian, Javanese, Kurmanji, Oromo and
    # Filipino UI use, as every web catalogue of theirs in the repo does.
    ('de', 'Passkey'), ('it', 'Passkey'), ('jv', 'Passkey'), ('ku', 'Passkey'),
    ('om', 'Passkey'), ('tl', 'Passkey'),
    # The account-provider field labels. Every cell here came from
    # clients/android's own settings catalogue, where the same English source is
    # already translated - so these are the translators' own decisions that the
    # word is identical, not an unfilled cell. "Model" is the same word across
    # the Germanic, Slavic, Romance and Malay families listed; "Name" is
    # identical in German.
    ('af', 'Model'),
    ('az', 'Model'),
    ('bs', 'Model'),
    ('ca', 'Model'),
    ('cs', 'Model'),
    ('cy', 'Model'),
    ('da', 'Model'),
    ('ha', 'Model'),
    ('hr', 'Model'),
    ('id', 'Model'),
    ('jv', 'Model'),
    ('ku', 'Model'),
    ('ms', 'Model'),
    ('nl', 'Model'),
    ('nl-be', 'Model'),
    ('pl', 'Model'),
    ('ro', 'Model'),
    ('si', 'Model'),
    ('sk', 'Model'),
    ('sl', 'Model'),
    ('tk', 'Model'),
    ('tl', 'Model'),
    ('tr', 'Model'),
    ('uz', 'Model'),
    ('lo', 'API key'),
    ('my', 'API key'),
    ('tl', 'API key'),
    ('de', 'Name'),
    # "default" as an account form's model placeholder. Indonesian, Maltese,
    # Quechua and Tagalog all keep the loanword: their own web and Android
    # catalogues already render it "default" in place ("Kont default", "Default
    # na account", "Akun default"). Javanese does translate it, as "standar".
    ('id', 'default'), ('mt', 'default'), ('qu', 'default'), ('tl', 'default'),
    # Yoruba keeps "feed" as a loanword throughout its catalogues, so the bare
    # label is the same word; "Ìjì" (storm) was the mistranslation it replaced.
    ('yo', 'Feed'),
    # Every catalogue of these locales writes "feed" as a loanword (Feedovi,
    # Feednaka, Alle Feeds), so the bare label is the same word.
    ('ay', 'Feed'), ('bs', 'Feed'), ('da', 'Feed'), ('de', 'Feed'), ('es', 'Feed'),
    ('hr', 'Feed'), ('it', 'Feed'), ('jv', 'Feed'), ('ku', 'Feed'), ('mt', 'Feed'),
    ('nl', 'Feed'), ('om', 'Feed'), ('pt', 'Feed'), ('qu', 'Feed'), ('sq', 'Feed'),
    ('su', 'Feed'), ('tl', 'Feed'),
    # The locale's own word, spelt as the English, in every catalogue of it.
    ('ro', 'Calendar'), ('ca', 'Notes'), ('nl', 'Type'), ('nl-be', 'Type'),
    # Loanwords Javanese and Filipino interfaces use; the "Dhaptar" and
    # "Listahan" they replaced mean a list.
    ('jv', 'Listing'), ('tl', 'Listing'), ('tl', 'Verification code'),
    # The project and CRM templates' names, read when the template catalogues
    # came under the gates. "Status" is the word in the Germanic, West and
    # South Slavic, Malay and Filipino catalogues listed; "Deal" the loanword
    # Dutch, Afrikaans, Indonesian, Malay, Maltese and Filipino sales software
    # uses.
    ('af', 'Status'), ('az', 'Status'), ('bs', 'Status'), ('da', 'Status'), ('de', 'Status'),
    ('hr', 'Status'), ('id', 'Status'), ('jv', 'Status'), ('ms', 'Status'), ('mt', 'Status'),
    ('nb', 'Status'), ('nl', 'Status'), ('nn', 'Status'), ('pl', 'Status'), ('su', 'Status'),
    ('sv', 'Status'), ('tl', 'Status'),
    ('af', 'Deal'), ('id', 'Deal'), ('jv', 'Deal'), ('ms', 'Deal'), ('mt', 'Deal'),
    ('nl', 'Deal'), ('su', 'Deal'), ('tl', 'Deal'),
    ('af', 'Deals'), ('mt', 'Deals'), ('nl', 'Deals'),
    # The language's own word, spelt as the English: French Contact, Finance,
    # Services and Question; Dutch Contact, Retail, Checklist, Items and Open;
    # Romanian Contact, Retail and Card; Catalan, Spanish and Italian No; Czech
    # and Slovenian Finance; Nynorsk Open; Afrikaans Medium and Items; Danish,
    # German and Swedish Support; German Board; Indonesian Proposal.
    ('fr', 'Contact'), ('nl', 'Contact'), ('ro', 'Contact'), ('ca', 'No'), ('es', 'No'),
    ('it', 'No'), ('cs', 'Finance'), ('fr', 'Finance'), ('sl', 'Finance'), ('nl', 'Retail'),
    ('ro', 'Retail'), ('af', 'Medium'), ('nl', 'Checklist'), ('da', 'Support'),
    ('de', 'Support'), ('sv', 'Support'), ('af', 'Items'), ('nl', 'Items'), ('de', 'Board'),
    ('ro', 'Card'), ('nl', 'Open'), ('nn', 'Open'), ('fr', 'Services'), ('fr', 'Question'),
    ('id', 'Proposal'), ('nl', 'In review'),
    # Loanwords Filipino, Javanese and Yoruba software keeps.
    ('tl', 'Contact'), ('tl', 'Retail'), ('tl', 'Checklist'), ('tl', 'Board'), ('tl', 'Card'),
    ('tl', 'Sprint board'), ('tl', 'Agile development'), ('jv', 'Checklist'), ('yo', 'Domain'),
})


def is_keep_english(source, locale=None):
    """True when leaving `source` in English is acceptable (not a gap).

    `locale` is optional so a caller that does not know it keeps the older,
    stricter answer: a pair is only ever excused for the locale it names."""
    s = source.strip()
    if s in KEEP_ENGLISH:
        return True
    if locale and (locale, s) in KEEP_LOCALE:
        return True
    words = _WORD.findall(strip_placeholders(s))
    return bool(words) and all(w.lower() in KEEP_WORDS for w in words)


# --- Locale scope -----------------------------------------------------------
#
# An overlay locale translates only what differs from its parent and falls
# through for the rest, so an empty cell there is correct; a full locale must be
# complete. The authority is the Lingui `fallbackLocales` (lib/web's shared
# configuration, or an app's own lingui.config.js), not a hardcoded list - which is how `nn` was silently excluded from every
# gate. `en` and the deliberately sparse `en-us` spelling override appear in no
# fallbackLocales, so both are named here.
_SOURCE_LOCALES = {"en", "en-us"}

_FALLBACK_BLOCK = re.compile(r'fallbackLocales\s*:\s*\{(.*?)\}', re.S)
_FALLBACK_KEY = re.compile(r"'([^']+)'\s*:")
# A value is a locale or a list of them, tried in order; the first is the parent.
_FALLBACK_PAIR = re.compile(r"'([^']+)'\s*:\s*\[?\s*'([^']+)'")


def lingui_configs(root=None):
    """The files that can hold the Lingui fallback map: lib/web's shared
    configuration, which an app's lingui.config.js calls, first, then each
    app's own config, for an app that still lists its map itself."""
    import glob
    import os
    if root is None:
        root = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
    shared = os.path.join(root, "lib", "web", "src", "configuration", "lingui.js")
    apps = sorted(glob.glob(os.path.join(root, "apps", "*", "web", "lingui.config.js")))
    return ([shared] if os.path.isfile(shared) else []) + apps


def overlay_parents(root=None):
    """Each overlay locale and the parent it falls through to, read from Lingui:
    de-ch -> de, es-ar -> es-419, yue -> zh-hk -> zh-hant. The first config to
    name an overlay decides; the apps carry the same map."""
    parents = {}
    for path in lingui_configs(root):
        try:
            with open(path, encoding="utf-8") as handle:
                block = _FALLBACK_BLOCK.search(handle.read())
        except OSError:
            continue
        if block:
            for child, parent in _FALLBACK_PAIR.findall(block.group(1)):
                parents.setdefault(child, parent)
    return parents


def overlay_locales(root=None):
    """Locales that legitimately fall through to a parent, read from Lingui.

    With no readable config this returns the source locales alone, so a missing
    config fails loud rather than silently exempting a locale."""
    found = set()
    for path in lingui_configs(root):
        try:
            with open(path, encoding="utf-8") as handle:
                block = _FALLBACK_BLOCK.search(handle.read())
        except OSError:
            continue
        if block:
            found |= set(_FALLBACK_KEY.findall(block.group(1)))
    return found | _SOURCE_LOCALES


# core/server/labels.go variant_redirects: the regional variants whose nearest
# translated catalogue stripping subtags does not reach. Keep the two in step.
LABEL_REDIRECTS = {"en-ph": "en-us", "zh-hk": "zh-hant", "yue": "zh-hant", "es-ar": "es-419", "nn": "nb"}


def label_fallbacks(locale):
    """The chain core resolves a label through (core/server/labels.go
    language_fallbacks), ending in en: pt-br -> [pt-br, pt, en], es-ar ->
    [es-ar, es-419, es, en], zh-hk -> [zh-hk, zh-hant, zh, en]. A step whose
    catalogue is not installed is passed over at lookup."""
    locale = locale.strip().lower()
    if not locale or locale == "en":
        return ["en"]
    chain = [locale]
    step = LABEL_REDIRECTS.get(locale)
    if step:
        chain.append(step)
    else:
        step = locale
    while "-" in step:
        step = step.rsplit("-", 1)[0]
        if step == "en":
            break
        chain.append(step)
    return chain + ["en"]


def conf_inherits(directory):
    """Locales in a labels directory whose .conf legitimately falls through.

    The .conf layer does NOT use Lingui's declared fallbacks. Core resolves a
    label with language_fallbacks (core/server/labels.go), which strips subtags:
    nl-be -> nl -> en, whatever any lingui.config.js says. So a regional
    catalogue whose parent catalogue is present in the same directory inherits
    every key it does not carry, and requiring it to be complete contradicts the
    resolver - a byte-identical copy of the parent overrides nothing today and
    pins the child to a stale wording the moment the parent is reworded.

    Deliberately narrow: only a locale whose own parent file exists. zh-hans and
    zh-hant have no zh.conf to fall through to, so they stay fully gated.
    """
    import glob
    import os
    present = {os.path.basename(c)[:-5] for c in glob.glob(os.path.join(directory, "*.conf"))}
    return {loc for loc in present if "-" in loc and loc.rsplit("-", 1)[0] in present}


def labels(root=None, app=None):
    """Every directory of .conf label catalogues, sorted: each app's labels/,
    each project or CRM template's templates/<template>/labels/ (whose strings
    become a new project's names in the user's language), and core's. With app,
    only that app's (an app directory such as apps/projects). Every tool that
    reads label catalogues takes its list from here, so none can leave a kind
    of directory out."""
    import glob
    import os
    if root is None:
        root = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
    if app is not None:
        return [d for d in [os.path.join(app, "labels")] + sorted(glob.glob(os.path.join(app, "templates", "*", "labels")))
                if os.path.isdir(d)]
    found = sorted(glob.glob(os.path.join(root, "apps", "*", "labels"))
                   + glob.glob(os.path.join(root, "apps", "*", "templates", "*", "labels")))
    core = os.path.join(root, "core", "server", "labels")
    return [d for d in found if os.path.isdir(d)] + ([core] if os.path.isdir(core) else [])


def label_unit(directory):
    """The unit a labels directory belongs to, as CONF_CONTEXT names it: the
    app's name, "core", or "<app>/<template>" for a template's."""
    import os
    parts = os.path.normpath(directory).split(os.sep)
    if parts[-3:] == ["core", "server", "labels"]:
        return "core"
    if len(parts) >= 4 and parts[-3] == "templates":
        return f"{parts[-4]}/{parts[-2]}"
    return parts[-2]


# --- Android qualifiers -----------------------------------------------------
#
# A web locale and the Android values-* qualifier that holds it, by rule rather
# than by table: a table copied into each tool lost entries (de-ch, es-ar, ...),
# and the tool then wrote to values-de-ch, a directory Android never loads.


def android_qualifier(locale):
    """A web locale's Android qualifier, the part after "values-": fr -> fr,
    de-ch -> de-rCH, es-419 -> b+es+419, zh-hans -> b+zh+Hans. A two-letter
    region takes the r form; a script or a numeric region needs BCP 47's b+."""
    language, *rest = locale.split("-")
    language = language.lower()
    if not rest:
        return language
    if len(rest) == 1 and len(rest[0]) == 2 and rest[0].isalpha():
        return f"{language}-r{rest[0].upper()}"
    return "+".join(["b", language] + [s.title() if len(s) == 4 else s.upper() for s in rest])


def android_locale(qualifier):
    """The web locale of an Android qualifier, with or without "values-":
    b+zh+Hans -> zh-hans, de-rCH -> de-ch."""
    if qualifier.startswith("values-"):
        qualifier = qualifier[len("values-"):]
    if qualifier.startswith("b+"):
        return qualifier[2:].replace("+", "-").lower()
    return re.sub(r"-r([A-Z]{2})$", lambda m: "-" + m.group(1).lower(), qualifier).lower()


# Regional catalogues whose nearest parent is not their bare language, as
# Android resolves them (its LocaleDataTables, built from CLDR's parentLocales):
# a Chinese region falls to its script catalogue, there being no values-zh,
# Macau to Hong Kong first, and Latin American Spanish to es-419 before es. Every
# other region the client carries (de-CH, fr-CA, nl-BE, pt-BR, en-CA, en-US)
# falls to its language. The same table check-locales.py holds.
_LATIN_AMERICA = ("AR", "BO", "BR", "BZ", "CL", "CO", "CR", "CU", "DO", "EC", "GT",
                  "HN", "MX", "NI", "PA", "PE", "PR", "PY", "SV", "US", "UY", "VE")
ANDROID_PARENT = {"zh-rHK": "b+zh+Hant", "zh-rMO": "zh-rHK",
                  "zh-rCN": "b+zh+Hans", "zh-rSG": "b+zh+Hans",
                  **{f"es-r{region}": "b+es+419" for region in _LATIN_AMERICA}}


def android_parent(qualifier):
    """The catalogue an Android qualifier falls through to next, or None for a
    full locale: de-rCH -> de, b+es+419 -> es, es-rAR -> b+es+419, zh-rHK ->
    b+zh+Hant. English ones fall through to values/ itself, which is English:
    "" says so. A script qualifier (b+zh+Hans) has no language catalogue
    beneath it. android_ancestors gives the whole chain."""
    if qualifier.startswith("values-"):
        qualifier = qualifier[len("values-"):]
    if qualifier in ANDROID_PARENT:
        return ANDROID_PARENT[qualifier]
    if qualifier.startswith("b+"):
        language, *rest = qualifier[2:].split("+")
        regional = any(len(s) != 4 for s in rest)
    else:
        language, _, region = qualifier.partition("-r")
        regional = bool(region)
    if language == "en":
        return ""
    return language if regional else None


def android_ancestors(qualifier, present=None):
    """Every catalogue an Android qualifier falls through to before values/,
    nearest first: es-rAR -> [b+es+419, es], zh-rMO -> [zh-rHK, b+zh+Hant],
    de-rCH -> [de]; empty for a full locale and an English one. `present`, the
    qualifiers a module carries, leaves out the ones it lacks, which Android
    passes over for the next."""
    out, seen = [], set()
    parent = android_parent(qualifier)
    while parent and parent not in seen:
        seen.add(parent)
        if present is None or parent in present:
            out.append(parent)
        parent = android_parent(parent)
    return out


def android_overlay(qualifier):
    """Whether an Android catalogue is sparse by design: a regional or English
    one, which holds only what differs from the catalogue it falls through to."""
    return android_parent(qualifier) is not None


# values-* qualifiers that are not locales though they look like one: the UI
# modes tv, car and vr and the HDR mode hdr. The same set check-locales.py holds.
ANDROID_NOT_LOCALE = {"tv", "car", "vr", "hdr"}

# A locale and nothing else: a language, with a region (de-rCH) or in BCP 47's
# b+ form (b+es+419, b+zh+Hant). The same pattern check-locales.py holds.
_ANDROID_LOCALE = re.compile(r"^(?:[a-z]{2,3}(?:-r[A-Z]{2})?|b\+[a-z]{2,3}(?:\+[A-Za-z0-9]{2,8})*)$")


def android_catalogue(qualifier):
    """Whether an Android values-* directory, with or without "values-", is a
    locale's catalogue. Any other configuration qualifier (night, land, v31,
    sw600dp), alone or beside a locale (de-night), names overrides for one
    configuration: its strings are not that locale's translations, and a module
    lacking the directory lacks no locale."""
    if qualifier.startswith("values-"):
        qualifier = qualifier[len("values-"):]
    return bool(_ANDROID_LOCALE.match(qualifier)) and android_locale(qualifier).split("-")[0] not in ANDROID_NOT_LOCALE
