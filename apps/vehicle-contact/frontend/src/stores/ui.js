import { ref } from 'vue'
import { defineStore } from 'pinia'

// the P6 themes (styles.css) first, then the 35 DaisyUI 5.8 themes (all kept — owner 2026-12-01)
export const P6_THEMES = Object.freeze(['p6', 'p6-dark'])
export const DEFAULT_THEME = 'p6'
export const themes = Object.freeze([
  ...P6_THEMES,
  'light', 'dark', 'cupcake', 'bumblebee', 'emerald', 'corporate', 'synthwave',
  'retro', 'cyberpunk', 'valentine', 'halloween', 'garden', 'forest', 'aqua',
  'lofi', 'pastel', 'fantasy', 'wireframe', 'black', 'luxury', 'dracula', 'cmyk',
  'autumn', 'business', 'acid', 'lemonade', 'night', 'coffee', 'winter', 'dim',
  'nord', 'sunset', 'caramellatte', 'abyss', 'silk',
])

export const useUiStore = defineStore('ui', () => {
  const savedTheme = globalThis.localStorage?.getItem('p6vc-theme')
  const theme = ref(themes.includes(savedTheme) ? savedTheme : DEFAULT_THEME)
  const navigationOpen = ref(false)

  function applyTheme(value) {
    if (!themes.includes(value)) return
    theme.value = value
    document.documentElement.dataset.theme = value
    globalThis.localStorage?.setItem('p6vc-theme', value)
  }

  function closeNavigation() {
    navigationOpen.value = false
  }

  applyTheme(theme.value)
  return { theme, navigationOpen, applyTheme, closeNavigation }
})
