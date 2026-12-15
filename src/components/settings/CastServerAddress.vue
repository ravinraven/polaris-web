<template>
	<div class="flex flex-col gap-2">
		<InputText v-model="address" id="cast-server-address" icon="cast"
			label="Server address for casting from the browser" placeholder="http://192.168.1.10:5050"
			class="max-w-md" clearable />
		<p class="text-sm text-ls-500 dark:text-ds-500 max-w-md">
			A Cast device fetches songs from this server itself. When casting from the browser, it uses the
			address of this page, unless you set another here. It is needed when this page is open as
			localhost, which a Cast device cannot reach. Leave it empty otherwise.
		</p>
	</div>
</template>

<script setup lang="ts">
import { computed } from "vue";

import InputText from "@/components/basic/InputText.vue";
import { usePreferencesStore } from "@/stores/preferences";

const preferences = usePreferencesStore();

const address = computed({
	get: () => preferences.castServerAddress,
	set: (value: string) => { preferences.castServerAddress = value; },
});
</script>
