import { Button } from "@earendil-works/elanor-react";
import { checkValue, lit, type SessionId, union } from "@earendil-works/pi-roam/v1";
import { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import {
	OpenInNewIcon,
	Popover,
	PublicIcon,
	plugin,
	slotOf,
	useHost,
	usePageSlot,
	usePopup,
} from "@earendil-works/pi-roam/v1/web";
import type { SideCommandsProps } from "@earendil-works/pi-roam/v1/web/transcript";
import { useCallback, useEffect, useState } from "react";
import styles from "./links.module.css";
import { browserPlugin } from "./plugin.ts";

const web = plugin(browserPlugin.name);
const choice = union([lit("ask"), lit("pane"), lit("external")]);
const preference = web.pageSlot<"ask" | "pane" | "external">("link-choice", {
	initial: "ask",
	stored: { version: 1, schema: choice },
});
// A one-shot handoff, never stored in browser history, a route or a person's settings.
const requests = web.pageSlot<readonly string[]>("link-requests", { initial: [] });

type Link = { anchor: HTMLAnchorElement; url: URL; conversation: ConversationKey };

/** Only genuine web links in this session. Leave Pi navigation, app actions and modified clicks alone. */
export function sessionLink(event: MouseEvent, session: SessionId, main: ConversationKey): Link | undefined {
	if (event.defaultPrevented || event.button !== 0 || event.ctrlKey || event.shiftKey || event.altKey || event.metaKey)
		return;
	const anchor = event.target instanceof Element ? event.target.closest<HTMLAnchorElement>("a[href]") : null;
	if (
		!(anchor instanceof HTMLAnchorElement) ||
		anchor.hasAttribute("download") ||
		anchor.isContentEditable ||
		anchor.closest("[data-coding-session]")?.getAttribute("data-coding-session") !== session
	)
		return;
	const url = URL.parse(anchor.href);
	if (
		!url ||
		(url.protocol !== "https:" && url.protocol !== "http:") ||
		url.origin === location.origin ||
		url.username ||
		url.password
	)
		return;
	const key = anchor.closest("[data-transcript]")?.getAttribute("data-transcript");
	const conversation = key && checkValue(ConversationKey, key) === undefined ? (key as ConversationKey) : main;
	return { anchor, url, conversation };
}

/** Mounted by the session even before the Browser pane has been opened. */
export function SessionLinks({ session, conversation, open }: SideCommandsProps<ConversationKey | undefined>) {
	const host = useHost();
	const [mode, setMode] = usePageSlot(preference, session);
	const popup = usePopup();
	const { onOpenChange } = popup;
	const [link, setLink] = useState<Link>();
	const [remember, setRemember] = useState(false);
	const show = useCallback(
		(target: Link) => {
			slotOf(host, requests, `${session}:${target.conversation}`).set((before) => [...before, target.url.href]);
			open(target.conversation);
		},
		[host, session, open],
	);
	useEffect(() => {
		if (mode === "external") return;
		function follow(event: MouseEvent) {
			if (!event.isTrusted) return;
			const target = sessionLink(event, session, conversation);
			if (!target) return;
			event.preventDefault();
			if (mode === "pane") show(target);
			else {
				setRemember(false);
				setLink(target);
				onOpenChange(true);
			}
		}
		document.addEventListener("click", follow);
		return () => document.removeEventListener("click", follow);
	}, [mode, session, conversation, show, onOpenChange]);
	if (!link || !popup.open) return null;
	return (
		<Popover.Root popup={popup}>
			<Popover.Portal>
				<Popover.Positioner align="start" anchor={link.anchor} side="bottom" sideOffset={5}>
					<Popover.Popup className={styles.chooser}>
						<Popover.Title className={styles.site} dir="ltr" title={link.url.href}>
							{link.url.host}
						</Popover.Title>
						<Button
							density="compact"
							iconStart={<PublicIcon />}
							onClick={() => {
								onOpenChange(false);
								if (remember) setMode("pane");
								show(link);
							}}
						>
							Open in Browser pane
						</Button>
						<Button
							density="compact"
							hierarchy="secondary"
							iconStart={<OpenInNewIcon />}
							// biome-ignore lint/a11y/useAnchorContent: Elanor renders the button label inside this anchor.
							render={<a href={link.url.href} target="_blank" rel="noopener noreferrer" />}
							onClick={() => {
								onOpenChange(false);
								if (remember) setMode("external");
							}}
						>
							Open externally
						</Button>
						<label>
							<input
								type="checkbox"
								checked={remember}
								onChange={(event) => setRemember(event.target.checked)}
							/>
							Remember for this session
						</label>
					</Popover.Popup>
				</Popover.Positioner>
			</Popover.Portal>
		</Popover.Root>
	);
}

export function useBrowserLinks(session: SessionId, conversation: ConversationKey) {
	const [mode, setMode] = usePageSlot(preference, session);
	const key = `${session}:${conversation}`;
	const [pending] = usePageSlot(requests, key);
	const inbox = slotOf(useHost(), requests, key);
	// Don't replay an unserved request if the pane is closed while starting or access is denied.
	useEffect(() => () => inbox.remove(), [inbox]);
	return {
		reset: mode !== "ask" && (
			<button
				type="button"
				title="Ask where to open links"
				aria-label="Ask where to open links"
				onClick={() => setMode("ask")}
			>
				<PublicIcon size={16} />
			</button>
		),
		take: pending.length
			? () => {
					const urls = inbox.read();
					inbox.remove();
					return urls;
				}
			: undefined,
	};
}
