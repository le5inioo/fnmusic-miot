<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';

import SectionCard from '../../ui/SectionCard.vue';
import SlButton from '../../ui/SlButton.vue';
import SlInput from '../../ui/SlInput.vue';
import { hostRequest, post } from '../../api';
import { messageOf, notify } from '../../store';

interface AuthStatus {
  linked: boolean;
  tokenValid: boolean;
  baseUrl: string;
  username?: string;
  tokenPrefix?: string;
  source?: string;
}

const loading = ref(true);
const busy = ref(false);
const status = ref<AuthStatus | null>(null);

const baseUrl = ref('');
const username = ref('');
const password = ref('');

// 已连接时密码框用圆点占位符表示「已配置」，真密码不回显、不落盘。
const passwordPlaceholder = computed(() =>
  status.value?.linked && !password.value ? '••••••••' : '飞牛音乐密码不是NAS账号密码',
);

// 底层错误码只留给用户看得懂的一句话，详细错误由服务端日志记录。
function friendlyError(err: unknown): string {
  const raw = messageOf(err);
  if (/网关地址格式|网关地址只支持/.test(raw)) return 'NAS地址无效';
  if (/120001|100001|unauthorized|password|invalid.*credential/i.test(raw)) return '账号或密码错误';
  if (/令牌|token/i.test(raw)) return '授权已失效，请重新连接';
  if (/fetch failed|ECONNREFUSED|ETIMEDOUT|network|timeout/i.test(raw)) return '无法连接飞牛NAS';
  return raw.length > 20 ? '连接失败，请检查账号或NAS地址' : raw;
}

// 标题后的状态小圆点：绿=已连接，红=未授权/令牌失效；完整含义放 title 悬浮提示。
const dotTitle = () => {
  if (status.value?.tokenValid) return '已连接';
  if (status.value?.linked) return '待重新授权';
  return '未授权';
};
const dotClass = () => (status.value?.tokenValid ? 'is-ok' : 'is-error');

async function loadStatus(): Promise<void> {
  loading.value = true;
  try {
    const s = await hostRequest<AuthStatus>('GET', '/fnmusic/auth/status');
    status.value = s;
    if (!baseUrl.value) baseUrl.value = s.baseUrl || '';
    if (!username.value && s.username) username.value = s.username;
  } catch (err) {
    notify(friendlyError(err), 'error');
  } finally {
    loading.value = false;
  }
}

async function link(): Promise<void> {
  if (!username.value.trim() || !password.value) {
    notify('请填写用户名和密码', 'warning');
    return;
  }
  busy.value = true;
  try {
    await hostRequest<{ success: boolean; baseUrl: string }>('POST', '/fnmusic/auth/link', {
      baseUrl: baseUrl.value.trim(),
      username: username.value.trim(),
      password: password.value,
    });
    password.value = '';
    // 授权前服务启动时取不到令牌，曲库索引是空的；拿到令牌后立刻重建索引，
    // 否则面板会一直显示「曲库0首·未连接」，直到手动去设置页点刷新。
    try { await post('/indexing/refresh'); } catch { /* 不遮掩授权成功 */ }
    notify('已连接，正在重建曲库索引', 'success');
    await loadStatus();
  } catch (err) {
    notify(friendlyError(err), 'error');
  } finally {
    busy.value = false;
  }
}

async function unlink(): Promise<void> {
  if (busy.value || !status.value?.linked) return;
  if (!window.confirm('确定取消飞牛音乐授权？')) return;
  busy.value = true;
  try {
    await hostRequest('POST', '/fnmusic/auth/unlink');
    notify('已取消授权', 'success');
    await loadStatus();
  } catch (err) {
    notify(friendlyError(err), 'error');
  } finally {
    busy.value = false;
  }
}

onMounted(loadStatus);
</script>

<template>
  <SectionCard title="连接飞牛音乐" icon="music_2">
    <template #actions>
      <span class="conversation-status-dots" :title="dotTitle()">
        <span class="status-dot" :class="dotClass()" />
      </span>
    </template>
    <div class="form-body">
      <div class="auth-fields">
        <label class="auth-field">
          <span class="auth-field-label">飞牛NAS地址</span>
          <SlInput v-model="baseUrl" placeholder="http://127.0.0.1:6688" aria-label="飞牛NAS地址" :disabled="loading || busy" />
        </label>
        <label class="auth-field">
          <span class="auth-field-label">用户名</span>
          <SlInput v-model="username" placeholder="飞牛音乐用户名" aria-label="用户名" :disabled="loading || busy" />
        </label>
        <label class="auth-field">
          <span class="auth-field-label">密码</span>
          <SlInput v-model="password" type="password" :placeholder="passwordPlaceholder" aria-label="密码" :disabled="loading || busy" @submit="link" />
        </label>
      </div>
      <div class="field-actions">
        <SlButton
          v-if="status?.linked"
          class="auth-action-btn auth-unlink-btn"
          variant="filled"
          label="断开连接"
          icon="link_off"
          :disabled="loading || busy"
          @click="unlink"
        />
        <SlButton
          class="auth-action-btn auth-link-btn"
          variant="filled"
          :label="status?.linked ? '重新连接' : '连接飞牛音乐'"
          icon="link"
          :disabled="loading || busy || !username.trim() || !password"
          @click="link"
        />
      </div>
    </div>
  </SectionCard>
</template>

<style scoped>
.auth-fields { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 12px; }
.auth-field { display: flex; flex-direction: column; gap: 6px; min-width: 0; }
.auth-field-label { font-size: 13px; color: var(--md-on-surface-variant, #555); }
/* 按钮宽度与「修改端口」卡片两个按钮一致：桌面占 1/4 列、并排靠右；手机占 1/2 列。 */
.field-actions { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 12px; margin-top: 12px; }
.auth-action-btn { min-width: 0; width: 100%; }
.auth-unlink-btn { grid-column: 3; }
.auth-link-btn { grid-column: 4; }
@media (max-width: 599px) {
  .auth-fields { grid-template-columns: minmax(0, 1fr); gap: 0; }
  .auth-field { margin-bottom: 12px; }
  .auth-field:last-child { margin-bottom: 0; }
  .field-actions { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .auth-unlink-btn, .auth-link-btn { grid-column: auto; }
  /* 未连接时只有「连接飞牛音乐」一个按钮，靠右列显示。 */
  .auth-link-btn:only-child { grid-column: 2; }
}
</style>
