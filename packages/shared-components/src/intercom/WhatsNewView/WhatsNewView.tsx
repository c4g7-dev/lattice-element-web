/*
 * Copyright 2026 InterCom contributors
 *
 * SPDX-License-Identifier: AGPL-3.0-only OR GPL-3.0-only OR LicenseRef-Element-Commercial
 * Please see LICENSE files in the repository root for full details.
 */

import React, { type JSX, useId } from "react";
import { Button, Heading } from "@vector-im/compound-web";
import ChevronRightIcon from "@vector-im/compound-design-tokens/assets/web/icons/chevron-right";
import CloseIcon from "@vector-im/compound-design-tokens/assets/web/icons/close";

import styles from "./WhatsNewView.module.css";
import { type ViewModel, useViewModel } from "../../core/viewmodel";
import { useI18n } from "../../core/i18n/i18nContext";
import { LatticeMark } from "../LatticeMark";
import { type HighlightCategory, type NotesInline, NotesText } from "../ReleaseNotesView";

/** The sections of what is new: the highlights' three, or "What changed" for notes without highlights. */
export type WhatsNewCategory = HighlightCategory | "changes";

/** One item: a title in bold and a sentence under it. */
export interface WhatsNewItem {
    /** Absent for a change of older notes that has no bold lead: the sentence stands alone */
    title?: string;
    text: NotesInline[];
}

/** One section, under a heading in its colour. */
export interface WhatsNewSection {
    category: WhatsNewCategory;
    items: WhatsNewItem[];
}

/** A release between the one installed before and this one, under a row that opens it. */
export interface WhatsNewEarlierRelease {
    /** e.g. `1.12.36-intercom.19` */
    version: string;
    sections: WhatsNewSection[];
    expanded: boolean;
}

export interface WhatsNewViewSnapshot {
    /** The newest release shown, e.g. `1.12.36-intercom.20` */
    version: string;
    /** The day it was published, ready to show; absent where that is not known */
    date?: string;
    /** The release's picture, from the app itself; without one a band with Lattice's mark */
    picture?: { src: string; alt: string };
    /** Its sections, empty ones left out */
    sections: WhatsNewSection[];
    /** The releases before it that this update brought too, newest first */
    earlier: WhatsNewEarlierRelease[];
    /** The release's page on GitHub: "Full release notes" */
    releaseUrl: string;
}

export interface WhatsNewViewActions {
    /** Opens or closes the row of an earlier release */
    onToggleEarlier: (version: string) => void;
    /** "Got it", or the close button */
    onDismiss: () => void;
}

export type WhatsNewViewModel = ViewModel<WhatsNewViewSnapshot, WhatsNewViewActions>;

/** The heading of a section. */
function useCategoryLabel(): (category: WhatsNewCategory) => string {
    const { translate: _t } = useI18n();
    return (category) => {
        switch (category) {
            case "new":
                return _t("intercom|whats_new|new");
            case "improved":
                return _t("intercom|whats_new|improved");
            case "fixed":
                return _t("intercom|whats_new|fixed");
            default:
                return _t("intercom|whats_new|changes");
        }
    };
}

function Sections({ sections, level }: Readonly<{ sections: WhatsNewSection[]; level: "h3" | "h4" }>): JSX.Element {
    const { translate: _t } = useI18n();
    const labelOf = useCategoryLabel();
    if (sections.length === 0) {
        return <p className={styles.nothing}>{_t("intercom|whats_new|nothing")}</p>;
    }
    return (
        <div className={styles.sections}>
            {sections.map(({ category, items }) => (
                <section key={category} className={styles.section} data-category={category}>
                    <Heading as={level} size="sm" weight="semibold" className={styles.sectionHeading}>
                        {labelOf(category)}
                    </Heading>
                    <ul className={styles.items}>
                        {items.map((item, i) => (
                            // oxlint-disable-next-line react/no-array-index-key -- the items of the notes never change places
                            <li key={i} className={styles.item}>
                                {item.title && <span className={styles.itemTitle}>{item.title}</span>}
                                {item.text.length > 0 && (
                                    <span className={item.title ? styles.itemText : styles.itemAlone}>
                                        <NotesText runs={item.text} />
                                    </span>
                                )}
                            </li>
                        ))}
                    </ul>
                </section>
            ))}
        </div>
    );
}

function EarlierRelease({
    release,
    onToggle,
}: Readonly<{ release: WhatsNewEarlierRelease; onToggle: (version: string) => void }>): JSX.Element {
    const { translate: _t } = useI18n();
    const bodyId = useId();
    return (
        <section className={styles.earlier} data-expanded={release.expanded}>
            <Heading as="h3" size="sm" weight="regular" className={styles.earlierHeading}>
                <button
                    type="button"
                    className={styles.earlierToggle}
                    aria-expanded={release.expanded}
                    aria-controls={release.expanded ? bodyId : undefined}
                    onClick={() => onToggle(release.version)}
                >
                    <span className={styles.earlierLabel}>
                        {_t(
                            "intercom|whats_new|also_in",
                            { version: release.version },
                            { v: (text) => <span className={styles.earlierVersion}>{text}</span> },
                        )}
                    </span>
                    <ChevronRightIcon className={styles.chevron} width="20px" height="20px" aria-hidden />
                </button>
            </Heading>
            {release.expanded && (
                <div id={bodyId} className={styles.earlierBody}>
                    <Sections sections={release.sections} level="h4" />
                </div>
            )}
        </section>
    );
}

/**
 * What is new after an update, in the manner of a changelog: the release's picture (or a band
 * with Lattice's mark), "What's new" with the version and the day, the highlights under New,
 * Improved and Fixed, a row for each earlier release the update brought, and at the foot a link
 * to the full release notes and "Got it". It scrolls within its frame and never grows past the
 * window. The body of a dialog: whoever shows it gives it the frame and Escape.
 */
export function WhatsNewView({ vm }: Readonly<{ vm: WhatsNewViewModel }>): JSX.Element {
    const { translate: _t } = useI18n();
    const { version, date, picture, sections, earlier, releaseUrl } = useViewModel(vm);
    const titleId = useId();
    return (
        <section className={styles.root} aria-labelledby={titleId} data-testid="intercom-whats-new">
            {/* oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- what scrolls must be reachable with the keyboard to be scrolled */}
            <div className={styles.scroll} tabIndex={0}>
                {picture ? (
                    <img className={styles.picture} src={picture.src} alt={picture.alt} draggable={false} />
                ) : (
                    <div className={styles.band} data-testid="intercom-whats-new-band" aria-hidden>
                        <LatticeMark variant="still" size="56px" className={styles.mark} />
                    </div>
                )}
                <div className={styles.body}>
                    <header className={styles.head}>
                        <Heading as="h2" size="md" weight="semibold" id={titleId} className={styles.title}>
                            {_t("intercom|whats_new|heading")}
                        </Heading>
                        <p className={styles.meta}>
                            {date ? _t("intercom|whats_new|version_date", { version, date }) : version}
                        </p>
                    </header>
                    <Sections sections={sections} level="h3" />
                    {earlier.length > 0 && (
                        <div className={styles.earlierList}>
                            {earlier.map((release) => (
                                <EarlierRelease key={release.version} release={release} onToggle={vm.onToggleEarlier} />
                            ))}
                        </div>
                    )}
                </div>
            </div>
            <footer className={styles.foot}>
                <a className={styles.all} href={releaseUrl} target="_blank" rel="noreferrer noopener">
                    {_t("intercom|whats_new|full_notes")}
                    <ChevronRightIcon width="18px" height="18px" aria-hidden />
                </a>
                <Button size="md" kind="primary" autoFocus onClick={vm.onDismiss}>
                    {_t("intercom|whats_new|got_it")}
                </Button>
            </footer>
            <button type="button" className={styles.close} aria-label={_t("action|close")} onClick={vm.onDismiss}>
                <CloseIcon width="20px" height="20px" aria-hidden />
            </button>
        </section>
    );
}
