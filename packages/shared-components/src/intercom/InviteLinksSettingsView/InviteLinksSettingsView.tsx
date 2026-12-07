/*
 * Copyright 2026 InterCom contributors
 *
 * SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
 * Please see LICENSE files in the repository root for full details.
 */

import React, { type JSX } from "react";
import { Button, InlineSpinner, Text } from "@vector-im/compound-web";

import styles from "./InviteLinksSettingsView.module.css";
import { type ViewModel, useViewModel } from "../../core/viewmodel";
import { useI18n } from "../../core/i18n/i18nContext";
import { type InviteErrorKind, type InviteRemainingTime, inviteErrorText, remainingTimeText } from "../InviteLinkText";

/**
 * - loading: the links are being fetched;
 * - ready: the links are listed;
 * - off: the helper account is not in the space, so there are no links;
 * - failed: the service did not answer (see `error`), with a retry.
 */
export type InviteLinksSettingsStatus = "loading" | "ready" | "off" | "failed";

/** A row of the table. */
export interface InviteLinksSettingsRow {
    code: string;
    url: string;
    /** Who made it: their name in the space, or their ID */
    creator: string;
    uses: number;
    maxUses: number | null;
    /** Time left; null when it never expires */
    remaining: InviteRemainingTime | null;
    /** Whether the user may revoke it: they made it, or may change the space's settings */
    canRevoke: boolean;
    revoking: boolean;
}

export interface InviteLinksSettingsViewSnapshot {
    status: InviteLinksSettingsStatus;
    links: InviteLinksSettingsRow[];
    /** Whether the user may turn invite links on (status "off") */
    canTurnOn: boolean;
    /** Whether the user may turn them off: remove the helper account (after a confirmation) */
    canTurnOff: boolean;
    /** Turning invite links on or off */
    working: boolean;
    error?: InviteErrorKind;
}

export interface InviteLinksSettingsViewActions {
    onRevoke: (code: string) => void;
    onTurnOn: () => void;
    onTurnOff: () => void;
    onRetry: () => void;
}

/** The view model of Space settings → Invites. */
export type InviteLinksSettingsViewModel = ViewModel<InviteLinksSettingsViewSnapshot, InviteLinksSettingsViewActions>;

interface InviteLinksSettingsViewProps {
    vm: InviteLinksSettingsViewModel;
}

/**
 * Space settings → Invites: the space's active invite links (code, who made it, uses, when it
 * expires) each with Revoke, and "Turn off invite links".
 */
export function InviteLinksSettingsView({ vm }: Readonly<InviteLinksSettingsViewProps>): JSX.Element {
    const { translate: _t } = useI18n();
    const { status, links, canTurnOn, canTurnOff, working, error } = useViewModel(vm);

    let body: JSX.Element;
    if (status === "loading") {
        body = (
            <div className={styles.loading} role="status">
                <InlineSpinner />
                <Text size="sm">{_t("intercom|invites|settings_loading")}</Text>
            </div>
        );
    } else if (status === "off") {
        body = (
            <div className={styles.off}>
                <Text size="md">{_t("intercom|invites|settings_off")}</Text>
                {canTurnOn && (
                    <>
                        <Text size="sm" className={styles.description}>
                            {_t("intercom|invites|settings_turn_on_text")}
                        </Text>
                        <div>
                            <Button kind="primary" size="md" onClick={vm.onTurnOn} disabled={working}>
                                {working ? _t("intercom|invites|turning_on") : _t("intercom|invites|turn_on")}
                            </Button>
                        </div>
                    </>
                )}
            </div>
        );
    } else if (status === "failed") {
        body = (
            <div>
                <Button kind="secondary" size="md" onClick={vm.onRetry}>
                    {_t("action|retry")}
                </Button>
            </div>
        );
    } else if (links.length === 0) {
        body = (
            <Text size="sm" className={styles.empty}>
                {_t("intercom|invites|settings_empty")}
            </Text>
        );
    } else {
        body = (
            <table className={styles.table}>
                <thead>
                    <tr>
                        <th scope="col">{_t("intercom|invites|column_code")}</th>
                        <th scope="col">{_t("intercom|invites|column_creator")}</th>
                        <th scope="col">{_t("intercom|invites|column_uses")}</th>
                        <th scope="col">{_t("intercom|invites|column_expires")}</th>
                        <th scope="col">
                            <span className={styles.visuallyHidden}>{_t("intercom|invites|column_actions")}</span>
                        </th>
                    </tr>
                </thead>
                <tbody>
                    {links.map((link) => (
                        <tr key={link.code} data-testid={`lattice-invite-row-${link.code}`}>
                            <td>
                                <code className={styles.code} title={link.url}>
                                    {link.code}
                                </code>
                            </td>
                            <td className={styles.creator}>{link.creator}</td>
                            <td className={styles.number}>
                                {link.maxUses === null
                                    ? String(link.uses)
                                    : _t("intercom|invites|uses_of", { uses: link.uses, max: link.maxUses })}
                            </td>
                            <td>
                                {link.remaining
                                    ? _t("intercom|invites|expires_in_short", {
                                          time: remainingTimeText(link.remaining, _t),
                                      })
                                    : _t("intercom|invites|never")}
                            </td>
                            <td className={styles.actionCell}>
                                {link.canRevoke && (
                                    <Button
                                        kind="secondary"
                                        destructive
                                        size="md"
                                        className={styles.revoke}
                                        onClick={() => vm.onRevoke(link.code)}
                                        disabled={link.revoking}
                                        aria-label={_t("intercom|invites|revoke_label", { code: link.code })}
                                    >
                                        {_t("intercom|invites|revoke")}
                                    </Button>
                                )}
                            </td>
                        </tr>
                    ))}
                </tbody>
            </table>
        );
    }

    return (
        <div className={styles.root} data-testid="lattice-invite-links-settings">
            <Text size="sm" className={styles.description}>
                {_t("intercom|invites|settings_description")}
            </Text>
            {body}
            {error && (
                <Text size="sm" className={styles.error} role="alert">
                    {inviteErrorText(error, _t)}
                </Text>
            )}
            {canTurnOff && status !== "off" && (
                <div className={styles.turnOff}>
                    <Text size="sm" className={styles.description}>
                        {_t("intercom|invites|turn_off_text")}
                    </Text>
                    <div>
                        <Button kind="secondary" destructive size="md" onClick={vm.onTurnOff} disabled={working}>
                            {_t("intercom|invites|turn_off")}
                        </Button>
                    </div>
                </div>
            )}
        </div>
    );
}
