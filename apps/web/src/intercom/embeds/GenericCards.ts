/*
Copyright 2026 InterCom contributors

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

/**
 * Cards that say nothing a plain link does not. Some sites give robots, among them the homeserver
 * that makes the previews, a generic page instead of the one linked: TikTok answers every link,
 * short or not, with "TikTok - Make Your Day" and nothing else; Instagram answers a post behind its
 * login with "Instagram" and its logo. Such a card is not shown: the link in the message is enough.
 *
 * The same rule as Lattice for Android's (`GenericLinkPreviews.kt`).
 */

/** What separates a page's title from the site's name or slogan: "Title - Site", "Site | Slogan", "Site: Slogan". */
const TITLE_SEPARATOR = /\s[-–—|·•»]+\s|:\s/u;

/** At most this many words beside the site's name are a slogan ("Make Your Day"), not a page's title. */
export const MAX_SLOGAN_WORDS = 6;

/** The second-level domains under which a site's own name is one label further left: bbc.co.uk. */
const SECOND_LEVEL_DOMAINS = new Set(["co", "com", "org", "net", "gov", "edu", "ac", "or", "ne", "go"]);

/** A name in lower case, letters and digits only: "TikTok", "tiktok" and "Tik-Tok" read the same. */
export function normaliseName(text: string): string {
    return text
        .normalize("NFKD")
        .toLowerCase()
        .replace(/[^\p{L}\p{N}]/gu, "");
}

/** The site's own name in a host: `tiktok` for vm.tiktok.com, `bbc` for www.bbc.co.uk. */
export function hostBrand(host: string): string {
    const labels = host.toLowerCase().split(".").filter(Boolean);
    if (labels.length < 2) return labels[0] ?? "";
    const tld = labels[labels.length - 1];
    const second = labels[labels.length - 2];
    if (labels.length >= 3 && tld.length === 2 && SECOND_LEVEL_DOMAINS.has(second)) return labels[labels.length - 3];
    return second;
}

/** The names a site goes by, normalised: its host's brand, its host, and the name it gives itself. */
function siteNames(link: string, siteName: string | undefined): Set<string> {
    const names = new Set<string>();
    if (URL.canParse(link)) {
        const host = new URL(link).hostname.replace(/^www\./, "");
        names.add(normaliseName(hostBrand(host)));
        names.add(normaliseName(host));
    }
    if (siteName) names.add(normaliseName(siteName));
    names.delete("");
    return names;
}

function wordCount(text: string): number {
    return text.split(/\s+/u).filter((word) => /[\p{L}\p{N}]/u.test(word)).length;
}

/**
 * Whether a title says no more than the site's name does: none, the link itself, or the site's
 * name, alone or beside a short slogan ("TikTok - Make Your Day", "Log in • Instagram"). A page's
 * own title beside the site's name ("The harbour's new lights go on this weekend - Harbour News")
 * is longer than a slogan.
 *
 * @param title - the card's title
 * @param link - the link the card is for
 * @param siteName - the name the site gives itself, or the link's host
 */
export function isGenericTitle(title: string | undefined, link: string, siteName?: string): boolean {
    const text = title?.trim() ?? "";
    if (!text || text === link) return true;
    const names = siteNames(link, siteName);
    if (names.has(normaliseName(text))) return true;
    const parts = text.split(TITLE_SEPARATOR);
    if (parts.length < 2) return false;
    const named = parts.findIndex((part) => names.has(normaliseName(part)));
    if (named < 0) return false;
    return wordCount(parts.filter((_, index) => index !== named).join(" ")) <= MAX_SLOGAN_WORDS;
}

/** What the rule reads of a card. */
export interface GenericCardFields {
    link: string;
    siteName?: string;
    title?: string;
    description?: string;
    /** A large picture is the page's own; a small one may well be the site's logo */
    image?: { layout: "large" | "small" };
    /** Set when the card plays a video */
    video?: unknown;
}

/**
 * Whether a card says nothing a plain link does not: it plays no video, has no description, no
 * large picture (a small one is most likely the site's logo), and its title says no more than the
 * site's name (see {@link isGenericTitle}).
 */
export function isGenericCard(card: GenericCardFields): boolean {
    if (card.video) return false;
    if (card.description?.trim()) return false;
    if (card.image?.layout === "large") return false;
    return isGenericTitle(card.title, card.link, card.siteName);
}

/** Whether the site's name only repeats the title ("Instagram" over "Instagram"): it is then left out. */
export function repeatsTitle(siteName: string, title: string): boolean {
    const name = normaliseName(siteName);
    return name !== "" && name === normaliseName(title);
}
