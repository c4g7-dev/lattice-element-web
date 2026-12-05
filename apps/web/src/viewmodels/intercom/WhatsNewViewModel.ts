/*
Copyright 2026 InterCom contributors

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import {
    BaseViewModel,
    parseReleaseHighlights,
    type WhatsNewSection,
    type WhatsNewViewActions,
    type WhatsNewViewSnapshot,
} from "@element-hq/web-shared-components";

import { getUserLanguage } from "../../i18n/settings";
import { RELEASES_URL, type UpdaterReleaseNotes } from "../../intercom/updater/Updater";
import { type BundledPicture, pictureOf } from "../../intercom/updater/BundledPicture";

interface Props {
    /** The notes of the releases to show, newest first: the newest is shown, the others are rows that open */
    notes: UpdaterReleaseNotes[];
    /** The picture the app was built with; see BundledPicture.ts */
    picture?: BundledPicture;
    /** The language the day is written in; the app's by default */
    language?: string;
    /** "Got it" or Close */
    onDismiss: () => void;
}

/** The highlights' sections in the order they are shown. */
const ORDER = ["new", "improved", "fixed"] as const;

/**
 * The sections of a release's notes: its highlights under New, Improved and Fixed (empty ones
 * left out), or for notes without highlights a lead and a sentence of each bullet under "What
 * changed".
 */
export function whatsNewSections(body: string): WhatsNewSection[] {
    const read = parseReleaseHighlights(body);
    if (read.kind === "changes") {
        return read.items.length ? [{ category: "changes", items: read.items }] : [];
    }
    return ORDER.map((category) => ({
        category,
        items: read.items.filter((item) => item.category === category).map(({ title, text }) => ({ title, text })),
    })).filter((section) => section.items.length > 0);
}

/**
 * The day a release was published, e.g. "5 December 2026", in the app's language (English as
 * Lattice writes it, the day first, where the language is plain "en"), in the time zone of the
 * computer. Undefined where GitHub's time is not known or cannot be read.
 */
export function formatReleaseDate(published: string | undefined, language: string): string | undefined {
    if (!published) return undefined;
    const time = Date.parse(published);
    if (Number.isNaN(time)) return undefined;
    const options: Intl.DateTimeFormatOptions = { day: "numeric", month: "long", year: "numeric" };
    try {
        return new Intl.DateTimeFormat(language === "en" ? "en-GB" : language, options).format(time);
    } catch {
        // A language the browser does not know
        return new Intl.DateTimeFormat("en-GB", options).format(time);
    }
}

/**
 * "What's new": the newest release's picture (when the app was built with it), its version and
 * day, and its highlights; the releases before it that the update brought too, each a row that
 * opens it; and its page on GitHub. Everything is read once from the notes it is given.
 */
export class WhatsNewViewModel extends BaseViewModel<WhatsNewViewSnapshot, Props> implements WhatsNewViewActions {
    public constructor(props: Props) {
        const [newest, ...earlier] = props.notes;
        super(props, {
            version: newest?.version ?? "",
            date: formatReleaseDate(newest?.date, props.language ?? getUserLanguage()),
            picture: newest ? pictureOf(newest, props.picture) : undefined,
            sections: newest ? whatsNewSections(newest.body) : [],
            earlier: earlier.map((release) => ({
                version: release.version,
                sections: whatsNewSections(release.body),
                expanded: false,
            })),
            releaseUrl: newest?.url || RELEASES_URL,
        });
    }

    public onToggleEarlier = (version: string): void => {
        this.snapshot.merge({
            earlier: this.snapshot.current.earlier.map((release) =>
                release.version === version ? { ...release, expanded: !release.expanded } : release,
            ),
        });
    };

    public onDismiss = (): void => {
        this.props.onDismiss();
    };
}
