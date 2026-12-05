/*
 * Copyright 2026 InterCom contributors
 *
 * SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
 * Please see LICENSE files in the repository root for full details.
 */

import { type CSSProperties } from "react";

import styles from "./RoleColour.module.css";

/**
 * A role's colour as it is drawn: one shade for the dark themes and one for the light ones, each
 * made readable (3:1) on its theme's background where the colour itself is not.
 */
export interface RoleColour {
    /** `#rrggbb` for the dark themes */
    dark: string;
    /** `#rrggbb` for the light themes */
    light: string;
}

/** What gives an element a role's colour: a class and the two shades it picks from. */
export interface RoleColourProps {
    className: string;
    style: CSSProperties;
}

/**
 * The class and style that colour an element with a role's colour, its text (`"text"`) or its
 * background (`"dot"`), in the shade of the theme the app is in. Undefined without a colour.
 */
export function roleColourProps(colour: RoleColour | undefined, kind: "text" | "dot"): RoleColourProps | undefined {
    if (!colour) return undefined;
    return {
        className: kind === "text" ? styles.text : styles.dot,
        style: {
            "--lattice-role-colour-dark": colour.dark,
            "--lattice-role-colour-light": colour.light,
        } as CSSProperties,
    };
}
