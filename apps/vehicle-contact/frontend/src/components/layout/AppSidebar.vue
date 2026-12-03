<script setup>
import { storeToRefs } from 'pinia'
import { useRoute } from 'vue-router'
import { useSessionStore } from '../../stores/session.js'
import { useUiStore } from '../../stores/ui.js'
import ThemePicker from '../common/ThemePicker.vue'
import AppIcon from '../common/AppIcon.vue'
import { modeLabels } from '../../domain/settings/system-mode.js'
const auth = useSessionStore()
const ui = useUiStore()
const logo = `${import.meta.env.BASE_URL}police6-logo-sm.png` // the Police Region 6 badge (owner 2026-12-03)
const route = useRoute()
const { menuItems, systemMode } = storeToRefs(auth)
</script>
<template>
  <aside class="flex min-h-full w-[17rem] flex-col border-r border-base-300 bg-base-100 p-4">
    <RouterLink class="mb-6 flex min-h-14 items-center gap-3 rounded-box px-2" :to="{ name: 'dashboard' }" @click="ui.closeNavigation">
      <img class="size-12 shrink-0 object-contain" :src="logo" alt="ตราตำรวจภูธรภาค 6" width="48" height="49" data-brand-logo />
      <span class="min-w-0"><strong class="block truncate font-semibold">Vehicle Contact</strong><small class="text-base-content/60">ศูนย์ประสานข้อมูลยานพาหนะ</small></span>
    </RouterLink>
    <div class="mb-3 flex items-center justify-between px-2">
      <span class="text-sm font-medium text-base-content/60">เมนูหลัก</span>
      <span class="badge" :class="modeLabels(systemMode).badgeClass" data-sidebar-mode>{{ modeLabels(systemMode).badge }}</span>
    </div>
    <nav class="w-full" aria-label="เมนูหลัก">
      <ul class="menu w-full gap-1 p-0 text-base">
        <li v-for="item in menuItems" :key="item.id">
          <RouterLink v-if="item.route" class="min-h-11 gap-3 px-3 py-2" :to="{ name: item.route }" :aria-current="route.name === item.route ? 'page' : undefined" :class="{ 'menu-active': route.name === item.route }" @click="ui.closeNavigation">
            <AppIcon v-if="item.icon" :name="item.icon" size-class="size-4 shrink-0" />
            <span>{{ item.label }}</span>
          </RouterLink>
        </li>
      </ul>
    </nav>
    <div class="mt-auto space-y-3 pt-6">
      <ThemePicker class="lg:hidden" />
      <div class="alert alert-warning items-start text-sm shadow-none">
        <div><strong class="font-medium">สำหรับการพัฒนาเท่านั้น</strong><p class="mt-1 leading-6">ห้ามใช้ข้อมูลบุคคลจริงในสภาพแวดล้อมนี้</p></div>
      </div>
    </div>
  </aside>
</template>
