<template>
    <a @click="props.action" v-tooltip="wide ? undefined : props.label" :class="[
        props.current ? 'bg-accent-600 dark:bg-accent-700 text-ls-0 dark:text-ds-0'
            : 'text-ls-600 hover:bg-ls-50 hover:text-accent-600 dark:text-ds-400 dark:hover:bg-ds-800 dark:hover:text-ds-300'
        , 'cursor-pointer group flex gap-x-3 rounded-md p-2 text-sm font-semibold leading-6']">
        <span class="material-icons-round"
            :class="[props.current ? '' : 'text-ls-400 group-hover:text-accent-600 dark:group-hover:text-ds-300']">
            {{ props.icon }}
        </span>
        <span class="hidden 3xl:inline">{{ props.label }}</span>
    </a>
</template>

<script setup lang="ts">
import { useMediaQuery } from "@vueuse/core";

// The label is only shown on wide screens (the 3xl breakpoint)
const wide = useMediaQuery("(min-width: 120rem)");

const props = defineProps<{
    label: string,
    icon: string,
    current?: boolean,
    action: () => void,
}>();
</script>