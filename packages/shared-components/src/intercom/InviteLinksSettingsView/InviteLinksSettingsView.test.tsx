/*
 * Copyright 2026 InterCom contributors
 *
 * SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
 * Please see LICENSE files in the repository root for full details.
 */

import { render, screen, within } from "@test-utils";
import { composeStories } from "@storybook/react-vite";
import React from "react";
import userEvent from "@testing-library/user-event";
import { describe, it, expect } from "vitest";

import * as stories from "./InviteLinksSettingsView.stories";

const { Links, Empty, Loading, Off, Failed } = composeStories(stories);

describe("InviteLinksSettingsView", () => {
    it("lists the links with their code, creator, uses and expiry", () => {
        render(<Links />);
        const headers = screen.getAllByRole("columnheader").map((h) => h.textContent);
        expect(headers).toEqual(["Code", "Created by", "Uses", "Expires", "Actions"]);
        const first = within(screen.getByTestId("lattice-invite-row-Ab3dE9xY"));
        expect(first.getByText("Ab3dE9xY")).toBeInTheDocument();
        expect(first.getByText("Ada Lovelace")).toBeInTheDocument();
        expect(first.getByText("3 / 10")).toBeInTheDocument();
        expect(first.getByText("in 6 days")).toBeInTheDocument();
        const second = within(screen.getByTestId("lattice-invite-row-Kp7wQm2R"));
        expect(second.getByText("12")).toBeInTheDocument();
        expect(second.getByText("Never")).toBeInTheDocument();
    });

    it("revokes a link and turns invite links off", async () => {
        const user = userEvent.setup();
        render(<Links />);
        await user.click(screen.getByRole("button", { name: "Revoke the invite link Kp7wQm2R" }));
        expect(Links.args.onRevoke).toHaveBeenCalledWith("Kp7wQm2R");
        await user.click(screen.getByRole("button", { name: "Turn off invite links" }));
        expect(Links.args.onTurnOff).toHaveBeenCalled();
    });

    it("says there are no links", () => {
        render(<Empty />);
        expect(screen.getByText("No active invite links. Make one with Invite people.")).toBeInTheDocument();
    });

    it("says it is getting them", () => {
        render(<Loading />);
        expect(screen.getByRole("status")).toHaveTextContent("Getting the invite links…");
    });

    it("says invite links are off, and offers to turn them on", async () => {
        const user = userEvent.setup();
        render(<Off />);
        expect(screen.getByText("Invite links are off for this space.")).toBeInTheDocument();
        expect(screen.queryByRole("button", { name: "Turn off invite links" })).toBeNull();
        await user.click(screen.getByRole("button", { name: "Turn on invite links" }));
        expect(Off.args.onTurnOn).toHaveBeenCalled();
    });

    it("says the server can't be reached, and offers to try again", async () => {
        const user = userEvent.setup();
        render(<Failed />);
        expect(screen.getByRole("alert")).toHaveTextContent("Can't reach the server of this invite.");
        await user.click(screen.getByRole("button", { name: "Retry" }));
        expect(Failed.args.onRetry).toHaveBeenCalled();
    });
});
