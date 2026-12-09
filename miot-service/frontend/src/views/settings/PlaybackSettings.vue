<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import SectionCard from '../../ui/SectionCard.vue';
import SettingRow from '../../ui/SettingRow.vue';
import SlButton from '../../ui/SlButton.vue';
import SlInput from '../../ui/SlInput.vue';
import SlSelect from '../../ui/SlSelect.vue';
import SlSwitch from '../../ui/SlSwitch.vue';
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
// 已选好真实自定义封面（id 是被选歌曲的 audio_id，不是占位符）。选好后收起搜索区，
// 只留「更换封面」入口；刷新页面后默认收起，不会又冒出搜索框。
const hasCustomCover = computed(() => isCustomCover.value && String(state.config.default_cover_id || '') !== CUSTOM_COVER_VALUE);
const coverSearchOpen = ref(false);
const showCoverSearch = computed(() => coverSearchOpen.value || (isCustomCover.value && !hasCustomCover.value));

function onCoverSelect(value: string | number): void {
  const id = String(value);
  if (id === CUSTOM_COVER_VALUE) {
    // 再点一次「自定义封面」即重新展开搜索区。已选好封面时保留现有图，
    // 只有首次切到自定义、尚未选歌时才写占位 id 让搜索区进入自定义态。
    coverSearchOpen.value = true;
    if (!hasCustomCover.value) {
      void saveConfig({ default_cover_id: CUSTOM_COVER_VALUE, default_cover_url: '' });
    }
  } else {
    // 选回预设：清空自定义预览图，避免残留。
    coverSearchOpen.value = false;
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
    // 选好后收起搜索区与候选列表，只留「更换封面」入口
    coverSearchOpen.value = false;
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

  <SectionCard title="切歌与播放恢复" icon="swap_horiz">
    <SettingRow title="切歌过渡（负数提前、正数延后）">
      <div class="seconds-input-control transition-offset-control">
        <SlInput v-model="transition" class="seconds-input" type="number" aria-label="切歌偏移秒数" @change="saveNumber('song_transition_offset', transition, -30, 30)" />
        <span class="seconds-input-unit">秒</span>
      </div>
    </SettingRow>
    <SettingRow title="整点报时后续播">
      <SlButton variant="icon" class="clear-failures-btn" icon="delete_sweep" :icon-size="18" title="清除播放失败标记" :disabled="clearingFailures" @click="clearPlaybackFailures" />
      <SlSwitch aria-label="整点报时后续播" :model-value="state.config.hourly_chime_resume_enabled" @update:model-value="setSwitch('hourly_chime_resume_enabled', $event)" />
    </SettingRow>
  </SectionCard>

  <SectionCard class="touchscreen-card" title="触屏歌词与封面" icon="scroll_text">
    <template #actions>
      <span class="touchscreen-lyrics-switch" title="触屏音箱显示歌词">
        <SlSwitch aria-label="触屏音箱显示歌词" :model-value="state.config.touchscreen_lyrics_enabled" @update:model-value="setSwitch('touchscreen_lyrics_enabled', $event)" />
      </span>
    </template>
    <SettingRow title="封面缺失兜底图" class="cover-fallback-row">
      <div class="cover-fallback-control">
        <SlSelect :model-value="coverSelectValue" :options="coverSelectOptions" aria-label="封面缺失兜底图" searchable hide-search align="end" :panel-min-width="150" @update:model-value="onCoverSelect" />
        <img v-if="coverPreview" :src="coverPreview" alt="封面缺失兜底图预览" />
      </div>
    </SettingRow>
    <div v-if="showCoverSearch" class="form-body">
      <div class="field custom-cover-fields">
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

  <SectionCard title="高级语音衔接" icon="record_voice_over">
    <SettingRow title="语音搜索先播报提示文字"><SlSwitch aria-label="语音搜索先播报提示文字" :model-value="state.config.interrupt_tts_hint_enabled" @update:model-value="setSwitch('interrupt_tts_hint_enabled', $event)" /></SettingRow>
    <div v-if="state.config.interrupt_tts_hint_enabled" class="form-body"><div class="field inline-label-field"><label class="field-label">提示文字</label><SlInput :model-value="state.config.interrupt_tts_hint_text" aria-label="搜索提示文字" @update:model-value="state.config.interrupt_tts_hint_text = $event" @change="saveConfig({ interrupt_tts_hint_text: state.config.interrupt_tts_hint_text })" /></div></div>
    <SettingRow title="播放前播报歌曲名称" :class="{ 'announcement-row-divider': state.config.interrupt_tts_hint_enabled }"><SlSwitch aria-label="播放前播报歌曲名称" :model-value="state.config.play_announcement_enabled" @update:model-value="setSwitch('play_announcement_enabled', $event)" /></SettingRow>
    <div v-if="state.config.play_announcement_enabled" class="form-body announcement-fields"><div class="field inline-label-field"><label class="field-label">公告等待时间</label><div class="seconds-input-control"><SlInput class="seconds-input" :model-value="announcementDelay" type="number" aria-label="公告等待时间" @update:model-value="announcementDelay = $event" @change="saveNumber('play_announcement_delay', announcementDelay, 0, 30)" /><span class="seconds-input-unit">秒</span></div></div><div class="field inline-label-field"><label class="field-label">触发范围</label><SlSelect searchable hide-search :model-value="state.config.play_announcement_scope || 'voice'" :options="[{ value: 'voice', label: '仅语音口令' }, { value: 'all', label: '语音口令 + 网页操作' }]" aria-label="播放公告触发范围" @update:model-value="state.config.play_announcement_scope = $event; saveConfig({ play_announcement_scope: $event })" /></div><div class="field inline-label-field"><label class="field-label">公告模板</label><SlInput :model-value="state.config.play_announcement_template" aria-label="播放公告模板" @update:model-value="state.config.play_announcement_template = $event" @change="saveConfig({ play_announcement_template: state.config.play_announcement_template })" /></div></div>
  </SectionCard>
</template>

<style scoped>
/* 整体宽度与下方开关（52px）一致，左边缘对齐；输入框吃掉除单位 s 以外的宽度。 */
/* 切歌过渡：单位「秒」固定在输入框内右侧，宽度沿用 52px 与下方开关对齐。 */
.transition-offset-control { width: 52px; }
/* 「触屏歌词与封面」总开关放标题栏最右侧。 */
.touchscreen-card :deep(.section-heading-actions) { margin-left: auto; }
.touchscreen-lyrics-switch { display: inline-flex; align-items: center; }
/* 「封面缺失兜底图」标题、下拉、预览图同一行；56px 预览图上下各留 4px，
   避免图片边缘与行分割线重合。 */
.cover-fallback-row { min-height: 64px !important; padding-top: 4px !important; padding-bottom: 4px !important; }
/* 下拉选框宽度不随已选项文字长短伸缩：给下拉固定 flex-basis 150px（比原来 80px
   宽约 50%），收起时宽度恒定；panel-min-width 150 + align=end 让展开面板右缘贴
   触发器右缘、不甩出卡片，长选项完整可见。
   一套规则不分桌面/手机（真机 WebView 视口常 >599px，媒体查询不生效导致手机端
   一直没缩窄）：控件组可收缩（flex:0 1 auto），收缩交给下拉（min-width:110px
   保底仍放得下最长选项「所念皆星河」），预览图 56px 固定、margin-right:0 贴右，
   无右边距留白、也不溢出卡片。 */
.cover-fallback-row :deep(.setting-row-control) { flex: 0 1 auto; min-width: 0; }
.cover-fallback-control { display: flex; align-items: center; gap: 8px; min-width: 0; }
.cover-fallback-control :deep(.sl-select-wrap),
.cover-fallback-control :deep(.sl-select) { flex: 0 1 150px; min-width: 110px; }
.cover-fallback-control img { flex: 0 0 56px; width: 56px; height: 56px; object-fit: cover; border-radius: 8px; margin-right: 0; }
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
/* 「播放前播报歌曲名称」上方补分割线：上面展开「提示文字」表单时，
   前一行的 border-bottom 落在表单上方，本行上边缘就没有线，这里补一条。 */
.announcement-row-divider { border-top: 1px solid var(--md-outline-variant); }
/* 「高级语音衔接」：标题与输入框/下拉同一行，标签统一宽度让输入框左边缘对齐。 */
.inline-label-field { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
/* 这四个字段标题与「封面缺失兜底图」(.cover-field-title) / 设置行标题同款：
   14px、20px 行高、主色，去掉 .field-label 默认的 12px 次要色。 */
.inline-label-field > .field-label { flex: 0 0 116px; margin: 0; font-size: 14px; line-height: 20px; color: var(--md-on-surface); }
.inline-label-field > :deep(.sl-input),
.inline-label-field > :deep(.sl-select-wrap),
.inline-label-field > :deep(.sl-select) { flex: 1 1 auto; min-width: 0; }
/* 「触发范围/公告模板/公告等待时间」三行行带化：58px 等距、行间分割线
   （两端随 form-body 内容边界，不接卡片边框），末行不画线作收尾。
   padding-top:1px 让 42px 输入框在 57px 内容区偏移为整数，避免半像素。 */
.announcement-fields > .inline-label-field {
  min-height: 58px;
  margin-bottom: 0;
  padding-top: 1px;
  padding-bottom: 0;
  border-bottom: 1px solid var(--md-outline-variant);
}
.announcement-fields > .inline-label-field:last-child { border-bottom: 0; }
/* 电脑端三个满宽控件（提示文字/触发范围/公告模板）缩短到行宽的一半，靠右对齐；
   公告等待时间的定宽输入框嵌套在 .seconds-input-control 里，不是直接子级，不受影响。 */
@media (min-width: 600px) {
  .inline-label-field > :deep(.sl-input),
  .inline-label-field > :deep(.sl-select-wrap),
  .inline-label-field > :deep(.sl-select) { flex: 0 1 50%; max-width: 50%; }
}
</style>
