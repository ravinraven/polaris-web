<template>
    <div ref="root" class="relative" data-pw="cast">
        <span @click="toggle" v-tooltip="buttonLabel" :aria-label="buttonLabel" :aria-expanded="open" role="button"
            data-pw="cast-button" class="cursor-pointer material-icons-round"
            :class="cast.active ? 'text-accent-600 dark:text-accent-500' : 'text-ls-900 dark:text-ds-200'">
            {{ cast.active ? 'cast_connected' : 'cast' }}
        </span>

        <div v-if="open" data-pw="cast-menu" @keydown.esc.stop="open = false"
            class="absolute bottom-full right-0 z-50 mb-3 flex w-80 max-w-[90vw] flex-col gap-4 p-4 text-sm whitespace-normal
                rounded-md bg-ls-0 dark:bg-ds-900 border border-ls-200 dark:border-ds-700
                shadow-lg shadow-accent-800/20 dark:shadow-accent-900/20">

            <template v-if="cast.active">
                <div class="flex flex-col gap-1">
                    <div class="font-medium text-ls-900 dark:text-ds-0" data-pw="cast-target">
                        Casting to {{ cast.deviceName }}
                    </div>
                    <div class="text-ls-500 dark:text-ds-400">
                        <template v-if="cast.kind == 'server'">
                            Played by the server. It keeps playing if you close this page.
                        </template>
                        <template v-else>
                            Played from this browser. It stops if you close this page.
                        </template>
                    </div>
                </div>
                <Button label="Stop casting" icon="cancel" severity="secondary" size="base" data-pw="cast-stop"
                    @click="stop" />
            </template>

            <template v-else>
                <section class="flex flex-col gap-2" data-pw="cast-server">
                    <div class="font-medium text-ls-900 dark:text-ds-0">From the server</div>
                    <div class="text-ls-500 dark:text-ds-400">
                        Keeps playing if you close this page. Shuffle and repeat are not used.
                    </div>

                    <div v-if="cast.serverAvailability == 'off'" class="text-ls-600 dark:text-ds-300"
                        data-pw="cast-server-off">
                        Not turned on. An administrator can turn it on in Settings, Chromecast.
                    </div>
                    <div v-else-if="cast.serverAvailability == 'failed'" class="text-red-600 dark:text-red-300"
                        data-pw="cast-server-failed">
                        Could not ask the server for devices.
                    </div>
                    <template v-else>
                        <button v-for="device in cast.devices" :key="device.id" type="button" data-pw="cast-device"
                            :disabled="cast.starting" @click="startServer(device)" class="flex items-center gap-2 rounded-md px-3 py-2 text-left
                                text-ls-700 dark:text-ds-200 hover:bg-accent-100 dark:hover:bg-accent-900
                                disabled:opacity-50 disabled:cursor-not-allowed">
                            <span class="material-icons-round text-ls-500 dark:text-ds-400">speaker</span>
                            <span class="min-w-0 grow truncate font-medium">{{ device.name }}</span>
                            <span v-if="device.model" class="truncate text-xs text-ls-400 dark:text-ds-500">{{ device.model }}</span>
                        </button>
                        <div v-if="cast.devices.length == 0" class="text-ls-600 dark:text-ds-300" data-pw="cast-no-devices">
                            {{ cast.loadingDevices || cast.serverAvailability == 'unknown' ? 'Looking for devices…' : 'No devices found.' }}
                        </div>
                    </template>
                </section>

                <section class="flex flex-col gap-2" data-pw="cast-browser-section">
                    <div class="font-medium text-ls-900 dark:text-ds-0">From this browser</div>
                    <div class="text-ls-500 dark:text-ds-400">
                        Stops if you close this page. Uses Google's casting script.
                    </div>
                    <Button label="Choose a device…" icon="cast" severity="secondary" size="base"
                        data-pw="cast-browser" :disabled="cast.starting" @click="startBrowser" />
                </section>
            </template>

            <div v-if="cast.message" class="text-red-600 dark:text-red-300" role="status" data-pw="cast-message">
                {{ cast.message }}
            </div>
        </div>
    </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from "vue";
import { onClickOutside } from "@vueuse/core";

import { CastDevice } from "@/api/dto";
import Button from "@/components/basic/Button.vue";
import { useCastStore } from "@/stores/cast";

const cast = useCastStore();

const open = ref(false);
const root = ref<HTMLElement | null>(null);

const buttonLabel = computed(() => cast.active ? `Casting to ${cast.deviceName}` : "Cast to a device");

onClickOutside(root, () => { open.value = false; });

// Devices take a few seconds to turn up, so the list is refreshed while the menu is open
const REFRESH_MS = 2500;
let refresher: ReturnType<typeof setInterval> | undefined;

watch(open, (isOpen) => {
    clearInterval(refresher);
    if (isOpen && !cast.active) {
        cast.refreshDevices();
        refresher = setInterval(() => cast.refreshDevices(), REFRESH_MS);
    }
});

onBeforeUnmount(() => clearInterval(refresher));

function toggle() {
    open.value = !open.value;
}

async function startServer(device: CastDevice) {
    await cast.startServer(device);
    open.value = !cast.active || !!cast.message;
}

async function startBrowser() {
    await cast.startBrowser();
    open.value = !cast.active || !!cast.message;
}

async function stop() {
    await cast.stop();
    open.value = false;
}
</script>
