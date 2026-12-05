/*
 * Copyright 2026 InterCom contributors
 *
 * SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
 * Please see LICENSE files in the repository root for full details.
 */

import React, { type JSX } from "react";
import { Button, Text } from "@vector-im/compound-web";

import { useViewModel } from "../../core/viewmodel";
import { useI18n } from "../../core/i18n/i18nContext";
import type { RolesSettingsViewModel } from "./RolesSettingsView";
import styles from "./RolesSettingsView.module.css";

/** Asks whether to delete the role, with how many members have it. */
export function DeleteConfirmation({ vm }: Readonly<{ vm: RolesSettingsViewModel }>): JSX.Element | null {
    const { translate: _t } = useI18n();
    const { deleting, busy } = useViewModel(vm);
    if (!deleting) return null;
    return (
        <div className={styles.confirm} role="alertdialog" aria-label={_t("intercom|roles|settings|delete_role")}>
            <Text size="md" weight="semibold">
                {_t("intercom|roles|settings|delete_confirm_title", { name: deleting.name })}
            </Text>
            <Text size="sm" className={styles.description}>
                {_t("intercom|roles|settings|delete_confirm_body", { count: deleting.memberCount })}
            </Text>
            <div className={styles.buttons}>
                <Button kind="primary" destructive size="md" onClick={vm.confirmDeleteRole} disabled={busy}>
                    {_t("intercom|roles|settings|delete_role")}
                </Button>
                <Button kind="secondary" size="md" onClick={vm.cancelDeleteRole}>
                    {_t("action|cancel")}
                </Button>
            </div>
        </div>
    );
}
