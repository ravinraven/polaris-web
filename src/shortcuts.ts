import { onMounted, onUnmounted, ref } from "vue";

// Keyboard shortcuts of the whole app. Components register the ones they can carry out with
// `useShortcuts`, one global listener finds the right one, and the help dialog lists them all.
//
// Shortcuts are single keys, so they never fire while typing in a field, with a modifier held
// (those belong to the browser), or when a list or control that is focused already uses the key.

export type ShortcutGroup = "Playback" | "Navigation" | "General";

export type Shortcut = {
	/** Keys that trigger it: `event.key` values (`n`, `?`, `ArrowLeft`), or `Space` */
	keys: string[];
	/** How the keys are shown in the help, one entry for each way of pressing them */
	display: string[];
	description: string;
	group: ShortcutGroup;
	/** Only when nothing has the keyboard focus, because focused lists and sliders use arrows */
	whenNothingFocused?: boolean;
	/** False for shortcuts that another entry already describes in the help */
	listed?: boolean;
	action: () => void;
};

type Registration = { shortcuts: Shortcut[] };

const registrations = new Set<Registration>();
const version = ref(0);

export const helpOpen = ref(false);

// Most pages put the keyboard in their filter box when they open. After a page was opened with a
// shortcut that would end the shortcuts (the keys would be typed into the box), so then the box
// is left alone, until the next page. Search is the exception: a page that is only a box.
let suppressAutofocusUntil = 0;

export function suppressAutofocusBriefly() {
	suppressAutofocusUntil = Date.now() + 500;
}

export function shouldAutofocus(fieldId: string | undefined): boolean {
	return fieldId == "search" || Date.now() > suppressAutofocusUntil;
}

export function openShortcutsHelp() {
	helpOpen.value = true;
}

export function closeShortcutsHelp() {
	helpOpen.value = false;
}

/** All shortcuts that are available now, for the help dialog */
export function listShortcuts(): Shortcut[] {
	void version.value;
	return [...registrations].flatMap(r => r.shortcuts).filter(s => s.listed !== false);
}

/** Makes shortcuts available while the calling component is on screen */
export function useShortcuts(make: () => Shortcut[]) {
	const registration: Registration = { shortcuts: [] };
	onMounted(() => {
		registration.shortcuts = make();
		registrations.add(registration);
		version.value++;
	});
	onUnmounted(() => {
		registrations.delete(registration);
		version.value++;
	});
}

function normalize(key: string): string {
	return key.length == 1 ? key.toLowerCase() : key;
}

function eventKey(event: KeyboardEvent): string {
	return event.code == "Space" ? "Space" : normalize(event.key);
}

function isTextEntry(element: Element | null): boolean {
	if (!element) {
		return false;
	}
	const tag = element.tagName;
	if (tag == "TEXTAREA" || tag == "SELECT" || (element as HTMLElement).isContentEditable) {
		return true;
	}
	if (tag == "INPUT") {
		const type = (element as HTMLInputElement).type;
		return !["checkbox", "radio", "button", "submit", "range"].includes(type);
	}
	return false;
}

// Controls that already act on Space and Enter when they have the focus
function isActivatable(element: Element | null): boolean {
	return !!element?.closest("button, a[href], summary, [role=button], [role=switch], [role=slider], [role=menuitem], [role=option], [role=tab]");
}

export function handleKey(event: KeyboardEvent) {
	if (event.defaultPrevented || event.isComposing) {
		return;
	}
	if (event.ctrlKey || event.metaKey || event.altKey) {
		return;
	}

	const target = event.target instanceof Element ? event.target : null;

	// Places that use letters themselves, like the type-ahead search of file trees
	if (target?.closest("[data-no-shortcuts]")) {
		return;
	}

	if (isTextEntry(target)) {
		// Escape leaves a field, so that the shortcuts work again
		if (event.key == "Escape") {
			(target as HTMLElement).blur();
		}
		return;
	}

	if (event.key == "Escape" && helpOpen.value) {
		closeShortcutsHelp();
		event.preventDefault();
		return;
	}

	const key = eventKey(event);
	if ((key == "Space" || key == "Enter") && isActivatable(target)) {
		return;
	}
	// A key with Shift is another key, except for symbols that need Shift to be typed
	if (event.shiftKey && key.length == 1 && /[a-z0-9]/.test(key)) {
		return;
	}

	const nothingFocused = !target || target === document.body || target === document.documentElement;

	for (const registration of registrations) {
		for (const shortcut of registration.shortcuts) {
			if (!shortcut.keys.some(k => normalize(k) == key)) {
				continue;
			}
			if (shortcut.whenNothingFocused && !nothingFocused) {
				continue;
			}
			event.preventDefault();
			shortcut.action();
			return;
		}
	}
}

/** Starts listening to the keyboard while the calling component is on screen */
export function useShortcutListener() {
	onMounted(() => window.addEventListener("keydown", handleKey));
	onUnmounted(() => window.removeEventListener("keydown", handleKey));
}
