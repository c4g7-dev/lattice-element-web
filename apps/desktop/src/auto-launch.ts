/*
Copyright 2025 New Vector Ltd.

SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
Please see LICENSE files in the repository root for full details.
*/

import BaseAutoLaunch from "auto-launch";

import Store from "./store.js";
import { getConfig } from "./config.js";
import { getBuildConfig } from "./build-config.js";
import { desktopEntryPlaces, entryValues, refreshAutostartEntry } from "./intercom-desktop-entries.js";

export type AutoLaunchState = "enabled" | "minimised" | "disabled";

// Wrapper around auto-launch to get/set the `isHidden` option
export class AutoLaunch extends BaseAutoLaunch {
    private static internalInstance?: AutoLaunch;

    public static get instance(): AutoLaunch {
        if (!AutoLaunch.internalInstance) {
            if (!Store.instance) throw new Error("Store not initialized");
            AutoLaunch.internalInstance = new AutoLaunch({
                name: getConfig().brand,
                isHidden: Store.instance.get("openAtLoginMinimised"),
                mac: {
                    useLaunchAgent: true,
                },
            });
        }
        return AutoLaunch.internalInstance;
    }

    public async getState(): Promise<AutoLaunchState> {
        if (!(await this.isEnabled())) {
            return "disabled";
        }
        return this.opts.isHiddenOnLaunch ? "minimised" : "enabled";
    }

    /**
     * Lattice: on Linux, auto-launch names the entry it writes after the program file ("Name=intercom",
     * "Comment=intercomstartup script"), which is what the system's list of startup apps shows. The
     * entry keeps its file name, the one auto-launch looks for; it gets the app's name and description.
     */
    public async enable(): Promise<void> {
        await super.enable();
        if (process.platform === "linux") {
            const { brand, description, desktopName } = getBuildConfig();
            await refreshAutostartEntry(desktopEntryPlaces(desktopName), entryValues(brand, description, desktopName));
        }
    }

    public async setState(state: AutoLaunchState): Promise<void> {
        const openAtLoginMinimised = state === "minimised";
        Store.instance?.set("openAtLoginMinimised", openAtLoginMinimised);
        this.opts.isHiddenOnLaunch = openAtLoginMinimised;

        if (state !== "disabled") {
            return this.enable();
        } else {
            return this.disable();
        }
    }
}
