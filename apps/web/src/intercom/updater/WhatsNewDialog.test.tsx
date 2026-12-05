/*
Copyright 2026 InterCom contributors

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

// @vitest-environment happy-dom

import React from "react";
import { render, screen } from "test-utils-rtl";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { WhatsNewDialog } from "./WhatsNewDialog";
import { type UpdaterReleaseNotes } from "./Updater";

const V20 = "1.12.36-intercom.20";
const NOTES: UpdaterReleaseNotes[] = [
    {
        version: V20,
        body: [
            `![The member list with roles](https://raw.githubusercontent.com/c4g7-dev/InterCom/v${V20}/docs/images/roles.png)`,
            "",
            "### Highlights",
            "",
            "- New · **Roles with colours.** Names take the colour of a member's highest role.",
        ].join("\n"),
        url: `https://github.com/c4g7-dev/InterCom/releases/tag/v${V20}`,
        date: "2026-12-05T12:00:00Z",
    },
    { version: "1.12.36-intercom.19", body: "- **The server's budget.** Words.", url: "" },
];

describe("WhatsNewDialog", () => {
    it("is a dialog named for the release, with its picture, its highlights and a row for the release before", () => {
        render(<WhatsNewDialog notes={NOTES} picture={{ version: V20, file: "roles.png" }} onFinished={vi.fn()} />);
        const dialog = screen.getByRole("dialog", { name: `What's new in Lattice ${V20}` });
        expect(dialog).toHaveClass("mx_IntercomWhatsNewDialog");
        expect(screen.getByRole("img", { name: "The member list with roles" })).toHaveAttribute(
            "src",
            "intercom/whats-new/roles.png",
        );
        expect(screen.getByRole("heading", { level: 3, name: "New" })).toBeInTheDocument();
        expect(screen.getByText("Roles with colours")).toBeInTheDocument();
        expect(screen.getByRole("button", { name: "Also in 1.12.36-intercom.19" })).toHaveAttribute(
            "aria-expanded",
            "false",
        );
    });

    it("opens the row of an earlier release", async () => {
        render(<WhatsNewDialog notes={NOTES} onFinished={vi.fn()} />);
        await userEvent.click(screen.getByRole("button", { name: "Also in 1.12.36-intercom.19" }));
        expect(screen.getByRole("button", { name: "Also in 1.12.36-intercom.19" })).toHaveAttribute(
            "aria-expanded",
            "true",
        );
        expect(screen.getByRole("heading", { level: 4, name: "What changed" })).toBeInTheDocument();
        expect(screen.getByText("The server's budget")).toBeInTheDocument();
    });

    it("is put away with Escape, Got it and Close", async () => {
        const onFinished = vi.fn();
        render(<WhatsNewDialog notes={NOTES} onFinished={onFinished} />);
        // Without the picture the app was built with: the band with the mark
        expect(screen.queryByRole("img")).toBeNull();
        await userEvent.keyboard("{Escape}");
        await userEvent.click(screen.getByRole("button", { name: "Got it" }));
        await userEvent.click(screen.getAllByRole("button", { name: "Close" })[0]);
        expect(onFinished).toHaveBeenCalledTimes(3);
    });
});
