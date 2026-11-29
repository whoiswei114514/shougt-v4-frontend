<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { mountSegmentedSvg, type TwoLayerPayload } from '../scripts/segmentedWatermarkSvg';

const props = defineProps<{
  layers?: TwoLayerPayload | null;
  text?: string | number | null;
  fontSize?: number;
  fontWeight?: string;
  maxWidth?: number;
  monospaced?: boolean;
}>();

const host = ref<HTMLElement>();
let stop: (() => void) | undefined;

const render = () => {
  stop?.();
  stop = undefined;
  if (!host.value) return;
  stop = mountSegmentedSvg(host.value, props.layers, props.text, {
    fontSize: props.fontSize,
    fontWeight: props.fontWeight,
    maxWidth: props.maxWidth,
    monospaced: props.monospaced,
  });
};

onMounted(render);
watch(() => [props.layers, props.text, props.fontSize, props.fontWeight, props.maxWidth, props.monospaced], render, { flush: 'post' });
onBeforeUnmount(() => {
  stop?.();
  stop = undefined;
});
</script>

<template>
  <span ref="host" style="display:inline-block;vertical-align:middle;max-width:100%" />
</template>
