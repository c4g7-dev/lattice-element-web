/*
 * Copyright 2026 InterCom contributors
 *
 * SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
 * Please see LICENSE files in the repository root for full details.
 */

import React, { type JSX } from "react";

import { useI18n } from "../../core/i18n/i18nContext";
import styles from "./RoleGroupHeader.module.css";

interface RoleGroupHeaderProps {
    /** The role's name, or undefined for the members without a role shown separately */
    name?: string;
    /** How many members the group has */
    count: number;
}

/**
 * The header of a group of the member list: a role shown separately, `Admin — 2`, or after
 * those groups the members that have no such role, `Members — 12`.
 */
export function RoleGroupHeader({ name, count }: Readonly<RoleGroupHeaderProps>): JSX.Element {
    const { translate: _t } = useI18n();
    const text =
        name === undefined
            ? _t("intercom|roles|group_rest", { count })
            : _t("intercom|roles|group_header", { name, count });
    return (
        <div className={styles.header} role="presentation">
            <span className={styles.text}>{text}</span>
        </div>
    );
}
