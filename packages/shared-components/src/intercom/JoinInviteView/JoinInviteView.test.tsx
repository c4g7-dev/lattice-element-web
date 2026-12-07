/*
 * Copyright 2026 InterCom contributors
 *
 * SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
 * Please see LICENSE files in the repository root for full details.
 */

import { render, screen } from "@test-utils";
import { composeStories } from "@storybook/react-vite";
import React from "react";
import userEvent from "@testing-library/user-event";
import { describe, it, expect } from "vitest";

import * as stories from "./JoinInviteView.stories";

const { Preview, Empty, NotALink, Loading, NoCount, FromAnotherServer, Joining, Invalid, Banned, Address } =
    composeStories(stories);

describe("JoinInviteView", () => {
    it("shows the space an invite leads to, and joins", async () => {
        const user = userEvent.setup();
        render(<Preview />);
        expect(screen.getByRole("textbox", { name: "Invite link" })).toHaveValue(
            "https://matrix.example.org/invite/Ab3dE9xY",
        );
        expect(screen.getByText("You've been invited to join")).toBeInTheDocument();
        expect(screen.getByRole("heading", { name: "Harbour Club" })).toBeInTheDocument();
        expect(screen.getByText("Boats, knots and the Saturday sail.")).toBeInTheDocument();
        expect(screen.getByText("12 members")).toBeInTheDocument();
        expect(screen.queryByText(/This invite comes from/)).toBeNull();
        await user.click(screen.getByRole("button", { name: "Join" }));
        expect(Preview.args.onJoin).toHaveBeenCalled();
    });

    it("names the server of an invite from another server than the user's", () => {
        render(<FromAnotherServer />);
        const fromHost = screen.getByTestId("lattice-join-from-host");
        expect(fromHost).toHaveTextContent("This invite comes from lattice.example.net.");
        expect(screen.getByTestId("lattice-join-preview")).toContainElement(fromHost);
        expect(screen.getByRole("button", { name: "Join" })).toBeEnabled();
    });

    it("joins on Enter", async () => {
        const user = userEvent.setup();
        render(<Preview />);
        await user.type(screen.getByRole("textbox"), "{Enter}");
        expect(Preview.args.onJoin).toHaveBeenCalled();
    });

    it("passes what is typed to the view model", async () => {
        const user = userEvent.setup();
        render(<Empty />);
        expect(screen.getByRole("button", { name: "Join" })).toBeDisabled();
        expect(screen.getByText("Paste an invite link, or a matrix.to address.")).toBeInTheDocument();
        await user.type(screen.getByRole("textbox"), "h");
        expect(Empty.args.onValueChange).toHaveBeenCalledWith("h");
    });

    it("says the whole link is needed", () => {
        render(<NotALink />);
        expect(screen.getByRole("alert")).toHaveTextContent("That isn't an invite link. Paste the whole link.");
        expect(screen.getByRole("textbox")).toHaveAttribute("aria-invalid", "true");
    });

    it("says it is looking the invite up", () => {
        render(<Loading />);
        expect(screen.getByRole("status")).toHaveTextContent("Looking up the invite…");
        expect(screen.getByRole("button", { name: "Join" })).toBeDisabled();
    });

    it("shows no count where there is none", () => {
        render(<NoCount />);
        expect(screen.getByRole("heading", { name: "#harbour:example.org" })).toBeInTheDocument();
        expect(screen.queryByText(/members?$/)).toBeNull();
    });

    it("waits while joining", () => {
        render(<Joining />);
        expect(screen.getByRole("button", { name: "Joining…" })).toBeDisabled();
        expect(screen.getByRole("textbox")).toBeDisabled();
    });

    it("says an invite is invalid, never a code", () => {
        render(<Invalid />);
        expect(screen.getByRole("alert")).toHaveTextContent("This invite is invalid or has expired.");
        expect(screen.queryByText(/LATTICE|M_/)).toBeNull();
        expect(screen.getByRole("button", { name: "Join" })).toBeDisabled();
    });

    it("says the user is banned, and keeps Join to try again", () => {
        render(<Banned />);
        expect(screen.getByRole("alert")).toHaveTextContent("You were banned from this space.");
        expect(screen.getByRole("button", { name: "Join" })).toBeEnabled();
    });

    it("shows a matrix.to address", () => {
        render(<Address />);
        expect(screen.getByText("Join by address")).toBeInTheDocument();
        expect(screen.getByRole("heading", { name: "#harbour:example.org" })).toBeInTheDocument();
    });
});
