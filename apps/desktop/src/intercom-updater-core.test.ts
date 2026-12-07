/*
Copyright 2026 The InterCom contributors

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import { afterEach, beforeEach, describe, expect, it } from "vitest";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import {
    assetNameFor,
    assetNamesFor,
    backupDirFor,
    canReplaceDir,
    compareIntercomVersions,
    findSha256,
    type GithubRelease,
    isReleaseUrl,
    isSameRelease,
    UPDATE_REPOS,
    versionOfDownload,
    looksLikeInstall,
    parseIntercomVersion,
    relaunchCommand,
    removeTree,
    selectUpdate,
    sha256File,
    stagingDirFor,
    swapInstallDir,
    verifyDownload,
    VERSION_LABEL,
} from "./intercom-updater-core.js";

const BASE = "https://github.com/c4g7-dev/Lattice/releases";

function release(tag: string, files?: string[], extra: Partial<GithubRelease> = {}): GithubRelease {
    const version = tag.replace(/^v/, "");
    const names = files ?? [`InterCom-${version}-linux-x64.tar.gz`, `InterCom-Setup-${version}-x64.exe`, "SHA256SUMS"];
    return {
        tag_name: tag,
        html_url: `${BASE}/tag/${tag}`,
        assets: names.map((name) => ({ name, browser_download_url: `${BASE}/download/${tag}/${name}`, size: 1 })),
        ...extra,
    };
}

describe("parseIntercomVersion", () => {
    it("reads versions and desktop tags", () => {
        expect(parseIntercomVersion("1.12.35-intercom.5")).toEqual({
            base: [1, 12, 35],
            revision: 5,
            label: "intercom",
        });
        expect(parseIntercomVersion("v1.12.35-intercom.12")).toEqual({
            base: [1, 12, 35],
            revision: 12,
            label: "intercom",
        });
    });

    it("reads the label lattice, which the releases have from 1.12.36-lattice.21 on", () => {
        expect(VERSION_LABEL).toBe("lattice");
        expect(parseIntercomVersion("1.12.36-lattice.21")).toEqual({
            base: [1, 12, 36],
            revision: 21,
            label: "lattice",
        });
        expect(parseIntercomVersion("v1.13.0-lattice.1")).toEqual({ base: [1, 13, 0], revision: 1, label: "lattice" });
    });

    it.each([
        "android-v26.11.1-intercom.2",
        "android-v26.11.1-lattice.21",
        "1.12.35",
        "v1.12.35-intercom",
        "1.12.35-intercom.x",
        "1.12.36-Lattice.21",
        "1.12.36-element.21",
        "1.12.36-lattice-21",
        "",
        undefined,
    ])("takes %s for nothing", (text) => {
        expect(parseIntercomVersion(text)).toBeUndefined();
    });
});

describe("compareIntercomVersions", () => {
    const order = [
        "1.12.35-intercom.4",
        "1.12.35-intercom.5",
        "1.12.35-intercom.10",
        "1.12.36-intercom.1",
        "1.13.0-intercom.1",
        "2.0.0-intercom.1",
    ];

    it("orders by Element version first, then by revision, as numbers", () => {
        for (let i = 0; i < order.length; i++) {
            for (let j = 0; j < order.length; j++) {
                const result = compareIntercomVersions(
                    parseIntercomVersion(order[i])!,
                    parseIntercomVersion(order[j])!,
                );
                expect(Math.sign(result)).toBe(Math.sign(i - j));
            }
        }
    });

    // The revision first: a bridge (1.12.36-intercom.22) holds the files of the release of its
    // revision (1.12.36-lattice.22), newer than 1.12.36-lattice.21. At the same revision lattice is
    // above intercom, as semver puts them ("intercom" < "lattice"); semver agrees on every pair but
    // a bridge and an older release labelled lattice, which it would put the other way round.
    const across = [
        "1.12.36-intercom.19",
        "1.12.36-intercom.20",
        "1.12.36-intercom.21",
        "1.12.36-lattice.21",
        "1.12.36-intercom.22",
        "1.12.36-lattice.22",
        "1.12.36-lattice.100",
        "1.12.37-intercom.1",
        "1.12.37-lattice.1",
        "1.13.0-lattice.1",
    ];

    it("goes on across the change of label: the revision first, then lattice above intercom", () => {
        for (let i = 0; i < across.length; i++) {
            for (let j = 0; j < across.length; j++) {
                const result = compareIntercomVersions(
                    parseIntercomVersion(across[i])!,
                    parseIntercomVersion(across[j])!,
                );
                expect(Math.sign(result)).toBe(Math.sign(i - j));
            }
        }
    });

    it("knows a bridge for the same release as the one it leads to", () => {
        const v = (text: string) => parseIntercomVersion(text)!;
        expect(isSameRelease(v("1.12.36-intercom.21"), v("1.12.36-lattice.21"))).toBe(true);
        expect(isSameRelease(v("1.12.36-lattice.21"), v("v1.12.36-lattice.21"))).toBe(true);
        expect(isSameRelease(v("1.12.36-intercom.20"), v("1.12.36-lattice.21"))).toBe(false);
        expect(isSameRelease(v("1.12.35-lattice.21"), v("1.12.36-lattice.21"))).toBe(false);
    });
});

describe("selectUpdate", () => {
    it("picks the newest desktop release that is newer, whatever the order", () => {
        const releases = [
            release("v1.12.35-intercom.5"),
            release("android-v26.11.1-intercom.9", ["InterCom-Android-26.11.1-intercom.9-arm64-v8a.apk"]),
            release("v1.12.35-intercom.10"),
            release("v1.12.35-intercom.4"),
            release("v1.12.35-intercom.6"),
        ];
        expect(selectUpdate(releases, "1.12.35-intercom.4", "linux", "x64")).toEqual({
            version: "1.12.35-intercom.10",
            releaseUrl: `${BASE}/tag/v1.12.35-intercom.10`,
            asset: {
                name: "InterCom-1.12.35-intercom.10-linux-x64.tar.gz",
                url: `${BASE}/download/v1.12.35-intercom.10/InterCom-1.12.35-intercom.10-linux-x64.tar.gz`,
                size: 1,
            },
            sumsUrl: `${BASE}/download/v1.12.35-intercom.10/SHA256SUMS`,
        });
        expect(selectUpdate(releases, "1.12.35-intercom.4", "win32", "x64")?.asset?.name).toBe(
            "InterCom-Setup-1.12.35-intercom.10-x64.exe",
        );
    });

    it("finds nothing when the running version is the newest, or newer", () => {
        const releases = [release("v1.12.35-intercom.5"), release("android-v99.0.0-intercom.1")];
        expect(selectUpdate(releases, "1.12.35-intercom.5", "linux", "x64")).toBeUndefined();
        expect(selectUpdate(releases, "1.12.36-intercom.1", "linux", "x64")).toBeUndefined();
        expect(selectUpdate([], "1.12.35-intercom.5", "linux", "x64")).toBeUndefined();
    });

    it("passes over drafts and pre-releases", () => {
        const releases = [
            release("v1.12.35-intercom.7", undefined, { draft: true }),
            release("v1.12.35-intercom.8", undefined, { prerelease: true }),
            release("v1.12.35-intercom.6"),
        ];
        expect(selectUpdate(releases, "1.12.35-intercom.5", "linux", "x64")?.version).toBe("1.12.35-intercom.6");
    });

    it("finds nothing for a build that has no InterCom version, or for an answer that is no list", () => {
        expect(selectUpdate([release("v1.12.35-intercom.6")], "1.12.35", "linux", "x64")).toBeUndefined();
        expect(
            selectUpdate(
                { message: "rate limited" } as unknown as GithubRelease[],
                "1.12.35-intercom.5",
                "linux",
                "x64",
            ),
        ).toBeUndefined();
    });

    it("reports a release without this platform's file or without checksums as it is", () => {
        const onlyWindows = [release("v1.12.35-intercom.6", ["InterCom-Setup-1.12.35-intercom.6-x64.exe"])];
        const found = selectUpdate(onlyWindows, "1.12.35-intercom.5", "linux", "x64");
        expect(found?.version).toBe("1.12.35-intercom.6");
        expect(found?.asset).toBeUndefined();
        expect(found?.sumsUrl).toBeUndefined();
        expect(
            selectUpdate([release("v1.12.35-intercom.6")], "1.12.35-intercom.5", "linux", "arm64")?.asset,
        ).toBeUndefined();
        expect(
            selectUpdate([release("v1.12.35-intercom.6")], "1.12.35-intercom.5", "darwin", "x64")?.asset,
        ).toBeUndefined();
    });

    it("takes no file from anywhere but the repository's releases", () => {
        const elsewhere = release("v1.12.35-intercom.6");
        elsewhere.assets![0].browser_download_url = "https://example.org/InterCom-1.12.35-intercom.6-linux-x64.tar.gz";
        elsewhere.html_url = "https://example.org/";
        const found = selectUpdate([elsewhere], "1.12.35-intercom.5", "linux", "x64");
        expect(found?.asset).toBeUndefined();
        expect(found?.releaseUrl).toBe(`${BASE}/tag/v1.12.35-intercom.6`);
        expect(isReleaseUrl("https://github.com/c4g7-dev/Lattice-evil/releases/x")).toBe(false);
        expect(isReleaseUrl(undefined)).toBe(false);
    });
});

describe("assetNameFor", () => {
    it("names the file of each platform, under the app's name first and its old name second", () => {
        expect(assetNameFor("1.12.35-intercom.15", "linux", "x64")).toBe(
            "Lattice-1.12.35-intercom.15-linux-x64.tar.gz",
        );
        expect(assetNameFor("1.12.35-intercom.15", "win32", "x64")).toBe("Lattice-Setup-1.12.35-intercom.15-x64.exe");
        expect(assetNameFor("1.12.35-intercom.15", "darwin", "x64")).toBeUndefined();
        expect(assetNamesFor("1.12.35-intercom.15", "linux", "x64")).toEqual([
            "Lattice-1.12.35-intercom.15-linux-x64.tar.gz",
            "InterCom-1.12.35-intercom.15-linux-x64.tar.gz",
        ]);
        expect(assetNamesFor("1.12.35-intercom.15", "win32", "x64")).toEqual([
            "Lattice-Setup-1.12.35-intercom.15-x64.exe",
            "InterCom-Setup-1.12.35-intercom.15-x64.exe",
        ]);
        expect(assetNamesFor("1.12.35-intercom.15", "linux", "arm64")).toEqual([]);
    });
});

describe("the rename to Lattice", () => {
    const version = "1.12.35-intercom.15";
    const names = (prefix: string): string[] => [
        `${prefix}-${version}-linux-x64.tar.gz`,
        `${prefix}-Setup-${version}-x64.exe`,
    ];

    it("prefers the file under the new name where a release has both", () => {
        const both = release(`v${version}`, [...names("InterCom"), ...names("Lattice"), "SHA256SUMS"]);
        expect(selectUpdate([both], "1.12.35-intercom.14", "linux", "x64")?.asset?.name).toBe(
            `Lattice-${version}-linux-x64.tar.gz`,
        );
        expect(selectUpdate([both], "1.12.35-intercom.14", "win32", "x64")?.asset?.name).toBe(
            `Lattice-Setup-${version}-x64.exe`,
        );
    });

    it("falls back to the file under the old name", () => {
        const old = release(`v${version}`);
        expect(selectUpdate([old], "1.12.35-intercom.14", "linux", "x64")?.asset?.name).toBe(
            `InterCom-${version}-linux-x64.tar.gz`,
        );
        expect(selectUpdate([old], "1.12.35-intercom.14", "win32", "x64")?.asset?.name).toBe(
            `InterCom-Setup-${version}-x64.exe`,
        );
    });

    it("still takes the files of a release under the repository's old name", () => {
        const old = release(`v${version}`, [...names("Lattice"), "SHA256SUMS"]);
        const moved = (url: string): string => url.replace("/c4g7-dev/Lattice/", "/c4g7-dev/InterCom/");
        old.html_url = moved(old.html_url);
        for (const asset of old.assets!) asset.browser_download_url = moved(asset.browser_download_url);

        const found = selectUpdate([old], "1.12.35-intercom.14", "linux", "x64");
        expect(found).toEqual({
            version,
            releaseUrl: `https://github.com/c4g7-dev/InterCom/releases/tag/v${version}`,
            asset: {
                name: `Lattice-${version}-linux-x64.tar.gz`,
                url: `https://github.com/c4g7-dev/InterCom/releases/download/v${version}/Lattice-${version}-linux-x64.tar.gz`,
                size: 1,
            },
            sumsUrl: `https://github.com/c4g7-dev/InterCom/releases/download/v${version}/SHA256SUMS`,
        });
    });

    it("accepts both names of the repository and nothing that only looks like them", () => {
        expect(UPDATE_REPOS).toEqual(["c4g7-dev/Lattice", "c4g7-dev/InterCom"]);
        expect(isReleaseUrl("https://github.com/c4g7-dev/InterCom/releases/tag/v1")).toBe(true);
        expect(isReleaseUrl("https://github.com/c4g7-dev/Lattice/releases/tag/v1")).toBe(true);
        expect(isReleaseUrl("https://github.com/c4g7-dev/Lattice-evil/releases/x")).toBe(false);
        expect(isReleaseUrl("https://github.com/c4g7-dev/lattice-element-web/releases/x")).toBe(false);
        expect(isReleaseUrl("https://github.com/someone/Lattice/releases/x")).toBe(false);
        expect(isReleaseUrl("https://github.com.example.org/c4g7-dev/Lattice/releases/x")).toBe(false);
        expect(isReleaseUrl("http://github.com/c4g7-dev/Lattice/releases/x")).toBe(false);
        expect(isReleaseUrl("https://github.com/c4g7-dev/Lattice/releases/x", "c4g7-dev/InterCom")).toBe(false);
    });

    it("reads the version of a download under either name", () => {
        expect(versionOfDownload(`Lattice-${version}-linux-x64.tar.gz`)).toBe(version);
        expect(versionOfDownload(`InterCom-${version}-linux-x64.tar.gz.part`)).toBe(version);
        expect(versionOfDownload(`Lattice-Setup-${version}-x64.exe`)).toBe(version);
        expect(versionOfDownload(`InterCom-Setup-${version}-x64.exe`)).toBe(version);
        expect(versionOfDownload("notes.txt")).toBeUndefined();
    });
});

describe("the label lattice (from 1.12.36-lattice.21 on)", () => {
    const names = (version: string, prefix = "Lattice"): string[] => [
        `${prefix}-${version}-linux-x64.tar.gz`,
        `${prefix}-Setup-${version}-x64.exe`,
    ];
    /** A release as tools/release.sh publishes it: the files under the app's name alone */
    const lattice = (version: string): GithubRelease => release(`v${version}`, [...names(version), "SHA256SUMS"]);
    /** The bridge of a release: its files under the tag of the same revision labelled intercom */
    const bridge = (version: string): GithubRelease =>
        release(`v${version}`, [...names(version), "SHA256SUMS"], { body: "**This is Lattice …**" });
    /** A release up to 1.12.36-intercom.20: the files under both names */
    const intercom = (version: string): GithubRelease =>
        release(`v${version}`, [...names(version, "InterCom"), ...names(version), "SHA256SUMS"]);

    it("takes a release labelled lattice, and its file under the app's name", () => {
        const releases = [intercom("1.12.36-intercom.20"), lattice("1.12.36-lattice.21")];
        expect(selectUpdate(releases, "1.12.36-intercom.20", "linux", "x64")).toEqual({
            version: "1.12.36-lattice.21",
            releaseUrl: `${BASE}/tag/v1.12.36-lattice.21`,
            asset: {
                name: "Lattice-1.12.36-lattice.21-linux-x64.tar.gz",
                url: `${BASE}/download/v1.12.36-lattice.21/Lattice-1.12.36-lattice.21-linux-x64.tar.gz`,
                size: 1,
            },
            sumsUrl: `${BASE}/download/v1.12.36-lattice.21/SHA256SUMS`,
        });
        expect(selectUpdate(releases, "1.12.36-intercom.20", "win32", "x64")?.asset?.name).toBe(
            "Lattice-Setup-1.12.36-lattice.21-x64.exe",
        );
        // A file under the old name is taken too, where a release has no other
        const oldNames = release("v1.12.36-lattice.21", [...names("1.12.36-lattice.21", "InterCom"), "SHA256SUMS"]);
        expect(selectUpdate([oldNames], "1.12.36-intercom.20", "linux", "x64")?.asset?.name).toBe(
            "InterCom-1.12.36-lattice.21-linux-x64.tar.gz",
        );
    });

    it("takes the release, not its bridge, whatever the order of the list", () => {
        const list = [
            bridge("1.12.36-intercom.21"),
            lattice("1.12.36-lattice.21"),
            intercom("1.12.36-intercom.20"),
            release("android-v26.11.1-lattice.21", ["Lattice-Android-26.11.1-lattice.21-arm64-v8a.apk"]),
        ];
        for (const releases of [list, [...list].reverse()]) {
            const found = selectUpdate(releases, "1.12.36-intercom.19", "linux", "x64");
            expect(found?.version).toBe("1.12.36-lattice.21");
            expect(found?.asset?.name).toBe("Lattice-1.12.36-lattice.21-linux-x64.tar.gz");
        }
    });

    it("offers neither a release nor its bridge to the release itself", () => {
        const releases = [
            lattice("1.12.36-lattice.21"),
            bridge("1.12.36-intercom.21"),
            intercom("1.12.36-intercom.20"),
        ];
        expect(selectUpdate(releases, "1.12.36-lattice.21", "linux", "x64")).toBeUndefined();
        // Nor to a newer one
        expect(selectUpdate(releases, "1.12.36-lattice.22", "linux", "x64")).toBeUndefined();
    });

    it("takes the newest release of a mixed list", () => {
        const releases = [
            bridge("1.12.36-intercom.22"),
            lattice("1.12.36-lattice.21"),
            lattice("1.12.36-lattice.22"),
            bridge("1.12.36-intercom.21"),
            intercom("1.12.36-intercom.20"),
        ];
        for (const running of ["1.12.36-intercom.20", "1.12.36-lattice.21", "1.12.36-intercom.21"]) {
            expect(selectUpdate(releases, running, "linux", "x64")?.version).toBe("1.12.36-lattice.22");
        }
        // A new Element version starts the revision again, under either label
        const next = [...releases, lattice("1.12.37-lattice.1")];
        expect(selectUpdate(next, "1.12.36-lattice.22", "win32", "x64")?.asset?.name).toBe(
            "Lattice-Setup-1.12.37-lattice.1-x64.exe",
        );
    });

    it("finds a bridge where it is the newest release there is", () => {
        // The release itself not seen yet: the bridge holds the same files
        const releases = [bridge("1.12.36-intercom.21"), intercom("1.12.36-intercom.20")];
        expect(selectUpdate(releases, "1.12.36-intercom.20", "linux", "x64")?.asset?.name).toBe(
            "Lattice-1.12.36-intercom.21-linux-x64.tar.gz",
        );
    });

    it("reads the version of a download of either label", () => {
        expect(versionOfDownload("Lattice-1.12.36-lattice.21-linux-x64.tar.gz")).toBe("1.12.36-lattice.21");
        expect(versionOfDownload("Lattice-Setup-1.12.36-lattice.21-x64.exe.part")).toBe("1.12.36-lattice.21");
        expect(versionOfDownload("Lattice-Setup-1.12.36-intercom.21-x64.exe")).toBe("1.12.36-intercom.21");
    });

    /**
     * What an install from 1.12.35-intercom.15 to 1.12.36-intercom.20 does with a list, which it
     * does and will do whatever this version does: only tags `v<x.y.z>-intercom.<n>`, ordered by
     * the Element version and the revision, and the file `Lattice-<tag's version>-…`, else
     * `InterCom-…`, below either name of the repository (intercom-updater-core.ts of those versions).
     */
    function selectedByIntercom20(releases: GithubRelease[], current: string): string | undefined {
        const parse = (text: string): number[] | undefined =>
            /^v?(\d+)\.(\d+)\.(\d+)-intercom\.(\d+)$/.exec(text)?.slice(1).map(Number);
        const newer = (a: number[], b: number[]): boolean => {
            const i = a.findIndex((part, k) => part !== b[k]);
            return i >= 0 && a[i] > b[i];
        };
        const running = parse(current)!;
        let best: { release: GithubRelease; version: number[] } | undefined;
        for (const r of releases) {
            if (r.draft || r.prerelease || !r.tag_name.startsWith("v")) continue;
            const version = parse(r.tag_name);
            if (!version || !newer(version, running)) continue;
            if (!best || newer(version, best.version)) best = { release: r, version };
        }
        if (!best) return undefined;
        const v = best.release.tag_name.slice(1);
        const assets = (best.release.assets ?? []).filter((a) =>
            ["c4g7-dev/InterCom", "c4g7-dev/Lattice"].some((repo) =>
                a.browser_download_url.startsWith(`https://github.com/${repo}/releases/`),
            ),
        );
        const asset = [`Lattice-${v}-linux-x64.tar.gz`, `InterCom-${v}-linux-x64.tar.gz`]
            .map((name) => assets.find((a) => a.name === name))
            .find(Boolean);
        return asset && assets.some((a) => a.name === "SHA256SUMS") ? asset.name : undefined;
    }

    it("leaves the installs up to 1.12.36-intercom.20 the bridge, which they take", () => {
        const releases = [
            bridge("1.12.36-intercom.21"),
            lattice("1.12.36-lattice.21"),
            intercom("1.12.36-intercom.20"),
            intercom("1.12.36-intercom.19"),
        ];
        for (const running of [
            "1.12.35-intercom.15",
            "1.12.35-intercom.18",
            "1.12.36-intercom.19",
            "1.12.36-intercom.20",
        ]) {
            expect(selectedByIntercom20(releases, running)).toBe("Lattice-1.12.36-intercom.21-linux-x64.tar.gz");
        }
        // Without a bridge they would see nothing newer than .20
        expect(
            selectedByIntercom20(
                [lattice("1.12.36-lattice.21"), intercom("1.12.36-intercom.20")],
                "1.12.36-intercom.20",
            ),
        ).toBeUndefined();
    });
});

describe("with files", () => {
    let tmp: string;
    beforeEach(() => {
        tmp = fs.mkdtempSync(path.join(os.tmpdir(), "intercom-updater-"));
    });
    afterEach(() => {
        fs.rmSync(tmp, { recursive: true, force: true });
    });

    describe("checksums", () => {
        const content = "an InterCom release, pretending";
        const hash = crypto.createHash("sha256").update(content).digest("hex");

        it("finds a file's checksum in SHA256SUMS", () => {
            const sums = `${"a".repeat(64)}  other.exe\r\n${hash.toUpperCase()} *InterCom.tar.gz\n\nnot a line\n`;
            expect(findSha256(sums, "InterCom.tar.gz")).toBe(hash);
            expect(findSha256(sums, "other.exe")).toBe("a".repeat(64));
            expect(findSha256(sums, "missing")).toBeUndefined();
            // The name must match as a whole
            expect(findSha256(sums, "tar.gz")).toBeUndefined();
        });

        it("accepts a download that matches", async () => {
            const file = path.join(tmp, "InterCom.tar.gz");
            fs.writeFileSync(file, content);
            expect(await sha256File(file)).toBe(hash);
            await expect(verifyDownload(file, "InterCom.tar.gz", `${hash}  InterCom.tar.gz\n`)).resolves.toBe(hash);
        });

        it("refuses a download that differs, is not listed or is not there", async () => {
            const file = path.join(tmp, "InterCom.tar.gz");
            fs.writeFileSync(file, content + "!");
            await expect(verifyDownload(file, "InterCom.tar.gz", `${hash}  InterCom.tar.gz\n`)).rejects.toThrow(
                /Checksum mismatch/,
            );
            await expect(verifyDownload(file, "InterCom.tar.gz", `${hash}  something-else\n`)).rejects.toThrow(
                /does not list/,
            );
            await expect(verifyDownload(path.join(tmp, "absent"), "absent", `${hash}  absent\n`)).rejects.toThrow();
        });
    });

    describe("removing an install tree", () => {
        // Electron's fs treats app.asar as a directory, which made the removal of a staged or
        // backed-up install fail with ENOTEMPTY; removeTree goes through original-fs there.
        it("removes a tree that holds an .asar file", async () => {
            const dir = path.join(tmp, "intercom.new");
            fs.mkdirSync(path.join(dir, "resources", "app.asar.unpacked"), { recursive: true });
            fs.writeFileSync(path.join(dir, "resources", "app.asar"), "archive");
            fs.writeFileSync(path.join(dir, "intercom"), "binary");

            await removeTree(dir);

            expect(fs.existsSync(dir)).toBe(false);
        });

        it("ignores a directory that is not there", async () => {
            await expect(removeTree(path.join(tmp, "missing"))).resolves.toBeUndefined();
        });
    });

    describe("swapping the install directory", () => {
        function makeInstall(dir: string, marker: string): void {
            fs.mkdirSync(path.join(dir, "resources"), { recursive: true });
            fs.writeFileSync(path.join(dir, "intercom"), marker, { mode: 0o755 });
            fs.writeFileSync(path.join(dir, "resources", "app.asar"), marker);
        }
        const read = (dir: string): string => fs.readFileSync(path.join(dir, "intercom"), "utf8");

        it("puts the new directory in place and keeps the old one as .old", async () => {
            const install = path.join(tmp, "intercom");
            makeInstall(install, "old");
            makeInstall(stagingDirFor(install), "new");

            const { backupDir } = await swapInstallDir(install, stagingDirFor(install));

            expect(backupDir).toBe(backupDirFor(install));
            expect(read(install)).toBe("new");
            expect(read(backupDir)).toBe("old");
            expect(fs.existsSync(stagingDirFor(install))).toBe(false);
            expect(fs.readdirSync(tmp).sort()).toEqual(["intercom", "intercom.old"]);
        });

        it("replaces an older backup", async () => {
            const install = path.join(tmp, "intercom");
            makeInstall(install, "old");
            makeInstall(backupDirFor(install), "ancient");
            makeInstall(stagingDirFor(install), "new");

            await swapInstallDir(install, stagingDirFor(install));

            expect(read(install)).toBe("new");
            expect(read(backupDirFor(install))).toBe("old");
        });

        it("touches nothing when there is no new directory", async () => {
            const install = path.join(tmp, "intercom");
            makeInstall(install, "old");
            makeInstall(backupDirFor(install), "ancient");

            await expect(swapInstallDir(install, stagingDirFor(install))).rejects.toThrow();

            expect(read(install)).toBe("old");
            expect(read(backupDirFor(install))).toBe("ancient");
        });

        it("puts the old directory back when the new one cannot be moved in", async () => {
            const install = path.join(tmp, "intercom");
            makeInstall(install, "old");
            // The second rename, the one that moves the new directory in, fails
            const staged = path.join(tmp, "elsewhere", "intercom.new");
            makeInstall(staged, "new");
            const realRename = fs.promises.rename;
            let calls = 0;
            fs.promises.rename = async (from, to): Promise<void> => {
                if (++calls === 2) throw new Error("EXDEV");
                return realRename(from, to);
            };
            try {
                await expect(swapInstallDir(install, staged)).rejects.toThrow("EXDEV");
            } finally {
                fs.promises.rename = realRename;
            }
            expect(read(install)).toBe("old");
            expect(fs.existsSync(backupDirFor(install))).toBe(false);
        });

        it("tells an install from something else", async () => {
            const install = path.join(tmp, "intercom");
            makeInstall(install, "x");
            expect(await looksLikeInstall(install, "intercom")).toBe(true);
            expect(await looksLikeInstall(install, "element-desktop")).toBe(false);
            fs.rmSync(path.join(install, "resources"), { recursive: true });
            expect(await looksLikeInstall(install, "intercom")).toBe(false);
        });

        it("says whether a directory can be replaced", async () => {
            const install = path.join(tmp, "intercom");
            makeInstall(install, "x");
            expect(await canReplaceDir(install)).toBe(true);
            expect(await canReplaceDir(path.join(tmp, "absent"))).toBe(false);
            if (process.getuid?.() !== 0) {
                fs.chmodSync(tmp, 0o555);
                try {
                    expect(await canReplaceDir(install)).toBe(false);
                } finally {
                    fs.chmodSync(tmp, 0o755);
                }
            }
        });
    });

    describe("relaunchCommand", () => {
        const exec = "/opt/intercom/intercom";
        const argv = [exec, "--ozone-platform-hint=auto", "--disable-quic", "--profile", "work"];

        it("starts the executable again with the switches it had", () => {
            expect(relaunchCommand(exec, argv, {})).toEqual({ execPath: exec, args: argv.slice(1) });
        });

        it("leaves out the link the app was opened with", () => {
            const withLink = [
                ...argv,
                "intercom://vector/webapp/?loginToken=secret",
                "com.c4g7.intercom:/callback",
                "lattice://invite?url=https%3A%2F%2Fmatrix.example.org%2Finvite%2FAb3dE9xY",
            ];
            expect(relaunchCommand(exec, withLink, {}).args).toEqual(argv.slice(1));
        });

        it("goes through the launcher that says where it is, with the arguments the launcher was given", () => {
            const launcher = path.join(tmp, "intercom-launcher");
            fs.writeFileSync(launcher, "#!/bin/sh\n", { mode: 0o755 });
            expect(relaunchCommand(exec, argv, { INTERCOM_LAUNCHER: launcher })).toEqual({
                execPath: launcher,
                args: ["--profile", "work"],
            });
            expect(
                relaunchCommand(exec, argv, {
                    INTERCOM_LAUNCHER: launcher,
                    INTERCOM_LAUNCHER_ARGS: "--profile\nwork\nintercom://x\n",
                }),
            ).toEqual({ execPath: launcher, args: ["--profile", "work"] });
        });

        it("keeps the app hidden after an update on launch through a launcher that does not pass its arguments on", () => {
            const launcher = path.join(tmp, "intercom-launcher");
            fs.writeFileSync(launcher, "#!/bin/sh\n", { mode: 0o755 });
            // As ~/.local/bin/intercom starts it at login: its own switches first, then what it was given
            const atLogin = [
                exec,
                "--ozone-platform-hint=auto",
                "--password-store=basic",
                "--disable-quic",
                "--hidden",
            ];
            expect(relaunchCommand(exec, atLogin, { INTERCOM_LAUNCHER: launcher })).toEqual({
                execPath: launcher,
                args: ["--hidden"],
            });
            const withProfile = [exec, "--disable-quic", "--profile-dir=/tmp/p", "--no-update", "--profile", "work"];
            expect(relaunchCommand(exec, withProfile, { INTERCOM_LAUNCHER: launcher }).args).toEqual([
                "--profile-dir=/tmp/p",
                "--no-update",
                "--profile",
                "work",
            ]);
            // What the launcher says it was given is taken as it is
            expect(
                relaunchCommand(exec, atLogin, { INTERCOM_LAUNCHER: launcher, INTERCOM_LAUNCHER_ARGS: "" }).args,
            ).toEqual([]);
        });

        it("leaves --hidden out when the update is installed from the open window", () => {
            const launcher = path.join(tmp, "intercom-launcher");
            fs.writeFileSync(launcher, "#!/bin/sh\n", { mode: 0o755 });
            const atLogin = [exec, "--disable-quic", "--hidden", "--profile", "work"];
            expect(relaunchCommand(exec, atLogin, { INTERCOM_LAUNCHER: launcher }, { windowShown: true }).args).toEqual(
                ["--profile", "work"],
            );
            expect(
                relaunchCommand(
                    exec,
                    atLogin,
                    { INTERCOM_LAUNCHER: launcher, INTERCOM_LAUNCHER_ARGS: "--hidden\n" },
                    { windowShown: true },
                ).args,
            ).toEqual([]);
            expect(relaunchCommand(exec, atLogin, {}, { windowShown: true }).args).toEqual([
                "--disable-quic",
                "--profile",
                "work",
            ]);
            // In the tray, it stays there
            expect(relaunchCommand(exec, atLogin, {}, { windowShown: false }).args).toContain("--hidden");
        });

        it("does without a launcher that is not there, not executable or not an absolute path", () => {
            const notExecutable = path.join(tmp, "plain");
            fs.writeFileSync(notExecutable, "", { mode: 0o644 });
            for (const launcher of [path.join(tmp, "absent"), notExecutable, "intercom", tmp]) {
                expect(relaunchCommand(exec, argv, { INTERCOM_LAUNCHER: launcher }).execPath).toBe(exec);
            }
        });
    });
});
