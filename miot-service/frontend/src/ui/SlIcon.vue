<script setup lang="ts">
import { computed } from 'vue';
import { LUCIDE_PATHS } from './lucideIcons';

/*
 * 全站图标统一使用 Lucide Icons（MIT 开源，https://lucide.dev）。
 * 由 lucide-static 1.84.0 提取所需图标的 SVG path，内联渲染、无外网依赖。
 * name 保持原 Material 语义键不变，调用方无需改动。
 * 默认描边风格（Lucide 特色）；媒体键与收藏激活态用实心填充。
 */
const props = defineProps<{ name: string; size?: number; playerIcon?: boolean }>();

// 这些语义键使用纯填充（播放器媒体键 / 收藏激活态），其余用 Lucide 默认描边。
// 只收"封闭形状"图标：三角/双竖条/方块/心形。音量图标含开放弧线，纯填充会
// 丢失弧线，故走 Lucide 原生描边。实心键不再叠加 stroke，避免外扩描边导致的
// 视觉偏大、白色描边、与描边键大小不一。
const SOLID_KEYS = new Set([
  'favorite', 'play_arrow', 'pause', 'stop', 'skip_next', 'skip_previous',
]);

const inner = computed(() => LUCIDE_PATHS[props.name] || '');
const filled = computed(() => SOLID_KEYS.has(props.name));

// 用 1em 让 SVG 跟随 CSS font-size（大量样式靠 .sl-icon{font-size} 控尺寸），
// size prop 则显式覆盖 font-size。保持与旧字体图标完全一致的尺寸链路。
const style = computed(() => {
  const s: Record<string, string> = {
    width: '1em', height: '1em', display: 'inline-block',
    flexShrink: '0', verticalAlign: 'middle',
  };
  if (props.size) s.fontSize = props.size + 'px';
  return s;
});
</script>

<template>
  <svg
    class="sl-icon"
    viewBox="0 0 24 24"
    :fill="filled ? 'currentColor' : 'none'"
    :stroke="filled ? 'none' : 'currentColor'"
    stroke-width="2"
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden="true"
    :style="style"
    v-html="inner"
  />
</template>
