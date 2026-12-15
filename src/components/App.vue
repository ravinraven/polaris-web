<template>
	<div class="h-full flex flex-col bg-ls-50 dark:bg-ds-800 select-none" @contextmenu.prevent>
		<div class="flex flex-1 min-h-0 hidden lg:inline-flex">
			<Sidebar class="shrink-0 my-8" />
			<div ref="split" class="grow min-w-0 flex">
				<router-view class="grow min-w-0 px-8 xl:px-16 py-8 min-h-0" />
				<!-- Hidden rather than removed, so the queue keeps its scroll position and selection -->
				<div v-show="isQueueOpen" role="separator" aria-orientation="vertical" aria-label="Resize the queue"
					:aria-valuenow="Math.round(queueWidth * 100)" :aria-valuemin="QUEUE_WIDTH_MIN * 100"
					:aria-valuemax="QUEUE_WIDTH_MAX * 100" tabindex="0" data-pw="queue-resizer"
					class="group relative z-10 -mr-1 w-2 shrink-0 cursor-col-resize focus-visible:outline-hidden"
					v-tooltip="'Drag to resize, double-click to reset'"
					@pointerdown="startResize" @pointermove="resize" @pointerup="stopResize"
					@pointercancel="stopResize" @dblclick="queueWidth = QUEUE_WIDTH_DEFAULT" @keydown="resizeWithKeys">
					<div class="absolute inset-y-0 left-1/2 w-0.5 -translate-x-1/2 transition-colors"
						:class="resizing ? 'bg-accent-500' : 'group-hover:bg-accent-400 group-focus-visible:bg-accent-500'" />
				</div>
				<Playlist v-show="isQueueOpen" :style="{ flexBasis: `${queueWidth * 100}%` }"
					class="shrink-0 min-w-0 min-h-0 border-l border-ls-200 dark:border-ds-700" />
			</div>
		</div>
		<Player class="grow lg:grow-0 border-t border-ls-200 dark:border-ds-700" />
		<SidePanelSetup class="hidden lg:inline-flex z-100" />
		<FloatingWidgetSetup class="hidden lg:inline-flex z-101" />
		<ShortcutsHelp />
	</div>
</template>

<script setup lang="ts">
import { ref, useTemplateRef } from 'vue';

import FloatingWidgetSetup from '@/components/basic/FloatingWidgetSetup.vue';
import SidePanelSetup from '@/components/basic/SidePanelSetup.vue';
import Sidebar from '@/components/Sidebar.vue';
import Player from '@/components/playback/Player.vue';
import Playlist from '@/components/playback/Playlist.vue';
import ShortcutsHelp from '@/components/ShortcutsHelp.vue';
import { openShortcutsHelp, useShortcutListener, useShortcuts } from '@/shortcuts';
import { QUEUE_WIDTH_DEFAULT, QUEUE_WIDTH_MAX, QUEUE_WIDTH_MIN, useLayout } from '@/layout';

const { isQueueOpen, toggleQueue, queueWidth } = useLayout();

const split = useTemplateRef("split");
const resizing = ref(false);

function startResize(event: PointerEvent) {
	if (event.button != 0) {
		return;
	}
	(event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
	resizing.value = true;
}

function resize(event: PointerEvent) {
	const area = split.value?.getBoundingClientRect();
	if (!resizing.value || !area?.width) {
		return;
	}
	queueWidth.value = (area.right - event.clientX) / area.width;
}

function stopResize(event: PointerEvent) {
	(event.currentTarget as HTMLElement).releasePointerCapture?.(event.pointerId);
	resizing.value = false;
}

function resizeWithKeys(event: KeyboardEvent) {
	const step = 0.02;
	if (event.key == "ArrowLeft") {
		queueWidth.value += step;
	} else if (event.key == "ArrowRight") {
		queueWidth.value -= step;
	} else {
		return;
	}
	event.preventDefault();
	event.stopPropagation();
}

useShortcutListener();

useShortcuts(() => [
	{
		keys: ["/"], display: ["/"], group: "General", description: "Filter or search",
		action: () => {
			const field = document.querySelector<HTMLInputElement>("input#filter, input#search");
			field?.focus();
			field?.select();
		},
	},
	{ keys: ["?"], display: ["?"], group: "General", description: "Show this list", action: openShortcutsHelp },
	{ keys: ["q"], display: ["Q"], group: "General", description: "Show or hide the queue", action: toggleQueue },
]);
</script>
