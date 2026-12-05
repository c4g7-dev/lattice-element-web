/*
 * Copyright 2026 InterCom contributors
 *
 * SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
 * Please see LICENSE files in the repository root for full details.
 */

import { describe, expect, it } from "vitest";

import {
    CHANGE_MAX_LENGTH,
    firstNotesPicture,
    firstSentenceLength,
    HIGHLIGHT,
    notesPictureFile,
    parseReleaseHighlights,
} from "./releaseHighlights";

const PICTURE = "https://raw.githubusercontent.com/c4g7-dev/InterCom/v1.12.36-intercom.20/docs/images/roles.png";

/** A section of the changelog as the spec writes it */
const SECTION = [
    `![The member list with roles](${PICTURE})`,
    "",
    "<sub>The real list with made-up people.</sub>",
    "",
    "### Highlights",
    "",
    "- New · **Roles with colours.** Names take the colour of a member's highest role.",
    "- New · **Roles in the member list.** Admins and moderators get groups of their own.",
    "- Improved · **Smoother screen share for big calls.** The server's budget is shared fairly.",
    "- Fixed · **The tray at login.** Lattice no longer opens its window after an update.",
    "",
    "### Details",
    "",
    "- **Roles.** The long bullet, as today. It says much more.",
    "- New · **Not a highlight.** It is under Details.",
].join("\n");

describe("parseReleaseHighlights", () => {
    it("reads the highlights of a section in the order they come, each in its category", () => {
        expect(parseReleaseHighlights(SECTION)).toEqual({
            kind: "highlights",
            items: [
                {
                    category: "new",
                    title: "Roles with colours",
                    text: [{ text: "Names take the colour of a member's highest role." }],
                },
                {
                    category: "new",
                    title: "Roles in the member list",
                    text: [{ text: "Admins and moderators get groups of their own." }],
                },
                {
                    category: "improved",
                    title: "Smoother screen share for big calls",
                    text: [{ text: "The server's budget is shared fairly." }],
                },
                {
                    category: "fixed",
                    title: "The tray at login",
                    text: [{ text: "Lattice no longer opens its window after an update." }],
                },
            ],
        });
    });

    it("matches the spec's line exactly: the three categories in English, a middle dot, a bold title", () => {
        expect(HIGHLIGHT.exec("- Fixed · **A.** B.")?.slice(1)).toEqual(["Fixed", "A.", "B."]);
        expect(HIGHLIGHT.exec("- Improved · **Only a title.**")?.slice(1)).toEqual(["Improved", "Only a title.", ""]);
        for (const line of [
            "- new · **Lower case.** No.",
            "- Added · **Another category.** No.",
            "- New - **A hyphen, not a middle dot.** No.",
            "- New · Roles with colours. No bold title.",
            "* New · **Another bullet.** No.",
            "  - New · **Indented.** No.",
            "- Neu · **Übersetzt.** Nein.",
        ]) {
            expect(HIGHLIGHT.test(line)).toBe(false);
        }
    });

    it("leaves out the lines that do not match, and keeps marks in the sentence", () => {
        const notes = [
            "### Highlights",
            "",
            "- New · **Roles.** Set with `/role` or in *Settings*.",
            "- Something else entirely.",
            "- Changed · **Not a category.** Left out.",
            "Some words that are no item.",
            "- Fixed · **[Linked title](https://example.org).** See [the docs](https://example.org/docs).",
        ].join("\n");
        expect(parseReleaseHighlights(notes)).toEqual({
            kind: "highlights",
            items: [
                {
                    category: "new",
                    title: "Roles",
                    text: [
                        { text: "Set with " },
                        { text: "/role", code: true },
                        { text: " or in " },
                        { text: "Settings", emphasis: true },
                        { text: "." },
                    ],
                },
                {
                    category: "fixed",
                    title: "Linked title",
                    text: [{ text: "See " }, { text: "the docs", href: "https://example.org/docs" }, { text: "." }],
                },
            ],
        });
    });

    it("joins a highlight that goes on over several lines, as the changelog wraps them", () => {
        const notes = [
            "### Highlights",
            "",
            "- Improved · **Smoother screen share for big calls.** The server's budget is shared",
            "  fairly between the people who watch.",
            "- Fixed · **Only a title.**",
        ].join("\n");
        expect(parseReleaseHighlights(notes)).toEqual({
            kind: "highlights",
            items: [
                {
                    category: "improved",
                    title: "Smoother screen share for big calls",
                    text: [{ text: "The server's budget is shared fairly between the people who watch." }],
                },
                { category: "fixed", title: "Only a title", text: [] },
            ],
        });
    });

    it("reads the highlights only up to the next heading, and never what is under Details", () => {
        const notes = [
            "### Highlights",
            "- New · **Shown.** Yes.",
            "### Details",
            "- New · **Under Details.** No.",
            "### Highlights",
            "- New · **A second list, after Details.** No.",
        ].join("\n");
        const shown = parseReleaseHighlights(notes);
        expect(shown.kind).toBe("highlights");
        expect(shown.items.map((item) => item.title)).toEqual(["Shown"]);

        const another = ["### Highlights", "- New · **Shown.** Yes.", "### More", "- New · **Not shown.** No."];
        expect(parseReleaseHighlights(another.join("\n")).items.map((item) => item.title)).toEqual(["Shown"]);
    });

    it("needs the heading as the spec writes it", () => {
        for (const heading of ["## Highlights", "#### Highlights", "### Highlights of the release", "### highlights"]) {
            expect(parseReleaseHighlights(`${heading}\n\n- New · **Roles.** Colours.`).kind).toBe("changes");
        }
        expect(parseReleaseHighlights("### Highlights  \n\n- New · **Roles.** Colours.").kind).toBe("highlights");
    });

    it("does not read lists in code blocks", () => {
        const notes = ["```md", "### Highlights", "- New · **In code.** No.", "```", "- **A change.**"].join("\n");
        expect(parseReleaseHighlights(notes)).toEqual({
            kind: "changes",
            items: [{ title: "A change", text: [] }],
        });
    });

    describe("a section without highlights", () => {
        it("gives the bold lead and the first sentence of each bullet", () => {
            const notes = [
                "![A picture](https://example.org/a.png)",
                "",
                "<sub>Its caption.</sub>",
                "",
                "- **Voice activity or push to talk.** Settings → Voice & Video and the call's audio settings",
                "  have the same voice settings. A change in one shows in the other.",
                "  - **Voice activity** (the default) sends the microphone only while you speak.",
                "- **Noise suppression Off, Standard or Strong.** *Strong* is RNNoise 0.2, which takes out",
                "  keyboards, fans and voices in the background. It runs in a worker of its own.",
                "- **Toasts go under a dialog or menu of the call**, as under the app's own dialogs.",
                "- **A tidier update card:** a title that is never cut off, e.g. on a small screen. And more.",
                "- Started in the tray at login, Lattice stays there. It installs an update on launch.",
                "",
                "Checked: the unit tests. Not checked: the app was not started.",
            ].join("\n");
            expect(parseReleaseHighlights(notes)).toEqual({
                kind: "changes",
                items: [
                    {
                        title: "Voice activity or push to talk",
                        text: [
                            {
                                text: "Settings → Voice & Video and the call's audio settings have the same voice settings.",
                            },
                        ],
                    },
                    {
                        title: "Noise suppression Off, Standard or Strong",
                        text: [
                            { text: "Strong", emphasis: true },
                            {
                                text: " is RNNoise 0.2, which takes out keyboards, fans and voices in the background.",
                            },
                        ],
                    },
                    {
                        title: "Toasts go under a dialog or menu of the call",
                        text: [{ text: "As under the app's own dialogs." }],
                    },
                    {
                        title: "A tidier update card",
                        text: [{ text: "A title that is never cut off, e.g. on a small screen." }],
                    },
                    { text: [{ text: "Started in the tray at login, Lattice stays there." }] },
                ],
            });
        });

        it("stops at Details there too, and gives nothing for notes without bullets", () => {
            expect(parseReleaseHighlights("- **Before.** Yes.\n\n### Details\n\n- **After.** No.")).toEqual({
                kind: "changes",
                items: [{ title: "Before", text: [{ text: "Yes." }] }],
            });
            expect(parseReleaseHighlights("Just a paragraph.\n\n| a | b |\n| --- | --- |")).toEqual({
                kind: "changes",
                items: [],
            });
            expect(parseReleaseHighlights("")).toEqual({ kind: "changes", items: [] });
        });

        it("falls back to the bullets when the Highlights list has none that match", () => {
            const notes = ["### Highlights", "", "- **Roles with colours.** A line without its category."];
            expect(parseReleaseHighlights(notes.join("\n"))).toEqual({
                kind: "changes",
                items: [{ title: "Roles with colours", text: [{ text: "A line without its category." }] }],
            });
        });

        it("cuts a long first sentence at a word", () => {
            const long = `- **Lattice Server**, your own server ${"with many parts ".repeat(20)}and an end. Then more.`;
            const [item] = parseReleaseHighlights(long).items;
            expect(item.title).toBe("Lattice Server");
            const text = item.text.map((run) => run.text).join("");
            // At the last space before the limit
            expect(text).toBe(`Your own server ${"with many parts ".repeat(11)}with…`);
            expect(text.length).toBeLessThanOrEqual(CHANGE_MAX_LENGTH + 1);
        });
    });
});

describe("firstSentenceLength", () => {
    it("ends a sentence at a full stop, question or exclamation mark that a new sentence follows", () => {
        expect(firstSentenceLength("One. Two.")).toBe(4);
        expect(firstSentenceLength("Is it? Yes.")).toBe(6);
        expect(firstSentenceLength('He said "go." Then left.')).toBe(13);
        expect(firstSentenceLength("Only one sentence.")).toBe(18);
        expect(firstSentenceLength("No mark at all")).toBe(14);
    });

    it("goes on over versions, abbreviations, lower case and code", () => {
        expect(firstSentenceLength("Based on 1.12.36 and 0.29.0. Next.")).toBe(28);
        expect(firstSentenceLength("Keys, e.g. F13, work. Next.")).toBe(21);
        expect(firstSentenceLength("Ends with etc. and then. Next.")).toBe(24);
        expect(firstSentenceLength("Run it. Not code.", (i) => i === 6)).toBe(17);
    });
});

describe("the release's picture", () => {
    it("is the first picture of the notes, with its alt text", () => {
        expect(firstNotesPicture(SECTION)).toEqual({ url: PICTURE, alt: "The member list with roles" });
        const table = [
            "| One | Two |",
            "| --- | --- |",
            "| ![First](https://example.org/1.png) | ![Second](https://example.org/2.png) |",
        ].join("\n");
        expect(firstNotesPicture(table)).toEqual({ url: "https://example.org/1.png", alt: "First" });
        expect(firstNotesPicture('![ Spaced ]( <https://example.org/a.png> "A title" )')).toEqual({
            url: "https://example.org/a.png",
            alt: "Spaced",
        });
        expect(firstNotesPicture("```\n![In code](https://example.org/c.png)\n```\n- No picture")).toBeUndefined();
        expect(firstNotesPicture("- No picture, only a [link](https://example.org/a.png)")).toBeUndefined();
    });

    it("names a file of the repository's docs/images and nothing else", () => {
        expect(notesPictureFile(PICTURE)).toBe("roles.png");
        expect(
            notesPictureFile("https://github.com/c4g7-dev/InterCom/blob/main/docs/images/server-budget.png?raw=1"),
        ).toBe("server-budget.png");
        expect(notesPictureFile("https://example.org/docs/images/a-b_c.2.JPEG")).toBe("a-b_c.2.JPEG");
        for (const url of [
            "http://raw.githubusercontent.com/c4g7-dev/InterCom/v1/docs/images/roles.png",
            "https://raw.githubusercontent.com/c4g7-dev/InterCom/v1/docs/images/brand/lattice.svg",
            "https://raw.githubusercontent.com/c4g7-dev/InterCom/v1/docs/images/roles.svg",
            "https://raw.githubusercontent.com/c4g7-dev/InterCom/v1/images/roles.png",
            "https://raw.githubusercontent.com/c4g7-dev/InterCom/v1/docs/images/..%2Froles.png",
            "https://raw.githubusercontent.com/c4g7-dev/InterCom/v1/docs/images/.hidden.png",
            "docs/images/roles.png",
            "not a url",
        ]) {
            expect(notesPictureFile(url)).toBeUndefined();
        }
    });
});
