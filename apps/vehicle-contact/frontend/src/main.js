import { createApp } from 'vue'
import App from './App.vue'
import { pinia } from './app/pinia.js'
import { router } from './router/index.js'
import { installStaleBuildReload } from './infrastructure/runtime/stale-build-reload.js'
import './styles.css'

// a tab left open across a deploy reloads itself once when a lazy page of the old build is gone (MASTER_PLAN phase 1.1)
installStaleBuildReload({ router })
createApp(App).use(pinia).use(router).mount('#app')

if (import.meta.env.DEV && import.meta.env.VITE_UI_PREVIEW === 'true') {
  import('axe-core').then(({ default: axe }) => { globalThis.axe = axe })
}
