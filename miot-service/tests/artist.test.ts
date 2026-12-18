// 使用 esbuild 编译后运行 node --test，不访问真实账号或音箱。
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { getDefaultVoiceCommands, MusicCommandService } from '../src/music/service';
import { PlaylistManager } from '../src/player/manager';

function service(commands = getDefaultVoiceCommands()) {
  const config = { getVoiceCommands: async () => commands, getConfig: async () => ({}) };
  return new MusicCommandService(config as any, {} as any, {} as any, {} as any, {} as any);
}

test('完整句式优先于跳字匹配，保留歌手名', async () => {
  const engine = service();
  for (const query of ['播放孙燕姿的歌曲', '我想听孙燕姿的音乐', '来几首孙燕姿的歌',
    '随机播放孙燕姿的歌', '请帮我放点孙燕姿的歌吧', '播放歌手孙燕姿']) {
    const result = await engine['matchRuleCommand'](query);
    assert.equal(result?.command.type, 'play_artist', query);
    assert.equal(result.argument, '孙燕姿', query);
  }
});

test('单曲、歌单、固定控制及禁用的歌手口令', async () => {
  const engine = service();
  for (const [query, type] of [
    ['播放周杰伦的晴天', 'play_song'], ['播放歌曲七里香', 'play_song'],
    ['播放歌单睡前', 'play_playlist'], ['随机播放', 'set_play_mode'],
    ['暂停', 'stop'], ['下一首', 'next'], ['继续播放', 'resume'],
  ]) {
    assert.equal((await engine['matchRuleCommand'](query))?.command.type, type, query);
  }
  const commands = getDefaultVoiceCommands().filter(cmd => cmd.type !== 'play_artist');
  assert.notEqual((await service(commands)['matchRuleCommand']('播放孙燕姿的歌曲'))?.command.type, 'play_artist');
});


const tracks = [
  { id: 1, artist: '孙燕姿', title: '[lx-tx] 遇见', is_online: true },
  { id: 2, artist: '孙燕姿', title: '遇见' },
  { id: 3, artist: '孙燕姿、其他歌手', title: '绿光', isOnline: true },
  { id: 4, artist: '小孙燕姿', title: '翻唱' },
  { id: 5, artist: '孙燕姿', title: '绿光 (伴奏)' },
].map(row => ({ ...row, url: '/songs/' + row.id }));

async function play(query: string, rows = tracks, config = {}) {
  const calls: unknown[] = [];
  const indexed = { waitForReady: async () => false };
  const player = {
    isPlaying: () => false, prepareForNewPlayback() {}, setAnnounceOnSongChange() {},
    getCurrentSong: () => tracks[0],
    async playWithSongs(songs: typeof tracks, index: number, mode: string) {
      calls.push([songs.map(song => song.id), index, mode]);
      return true;
    },
    async playStandaloneSong(song: { id: number }) { calls.push(song.id); return true; },
  };
  const api = {
    log: { info() {}, warn() {}, error() {} },
    songs: { search: async () => rows },
  };
  const device = { stopPlay: async () => {}, textToSpeech: async () => calls.push('not found') };
  const players = { get: () => player, getOrCreate: async () => player };
  const settings = { getVoiceCommands: async () => getDefaultVoiceCommands(), getConfig: async () => config };
  const engine = new MusicCommandService(settings as any, {} as any, device as any, players as any, indexed as any);
  const result = await engine['matchRuleCommand'](query);
  assert.ok(result);
  const previous = Reflect.get(globalThis, 'songloft');
  try {
    Object.assign(globalThis, { songloft: api });
    await engine['executeCommand'](result, 'account', 'speaker');
  } finally {
    Object.assign(globalThis, { songloft: previous });
  }
  return calls;
}

test('歌手回退按歌名去重，本地优先，保留合唱，避开正在播放的歌', async () => {
  assert.deepEqual(await play('播放孙燕姿的歌曲'), [[[2, 3], 1, 'random']]);
  assert.deepEqual(await play('播放歌手孙燕姿', tracks.slice(0, 1)), [1]);
  assert.deepEqual(await play('播放歌手孙燕姿', tracks.slice(3)), ['not found']);
  assert.deepEqual(await play('播放歌手孙燕姿', tracks, { fnmusic_online_search_enabled: false }), [2]);
  assert.deepEqual(await play('播放歌手孙燕姿', tracks, { fnmusic_local_search_enabled: false }), [[[1, 3], 1, 'random']]);
});

test('未指定歌曲时允许推断歌手，精确歌名优先，指定单曲不扩展', async () => {
  for (const search_priority of ['parallel', 'local_first', 'external_first']) {
    assert.deepEqual(await play('我想听孙燕姿', tracks, { search_priority }), [[[2, 3], 1, 'random']]);
  }
  const sameTitle = { ...tracks[0], title: '孙燕姿', artist: '其他歌手', id: 6 };
  assert.deepEqual(await play('我想听孙燕姿', [...tracks, sameTitle]), [6]);
  assert.deepEqual(await play('播放歌曲遇见'), [2]);
  assert.deepEqual(await play('播放孙燕姿的遇见'), [2]);
});

test('两首歌的临时歌手队列跨轮次不连着重复', () => {
  const player = Object.assign(Object.create(PlaylistManager.prototype), {
    songs: tracks.slice(0, 2), currentIndex: 0, playMode: 'random', randomPlayed: new Set(),
    playlistId: -1, tempPlaylistName: '歌手: 孙燕姿',
  });
  for (let i = 0; i < 20; i++) {
    const next = player.getNextIndex();
    assert.notEqual(next, player.currentIndex);
    player.currentIndex = next;
  }
});
