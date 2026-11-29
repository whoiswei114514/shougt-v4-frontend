<script setup lang="ts">
import { isVNode } from 'vue';
import SegmentedWatermarkText from './SegmentedWatermarkText.vue';
import type { TwoLayerPayload } from '../scripts/segmentedWatermarkSvg';

defineProps<{
  data: Array<{
    label: string;
    value: any;
    segmented?: boolean;
    layers?: TwoLayerPayload | null;
    monospaced?: boolean;
  }>;
}>();
</script>

<template>
  <a-descriptions
    :data="data"
    :column="{ xs: 1, sm: 2, md: 3, lg: 3, xl: 3, xxl: 4 }"
    size="large"
    :align="{ label: 'right' }"
  >
    <template #value="{ data: item }">
      <SegmentedWatermarkText
        v-if="item.segmented && item.value !== undefined && item.value !== null && String(item.value) !== ''"
        :layers="item.layers"
        :text="item.value"
        :monospaced="item.monospaced"
      />
      <component :is="item.value" v-else-if="isVNode(item.value) || typeof item.value === 'function'" />
      <template v-else>{{ item.value }}</template>
    </template>
  </a-descriptions>
</template>
