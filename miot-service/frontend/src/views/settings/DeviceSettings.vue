<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue';
import SectionCard from '../../ui/SectionCard.vue';
import SettingRow from '../../ui/SettingRow.vue';
import SlButton from '../../ui/SlButton.vue';
import SlCheckbox from '../../ui/SlCheckbox.vue';
import SlInput from '../../ui/SlInput.vue';
import SlIcon from '../../ui/SlIcon.vue';
import SlSwitch from '../../ui/SlSwitch.vue';
import SlDisclosure from '../../ui/SlDisclosure.vue';
import DLNAReceiverSettings from './DLNAReceiverSettings.vue';
import PortSettings from './PortSettings.vue';
import FnMusicAuthSettings from './FnMusicAuthSettings.vue';
import { postEnvelope } from '../../api';
import { navigation } from '../../runtime';
import { deviceId, deviceName, deviceModelSuffix, confirmAction, deleteGroup, loadAccountsAndDevices, loadGroups, messageOf, saveConfig, saveGroup, state, toggleManaged, notify } from '../../store';
import type { DeviceGroup, DeviceMember } from '../../types';

const authTab = ref<'qrcode' | 'password' | 'token'>('qrcode');
const username = ref('');
const password = ref('');
const tokenUserId = ref('');
const passToken = ref('');
const captcha = ref('');
const captchaImage = ref('');
const verifyCode = ref('');
const verifyUrl = ref('');
const verifyUrlInput = ref<HTMLInputElement | null>(null);
// 登录验证阶段：'idle' 无 / 'captcha' 图形验证码 / 'verify' 二次验证。
// 用明确状态而非提示文案判断面板显示，避免"请完成二次验证后输入验证码"误触发图形验证码面板。
const authStage = ref<'idle' | 'captcha' | 'verify'>('idle');
const loginAccountId = ref('');
const loginBusy = ref(false);
const loginMessage = ref('');
const qrUrl = ref('');
const qrStatus = ref('');
const qrBusy = ref(false);
const groupEditor = ref(false);
const editGroupId = ref('');
const groupName = ref('');
const selectedMembers = ref<string[]>([]);
let qrTimer: ReturnType<typeof setTimeout> | null = null;
// 每次 startQr 自增的代次；旧 pollQrOnce 发现 gen 不匹配即退出，
// 避免用户连点"获取二维码"时旧轮询链劫持新一轮（旧链 resolved 后用旧 account_id 重排）。
let qrGen = 0;

const managed = computed(() => state.devices.flatMap((account) => account.devices.filter((device) => device.managed).map((device) => ({ accountId: account.account_id, device }))));
const accountStatuses = computed(() => state.accounts);
function accountTitle(account: { account_name?: string; account?: string; id?: string; user_id?: string }): string {
  const name = account.account_name || account.account || '';
  const uid = account.user_id || '';
  if (uid && name === uid) return `User ID：${uid}`;
  if (uid && name) return `${name} User ID：${uid}`;
  return uid ? `User ID：${uid}` : name || account.id || '';
}
function isDeviceOnline(device: { online?: boolean; presence?: string }): boolean { return device.online === true || device.presence === 'online'; }

onMounted(() => {
  void Promise.all([loadAccountsAndDevices(), loadGroups()]);
});
watch(groupEditor, (open) => { navigation.editorOpen = open; });
onUnmounted(() => {
  navigation.editorOpen = false;
  qrGen++; // 让任何在飞的 pollQrOnce 因 gen 不匹配而退出
  stopQrPolling();
});

async function submitPassword() {
  if (!username.value.trim() || !password.value) { notify('请填写用户名和密码', 'warning'); return; }
  loginBusy.value = true;
  try {
    const result = await postEnvelope<Record<string, unknown>>('/auth/login', { username: username.value.trim(), password: password.value });
    loginAccountId.value = String(result.account_id || username.value.trim());
    loginMessage.value = String(result.message || '');
    if (result.state === 'need_captcha' || result.state === 1) {
      authStage.value = 'captcha';
      captchaImage.value = String(result.captcha_url || '');
      captcha.value = '';
      loginMessage.value = captchaImage.value ? '请输入图形验证码' : '需要图形验证码，但未获取到验证码图片（见插件日志）';
    }
    else if (result.state === 'need_verify' || result.state === 2) { authStage.value = 'verify'; verifyUrl.value = String(result.notification_url || result.verify_url || ''); verifyCode.value = ''; loginMessage.value = '请完成二次验证后输入验证码'; }
    else if (result.state === 'success' || result.state === 0) { resetLoginFlow(); notify('账号登录成功', 'success'); await loadAccountsAndDevices(); }
    else { resetLoginFlow(); loginMessage.value = String(result.message || '登录失败'); notify(loginMessage.value, 'error'); }
  } catch (error) { loginMessage.value = messageOf(error); notify(loginMessage.value, 'error'); }
  finally { loginBusy.value = false; }
}
async function submitCaptcha() {
  if (!captcha.value) return;
  try {
    const result = await postEnvelope<Record<string, unknown>>('/auth/captcha', { account_id: loginAccountId.value, captcha: captcha.value });
    loginMessage.value = String(result.message || '');
    if (result.state === 'need_captcha' || result.state === 1) {
      authStage.value = 'captcha';
      captchaImage.value = String(result.captcha_url || '');
      captcha.value = '';
      loginMessage.value = captchaImage.value ? '验证码错误，请重新输入' : '验证码错误，且未获取到新图片（见插件日志）';
    }
    else if (result.state === 'need_verify' || result.state === 2) { authStage.value = 'verify'; verifyUrl.value = String(result.notification_url || result.verify_url || ''); loginMessage.value = '请完成二次验证后输入验证码'; }
    else if (result.state === 'success' || result.state === 0) { resetLoginFlow(); notify('登录成功', 'success'); await loadAccountsAndDevices(); }
    else { resetLoginFlow(); loginMessage.value = String(result.message || '验证失败'); notify(loginMessage.value, 'error'); }
  } catch (error) { loginMessage.value = messageOf(error); notify(loginMessage.value, 'error'); }
}
function resetLoginFlow(): void {
  authStage.value = 'idle';
  username.value = ''; password.value = '';
  captchaImage.value = ''; captcha.value = '';
  verifyUrl.value = ''; verifyCode.value = '';
  loginMessage.value = '';
}
async function submitVerify() {
  if (!verifyCode.value) return;
  try {
    const result = await postEnvelope<Record<string, unknown>>('/auth/verify', { account_id: loginAccountId.value, code: verifyCode.value });
    loginMessage.value = String(result.message || '');
    const ok = result.state === 'success' || result.state === 0 || result.success === true;
    if (ok) { resetLoginFlow(); notify('登录成功', 'success'); await loadAccountsAndDevices(); }
    else notify(String(result.message || '验证码错误，请重试'), 'error');
  } catch (error) { notify(messageOf(error), 'error'); }
}
function openVerifyPage() {
  if (!verifyUrl.value) return;
  const win = window.open(verifyUrl.value, '_blank', 'noopener,noreferrer');
  if (!win) copyVerifyUrl(); // WebView 拦截弹窗时，退回复制地址
}
async function copyVerifyUrl(): Promise<void> {
  const text = verifyUrl.value;
  if (!text) { notify('尚未获取到验证链接', 'warning'); return; }
  try {
    if (!navigator.clipboard || typeof navigator.clipboard.writeText !== 'function') throw new Error('clipboard unavailable');
    await navigator.clipboard.writeText(text);
    notify('验证链接已复制，请在浏览器打开', 'success');
    return;
  } catch { /* WebView 不支持 clipboard API，回退到隐藏输入框复制 */ }
  const input = verifyUrlInput.value;
  if (input) {
    input.value = text;
    input.select();
    input.setSelectionRange(0, text.length);
    try {
      if (document.execCommand('copy')) { notify('验证链接已复制，请在浏览器打开', 'success'); return; }
    } catch { /* 继续走失败提示 */ }
  }
  notify('复制失败，请改用「打开验证页面」', 'warning');
}
async function addToken() {
  if (!tokenUserId.value.trim() || !passToken.value.trim()) { notify('请填写 User ID 和 Pass Token', 'warning'); return; }
  try {
    const result = await postEnvelope<Record<string, unknown>>('/auth/token', { user_id: tokenUserId.value.trim(), pass_token: passToken.value.trim() });
    if (result.state === 'success' || result.state === 0) {
      notify('Token 账号添加成功', 'success');
      tokenUserId.value = ''; passToken.value = '';
      await loadAccountsAndDevices();
    } else {
      notify(String(result.message || 'Token 账号添加失败'), 'error');
    }
  } catch (error) { notify(messageOf(error), 'error'); }
}
function stopQrPolling() {
  if (qrTimer) { clearTimeout(qrTimer); qrTimer = null; }
}
async function pollQrOnce(gen: number) {
  if (gen !== qrGen) return; // 已被新的 startQr 或卸载取代
  let keepGoing = true;
  try {
    const poll = await postEnvelope<Record<string, unknown>>('/auth/qrcode/poll', { account_id: loginAccountId.value });
    if (gen !== qrGen) return; // await 期间被取代，丢弃这一轮结果
    if (poll.state === 'success') {
      stopQrPolling(); keepGoing = false;
      if (poll.account_id) loginAccountId.value = String(poll.account_id);
      qrStatus.value = '登录成功'; notify('扫码登录成功', 'success'); await loadAccountsAndDevices();
    } else if (poll.state === 'expired' || poll.state === 'timeout' || poll.state === 'error') {
      stopQrPolling(); keepGoing = false;
      qrStatus.value = String(poll.message || '二维码已过期');
    }
    // state === 'waiting'：继续轮询
  } catch { /* 瞬时错误：继续轮询，不打断 */ }
  if (keepGoing && gen === qrGen) {
    // 串行：上一轮完全结束后再排下一轮，避免并发长轮询把小米 lp 端点打成“已过期”
    qrTimer = setTimeout(() => pollQrOnce(gen), 3000);
  }
}
async function startQr() {
  stopQrPolling();
  const gen = ++qrGen;
  qrBusy.value = true; qrStatus.value = '正在获取二维码'; qrUrl.value = '';
  try {
    const result = await postEnvelope<Record<string, unknown>>('/auth/qrcode', {});
    if (gen !== qrGen) return; // 取二维码期间用户又点了一次，让最后那次主导
    loginAccountId.value = String(result.account_id || ''); qrUrl.value = String(result.qrcode_url || ''); qrStatus.value = '请使用米家 App 扫码'; qrBusy.value = false;
    // 首次延迟 1.5s，之后 pollQrOnce 串行自驱动（上一轮结束 → 3s 后下一轮）
    qrTimer = setTimeout(() => pollQrOnce(gen), 1500);
  } catch (error) { if (gen === qrGen) { qrBusy.value = false; qrStatus.value = messageOf(error); notify(qrStatus.value, 'error'); } }
}
async function relogin(id: string) { try { await postEnvelope('/auth/relogin', { account_id: id }); notify('重新登录成功', 'success'); await loadAccountsAndDevices(); } catch (error) { notify(messageOf(error), 'warning'); } }
async function removeAccount(id: string) { if ((await confirmAction('删除账号', `确定删除账号“${id}”吗？此操作不可撤销。`, '删除', true)).confirmed) { try { await import('../../api').then(({ del }) => del(`/account?account_id=${encodeURIComponent(id)}`)); notify('账号已删除', 'success'); await loadAccountsAndDevices(); } catch (error) { notify(messageOf(error), 'error'); } } }
async function setManaged(accountId: string, id: string, value: boolean) { try { await toggleManaged(accountId, id, value); } catch (error) { notify(messageOf(error), 'error'); } }

function openGroup(group?: DeviceGroup) { groupEditor.value = true; editGroupId.value = group?.id || ''; groupName.value = group?.name || ''; selectedMembers.value = (group?.members || []).map((member) => `${member.account_id}:${member.device_id}`); }
function closeGroup() { groupEditor.value = false; }
async function saveCurrentGroup() { if (!groupName.value.trim() || selectedMembers.value.length < 2) { notify('请输入分组名称并至少选择两台设备', 'warning'); return; } const members: DeviceMember[] = selectedMembers.value.map((value) => { const [account_id, device_id] = value.split(':'); return { account_id, device_id }; }); try { await saveGroup({ id: editGroupId.value || undefined, name: groupName.value.trim(), members }); closeGroup(); } catch (error) { notify(messageOf(error), 'error'); } }
async function removeGroup(id: string) { if ((await confirmAction('删除设备分组', '删除后成员会恢复为独立设备播放。', '删除', true)).confirmed) { try { await deleteGroup(id); } catch (error) { notify(messageOf(error), 'error'); } } }

// 用户账号下所有设备去重后的型号（hardware 优先）。设置项以设备实际存在的型号为主，
// 未在设备列表中出现的默认清单项以徽章形式提示。
interface MusicApiModelRow { hardware: string; deviceName: string; inDefaults: boolean; }
const musicApiModelRows = computed<MusicApiModelRow[]>(() => {
  const rows = new Map<string, MusicApiModelRow>();
  for (const account of state.devices) {
    for (const device of account.devices) {
      const hw = (device.hardware || device.model || '').trim().toUpperCase();
      if (!hw) continue;
      if (!rows.has(hw)) {
        rows.set(hw, {
          hardware: hw,
          deviceName: deviceName(device),
          inDefaults: state.config.music_api_model_defaults.includes(hw),
        });
      }
    }
  }
  return Array.from(rows.values()).sort((a, b) => a.hardware.localeCompare(b.hardware));
});
const defaultsMissingFromDevices = computed(() => {
  const seen = new Set(musicApiModelRows.value.map((row) => row.hardware));
  return (state.config.music_api_model_defaults || []).filter((hw) => !seen.has(hw));
});
function isMusicApiEnabled(hardware: string): boolean {
  const disabled = state.config.music_api_model_disabled || [];
  if (disabled.includes(hardware)) return false;
  if ((state.config.music_api_model_enabled || []).includes(hardware)) return true;
  return (state.config.music_api_model_defaults || []).includes(hardware);
}
async function toggleMusicApi(hardware: string, enabled: boolean): Promise<void> {
  const defaults = state.config.music_api_model_defaults || [];
  const disabled = new Set(state.config.music_api_model_disabled || []);
  const enabledModels = new Set(state.config.music_api_model_enabled || []);
  if (enabled) {
    disabled.delete(hardware);
    // 默认已启用的型号无需记录；不在默认清单里的新型号靠显式启用清单生效。
    if (defaults.includes(hardware)) enabledModels.delete(hardware);
    else enabledModels.add(hardware);
  } else {
    enabledModels.delete(hardware);
    // 默认启用的型号要显式禁用；非默认型号本就不走 Music API，清空记录即可。
    if (defaults.includes(hardware)) disabled.add(hardware);
    else disabled.delete(hardware);
  }
  await saveConfig({
    music_api_model_disabled: Array.from(disabled),
    music_api_model_enabled: Array.from(enabledModels),
  });
}
</script>

<template>
  <PortSettings />

  <FnMusicAuthSettings />

  <SectionCard title="添加小米账号" icon="person_add">
    <nav class="auth-method-nav" aria-label="登录方式">
      <button type="button" class="auth-method-card" :class="{ active: authTab === 'qrcode' }" :aria-current="authTab === 'qrcode' ? 'true' : undefined" @click="authTab = 'qrcode'"><span class="auth-method-icon"><SlIcon name="qr_code_2" :size="20" /></span><span class="auth-method-copy"><strong><span class="auth-name-full">扫码登录</span><span class="auth-name-short">扫码</span></strong><small>米家 App 扫码</small></span></button>
      <button type="button" class="auth-method-card" :class="{ active: authTab === 'password' }" :aria-current="authTab === 'password' ? 'true' : undefined" @click="authTab = 'password'"><span class="auth-method-icon"><SlIcon name="user_lock" :size="20" /></span><span class="auth-method-copy"><strong><span class="auth-name-full">账号密码</span><span class="auth-name-short">密码</span></strong><small>输入账号密码</small></span></button>
      <button type="button" class="auth-method-card" :class="{ active: authTab === 'token' }" :aria-current="authTab === 'token' ? 'true' : undefined" @click="authTab = 'token'"><span class="auth-method-icon"><SlIcon name="key" :size="20" /></span><span class="auth-method-copy"><strong><span class="auth-name-full">手动 Token</span><span class="auth-name-short">令牌</span></strong><small>粘贴 Cookie 令牌</small></span></button>
    </nav>
    <div class="form-body account-form">
      <template v-if="authTab === 'qrcode'"><SlButton variant="filled" block label="获取二维码" icon="qr_code_2" :disabled="qrBusy" @click="startQr" /><div v-if="qrUrl" class="qr-box"><img :src="qrUrl" alt="登录二维码" /><p>{{ qrStatus }}</p></div><p v-else-if="qrStatus" class="field-help">{{ qrStatus }}</p></template>
      <template v-else-if="authTab === 'password'"><div class="auth-inline-fields"><div class="field"><SlInput v-model="username" placeholder="账号：手机号或邮箱" aria-label="用户名" /></div><div class="field"><SlInput v-model="password" type="password" placeholder="密码" aria-label="密码" @submit="submitPassword" /></div></div><div v-if="authStage === 'captcha'" class="captcha-row"><img v-if="captchaImage" :src="'data:image/png;base64,' + captchaImage" alt="图形验证码" class="captcha-img" /><SlInput v-model="captcha" placeholder="输入图形验证码" aria-label="验证码" @submit="submitCaptcha" @blur="submitCaptcha" @esc="submitCaptcha" /></div><div v-if="authStage === 'verify'" class="verify-row"><SlInput v-model="verifyCode" placeholder="验证码" aria-label="二次验证码" @submit="submitVerify" @blur="submitVerify" @esc="submitVerify" /><input ref="verifyUrlInput" class="verify-link-input" :value="verifyUrl" readonly aria-hidden="true" tabindex="-1" /><SlButton variant="outlined" class="verify-outline-btn" label="打开验证页面" icon="open_in_new" @click="openVerifyPage" /><SlButton variant="outlined" class="verify-outline-btn" label="复制链接" icon="link" @click="copyVerifyUrl" /></div><SlButton variant="filled" block label="登录并保存账号" icon="login" :disabled="loginBusy" @click="submitPassword" /></template>
      <template v-else><div class="auth-inline-fields"><div class="field"><SlInput v-model="tokenUserId" placeholder="User ID" aria-label="User ID" /></div><div class="field"><SlInput v-model="passToken" type="password" placeholder="Pass Token" aria-label="Pass Token" /></div></div><SlButton variant="filled" block label="添加账号" icon="key" @click="addToken" /></template>
    </div>
  </SectionCard>

  <SectionCard class="account-list-card" title="已登录小米账号" icon="group">
    <div class="form-body"><div v-if="!accountStatuses.length" class="empty-state">暂无账号，请先添加</div><div v-for="account in accountStatuses" :key="account.id" class="list-item"><div class="list-item-copy"><strong class="list-item-title">{{ accountTitle(account) }}</strong></div><span class="chip" :class="account.logged_in && account.is_valid !== false ? 'chip-success' : 'chip-warning'">{{ account.logged_in && account.is_valid !== false ? '正常' : '待处理' }}</span><SlButton variant="icon" icon="refresh" title="重新登录" @click="relogin(account.id)" /><SlButton variant="icon" icon="delete" title="删除账号" @click="removeAccount(account.id)" /></div></div>
  </SectionCard>

  <SectionCard title="设备管理" icon="speaker_group">
    <div class="form-body"><div v-if="!state.devices.length" class="empty-state">暂无设备，请先登录账号并刷新。</div><div v-for="account in state.devices" :key="account.account_id" class="device-account"><div v-for="device in account.devices" :key="deviceId(device)" class="device-check-row"><SlCheckbox :model-value="!!device.managed" :aria-label="`管理 ${deviceName(device)}`" @update:model-value="setManaged(account.account_id, deviceId(device), $event)" /><div class="device-check-copy"><strong>{{ deviceName(device) }}</strong><small>{{ account.account_name || account.account_id }}·{{ device.model || device.hardware || '未知型号' }}·{{ isDeviceOnline(device) ? '在线' : '离线' }}</small></div><span class="chip" :class="isDeviceOnline(device) ? 'chip-success' : 'chip-warning'">{{ isDeviceOnline(device) ? '在线' : '离线' }}</span></div></div></div>
  </SectionCard>

  <SectionCard class="device-group-card" title="设备分组" icon="speaker_group">
    <template #actions>
      <SlButton variant="icon" class="group-add-btn" icon="add" :icon-size="20" title="新建分组" @click="openGroup()" />
    </template>
    <div class="form-body"><div v-if="groupEditor" class="sub-panel group-editor"><div class="field"><SlInput v-model="groupName" placeholder="分组名称：如客厅 + 卧室" aria-label="分组名称" /></div><div v-for="item in managed" :key="`${item.accountId}:${deviceId(item.device)}`" class="device-check-row"><SlCheckbox :model-value="selectedMembers.includes(`${item.accountId}:${deviceId(item.device)}`)" @update:model-value="(value) => value ? selectedMembers.push(`${item.accountId}:${deviceId(item.device)}`) : selectedMembers = selectedMembers.filter((key) => key !== `${item.accountId}:${deviceId(item.device)}`)" /><div class="device-check-copy"><strong>{{ deviceName(item.device) }}{{ deviceModelSuffix(item.device) }}</strong><small>{{ item.accountId }}</small></div></div><div class="field-actions"><SlButton variant="filled" label="取消" icon="close" @click="closeGroup" /><SlButton variant="filled" label="保存" icon="save" @click="saveCurrentGroup" /></div></div><div v-if="!state.groups.length && !groupEditor" class="empty-state">暂无分组</div><div v-for="group in state.groups" :key="group.id" class="list-item"><div class="list-item-copy"><strong class="list-item-title">{{ group.name }}</strong><span class="list-item-subtitle">{{ group.members.length }} 台设备</span></div><SlButton variant="icon" icon="edit" title="编辑分组" @click="openGroup(group)" /><SlButton variant="icon" icon="delete" title="删除分组" @click="removeGroup(group.id)" /></div></div>
  </SectionCard>

  <DLNAReceiverSettings />

  <SlDisclosure title="高级设备兼容" icon="speaker">
    <div class="form-body">
      <p v-if="!musicApiModelRows.length" class="field-help">尚未识别到型号，登录并开启设备管理后显示。</p>
      <div v-for="row in musicApiModelRows" :key="row.hardware" class="device-check-row">
        <SlCheckbox :model-value="isMusicApiEnabled(row.hardware)" :aria-label="`使用 Music API 播放 ${row.hardware}`" @update:model-value="toggleMusicApi(row.hardware, $event)" />
        <div class="device-check-copy">
          <strong>{{ row.hardware }}</strong>
          <small>{{ row.deviceName }} · {{ isMusicApiEnabled(row.hardware) ? 'Music API' : '直链播放' }}</small>
        </div>
        <span v-if="row.inDefaults && isMusicApiEnabled(row.hardware)" class="chip chip-success">默认</span>
        <span v-else-if="isMusicApiEnabled(row.hardware)" class="chip chip-success">手动开启</span>
        <span v-else-if="row.inDefaults" class="chip chip-warning">手动关闭</span>
      </div>
      <p v-if="defaultsMissingFromDevices.length" class="field-help model-chip-list">
        <span class="model-chip-label">已知可支持的型号：</span>
        <span v-for="hw in defaultsMissingFromDevices" :key="hw" class="chip model-chip">{{ hw }}</span>
      </p>
    </div>
    <SettingRow class="indicator-divider" title="播放时保持指示灯"><SlSwitch v-model="state.config.indicator_light_enabled" aria-label="播放时保持指示灯" @update:model-value="saveConfig({ indicator_light_enabled: $event })" /></SettingRow>
  </SlDisclosure>
</template>

<style scoped>
/* 电脑端：账号密码 / User ID + Pass Token 两输入框同一行、等宽。
   两个 .field 各自带 16px 下边距，这里归零并统一交给容器控制，保持与按钮间距。 */
.auth-inline-fields { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 16px; margin-bottom: 16px; }
.auth-inline-fields > .field { min-width: 0; margin-bottom: 0; }
/* 手机端恢复上下排列。 */
@media (max-width: 599px) {
  .auth-inline-fields { grid-template-columns: minmax(0, 1fr); gap: 0; }
  .auth-inline-fields > .field { margin-bottom: 16px; }
  .auth-inline-fields > .field:last-child { margin-bottom: 0; }
}
/* 设备分组标题栏右侧的圆形新建按钮：标题行末尾右对齐，主题紫底白图标。 */
.device-group-card :deep(.section-heading-actions) { margin-left: auto; }
/* 「暂无分组」按普通设置行高度显示，不再占一大块空白。 */
.device-group-card :deep(.form-body > .empty-state) {
  min-height: 50px;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 0 8px;
  font-size: 14px;
}
/* 新建/编辑分组面板：取消/保存按钮上方加一条分割线。 */
.group-editor :deep(.field-actions) {
  border-top: 1px solid var(--md-outline-variant);
  padding-top: 12px;
  margin-top: 12px;
}
.group-add-btn.sl-button-icon {
  width: 36px;
  height: 36px;
  min-height: 36px;
  flex: 0 0 36px;
  border-radius: 50%;
  background: var(--md-primary) !important;
  color: var(--md-on-primary) !important;
}
.group-add-btn.sl-button-icon:hover:not(:disabled),
.group-add-btn.sl-button-icon:active:not(:disabled),
.group-add-btn.sl-button-icon:disabled {
  background: var(--md-primary) !important;
  color: var(--md-on-primary) !important;
  opacity: 1 !important;
}
/* 图形验证码：图片 + 输入框同一行（回车/失焦/ESC 自动提交），外面不套边框面板，
   左右边界直接与普通输入框、登录按钮齐宽。 */
.captcha-row { display: flex; flex-wrap: nowrap; align-items: center; gap: 8px; min-width: 0; margin: 0 0 16px; }
.captcha-row > .captcha-img { flex: 0 0 auto; width: auto; max-width: 40%; height: 42px; margin: 0; }
.captcha-row > .sl-input { flex: 1 1 auto; min-width: 0; height: 42px; }
.captcha-row > .sl-button { flex: 0 0 auto; height: 42px; min-height: 42px; }
/* 二次验证：验证码输入 + 打开验证页面 + 复制链接同一行（回车/失焦/ESC 自动提交），外面不套边框面板。
   链接输入框保留在 DOM 供复制失败时兜底选中，但移到屏幕外不可见。 */
.verify-row { display: flex; flex-wrap: nowrap; align-items: center; gap: 8px; min-width: 0; margin: 0 0 16px; }
.verify-row > .sl-input { flex: 1 1 auto; min-width: 0; height: 42px; }
.verify-row > .sl-button { flex: 0 0 auto; height: 42px; min-height: 42px; }
.verify-row > .verify-outline-btn.sl-button { border-radius: var(--md-radius-sm); }
.verify-link-input { position: absolute; width: 1px; height: 1px; padding: 0; border: 0; opacity: 0; pointer-events: none; }
/* 手机端分两行：第一行「验证码输入框」独占整行，第二行「打开验证页面 / 复制链接」。
   隐藏的只读链接输入框是 absolute 定位，不占 grid 单元。 */
@media (max-width: 599px) {
  .verify-row { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); row-gap: 8px; }
  .verify-row > .sl-button { width: 100%; }
  .verify-row > .sl-input { grid-column: 1 / -1; }
}
</style>
