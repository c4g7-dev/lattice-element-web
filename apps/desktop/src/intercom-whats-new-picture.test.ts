/*
Copyright 2026 The InterCom contributors

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

/** The build's step that bundles the picture of a release's notes for "What's new" */
const SCRIPT = fileURLToPath(new URL("../intercom/whats-new-picture.sh", import.meta.url));
const RAW = "https://raw.githubusercontent.com/c4g7-dev/Lattice";

let root: string;
let webapp: string;

/** Runs the step for `version`; returns what it left in the web app and what it said. */
function bundle(version: string, repository = root): { files: string[]; note?: unknown; said: string } {
    const run = spawnSync("bash", [SCRIPT, repository, version, webapp], { encoding: "utf8" });
    // Whatever it finds, the build goes on
    expect(run.status).toBe(0);
    const said = run.stderr;
    const out = path.join(webapp, "intercom", "whats-new");
    const files = fs.existsSync(out) ? fs.readdirSync(out).sort() : [];
    const note = files.includes("picture.json")
        ? JSON.parse(fs.readFileSync(path.join(out, "picture.json"), "utf8"))
        : undefined;
    return { files, note, said };
}

function changelog(...sections: string[]): void {
    fs.writeFileSync(path.join(root, "CHANGELOG.md"), ["# Changelog", "", ...sections].join("\n"));
}

function image(name: string): void {
    fs.writeFileSync(path.join(root, "docs", "images", name), `picture ${name}`);
}

describe.skipIf(process.platform === "win32")("whats-new-picture.sh", () => {
    beforeEach(() => {
        root = fs.mkdtempSync(path.join(os.tmpdir(), "whats-new-picture-"));
        webapp = path.join(root, "webapp");
        fs.mkdirSync(path.join(root, "docs", "images"), { recursive: true });
        fs.mkdirSync(webapp);
        image("roles.png");
        image("server-budget.png");
    });

    afterEach(() => {
        fs.rmSync(root, { recursive: true, force: true });
    });

    it("copies the file that the first picture of the version's section names, with a note of it", () => {
        changelog(
            "## 1.12.36-intercom.20",
            "",
            "```md",
            `![In a code block](${RAW}/v1.12.36-intercom.20/docs/images/server-budget.png)`,
            "```",
            "",
            `![The member list with roles](${RAW}/v1.12.36-intercom.20/docs/images/roles.png)`,
            "",
            "### Highlights",
            "",
            "## 1.12.36-intercom.19",
            "",
            `![The share dialog](${RAW}/v1.12.36-intercom.19/docs/images/server-budget.png)`,
        );
        const { files, note, said } = bundle("1.12.36-intercom.20");
        expect(said).toContain("docs/images/roles.png for 1.12.36-intercom.20");
        expect(files).toEqual(["picture.json", "roles.png"]);
        expect(note).toEqual({ version: "1.12.36-intercom.20", file: "roles.png" });
        expect(fs.readFileSync(path.join(webapp, "intercom", "whats-new", "roles.png"), "utf8")).toBe(
            "picture roles.png",
        );

        expect(bundle("1.12.36-intercom.19").note).toEqual({
            version: "1.12.36-intercom.19",
            file: "server-budget.png",
        });
    });

    it("takes a version labelled lattice as well, by its own section", () => {
        changelog(
            "## 1.12.36-lattice.21",
            "",
            `![The new version label](${RAW}/v1.12.36-lattice.21/docs/images/roles.png)`,
            "",
            "## 1.12.36-intercom.20",
            "",
            `![Older](${RAW}/v1.12.36-intercom.20/docs/images/server-budget.png)`,
        );
        expect(bundle("1.12.36-lattice.21").note).toEqual({ version: "1.12.36-lattice.21", file: "roles.png" });
        // The bridge's version is no section of its own
        expect(bundle("1.12.36-intercom.21").files).toEqual([]);
    });

    it("takes the first picture of a table of pictures", () => {
        changelog(
            "## Android 26.11.1-intercom.20",
            "",
            `![Android's](${RAW}/v1/docs/images/server-budget.png)`,
            "",
            "## 1.12.36-intercom.20",
            "",
            "| Roles | Budget |",
            "| --- | --- |",
            `| ![Roles](${RAW}/v1/docs/images/roles.png?raw=1) | ![Budget](${RAW}/v1/docs/images/server-budget.png) |`,
        );
        expect(bundle("1.12.36-intercom.20").note).toEqual({ version: "1.12.36-intercom.20", file: "roles.png" });
    });

    it.each([
        ["the version's section has no picture", `- **Roles.** No picture.`],
        ["the picture is not one of docs/images", `![Elsewhere](https://example.org/roles.png)`],
        ["the picture is not https", `![Plain](http://example.org/docs/images/roles.png)`],
        ["the picture is in a folder of docs/images", `![Mark](${RAW}/v1/docs/images/brand/roles.png)`],
        ["the picture is not of a kind the app shows", `![Vector](${RAW}/v1/docs/images/roles.svg)`],
        ["the file is not there", `![Missing](${RAW}/v1/docs/images/missing.png)`],
    ])("bundles nothing and goes on where %s", (_why, line) => {
        changelog(
            "## 1.12.36-intercom.20",
            "",
            line,
            "",
            "## 1.12.36-intercom.19",
            "",
            `![Older](${RAW}/v1/docs/images/roles.png)`,
        );
        const { files, said } = bundle("1.12.36-intercom.20");
        expect(files).toEqual([]);
        expect(said).toContain("none bundled");
    });

    it("bundles nothing and goes on without a changelog, a section for the version or a version", () => {
        expect(bundle("1.12.36-intercom.20").files).toEqual([]);
        changelog("## 1.12.36-intercom.19", "", `![Older](${RAW}/v1/docs/images/roles.png)`);
        expect(bundle("1.12.36-intercom.20").files).toEqual([]);
        expect(bundle("").files).toEqual([]);
        expect(bundle("not-a-version").files).toEqual([]);
    });

    it("leaves nothing of an earlier run behind", () => {
        changelog("## 1.12.36-intercom.20", "", `![Roles](${RAW}/v1/docs/images/roles.png)`);
        expect(bundle("1.12.36-intercom.20").files).toEqual(["picture.json", "roles.png"]);
        expect(bundle("1.12.36-intercom.21").files).toEqual([]);
    });
});
