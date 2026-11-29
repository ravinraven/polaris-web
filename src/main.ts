import { createPinia } from "pinia";
import { createApp } from "vue";

import setupBroadcasts from "./broadcast";
import EntryPoint from "@/components/EntryPoint.vue";
import { usePreferencesStore } from "@/stores/preferences";
import router from "./router";
import { tooltip } from "./tooltip";

import "./style.css";

createApp(EntryPoint)
    .use(createPinia())
    .use(router)
    .directive("tooltip", tooltip)
    .mount("#vue-container");

usePreferencesStore();
setupBroadcasts();
