/*
 * Copyright 2026 InterCom contributors
 *
 * SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
 * Please see LICENSE files in the repository root for full details.
 */

import React, { type JSX, useId } from "react";
import { Button, InlineSpinner, Text } from "@vector-im/compound-web";

import styles from "./JoinInviteView.module.css";
import { type ViewModel, useViewModel } from "../../core/viewmodel";
import { useI18n } from "../../core/i18n/i18nContext";
import { type InviteErrorKind, inviteErrorText } from "../InviteLinkText";

/**
 * Where the dialog stands:
 * - empty: nothing typed yet;
 * - not_a_link: what is typed is neither an invite link nor a matrix.to address;
 * - loading: the invite's preview is being fetched;
 * - ready: the preview (or the address) is shown and Join can be pressed;
 * - joining: the invite is being redeemed and the space joined;
 * - failed: see `error`; the preview stays where there is one, and Join tries again.
 */
export type JoinInviteStatus = "empty" | "not_a_link" | "loading" | "ready" | "joining" | "failed";

/** What the invite's server says of the space. */
export interface JoinInvitePreview {
    /** Its name, or its address where it has no name; null when it has neither */
    name: string | null;
    topic: string | null;
    /** The people in it; null when the server could not count them */
    memberCount: number | null;
}

export interface JoinInviteViewSnapshot {
    /** What is in the field */
    value: string;
    status: JoinInviteStatus;
    /** For an invite link, once known */
    preview?: JoinInvitePreview;
    /** For a matrix.to address: the room's alias or ID */
    address?: string;
    error?: InviteErrorKind;
    /** For a link on another server than the user's own: its host, named under the preview */
    fromHost?: string;
}

export interface JoinInviteViewActions {
    onValueChange: (value: string) => void;
    onJoin: () => void;
}

/** The view model of "Join with an invite link". */
export type JoinInviteViewModel = ViewModel<JoinInviteViewSnapshot, JoinInviteViewActions>;

interface JoinInviteViewProps {
    vm: JoinInviteViewModel;
}

/**
 * "Join with an invite link": a field for the link, the space it leads to (its name, topic and
 * how many are in it), and Join.
 */
export function JoinInviteView({ vm }: Readonly<JoinInviteViewProps>): JSX.Element {
    const { translate: _t } = useI18n();
    const { value, status, preview, address, error, fromHost } = useViewModel(vm);
    const fieldId = useId();
    const hintId = useId();
    const canJoin = status === "ready" || (status === "failed" && (!!preview || !!address));

    return (
        <form
            className={styles.root}
            data-testid="lattice-join-invite"
            onSubmit={(e) => {
                e.preventDefault();
                if (canJoin) vm.onJoin();
            }}
        >
            <label className={styles.label} htmlFor={fieldId}>
                {_t("intercom|invites|join_field_label")}
            </label>
            <input
                id={fieldId}
                className={styles.field}
                value={value}
                placeholder="https://matrix.example.org/invite/Ab3dE9xY"
                aria-describedby={hintId}
                aria-invalid={status === "not_a_link"}
                autoFocus
                spellCheck={false}
                autoComplete="off"
                onChange={(e) => vm.onValueChange(e.target.value)}
                disabled={status === "joining"}
            />
            <Text
                size="sm"
                id={hintId}
                className={status === "not_a_link" ? styles.error : styles.hint}
                role={status === "not_a_link" ? "alert" : undefined}
            >
                {status === "not_a_link" ? _t("intercom|invites|join_not_a_link") : _t("intercom|invites|join_hint")}
            </Text>

            {status === "loading" && (
                <div className={styles.loading} role="status">
                    <InlineSpinner />
                    <Text size="sm">{_t("intercom|invites|join_loading")}</Text>
                </div>
            )}

            {preview && (
                <div className={styles.card} data-testid="lattice-join-preview">
                    <Text size="sm" weight="semibold" className={styles.kicker}>
                        {_t("intercom|invites|invited_to")}
                    </Text>
                    <Text as="h3" size="lg" weight="semibold" className={styles.name}>
                        {preview.name ?? _t("intercom|invites|unnamed_space")}
                    </Text>
                    {preview.topic && (
                        <Text size="sm" className={styles.topic}>
                            {preview.topic}
                        </Text>
                    )}
                    {preview.memberCount !== null && (
                        <Text size="sm" className={styles.members}>
                            {_t("intercom|invites|members", { count: preview.memberCount })}
                        </Text>
                    )}
                    {fromHost && (
                        <Text size="sm" className={styles.fromHost} data-testid="lattice-join-from-host">
                            {_t("intercom|invites|join_from_host", { host: fromHost })}
                        </Text>
                    )}
                </div>
            )}

            {address && (
                <div className={styles.card} data-testid="lattice-join-address">
                    <Text size="sm" weight="semibold" className={styles.kicker}>
                        {_t("intercom|invites|join_by_address")}
                    </Text>
                    <Text as="h3" size="lg" weight="semibold" className={styles.name}>
                        {address}
                    </Text>
                </div>
            )}

            {status === "failed" && error && (
                <Text size="sm" className={styles.error} role="alert">
                    {inviteErrorText(error, _t)}
                </Text>
            )}

            <div className={styles.buttons}>
                <Button kind="primary" size="md" type="submit" disabled={!canJoin}>
                    {status === "joining" ? _t("intercom|invites|joining") : _t("intercom|invites|join")}
                </Button>
                {status === "joining" && <InlineSpinner />}
            </div>
        </form>
    );
}
