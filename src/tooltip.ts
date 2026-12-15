import { Directive } from "vue";

// `v-tooltip="'Play'"` shows a small popover with that text when the element is hovered
// (after a short delay) or reached with the keyboard. It also names the element for screen
// readers, unless it already has a name of its own, which matters for icon-only controls.

const SHOW_DELAY_MS = 450;
const MARGIN = 6;
const VIEWPORT_PADDING = 8;

type Entry = {
	text: string;
	timer?: ReturnType<typeof setTimeout>;
	cleanup: () => void;
	addedLabel: boolean;
};

const entries = new WeakMap<HTMLElement, Entry>();
let popover: HTMLElement | undefined;
let current: HTMLElement | undefined;

function ensurePopover(): HTMLElement {
	if (!popover) {
		popover = document.createElement("div");
		popover.setAttribute("role", "tooltip");
		popover.setAttribute("data-pw", "tooltip");
		popover.className = "fixed z-[1000] pointer-events-none max-w-64 rounded-md px-2 py-1 "
			+ "text-xs font-medium shadow-lg bg-ls-900 text-ls-0 dark:bg-ds-100 dark:text-ds-900";
		document.body.appendChild(popover);
	}
	return popover;
}

function onEscape(event: KeyboardEvent) {
	if (event.key == "Escape") {
		hide();
	}
}

function hide() {
	document.removeEventListener("keydown", onEscape, true);
	current = undefined;
	popover?.remove();
	popover = undefined;
}

function show(el: HTMLElement, text: string) {
	if (!text || !el.isConnected) {
		return;
	}
	const tip = ensurePopover();
	tip.textContent = text;
	tip.style.left = "0px";
	tip.style.top = "0px";
	current = el;
	// Escape closes it even when the pointer, not the keyboard focus, is on the element
	document.addEventListener("keydown", onEscape, true);

	const anchor = el.getBoundingClientRect();
	const size = tip.getBoundingClientRect();

	// Below the element, or above it when there is no room (the player sits at the bottom)
	let top = anchor.bottom + MARGIN;
	if (top + size.height > window.innerHeight - VIEWPORT_PADDING) {
		top = anchor.top - MARGIN - size.height;
	}
	const centered = anchor.left + anchor.width / 2 - size.width / 2;
	const left = Math.min(Math.max(centered, VIEWPORT_PADDING), window.innerWidth - size.width - VIEWPORT_PADDING);

	tip.style.left = `${Math.round(left)}px`;
	tip.style.top = `${Math.round(Math.max(top, VIEWPORT_PADDING))}px`;
}

function setup(el: HTMLElement, text: string): Entry {
	const entry: Entry = { text, cleanup: () => { }, addedLabel: false };

	const schedule = () => {
		clearTimeout(entry.timer);
		entry.timer = setTimeout(() => show(el, entry.text), SHOW_DELAY_MS);
	};
	const dismiss = () => {
		clearTimeout(entry.timer);
		if (current === el) {
			hide();
		}
	};
	const onFocus = () => {
		if (el.matches(":focus-visible")) {
			clearTimeout(entry.timer);
			show(el, entry.text);
		}
	};

	el.addEventListener("mouseenter", schedule);
	el.addEventListener("mouseleave", dismiss);
	el.addEventListener("mousedown", dismiss);
	el.addEventListener("focusin", onFocus);
	el.addEventListener("focusout", dismiss);
	entry.cleanup = () => {
		dismiss();
		el.removeEventListener("mouseenter", schedule);
		el.removeEventListener("mouseleave", dismiss);
		el.removeEventListener("mousedown", dismiss);
		el.removeEventListener("focusin", onFocus);
		el.removeEventListener("focusout", dismiss);
	};
	return entry;
}

function applyText(el: HTMLElement, entry: Entry, text: string) {
	entry.text = text;
	if (current === el) {
		text ? show(el, text) : hide();
	}
	// Name the element for screen readers, unless it has a name already
	if (text && (entry.addedLabel || !el.hasAttribute("aria-label")) && !el.textContent?.trim().replace(/\s+/g, "").match(/[A-Za-z]{3,}/)) {
		el.setAttribute("aria-label", text);
		entry.addedLabel = true;
	} else if (!text && entry.addedLabel) {
		// The tooltip went away: so does the name it gave the element.
		el.removeAttribute("aria-label");
		entry.addedLabel = false;
	}
}

export const tooltip: Directive<HTMLElement, string | undefined> = {
	mounted(el, binding) {
		const entry = setup(el, binding.value ?? "");
		entries.set(el, entry);
		applyText(el, entry, binding.value ?? "");
	},
	updated(el, binding) {
		const entry = entries.get(el);
		if (entry && entry.text !== (binding.value ?? "")) {
			applyText(el, entry, binding.value ?? "");
		}
	},
	unmounted(el) {
		entries.get(el)?.cleanup();
		entries.delete(el);
	},
};

declare module "vue" {
	interface GlobalDirectives {
		vTooltip: typeof tooltip;
	}
}
