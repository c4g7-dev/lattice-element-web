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

import * as stories from "./InvitePeopleView.stories";

const {
    Link,
    LinkWithUsesAndAddress,
    Copied,
    Editing,
    Loading,
    TurnOn,
    TurningOn,
    AskAdmin,
    Address,
    CreateAddress,
    NoAddressAskAdmin,
    Private,
    Failed,
} = composeStories(stories);

describe("InvitePeopleView", () => {
    it("shows the search, the link and how long it lasts", () => {
        render(<Link />);
        expect(screen.getByRole("searchbox", { name: "Search for people to invite" })).toBeInTheDocument();
        expect(screen.getByRole("heading", { name: "Or send an invite link to a friend" })).toBeInTheDocument();
        expect(screen.getByRole("textbox", { name: "Invite link" })).toHaveValue(
            "https://matrix.example.org/invite/Ab3dE9xY",
        );
        expect(screen.getByText(/Your invite link expires in 7 days\./)).toBeInTheDocument();
        expect(screen.getByRole("button", { name: "Copy" })).toBeInTheDocument();
        expect(screen.queryByRole("button", { name: "Copy the space's address instead" })).toBeNull();
    });

    it("says the uses, and offers the space's address", async () => {
        const user = userEvent.setup();
        render(<LinkWithUsesAndAddress />);
        expect(screen.getByText(/Your invite link expires in 12 hours or after 10 uses\./)).toBeInTheDocument();
        await user.click(screen.getByRole("button", { name: "Copy the space's address instead" }));
        expect(LinkWithUsesAndAddress.args.onCopyAddress).toHaveBeenCalled();
    });

    it("copies, edits and searches through the view model", async () => {
        const user = userEvent.setup();
        render(<Link />);
        await user.click(screen.getByRole("button", { name: "Copy" }));
        expect(Link.args.onCopy).toHaveBeenCalled();
        await user.click(screen.getByRole("button", { name: "Edit invite link" }));
        expect(Link.args.onEdit).toHaveBeenCalled();
        await user.type(screen.getByRole("searchbox"), "g");
        expect(Link.args.onSearch).toHaveBeenCalledWith("g");
    });

    it("says Copied once it has copied", () => {
        render(<Copied />);
        expect(screen.getByRole("button", { name: "Copied" })).toBeInTheDocument();
    });

    it("offers how long and how often, and a new link", async () => {
        const user = userEvent.setup();
        render(<Editing />);
        expect(screen.getByRole("combobox", { name: "Expire after" })).toHaveTextContent("1 day");
        expect(screen.getByRole("combobox", { name: "Max number of uses" })).toHaveTextContent("10 uses");
        await user.click(screen.getByRole("button", { name: "Generate a new link" }));
        expect(Editing.args.onGenerate).toHaveBeenCalled();
        await user.click(screen.getByRole("button", { name: "Cancel" }));
        expect(Editing.args.onCancelEdit).toHaveBeenCalled();
    });

    /** The list of a dropdown, found through its combobox. */
    const listOf = (name: string): HTMLElement => {
        const combobox = screen.getByRole("combobox", { name });
        return document.getElementById(combobox.getAttribute("aria-controls")!)!;
    };

    it("lists the choices of Expire after", async () => {
        const user = userEvent.setup();
        render(<Editing />);
        await user.click(screen.getByRole("combobox", { name: "Expire after" }));
        const options = within(listOf("Expire after"))
            .getAllByRole("option")
            .map((o) => o.textContent?.trim());
        expect(options).toEqual(["30 minutes", "1 hour", "6 hours", "12 hours", "1 day", "7 days", "Never"]);
        await user.click(within(listOf("Expire after")).getByRole("option", { name: "Never" }));
        expect(Editing.args.onExpiryChange).toHaveBeenCalledWith(0);
    });

    it("lists the choices of Max number of uses", async () => {
        const user = userEvent.setup();
        render(<Editing />);
        await user.click(screen.getByRole("combobox", { name: "Max number of uses" }));
        const options = within(listOf("Max number of uses"))
            .getAllByRole("option")
            .map((o) => o.textContent?.trim());
        expect(options).toEqual(["No limit", "1 use", "5 uses", "10 uses", "25 uses", "50 uses", "100 uses"]);
    });

    it("says it is getting the link", () => {
        render(<Loading />);
        expect(screen.getByRole("status")).toHaveTextContent("Getting your invite link…");
    });

    it("offers to turn invite links on, with what the helper account does", async () => {
        const user = userEvent.setup();
        render(<TurnOn />);
        expect(
            screen.getByText(
                "Lattice Server's helper account joins Harbour Club to invite the people who open your links. It can only invite.",
            ),
        ).toBeInTheDocument();
        await user.click(screen.getByRole("button", { name: "Turn on invite links" }));
        expect(TurnOn.args.onTurnOn).toHaveBeenCalled();
    });

    it("waits while turning on", () => {
        render(<TurningOn />);
        expect(screen.getByRole("button", { name: "Turning on invite links…" })).toBeDisabled();
    });

    it("asks others to ask an admin, without the search", () => {
        render(<AskAdmin />);
        expect(screen.getByText("An admin can turn on invite links for this space.")).toBeInTheDocument();
        expect(screen.queryByRole("searchbox")).toBeNull();
    });

    it("gives a public space's address", () => {
        render(<Address />);
        expect(screen.getByRole("heading", { name: "Send the space's address to a friend" })).toBeInTheDocument();
        expect(screen.getByRole("textbox", { name: "Space address" })).toHaveValue(
            "https://matrix.to/#/#harbour:example.org",
        );
    });

    it("offers to create an address", async () => {
        const user = userEvent.setup();
        render(<CreateAddress />);
        expect(screen.getByText(":example.org")).toBeInTheDocument();
        await user.type(screen.getByRole("textbox", { name: "Space address" }), "s");
        expect(CreateAddress.args.onAddressLocalpartChange).toHaveBeenCalledWith("harbour-clubs");
        await user.click(screen.getByRole("button", { name: "Create address" }));
        expect(CreateAddress.args.onCreateAddress).toHaveBeenCalled();
    });

    it("asks an admin for an address", () => {
        render(<NoAddressAskAdmin />);
        expect(
            screen.getByText("This space has no address yet. An admin can give it one in the space's settings."),
        ).toBeInTheDocument();
    });

    it("says a private space needs Lattice Server", () => {
        render(<Private />);
        expect(
            screen.getByText(
                "Invite links for private spaces need Lattice Server. You can still invite people by name.",
            ),
        ).toBeInTheDocument();
    });

    it("says the server can't be reached, never a code, and offers to try again", async () => {
        const user = userEvent.setup();
        render(<Failed />);
        expect(screen.getByRole("alert")).toHaveTextContent("Can't reach the server of this invite.");
        await user.click(screen.getByRole("button", { name: "Retry" }));
        expect(Failed.args.onRetry).toHaveBeenCalled();
    });
});
