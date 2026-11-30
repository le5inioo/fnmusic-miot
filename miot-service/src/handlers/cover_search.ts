// 封面兜底图搜索代理 Handler
//
// 设置页「封面缺失兜底图 → 自定义封面」需要按歌名搜出小米云曲库的
// audioID + 封面图。浏览器直连 api2.mina.mi.com 会被 CORS 拦，故在插件
// 后端代理。小米 /music/search 无需登录态即可返回候选（实测），因此这里
// 用一个不带 Cookie 的干净请求，避免依赖账号登录。

import { jsonResponse, parseQuery } from '@songloft/plugin-sdk';
import type { Router, HTTPRequest } from '@songloft/plugin-sdk';
import { fetchWithRedirects } from '../utils/http';
import { CookieJar } from '../utils/cookie';
import { MINA_API_BASE_URL } from '../mina/constants';

interface SongCandidate {
  audio_id: string;
  cover_url: string;
  name: string;
  artist: string;
}

/**
 * 注册封面搜索代理路由
 * GET /cover-search?q=歌名 → { success, data: { candidates: SongCandidate[] } }
 */
export function registerCoverSearchHandlers(router: Router): void {
  router.get('/cover-search', async (req: HTTPRequest) => {
    const query = parseQuery(req.query);
    const q = String(query.q || '').trim();
    if (!q) {
      return jsonResponse({ success: false, error: '请输入歌名' }, 400);
    }

    const params = new URLSearchParams({
      query: q,
      queryType: '1',
      offset: '0',
      count: '8',
      timestamp: String(Math.floor(Date.now() * 1000)),
      requestId: 'cover' + Math.random().toString(36).slice(2),
    });
    const body = params.toString();

    try {
      const { response } = await fetchWithRedirects(
        `${MINA_API_BASE_URL}/music/search`,
        {
          method: 'POST',
          headers: {
            'User-Agent': 'Android',
            'Content-Type': 'application/x-www-form-urlencoded',
          },
          body,
        },
        new CookieJar(),
        0,
      );
      const status = response.status;
      if (status < 200 || status >= 300) {
        songloft.log.warn(`[cover-search] Mina search HTTP ${status} q=${q}`);
        return jsonResponse({ success: false, error: '封面搜索服务暂不可用' }, 502);
      }
      const text = response.text() as string;
      // audioID 是长整数，JSON.parse 直接读会丢精度；MinaClient 里靠
      // preserveMusicSearchIDStrings 用正则把数字转成字符串，这里对 text 做同样处理。
      const safeText = text.replace(/"(audioID|songID)"\s*:\s*(-?\d+)/g, '"$1":"$2"');
      const safeList = (JSON.parse(safeText || '{}')?.data?.songList || []) as Array<{
        audioID?: string;
        coverURL?: string;
        name?: string;
        artist?: { name?: string };
      }>;
      const candidates: SongCandidate[] = safeList
        .filter((song) => !!song.audioID)
        .slice(0, 8)
        .map((song) => ({
          audio_id: String(song.audioID || ''),
          cover_url: String(song.coverURL || ''),
          name: String(song.name || ''),
          artist: String(song.artist?.name || ''),
        }));
      songloft.log.info(`[cover-search] q=${q} candidates=${candidates.length}`);
      return jsonResponse({ success: true, data: { candidates } });
    } catch (e: any) {
      songloft.log.warn('[cover-search] failed q=' + q + ': ' + String(e));
      return jsonResponse({ success: false, error: '封面搜索失败，请重试' }, 502);
    }
  });
}
