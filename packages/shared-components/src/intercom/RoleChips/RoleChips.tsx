/*
 * Copyright 2026 InterCom contributors
 *
 * SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
 * Please see LICENSE files in the repository root for full details.
 */

import React, { type JSX } from "react";
import classNames from "classnames";

import { type RoleColour, roleColourProps } from "../RoleColour";
import { useI18n } from "../../core/i18n/i18nContext";
import styles from "./RoleChips.module.css";

/** One of a member's roles, as a chip shows it. */
export interface RoleChip {
    id: string;
    name: string;
    /** The role's colour; undefined for a role without one, whose dot is grey */
    colour?: RoleColour;
}

/** A dot in a role's colour, grey for a role without one. */
export function RoleDot({ colour, className }: Readonly<{ colour?: RoleColour; className?: string }>): JSX.Element {
    const colouring = roleColourProps(colour, "dot");
    return (
        <span
            aria-hidden
            className={classNames(styles.dot, colouring?.className, { [styles.noColour]: !colour }, className)}
            style={colouring?.style}
        />
    );
}

interface RoleChipsProps {
    /** The member's roles in rank order, the highest first */
    roles: readonly RoleChip[];
    className?: string;
}

/**
 * A member's roles as small chips, each with a dot in the role's colour, in rank order. Nothing
 * is drawn for a member without roles.
 */
export function RoleChips({ roles, className }: Readonly<RoleChipsProps>): JSX.Element | null {
    const { translate: _t } = useI18n();
    if (roles.length === 0) return null;
    return (
        <ul className={classNames(styles.chips, className)} aria-label={_t("intercom|roles|chips_label")}>
            {roles.map((role) => (
                <li key={role.id} className={styles.chip}>
                    <RoleDot colour={role.colour} />
                    <span className={styles.name}>{role.name}</span>
                </li>
            ))}
        </ul>
    );
}
