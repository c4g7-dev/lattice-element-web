/*
 * Copyright 2026 InterCom contributors
 *
 * SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
 * Please see LICENSE files in the repository root for full details.
 */

/**
 * What "What's new" shows of a release's notes: the short list under its `### Highlights`, or,
 * for a release without one, the bold lead and the first sentence of each of its bullets. Also
 * the release's picture, the first one of its notes, which the desktop build bundles.
 *
 * The rules are those of the Android app (spec: "Lattice What's new, v2"), so that both show the
 * same items of the same notes:
 * - A highlight is a list item under `### Highlights` that matches {@link HIGHLIGHT}:
 *   `- <New|Improved|Fixed> · **<Title.>** <One sentence.>`, its lines joined with a space where
 *   it goes on over several. Items that do not match are left out.
 * - `### Details` and everything after it are never shown.
 * - Without highlights, every bullet of the notes (not those under another bullet) before
 *   `### Details` is an item: its bold lead is the title, and the first sentence of what follows
 *   the text under it, at most {@link CHANGE_MAX_LENGTH} characters.
 * - A title is shown without its closing full stop or colon.
 */

import { type NotesInline, NOTES_MAX_LENGTH, parseNotesInline } from "./releaseNotes";

/** The sections of the highlights, in the order they are shown. */
export type HighlightCategory = "new" | "improved" | "fixed";

/** One item of the highlights. */
export interface ReleaseHighlight {
    category: HighlightCategory;
    /** As plain text, without its closing full stop */
    title: string;
    /** The sentence under the title; empty where there is none */
    text: NotesInline[];
}

/** One item of the notes of a release without highlights: a bullet's lead and first sentence. */
export interface ReleaseChange {
    /** The bullet's bold lead, as plain text without its closing full stop or colon; absent where it has none */
    title?: string;
    /** The first sentence after the lead (of the whole bullet where it has none) */
    text: NotesInline[];
}

/** What "What's new" shows of a release's notes. */
export type ReleaseHighlights =
    | { kind: "highlights"; items: ReleaseHighlight[] }
    | { kind: "changes"; items: ReleaseChange[] };

/** A highlight, once its lines are joined. */
export const HIGHLIGHT = /^- (New|Improved|Fixed) · \*\*(.+?)\*\*\s*(.*)$/;

/** The most of a sentence of a release without highlights that is shown; a longer one is cut at a word. */
export const CHANGE_MAX_LENGTH = 200;

const CATEGORIES: Record<string, HighlightCategory> = { New: "new", Improved: "improved", Fixed: "fixed" };

const HIGHLIGHTS_HEADING = /^###[ \t]+Highlights[ \t]*$/;
const DETAILS_HEADING = /^###[ \t]+Details[ \t]*$/;
const ANY_HEADING = /^\s{0,3}#{1,6}[ \t]/;
const FENCE = /^\s{0,3}(```|~~~)/;
/** An item of a list at the left edge: the items of the changelog's own lists */
const BULLET = /^[-*+][ \t]+\S/;
/** An item of a list under an item */
const NESTED_ITEM = /^\s+(?:[-*+]|\d{1,9}[.)])[ \t]/;
/** A bold lead: `**Lead.** what follows` */
const LEAD = /^(?:\*\*(.+?)\*\*|__(.+?)__)(.*)$/;
/** Words that end with a full stop without ending the sentence */
const ABBREVIATION = /(?:^|[\s(])(?:e\.g|i\.e|etc|vs|cf|approx|incl)\.$/i;
/** What may close a sentence after its full stop: a quote or a bracket */
const CLOSING = /["'”’)\]]/;

/** The notes as lines, without those of code blocks, up to `### Details`. */
function shownLines(markdown: string): string[] {
    const lines = String(markdown ?? "")
        .slice(0, NOTES_MAX_LENGTH)
        .replace(/\r\n?/g, "\n")
        .split("\n");
    const out: string[] = [];
    let fence: string | undefined;
    for (const line of lines) {
        const open = FENCE.exec(line);
        if (fence) {
            if (open && open[1] === fence) fence = undefined;
            continue;
        }
        if (open) {
            fence = open[1];
            continue;
        }
        if (DETAILS_HEADING.test(line)) break;
        out.push(line);
    }
    return out;
}

/**
 * The items of the lists among `lines` that start at the left edge, each as one line: the lines
 * that carry it on (indented, up to an empty line or an item under it) are joined to it with a
 * space.
 */
function bullets(lines: string[]): string[] {
    const items: string[] = [];
    let current: string[] | undefined;
    const end = (): void => {
        if (current) items.push(current.join(" "));
        current = undefined;
    };
    for (const line of lines) {
        if (BULLET.test(line)) {
            end();
            current = [line.trimEnd()];
        } else if (current && line.trim() && /^\s/.test(line) && !NESTED_ITEM.test(line)) {
            current.push(line.trim());
        } else {
            // An empty line, an item under this one, a heading or a paragraph: the item's first paragraph is over
            end();
        }
    }
    end();
    return items;
}

/** The text of runs, as it reads. */
function plainText(runs: NotesInline[]): string {
    return runs
        .map((run) => run.text)
        .join("")
        .trim();
}

/** A title without its closing full stop or colon. */
function titleOf(markdown: string): string {
    return plainText(parseNotesInline([markdown])).replace(/\s*[.:]$/, "");
}

/** The highlights among the lines under `### Highlights`, up to the next heading. */
function highlightsOf(lines: string[]): ReleaseHighlight[] {
    const start = lines.findIndex((line) => HIGHLIGHTS_HEADING.test(line));
    if (start < 0) return [];
    const after = lines.slice(start + 1);
    const next = after.findIndex((line) => ANY_HEADING.test(line));
    const items: ReleaseHighlight[] = [];
    for (const item of bullets(next < 0 ? after : after.slice(0, next))) {
        const match = HIGHLIGHT.exec(item);
        if (!match) continue;
        const title = titleOf(match[2]);
        if (!title) continue;
        items.push({ category: CATEGORIES[match[1]], title, text: parseNotesInline([match[3]]) });
    }
    return items;
}

/**
 * Where the first sentence of `text` ends: after the full stop, question or exclamation mark (and
 * a quote or bracket that closes with it) that a space and a word that is not in lower case
 * follow. Marks inside code do not end it, nor do those of "e.g." and the like.
 * @returns the length of the first sentence; the whole text where it is one sentence
 */
export function firstSentenceLength(text: string, isCode: (index: number) => boolean = () => false): number {
    for (let i = 0; i < text.length; i++) {
        if (!".!?".includes(text[i]) || isCode(i)) continue;
        let end = i + 1;
        while (end < text.length && CLOSING.test(text[end])) end++;
        if (end >= text.length) return text.length;
        // "0.29.0", "e.g. a" and "etc. Then" go on
        const next = /^\s+(\S)/.exec(text.slice(end));
        if (!next || /\p{Ll}/u.test(next[1]) || ABBREVIATION.test(text.slice(0, i + 1))) continue;
        return end;
    }
    return text.length;
}

/** The first `length` characters of runs; with "…" after them where `ellipsis`. */
function cutRuns(runs: NotesInline[], length: number, ellipsis: boolean): NotesInline[] {
    const out: NotesInline[] = [];
    let left = length;
    for (const run of runs) {
        if (left <= 0) break;
        out.push(run.text.length <= left ? run : { ...run, text: run.text.slice(0, left) });
        left -= run.text.length;
    }
    const last = out[out.length - 1];
    if (last) {
        out[out.length - 1] = { ...last, text: last.text.trimEnd() };
        if (!out[out.length - 1].text) out.pop();
    }
    if (ellipsis) {
        const tail = out[out.length - 1];
        if (tail && !tail.code) out[out.length - 1] = { ...tail, text: `${tail.text}…` };
        else out.push({ text: "…" });
    }
    return out;
}

/** The first sentence of runs, at most {@link CHANGE_MAX_LENGTH} characters, cut at a word where it is longer. */
function firstSentence(runs: NotesInline[]): NotesInline[] {
    const text = runs.map((run) => run.text).join("");
    const code: boolean[] = runs.flatMap((run) => Array.from({ length: run.text.length }, () => !!run.code));
    const length = firstSentenceLength(text, (i) => code[i]);
    if (length <= CHANGE_MAX_LENGTH) return cutRuns(runs, length, false);
    const space = text.lastIndexOf(" ", CHANGE_MAX_LENGTH);
    return cutRuns(runs, space > CHANGE_MAX_LENGTH / 2 ? space : CHANGE_MAX_LENGTH, true);
}

/** Runs with their first letter in upper case, unless it is code: the sentence after a lead that ran on. */
function capitalised(runs: NotesInline[]): NotesInline[] {
    const [first, ...rest] = runs;
    if (!first || first.code || !/^\p{Ll}/u.test(first.text)) return runs;
    return [{ ...first, text: first.text[0].toUpperCase() + first.text.slice(1) }, ...rest];
}

/** A bullet of a release without highlights as an item: its lead and first sentence. */
function changeOf(item: string): ReleaseChange | undefined {
    const body = item.replace(/^[-*+][ \t]+/, "");
    const lead = LEAD.exec(body);
    if (lead) {
        const title = titleOf(lead[1] ?? lead[2]);
        // What follows a lead that runs on ("**Toasts go under a dialog**, as under …") without its comma
        const rest = lead[3].replace(/^[\s,;:–—-]+/, "");
        const text = capitalised(firstSentence(parseNotesInline([rest])));
        if (title) return { title, text };
        if (text.length) return { text };
        return undefined;
    }
    const text = firstSentence(parseNotesInline([body]));
    return text.length ? { text } : undefined;
}

/**
 * What "What's new" shows of a release's notes (the Markdown of its section of the changelog):
 * its highlights where it has any, else a lead and a sentence of each of its bullets. See the
 * top of this file for the rules.
 */
export function parseReleaseHighlights(markdown: string): ReleaseHighlights {
    const lines = shownLines(markdown);
    const highlights = highlightsOf(lines);
    if (highlights.length) return { kind: "highlights", items: highlights };
    const changes = bullets(lines)
        .map(changeOf)
        .filter((change): change is ReleaseChange => change !== undefined);
    return { kind: "changes", items: changes };
}

/** The first picture of the notes: `![alt](address)`. */
const PICTURE = /!\[([^\]]*)\]\(\s*<?([^\s)>]+)>?(?:\s+"[^"]*")?\s*\)/;
/** A picture of the repository's docs/images, as the changelog links it, and nothing else */
const DOCS_IMAGE = /\/docs\/images\/([A-Za-z0-9][A-Za-z0-9._-]*\.(?:png|jpe?g|webp|gif))$/i;

/** The first picture of a release's notes, with what its alt text says. */
export interface NotesPicture {
    url: string;
    alt: string;
}

/** The first picture of a release's notes (outside code), or undefined where it has none. */
export function firstNotesPicture(markdown: string): NotesPicture | undefined {
    let fence: string | undefined;
    for (const line of String(markdown ?? "")
        .slice(0, NOTES_MAX_LENGTH)
        .split(/\r?\n/)) {
        const open = FENCE.exec(line);
        if (fence) {
            if (open && open[1] === fence) fence = undefined;
            continue;
        }
        if (open) {
            fence = open[1];
            continue;
        }
        const picture = PICTURE.exec(line);
        if (picture) return { url: picture[2], alt: picture[1].trim() };
    }
    return undefined;
}

/**
 * The file in the repository's docs/images that a picture's address names, e.g. `roles.png` for
 * `https://raw.githubusercontent.com/c4g7-dev/InterCom/v1.12.36-intercom.20/docs/images/roles.png`:
 * the file the desktop build bundles. Undefined for any other address.
 */
export function notesPictureFile(url: string): string | undefined {
    let path: string;
    try {
        const parsed = new URL(url);
        if (parsed.protocol !== "https:") return undefined;
        path = parsed.pathname;
    } catch {
        return undefined;
    }
    return DOCS_IMAGE.exec(path)?.[1];
}
