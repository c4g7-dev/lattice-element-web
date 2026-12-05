/*
Copyright 2026 InterCom contributors

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import { describe, expect, it, vi } from "vitest";

import { formatReleaseDate, whatsNewSections, WhatsNewViewModel } from "./WhatsNewViewModel";
import { RELEASES_URL, type UpdaterReleaseNotes } from "../../intercom/updater/Updater";

const V20 = "1.12.36-intercom.20";
const V19 = "1.12.36-intercom.19";
const V18 = "1.12.35-intercom.18";
const page = (version: string): string => `https://github.com/c4g7-dev/InterCom/releases/tag/v${version}`;
const picture = (version: string, file: string): string =>
    `https://raw.githubusercontent.com/c4g7-dev/InterCom/v${version}/docs/images/${file}`;

const NOTES_20 = [
    `![The member list with roles](${picture(V20, "roles.png")})`,
    "",
    "<sub>Made-up people.</sub>",
    "",
    "### Highlights",
    "",
    "- Fixed · **A gap under the composer.** It no longer jumps.",
    "- New · **Roles with colours.** Names take the colour of a member's highest role.",
    "- New · **Roles in the member list.** Admins and moderators get groups of their own.",
    "",
    "### Details",
    "",
    "- **Roles.** The long notes.",
].join("\n");

const NOTES_19 = [
    `![The share dialog](${picture(V19, "server-budget.png")})`,
    "",
    "- **The server's budget for calls.** Lattice Server publishes it. And more.",
    "- The attachment tray's tests run in Playwright.",
].join("\n");

const RELEASES: UpdaterReleaseNotes[] = [
    { version: V20, body: NOTES_20, url: page(V20), date: "2026-12-05T18:04:11Z" },
    { version: V19, body: NOTES_19, url: page(V19), date: "2026-12-01T10:00:00Z" },
    { version: V18, body: "- **Voice activity.** Settings.", url: page(V18) },
];

describe("whatsNewSections", () => {
    it("puts the highlights under New, Improved and Fixed in that order and leaves out empty ones", () => {
        expect(whatsNewSections(NOTES_20)).toEqual([
            {
                category: "new",
                items: [
                    {
                        title: "Roles with colours",
                        text: [{ text: "Names take the colour of a member's highest role." }],
                    },
                    {
                        title: "Roles in the member list",
                        text: [{ text: "Admins and moderators get groups of their own." }],
                    },
                ],
            },
            {
                category: "fixed",
                items: [{ title: "A gap under the composer", text: [{ text: "It no longer jumps." }] }],
            },
        ]);
    });

    it("puts the changes of notes without highlights under What changed", () => {
        expect(whatsNewSections(NOTES_19)).toEqual([
            {
                category: "changes",
                items: [
                    { title: "The server's budget for calls", text: [{ text: "Lattice Server publishes it." }] },
                    { text: [{ text: "The attachment tray's tests run in Playwright." }] },
                ],
            },
        ]);
        expect(whatsNewSections("No list at all.")).toEqual([]);
    });
});

describe("formatReleaseDate", () => {
    it("writes the day in the app's language, in English with the day first", () => {
        expect(formatReleaseDate("2026-12-05T12:00:00Z", "en")).toBe("5 December 2026");
        expect(formatReleaseDate("2026-12-05T12:00:00Z", "en-GB")).toBe("5 December 2026");
        expect(formatReleaseDate("2026-12-05T12:00:00Z", "en-US")).toBe("December 5, 2026");
        expect(formatReleaseDate("2026-12-05T12:00:00Z", "de")).toBe("5. Dezember 2026");
    });

    it("leaves the day out where it is not known, and falls back to English for a language it does not know", () => {
        expect(formatReleaseDate(undefined, "en")).toBeUndefined();
        expect(formatReleaseDate("", "en")).toBeUndefined();
        expect(formatReleaseDate("soon", "en")).toBeUndefined();
        expect(formatReleaseDate("2026-12-05T12:00:00Z", "not a language!")).toBe("5 December 2026");
    });
});

describe("WhatsNewViewModel", () => {
    const vmOf = (
        notes: UpdaterReleaseNotes[],
        picture?: { version: string; file: string },
    ): { vm: WhatsNewViewModel; onDismiss: ReturnType<typeof vi.fn> } => {
        const onDismiss = vi.fn();
        return { vm: new WhatsNewViewModel({ notes, picture, language: "en", onDismiss }), onDismiss };
    };

    it("shows the newest release with its day, its bundled picture and its page", () => {
        const { vm } = vmOf(RELEASES, { version: V20, file: "roles.png" });
        const snapshot = vm.getSnapshot();
        expect(snapshot).toMatchObject({
            version: V20,
            date: "5 December 2026",
            picture: { src: "intercom/whats-new/roles.png", alt: "The member list with roles" },
            releaseUrl: page(V20),
        });
        expect(snapshot.sections.map((section) => section.category)).toEqual(["new", "fixed"]);
    });

    it("shows no picture where the app was built without this release's", () => {
        // An update that is offered: the app has the picture of the release it runs, not of this one
        expect(vmOf(RELEASES, { version: V19, file: "server-budget.png" }).vm.getSnapshot().picture).toBeUndefined();
        // Another file than the notes name
        expect(vmOf(RELEASES, { version: V20, file: "other.png" }).vm.getSnapshot().picture).toBeUndefined();
        // A build without the changelog beside it
        expect(vmOf(RELEASES).vm.getSnapshot().picture).toBeUndefined();
    });

    it("shows the releases before it as closed rows, each opened and closed on its own", () => {
        const { vm } = vmOf(RELEASES);
        const listener = vi.fn();
        vm.subscribe(listener);
        expect(vm.getSnapshot().earlier).toEqual([
            { version: V19, sections: whatsNewSections(NOTES_19), expanded: false },
            {
                version: V18,
                sections: [
                    { category: "changes", items: [{ title: "Voice activity", text: [{ text: "Settings." }] }] },
                ],
                expanded: false,
            },
        ]);
        vm.onToggleEarlier(V19);
        expect(vm.getSnapshot().earlier.map((release) => release.expanded)).toEqual([true, false]);
        vm.onToggleEarlier(V18);
        vm.onToggleEarlier(V19);
        expect(vm.getSnapshot().earlier.map((release) => release.expanded)).toEqual([false, true]);
        expect(listener).toHaveBeenCalledTimes(3);
        // A release that is not there changes nothing
        vm.onToggleEarlier("1.0.0-intercom.1");
        expect(vm.getSnapshot().earlier.map((release) => release.expanded)).toEqual([false, true]);
    });

    it("has no rows for a single release, and no day where none is known", () => {
        const { vm } = vmOf([RELEASES[2]]);
        expect(vm.getSnapshot()).toMatchObject({ version: V18, earlier: [], releaseUrl: page(V18) });
        expect(vm.getSnapshot().date).toBeUndefined();
    });

    it("leads to all releases where a release has no page, and is put away with its action", () => {
        const { vm, onDismiss } = vmOf([{ version: V20, body: NOTES_20, url: "" }]);
        expect(vm.getSnapshot().releaseUrl).toBe(RELEASES_URL);
        vm.onDismiss();
        expect(onDismiss).toHaveBeenCalledTimes(1);
    });
});
