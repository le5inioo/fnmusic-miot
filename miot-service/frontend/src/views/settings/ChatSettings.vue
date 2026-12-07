<script setup lang="ts">
import { computed, onMounted, onUnmounted, reactive, ref, watch } from 'vue';
import { DEFAULT_CHAT_CONFIG } from '../../../../src/chat/types';
import type { ConnectionTestResult } from '../../../../src/chat/connection_test';
import type { ChatConfig, ChatMemory, ChatTurn } from '../../../../src/chat/types';
import { isDashScopeEndpoint } from '../../../../src/utils/ai_url';
import { del, get, messageOf, post, put, query } from '../../api';
import { confirmAction, deviceId, deviceName, deviceModelSuffix, managedDevices, notify, selectDevice, state } from '../../store';
import SectionCard from '../../ui/SectionCard.vue';
import SettingRow from '../../ui/SettingRow.vue';
import SlIcon from '../../ui/SlIcon.vue';
import SlInput from '../../ui/SlInput.vue';
import SlSwitch from '../../ui/SlSwitch.vue';
import SlButton from '../../ui/SlButton.vue';
import SlSelect from '../../ui/SlSelect.vue';
import SlDisclosure from '../../ui/SlDisclosure.vue';
import AIHeadersField from '../../ui/AIHeadersField.vue';
import { parseAIHeaders } from '../../../../src/utils/ai_headers';
import { REGIONS, splitRegion } from '../../regions';

const config = reactive<ChatConfig>({ ...DEFAULT_CHAT_CONFIG, trigger_words: [...DEFAULT_CHAT_CONFIG.trigger_words] });
const triggers = ref(config.trigger_words.join('、'));
const customHeaders = ref(JSON.stringify(config.custom_headers || {}, null, 2));
const connectionTest = ref<(ConnectionTestResult & { error?: string; }) | null>(null);
const connectionTesting = ref(false);
let testVersion = 0;
const savedConfig = ref(''), streamingAvailable = ref<boolean | null>(null);
const loaded = ref(false), busy = ref(false), error = ref(''), refreshError = ref(''), question = ref(''), speak = ref(true);
const history = ref<ChatTurn[]>([]), memories = ref<ChatMemory[]>([]), summary = ref(''), offset = ref(0), total = ref(0);
const chatHistoryOpen = ref(false);
const editingMemoryId = ref<string | null>(null);
const memoryDraft = ref('');
const memorySaving = ref(false);
let refreshVersion = 0;
const models = ref<Array<{ id: string }>>([]);
const target = computed(() => ({ account_id: state.currentAccountId, device_id: state.currentDeviceId }));
const targetQuery = computed(() => query(target.value));
const lastContextTurns = ref(3);
const contextEnabled = computed(() => config.context_turns > 0);
const webSearchAvailable = computed(() => config.api_protocol === 'responses' || isDashScopeEndpoint(config.connection === 'independent' ? config.api_url : state.config.ai_config.api_url || ''));
// 获取模型后下拉直接占据输入框位置；把手输的自定义模型并进选项，避免切换时丢失。
const modelSelectOptions = computed(() => {
  const options = models.value.map(m => ({ value: m.id, label: m.id }));
  if (config.model && !options.some(o => o.value === config.model)) options.unshift({ value: config.model, label: `${config.model}（手动输入）` });
  return options;
});
const connectionIdentity = computed(() => JSON.stringify({
  connection: config.connection, api_url: config.api_url, api_key: config.api_key,
  model: config.model, timeout: config.timeout, api_protocol: config.api_protocol,
  customHeaders: customHeaders.value, web_search_enabled: config.web_search_enabled, city: config.city,
  shared: config.connection === 'analysis' ? state.config?.ai_config : undefined,
}));
// 常用城市：省/市两级下拉（快递地址式选择）。config.city 仍存「省+市」拼接字符串，
// 旧版自由文本（如「浙江嘉兴」「嘉兴」）由 splitRegion 解析回省+市后回显。
const cityRegion = ref({ province: '', city: '' });
watch(() => config.city, (value) => {
  const parsed = splitRegion(value);
  if (parsed.province !== cityRegion.value.province || parsed.city !== cityRegion.value.city) cityRegion.value = parsed;
});
const provinceOptions = REGIONS.map((region) => ({ value: region.name, label: region.name, triggerLabel: region.core }));
const cityOptions = computed(() => {
  const region = REGIONS.find((item) => item.name === cityRegion.value.province);
  const options = region ? region.cities.map((city) => ({ value: city.name, label: city.name, triggerLabel: city.core })) : [];
  const current = cityRegion.value.city;
  if (current && !options.some((option) => option.value === current)) options.unshift({ value: current, label: `${current}（原设置）` });
  return options;
});
function setCityProvince(value: string) {
  cityRegion.value = { province: value, city: '' };
  config.city = value;
}
function setCityCity(value: string) {
  cityRegion.value = { ...cityRegion.value, city: value };
  config.city = value ? cityRegion.value.province + value : cityRegion.value.province;
}
function setWebSearch(enabled: boolean) {
  config.web_search_enabled = enabled;
  if (enabled && !webSearchAvailable.value) config.api_protocol = 'responses';
}
async function testConnection(search: boolean) {
  const version = ++testVersion, identity = connectionIdentity.value;
  const current = () => alive && version === testVersion && identity === connectionIdentity.value;
  connectionTest.value = null; connectionTesting.value = true;
  try {
    const draft = { ...config, custom_headers: config.connection === 'independent' ? parseAIHeaders(customHeaders.value) : config.custom_headers };
    const result = await post<ConnectionTestResult>('/chat/test-connection', { config: draft, search });
    if (current()) connectionTest.value = result;
  } catch (e) {
    if (current()) connectionTest.value = { connected: false, search: 'not_requested', error: messageOf(e) };
  } finally { connectionTesting.value = false; }
}
function connectionErrorHint(error = ''): string {  if (/Arrearage|overdue[-_ ]?payment|insufficient[ _-]?balance|欠费|余额不足/i.test(error))
    return '账户已欠费或余额不足（Arrearage），请到服务商控制台充值或更换有额度的账号后重试。';
  if (/401|403|unauthorized|forbidden|invalid[ _-]?api[ _-]?key/i.test(error))
    return 'API 密钥无效或无权限（401/403），请核对密钥和模型权限。';
  if (/429|rate[ _-]?limit|too many requests|quota|额度/i.test(error))
    return '请求过于频繁或额度已用完（429），请稍后重试并检查套餐额度。';
  if (/404|405|model.*(not found|invalid|does not exist)|invalid.*model/i.test(error))
    return '服务地址或模型名无效（404），请确认接口地址与模型名后重试（百炼可用 qwen-max / qwen-plus）。';
  if (/timed out|timeout|超时/i.test(error))
    return '请检查网络，尝试响应更快的模型，或在「连接与模型」中调整超时时间。';
  return '请检查服务地址、密钥和模型；需要调整连接方式时请检查「连接与模型」。';
}
// 对话失败不再弹气泡/横条：错误只精简显示在「对话测试」状态区的回答块里。
// 精简规则：只保留错误类别 + 用户能行动的指引；Request id、英文原文不进界面。
// 多行输入框「默认一行、聚焦按内容撑开、失焦收回」的通用处理。
// height 先置 auto 归零再读 scrollHeight，避免上一帧高度污染测量。
function growTextarea(e: Event): void {
  const el = e.target as HTMLTextAreaElement;
  el.style.height = 'auto';
  el.style.height = `${el.scrollHeight + 2}px`; // +2 补上下 border（box-sizing: border-box）
}
function resetTextarea(e: Event): void {
  (e.target as HTMLTextAreaElement).style.height = '';
}
// 「角色提示词」用 contenteditable：内嵌标题走 ::before，与正文同一字体、同一文本流，
// 首行接排（不用 text-indent 估宽——真机上出现冒号后大空隙/基线不齐/折行露头）。
const promptEdit = ref<HTMLElement | null>(null);
// 挂载时同步一次：配置往往在组件挂载前就已加载完，watch 之后不会再触发，
// 不补这一次初始同步，已保存的提示词就不会显示进 contenteditable。
onMounted(() => {
  if (promptEdit.value) promptEdit.value.innerText = config.system_prompt ?? '';
});
watch(() => config.system_prompt, (value) => {
  const el = promptEdit.value;
  if (!el) return;
  const text = el.innerText.replace(/\n+$/, '');
  if (text !== (value ?? '')) el.innerText = value ?? '';
});
function onPromptInput(): void {
  const el = promptEdit.value;
  if (!el) return;
  let text = el.innerText.replace(/\n+$/, '');
  if (text.length > 4000) {
    text = text.slice(0, 4000);
    el.innerText = text; // 超过 4000 字截断（原 textarea maxlength 的等价行为）
  }
  config.system_prompt = text;
  el.style.height = 'auto';
  el.style.height = `${el.scrollHeight + 2}px`; // +2 补上下 border（box-sizing: border-box）
}
function onPromptPaste(e: ClipboardEvent): void {
  // 粘贴只取纯文本，避免富文本 HTML 混进角色提示词
  document.execCommand('insertText', false, e.clipboardData?.getData('text/plain') ?? '');
}
function briefChatError(message: string): string {
  const m = message.match(/AI API error:\s*(\d{3})/);
  if (m) {
    const code = m[1];
    if (code === '401' || code === '403') return 'AI 接口错误 401/403：API 密钥无效或无权限，请核对密钥';
    if (code === '404') return 'AI 接口错误 404：模型不存在或未开通，请确认模型名并在服务商控制台开通';
    if (code === '429') return 'AI 接口错误 429：请求过于频繁或额度不足，请稍后重试';
    if (code.startsWith('5')) return `AI 接口错误 ${code}：服务商服务异常，请稍后重试`;
    return `AI 接口错误 ${code}，请检查「连接与模型」配置`;
  }
  if (/timed?[ _-]?out|超时/i.test(message)) return '请求超时，请检查网络或调整「连接与模型」中的超时时间';
  if (/Failed to fetch|NetworkError|Load failed/i.test(message)) return '网络请求失败，请检查服务连接';
  return message.length > 80 ? `${message.slice(0, 80)}…` : message;
}
function setContextEnabled(enabled: boolean) {
  if (!enabled && config.context_turns > 0) lastContextTurns.value = config.context_turns;
  config.context_turns = enabled ? lastContextTurns.value : 0;
}
const phases: Record<string, string> = { queued: '排队中', preparing: '接管音箱', generating: '生成回答', speaking: '播报中', resuming: '恢复音乐', completed: '已完成', cancelled: '已取消', failed: '失败', unknown: '播报结束未确认' };
const deviceSelection = computed(() => JSON.stringify([state.currentAccountId, state.currentDeviceId]));
const deviceOptions = computed(() => managedDevices.value.map(item => ({ value: JSON.stringify([item.accountId, deviceId(item.device)]), label: `${deviceName(item.device)}${deviceModelSuffix(item.device)} · ${item.accountName}`, triggerLabel: deviceName(item.device) })));
const phase = computed(() => state.chatStatus ? phases[state.chatStatus.phase] : '空闲');
const active = computed(() => !!state.chatStatus && ['queued', 'preparing', 'generating', 'speaking', 'resuming'].includes(state.chatStatus.phase));

async function action(run: () => Promise<void>) {
  if (busy.value) return;
  busy.value = true; error.value = '';
  try { await run(); } catch (e) { error.value = messageOf(e); notify(error.value, 'error'); }
  finally { busy.value = false; }
}
async function refresh() {
  const version = ++refreshVersion;
  if (!target.value.account_id || !target.value.device_id) { history.value = []; memories.value = []; summary.value = ''; return; }
  const identity = targetQuery.value;
  const [h, m] = await Promise.all([
    get<{ history: ChatTurn[]; total: number; summary: string }>(`/chat/history${query({ ...target.value, offset: offset.value, limit: 20 })}`),
    get<{ memories: ChatMemory[] }>(`/chat/memories${identity}`),
  ]);
  if (!alive || version !== refreshVersion || identity !== targetQuery.value) return;
  history.value = h.history; total.value = h.total; summary.value = h.summary; memories.value = m.memories;
}
// 三个主开关切换即落盘，不等自动保存的防抖，避免关掉后刷新又读回旧值。
// 只提交单个字段：后端 saveChatConfig 支持局部更新，不会覆盖其它字段。
const immediateSaving = ref(false), immediateError = ref('');
let immediateSeq = 0;
async function setImmediateFlag(key: 'enabled' | 'require_trigger' | 'bypass_native_commands', value: boolean) {
  const seq = ++immediateSeq;
  const previous = config[key];
  config[key] = value;
  immediateSaving.value = true;
  immediateError.value = '';
  try {
    const saved = await put<ChatConfig>('/chat/config', { [key]: value });
    if (seq !== immediateSeq) return;
    // 只把该字段的服务端权威值同步进基线，其它字段继续由自动保存处理。
    const base = JSON.parse(savedConfig.value || '{}') as Record<string, unknown>;
    base[key] = saved[key];
    savedConfig.value = JSON.stringify(base);
    const labels = { enabled: 'AI 对话', require_trigger: '必须说触发词', bypass_native_commands: '不抢答设备控制指令' };
    notify(`${labels[key]}已${value ? '开启' : '关闭'}`, 'success');
  } catch (e) {
    if (seq !== immediateSeq) return;
    config[key] = previous;
    immediateError.value = `开关保存失败：${messageOf(e)}`;
    notify(immediateError.value, 'error');
  } finally {
    if (seq === immediateSeq) immediateSaving.value = false;
  }
}
// 所有配置项统一自动落盘：变化后短暂防抖再整体提交，不再有手动保存按钮。
const autoSaveError = ref('');
let autoTimer: ReturnType<typeof setTimeout> | null = null;
let autoRunning: Promise<void> | null = null;
let autoSeq = 0;
function configSnapshot(): Record<string, unknown> {
  let headers = config.custom_headers;
  if (config.connection === 'independent') {
    try { headers = parseAIHeaders(customHeaders.value); }
    catch { /* 输入组件已内联提示格式错误，保留上一次有效值，不打断其它字段保存 */ }
  }
  return {
    ...config,
    trigger_words: triggers.value.split(/[、,，\n]/).map(v => v.trim()).filter(Boolean),
    custom_headers: headers,
  };
}
function queueAutoSave() {
  if (!loaded.value) return;
  if (autoTimer) clearTimeout(autoTimer);
  autoTimer = setTimeout(() => { autoTimer = null; void performAutoSave(); }, 400);
}
async function performAutoSave(): Promise<void> {
  if (!loaded.value || !alive) return;
  const payload = configSnapshot();
  if (JSON.stringify(payload) === savedConfig.value) return;
  const seq = ++autoSeq;
  autoSaveError.value = '';
  const task = (async () => {
    try {
      const saved = await put<ChatConfig>('/chat/config', payload);
      if (!alive || seq !== autoSeq) return;
      Object.assign(config, saved);
      triggers.value = config.trigger_words.join('、');
      customHeaders.value = JSON.stringify(config.custom_headers || {}, null, 2);
      savedConfig.value = JSON.stringify(config);
    } catch (e) {
      if (!alive || seq !== autoSeq) return;
      autoSaveError.value = `设置保存失败：${messageOf(e)}`;
      notify(autoSaveError.value, 'error');
    } finally {
      if (seq === autoSeq) autoRunning = null;
    }
  })();
  autoRunning = task;
  await task;
}
async function flushAutoSave(): Promise<void> {
  if (autoTimer) { clearTimeout(autoTimer); autoTimer = null; }
  if (autoRunning) await autoRunning;
  await performAutoSave();
}
async function submit() {
  await post('/chat/messages', { ...target.value, text: question.value, speak: speak.value });
  question.value = '';
  if (!alive) return;
  notify('问题已提交，请查看当前状态和聊天历史', 'success');
  await refreshSafely();
}
async function refreshSafely() {
  const identity = targetQuery.value;
  const pending = refresh();
  const version = refreshVersion;
  const current = () => alive && version === refreshVersion && identity === targetQuery.value;
  try { await pending; if (current()) refreshError.value = ''; }
  catch (e) {
    if (!current()) return;
    refreshError.value = `历史刷新失败：${messageOf(e)}；已提交的问题会继续处理。`;
    notify(refreshError.value, 'warning');
  }
}
async function clear(range: 'history' | 'memory' | 'all') {
  const identity = targetQuery.value;
  if (!(await confirmAction('全部清空', '此操作会清空全部聊天历史、对话摘要和长期记忆，且无法撤销。', '清空', true)).confirmed) return;
  if (!alive || identity !== targetQuery.value) return;
  await post('/chat/clear', { ...target.value, range }); offset.value = 0; await refresh();
}
async function removeTurn(id: string) {
  const identity = targetQuery.value;
  if (!(await confirmAction('删除对话', '相关自动记忆也会删除，摘要将重新构建。', '删除', true)).confirmed) return;
  if (!alive || identity !== targetQuery.value) return;
  await del(`/chat/history/${encodeURIComponent(id)}${targetQuery.value}`); await refresh();
}
// 偏好记忆胶囊：新增/编辑共用一条就地输入，回车、失焦提交，ESC 取消（同语音口令词）。
const vMemoryFocus = { mounted(el: HTMLInputElement) { el.focus(); } };
function startEditMemory(memory: ChatMemory): void {
  if (busy.value || memorySaving.value) return;
  editingMemoryId.value = memory.id;
  memoryDraft.value = memory.content;
}
function startAddMemory(): void {
  if (busy.value || memorySaving.value) return;
  editingMemoryId.value = '__new__';
  memoryDraft.value = '';
}
function cancelMemoryEdit(): void {
  if (memorySaving.value) return;
  editingMemoryId.value = null;
  memoryDraft.value = '';
}
async function saveMemoryEdit(): Promise<void> {
  const id = editingMemoryId.value;
  if (!id || memorySaving.value || busy.value) return;
  const content = memoryDraft.value.trim();
  if (!content) { cancelMemoryEdit(); return; }
  memorySaving.value = true;
  try {
    if (id === '__new__') await post('/chat/memories', { ...target.value, content });
    else await put(`/chat/memories/${encodeURIComponent(id)}`, { ...target.value, content });
  } catch (e) {
    notify(`记忆保存失败：${messageOf(e)}`, 'warning');
  } finally {
    memorySaving.value = false;
    editingMemoryId.value = null;
    memoryDraft.value = '';
    await refresh();
  }
}
async function removeMemoryItem(id: string): Promise<void> {
  if (busy.value || memorySaving.value) return;
  memorySaving.value = true;
  try {
    await del(`/chat/memories/${encodeURIComponent(id)}${targetQuery.value}`);
    await refresh();
  } catch (e) {
    notify(`记忆删除失败：${messageOf(e)}`, 'warning');
  } finally {
    memorySaving.value = false;
  }
}
watch(targetQuery, () => { history.value = []; memories.value = []; summary.value = ''; total.value = 0; refreshError.value = ''; editingMemoryId.value = null; memoryDraft.value = ''; memorySaving.value = false; offset.value = 0; void refreshSafely(); });
watch([
  () => state.chatStatus?.task_id,
  () => state.chatStatus?.phase,
  () => state.chatStatus?.memory_revision,
], () => { void refreshSafely(); });
watch(connectionIdentity, () => { testVersion++; connectionTest.value = null; }, { flush: 'sync' });
watch([config, triggers, customHeaders], queueAutoSave, { deep: true });
onMounted(() => { void action(async () => { Object.assign(config, await get<ChatConfig>('/chat/config')); triggers.value = config.trigger_words.join('、'); customHeaders.value = JSON.stringify(config.custom_headers || {}, null, 2); savedConfig.value = JSON.stringify(configSnapshot()); lastContextTurns.value = config.context_turns || 3; loaded.value = true; void get<{ streaming: boolean; }>('/chat/capabilities').then(value => { if (alive) streamingAvailable.value = value.streaming; }).catch(() => { }); await refresh(); }); });
let alive = true;
onUnmounted(() => { if (autoTimer) void flushAutoSave(); alive = false; refreshVersion++; });
const safeAction = (run: () => Promise<void>) => { if (alive) void action(run); };
</script>

<template>
  <fieldset class="chat-settings" :disabled="busy || !loaded">
    <SectionCard class="chat-dialog-card" title="AI 对话" icon="bot_message_square">
      <template #actions>
        <span class="header-switch" title="启用 AI 对话">
          <SlSwitch :model-value="config.enabled" :disabled="!loaded || busy || immediateSaving" aria-label="启用 AI 对话" @update:model-value="setImmediateFlag('enabled', $event)" />
        </span>
      </template>
      <div class="form-body">
      <p v-if="immediateSaving" role="status">正在保存开关……</p>
      <div v-if="!state.config.conversation_monitor_enabled" class="dependency-hint"><SlIcon name="warning" :size="18" /><span>需要先开启“对话监听”才能使用 AI 对话。</span></div>
      <SettingRow title="必须说触发词"><SlSwitch :model-value="config.require_trigger" :disabled="!loaded || busy || immediateSaving" aria-label="必须说触发词" @update:model-value="setImmediateFlag('require_trigger', $event)" /></SettingRow>
      <div v-if="config.require_trigger" class="chat-field chat-triggers-field"><SlInput v-model="triggers" placeholder="触发词（用顿号或逗号分隔）" aria-label="问答触发词" /></div>
      <SettingRow :class="config.require_trigger ? 'chat-divider-top' : undefined" title="不抢答设备控制指令"><SlSwitch :model-value="config.bypass_native_commands" :disabled="!loaded || busy || immediateSaving" aria-label="不抢答设备控制指令" @update:model-value="setImmediateFlag('bypass_native_commands', $event)" /></SettingRow>
      <SettingRow title="每轮回答后恢复原音乐"><SlSwitch v-model="config.resume_music" aria-label="回答后恢复音乐" /></SettingRow>
      <SettingRow title="等待时播报提示"><SlSwitch v-model="config.waiting_feedback" aria-label="等待时播报提示" /></SettingRow>
      </div>
    </SectionCard>
    <SectionCard class="chat-context-card" title="对话上下文" icon="format_list_numbered">
      <template #actions>
        <span class="header-switch" title="携带历史对话">
          <SlSwitch :model-value="contextEnabled" aria-label="携带历史对话" @update:model-value="setContextEnabled($event)" />
        </span>
      </template>
      <div class="form-body">
        <SettingRow title="记住我的偏好"><SlSwitch v-model="config.memory_enabled" aria-label="长期记忆" /></SettingRow>
        <SettingRow title="保留更早的对话摘要"><SlSwitch v-model="config.summary_enabled" :disabled="!contextEnabled" aria-label="对话摘要" /></SettingRow>
        <SettingRow v-if="contextEnabled" title="参考最近几轮（1–24）"><SlInput class="ai-setting-num-input" :model-value="String(config.context_turns)" type="number" aria-label="上下文轮数" @update:model-value="config.context_turns = Number($event)" /></SettingRow>
        <SettingRow title="历史保留天数（1–30）"><SlInput class="ai-setting-num-input" :model-value="String(config.history_days)" type="number" aria-label="历史保留天数" @update:model-value="config.history_days = Number($event)" /></SettingRow>
        <SettingRow title="历史最大轮数（12–500）"><SlInput class="ai-setting-num-input" :model-value="String(config.history_limit)" type="number" aria-label="历史最大轮数" @update:model-value="config.history_limit = Number($event)" /></SettingRow>
        <p v-if="!contextEnabled && !config.memory_enabled">每次提问独立处理，只发送角色提示词和本次问题。</p>
      </div>
    </SectionCard>
    <SectionCard class="chat-web-search-card" title="联网搜索" icon="search">
      <template #actions>
        <span class="header-switch" title="联网搜索">
          <SlSwitch :model-value="config.web_search_enabled" aria-label="联网搜索" @update:model-value="setWebSearch($event)" />
        </span>
      </template>
      <div class="form-body">
      <SettingRow title="连接与模型" class="chat-select-row">
        <div class="chat-select-control"><SlSelect :disabled="busy || !loaded" v-model="config.connection" :options="[{ value: 'analysis', label: '复用默认模型连接' }, { value: 'independent', label: '独立连接' }]" aria-label="对话模型连接" searchable /></div>
      </SettingRow>
      <SettingRow title="连接方式" class="chat-select-row">
        <div class="chat-select-control"><SlSelect v-model="config.api_protocol" :options="[{ value: 'chat_completions', label: '兼容模式（Chat Completions）' }, { value: 'responses', label: '搜索工具模式（Responses）' }]" aria-label="问答接口协议" searchable /></div>
      </SettingRow>
      <template v-if="config.connection === 'independent'">
        <label class="chat-field">服务地址<SlInput v-model="config.api_url" type="url" aria-label="问答 API 地址" placeholder="粘贴服务商提供的 API 基础地址" /></label>
        <label class="chat-field">API 密钥<SlInput v-model="config.api_key" type="password" aria-label="问答 API 密钥" /></label>
      </template>
      <div v-if="config.connection === 'independent'" class="chat-model-row">
        <SlSelect v-if="models.length" v-model="config.model" :options="modelSelectOptions" allow-empty placeholder="留空则使用默认模型" aria-label="问答模型" searchable search-placeholder="搜索模型名称" />
        <SlInput v-else v-model="config.model" aria-label="问答模型" placeholder="留空则使用默认模型" />
        <SlButton class="input-style-btn chat-model-fetch-btn" label="获取模型" variant="tonal" :disabled="busy || !loaded" @click="safeAction(async () => { await flushAutoSave(); models = (await get<{ models: Array<{ id: string }> }>('/chat/models')).models; })" />
      </div>
      <AIHeadersField v-if="config.connection === 'independent'" v-model="customHeaders" label="问答自定义请求头" />
      <SettingRow title="请求超时"><div class="seconds-input-control"><SlInput class="ai-setting-num-input seconds-input" :model-value="String(config.timeout)" type="number" aria-label="问答超时" @update:model-value="config.timeout = Number($event)" /><span class="seconds-input-unit">秒</span></div></SettingRow>
      <div class="chat-actions chat-test-actions">
        <SlButton class="chat-test-btn" label="测试连通性" variant="tonal" :disabled="busy || !loaded" @click="safeAction(() => testConnection(false))" />
        <SlButton v-if="config.web_search_enabled" class="chat-test-btn" :label="webSearchAvailable ? '测试联网搜索' : '连接方式不支持搜索'" variant="tonal" :disabled="busy || !loaded || !webSearchAvailable" @click="safeAction(() => testConnection(true))" />
      </div>
      <p v-if="connectionTesting" role="status">正在测试当前连接，请稍候……</p>
      <div v-if="connectionTest" class="chat-connection-result" role="status" aria-live="polite">
        <template v-if="connectionTest.connected">
          <strong>{{ connectionTest.search === 'completed' ? '连接正常 · 已收到搜索完成记录' : connectionTest.search === 'unconfirmed' ? '连接正常 · 本次搜索未确认' : '连接正常 · 模型已回复' }}</strong>
          <p v-if="connectionTest.search === 'completed'">服务返回了搜索完成记录。正式问答时仍由模型决定是否搜索。</p>
          <p v-else-if="connectionTest.search === 'unconfirmed'">已允许模型搜索，但未返回搜索完成记录，请核对服务商和模型是否支持联网搜索。</p>
          <p v-else>请继续测试联网搜索，连接正常不代表已验证联网搜索。</p>
        </template>
        <template v-else>
          <strong class="chat-error">测试未通过：{{ connectionErrorHint(connectionTest.error) }}</strong>
        </template>
      </div>
      </div>
    </SectionCard>
    <SectionCard title="角色与对话行为" icon="messages_square">
      <div class="form-body">
      <div class="chat-field chat-prompt-field"><div ref="promptEdit" class="sl-input chat-prompt-edit" contenteditable="true" role="textbox" aria-multiline="true" aria-label="角色提示词" @focus="growTextarea" @blur="resetTextarea" @input="onPromptInput" @paste.prevent="onPromptPaste"></div></div>
      <SettingRow title="常用城市"><div class="city-region-selects"><SlSelect :model-value="cityRegion.province" :options="provinceOptions" placeholder="省份" allow-empty searchable aria-label="选择省份" @update:model-value="setCityProvince" /><SlSelect :model-value="cityRegion.city" :options="cityOptions" placeholder="城市" allow-empty searchable :disabled="!cityRegion.province" aria-label="选择城市" @update:model-value="setCityCity" /></div></SettingRow>
      <SettingRow title="追问窗口"><div class="seconds-input-control"><SlInput class="ai-setting-num-input seconds-input" :model-value="String(config.followup_seconds)" type="number" aria-label="追问窗口" @update:model-value="config.followup_seconds = Number($event)" /><span class="seconds-input-unit">秒</span></div></SettingRow>
      <SettingRow title="音乐口令未命中后交给 AI"><SlSwitch v-model="config.fallback_enabled" aria-label="兜底问答" /></SettingRow>
      <SettingRow title="实时显示回答"><SlSwitch v-model="config.streaming_enabled" aria-label="实时显示回答" /></SettingRow>
      <p v-if="streamingAvailable === false">当前服务端尚不支持实时接收，将等待完整回答。升级服务端后可用。</p>
      </div>
    </SectionCard>
    <SectionCard class="chat-device-test-card" title="对话测试" icon="science">
      <template #actions>
        <span class="chat-device-select" title="对话设备">
          <SlSelect :disabled="busy || !loaded" :model-value="deviceSelection" :options="deviceOptions" :panel-min-width="240" auto-width align="end" aria-label="对话设备" searchable search-placeholder="搜索设备" @update:model-value="safeAction(async () => { const [account, device] = JSON.parse($event); await selectDevice(account, device); })" />
        </span>
      </template>
      <div class="form-body">
      <SettingRow title="在音箱上播报"><SlSwitch v-model="speak" aria-label="播报回答" /></SettingRow>
      <div class="chat-field chat-question-field"><SlInput v-model="question" aria-label="对话问题" maxlength="2000" placeholder="请输入问题后点击提问" /></div>
      <div class="chat-status-panel">
        <p>当前状态：<strong>{{ phase }}</strong></p>
        <p v-if="active" role="status">问题处理中，可随时停止回答。音箱会在完整回答生成后播报。</p>
        <p v-if="state.chatStatus?.error" class="chat-error chat-status-error" role="alert">{{ briefChatError(state.chatStatus.error) }}</p>
        <div v-if="state.chatStatus?.answer" class="chat-live-answer" aria-label="当前回答"><strong>{{ active ? '当前回答' : '最近回答' }}</strong><p class="chat-text">{{ state.chatStatus.answer }}</p></div>
      </div>
      <div class="chat-actions chat-dialog-actions">
        <SlButton label="提问" variant="outlined" :disabled="busy || !config.enabled || !question.trim() || !target.device_id" @click="safeAction(submit)" />
        <SlButton label="停止" variant="outlined" :disabled="busy || !active" @click="safeAction(async () => { await post('/chat/cancel', { ...target, close_session: true, resume_music: false }); await refresh(); })" />
        <SlButton label="退出" variant="outlined" :disabled="busy || !active" @click="safeAction(async () => { await post('/chat/cancel', { ...target, close_session: true, resume_music: true }); await refresh(); })" />
        <SlButton label="重置" variant="outlined" :disabled="busy || !target.device_id" @click="safeAction(async () => { await post('/chat/reset', target); await refresh(); })" />
      </div>
      </div>
    </SectionCard>
    <SlDisclosure v-model:open="chatHistoryOpen" title="偏好记忆和聊天历史" icon="memory">
      <div class="form-body">
        <div class="command-keywords memory-keywords" :class="{ 'memory-keywords-empty': !memories.length }">
          <template v-for="memory in memories" :key="memory.id">
            <input
              v-if="editingMemoryId === memory.id"
              v-model="memoryDraft"
              v-memory-focus
              type="text"
              class="sl-input memory-edit-input"
              placeholder="编辑记忆内容"
              aria-label="编辑记忆内容"
              :disabled="memorySaving"
              @keyup.enter="saveMemoryEdit"
              @keyup.esc="cancelMemoryEdit"
              @blur="saveMemoryEdit"
            />
            <span
              v-else
              class="command-keyword memory-chip"
              :class="memory.manual ? 'memory-chip-manual' : 'memory-chip-auto'"
              :title="`${memory.manual ? '手工添加' : '自动提取'} · 来源：${memory.source_ids.join('、') || '手工添加'}`"
              @click="startEditMemory(memory)"
            >
              <span>{{ memory.content }}</span>
              <button type="button" title="删除记忆" :aria-label="`删除记忆 ${memory.content}`" :disabled="busy || memorySaving" @click.stop="removeMemoryItem(memory.id)"><SlIcon name="close" :size="14" /></button>
            </span>
          </template>
          <input
            v-if="editingMemoryId === '__new__'"
            v-model="memoryDraft"
            v-memory-focus
            type="text"
            class="sl-input memory-add-input"
            placeholder="输入记忆内容，回车保存"
            aria-label="新增记忆"
            :disabled="memorySaving"
            @keyup.enter="saveMemoryEdit"
            @keyup.esc="cancelMemoryEdit"
            @blur="saveMemoryEdit"
          />
          <button v-else type="button" class="keyword-add-btn" title="添加记忆" aria-label="添加记忆" :disabled="busy || memorySaving || !target.device_id" @click="startAddMemory"><SlIcon name="add" :size="16" /></button>
        </div>
        <div v-if="!memories.length && editingMemoryId !== '__new__'" class="empty-state memory-empty-state">暂无长期记忆</div>
        <div class="chat-history-section">
          <p v-if="summary" class="chat-text">摘要：{{ summary }}</p>
          <p v-if="!history.length" class="chat-history-empty">暂无对话记录</p>
          <article v-for="turn in history" :key="turn.id" class="chat-turn">
            <button type="button" class="chat-turn-remove" title="删除这轮对话" :aria-label="`删除这轮对话 ${new Date(turn.created_at).toLocaleString()}`" :disabled="busy" @click="safeAction(() => removeTurn(turn.id))"><SlIcon name="close" :size="16" /></button>
            <small>{{ new Date(turn.created_at).toLocaleString() }} · {{ phases[turn.phase] }}</small>
            <p class="chat-text">你：{{ turn.user }}</p><p v-if="turn.assistant" class="chat-text">AI：{{ turn.assistant }}</p><p v-if="turn.error">{{ turn.error }}</p>
          </article>
          <div class="chat-actions chat-history-actions">
            <SlButton label="收起" variant="outlined" @click="chatHistoryOpen = false" />
            <SlButton label="上一页" variant="outlined" :disabled="busy || offset === 0" @click="safeAction(async () => { offset = Math.max(0, offset - 20); await refresh(); })" />
            <SlButton label="下一页" variant="outlined" :disabled="busy || offset + history.length >= total" @click="safeAction(async () => { offset += 20; await refresh(); })" />
            <SlButton label="全部清空" variant="outlined" :disabled="busy || !target.device_id" @click="safeAction(() => clear('all'))" />
          </div>
        </div>
      </div>
    </SlDisclosure>
  </fieldset>
</template>

<style scoped>
/* AI 对话/对话上下文/联网搜索与测试的总开关移到标题栏右侧 */
.chat-dialog-card :deep(.section-heading-actions),
.chat-context-card :deep(.section-heading-actions),
.chat-web-search-card :deep(.section-heading-actions) { margin-left: auto; }
.header-switch { display: inline-flex; align-items: center; }
/* 「连接与模型」「连接方式」标题与选择框同一行，选择框占右侧固定比例宽度 */
.chat-select-control { width: clamp(180px, 50vw, 420px); min-width: 0; }
/* 「对话测试」设备选择框：标题栏右对齐；收起态只显示主题紫色的设备名，无底色无边框，
   展开后选项行仍显示「设备 · 账号」全名（triggerLabel 只作用于收起态）。 */
.chat-device-test-card :deep(.section-heading-actions) { margin-left: auto; }
.chat-device-select { display: inline-flex; align-items: center; width: auto; max-width: clamp(120px, 40vw, 300px); min-width: 0; }
.chat-device-test-card :deep(.sl-select-wrap) { width: auto; max-width: 100%; }
.chat-device-test-card :deep(.sl-select-wrap .sl-select-trigger) {
  width: auto; max-width: 100%; height: 34px; min-height: 34px; padding: 0;
  border: 0; background: transparent; box-shadow: none; color: var(--md-primary);
}
.chat-device-test-card :deep(.sl-select-wrap .sl-select-trigger:hover) {
  border: 0; background: transparent; box-shadow: none;
}
.chat-device-test-card :deep(.sl-select-trigger .sl-button-content) { width: auto; }
.chat-device-test-card :deep(.sl-select-trigger .sl-button-label) {
  flex: 0 1 auto; color: var(--md-primary); font-weight: 500; text-align: left;
}
.chat-device-test-card :deep(.sl-select-trigger .sl-icon) { display: none; }
/* 设备全名可能较长，允许选项文字换行，避免再被省略号截断 */
.chat-device-test-card :deep(.sl-select-option) { white-space: normal; overflow-wrap: anywhere; text-overflow: clip; }
.chat-settings { display: grid; gap: 16px; min-width: 0; margin: 0; padding: 0; border: 0; }
.chat-status-panel { padding: 12px 16px; border: 1px solid var(--md-outline-variant); border-radius: 12px; background: var(--md-surface-container); }
.chat-status-panel > p { margin-block: 6px 0; }
.chat-status-panel > p:first-child { margin-block-start: 0; }
.chat-live-answer { padding: 12px; background: var(--md-surface-container); border-radius: 12px; }
/* 状态区已整体成模块，内部回答块去掉自带底色，避免嵌套色块。 */
.chat-status-panel .chat-live-answer { padding: 12px 0 0; margin-block-start: 8px; background: transparent; border-top: 1px solid var(--md-outline-variant); border-radius: 0; }
.chat-status-panel .chat-live-answer > p { margin-block: 6px 0 0; }
.chat-field { display: grid; gap: 8px; margin-block: 12px; }
/* 常用城市：省/市两列下拉，searchable 自绘触发器与「连接方式」等选择框同款；
   右侧定宽不挤压标题，收起态用 triggerLabel 短名（省去「省/市/自治区」后缀）。 */
.city-region-selects { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; width: clamp(220px, 46vw, 420px); }
@media (max-width: 599px) {
  .city-region-selects { width: 240px; }
}
/* 「角色提示词」：contenteditable + ::before 内嵌标题 —— 标题与正文同字体、同行接排，
   内容超宽自然折行（折行行顶格不缩进）。默认两行高 62px（min-height，可完整显示两行），
   聚焦 growTextarea 按内容撑开、失焦收回两行。收起态若内容超过两行，第三行会从
   50px 处露头：用与输入框同色的 ::after 遮罩盖住底部 10px（:focus-within 时隐藏，
   编辑中可见全文）。 */
.chat-prompt-field { position: relative; margin-block: 12px; min-width: 0; }
/* 遮罩必须精确贴到输入框边框内缘：bottom/left/right = 1px（sl-input 边框厚 1px），
   内圆角 = 外圆角 10px − 边框 1px = 9px。之前 bottom:2px 留下 1px 缝隙露出第三行字头。 */
.chat-prompt-field::after { content: ''; position: absolute; left: 1px; right: 1px; bottom: 1px; height: 10px; background: var(--md-surface-container-lowest); border-radius: 0 0 9px 9px; pointer-events: none; opacity: 1; transition: opacity .12s; }
.chat-prompt-field:focus-within::after { opacity: 0; }
.chat-prompt-edit { min-height: 62px; padding: 10px 12px; line-height: 20px; overflow: hidden; cursor: text; white-space: pre-wrap; word-break: break-word; }
.chat-prompt-edit::before { content: '角色提示词：'; color: var(--md-on-surface-variant); }
.chat-actions { display: flex; flex-wrap: wrap; gap: 8px; margin-block: 12px; }
.chat-turn { position: relative; padding-block: 12px; padding-inline-end: 32px; border-bottom: 1px solid var(--md-outline-variant); }
.chat-turn-remove { position: absolute; top: 8px; right: 0; width: 24px; height: 24px; display: inline-flex; align-items: center; justify-content: center; padding: 0; border: 0; border-radius: 50%; background: transparent; color: var(--md-on-surface-variant); cursor: pointer; }
.chat-turn-remove:hover:not(:disabled) { background: var(--md-error-container); color: var(--md-error); }
.chat-turn-remove:active:not(:disabled) { background: var(--md-error); color: var(--md-on-error); }
.chat-turn-remove:disabled { opacity: .5; cursor: default; }
.chat-text { white-space: pre-wrap; overflow-wrap: anywhere; }
.chat-connection-result { padding: 12px 16px; border: 1px solid var(--md-outline-variant); border-radius: 12px; background: var(--md-surface-container); overflow-wrap: anywhere; }
.chat-connection-result p { margin-block: 6px 0; }
/* 偏好记忆：与语音口令词同款胶囊；颜色区分自动提取/手工维护 */
.memory-keywords { padding-top: 4px; }
.memory-keywords-empty { justify-content: center; }
.memory-chip { max-width: 100%; cursor: pointer; }
.memory-chip-auto { background: var(--md-success-container); color: var(--md-on-success-container); }
.memory-chip-manual { background: var(--md-primary-container); color: var(--md-on-primary-container); }
.memory-chip > span { min-width: 0; overflow-wrap: anywhere; }
/* 记忆删除按钮：只保留 x 图标，去掉圆形边框/灰底圆框（含手机端 tap 后的 focus 圆框）。 */
.memory-chip > button,
.memory-chip > button:hover,
.memory-chip > button:active,
.memory-chip > button:focus {
  border: 0 !important;
  border-radius: 0 !important;
  background: transparent !important;
  outline: 0 !important;
  -webkit-tap-highlight-color: transparent;
}
.memory-edit-input,
.memory-add-input { width: 160px; max-width: 100%; flex: 0 1 220px; height: 28px; min-height: 28px; padding: 0 10px; border-radius: var(--md-radius-full); background: var(--md-surface-container-lowest); font-size: 13px; }
.memory-edit-input { flex-basis: 240px; }
.chat-history-section { margin-block-start: 16px; padding-block-start: 12px; border-top: 1px solid var(--md-outline-variant); }
.chat-history-empty { text-align: center; color: var(--md-on-surface-variant); }
/* 记忆空状态与普通设置行同高（50px），不再按 .empty-state 默认 24px 内边距撑高 */
.memory-empty-state { min-height: 50px; display: flex; align-items: center; justify-content: center; padding: 0 8px; }
.chat-error { color: var(--md-error); }
/* 失败原因只显示在状态区内：精简文案、允许换行，不再弹顶部横条和气泡 */
.chat-status-error { overflow-wrap: anywhere; }
</style>
