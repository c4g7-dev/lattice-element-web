/*
Copyright 2026 The InterCom contributors

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

/** The size a picture has, as the browser read it from the file. */
export interface LoadedImageSize {
    naturalWidth: number;
    naturalHeight: number;
}

/** How many pictures are remembered; the ones shown longest ago are forgotten first. */
const MAX_REMEMBERED = 2000;

const loaded = new Map<string, LoadedImageSize>();

/**
 * Remembers that the picture at this URL was loaded and drawn once in this session. A tile drawn
 * again for it (its room opened again) finds it in the browser's cache: it is drawn as it is, without
 * the placeholder that waits for it to load, nor the fade that follows.
 */
export function rememberLoadedImage(url: string | null | undefined, size: LoadedImageSize): void {
    if (!url) return;
    loaded.delete(url);
    loaded.set(url, size);
    if (loaded.size > MAX_REMEMBERED) loaded.delete(loaded.keys().next().value!);
}

/** The size of the picture at this URL, if it was loaded once in this session. */
export function loadedImage(url: string | null | undefined): LoadedImageSize | undefined {
    return url ? loaded.get(url) : undefined;
}

/**
 * For tests: forgets every picture.
 * @knipignore - exported for tests
 */
export function forgetLoadedImages(): void {
    loaded.clear();
}
