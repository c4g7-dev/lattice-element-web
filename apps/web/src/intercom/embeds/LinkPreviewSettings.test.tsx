/*
Copyright 2026 InterCom contributors

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

// @vitest-environment happy-dom

import React from "react";
import { render, screen, waitFor } from "test-utils-rtl";
import userEvent from "@testing-library/user-event";
import { getMockClientWithEventEmitter, mockClientMethodsServer, mockClientMethodsUser } from "test-utils";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { LinkPreviewSettings } from "./LinkPreviewSettings";
import SettingsStore from "../../settings/SettingsStore";
import { SettingLevel } from "../../settings/SettingLevel";
import MatrixClientBackedController from "../../settings/controllers/MatrixClientBackedController";
import { LabGroup } from "../../settings/Settings";
import { POP_OUT_ON_LEAVE_SETTING } from "./MiniPlayerStore";

const LINK_PREVIEWS = "Link previews";
const SENDER_ONLY = "In encrypted chats: only previews made by the sender";
const SEND = "Send previews with my links";
const POP_OUT = "Pop out a playing video when I leave the chat";
const SETTINGS = [
    "urlPreviewsEnabled",
    "urlPreviewsEnabled_e2ee",
    "urlPreviewsEnabled_e2ee_bundled_only",
    "feature_msc4095_url_preview_bundle",
    "Lattice.popOutVideoOnLeave",
] as const;

function renderSettings(): void {
    render(<LinkPreviewSettings />);
}

describe("LinkPreviewSettings", () => {
    let client: ReturnType<typeof getMockClientWithEventEmitter>;

    beforeEach(() => {
        client = MatrixClientBackedController.matrixClient = getMockClientWithEventEmitter({
            ...mockClientMethodsServer(),
            ...mockClientMethodsUser(),
            // The homeserver lets its users preview links
            getCachedCapabilities: vi.fn().mockReturnValue({}),
            getCapabilities: vi.fn().mockResolvedValue({}),
        });
    });

    afterEach(async () => {
        for (const setting of SETTINGS) await SettingsStore.setValue(setting, null, SettingLevel.DEVICE, null);
    });

    it("has Lattice's defaults: previews on, only the sender's in encrypted chats, and sent with one's links", () => {
        renderSettings();
        expect(screen.getByRole("heading", { name: "Chat" })).toBeInTheDocument();
        expect(screen.getByLabelText(LINK_PREVIEWS)).toBeChecked();
        expect(screen.getByLabelText(SENDER_ONLY)).toBeChecked();
        expect(screen.getByLabelText(SEND)).toBeChecked();
        expect(
            screen.getByText("Off, your homeserver may fetch the previews too, and then sees the links."),
        ).toBeInTheDocument();

        expect(SettingsStore.getValue("urlPreviewsEnabled")).toBe(true);
        expect(SettingsStore.getValue("urlPreviewsEnabled_e2ee")).toBe(true);
        expect(SettingsStore.getValue("urlPreviewsEnabled_e2ee_bundled_only")).toBe(true);
        expect(SettingsStore.getValue("feature_msc4095_url_preview_bundle")).toBe(true);
    });

    it("is out of labs", () => {
        expect(SettingsStore.isFeature("feature_msc4095_url_preview_bundle")).toBe(false);
        expect(SettingsStore.getLabGroup("feature_msc4095_url_preview_bundle")).not.toBe(LabGroup.Messaging);
    });

    it("turns previews off in every room, and the two others with them", async () => {
        renderSettings();
        await userEvent.click(screen.getByLabelText(LINK_PREVIEWS));
        await waitFor(() => expect(screen.getByLabelText(LINK_PREVIEWS)).not.toBeChecked());
        expect(SettingsStore.getValueAt(SettingLevel.DEVICE, "urlPreviewsEnabled")).toBe(false);
        expect(SettingsStore.getValueAt(SettingLevel.DEVICE, "urlPreviewsEnabled_e2ee")).toBe(false);
        expect(screen.getByLabelText(SENDER_ONLY)).toBeDisabled();
        expect(screen.getByLabelText(SEND)).toBeDisabled();
        // Meanwhile only the senders' previews would be used: nothing asks the homeserver once they are on again
        expect(SettingsStore.getValue("urlPreviewsEnabled_e2ee_bundled_only")).toBe(true);

        await userEvent.click(screen.getByLabelText(LINK_PREVIEWS));
        await waitFor(() => expect(screen.getByLabelText(LINK_PREVIEWS)).toBeChecked());
        expect(SettingsStore.getValue("urlPreviewsEnabled_e2ee")).toBe(true);
        expect(screen.getByLabelText(SENDER_ONLY)).toBeChecked();
    });

    it("lets the homeserver fetch previews in encrypted chats once the sender's alone are not wanted", async () => {
        renderSettings();
        await userEvent.click(screen.getByLabelText(SENDER_ONLY));
        await waitFor(() => expect(screen.getByLabelText(SENDER_ONLY)).not.toBeChecked());
        expect(SettingsStore.getValue("urlPreviewsEnabled_e2ee_bundled_only")).toBe(false);
    });

    it("stops sending previews, which leaves showing them alone", async () => {
        renderSettings();
        await userEvent.click(screen.getByLabelText(SEND));
        await waitFor(() => expect(screen.getByLabelText(SEND)).not.toBeChecked());
        expect(SettingsStore.getValue("feature_msc4095_url_preview_bundle")).toBe(false);
        // Showing the previews a message came with does not hang on sending one's own
        expect(SettingsStore.getValue("urlPreviewsEnabled_e2ee_bundled_only")).toBe(true);
    });

    it("pops a playing video out when its chat is left only once asked to, on this device", async () => {
        renderSettings();
        expect(SettingsStore.getValue("Lattice.popOutVideoOnLeave")).toBe(false);
        expect(screen.getByLabelText(POP_OUT)).not.toBeChecked();
        expect(
            screen.getByText(
                "Otherwise it pauses, and goes on from the same moment when you play it again. A paused video stays where it is.",
            ),
        ).toBeInTheDocument();

        await userEvent.click(screen.getByLabelText(POP_OUT));
        await waitFor(() => expect(screen.getByLabelText(POP_OUT)).toBeChecked());
        expect(SettingsStore.getValueAt(SettingLevel.DEVICE, "Lattice.popOutVideoOnLeave")).toBe(true);
        expect(SettingsStore.getValue(POP_OUT_ON_LEAVE_SETTING)).toBe(true);

        await userEvent.click(screen.getByLabelText(POP_OUT));
        await waitFor(() => expect(screen.getByLabelText(POP_OUT)).not.toBeChecked());
        expect(SettingsStore.getValue("Lattice.popOutVideoOnLeave")).toBe(false);
    });

    it("is off and cannot be changed when the homeserver does not preview links", () => {
        vi.mocked(client.getCachedCapabilities).mockReturnValue({
            "m.preview_url": { enabled: false },
        } as never);
        renderSettings();
        expect(screen.getByLabelText(LINK_PREVIEWS)).not.toBeChecked();
        expect(screen.getByLabelText(LINK_PREVIEWS)).toBeDisabled();
    });
});
