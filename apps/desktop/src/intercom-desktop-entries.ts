/*
Copyright 2026 InterCom contributors

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

/*
 * Lattice, on Linux: the desktop entries written for the app before it was renamed still call it
 * "InterCom" in the launcher. Two of them can be there:
 *
 *  - the launcher entry, `intercom.desktop` in ~/.local/share/applications ($XDG_DATA_HOME). The
 *    tar.gz has none: people write it themselves when they unpack the app. Its file name is the
 *    app id the windows carry (`desktopName` in package.json: the Wayland app_id and the X11
 *    WM_CLASS are both `intercom`), so it keeps that name.
 *  - the autostart entry the app writes when "Start automatically after system login" is on
 *    (auto-launch.ts), ~/.config/autostart/intercom.desktop, named after the program file. It
 *    says "Name=intercom" and "Comment=intercomstartup script".
 *
 * At every start the app puts the new name into the ones it finds, and with it a short description
 * and the window class that matches. Only what was written for the old name is changed: a Name or
 * Comment somebody chose stays, and so do Exec, Icon, MimeType and everything else. Nothing is made
 * where there is no entry, and no file is renamed or moved.
 */

import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";

/** What a desktop entry for the app says about it. */
export interface DesktopEntryValues {
    /** Name: the name people see */
    name: string;
    /** GenericName: what kind of app it is; not set in an autostart entry */
    genericName?: string;
    /** Comment: one short line about it, a launcher's second line */
    comment: string;
    /** StartupWMClass: the class (and app_id) of the app's windows; not set in an autostart entry */
    startupWMClass?: string;
}

export const GENERIC_NAME = "Messenger";

/** What the app was called in entries before the rename: the product name, and the program file. */
const FORMER_NAME = /^intercom$/i;
/** What entries said about it: build.json's descriptions, the hand-written one, Element's GenericName. */
const FORMER_COMMENTS = new Set(
    [
        "Matrix client based on Element",
        "A Matrix client based on Element",
        "InterCom: a Matrix client based on Element",
        "Lattice: a Matrix client based on Element",
    ].map((s) => s.toLowerCase()),
);
/** auto-launch's Comment: the program file's name and "startup script", without a space */
const AUTO_LAUNCH_COMMENT = /^\S*startup script$/i;
const FORMER_GENERIC_NAMES = new Set(["matrix client"]);
/** The window class an entry written for the app may name: the old one ("InterCom"), or the brand. */
const FORMER_WM_CLASS = /^(intercom|lattice)$/i;

const GROUP = /^\s*\[(.*)\]\s*$/;
const KEY_VALUE = /^([A-Za-z0-9-]+)(\[[^\]]*\])?\s*=\s?(.*)$/;

/** Text for a desktop entry's string value: backslashes and line breaks escaped, as the spec has it. */
function escapeValue(value: string): string {
    return value.replace(/\\/g, "\\\\").replace(/\n/g, "\\n").replace(/\r/g, "\\r").replace(/\t/g, "\\t");
}

/**
 * The entry with the new values where it had the old ones; the same text where nothing is to change
 * (or the text is no desktop entry). Every other line stays as it was, comments and order included.
 */
export function updateDesktopEntry(text: string, values: DesktopEntryValues): string {
    const eol = text.includes("\r\n") ? "\r\n" : "\n";
    const lines = text.split(/\r?\n/);
    let group: string | undefined;
    let inEntry = false;
    let entryEnd = -1; // the line after the last key of [Desktop Entry]
    const seen = new Set<string>();
    let changed = false;

    for (let i = 0; i < lines.length; i++) {
        const groupMatch = GROUP.exec(lines[i]);
        if (groupMatch) {
            group = groupMatch[1];
            // The spec: the first group is [Desktop Entry]; a second one of that name is not looked at
            inEntry = group === "Desktop Entry" && entryEnd === -1;
            if (inEntry) entryEnd = i + 1;
            continue;
        }
        if (!inEntry) continue;
        const kv = KEY_VALUE.exec(lines[i]);
        if (!kv) continue;
        entryEnd = i + 1;
        const [, key, locale = "", rawValue] = kv;
        const value = rawValue.trim();
        if (!locale) seen.add(key);
        let next: string | undefined;
        switch (key) {
            case "Name":
                if (FORMER_NAME.test(value)) next = values.name;
                break;
            case "Comment":
                if (FORMER_COMMENTS.has(value.toLowerCase()) || AUTO_LAUNCH_COMMENT.test(value)) next = values.comment;
                break;
            case "GenericName":
                if (values.genericName && FORMER_GENERIC_NAMES.has(value.toLowerCase())) next = values.genericName;
                break;
            case "StartupWMClass":
                if (!locale && values.startupWMClass && FORMER_WM_CLASS.test(value)) next = values.startupWMClass;
                break;
        }
        if (next !== undefined && next !== value) {
            lines[i] = `${key}${locale}=${escapeValue(next)}`;
            changed = true;
        }
    }
    if (entryEnd === -1) return text;

    // What an entry for the app is to say and does not say at all, after its last line
    const missing: string[] = [];
    if (values.genericName && !seen.has("GenericName")) missing.push(`GenericName=${escapeValue(values.genericName)}`);
    if (!seen.has("Comment")) missing.push(`Comment=${escapeValue(values.comment)}`);
    if (values.startupWMClass && !seen.has("StartupWMClass")) {
        missing.push(`StartupWMClass=${escapeValue(values.startupWMClass)}`);
    }
    if (missing.length > 0) {
        lines.splice(entryEnd, 0, ...missing);
        changed = true;
    }
    return changed ? lines.join(eol) : text;
}

export type RefreshOutcome = "absent" | "current" | "updated" | "failed";

/**
 * Puts the new values into the entry at `file`, if there is one and it has any of the old ones.
 * Written beside it and moved over it, so that a launcher never reads half a file; where it is a
 * link, the file it points to is written.
 */
export async function refreshDesktopEntry(file: string, values: DesktopEntryValues): Promise<RefreshOutcome> {
    let text: string;
    try {
        text = await fs.readFile(file, "utf8");
    } catch (e) {
        if ((e as NodeJS.ErrnoException).code === "ENOENT") return "absent";
        console.log(`Lattice: could not read the desktop entry ${file}`, e);
        return "failed";
    }
    const updated = updateDesktopEntry(text, values);
    if (updated === text) return "current";
    try {
        const target = await fs.realpath(file);
        const { mode } = await fs.stat(target);
        const temporary = path.join(path.dirname(target), `.${path.basename(target)}.lattice-${process.pid}`);
        try {
            await fs.writeFile(temporary, updated, { mode: mode & 0o7777 });
            await fs.rename(temporary, target);
        } catch (e) {
            await fs.rm(temporary, { force: true });
            throw e;
        }
        console.log(`Lattice: the desktop entry ${file} now calls the app ${values.name}`);
        return "updated";
    } catch (e) {
        console.log(`Lattice: could not update the desktop entry ${file}`, e);
        return "failed";
    }
}

export interface DesktopEntryPlaces {
    /** The home directory */
    home: string;
    /** $XDG_DATA_HOME, if set */
    xdgDataHome?: string;
    /** The file name of the launcher entry, the app's `desktopName` (intercom.desktop) */
    desktopName: string;
    /** The program file, which auto-launch names the autostart entry after */
    execPath: string;
}

/** Where the launcher entry is looked for: $XDG_DATA_HOME/applications, ~/.local/share/applications without it. */
export function launcherEntryPath(places: DesktopEntryPlaces): string {
    const dataHome =
        places.xdgDataHome && path.isAbsolute(places.xdgDataHome)
            ? places.xdgDataHome
            : path.join(places.home, ".local", "share");
    return path.join(dataHome, "applications", places.desktopName);
}

/** Where auto-launch writes the autostart entry: always ~/.config/autostart, named after the program file. */
export function autostartEntryPath(places: Pick<DesktopEntryPlaces, "home" | "execPath">): string {
    return path.join(places.home, ".config", "autostart", `${path.basename(places.execPath)}.desktop`);
}

/** The values for the app's entries: its name, description and window class. */
export function entryValues(brand: string, description: string, desktopName: string): DesktopEntryValues {
    return {
        name: brand,
        genericName: GENERIC_NAME,
        comment: description,
        startupWMClass: desktopName.replace(/\.desktop$/, ""),
    };
}

/** The autostart entry: the app's name and description; no launcher lists it, nor matches windows to it. */
export async function refreshAutostartEntry(
    places: Pick<DesktopEntryPlaces, "home" | "execPath">,
    values: DesktopEntryValues,
): Promise<RefreshOutcome> {
    return refreshDesktopEntry(autostartEntryPath(places), { name: values.name, comment: values.comment });
}

/** Both entries, as the app starts. */
export async function refreshDesktopEntries(
    places: DesktopEntryPlaces,
    values: DesktopEntryValues,
): Promise<{ launcher: RefreshOutcome; autostart: RefreshOutcome }> {
    const [launcher, autostart] = await Promise.all([
        refreshDesktopEntry(launcherEntryPath(places), values),
        refreshAutostartEntry(places, values),
    ]);
    return { launcher, autostart };
}

/** The places of this install, from the environment. */
export function desktopEntryPlaces(desktopName: string): DesktopEntryPlaces {
    return {
        home: os.homedir(),
        xdgDataHome: process.env.XDG_DATA_HOME,
        desktopName,
        execPath: process.execPath,
    };
}
