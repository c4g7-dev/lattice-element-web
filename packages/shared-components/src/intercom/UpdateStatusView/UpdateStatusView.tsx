/*
 * Copyright 2026 InterCom contributors
 *
 * SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
 * Please see LICENSE files in the repository root for full details.
 */

import React, { type JSX, useId } from "react";
import classNames from "classnames";
import ChevronRightIcon from "@vector-im/compound-design-tokens/assets/web/icons/chevron-right";

import styles from "./UpdateStatusView.module.css";
import { LatticeMark } from "../LatticeMark";
import { type ViewModel, useViewModel } from "../../core/viewmodel";
import { useI18n } from "../../core/i18n/i18nContext";
import { type UpdaterPhase } from "../UpdaterSettingsView";

/** How far a download is. */
export interface UpdateStatusDownload {
    /** Bytes received */
    done: number;
    /** Bytes of the whole file; 0 where that is not known */
    total: number;
    bytesPerSecond: number;
}

/** One step the updater took. */
export interface UpdateStatusLogLine {
    /** When, ready to show (a time of day) */
    time: string;
    text: string;
}

export interface UpdateStatusViewSnapshot {
    /** Where the update stands; nothing is shown while "idle" */
    phase: UpdaterPhase;
    /** The newer release, once one is known, e.g. `1.12.35-intercom.7` */
    latestVersion?: string;
    /** While downloading */
    download?: UpdateStatusDownload;
    /** The last steps, oldest first */
    log: UpdateStatusLogLine[];
    /** Whether the steps are shown */
    expanded: boolean;
    /** The first line of what is new in the release that is offered, as plain text; two lines at most are shown */
    summary?: string;
}

export interface UpdateStatusViewActions {
    /** Shows or hides the steps */
    onToggleDetails: () => void;
    /** Puts the card of an update that is offered away, until another release or the next start */
    onLater: () => void;
    /** Installs the update that is ready and starts the app again */
    onRestart: () => void;
    /** Looks for the update again after a failure */
    onRetry: () => void;
    /** Opens the page of the newer release */
    onOpenReleasePage: () => void;
    /** Shows the notes of the release that is offered: "What's new ›" */
    onShowNotes: () => void;
}

/** The view model of the update status bar. */
export type UpdateStatusViewModel = ViewModel<UpdateStatusViewSnapshot, UpdateStatusViewActions>;

interface UpdateStatusViewProps {
    /** The view model */
    vm: UpdateStatusViewModel;
}

/** `1.5 MB`, `186 MB`: decimal units, as download pages give them. */
export function formatUpdateBytes(bytes: number): string {
    if (!Number.isFinite(bytes) || bytes < 0) return "0 B";
    if (bytes < 1000) return `${Math.round(bytes)} B`;
    const units = ["kB", "MB", "GB", "TB"];
    let value = bytes / 1000;
    let unit = 0;
    while (value >= 1000 && unit < units.length - 1) {
        value /= 1000;
        unit++;
    }
    return `${value >= 100 ? Math.round(value) : Math.round(value * 10) / 10} ${units[unit]}`;
}

/**
 * A card over the user panel that says where an update of the app stands while there is something
 * to say, drawn as the panel under it is. Its head is the app's mark and a short title that is
 * never cut off ("Update ready", "Downloading update", "The update failed"), with the release on a
 * line of its own under it, which may wrap. Under the head, across the whole card: the bar of a
 * download and how far it is; for an update that is offered, the first line of what is new (two
 * lines at most) with "What's new ›", which opens the notes; then the buttons, side by side and of
 * one width ("Later" and "Update", "Details" and "Retry"), one above the other only where the card
 * is too narrow for two. A click on the title of an update on its way shows the last steps with
 * their times. Nothing is rendered while the updater is idle.
 */
export function UpdateStatusView({ vm }: Readonly<UpdateStatusViewProps>): JSX.Element | null {
    const { translate: _t } = useI18n();
    const { phase, latestVersion, download, log, expanded, summary } = useViewModel(vm);
    const detailsId = useId();
    if (phase === "idle") return null;

    let title: string;
    switch (phase) {
        case "checking":
            title = _t("intercom|update_status|checking");
            break;
        case "downloading":
            title = _t("intercom|update_status|downloading_title");
            break;
        case "verifying":
            title = _t("intercom|update_status|verifying");
            break;
        case "unpacking":
            title = _t("intercom|update_status|unpacking");
            break;
        case "ready":
            title = _t("intercom|update_status|ready_title");
            break;
        case "installing":
            title = _t("intercom|update_status|installing");
            break;
        case "manual":
            title = _t("intercom|update_status|manual_title");
            break;
        default:
            title = _t("intercom|update_status|failed");
    }

    // How far a download is, in words under its bar
    let progress: string | undefined;
    if (phase === "downloading" && download) {
        const parts: string[] = [];
        if (download.total > 0) {
            parts.push(`${Math.floor((download.done / download.total) * 100)} %`);
            parts.push(`${formatUpdateBytes(download.done)} / ${formatUpdateBytes(download.total)}`);
        } else if (download.done > 0) {
            parts.push(formatUpdateBytes(download.done));
        }
        if (download.bytesPerSecond > 0) parts.push(`${formatUpdateBytes(download.bytesPerSecond)}/s`);
        if (parts.length > 0) progress = parts.join(" · ");
    }

    // How much of the bar is filled: what is known of a download, and otherwise a piece that
    // moves (or stands still for who asked for less motion)
    const known = phase === "downloading" && download && download.total > 0;
    const fraction = known ? Math.min(1, download.done / download.total) : undefined;
    const settled = phase === "ready" || phase === "manual" || phase === "error";
    const offered = phase === "ready" || phase === "manual";
    const version = latestVersion ? _t("intercom|update_status|version", { version: latestVersion }) : undefined;
    const detailsLabel = expanded ? _t("intercom|update_status|hide_details") : _t("intercom|update_status|details");

    return (
        <div className={styles.wrap}>
            <section
                className={classNames(styles.card, "mx_IntercomUpdateStatus")}
                aria-label={_t("intercom|update_status|label")}
                data-testid="intercom-update-status"
                data-phase={phase}
            >
                <div className={styles.head}>
                    <LatticeMark variant={settled ? "still" : "loading"} size="32px" className={styles.mark} />
                    <div className={styles.heading}>
                        {offered ? (
                            <span className={styles.title} role="status">
                                {title}
                            </span>
                        ) : (
                            // An update on its way, or one that failed: the title shows its steps
                            <button
                                type="button"
                                className={classNames(styles.title, styles.toggle, {
                                    [styles.error]: phase === "error",
                                })}
                                aria-expanded={expanded}
                                aria-controls={detailsId}
                                title={detailsLabel}
                                onClick={vm.onToggleDetails}
                            >
                                <span role="status">{title}</span>
                            </button>
                        )}
                        {version && (
                            <span className={styles.version} data-testid="intercom-update-version">
                                {version}
                            </span>
                        )}
                    </div>
                </div>
                {!settled && (
                    <div className={styles.progress}>
                        <div
                            className={classNames(styles.track, {
                                [styles.indeterminate]: fraction === undefined,
                            })}
                            role="progressbar"
                            aria-label={_t("intercom|update_status|progress")}
                            aria-valuemin={0}
                            aria-valuemax={100}
                            aria-valuenow={fraction === undefined ? undefined : Math.round(fraction * 100)}
                            aria-valuetext={progress}
                        >
                            <div
                                className={styles.fill}
                                style={
                                    fraction === undefined ? undefined : { width: `${(fraction * 100).toFixed(1)}%` }
                                }
                            />
                        </div>
                        {progress && (
                            <span className={styles.progressText} data-testid="intercom-update-progress">
                                {progress}
                            </span>
                        )}
                    </div>
                )}
                {offered && (
                    <button
                        type="button"
                        className={styles.notes}
                        onClick={vm.onShowNotes}
                        aria-label={
                            latestVersion
                                ? _t("intercom|update_status|whats_new_in", { version: latestVersion })
                                : _t("intercom|update_status|whats_new")
                        }
                    >
                        {summary && (
                            <span className={styles.summary} data-testid="intercom-update-summary">
                                {summary}
                            </span>
                        )}
                        <span className={styles.more}>
                            {_t("intercom|update_status|whats_new")}
                            <ChevronRightIcon width="16px" height="16px" aria-hidden />
                        </span>
                    </button>
                )}
                {(offered || phase === "error") && (
                    <div className={styles.actions}>
                        {offered && (
                            <button type="button" className={styles.action} onClick={vm.onLater}>
                                {_t("intercom|update_status|later")}
                            </button>
                        )}
                        {phase === "ready" && (
                            <button
                                type="button"
                                className={classNames(styles.action, styles.primary)}
                                onClick={vm.onRestart}
                            >
                                {_t("intercom|update_status|restart")}
                            </button>
                        )}
                        {phase === "manual" && (
                            <button
                                type="button"
                                className={classNames(styles.action, styles.primary)}
                                onClick={vm.onOpenReleasePage}
                            >
                                {_t("intercom|update_status|release_page")}
                            </button>
                        )}
                        {phase === "error" && (
                            <>
                                <button
                                    type="button"
                                    className={styles.action}
                                    aria-expanded={expanded}
                                    aria-controls={detailsId}
                                    onClick={vm.onToggleDetails}
                                >
                                    {detailsLabel}
                                </button>
                                <button
                                    type="button"
                                    className={classNames(styles.action, styles.primary)}
                                    onClick={vm.onRetry}
                                >
                                    {_t("intercom|update_status|retry")}
                                </button>
                            </>
                        )}
                    </div>
                )}
                {expanded && (
                    <ol id={detailsId} className={styles.log} aria-label={_t("intercom|update_status|log_label")}>
                        {log.length === 0 && <li className={styles.empty}>{_t("intercom|update_status|log_empty")}</li>}
                        {log.map((line, i) => (
                            // Lines are only ever added at the end and dropped at the start
                            <li key={`${log.length - i}:${line.time}`}>
                                <time>{line.time}</time> {line.text}
                            </li>
                        ))}
                    </ol>
                )}
            </section>
        </div>
    );
}
