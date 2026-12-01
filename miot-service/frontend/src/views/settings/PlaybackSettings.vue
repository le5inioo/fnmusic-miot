<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import SectionCard from '../../ui/SectionCard.vue';
import SettingRow from '../../ui/SettingRow.vue';
import SlButton from '../../ui/SlButton.vue';
import SlInput from '../../ui/SlInput.vue';
import SlSelect from '../../ui/SlSelect.vue';
import SlSwitch from '../../ui/SlSwitch.vue';
import SlDisclosure from '../../ui/SlDisclosure.vue';
import { messageOf, notify, saveConfig, state } from '../../store';
import { get, post } from '../../api';
import type { SelectOption } from '../../types';

const transition = ref(String(state.config.song_transition_offset));
const announcementDelay = ref(String(state.config.play_announcement_delay));
const clearingFailures = ref(false);

async function clearPlaybackFailures() {
  if (clearingFailures.value) return;
  clearingFailures.value = true;
  try {
    const { cleared } = await post<{ cleared: number }>('/player/failures/clear');
    notify(cleared > 0 ? `已清除 ${cleared} 条播放失败标记，可重新播放` : '没有需要清除的播放失败标记', 'success');
  } catch (error) {
    notify(messageOf(error), 'error');
  } finally {
    clearingFailures.value = false;
  }
}
const coverOptions: Array<SelectOption & { image: string }> = [
  { value: '1674532961410650324', label: 'LOFT·海隅', image: 'https://p1.music.126.net/_zoAgg0syiZnUDov2H7Drw==/109951162812527373.jpg' },
  { value: '3032977774822294038', label: '仲夏涟漪', image: 'https://y.gtimg.cn/music/photo_new/T002R500x500M000000P52RF0ePrMh_1.jpg' },
  { value: '2821554561643067278', label: '所念皆星河', image: 'https://y.gtimg.cn/music/photo_new/T002R500x500M000003mtKhW0DFTMt_3.jpg' },
  { value: '703059981413384476', label: '月夜', image: 'https://y.gtimg.cn/music/photo_new/T002R500x500M000002OGzkK12zb2D_1.jpg' },
  { value: '2182123779048604035', label: '橘子海', image: 'https://y.gtimg.cn/music/photo_new/T002R500x500M000001wIZl83iCjqo_1.jpg' },
];
const CUSTOM_COVER_VALUE = '__custom_cover__';
const coverSelectOptions = computed(() => [
  ...coverOptions.map(({ value, label }) => ({ value, label })),
  { value: CUSTOM_COVER_VALUE, label: '自定义封面' },
]);
// 当前 id 不在预设清单里 → 视为自定义（audio_id + 预览图 URL）。
const isCustomCover = computed(() => {
  const id = String(state.config.default_cover_id || '');
  return !!id && !coverOptions.some((option) => option.value === id);
});
const coverSelectValue = computed(() =>
  isCustomCover.value ? CUSTOM_COVER_VALUE : String(state.config.default_cover_id || coverOptions[0].value),
);
const coverPreview = computed(() => {
  if (isCustomCover.value) return state.config.default_cover_url || '';
  return coverOptions.find((option) => option.value === String(state.config.default_cover_id))?.image || coverOptions[0].image;
});

function onCoverSelect(value: string | number): void {
  const id = String(value);
  if (id === CUSTOM_COVER_VALUE) {
    // 切到自定义：给一个非预设的占位 id，让搜索区进入自定义态；
    // 用户搜到候选并点选后即写入真实 audio_id + 封面 URL。
    void saveConfig({ default_cover_id: CUSTOM_COVER_VALUE, default_cover_url: '' });
  } else {
    // 选回预设：清空自定义预览图，避免残留。
    void saveConfig({ default_cover_id: id, default_cover_url: '' });
  }
}

interface CoverCandidate {
  audio_id: string;
  cover_url: string;
  name: string;
  artist: string;
}
const coverQuery = ref('');
const coverCandidates = ref<CoverCandidate[]>([]);
const coverSearching = ref(false);
const coverSearched = ref(false);

async function searchCover(): Promise<void> {
  const q = coverQuery.value.trim();
  if (!q || coverSearching.value) return;
  coverSearching.value = true;
  coverSearched.value = false;
  coverCandidates.value = [];
  try {
    const res = await get<{ candidates: CoverCandidate[] }>(`/cover-search?q=${encodeURIComponent(q)}`);
    coverCandidates.value = res?.candidates || [];
    coverSearched.value = true;
  } catch (error) {
    notify(messageOf(error), 'error');
  } finally {
    coverSearching.value = false;
  }
}

async function pickCover(song: CoverCandidate): Promise<void> {
  try {
    await saveConfig({ default_cover_id: song.audio_id, default_cover_url: song.cover_url });
    // 选好后收起候选列表，回到设置态
    coverCandidates.value = [];
    coverSearched.value = false;
    coverQuery.value = '';
    notify(`已选用「${song.name}${song.artist ? ' - ' + song.artist : ''}」的封面`, 'success');
  } catch (error) {
    notify(messageOf(error), 'error');
  }
}

async function saveNumber(key: 'song_transition_offset' | 'play_announcement_delay' | 'smart_resume_timeout' | 'conversation_poll_interval' | 'max_song_index' | 'voice_memory_max_records', raw: string, min: number, max: number) {
  const parsed = Number.parseInt(raw, 10);
  const value = Math.max(min, Math.min(max, Number.isNaN(parsed) ? min : parsed));
  if (key === 'song_transition_offset') transition.value = String(value);
  if (key === 'play_announcement_delay') announcementDelay.value = String(value);
  try { await saveConfig({ [key]: value }); } catch (error) { notify(messageOf(error), 'error'); }
}
function setSwitch(key: keyof typeof state.config, value: boolean) { void saveConfig({ [key]: value } as never); }
</script>

<template>
  <SectionCard title="音频格式" icon="audio_file">
    <SettingRow title="统一转为 MP3"><SlSwitch aria-label="统一转为 MP3" :model-value="state.config.force_mp3" @update:model-value="setSwitch('force_mp3', $event)" /></SettingRow>
    <SettingRow title="电台转为 MP3"><SlSwitch aria-label="电台转为 MP3" :model-value="state.config.radio_force_mp3" @update:model-value="setSwitch('radio_force_mp3', $event)" /></SettingRow>
    <SettingRow title="统一歌曲音量"><SlSwitch aria-label="统一歌曲音量" :model-value="state.config.volume_normalize" @update:model-value="setSwitch('volume_normalize', $event)" /></SettingRow>
  </SectionCard>

  <SectionCard title="切歌过渡" icon="swap_horiz">
    <div class="form-body"><SlInput v-model="transition" type="number" aria-label="切歌偏移秒数" @change="saveNumber('song_transition_offset', transition, -30, 30)" /><p class="field-help">负数提前、正数延后，0 自然播完（-30~30s）。</p></div>
  </SectionCard>

  <SectionCard title="播放恢复" icon="refresh">
    <SettingRow title="整点报时后续播">
      <SlSwitch aria-label="整点报时后续播" :model-value="state.config.hourly_chime_resume_enabled" @update:model-value="setSwitch('hourly_chime_resume_enabled', $event)" />
      <SlButton variant="icon" class="clear-failures-btn" icon="delete_sweep" :icon-size="18" title="清除播放失败标记" :disabled="clearingFailures" @click="clearPlaybackFailures" />
    </SettingRow>
  </SectionCard>

  <SectionCard title="触屏歌词与封面" icon="scroll_text">
    <SettingRow title="触屏音箱显示歌词"><SlSwitch aria-label="触屏音箱显示歌词" :model-value="state.config.touchscreen_lyrics_enabled" @update:model-value="setSwitch('touchscreen_lyrics_enabled', $event)" /></SettingRow>
    <div v-if="state.config.touchscreen_lyrics_enabled" class="dependency-hint"><SlIcon name="info" :size="18" /><span>逐首匹配云端曲库，冷门或自制歌曲可能匹配不到，时间轴也可能不同步。</span></div>
    <div class="form-body">
      <div class="field">
        <label class="field-label cover-field-title">封面缺失兜底图</label>
        <div class="inline-fields">
          <SlSelect :model-value="coverSelectValue" :options="coverSelectOptions" aria-label="封面缺失兜底图" searchable hide-search @update:model-value="onCoverSelect" />
          <img v-if="coverPreview" :src="coverPreview" alt="封面缺失兜底图预览" style="width:56px;height:56px;object-fit:cover;border-radius:8px" />
        </div>
      </div>
      <div v-if="isCustomCover" class="field custom-cover-fields">
        <div class="cover-search-row">
          <SlInput v-model="coverQuery" type="text" aria-label="搜索歌曲设置封面" placeholder="输入歌名，如：周杰伦 晴天" @submit="searchCover" />
          <SlButton variant="filled" label="搜索" icon="search" :disabled="coverSearching || !coverQuery.trim()" @click="searchCover" />
        </div>
        <div v-if="coverCandidates.length" class="cover-candidate-list">
          <button v-for="song in coverCandidates" :key="song.audio_id" type="button" class="cover-candidate" @click="pickCover(song)">
            <img v-if="song.cover_url" :src="song.cover_url" :alt="song.name" class="cover-candidate-img" />
            <span class="cover-candidate-info">
              <span class="cover-candidate-name">{{ song.name }}</span>
              <span class="cover-candidate-artist">{{ song.artist }}</span>
            </span>
          </button>
        </div>
        <p v-else-if="coverSearched" class="field-help">没有找到匹配的歌曲，换个歌名试试。</p>
      </div>
    </div>
  </SectionCard>

  <SlDisclosure title="高级语音衔接" icon="record_voice_over">
    <SettingRow title="语音搜索先播报提示文字"><SlSwitch aria-label="语音搜索先播报提示文字" :model-value="state.config.interrupt_tts_hint_enabled" @update:model-value="setSwitch('interrupt_tts_hint_enabled', $event)" /></SettingRow>
    <div v-if="state.config.interrupt_tts_hint_enabled" class="form-body"><div class="field"><label class="field-label">提示文字</label><SlInput :model-value="state.config.interrupt_tts_hint_text" aria-label="搜索提示文字" @update:model-value="state.config.interrupt_tts_hint_text = $event" @change="saveConfig({ interrupt_tts_hint_text: state.config.interrupt_tts_hint_text })" /></div></div>
    <SettingRow title="播放前播报歌曲名称"><SlSwitch aria-label="播放前播报歌曲名称" :model-value="state.config.play_announcement_enabled" @update:model-value="setSwitch('play_announcement_enabled', $event)" /></SettingRow>
    <div v-if="state.config.play_announcement_enabled" class="form-body"><div class="field"><label class="field-label">触发范围</label><SlSelect :model-value="state.config.play_announcement_scope || 'voice'" :options="[{ value: 'voice', label: '仅语音口令' }, { value: 'all', label: '语音口令 + 网页操作' }]" aria-label="播放公告触发范围" @update:model-value="state.config.play_announcement_scope = $event; saveConfig({ play_announcement_scope: $event })" /><p class="field-help">选择哪些操作会触发播放公告。</p></div><div class="field"><label class="field-label">公告模板</label><SlInput :model-value="state.config.play_announcement_template" aria-label="播放公告模板" @update:model-value="state.config.play_announcement_template = $event" @change="saveConfig({ play_announcement_template: state.config.play_announcement_template })" /><p class="field-help">可用占位符：{artist}、{song}。</p></div><div class="field"><label class="field-label">公告等待时间（秒）</label><SlInput :model-value="announcementDelay" type="number" aria-label="公告等待时间" @update:model-value="announcementDelay = $event" @change="saveNumber('play_announcement_delay', announcementDelay, 0, 30)" /></div></div>
  </SlDisclosure>
</template>

<style scoped>
.custom-cover-fields { display: flex; flex-direction: column; gap: 12px; }
.cover-search-row { display: flex; gap: 8px; align-items: center; }
.cover-search-row :deep(.sl-input) { flex: 1; min-width: 0; }
.cover-search-row :deep(.sl-button) { flex: 0 0 auto; }
.cover-candidate-list { display: flex; flex-direction: column; gap: 6px; max-height: 280px; overflow-y: auto; }
.cover-candidate {
  display: flex; align-items: center; gap: 10px; width: 100%; padding: 6px 8px;
  border: 1px solid var(--md-outline-variant); border-radius: 10px;
  background: var(--md-surface-container-lowest); color: var(--md-on-surface);
  cursor: pointer; text-align: left; font: inherit;
}
.cover-candidate:hover { background: var(--md-surface-container); }
.cover-candidate-img { width: 40px; height: 40px; flex: 0 0 40px; object-fit: cover; border-radius: 6px; }
.cover-candidate-info { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
.cover-candidate-name { font-size: 14px; line-height: 18px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.cover-candidate-artist { font-size: 12px; line-height: 16px; color: var(--md-on-surface-variant); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
</style>
