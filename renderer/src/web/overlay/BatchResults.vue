<template>
  <template v-if="active && available">
    <div
      v-if="selecting"
      data-batch-select
      class="absolute inset-0 cursor-crosshair"
      style="z-index: 996; background: rgba(0, 0, 0, 0.01)"
      @click.stop="pick()"
      @contextmenu.prevent
    />
    <section
      class="widget-default-style absolute rounded border border-gray-600 bg-gray-900 p-3 text-gray-200 shadow-xl"
      style="
        z-index: 997;
        top: 4%;
        left: 50%;
        transform: translateX(-50%);
        max-width: 90vw;
      "
      :style="{ width: selecting || expanded ? '24rem' : 'auto' }"
      aria-label="Batch prices"
      @click.stop
    >
      <div class="flex items-center justify-between gap-2">
        <button
          v-if="!selecting && !progress"
          type="button"
          class="rounded bg-blue-700 px-3 py-1"
          @click="
            selecting = true;
            expanded = false;
          "
        >
          Select items
        </button>
        <strong aria-live="polite">{{ selected.length }} selected</strong>
        <button
          v-if="!progress && (selecting || selected.length)"
          class="rounded bg-blue-700 px-2 py-1 disabled:opacity-50"
          :disabled="busy || !selected.length"
          @click="check()"
        >
          Check batch
        </button>
        <button v-if="progress" type="button" class="btn" @click="stop">
          Stop
        </button>
        <button
          v-if="selecting || expanded"
          aria-label="Close batch panel"
          :disabled="busy"
          @click="
            stop();
            selecting = false;
            expanded = false;
          "
        >
          Close
        </button>
      </div>
      <label v-if="selected.length" class="mt-2 block text-sm"
        ><input type="checkbox" v-model="live" :disabled="!!progress" /> Search
        live for missing prices</label
      >
      <template v-if="selecting || expanded">
        <p v-if="progress" role="status">{{ progress }}</p>
        <p v-if="selecting" class="my-2 text-sm text-gray-300">
          Single-click an inventory item. Wait for the result before moving or
          clicking again. Click again to remove. Identical item text counts
          once.
        </p>
        <p v-else class="my-2 text-sm text-gray-300">
          Cached prices exclude rolls. Live asks sample up to three sellers
          using your filters. Edit filters and check again to update live
          results.
        </p>
        <p v-if="busy" role="status">Reading item…</p>
        <p v-if="error" role="alert" class="text-yellow-400">{{ error }}</p>
        <label v-if="selecting" class="my-2 block text-sm text-gray-300">
          Or copy with Ctrl+C in game, reopen Select items and paste here.
          <input
            type="text"
            class="block w-full rounded bg-gray-800 p-2"
            placeholder="Paste item with Ctrl+V"
            :disabled="busy"
            @paste.prevent="
              pick($event.clipboardData?.getData('text/plain') ?? '')
            "
            @beforeinput.prevent
            @drop.prevent
          />
        </label>
        <ol v-if="selecting" class="overflow-y-auto" style="max-height: 28vh">
          <li
            v-for="item in [...selected].reverse()"
            :key="item.rawText"
            class="flex justify-between border-t border-gray-700 py-1"
          >
            <button
              type="button"
              class="text-left text-blue-300 underline"
              :disabled="busy"
              @click="editFilters(item, $event)"
            >
              {{ item.info.name }} · Edit filters
            </button>
            <button
              :disabled="busy"
              @click="
                selected = selected.filter((i) => i !== item);
                rows = [];
              "
            >
              Remove
            </button>
          </li>
        </ol>
        <ol
          v-else
          class="overflow-y-auto"
          style="max-height: 48vh"
          tabindex="0"
        >
          <li
            v-for="row in rows"
            :key="row.key"
            class="border-t border-gray-700 py-2"
          >
            <button
              type="button"
              class="text-left text-blue-300 underline"
              @click="editFilters(row.item, $event)"
            >
              <strong>{{ row.name }}</strong> · Edit filters
            </button>
            <div :class="row.snapshotHit ? 'text-yellow-400' : 'text-blue-200'">
              {{ row.estimate }}
            </div>
            <div class="text-sm text-gray-300">{{ row.stats.join(" · ") }}</div>
          </li>
        </ol>
        <button
          v-if="selected.length"
          class="mt-2 rounded bg-gray-700 px-2"
          :disabled="busy"
          @click="clear"
        >
          Clear batch
        </button>
      </template>
    </section>
  </template>
</template>

<script setup lang="ts">
import { onUnmounted, watch } from "vue";
import { editFilters } from "../price-check/batch-review";
import { useBatch } from "./useBatch";
const props = defineProps<{ active: boolean }>();
const available = Boolean(window.copyBatchItem);
const {
  rows,
  progress,
  live,
  stop,
  selected,
  selecting,
  busy,
  error,
  expanded,
  clear,
  pick,
  check,
} = useBatch();
onUnmounted(stop);
watch(
  () => props.active,
  (active) => {
    if (!active) {
      stop();
      selecting.value = false;
    }
  },
);
</script>
