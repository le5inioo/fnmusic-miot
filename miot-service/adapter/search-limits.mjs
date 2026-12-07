// 搜索结果上限的宿主侧读取。
//
// 设置页（设置 → 搜索）把三个上限写进插件 config，和面板其它配置一样落盘在
// storage 的 config 键里。宿主 adapter 与插件共用同一个 storage 实例，所以
// 每次搜索读一次快照即可拿到最新值——改配置立即生效，不需要重启服务。
// storage 里没有字段（老配置）时用与插件默认值一致的兜底值。

const DEFAULTS = {
  local: 500,
  online: 30,
  playlist: 50,
};

const RANGES = {
  local: { min: 1, max: 500 },
  online: { min: 1, max: 200 },
  playlist: { min: 1, max: 500 },
};

const KEYS = {
  local: 'fnmusic_local_search_limit',
  online: 'fnmusic_online_search_limit',
  playlist: 'fnmusic_playlist_search_limit',
};

export function normalizeSearchLimit(name, value) {
  const { min, max } = RANGES[name] || RANGES.local;
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return DEFAULTS[name] ?? DEFAULTS.local;
  return Math.max(min, Math.min(max, Math.round(n)));
}

export function readSearchLimits(storage) {
  let config = null;
  try {
    const snapshot = typeof storage?.snapshot === 'function' ? storage.snapshot() : null;
    const raw = snapshot?.config;
    config = typeof raw === 'string' ? JSON.parse(raw) : raw;
  } catch {
    config = null;
  }
  return {
    local: normalizeSearchLimit('local', config?.[KEYS.local]),
    online: normalizeSearchLimit('online', config?.[KEYS.online]),
    playlist: normalizeSearchLimit('playlist', config?.[KEYS.playlist]),
  };
}
