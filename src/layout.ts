import { computed } from "vue";
import { useRoute } from "vue-router";
import { useLocalStorage } from "@vueuse/core";

/**
 * Pages are either for browsing music (the queue sits beside them, ready for songs to be
 * dragged in) or "wide" pages such as settings, which need the room more than the queue.
 * Routes mark themselves wide with `meta: { wide: true }`.
 *
 * Whether the queue is open is remembered separately for each kind of page, so hiding it in
 * settings does not hide it while browsing.
 */
type PageKind = "browse" | "wide";

declare module "vue-router" {
	interface RouteMeta {
		/** The page needs the room more than the queue: it is hidden there unless asked for */
		wide?: boolean;
	}
}

const queueOpen = useLocalStorage<Record<PageKind, boolean>>(
	"polaris.layout.queue-open",
	{ browse: true, wide: false },
	{ mergeDefaults: true },
);

/** Share of the width the queue takes, when it is open */
export const QUEUE_WIDTH_DEFAULT = 0.36;
export const QUEUE_WIDTH_MIN = 0.25;
export const QUEUE_WIDTH_MAX = 0.5;

const storedQueueWidth = useLocalStorage<number>("polaris.layout.queue-width", QUEUE_WIDTH_DEFAULT);

export function useLayout() {
	const route = useRoute();

	const pageKind = computed<PageKind>(() => route.matched.some(r => r.meta.wide) ? "wide" : "browse");

	const isQueueOpen = computed(() => queueOpen.value[pageKind.value]);

	function toggleQueue() {
		queueOpen.value = { ...queueOpen.value, [pageKind.value]: !isQueueOpen.value };
	}

	const queueWidth = computed({
		get: () => clampQueueWidth(storedQueueWidth.value),
		set: (value: number) => { storedQueueWidth.value = clampQueueWidth(value); },
	});

	return { isQueueOpen, toggleQueue, queueWidth };
}

function clampQueueWidth(value: number): number {
	if (!Number.isFinite(value)) {
		return QUEUE_WIDTH_DEFAULT;
	}
	return Math.min(QUEUE_WIDTH_MAX, Math.max(QUEUE_WIDTH_MIN, value));
}
