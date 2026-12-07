/*
Copyright 2026 InterCom contributors

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
    autostartEntryPath,
    type DesktopEntryPlaces,
    entryValues,
    launcherEntryPath,
    refreshDesktopEntries,
    refreshDesktopEntry,
    updateDesktopEntry,
} from "./intercom-desktop-entries.js";

const VALUES = entryValues("Lattice", "Chat, voice and video, built on Matrix", "intercom.desktop");

/** The entry written by hand for the tar.gz before the rename, as the README described it */
const OLD_LAUNCHER_ENTRY = `[Desktop Entry]
Name=InterCom
Comment=Matrix client based on Element
Exec=/home/ada/.local/bin/intercom %u
Icon=/home/ada/.local/opt/intercom/resources/build/icon.png
Type=Application
Terminal=false
Categories=Network;InstantMessaging;Chat;
StartupWMClass=InterCom
MimeType=x-scheme-handler/com.c4g7.intercom;x-scheme-handler/intercom;
`;

/** What auto-launch writes, named after the program file */
const OLD_AUTOSTART_ENTRY = `[Desktop Entry]
Type=Application
Version=1.0
Name=intercom
Comment=intercomstartup script
Exec=/home/ada/.local/opt/intercom/intercom --hidden
StartupNotify=false
Terminal=false`;

describe("updateDesktopEntry", () => {
    it("gives an entry from before the rename the new name, a description and the windows' class", () => {
        expect(updateDesktopEntry(OLD_LAUNCHER_ENTRY, VALUES)).toBe(`[Desktop Entry]
Name=Lattice
Comment=Chat, voice and video, built on Matrix
Exec=/home/ada/.local/bin/intercom %u
Icon=/home/ada/.local/opt/intercom/resources/build/icon.png
Type=Application
Terminal=false
Categories=Network;InstantMessaging;Chat;
StartupWMClass=intercom
MimeType=x-scheme-handler/com.c4g7.intercom;x-scheme-handler/intercom;
GenericName=Messenger
`);
    });

    it("leaves an entry that is up to date as it is, so that it is not written at every start", () => {
        const current = updateDesktopEntry(OLD_LAUNCHER_ENTRY, VALUES);
        expect(updateDesktopEntry(current, VALUES)).toBe(current);
    });

    it("keeps a name, a description and a class somebody chose", () => {
        const own = `[Desktop Entry]
Name=Chat
GenericName=Matrix
Comment=Work chat
Exec=intercom
StartupWMClass=something-else
`;
        expect(updateDesktopEntry(own, VALUES)).toBe(own);
    });

    it("renames the app in translations too, and keeps comments, blank lines and other groups", () => {
        const entry = `# written by hand
[Desktop Entry]
Name=InterCom
Name[de]=InterCom
Comment=InterCom: a Matrix client based on Element
GenericName=Matrix Client
Exec=intercom %U

[Desktop Action New]
Name=InterCom
Exec=intercom --new
`;
        expect(updateDesktopEntry(entry, VALUES)).toBe(`# written by hand
[Desktop Entry]
Name=Lattice
Name[de]=Lattice
Comment=Chat, voice and video, built on Matrix
GenericName=Messenger
Exec=intercom %U
StartupWMClass=intercom

[Desktop Action New]
Name=InterCom
Exec=intercom --new
`);
    });

    it("gives the autostart entry the app's name and description, and nothing a launcher needs", () => {
        expect(updateDesktopEntry(OLD_AUTOSTART_ENTRY, { name: "Lattice", comment: VALUES.comment })).toBe(
            `[Desktop Entry]
Type=Application
Version=1.0
Name=Lattice
Comment=Chat, voice and video, built on Matrix
Exec=/home/ada/.local/opt/intercom/intercom --hidden
StartupNotify=false
Terminal=false`,
        );
    });

    it("keeps Windows line ends, and leaves what is no desktop entry alone", () => {
        const crlf = updateDesktopEntry(OLD_LAUNCHER_ENTRY.replace(/\n/g, "\r\n"), VALUES);
        expect(crlf).toContain("\r\nName=Lattice\r\n");
        expect(crlf.endsWith("\r\nGenericName=Messenger\r\n")).toBe(true);
        expect(crlf.replace(/\r\n/g, "")).not.toContain("\n");
        expect(updateDesktopEntry("Name=InterCom\n", VALUES)).toBe("Name=InterCom\n");
        expect(updateDesktopEntry("", VALUES)).toBe("");
    });
});

describe("refreshing the entries in a home directory", () => {
    let home: string;
    let places: DesktopEntryPlaces;

    beforeEach(() => {
        home = fs.mkdtempSync(path.join(os.tmpdir(), "lattice-entries-"));
        places = { home, desktopName: "intercom.desktop", execPath: "/opt/lattice-test/intercom" };
        vi.spyOn(console, "log").mockImplementation(() => {});
    });

    afterEach(() => {
        fs.rmSync(home, { recursive: true, force: true });
        vi.restoreAllMocks();
    });

    function write(file: string, text: string, mode = 0o644): void {
        fs.mkdirSync(path.dirname(file), { recursive: true });
        fs.writeFileSync(file, text, { mode });
    }

    it("looks where launchers and auto-launch do", () => {
        expect(launcherEntryPath(places)).toBe(path.join(home, ".local/share/applications/intercom.desktop"));
        expect(launcherEntryPath({ ...places, xdgDataHome: "/srv/data" })).toBe(
            "/srv/data/applications/intercom.desktop",
        );
        // The spec: a relative XDG_DATA_HOME is ignored
        expect(launcherEntryPath({ ...places, xdgDataHome: "data" })).toBe(
            path.join(home, ".local/share/applications/intercom.desktop"),
        );
        expect(autostartEntryPath(places)).toBe(path.join(home, ".config/autostart/intercom.desktop"));
    });

    it("updates both entries of an install from before the rename, under their own file names", async () => {
        const launcher = launcherEntryPath(places);
        const autostart = autostartEntryPath(places);
        write(launcher, OLD_LAUNCHER_ENTRY, 0o755);
        write(autostart, OLD_AUTOSTART_ENTRY);

        expect(await refreshDesktopEntries(places, VALUES)).toEqual({ launcher: "updated", autostart: "updated" });

        expect(fs.readFileSync(launcher, "utf8")).toContain(
            "Name=Lattice\nComment=Chat, voice and video, built on Matrix\n",
        );
        expect(fs.readFileSync(launcher, "utf8")).toContain("StartupWMClass=intercom\n");
        expect(fs.readFileSync(launcher, "utf8")).toContain("Exec=/home/ada/.local/bin/intercom %u\n");
        expect(fs.statSync(launcher).mode & 0o777).toBe(0o755);
        const autostartText = fs.readFileSync(autostart, "utf8");
        expect(autostartText).toContain("Name=Lattice\nComment=Chat, voice and video, built on Matrix\n");
        expect(autostartText).toContain("Exec=/home/ada/.local/opt/intercom/intercom --hidden\n");
        expect(autostartText).not.toContain("StartupWMClass");
        // Nothing else in the directories: no other name, no file left over from writing
        expect(fs.readdirSync(path.dirname(launcher))).toEqual(["intercom.desktop"]);
        expect(fs.readdirSync(path.dirname(autostart))).toEqual(["intercom.desktop"]);

        // The next start finds them up to date
        const before = fs.statSync(launcher).mtimeMs;
        expect(await refreshDesktopEntries(places, VALUES)).toEqual({ launcher: "current", autostart: "current" });
        expect(fs.statSync(launcher).mtimeMs).toBe(before);
    });

    it("makes no entry where there is none", async () => {
        expect(await refreshDesktopEntries(places, VALUES)).toEqual({ launcher: "absent", autostart: "absent" });
        expect(fs.existsSync(path.join(home, ".local"))).toBe(false);
        expect(fs.existsSync(path.join(home, ".config"))).toBe(false);
    });

    it("writes the file a linked entry points to, and keeps the link", async () => {
        const real = path.join(home, "dotfiles", "intercom.desktop");
        write(real, OLD_LAUNCHER_ENTRY);
        const launcher = launcherEntryPath(places);
        fs.mkdirSync(path.dirname(launcher), { recursive: true });
        fs.symlinkSync(real, launcher);

        expect(await refreshDesktopEntry(launcher, VALUES)).toBe("updated");
        expect(fs.lstatSync(launcher).isSymbolicLink()).toBe(true);
        expect(fs.readFileSync(real, "utf8")).toContain("Name=Lattice\n");
    });

    it("leaves an entry it may not write as it is, and says so", async () => {
        const launcher = launcherEntryPath(places);
        write(launcher, OLD_LAUNCHER_ENTRY);
        fs.chmodSync(path.dirname(launcher), 0o555);
        try {
            const outcome = await refreshDesktopEntry(launcher, VALUES);
            // (root may write anyway)
            if (process.getuid?.() !== 0) {
                expect(outcome).toBe("failed");
                expect(fs.readFileSync(launcher, "utf8")).toBe(OLD_LAUNCHER_ENTRY);
                expect(fs.readdirSync(path.dirname(launcher))).toEqual(["intercom.desktop"]);
            }
        } finally {
            fs.chmodSync(path.dirname(launcher), 0o755);
        }
    });
});
