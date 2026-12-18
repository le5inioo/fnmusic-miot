// 使用 esbuild 编译后运行 node --test，不访问真实账号或音箱。
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { getDefaultVoiceCommands, MusicCommandService } from '../src/music/service';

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
