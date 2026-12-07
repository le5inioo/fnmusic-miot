<script setup lang="ts">
import { computed } from 'vue';
import { parseAIHeaders } from '../../../src/utils/ai_headers';
import { notify } from '../store';
const props = defineProps<{ modelValue: string; label: string; }>();
const emit = defineEmits<{ 'update:modelValue': [string]; change: []; }>();
const error = computed(() => {
  try { parseAIHeaders(props.modelValue); return ''; }
  catch (e) { return e instanceof Error ? e.message : '自定义请求头无效'; }
});
// 格式错误改为气泡提示：只在离开输入框（change）时校验并弹一次，
// 不在字段下方常驻红字（输入过程中逐字提示会刷屏）。
function onChange(): void {
  if (error.value) notify(`自定义请求头格式错误：${error.value}`, 'warning');
  emit('change');
}
// 默认两行高，聚焦时按内容撑开；失焦收回。scrollHeight 先用 height:auto
// 归零再读，避免上一帧的高度污染测量结果。+2 补上下 border（box-sizing: border-box）。
function growTextarea(e: Event): void {
  const el = e.target as HTMLTextAreaElement;
  el.style.height = 'auto';
  el.style.height = `${el.scrollHeight + 2}px`;
}
function resetTextarea(e: Event): void {
  (e.target as HTMLTextAreaElement).style.height = '';
}
</script>

<template>
  <label class="ai-headers-field">
    <span class="ai-headers-label">自定义请求头（选填，JSON对象）</span>
    <textarea class="sl-input ai-headers-input" :aria-label="label" :aria-invalid="!!error" :value="modelValue" placeholder='{"x-opencode-session":"固定的会话 ID"}' spellcheck="false" @input="emit('update:modelValue', ($event.target as HTMLTextAreaElement).value); growTextarea($event)" @focus="growTextarea" @blur="resetTextarea" @change="onChange"></textarea>
  </label>
</template>

<style scoped>
.ai-headers-field { position: relative; display: grid; gap: 8px; margin-block: 12px; min-width: 0; }
.ai-headers-label { color: var(--md-on-surface-variant); font-size: 12px; font-weight: 400; }
/* 默认两行高 62px（=2×20 行高 + 20 上下 padding + 2 边框），聚焦撑开、失焦收回；
   overflow hidden 防止收起状态露出滚动条。 */
.ai-headers-input { min-height: 62px; resize: none; overflow: hidden; padding: 10px 12px; line-height: 20px; width: 100%; box-sizing: border-box; }
/* 收起态若内容超过两行，第三行起会从底部露头：用与输入框同色的遮罩盖住，
   遮罩精确贴边框内缘（bottom/left/right 1px、内圆角 9px），:focus-within 时隐藏。 */
.ai-headers-field::after { content: ''; position: absolute; left: 1px; right: 1px; bottom: 1px; height: 10px; background: var(--md-surface-container-lowest); border-radius: 0 0 9px 9px; pointer-events: none; opacity: 1; transition: opacity .12s; }
.ai-headers-field:focus-within::after { opacity: 0; }
</style>
