/*
Copyright 2026 The InterCom contributors

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import { readFile } from "node:fs/promises";

import { type Locator, type Page } from "@playwright/test";

import { test, expect } from "../../element-web-test";
import { getSampleFilePath } from "../../sample-files";
import { type ElementAppPage } from "../../pages/ElementAppPage";

/** The tray of pictures and files above the main composer. */
const trayOf = (app: ElementAppPage): Locator => app.getComposer().getByRole("list", { name: "Attachments" });

/** Pastes the sample files into the main composer, as the clipboard would. */
async function pasteFiles(app: ElementAppPage, files: { name: string; type: string }[]): Promise<void> {
    const field = app.getComposerField();
    await expect(field).toHaveAttribute("contenteditable", "true");
    const contents = await Promise.all(
        files.map(async ({ name, type }) => ({
            name,
            type,
            data: (await readFile(getSampleFilePath(name))).toString("base64"),
        })),
    );
    await field.evaluate((element, contents) => {
        const clipboardData = new DataTransfer();
        for (const { name, type, data } of contents) {
            clipboardData.items.add(new File([Uint8Array.fromBase64!(data)], name, { type }));
        }
        element.dispatchEvent(new ClipboardEvent("paste", { clipboardData, bubbles: true, cancelable: true }));
    }, contents);
}

/** The pictures of the room's newest gallery, by the number it says it holds. */
const gallery = (page: Page, count: number): Locator =>
    page.locator(".mx_RoomView_body").getByRole("group", { name: `${count} images` });

/** Opens the room and waits for its composer. */
async function openRoom(page: Page, app: ElementAppPage, name: string): Promise<void> {
    await app.viewRoomByName(name);
    await expect(app.getComposerField()).toBeVisible();
}

test.describe("Attachment tray", () => {
    test.use({ displayName: "Alice" });

    test.describe("in the composer", () => {
        test.beforeEach(async ({ page, app, user: _user }) => {
            await app.client.createRoom({ name: "Pictures" });
            await openRoom(page, app, "Pictures");
        });

        test("sends files without text with Enter", async ({ page, app }) => {
            await app.setComposerInputFiles("room", [getSampleFilePath("riot.png"), getSampleFilePath("element.png")]);
            await expect(trayOf(app).getByRole("listitem")).toHaveCount(2);

            // Nothing typed: Enter sends the files all the same, as one gallery
            await app.getComposerField().press("Enter");
            await expect(trayOf(app)).not.toBeVisible();
            await expect(gallery(page, 2)).toBeVisible();
            await expect(app.getComposerField()).toHaveText("");
        });

        test("sends the text as the gallery's caption", async ({ page, app }) => {
            await app.setComposerInputFiles("room", [getSampleFilePath("riot.png"), getSampleFilePath("element.png")]);
            await app.getComposerField().pressSequentially("Two logos");
            await app.getComposerField().press("Enter");
            await expect(gallery(page, 2)).toBeVisible();
            await expect(page.locator(".mx_RoomView_body").getByText("Two logos")).toBeVisible();
        });

        test("takes one file out with its button and empties with Escape", async ({ page, app }) => {
            await app.setComposerInputFiles("room", [
                getSampleFilePath("riot.png"),
                getSampleFilePath("element.png"),
                getSampleFilePath("1sec.ogg"),
            ]);
            const tray = trayOf(app);
            await expect(tray.getByRole("listitem")).toHaveCount(3);

            await tray.getByRole("button", { name: "Remove attachment element.png" }).click();
            await expect(tray.getByRole("listitem")).toHaveCount(2);
            await expect(tray.getByText("element.png")).not.toBeVisible();

            await app.getComposerField().press("Escape");
            await expect(tray).not.toBeVisible();
            // Nothing was sent
            await expect(
                page.locator(".mx_RoomView_body .mx_MImageBody, .mx_RoomView_body .mx_IntercomGallery"),
            ).toHaveCount(0);
        });

        test("takes the last file out with Backspace in an empty composer", async ({ app }) => {
            await app.setComposerInputFiles("room", [getSampleFilePath("riot.png"), getSampleFilePath("element.png")]);
            const tray = trayOf(app);
            await expect(tray.getByRole("listitem")).toHaveCount(2);

            await app.getComposerField().press("Backspace");
            await expect(tray.getByRole("listitem")).toHaveCount(1);
            await expect(tray.getByText("riot.png")).toBeVisible();
            await expect(tray.getByText("element.png")).not.toBeVisible();
        });

        test("takes several pasted pictures at once", async ({ page, app }) => {
            await pasteFiles(app, [
                { name: "riot.png", type: "image/png" },
                { name: "element.png", type: "image/png" },
                { name: "riot.png", type: "image/png" },
            ]);
            await expect(trayOf(app).getByRole("listitem")).toHaveCount(3);
            await app.getComposerField().press("Enter");
            await expect(trayOf(app)).not.toBeVisible();
            await expect(gallery(page, 3)).toBeVisible();
        });

        test("refuses a file over the server's upload limit and keeps the tray empty", async ({ page, app }) => {
            // A limit smaller than the picture
            for (const url of ["**/_matrix/client/v1/media/config", "**/_matrix/media/v3/config"]) {
                await page.route(url, (route) => route.fulfill({ json: { "m.upload.size": 4096 } }));
            }
            await page.reload();
            await openRoom(page, app, "Pictures");

            await app.setComposerInputFiles("room", getSampleFilePath("riot.png"));
            const dialog = page.getByRole("dialog", { name: "Upload Error" });
            await expect(dialog.getByText(/too large/)).toBeVisible();
            await dialog.getByRole("button", { name: "OK" }).click();
            await expect(trayOf(app)).not.toBeVisible();
        });
    });

    test.describe("in the rich text editor", () => {
        test.use({ labsFlags: ["feature_wysiwyg_composer"] });

        test.beforeEach(async ({ page, app, user: _user }) => {
            await app.client.createRoom({ name: "Rich pictures" });
            await openRoom(page, app, "Rich pictures");
        });

        test("sends files without text with Enter", async ({ page, app }) => {
            await app.setComposerInputFiles("room", [getSampleFilePath("riot.png"), getSampleFilePath("element.png")]);
            await expect(trayOf(app).getByRole("listitem")).toHaveCount(2);

            await app.getComposerField().click();
            await app.getComposerField().press("Enter");
            await expect(trayOf(app)).not.toBeVisible();
            await expect(gallery(page, 2)).toBeVisible();
        });

        test("sends the text as the gallery's caption", async ({ page, app }) => {
            await app.setComposerInputFiles("room", [getSampleFilePath("riot.png"), getSampleFilePath("element.png")]);
            await expect(trayOf(app).getByRole("listitem")).toHaveCount(2);
            await app.getComposerField().click();
            await app.getComposerField().pressSequentially("Two logos");
            await app.getComposerField().press("Enter");
            await expect(trayOf(app)).not.toBeVisible();
            await expect(gallery(page, 2)).toBeVisible();
            await expect(page.locator(".mx_RoomView_body").getByText("Two logos")).toBeVisible();
            await expect(app.getComposerField()).toHaveText("");
        });

        test("empties the tray with Escape", async ({ app }) => {
            await app.setComposerInputFiles("room", getSampleFilePath("riot.png"));
            await expect(trayOf(app).getByRole("listitem")).toHaveCount(1);
            await app.getComposerField().click();
            await app.getComposerField().press("Escape");
            await expect(trayOf(app)).not.toBeVisible();
        });
    });

    test.describe("in an encrypted room", () => {
        test.beforeEach(async ({ page, app, user: _user }) => {
            await app.client.createRoom({
                name: "Secret pictures",
                initial_state: [
                    { type: "m.room.encryption", state_key: "", content: { algorithm: "m.megolm.v1.aes-sha2" } },
                ],
            });
            await openRoom(page, app, "Secret pictures");
        });

        test("sends the pictures encrypted", async ({ page, app }) => {
            await app.setComposerInputFiles("room", [getSampleFilePath("riot.png"), getSampleFilePath("element.png")]);
            await app.getComposerField().press("Enter");
            await expect(gallery(page, 2)).toBeVisible();

            // Each picture went as an encrypted event with an encrypted file. The gallery is drawn from the
            // local echoes, so the events are waited for until the server has them
            await expect
                .poll(
                    async () =>
                        app.client.evaluate((client) => {
                            const room = client.getRooms().find((r) => r.name === "Secret pictures")!;
                            return room
                                .getLiveTimeline()
                                .getEvents()
                                .filter((event) => event.getContent().msgtype === "m.image" && !event.status)
                                .map((event) => ({
                                    encrypted: event.isEncrypted(),
                                    file: Boolean(event.getContent().file),
                                    url: event.getContent().url ?? null,
                                }));
                        }),
                    { timeout: 20_000 },
                )
                .toEqual([
                    { encrypted: true, file: true, url: null },
                    { encrypted: true, file: true, url: null },
                ]);
        });
    });
});
