<template>
  <section
    v-if="active && (rows.length || error)"
    class="widget-default-style absolute bottom-4 right-4 rounded border border-gray-600 bg-gray-900 p-3 text-gray-200 shadow-xl"
    style="z-index: 997; width: min(29rem, 95vw)"
    aria-label="Batch prices"
  >
    <div class="flex items-center justify-between">
      <button
        type="button"
        :aria-expanded="expanded"
        @click="expanded = !expanded"
      >
        {{ expanded ? "Hide" : "Show" }} Batch prices ({{ rows.length }})
      </button>
      <button type="button" class="rounded bg-gray-700 px-2" @click="clear">
        Clear batch
      </button>
    </div>
    <template v-if="expanded">
      <p class="my-2 text-sm text-gray-400">
        Cached estimates exclude individual rolls. Identical copies are grouped.
        Use manual price check for live listings.
      </p>
      <p v-if="error" role="alert" class="text-yellow-400">{{ error }}</p>
      <ol class="overflow-y-auto" style="max-height: 48vh" tabindex="0">
        <li
          v-for="row in rows"
          :key="row.key"
          class="border-t border-gray-700 py-2"
        >
          <strong>{{ row.name }}</strong>
          <span v-if="row.copies > 1"> · {{ row.copies }} scans</span>
          <div class="text-yellow-400">{{ row.estimate }}</div>
          <div class="text-sm text-gray-300">{{ row.stats.join(" · ") }}</div>
        </li>
      </ol>
    </template>
  </section>
</template>

<script setup lang="ts">
import { useBatch } from "./useBatch";
defineProps<{ active: boolean }>();
const { rows, error, expanded, clear } = useBatch();
</script>
