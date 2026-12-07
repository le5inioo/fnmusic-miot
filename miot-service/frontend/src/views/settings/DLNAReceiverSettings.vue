<script setup lang="ts">
import { computed, onMounted, onUnmounted, reactive, ref, watch } from 'vue';
import { get, put } from '../../api';
import { messageOf, notify, state } from '../../store';
import SectionCard from '../../ui/SectionCard.vue';
import SettingRow from '../../ui/SettingRow.vue';
import SlInput from '../../ui/SlInput.vue';
import SlSwitch from '../../ui/SlSwitch.vue';

interface ReceiverStatus {
  enabled: boolean; name: string; base_url: string; enabled_ids: string[];
  running: boolean; host_supported: boolean; error: string;
  receivers: Array<{ id: string; enabled: boolean; available: boolean; account_id: string; device_id: string; name: string; running: boolean; state: string; error: string; group_id: string; members: Array<{ account_id: string; device_id: string }> }>;
}
const form = reactive({ enabled: false, name: 'Miot 小爱音箱', base_url: '', enabled_ids: [] as string[] });
const status = ref<ReceiverStatus | null>(null);
let timer: ReturnType<typeof setTimeout> | null = null;
let saveTimer: ReturnType<typeof setTimeout> | null = null;
let disposed = false;
let revision = 0;
let saveSeq = 0;
// 只在写入成功后更新快照；轮询 refresh 不回写 form，不会被误判成改动。
const snapshot = () => JSON.stringify([form.enabled, form.name, form.base_url, form.enabled_ids]);
let lastSnapshot = '';
let lastSavedEnabled: boolean | null = null;
// 状态行只显示播放中/已暂停/已停止/不可用；NO_MEDIA_PRESENT、未运行等一律不显示。
function playbackLabel(value: string): string { return ({ PLAYING: '播放中', PAUSED_PLAYBACK: '已暂停', STOPPED: '已停止' } as Record<string, string>)[value] || ''; }
function receiverStateText(receiver: ReceiverStatus['receivers'][number]): string {
  if (receiver.running) return playbackLabel(receiver.state);
  return receiver.available ? '' : '不可用';
}
const statusTexts = computed(() => {
  const receivers = status.value?.receivers || [];
  const many = receivers.length > 1;
  return receivers
    .map((receiver) => {
      const text = receiverStateText(receiver);
      if (!text) return '';
      return many ? `${receiver.name}：${text}` : text;
    })
    .filter(Boolean);
});
async function refresh(initial = false) {
  const current = revision;
  try {
    const result = await get<ReceiverStatus>('/receiver/config');
    if (disposed || current !== revision) return;
    status.value = result;
    if (initial) {
      form.enabled = result.enabled;
      form.enabled_ids = result.enabled_ids.slice();
      form.name = result.name;
      form.base_url = result.base_url || state.config.server_host;
      lastSnapshot = snapshot();
      lastSavedEnabled = result.enabled;
      // 宿主不支持 DLNA 时改为气泡提示一次，不再在卡片里常驻红字。
      if (!result.host_supported) notify('请升级 Miot 宿主以支持 DLNA 接收', 'warning');
    }
  } catch { /* 5 秒轮询失败保持静默，避免连续弹气泡；保存失败的提示由 save() 负责 */ }
  if (!disposed && current === revision) timer = setTimeout(() => { void refresh(); }, 5000);
}
function selectReceiver(id: string, enabled: boolean): void {
  form.enabled_ids = enabled ? [...new Set([...form.enabled_ids, id])] : form.enabled_ids.filter(value => value !== id);
}
// 任一表单项变化都自动保存；文本输入 350ms 防抖，避免每敲一个字都打后端。
function scheduleSave(): void {
  if (disposed) return;
  if (saveTimer !== null) clearTimeout(saveTimer);
  saveTimer = setTimeout(() => { saveTimer = null; void save(); }, 350);
}
async function save() {
  // 总开关与插件开关仍须一致，否则提示并中止，等用户改对后再自动保存。
  if (!form.enabled && form.enabled_ids.length > 0) { notify('总开关未开启', 'warning'); return; }
  if (form.enabled && form.enabled_ids.length === 0) { notify('插件入口未开启', 'warning'); return; }
  const seq = ++saveSeq;
  revision++;
  if (timer !== null) clearTimeout(timer);
  try {
    const result = await put<ReceiverStatus>('/receiver/config', { ...form });
    if (disposed || seq !== saveSeq) return;
    status.value = result;
    lastSnapshot = snapshot();
    // 只在总开关真正翻转时提示；名称/地址/接收器开关静默保存。
    if (lastSavedEnabled !== null && lastSavedEnabled !== form.enabled) {
      notify(form.enabled ? 'DLNA 接收器已开启' : 'DLNA 接收器已关闭', 'success');
    }
    lastSavedEnabled = form.enabled;
  } catch (cause) {
    if (!disposed && seq === saveSeq) notify(messageOf(cause), 'error');
  } finally {
    if (!disposed && seq === saveSeq) timer = setTimeout(() => { void refresh(); }, 5000);
  }
}
watch(snapshot, (value) => { if (value !== lastSnapshot) scheduleSave(); });
// 接收器错误改为气泡提示：轮询发现新的错误文本时弹一次，不在卡片里显示。
let lastReceiverErrors = '';
watch(() => (status.value?.receivers || []).map((r) => `${r.id}:${r.error || ''}`).join('|'), (value) => {
  for (const receiver of status.value?.receivers || []) {
    if (receiver.error && !lastReceiverErrors.includes(`${receiver.id}:${receiver.error}`)) {
      notify(`${receiver.name}：${receiver.error}`, 'error');
    }
  }
  lastReceiverErrors = value;
});
onMounted(() => { void refresh(true); });
onUnmounted(() => {
  disposed = true;
  if (timer !== null) clearTimeout(timer);
  if (saveTimer !== null) clearTimeout(saveTimer);
});
</script>

<template>
  <SectionCard class="dlna-card" title="DLNA 接收器" icon="cast">
    <template #actions>
      <span class="dlna-master-switch" title="插件 DLNA 总开关">
        <SlSwitch v-model="form.enabled" :disabled="!status?.host_supported && !form.enabled" aria-label="插件 DLNA 总开关" />
      </span>
    </template>
    <SettingRow title="接收器名称前缀">
      <SlInput v-model="form.name" aria-label="DLNA 接收器名称" />
    </SettingRow>
    <SettingRow title="服务器局域网地址">
      <SlInput v-model="form.base_url" placeholder="http://192.168.1.10:58091" aria-label="DLNA 服务器地址" />
    </SettingRow>
    <div class="form-body">
      <p v-if="status && !status.receivers.length">暂无可用的音箱或分组，请先启用音箱管理。</p>
      <div v-for="receiver in status?.receivers || []" :key="receiver.id" class="receiver-status">
        <SettingRow :title="receiver.name">
          <SlSwitch :model-value="form.enabled_ids.includes(receiver.id)" :disabled="!status?.host_supported || (!receiver.available && !form.enabled_ids.includes(receiver.id))" :aria-label="`为 ${receiver.name} 启用插件 DLNA`" @update:model-value="selectReceiver(receiver.id, $event)" />
        </SettingRow>
        <p v-if="receiver.group_id">分组 · {{ receiver.members.length }} 台音箱；进度和查询音量以首台音箱为参考。</p>
      </div>
      <p v-if="statusTexts.length" class="receiver-save-status" role="status">{{ statusTexts.join(' · ') }}</p>
    </div>
  </SectionCard>
</template>

<style scoped>
/* 总开关放到标题栏最右侧，与「设备分组」新建按钮同一套右对齐逻辑。 */
.dlna-card :deep(.section-heading-actions) { margin-left: auto; }
.dlna-master-switch { display: inline-flex; align-items: center; }
/* 移除保存按钮后 form-body 底部原本由按钮占着，现在只剩内边距，看起来像多了一行空白。
   收紧底部内边距；状态文字行只保留自身上间距，不再叠加 form-body 的空白。 */
.dlna-card :deep(.form-body) { padding-bottom: 0; }
/* form-body 底部内边距为 0，最后一个接收器行的 .setting-row 再画 1px 下边框，
   会与卡片自身 1px 边框贴合成 2px，比其它三边粗。最后一个接收器行去掉这条线，
   由卡片边框封底；若后面还有播放状态文字则该行不是 :last-child，分割线保留。 */
.dlna-card :deep(.form-body > .receiver-status:last-child .setting-row) { border-bottom: 0; }
.receiver-save-status { min-width: 0; margin-top: 0; padding-top: 8px; color: var(--md-on-surface-variant, #666); font-size: 13px; line-height: 1.5; text-align: right; overflow-wrap: anywhere; }
</style>
