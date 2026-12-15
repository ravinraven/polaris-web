<template>
	<div class="grow overflow-y-auto -mx-4 px-4" data-pw="cast-settings-page">
		<Section class="flex flex-col gap-4">
			<SectionTitle label="Cast" />
			<div class="max-w-3xl text-sm text-ls-600 dark:text-ds-300 flex flex-col gap-2">
				<p>
					Lets users play music on Google Cast devices (Chromecast, Google TV, Nest speakers and
					others) from the server. The server finds the devices on its
					network and tells them what to play, so playback goes on when the page that started it is closed.
					It is off until you turn it on.
				</p>
				<p>
					The server and the devices must be on the same network, and the devices must be able to reach the
					server. See the server's Cast documentation for containers, firewalls and devices that are
					not found automatically.
				</p>
			</div>
			<Toggle v-model="toggle" label="Allow playing on Cast devices from the server" data-pw="cast-settings-toggle"
				:disabled="enabled === undefined || saving" />
			<div v-if="failed" class="text-sm text-red-600 dark:text-red-300" data-pw="cast-settings-error">
				Could not save the setting. Try again.
			</div>
		</Section>
	</div>
</template>

<script setup lang="ts">
import { computed, onMounted, Ref, ref, watch } from "vue";

import { getSettings, putSettings } from "@/api/endpoints";
import Section from "@/components/basic/Section.vue";
import SectionTitle from "@/components/basic/SectionTitle.vue";
import Toggle from "@/components/basic/Toggle.vue";
import { useCastStore } from "@/stores/cast";

const cast = useCastStore();

// Unknown (undefined) until the setting is loaded
const enabled: Ref<boolean | undefined> = ref(undefined);
const toggle = computed({
	get: () => enabled.value ?? false,
	set: (value: boolean) => { enabled.value = value; },
});
const saving = ref(false);
const failed = ref(false);

onMounted(async () => {
	try {
		enabled.value = (await getSettings()).chromecast_enabled;
	} catch {
		failed.value = true;
	}
});

watch(enabled, async (value, previous) => {
	// Changes from undefined are the setting being loaded, not the user's doing
	if (value === undefined || previous === undefined) {
		return;
	}
	saving.value = true;
	failed.value = false;
	try {
		await putSettings({ chromecast_enabled: value });
		// The cast menu asks again
		cast.serverAvailability = "unknown";
	} catch {
		failed.value = true;
		enabled.value = previous;
	} finally {
		saving.value = false;
	}
});
</script>
