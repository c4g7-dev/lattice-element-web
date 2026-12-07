/*
Copyright 2026 InterCom contributors

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import { firstNotesPicture, notesPictureFile } from "@element-hq/web-shared-components";

/**
 * The picture of the release the app was built as, which "What's new" shows over its notes.
 *
 * The desktop build (apps/desktop/intercom/build.sh) copies the file of docs/images that the
 * first picture of its version's section of the changelog names into the web app, beside a
 * note of which it is: `intercom/whats-new/picture.json`, `{"version": …, "file": …}`. Nothing
 * is loaded from the network: a release that is not the one the app was built as (an update
 * not installed yet, a release that was skipped) or a build without the changelog beside it
 * has no picture, and the dialog shows a band with Lattice's mark instead.
 */
export interface BundledPicture {
    /** e.g. `1.12.36-lattice.21` (`1.12.36-intercom.20` up to that one) */
    version: string;
    /** e.g. `roles.png` */
    file: string;
}

/** Where the build puts the picture and its note, beside the web app's index.html. */
export const BUNDLED_PICTURE_DIR = "intercom/whats-new/";

const VERSION = /^\d+\.\d+\.\d+-(?:lattice|intercom)\.\d+$/;
const FILE = /^[A-Za-z0-9][A-Za-z0-9._-]*\.(?:png|jpe?g|webp|gif)$/i;

/** What the note says, where it says it as the build writes it. */
export function readBundledPicture(note: unknown): BundledPicture | undefined {
    if (!note || typeof note !== "object") return undefined;
    const { version, file } = note as Record<string, unknown>;
    if (typeof version !== "string" || !VERSION.test(version)) return undefined;
    if (typeof file !== "string" || !FILE.test(file)) return undefined;
    return { version, file };
}

let asked: Promise<BundledPicture | undefined> | undefined;

/**
 * The picture the app was built with: read once from the web app's own files. Undefined where
 * the build bundled none.
 */
export function loadBundledPicture(
    fetchNote: (url: string) => Promise<Response> = (url) => fetch(url),
): Promise<BundledPicture | undefined> {
    asked ??= fetchNote(`${BUNDLED_PICTURE_DIR}picture.json`)
        .then((response) => (response.ok ? response.json() : undefined))
        .then(readBundledPicture, () => undefined);
    return asked;
}

/**
 * Forgets the picture that was read; for tests.
 * @knipignore - exported for tests
 */
export function forgetBundledPicture(): void {
    asked = undefined;
}

/**
 * The picture to show over a release's notes: the bundled one, where it is that release's and
 * the file its notes' first picture names, with that picture's alt text.
 */
export function pictureOf(
    release: { version: string; body: string },
    bundled: BundledPicture | undefined,
): { src: string; alt: string } | undefined {
    if (!bundled || release.version !== bundled.version) return undefined;
    const first = firstNotesPicture(release.body);
    if (!first || notesPictureFile(first.url) !== bundled.file) return undefined;
    return { src: `${BUNDLED_PICTURE_DIR}${encodeURIComponent(bundled.file)}`, alt: first.alt };
}
