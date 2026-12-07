/* panel-tools.js
 * 面板轻量改造（不重建 Vue bundle，只注入 CSS + 少量 DOM）：
 *  - 显示比例固定 100%（不再沿用旧的 115% 缩放偏好）；
 *  - 顶栏原「Miotunes / 智能音箱 · 待机」两行文字全部隐去，改为
 *    「连接图标（定制 PNG）+ 三个状态圆点」：音箱连接(红/蓝/绿) / 控制层(红/绿) / 曲库(红/绿)；
 *    图标无提示词，圆点保留原生 title 提示；全部去掉 help 问号光标；
 *  - 「主题切换」并入面板原有应用栏，视觉上排在「选择设备」图标之前；
 *  - 定位当前播放 + 歌单选择器 + 搜索栏三控件同排；桌面搜索栏 240px、去掉占位文字；
 *  - 手机端：定位当前播放 / 搜索为圆形按钮，空间让给歌单框；点搜索圆形可展开输入框；
 *  - 收缩播放器：已播时长在进度条前端、总时长在末端，其余图标垂直居中；
 *    手机端整条上移 20px，播放条下方留白与播放条同色；
 *  - 手机端全屏播放器：主播放键正圆且缩到约 70%，底部控件上移 20px，删掉左右滑动提示；
 *  - 手机端歌单框高于两个圆形按钮；展开搜索框铺满整行；viewport / 输入字号锁死页面缩放；
 *  - 搜索框接入飞牛音乐搜索（与语音点播同源 /compat/library-search?full=1），
 *    结果面板点击即播，播放链路复用 /api/v1/songs/:id/play + /mina/play-url；
 *  - AI 对话播报「未确认」终态残留提示自动隐藏并清理后端状态。
 */
(function () {
  'use strict';
  if (document.getElementById('pt-style')) return;

  var PREFIX = location.pathname
    .replace(/\/(?:index\.html|console)\/?$/, '')
    .replace(/\/$/, '');
  var ZOOM_KEY = 'fnmusic.miot.console.zoom';
  var THEME_KEY = 'fnmusic.miot.theme';
  var apiUrl = function (path) { return PREFIX + path; };

  /* 歌单/歌曲列表 GET 瞬时失败静默重试一次：后端随安装或开机重启的窗口里，
   * 到飞牛音乐网关的链路可能未就绪，「fetch failed」会原样透传成面板上的
   * 「歌曲加载失败」。这里对幂等的列表请求兜底自愈，4xx 不重试。 */
  (function () {
    var orig = window.fetch;
    if (typeof orig !== 'function') return;
    var LIST_RE = /\/playlists(\?|#|$)|\/playlists\/[^/?#]+\/songs(\?|#|$)/;
    window.fetch = function (input, init) {
      var url = '';
      if (typeof input === 'string') url = input;
      else if (input && input.url) url = String(input.url);
      var method = String((init && init.method) || (input && input.method) || 'GET').toUpperCase();
      if (method !== 'GET' || !LIST_RE.test(url)) return orig.apply(this, arguments);
      var send = function () { return orig.call(this, input, init); };
      return send().then(function (res) {
        if (res && (res.ok || res.status < 500)) return res;
        return new Promise(function (r) { setTimeout(r, 800); }).then(send);
      }, function () {
        return new Promise(function (r) { setTimeout(r, 800); }).then(send);
      });
    };
  })();

  /* 定制连接图标（160x160 透明 PNG，内嵌避免额外静态文件） */
  var CONN_PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAKAAAACgCAYAAACLz2ctAAAAGXRFWHRTb2Z0d2FyZQBBZG9iZSBJbWFnZVJlYWR5ccllPAAAAyZpVFh0WE1MOmNvbS5hZG9iZS54bXAAAAAAADw/eHBhY2tldCBiZWdpbj0i77u/IiBpZD0iVzVNME1wQ2VoaUh6cmVTek5UY3prYzlkIj8+IDx4OnhtcG1ldGEgeG1sbnM6eD0iYWRvYmU6bnM6bWV0YS8iIHg6eG1wdGs9IkFkb2JlIFhNUCBDb3JlIDUuNi1jMTM4IDc5LjE1OTgyNCwgMjAxNi8wOS8xNC0wMTowOTowMSAgICAgICAgIj4gPHJkZjpSREYgeG1sbnM6cmRmPSJodHRwOi8vd3d3LnczLm9yZy8xOTk5LzAyLzIyLXJkZi1zeW50YXgtbnMjIj4gPHJkZjpEZXNjcmlwdGlvbiByZGY6YWJvdXQ9IiIgeG1sbnM6eG1wPSJodHRwOi8vbnMuYWRvYmUuY29tL3hhcC8xLjAvIiB4bWxuczp4bXBNTT0iaHR0cDovL25zLmFkb2JlLmNvbS94YXAvMS4wL21tLyIgeG1sbnM6c3RSZWY9Imh0dHA6Ly9ucy5hZG9iZS5jb20veGFwLzEuMC9zVHlwZS9SZXNvdXJjZVJlZiMiIHhtcDpDcmVhdG9yVG9vbD0iQWRvYmUgUGhvdG9zaG9wIENDIDIwMTcgKFdpbmRvd3MpIiB4bXBNTTpJbnN0YW5jZUlEPSJ4bXAuaWlkOkVFNTBBQjQyREQwMDExRjE5OEUxODczQUVEQkYxQ0JCIiB4bXBNTTpEb2N1bWVudElEPSJ4bXAuZGlkOkVFNTBBQjQzREQwMDExRjE5OEUxODczQUVEQkYxQ0JCIj4gPHhtcE1NOkRlcml2ZWRGcm9tIHN0UmVmOmluc3RhbmNlSUQ9InhtcC5paWQ6RUU1MEFCNDBERDAwMTFGMTk4RTE4NzNBRURCRjFDQkIiIHN0UmVmOmRvY3VtZW50SUQ9InhtcC5kaWQ6RUU1MEFCNDFERDAwMTFGMTk4RTE4NzNBRURCRjFDQkIiLz4gPC9yZGY6RGVzY3JpcHRpb24+IDwvcmRmOlJERj4gPC94OnhtcG1ldGE+IDw/eHBhY2tldCBlbmQ9InIiPz5wJoLPAAAJMklEQVR42uydXYxdVRmG15z56Q8tolW80MhUjFNKFZCohQo4NcIFA0qxdLjQmmj8uTARbFoSLGpbhTZCrMYLrTdtuJi2UDDOjUagpLVYjIABSscoFGOiVlDTwlTm1/fL/sbMlPnZ55y9pmftPm/yZk/Sc761z9tnr7X23muf0zQ6OhpQPnV39b1fm0/L18pL5UX+T6/KR+RfyQ/39Hb8kbTyqQkAc4F3jTab5atyvuWAvFEgPk56AFgPeHO1+YH8JcuqyrdbsD+Vvy4Q/0uaAFgtfG/Tple+os5ST8hdgvBfpAqAeeGbr82j8kcLKnlYXikI+0l3oipEMKm2Fwhf8FrbiZUeMO8Jx2M1zPnyzAk7OTGhB5xJWyLAF7zmFuKlB5yu97tEm2ciN3OpesE/kDY94GRaVZI2ADBRXTULbVxNzAA4lZbMQhsdxAyAU2lRSdoAQIQAsHq9WpI2ADBRHZ2FNvqIGQCn0oGStAGAiWrfLLTxIDED4KTyOxQHIzZxkLsgADiTvhmyhQNFy2puJF4AnKkXtNUqOyKU3qHa+0kYAPPotpAtIi1Kh70mAsBcvaCtXL6+IAitxvWshgbAaiG0C8ad8k9qnBOO+ntXei00iVgPmEO+Svp78pU533JIvpM5HwAWDaKtlvmUfJ18UZj4YPoL8i/lnwu8o6QFgIg5IEIAiAAQIQBEAIgQACIARAgAEQAiAEToDKqFCPKpu6uvyfNqk1v977Fv0RqRh+VBeUAe6unt4B5nDnEvOD949q2pH5JXh+wLJ9vltxhs8ivy3+Un5b3yU3I/IAJgvfBVHLzLQvasyCfDzN8daIH+OmTfqv+0gSgIR0gTAKuFr1mbhfLt8h0+7FYjG47vke+TTwrCYVIFwGp6vnMdoC/XWc5+qmGDfIKekLPgvHM+G3a/UQB8JvuNkXVW02sjAJxWNtR+2IfdorTBa7YSLwDm6f02hWIvUbV4TXpBAJwRFLvUsiJC7RV+Ns21VwCcUnaR+TMh3s80rPY2EABOOf9bHrH+cuaBADjTELw4Yv12hmAAnCmPhRHrn0vmADiTmhOtDYAI1TLnmVR+varZz9ra/O8xYO2Wkq0CGVt+NMyqj7NLRfHRMkXhseVHF/tlCftSnvfK53nh4/LfQvZr4A/Iz+t9LD86e8ArjI8JixH8JvxceZl8p3xDyLf86Bch+/ao5+RTqd501+c/X5t/RG7mncrneKL5FM5HZVxx60IXyF+Q7Wtqbwz5Lsg2+Wv3y1+zs0ivhcrV80XhozKO7HNC9iXa253yamXvuVu+y3bUa6JywBeNj4qP6fPkL4ZsCVK9t6Fu86NkHjfeSzPni8ZHxSeUl/sYXQQwTV7r8sBV/7JcKYnGx1jXas8vzClwp+d4zXPoBZPv/aLyYQBeEuL8UrjVvDRw9T9lNcfmwwC8JcRdfjSH/8dkNSc2HwbgFRE/AMuP0lZrbD4MwPaIDSzmRCT5E5CofLD8CE2n6HxUIvdQnICUoxeMxge9EzrjXSxCAIgAECEARACIEAAiAEQIAFG5lcR92u6uvgu0uVXulJfK7wjZI39/lV8O2fMGe3p6O148W/7jlIk9hbZGvka2fN4dsscj/yk/75nsbvRMWho85PaQfU3u6kl6a1sqtMR9nfxdvd4eAdyg0I+VGDzLZGvIHoecbAR7l/taeUujZ1Jp4KBXafOsH+WVnJ/F1q7ZM6ifKyl89rme889ZikwqDRq0PbhiR+6CGt5uD0zvVI11JYPPPs/OkC2RL00mlQYM+mZt7g31r8Ld5rXKAJ8Nt9sKKLXNawHgNBPrXaG4p692ec3UTzZ2FpiJ9YTvAcApjlAfLorS/IJ6jjOprREy2QSAbz7S36fNTRFK36TaFyba+9l+r4pQ+rOeNwCO05pI+2M1b011BI6YSTcATlRnxNofTxTAmJmsBMCJWppo7VQzWQKAE/X2RGvH1KKyZ9JIALYmWjum2sqeCathEAAiAEQIABEAIgSACAARAkAEgAgBIAJAhAAQASBCAIgAECEARACIEAAiAEQIABEAIgSACAARAkAEgAgBIAJAhAAQASBCAIgAECEARACIABAhAEQAiBAAIgBECAARACIEgAgAEQJABIAIASACQIQAEAEgQgCIABAhAEQAWLcGE61NJiUB8JVEa5NJSQA8GrH2kUQBPJJo3kkC+GjE2vsTBfCxRPNOEsAeeTRC3VGvnaJ2yyMR6o40SiYNA2BPb8eftNkXofQ+r52cfL8filD6/kbJpNEuw2yQ+wus1+81U9b6CJlsbJQPZwAORaw/XOUR/2dt1hY0FFuNtV4z2j7Hrq39fzFCJn+p4j1R+TAAT0Zs4ES1cxiF84A26woIfL3XqnZuFDOPk7XM6fxzrC+iN60yk9h5nDAAj0Vs4FgtR5BCuk+b1fJrNQ4xdpR/v4b32r6+FDGPl2rtUfzzrK1xOK41k6HYfBiAT0RswGoP1hj4g9p8UN6Ts9cY8dcu03t31bi/tq+/jZjH4VDHHQj/XMuqzGRvHZkMxuajxXfwq3JThMsfVvuNOgK3HmNNd1dfu7bdcqd8sXy+v+R4yC7W2vWy3T5fqkcDsoH/lYh5DNR5ZjyWyYXa3iKvlC86LZMXQnadb08Nc+DxeiM2HwbgM/IB+eqCGzjgteue1CtEGwbucceUDTm/lw/JKwqu/Rv5qaIm9Q7W3e6YJ01R+bAh+HU/LR8osPiA13xdQY2GROT7avOluwo++xvymv0J5hGVj8q4o35zgQ1s9ppDIT3ZvOdJeWuBNa3W70Kaq3Ki8lFxyk/JP5J/WMDljx97rVMpHe2T9IJ2xrijgJI/81r9CecRjY+m0dGsnia1zdoskD/vc625NUxYN3kDr6n4cEhYnsdC+Xb5Drm1hp7Uer575ZMlyaNwPv4PoDdiQ/I8+TL5W/Incpz9WIFH5O/ITzvZI6EE8jzmyx+Rvy1/LGceBz2Pw97zlSmPQvmYAKA3YgVbPPgPyDfLV8qL5bf6y/4dsouqh/yyxbM+bA2lOMzMEHqT937zPXi7QL5cvkA+z1/2H/nlkF1D3OtBWx6DJc2jMD7eBOBpDVm32+a2v8cWL4z4KfqAe7hsQU8TfJsD2XJaHkM+7A6U8UCMxceUACI0G/qfAAMA57AP1nq5sy8AAAAASUVORK5CYII=';

  /* 状态灯行前的音箱图标：Lucide Icons 的 speaker（MIT 开源），
     与设置页「设备」项 SlIcon name="speaker" 同款字形。
     用 currentColor 填充，颜色随主题跟随 --md-on-surface，与菜单下方四个图标一致。
     菜单按钮（三点那个）仍用 CONN_PNG，不受影响。 */
  var SPEAKER_PATHS = '<rect width="16" height="20" x="4" y="2" rx="2"/><path d="M12 6h.01"/><circle cx="12" cy="14" r="4"/><path d="M12 14h.01"/>';

  /* ------------------------------------------------------------------ 样式 */
  var CSS = [
    ':root { --pt-red:#d92d20; --pt-blue:#2563eb; --pt-green:#12805c;',
    '  --pt-idle:#8a8f98; --pt-bar-bg:#f8f8fc; --pt-fold-bg:#f2f2f2; }',
    ':root[data-theme="dark"] { --pt-red:#ff9d95; --pt-blue:#8ab4f8;',
    '  --pt-green:#7ee2b8; --pt-idle:#9aa0a6; --pt-bar-bg:var(--md-surface);',
    '  --pt-fold-bg:#26262b; }',

    /* 底部横条 = 展开页 ambient 在「屏幕最底部同高」的一段切片。
       关键：渐变层的 background-size 固定为整个视口高、position 贴底，
       这样 66px 的横条显示的就是全屏渐变最底部那一段，而不是把整幅渐变
       压缩到横条里（位置不同 → 颜色不同）。再叠一层 tint 对应展开页的
       .fullscreen-ambient-tint（底部是 surface 冲淡）；tint 用固定 rgba
       而非 color-mix，兼容手机内置 WebView 老内核。 */
    ':root { --pt-bar-tint:rgba(250,249,254,.44); }',
    ':root[data-theme="dark"] { --pt-bar-tint:rgba(17,17,22,.44); }',
    '.player-bar-shell {',
    '  --md-on-surface:var(--player-palette-on-image);',
    '  --md-on-surface-variant:var(--player-palette-on-image-muted);',
    '  --md-outline:var(--player-palette-on-image-muted);',
    '  --md-outline-variant:var(--player-palette-on-image-faint);',
    '  color:var(--player-palette-on-image);',
    '  background-image:',
    '    linear-gradient(var(--pt-bar-tint), var(--pt-bar-tint)),',
    '    radial-gradient(circle at 14% 10%, var(--player-palette-vibrant, rgb(230,227,247)) 0%, transparent 52%),',
    '    radial-gradient(circle at 88% 24%, var(--player-palette-dominant, rgb(230,227,247)) 0%, transparent 58%),',
    '    linear-gradient(155deg, var(--player-palette-dominant, rgb(230,227,247)),',
    '      var(--player-palette-dark, rgb(230,227,247))) !important;',
    '  background-size:100% 100%, 100vw 100vh, 100vw 100vh, 100vw 100vh !important;',
    '  background-position:center bottom !important;',
    '  background-repeat:no-repeat !important;',
    '  transition:background .8s ease; }',
    'html[data-navigation-style="capsule"] .player-bar-shell::before {',
    '  background-image:',
    '    linear-gradient(var(--pt-bar-tint), var(--pt-bar-tint)),',
    '    radial-gradient(circle at 14% 10%, var(--player-palette-vibrant, rgb(230,227,247)) 0%, transparent 52%),',
    '    radial-gradient(circle at 88% 24%, var(--player-palette-dominant, rgb(230,227,247)) 0%, transparent 58%),',
    '    linear-gradient(155deg, var(--player-palette-dominant, rgb(230,227,247)),',
    '      var(--player-palette-dark, rgb(230,227,247))) !important;',
    '  background-size:100% 100%, 100vw 100vh, 100vw 100vh, 100vw 100vh !important;',
    '  background-position:center bottom !important;',
    '  background-repeat:no-repeat !important; }',

    /* 播放进度条：填充 60%；紫色小圆点与灰色轨道 50% 透明度 */
    '.player-bar-progress-fill, .player-seek-active, .player-mini-progress-active {',
    '  opacity:.6 !important; }',
    '.player-bar-progress-thumb, .player-seek-thumb {',
    '  opacity:.5 !important; }',
    '.player-bar-progress-track, .player-seek-track, .player-mini-progress {',
    '  background-color:rgba(228,225,237,.5) !important; }',
    ':root[data-theme="dark"] .player-bar-progress-track,',
    ':root[data-theme="dark"] .player-seek-track,',
    ':root[data-theme="dark"] .player-mini-progress {',
    '  background-color:rgba(51,49,60,.5) !important; }',

    /* 标题文字全部隐去，只留连接图标 + 三个圆点 */
    '.miot-main-appbar .miot-appbar-title { font-size:0 !important; }',
    '.miot-main-appbar .miot-appbar-subtitle { display:none !important; }',
    '.pt-status { display:inline-flex; align-items:center; gap:9px;',
    '  vertical-align:middle; font-size:0; line-height:1; }',
    '.pt-conn { display:inline-flex; align-items:center; justify-content:center;',
    '  width:20px; height:20px; flex:none; cursor:default;',
    '  color:var(--md-on-surface); }',
    '.pt-conn img { width:20px; height:20px; display:block; object-fit:contain;',
    '  pointer-events:none; }',
    '.pt-conn svg { width:20px; height:20px; display:block; pointer-events:none;',
    '  fill:none; }',
    /* 定制图标的图形重心偏下（两根短竖条中心约在 70% 高度），圆点随之下移 */
    '.pt-dot-sm { position:relative; top:4px;',
    '  width:7px; height:7px; border-radius:50%; flex:none;',
    '  background:currentColor; color:var(--pt-idle); cursor:default;',
    '  box-shadow:0 0 0 3px color-mix(in srgb, currentColor 18%, transparent); }',
    '.pt-dot-sm.red { color:var(--pt-red); }',
    '.pt-dot-sm.blue { color:var(--pt-blue); }',
    '.pt-dot-sm.green { color:var(--pt-green); }',

    /* 主题按钮沿用面板原生 sl-button-icon 外观，order 排到「选择设备」前 */
    '.miot-main-appbar .appbar-actions { width:auto !important; }',
    '.pt-theme-inline { order:-1; }',
    '.pt-theme-inline .sl-button-content { display:inline-flex;',
    '  align-items:center; justify-content:center; }',
    '.pt-theme-inline svg { width:20px; height:20px; display:block; }',

    /* 主题切换的轻提示（不是工具条控件） */
    '.pt-toast { position:fixed; left:50%; top:20px; transform:translate(-50%,-12px);',
    '  z-index:300; max-width:min(92vw,620px); padding:11px 15px;',
    '  border-radius:14px; border:1px solid var(--md-outline-variant);',
    '  background:var(--md-surface-container-low, var(--md-surface));',
    '  color:var(--md-on-surface); box-shadow:0 8px 22px #0003;',
    '  font-size:13px; line-height:1.55; opacity:0; pointer-events:none;',
    '  transition:opacity .2s ease, transform .2s ease; }',
    '.pt-toast.show { opacity:1; transform:translate(-50%,0); pointer-events:auto; }',
    '@media (prefers-reduced-motion:reduce) { .pt-toast { transition:none; } }',

    /* AI 对话播报「未确认」是终态残留，不再常驻顶部 */
    '.chat-activity.pt-stale { display:none !important; }',

    /* 桌面：40px 圆形「定位当前播放」+ 240px 搜索框（原 120px 加倍），剩余宽度全给歌单框 */
    '@media (min-width:720px) {',
    '  .miot-page > .player-toolbar { flex-wrap:nowrap; row-gap:0;',
    '    min-height:40px !important; position:relative !important;',
    /* 工具栏提升层叠级别：菜单 #pt-more-menu（z-index:220）被 isolation 困在
       工具栏内部，工具栏自身若 z-index:auto，DOM 靠后的歌曲列表行会盖住菜单，
       导致菜单点不到。给工具栏明确 z-index，让整个工具栏连同菜单盖在列表之上。 */
    '    isolation:isolate !important; background:transparent !important;',
    '    z-index:150 !important; }',
    /* 背景单独铺满视口：按钮留在工具行原位不动，只有 ::before 横向撑到窗口两侧，
       上贴窗口顶（抵消 .miot-page 的 10px+safe-top），下贴下一行上沿（16px margin）。 */
    '  .miot-page > .player-toolbar::before { content:""; position:absolute;',
    '    z-index:-1; pointer-events:none;',
    '    top:calc(-10px - var(--sl-safe-top, 0px)) !important; bottom:-16px !important;',
    '    left:50% !important; transform:translateX(-50%) !important; width:100vw !important;',
    '    background:var(--md-secondary-container); }',
    '  .miot-page > .player-toolbar > .toolbar-field {',
    '    flex:1 1 0 !important; min-width:170px; }',
    '  .miot-page > .player-toolbar > .toolbar-field .sl-select-trigger {',
    '    height:40px !important; min-height:40px !important; max-height:40px !important; }',
    '  .miot-page > .player-toolbar > .sl-button {',
    '    flex:0 0 40px !important; width:40px !important;',
    '    min-width:40px !important; max-width:40px !important;',
    '    height:40px !important; min-height:40px !important;',
    '    padding:0 !important; margin:0 !important;',
    '    border-radius:50% !important; overflow:hidden; }',
    '  .miot-page > .player-toolbar > .sl-button .sl-button-label { display:none !important; }',
    '  .miot-page > .player-toolbar > .sl-button .sl-icon { font-size:20px !important; }',
    '  .miot-page > .player-toolbar > .search-bar {',
    '    flex:0 0 240px !important; width:240px !important;',
    '    min-width:0 !important; max-width:240px !important;',
    '    margin-bottom:0 !important; height:40px;',
    '    padding:0 8px !important; gap:4px !important; }',
    '  .miot-page > .player-toolbar > .search-bar .sl-button-icon {',
    '    width:27px !important; height:27px !important; min-height:27px !important; }',
    /* 让输入文字真正可见：原来是 120px 宽，被图标和两个按钮挤到几乎 0 宽 */
    '  .miot-page > .player-toolbar > .search-bar input {',
    '    flex:1 1 auto !important; min-width:0 !important;',
    '    color:var(--md-on-surface) !important; font-size:14px !important;',
    '    text-overflow:clip !important; }',
    '}',
    /* 占位文字去掉（Vue 重渲染会把 placeholder 加回来，CSS 与 JS 双保险） */
    '.miot-page .search-bar input::placeholder { color:transparent !important; }',

    /* 收缩播放器：已播时长在进度条前端、总时长在末端；其余图标垂直居中 */
    '@media (min-width:600px) {',
    '  .player-bar-standard-desk > .player-bar-progress {',
    '    padding-left:56px; padding-right:56px; box-sizing:border-box; }',
    '  .player-bar-standard-desk .player-bar-time {',
    '    position:absolute !important; top:0; left:16px; right:16px;',
    '    height:16px; line-height:16px; display:flex !important;',
    '    align-items:center; justify-content:space-between; gap:0;',
    '    z-index:2; pointer-events:none; background:transparent !important;',
    '    white-space:nowrap; font-size:12px; }',
    '  .player-bar-standard-desk .player-bar-time .player-bar-time-sep {',
    '    display:none !important; }',
    '  .player-bar-standard-desk .player-bar-center {',
    '    flex-direction:row !important; align-items:center !important;',
    '    justify-content:center !important; }',
    '  .player-bar-standard-desk .player-bar-left,',
    '  .player-bar-standard-desk .player-bar-tools,',
    '  .player-bar-standard-desk .player-bar-center-controls { align-items:center !important; }',
    '}',

    /* 电脑端隐藏底部播放横条的歌词图标按钮（手机端保留）。该按钮点击进全屏
       播放器看歌词；桌面档只需去掉横条上的这个图标入口，不影响其它功能。 */
    '@media (min-width:720px) {',
    '  .player-lyrics-button { display:none !important; }',
    '}',

    /* 手机端主播放键：底板正圆（桌面档本来就是 50%，不受影响） */
    '.fullscreen-controls-mobile .control-primary.sl-button {',
    '  border-radius:50% !important; }',

    /* ===== 手机/窄屏：工具行三控件一行，两个圆形按钮 ===== */
    '@media (max-width:719px) {',
    '  .miot-page > .player-toolbar { display:flex !important; align-items:center;',
    '    position:relative; isolation:isolate !important; gap:8px !important;',
    '    min-height:0 !important; margin-bottom:8px !important; padding:0 !important;',
    '    border:0 !important; background:transparent !important; }',
    /* 手机端菜单/歌单下拉展开时临时提升工具栏层叠级别：菜单 220、歌单下拉 300
       都被 isolation 困在工具栏内部，平时工具栏 z-index:auto 会被列表行盖住。
       · pt-menu-open  由菜单开关 JS 维护
       · pt-select-open 由 mount 检测 .toolbar-field 下拉面板维护 */
    '  .miot-page > .player-toolbar.pt-menu-open,',
    '  .miot-page > .player-toolbar.pt-select-open { z-index:150 !important; }',
    /* 搜索二级页不能用「提升整个工具栏」：那会让工具栏容器盖在挂 body 的取消按钮
       (z-index:141) 之上，导致取消点不到。改为取消工具栏的 isolation，让搜索框
       自身的 z-index:141 直接在 body 层生效、浮过遮罩(130)；工具栏其余控件
       (z-index:auto) 与背景伪元素(z-index:-1) 则被遮罩自然盖住，正好只露搜索框。 */
    '  body.pt-search-mode .miot-page > .player-toolbar { isolation:auto !important; }',
    /* 搜索二级页顶部淡紫背景条：全屏遮罩(z-index:130)会把工具栏背景伪元素
       (z-index:-1)整个盖住，导致点击搜索后工具栏背景色消失。单独把背景伪元素
       提到遮罩之上(131)、结果面板(135)/搜索框(141)/取消按钮(141)之下，
       背景色与点击前完全一致；不提升工具栏容器本身，避免盖住挂 body 的
       取消按钮导致点不到。 */
    '  body.pt-search-mode .miot-page > .player-toolbar::before { z-index:131 !important; }',
    /* 背景独立铺满视口，工具行按钮保持原位；上贴窗口顶，下贴下一行上沿（8px margin）。 */
    '  .miot-page > .player-toolbar::before { content:""; position:absolute;',
    '    z-index:-1; pointer-events:none;',
    '    top:calc(-10px - var(--sl-safe-top, 0px)) !important; bottom:-8px !important;',
    '    left:50% !important; transform:translateX(-50%) !important; width:100vw !important;',
    '    background:var(--md-secondary-container); }',
    /* 工具栏下缘发丝线：与歌曲列表行分割线同款（outline-variant 半透明 + scaleY(.5)），
       同样铺满视口；bottom:-8px 贴在淡紫背景底边上（补偿工具栏 margin-bottom）。 */
    '  .miot-page > .player-toolbar::after { content:""; position:absolute;',
    '    z-index:1; pointer-events:none;',
    '    bottom:-8px !important;',
    '    left:50% !important; transform:translateX(-50%) scaleY(.5) !important;',
    '    transform-origin:bottom; width:100vw !important; height:1px;',
    '    background:var(--md-outline-variant); opacity:.5; }',
    '  .miot-page > .player-toolbar > .toolbar-field {',
    '    flex:1 1 auto !important; width:auto !important; min-width:0 !important; }',
    /* 三个控件同高：歌单框与两个 40px 圆形按钮完全一致；
       展开搜索框用 inset:0 铺满工具行，高度自动跟着变成 40px */
    '  .miot-page > .player-toolbar > .toolbar-field .sl-select-trigger {',
    '    height:40px !important; min-height:40px !important; max-height:40px !important;',
    '    border-radius:999px !important; }',
    /* 定位当前播放 → 只留图标的圆形按钮 */
    '  .miot-page > .player-toolbar > .sl-button {',
    '    flex:0 0 40px !important; width:40px !important;',
    '    min-width:40px !important; max-width:40px !important;',
    '    height:40px !important; min-height:40px !important;',
    '    padding:0 !important; margin:0 !important;',
    '    border-radius:50% !important; overflow:hidden; }',
    '  .miot-page > .player-toolbar > .sl-button .sl-button-label { display:none !important; }',
    '  .miot-page > .player-toolbar > .sl-button .sl-icon { font-size:20px !important; }',
    /* 搜索 → 40px 圆形按钮，默认折叠为放大镜 */
    '  .miot-page > .player-toolbar > .search-bar {',
    '    flex:0 0 40px !important; width:40px !important; height:40px !important;',
    '    min-width:0 !important; margin:0 !important; padding:0 !important;',
    '    border-radius:50% !important; justify-content:center;',
    '    overflow:hidden; cursor:pointer; }',
    '  .miot-page > .player-toolbar > .search-bar > :not(:first-child) {',
    '    display:none !important; }',
    '  .miot-page > .player-toolbar > .search-bar > :first-child {',
    '    font-size:20px !important; flex:none; }',
    /* iOS 在 input 字号 <16px 时聚焦会自动放大页面，锁死 16px */
    '  .miot-page .search-bar input { font-size:16px !important; }',
    /* 二级页：搜索框保持胶囊形状 fixed 在左上，取消按钮独立 fixed 到右侧，
       结果面板铺满其下方；三者用同一组关键帧从左滑入（像页面 push 进来的动效）。 */
    '  body.pt-search-mode { overflow:hidden !important; }',
    '  .miot-page > .player-toolbar > .search-bar.pt-open {',
    '    position:fixed !important;',
    '    top:calc(10px + var(--sl-safe-top, 0px)) !important; left:12px !important;',
    /* 宽度在「左右 12px 边距 + 60px 取消按钮」基础上再减 10px，
       与右侧取消按钮之间留出可见间隙（原本两者边界精确贴合显拥挤）。 */
    '    right:auto !important; width:calc(100% - 24px - 60px - 10px) !important;',
    '    height:41px !important; min-height:41px !important;',
    '    min-width:0 !important; margin:0 !important; padding:0 14px !important;',
    '    border-radius:999px !important; align-items:center;',
    '    justify-content:flex-start; overflow:visible; z-index:141 !important;',
    '    cursor:default; gap:8px;',
    '    background:var(--md-surface-container-lowest, var(--md-surface)) !important;',
    '    border:1px solid var(--md-outline-variant) !important;',
    '    box-shadow:0 2px 10px #0001;',
    /* 搜索框不参与 translateX 滑入：手机 WebView 的输入光标是原生层，
       不跟随 CSS transform，动画结束时光标会“跳”到最终位置。改纯淡入。 */
    '    animation:pt-search-fade-in .28s ease both; }',
    '  .miot-page > .player-toolbar > .search-bar.pt-open > :not(:first-child) {',
    '    display:flex !important; }',
    '  .miot-page > .player-toolbar > .search-bar.pt-open > input {',
    '    display:block !important; flex:1 !important; min-width:0; }',
    /* 取消按钮：胶囊右侧、独立 fixed，带描边，随二级页一起滑入 */
    '  .pt-search-cancel {',
    '    position:fixed !important; display:none !important;',
    '    top:calc(10px + var(--sl-safe-top, 0px)) !important; right:12px !important;',
    '    z-index:141 !important;',
    '    height:41px !important; min-height:41px !important; min-width:60px !important;',
    '    padding:0 12px !important;',
    '    border:1px solid var(--md-outline-variant) !important;',
    '    border-radius:999px !important;',
    '    background:var(--md-surface, #fff) !important;',
    '    color:var(--md-primary, #7c4dff) !important; font-size:14px !important;',
    '    font-weight:700 !important;',
    '    line-height:1 !important; appearance:none !important;',
    '    align-items:center; justify-content:center;',
    '    white-space:nowrap; cursor:pointer; }',
    '  body.pt-search-mode .pt-search-cancel {',
    '    display:inline-flex !important;',
    '    animation:pt-search-slide-in .28s cubic-bezier(.2,.8,.2,1) both; }',
    /* 二级页：结果面板顶栏下方铺满到屏幕底部（覆盖 placePanel 的行内定位） */
    '  body.pt-search-mode .pt-search-panel {',
    '    top:calc(64px + var(--sl-safe-top, 0px)) !important; bottom:0 !important;',
    '    left:0 !important; right:0 !important;',
    '    width:100% !important; height:auto !important; max-height:none !important;',
    '    border:0 !important; border-radius:0 !important; box-shadow:none !important;',
    '    background:var(--md-surface, #fff) !important; z-index:135 !important;',
    '    animation:pt-search-fade-in .3s ease both; }',
    '}',

    /* 方案A（全端，含电脑端）：把第二栏 AppBar 整栏收起，功能并入工具栏菜单。
       宿主应用层是第一栏（飞牛原生，动不了），这里只收我们自己那条 AppBar。
       2026-11-24：电脑端也采用此样式；菜单按钮图标换成状态灯前的紫色 miot 图标。 */
    '.miot-page > .player-toolbar { position:relative !important; }',
    '.miot-main-appbar { display:none !important; }',
    '.miot-page { padding-top:calc(10px + var(--sl-safe-top, 0px)) !important; }',
    '.miot-page > .player-toolbar > #pt-more {',
    '  flex:0 0 40px !important; width:40px !important; height:40px !important;',
    '  min-width:40px !important; max-width:40px !important;',
    '  padding:0 !important; margin:0 !important; border-radius:50% !important;',
    '  border:1px solid var(--md-outline) !important;',
    '  background:var(--md-surface-container-low) !important;',
    '  color:var(--md-on-surface) !important;',
    /* 图标在圆形底内水平+垂直居中 */
    '  display:flex !important; align-items:center !important;',
    '  justify-content:center !important; line-height:1 !important; }',
    '.miot-page > .player-toolbar > #pt-more svg { width:20px; height:20px; display:block; }',
    /* 定位当前播放按钮：与「更多操作」一致的圆形浅底 + 描边，图标保持主题紫 */
    '.miot-page > .player-toolbar > .sl-button {',
    '  border:1px solid var(--md-outline) !important;',
    '  background:var(--md-surface-container-low) !important; }',
    /* 搜索放大镜（.sl-icon 用 currentColor 描边）：桌面/手机端都跟随主题色 */
    '.miot-page > .player-toolbar > .search-bar > .sl-icon:first-child {',
    '  color:var(--md-primary) !important; }',
    /* 紫色 miot 图标（PNG）作为菜单按钮图标，与状态灯前那个一致；缩小 20% */
    '.miot-page > .player-toolbar > #pt-more img { width:17.6px; height:17.6px;',
    '  display:block; object-fit:contain; pointer-events:none; }',
    ':root[data-theme="dark"] .miot-page > .player-toolbar > #pt-more img {',
    '  filter:brightness(1.3); }',
    '#pt-more-menu { position:absolute; top:calc(100% + 6px); right:0;',
    '  z-index:220; min-width:188px; padding:6px;',
    '  border:1px solid var(--md-outline-variant); border-radius:14px;',
    '  background:var(--md-surface-container-lowest, var(--md-surface));',
    '  box-shadow:0 8px 22px #0003; display:none; }',
    '#pt-more-menu.pt-open { display:block; }',
    '#pt-more-menu .pt-menu-status { display:flex; align-items:center;',
    '  padding:6px 12px 10px; margin-bottom:4px;',
    '  border-bottom:1px solid var(--md-outline-variant); }',
    /* 状态灯行与菜单项共用同一套两列基准：图标列 20px、列间距 12px、左右内边距 12px。
       这样紫色连接图标的中心 = 菜单图标中心，三个圆点的左缘 = 菜单文字左缘。 */
    '#pt-more-menu .pt-status { gap:12px; }',
    '#pt-more-menu .pt-conn { width:20px; height:20px; color:var(--md-on-surface); }',
    '#pt-more-menu .pt-conn img, #pt-more-menu .pt-conn svg { width:20px; height:20px; }',
    '#pt-more-menu .pt-dot-sm { top:0; }',
    '#pt-more-menu .pt-menu-item { display:flex; align-items:center; gap:12px;',
    '  width:100%; padding:11px 12px; border:0; border-radius:10px;',
    '  background:transparent; color:var(--md-on-surface);',
    '  font-size:14px; text-align:left; cursor:pointer; }',
    '#pt-more-menu .pt-menu-item:active {',
    '  background:var(--md-surface-container-high, #0001); }',
    '#pt-more-menu .pt-menu-item svg { width:20px; height:20px; flex:none;',
    '  stroke:currentColor; stroke-width:1.9; fill:none;',
    '  stroke-linecap:round; stroke-linejoin:round; }',

    /* ===== 触屏按压反馈：去掉灰色遮罩，改为按下时图标变主题色 ===== */
    '@media (max-width:719px), (hover:none) {',
    /* iOS / WKWebView 点击时默认的半透明蓝灰高亮块 */
    '  button, .sl-button, .icon-button, .btn-icon, .search-bar, [role="button"] {',
    '    -webkit-tap-highlight-color:transparent !important; }',
    /* 触屏点按会残留 sticky :hover，M3 原规则由此留下一层灰色圆底；
       实心/色调按钮本身靠背景色表意，必须排除，否则点完后背景被 !important 清成透明 */
    '  .sl-button:hover:not(:active):not(.pt-pressed):not(:disabled):not(.bar-play-primary):not(.control-primary):not(.sl-button-filled):not(.sl-button-tonal):not(.clear-failures-btn):not(.group-add-btn):not(.pt-locate-active),',
    '  .sl-button-text:hover:not(:active):not(.pt-pressed):not(:disabled),',
    '  .player-bar .sl-button:hover:not(:active):not(.pt-pressed):not(:disabled):not(.bar-play-primary):not(.control-primary):not(.sl-button-filled):not(.sl-button-tonal):not(.clear-failures-btn),',
    '  .icon-button:hover:not(:active):not(.pt-pressed), .btn-icon:hover:not(:active):not(.pt-pressed) {',
    '    background:transparent !important; box-shadow:none !important; }',
    /* 主播放键是紫底白图标，保持底板，按下时改浅紫底 + 紫图标 */
    '  .sl-button.bar-play-primary:hover, .sl-button.control-primary:hover {',
    '    background:var(--md-primary) !important; box-shadow:var(--md-shadow-2) !important; }',
    '  .sl-button.bar-play-primary:active, .sl-button.bar-play-primary.pt-pressed,',
    '  .sl-button.control-primary:active, .sl-button.control-primary.pt-pressed {',
    '    background:var(--md-primary-container) !important; box-shadow:none !important; }',
    '  .sl-button:active .sl-icon, .sl-button.pt-pressed .sl-icon,',
    '  .icon-button:active .sl-icon, .icon-button.pt-pressed .sl-icon,',
    '  .btn-icon:active .sl-icon, .btn-icon.pt-pressed .sl-icon,',
    '  .search-bar:active .sl-icon, .search-bar.pt-pressed .sl-icon {',
    '    color:var(--md-primary) !important; }',
    '  .sl-button .sl-icon, .icon-button .sl-icon, .btn-icon .sl-icon,',
    '  .search-bar .sl-icon { transition:none !important; }',
    /* 设置页操作按钮（新建任务 / 测试 / 测试连通性等 outlined+tonal）按压反馈：
       这类按钮图标本就是主题色，单纯图标变色看不出来；按下时给浅紫底 + 主题色
       文字/边框，松开后 110ms 由 pt-pressed 兜底清除，状态清晰可辨。 */
    '  .settings-content .sl-button-outlined:active:not(:disabled),',
    '  .settings-content .sl-button-outlined.pt-pressed:not(:disabled),',
    '  .settings-content .sl-button-tonal:active:not(:disabled),',
    '  .settings-content .sl-button-tonal.pt-pressed:not(:disabled) {',
    '    background:var(--md-primary-container) !important;',
    '    color:var(--md-primary) !important;',
    '    border-color:var(--md-primary) !important;',
    '    box-shadow:none !important; }',
    '  .settings-content .sl-button-outlined:active:not(:disabled) .sl-icon,',
    '  .settings-content .sl-button-outlined.pt-pressed:not(:disabled) .sl-icon,',
    '  .settings-content .sl-button-tonal:active:not(:disabled) .sl-icon,',
    '  .settings-content .sl-button-tonal.pt-pressed:not(:disabled) .sl-icon {',
    '    color:var(--md-primary) !important; }',
    '}',

    /* ===== 手机档（<600）：避开屏幕圆角 / homebar ===== */
    '@media (max-width:599px) {',
    /* 列表本身保持原样（白底），只有播放条下方那条 homebar 填充区跟随横条专辑色。
       切勿给 .miot-page 整页铺渐变——会把整个歌曲列表都染色。 */ '  .miot-page.miot-page-with-player {',
    '    padding-bottom:20px !important;',
    '    background-image:linear-gradient(to bottom, transparent calc(100% - 20px),',
    '      var(--pt-bar-bg) calc(100% - 20px)) !important; }',
    '  .player-bar-shell {',
    '    bottom:calc(20px + var(--sl-safe-bottom, 0px)) !important; }',
    /* 底部填充层：与横条同款专辑色切片，palette 变量由 PlayerBar 同步到 :root。
       ::after 底边贴视口底、横条底边在其上方 20px+safe，两者 background-position
       统一用 center bottom 各自贴自身盒底，色带衔接处颜色连续。 */
    '  .miot-page.miot-page-with-player::after { content:""; position:fixed;',
    '    left:0; right:0; bottom:0;',
    '    height:calc(20px + var(--sl-safe-bottom, 0px));',
    '    background-image:',
    '      linear-gradient(var(--pt-bar-tint), var(--pt-bar-tint)),',
    '      radial-gradient(circle at 14% 10%, var(--player-palette-vibrant, rgb(230,227,247)) 0%, transparent 52%),',
    '      radial-gradient(circle at 88% 24%, var(--player-palette-dominant, rgb(230,227,247)) 0%, transparent 58%),',
    '      linear-gradient(155deg, var(--player-palette-dominant, rgb(230,227,247)),',
    '        var(--player-palette-dark, rgb(230,227,247))) !important;',
    '    background-size:100% 100%, 100vw 100vh, 100vw 100vh, 100vw 100vh !important;',
    '    background-position:center bottom !important;',
    '    background-repeat:no-repeat !important;',
    '    z-index:85; pointer-events:none; }',
    '  .fullscreen-controls-mobile .control-primary.sl-button {',
    '    width:60px !important; height:60px !important; min-height:60px !important; }',
    '  .fullscreen-controls-mobile .control-primary.sl-button .sl-icon {',
    '    font-size:28px !important; }',
    '  .fullscreen-playback {',
    '    bottom:calc(20px + var(--sl-safe-bottom, 0px)) !important; }',
    '  .fullscreen-layout {',
    '    padding-bottom:calc(248px + var(--sl-safe-bottom, 0px)) !important; }',
    '  .fullscreen-swipe-hint { display:none !important; }',
    '}',
    '@media (max-width:599px) and (max-height:650px) {',
    '  .fullscreen-layout {',
    '    padding-bottom:calc(222px + var(--sl-safe-bottom, 0px)) !important; }',
    '}',

    /* ===== 手机端搜索二级页：全屏遮罩 + 取消按钮 ===== */
    /* 二级页从左侧滑入的关键帧（搜索框胶囊 / 取消按钮 / 结果面板共用） */
    '@keyframes pt-search-slide-in {',
    '  from { transform:translateX(-100%); opacity:.4; }',
    '  to { transform:translateX(0); opacity:1; }',
    '}',
    '@keyframes pt-search-fade-in {',
    '  from { opacity:0; }',
    '  to { opacity:1; }',
    '}',
    /* 遮罩 append 到 body（不在 #app 内），不会触发 MutationObserver→mount 循环 */
    '.pt-search-mask { position:fixed; inset:0; z-index:130; display:none;',
    '  background:var(--md-surface, #fff); }',
    '.pt-search-mask.show { display:block; }',
    /* 取消按钮默认隐藏；仅手机端二级页展开态显示（见下方 media 规则） */
    '.pt-search-cancel { display:none !important; }',

    /* ===== 飞牛音乐搜索结果面板（点击即播） ===== */
    '.pt-search-panel { position:fixed; z-index:120; display:none;',
    '  overflow-y:auto; overscroll-behavior:contain;',
    '  border:1px solid var(--md-outline-variant); border-radius:16px;',
    '  background:var(--md-surface-container-lowest, var(--md-surface));',
    '  color:var(--md-on-surface); box-shadow:0 12px 32px #0003;',
    '  font-size:13px; line-height:1.4; }',
    '.pt-search-panel.show { display:block; }',
    /* 与飞牛音乐 App 搜索页一致的四栏：歌曲 / 专辑 / 歌手 / 歌单。
       底边分割线画在容器上（div，不受 button 样式影响），一条连续不断线；
       选中 tab 用自身 box-shadow 在同一位置覆盖一段主色。
       不用 border-bottom：手机 WebView 宿主对 button 有 border:0 !important 重置；
       也不把线画在每个 tab 上：宿主 button 的圆角/间距会把阴影切成一段段。 */
    '.pt-search-tabs { position:sticky; top:0; z-index:4; display:flex;',
    '  background:var(--md-surface-container-lowest, var(--md-surface));',
    '  box-shadow:inset 0 -2px 0 rgba(90,75,224,.5); }',
    '.pt-search-tab { flex:1 1 0; min-width:0; padding:10px 2px; border:0;',
    '  border-radius:0 !important; margin:0 !important;',
    '  background:transparent; cursor:pointer;',
    '  color:var(--md-on-surface-variant); font-size:13px; white-space:nowrap; }',
    /* 选中态：主色文字 + 加粗 + 覆盖容器底边线的那一段为深色（宽度占满该 tab） */
    '.pt-search-tab.active { color:var(--md-primary); font-weight:600;',
    '  box-shadow:inset 0 -2px 0 var(--md-primary); }',
    '.pt-search-tab em { font-style:normal; font-size:11px; opacity:.65;',
    '  margin-left:3px; font-variant-numeric:tabular-nums; }',
    '.pt-detail-bar { position:sticky; top:0; z-index:4; display:flex;',
    '  align-items:center; gap:8px; padding:9px 14px; cursor:pointer;',
    '  background:var(--md-surface-container-lowest, var(--md-surface));',
    '  color:var(--md-primary); font-size:13px;',
    '  border-bottom:1px solid var(--md-outline-variant); }',
    '.pt-detail-bar:hover { background:var(--md-secondary-container); }',
    '.pt-detail-count { padding:7px 14px; font-size:12px;',
    '  color:var(--md-on-surface-variant);',
    '  border-bottom:1px solid var(--md-outline-variant); }',
    '.pt-cat-row .pt-s-title { font-weight:500; }',
    '.pt-cat-row .pt-s-artist { font-size:12px; }',
    '.pt-cat-next { font-size:20px; line-height:1; opacity:.45; }',
    '.pt-search-head { position:sticky; top:0; z-index:1; padding:10px 14px;',
    '  font-size:12px; color:var(--md-on-surface-variant);',
    '  background:inherit; border-bottom:1px solid var(--md-outline-variant); }',
    /* 加载/空态等纯文字提示不能用 .pt-search-head：桌面端它被改成 7 列 grid 表头，
       纯文本会落进 40px 首列被挤成竖排。这里用独立块级样式。 */
    '.pt-search-loading { padding:14px; text-align:center;',
    '  color:var(--md-on-surface-variant);',
    '  border-bottom:1px solid var(--md-outline-variant); }',
    '.pt-search-row { display:flex; align-items:center; gap:9px;',
    '  padding:9px 14px; cursor:pointer; outline:none;',
    '  border-bottom:1px solid var(--md-outline-variant); }',
    '.pt-search-row:last-child { border-bottom:0; }',
    /* 斑马纹：与播放器列表一致，奇数行浅紫底；hover/焦点高亮覆盖它。 */
    '.pt-search-row.pt-row-odd { background:var(--md-song-row-odd-bg); }',
    '.pt-search-row:hover, .pt-search-row:focus {',
    '  background:var(--md-secondary-container); }',
    '.pt-search-row .pt-s-num { flex:none; min-width:20px; text-align:right;',
    '  font-variant-numeric:tabular-nums; color:var(--md-on-surface-variant); }',
    '.pt-search-row .pt-s-cover { flex:none; width:30px; height:30px;',
    '  border-radius:6px; display:block; object-fit:cover;',
    '  background:var(--md-surface-container-highest); }',
    '.pt-search-row .pt-s-title { flex:1 1 auto; min-width:0;',
    '  overflow:hidden; white-space:nowrap; text-overflow:ellipsis; }',
    '.pt-search-row .pt-s-artist { flex:0 1 34%; min-width:0;',
    '  overflow:hidden; white-space:nowrap; text-overflow:ellipsis;',
    '  color:var(--md-on-surface-variant); }',
    /* 专辑列：手机端不显示（播放器手机端同样隐藏），桌面端 grid 里展开 */
    '.pt-search-row .pt-s-album { display:none; min-width:0;',
    '  overflow:hidden; white-space:nowrap; text-overflow:ellipsis;',
    '  color:var(--md-on-surface-variant); }',
    '.pt-search-row .pt-s-dur { flex:none; font-variant-numeric:tabular-nums;',
    '  color:var(--md-on-surface-variant); }',
    /* 操作列：播放/删除图标，与播放器列表一致平时淡显、hover 该行时完全显现。
       桌面 grid 下占第 7 列，手机 flex 下靠右；图标按钮不撑破行布局。 */
    '.pt-search-row .pt-s-action { flex:none; display:flex; align-items:center;',
    '  justify-content:flex-end; gap:2px; opacity:.12; transition:opacity .15s ease; }',
    '.pt-search-row:hover .pt-s-action, .pt-search-row:focus-within .pt-s-action { opacity:1; }',
    '.pt-s-action-btn { display:inline-flex; align-items:center; justify-content:center;',
    '  width:30px; height:30px; padding:0; border:0; border-radius:50%; cursor:pointer;',
    '  background:transparent; color:inherit; }',
    '.pt-s-action-btn svg { width:18px; height:18px; display:block; }',
    '.pt-s-action-btn:hover { background:var(--md-secondary-container); }',
    '.pt-s-action-btn.pt-s-del { color:var(--md-error); }',
    '.pt-search-online { display:inline-flex; align-items:center; vertical-align:middle;',
    '  margin-right:4px; color:#1d9e75; }',
    '.pt-search-online svg { width:14px; height:14px; display:block; }',
    '.pt-search-empty { padding:20px 14px; text-align:center;',
    '  color:var(--md-on-surface-variant); }',
    '.pt-search-empty a.pt-ext-link { color:var(--md-primary);',
    '  text-decoration:underline; cursor:pointer; }',
    /* 删除确认弹窗：复用宿主 .dialog-* 全局样式，仅抬高层级盖住搜索面板。 */
    '.dialog-overlay.pt-del-dialog { z-index:400 !important; }',
    /* 本地结果默认只显示前 10 条，其余折叠；点展开按钮切 .pt-expanded 显示 */
    '.pt-search-row.pt-local-fold { display:none; }',
    '.pt-search-panel.pt-expanded .pt-local-fold { display:flex; }',
    '.pt-fold-toggle { padding:9px 14px; text-align:center; cursor:pointer;',
    '  color:var(--md-primary); font-size:12px;',
    /* 中性浅灰（与表格分割线区分开）。上边线沿用上一行的 border-bottom，
       这里只补下边线，避免按钮上下各一条变成双线；线色/粗细与其他行一致。 */
    '  background:var(--pt-fold-bg);',
    '  border-bottom:1px solid var(--md-outline-variant); }',
    '.pt-fold-toggle:hover, .pt-fold-toggle:focus { background:var(--md-secondary-container); }',
    '.miot-page.pt-searching .song-list { opacity:.35; pointer-events:none; }',
    /* 电脑端：面板内联到 song-list 容器末尾（普通文档流），本地+在线一起显示。
       搜索时隐藏原生列表（表头+虚拟列表），本地结果只在飞牛面板出现一次，避免重复；
       面板左右去线、上下横边，与页面连成一体。面板高度取 --miot-list-height，
       自身内部滚动、表头 sticky 固定：顶栏和表头不动，只歌曲行滚动，与原生列表一致。 */
    '@media (min-width:720px) {',
    /* 电脑端正文字体与飞牛系统桌面端保持一致（/usr/trim/www 的
       --font-family-regular-zh-cn）。手机端不覆盖，继续用手机系统默认字体。 */
    '  body, button, input, select, textarea {',
    '    font-family: "PingFang SC", "SF Pro Text", "Helvetica Neue", Helvetica, Arial, sans-serif !important; }',
    /* html 滚动条改为不占位：移除 scrollbar-gutter 预留的 10px 槽位。
       该槽位由浏览器绘制、内容无法覆盖，导致工具栏淡紫背景与播放条专辑色
       在视口右侧被截断露出底色。滚动条不占宽度后，通栏背景铺满整个视口。 */
    '  html { scrollbar-gutter:auto; scrollbar-width:none; }',
    '  html::-webkit-scrollbar { display:none; width:0; height:0; }',
    /* 与原生 .sl-list-view 同款滚动容器：固定高度 + 内部滚动。顶栏（工具行）
       和表头都不随内容滚动，只有歌曲列表在面板内滚动。基础样式的
       overflow-y:auto / overscroll-behavior:contain 在桌面端保持生效。
       高度不能用 --miot-list-height：那个变量是给非搜索态算的（当时 AppBar
       和独立搜索栏各占一行），搜索态这两行都被收起，用它会在面板底部留下
       约 100px 空白、并把折叠按钮裁掉一半。改为填满到播放条上沿：
       .miot-page padding-top(10) + 工具行(40+margin16) + 播放条(90) = 156px。 */
    '  .pt-search-panel.show { height:calc(100vh - 156px - var(--sl-safe-bottom, 0px)) !important; }',
    '  .pt-search-panel { position:static !important; z-index:auto !important;',
    '    width:auto !important; max-height:none !important;',
    '    margin:0 !important;',
    '    border:1px solid var(--md-outline-variant) !important;',
    '    border-left:0 !important; border-right:0 !important;',
    /* 面板底边正好落在播放条上沿（100vh-90px），播放条自带 border-top。
       这里再画一条下边框就与播放条顶边线贴成双线/近距线，去掉它让列表内容
       直接接到播放条，分隔统一交给播放条自己的顶边线。box-sizing 为 border-box，
       去掉后高度不变、底部位置不变，仅内容区多 1px。 */
    '    border-bottom:0 !important;',
    '    background:transparent !important;',
    '    border-radius:0 !important; box-shadow:none !important; }',
    /* 桌面端搜索结果表头隐藏：与手机端一致，结果行直接从分类栏下方开始，
       不再占用顶部 sticky 行；数据行自身仍按 7 列 grid 排版，列对齐不受影响。 */
    '  .pt-search-panel .pt-search-head { display:none !important; }',
    '  .pt-search-panel .pt-search-row {',
    '    display:grid; grid-template-columns:40px 40px minmax(0,3fr) minmax(0,2fr) minmax(0,2fr) 60px 88px;',
    '    column-gap:12px; align-items:center; min-height:var(--miot-row-height,56px);',
    '    padding:0 16px; }',
    /* 桌面 grid 特异性(2 class)会盖过基础的 .pt-local-fold{display:none}(2 class)，
       导致本地结果不再折叠。这里用 3 class 重新压住；展开规则同为 3 class 且写在
       其后，展开时恢复 grid。 */
    '  .pt-search-panel .pt-search-row.pt-local-fold { display:none; }',
    /* 展开的折叠行走同一套 grid：覆盖基础 .pt-expanded .pt-local-fold{display:flex}
       的高特异性，否则展开行变回 flex 与上面列错位。 */
    '  .pt-search-panel.pt-expanded .pt-local-fold { display:grid; }',
    '  .pt-search-panel .pt-h-index { width:32px; text-align:center; }',
    '  .pt-search-panel .pt-h-dur { text-align:right; }',
    '  .pt-search-panel .pt-s-num { width:32px; min-width:32px; text-align:center; }',
    '  .pt-search-panel .pt-s-cover { width:40px; height:40px; border-radius:8px; }',
    '  .pt-search-panel .pt-s-title { font-size:15px; color:var(--md-on-surface); }',
    '  .pt-search-panel .pt-s-album { display:block; font-size:13px; }',
    '  .pt-search-panel .pt-s-dur { text-align:right; }',
    '  .pt-search-panel .pt-cat-row .pt-s-dur { grid-column:6; font-size:12px; }',
    '  .pt-search-panel .pt-cat-row .pt-s-action { grid-column:7; }',
    /* 搜索时隐藏播放器原生列表（表头 + 虚拟列表里的本地结果），只留飞牛面板：
       原生列表的本地匹配与面板的本地+在线结果重复。面板挂在 song-list 末尾、
       在 shell 外面，不受此隐藏影响；清空搜索移除 pt-searching 后原生列表恢复。
       面板高度与原生 .sl-list-view 相同（--miot-list-height，已预留播放条空间），
       在面板内部滚动，故不再需要撑高页面。 */
    '  .miot-page.pt-searching .song-list { opacity:1 !important; pointer-events:auto !important; }',
    '  .miot-page.pt-searching .song-list-header,',
    '  .miot-page.pt-searching .miot-scrollbar-shell { display:none !important; }',
    '}',

    /* 手机端全局禁用长按文本选择工具栏（拷贝/全选/查询/翻译）。
       touch-callout 关 iOS 长按气泡，user-select 关文本选取；作用于所有元素
       （含设置页、全屏播放器、动态注入的搜索面板/菜单）。输入框保留 text，
       避免搜索框无法输入/移动光标。 */
    '@media (max-width:719px) {',
    '  * { -webkit-touch-callout: none; -webkit-user-select: none; user-select: none; }',
    '  input, textarea { -webkit-user-select: text; user-select: text; }',
    /* 手机端播放器列表本就隐藏表头，搜索面板同样隐藏列头，结果直接从数据行开始 */
    '  .pt-search-panel .pt-search-head { display:none !important; }',
    /* 手机端搜索行排版参照原生 .song-row（redesign.css @max-width:599px）：
       序号窄列 + 封面 48px 在左、歌名/艺术家上下两行堆叠、时长靠右、操作列绝对定位最右。
       搜索行的 DOM 没有 .song-copy 包裹，故用 grid 把 title/artist 放到同一列的第 1/2 行。 */
    '  .pt-search-panel .pt-search-row { position:relative; display:grid;',
    '    grid-template-columns:26px 48px minmax(0,1fr) auto; grid-template-rows:auto auto;',
    '    column-gap:8px; align-items:center; padding:7px 56px 7px 8px;',
    '    min-height:62px; border-bottom:1px solid var(--md-outline-variant); }',
    '  .pt-search-panel .pt-search-row:last-child { border-bottom:0; }',
    /* 折叠/展开仍要生效：基础 2-class 隐藏规则会被上面的 2-class grid 覆盖，
       这里用 3-class 重新压住；展开规则同为 3-class 且在其后，恢复 grid。 */
    '  .pt-search-panel .pt-search-row.pt-local-fold { display:none; }',
    '  .pt-search-panel.pt-expanded .pt-local-fold { display:grid; }',
    '  .pt-search-panel .pt-s-album { display:none; }',
    /* 手机端序号：窄列跨两行居中，与原生手机列表一致可见。 */
    '  .pt-search-panel .pt-s-num { grid-column:1; grid-row:1 / span 2;',
    '    min-width:0; width:26px; text-align:center; font-size:12px;',
    '    color:var(--md-on-surface-variant); }',
    '  .pt-search-panel .pt-s-cover { grid-column:2; grid-row:1 / span 2;',
    '    width:48px; height:48px; border-radius:8px; }',
    '  .pt-search-panel .pt-s-title { grid-column:3; grid-row:1;',
    '    font-size:15px; color:var(--md-on-surface); }',
    '  .pt-search-panel .pt-s-artist { grid-column:3; grid-row:2; flex:none; font-size:13px; }',
    '  .pt-search-panel .pt-s-dur { grid-column:4; grid-row:1 / span 2; text-align:right; }',
    '  .pt-search-panel .pt-cat-row .pt-s-dur { display:none; }',
    '  .pt-search-panel .pt-s-action { position:absolute; right:8px; top:50%;',
    '    transform:translateY(-50%); opacity:1 !important; }',
    /* 手机端原生列表只留删除图标（.song-action-play{display:none}），搜索端对齐。 */
    '  .pt-search-panel .pt-s-action-btn.pt-s-play { display:none !important; }',
    '  .pt-search-panel .pt-s-action-btn.pt-s-del {',
    '    color:var(--md-on-surface-variant); opacity:.58; }',
    '}',
    /* 全局清除 WebView 原生的点按高亮块：tap-highlight 会画在点击命中的
       最近块级祖先上（如 .player-popup-anchor 这个 div），不在 button 上，
       所以此前只清 button/.sl-button 的规则漏掉了它。通配覆盖所有元素。 */
    '* { -webkit-tap-highlight-color: transparent !important; }',
    '*::before, *::after { -webkit-tap-highlight-color: transparent !important; }',
    /* 点击高亮会画在带 @click.stop 的 .player-popup-anchor（方形 div）上，
       视觉上正好盖住里面的圆形音量按钮，表现为「按钮后有灰色圆角矩形」。
       强制清除容器自身背景/阴影，不影响 fixed 定位的弹窗面板本身。 */
    '.fullscreen-tools > .player-popup-anchor,',
    '.player-bar-tools > .player-popup-anchor {',
    '  background:transparent !important; background-color:transparent !important;',
    '  box-shadow:none !important; -webkit-tap-highlight-color:transparent !important; }',

    /* 音量触发按钮：非 button 的 div、不挂 M3 sl-button 类，任何状态都不留灰底矩形。
       图标色用 currentColor 继承（常态亮色），不再强制压成灰。放最后注入、带 !important。 */
    '  .fullscreen-tools .volume-trigger-nonbutton,',
    '  .fullscreen-tools .volume-trigger-nonbutton:hover,',
    '  .fullscreen-tools .volume-trigger-nonbutton:focus,',
    '  .fullscreen-tools .volume-trigger-nonbutton:focus-visible,',
    '  .fullscreen-tools .volume-trigger-nonbutton:active,',
    '  .fullscreen-tools .volume-trigger-nonbutton.pt-pressed,',
    '  .fullscreen-tools .volume-trigger-nonbutton.pt-volume-active {',
    '    background:transparent !important; background-color:transparent !important;',
    '    box-shadow:none !important; outline:0 !important;',
    '    -webkit-tap-highlight-color:transparent !important; }',
    '  .fullscreen-tools .volume-trigger-nonbutton .sl-icon,',
    '  .fullscreen-tools .volume-trigger-nonbutton:active .sl-icon,',
    '  .fullscreen-tools .volume-trigger-nonbutton.pt-pressed .sl-icon {',
    '    color:var(--md-on-surface-variant) !important; }',

    /* 桌面鼠标悬停：工具栏「定位当前播放」与「更多操作」两个圆形按钮填浅紫底。
       限定 hover:hover，避免触屏点按后 sticky :hover 残留紫底。放在数组末尾
       保证覆盖前面的 tonal/hover 清背景规则。 */
    '@media (hover:hover) {',
    '  .miot-page > .player-toolbar > .sl-button:hover:not(:disabled) {',
    '    background:color-mix(in srgb, var(--md-primary) 20%, var(--md-surface)) !important; }',
    '  .miot-page > .player-toolbar > #pt-more:hover {',
    '    background:color-mix(in srgb, var(--md-primary) 20%, var(--md-surface)) !important; }',
    '}',
    /* 「更多操作」按下/菜单展开期间：圆形底填主题紫、图标变白；菜单关闭即恢复原样。
       pt-menu-open 由菜单开关 JS 同步维护（closeMoreMenu 会移除），无需额外状态类；
       :active 补上鼠标刚按下、菜单尚未切换的瞬间反馈。放在末尾保证覆盖 hover 浅紫规则。 */
    '  .miot-page > .player-toolbar.pt-menu-open > #pt-more,',
    '  .miot-page > .player-toolbar > #pt-more:active {',
    '    background:var(--md-primary) !important;',
    '    border-color:var(--md-primary) !important;',
    '    color:#fff !important; }',
    '  .miot-page > .player-toolbar.pt-menu-open > #pt-more img,',
    '  .miot-page > .player-toolbar > #pt-more:active img {',
    '    filter:brightness(0) invert(1) !important; }',
    /* 定位当前播放按钮按下：圆形底填主题紫、图标转白；放在数组末尾，
       覆盖前面的浅底描边与 hover 浅紫规则。.pt-pressed 为触屏兜底（iOS
       上纯 :active 不可靠，pointerdown/touchstart 会同步加这个类）。 */
    '  .miot-page > .player-toolbar > .sl-button:active:not(:disabled),',
    '  .miot-page > .player-toolbar > .sl-button.pt-pressed {',
    '    background:var(--md-primary) !important;',
    '    border-color:var(--md-primary) !important;',
    '    color:#fff !important; }',
    '  .miot-page > .player-toolbar > .sl-button:active:not(:disabled) .sl-icon,',
    '  .miot-page > .player-toolbar > .sl-button.pt-pressed .sl-icon {',
    '    color:#fff !important; }',
    /* 定位当前播放按钮点击后保持激活（紫底白图标），表示正处于定位视图；
       直到用户做其他操作才移除。放最后覆盖 hover 浅紫与 :active 释放后的恢复。 */
    '  .miot-page > .player-toolbar > .sl-button.pt-locate-active,',
    '  .miot-page > .player-toolbar > .sl-button.pt-locate-active:active {',
    '    background:var(--md-primary) !important;',
    '    border-color:var(--md-primary) !important;',
    '    color:#fff !important; }',
    '  .miot-page > .player-toolbar > .sl-button.pt-locate-active .sl-icon {',
    '    color:#fff !important; }',
  ].join('\n');

  var style = document.createElement('style');
  style.id = 'pt-style';
  style.textContent = CSS;
  (document.head || document.documentElement).appendChild(style);

  /* ------------------------------------------- 显示比例固定 100%（清掉旧偏好） */
  try { localStorage.removeItem(ZOOM_KEY); } catch (e) { /* ignore */ }
  try {
    var root = document.documentElement;
    if ('zoom' in root.style) root.style.zoom = '100%';
  } catch (e) { /* ignore */ }
  var zoomFactor = 1;

  /* 锁死页面缩放：iOS 在输入框字号 <16px 时聚焦会自动放大页面，
     CSS 已把搜索输入固定为 16px；这里再收紧 viewport 并禁用双指缩放手势。 */
  (function () {
    // 只在手机 / 窄屏上收紧：桌面浏览器保留用户自发的缩放能力
    if (window.innerWidth > 719
        && !/Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent)) return;
    var meta = document.querySelector('meta[name="viewport"]');
    if (!meta) {
      meta = document.createElement('meta');
      meta.setAttribute('name', 'viewport');
      (document.head || document.documentElement).appendChild(meta);
    }
    meta.setAttribute('content',
      'width=device-width, initial-scale=1.0, minimum-scale=1.0, maximum-scale=1.0, '
      + 'user-scalable=no, viewport-fit=cover');
    document.addEventListener('gesturestart', function (e) { e.preventDefault(); },
      { passive: false });
  })();

  /* ------------------------------------------------------------------ 图标 */
  var ICON_SUN = '<circle cx="12" cy="12" r="4"/><path d="M12 2v2"/><path d="M12 20v2"/><path d="m4.93 4.93 1.41 1.41"/><path d="m17.66 17.66 1.41 1.41"/><path d="M2 12h2"/><path d="M20 12h2"/><path d="m6.34 17.66-1.41 1.41"/><path d="m19.07 4.93-1.41 1.41"/>';
  var ICON_MOON = '<path d="M20.985 12.486a9 9 0 1 1-9.473-9.472c.405-.022.617.46.402.803a6 6 0 0 0 8.268 8.268c.344-.215.825-.004.803.401"/>';
  /* 「跟随系统」模式：Lucide sun-moon（太阳与月亮同现），区别于固定亮/暗。 */
  var ICON_AUTO = '<circle cx="12" cy="12" r="10"/><path d="M12 18a6 6 0 0 0 0-12v12z"/>';
  /* 搜索结果操作列图标（Lucide Icons，与播放器歌曲列表同款）：
     play_arrow 用实心填充（与 SlIcon SOLID_KEYS 一致），delete 用描边。 */
  var ICON_PLAY = '<path d="M5 5a2 2 0 0 1 3.008-1.728l11.997 6.998a2 2 0 0 1 .003 3.458l-12 7A2 2 0 0 1 5 19z"/>';
  var ICON_DELETE = '<path d="M10 11v6"/><path d="M14 11v6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"/><path d="M3 6h18"/><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>';
  /* 在线音源标记（地球，描边）：网络来源语义，绿色 14px 小图标跟在歌名后。 */
  var ICON_ONLINE = '<circle cx="12" cy="12" r="10"/>'
    + '<path d="M12 2a14.5 14.5 0 0 0 0 20 14.5 14.5 0 0 0 0-20"/>'
    + '<path d="M2 12h20"/>';

  function svgEl(paths, id) {
    var wrap = document.createElement('span');
    wrap.innerHTML = '<svg id="' + id + '" viewBox="0 0 24 24" fill="none" '
      + 'stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + paths + '</svg>';
    return wrap.firstChild;
  }

  /* ------------------------------------------------------------ 自建元素 */
  var statusEl = document.createElement('span');
  statusEl.className = 'pt-status';
  statusEl.id = 'pt-status';
  var connEl = document.createElement('span');
  connEl.className = 'pt-conn';
  connEl.id = 'pt-conn';
  // 音箱图标：与设置页「设备」项同款，Lucide 内联 SVG 描边（stroke=currentColor），
  // 颜色随主题跟随 --md-on-surface，和菜单下方四个图标一致。不设 title，不吃指针事件。
  var connSvgWrap = document.createElement('span');
  connSvgWrap.setAttribute('aria-hidden', 'true');
  connSvgWrap.innerHTML = '<svg viewBox="0 0 24 24" fill="none" '
    + 'stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + SPEAKER_PATHS + '</svg>';
  connEl.appendChild(connSvgWrap.firstChild);
  statusEl.appendChild(connEl);
  function newDot(id, tip) {
    var d = document.createElement('span');
    d.className = 'pt-dot-sm';
    d.id = id;
    d.title = tip;
    statusEl.appendChild(d);
    return d;
  }
  var speakerDot = newDot('pt-speaker-dot', '智能音箱·状态检查中…');
  var controlDot = newDot('pt-control-dot', '控制层·状态检查中…');
  var libDot = newDot('pt-lib-dot', '曲库·状态检查中…');

  var themeEl = document.createElement('button');
  themeEl.type = 'button';
  themeEl.id = 'pt-theme';
  themeEl.className = 'sl-button sl-button-icon pt-theme-inline';
  themeEl.setAttribute('aria-label', '切换主题');
  themeEl.title = '切换主题（Alt+T）';
  var content = document.createElement('span');
  content.className = 'sl-button-content';
  content.appendChild(svgEl(ICON_SUN, 'pt-theme-icon'));
  themeEl.appendChild(content);

  var toastEl = document.createElement('div');
  toastEl.className = 'pt-toast';
  toastEl.setAttribute('role', 'status');
  (document.body || document.documentElement).appendChild(toastEl);

  function toast(msg) {
    toastEl.textContent = msg;
    requestAnimationFrame(function () { toastEl.classList.add('show'); });
    clearTimeout(toast.timer);
    toast.timer = setTimeout(function () { toastEl.classList.remove('show'); }, 3200);
  }
  toastEl.addEventListener('click', function () { toastEl.classList.remove('show'); });

  /* ------------------------------------------ 手机端工具行 ⋮ 菜单（方案A）
     把原第二栏 AppBar 的设备/刷新/设置/主题四项收进一个圆形 ⋮ 按钮。
     菜单项点击时直接 .click() 原 AppBar 里的 Vue 按钮，复用其事件处理；
     主题项直接触发 themeEl。状态灯 statusEl 也会在 mount() 里移到菜单顶部。 */
  var ICON_MORE = '<circle cx="12" cy="12" r="1"/><circle cx="12" cy="5" r="1"/><circle cx="12" cy="19" r="1"/>';
  var ICON_DEVICE = '<path d="M5.5 20H8"/><path d="M17 9h.01"/><rect width="10" height="16" x="12" y="4" rx="2"/><path d="M8 6H4a2 2 0 0 0-2 2v6a2 2 0 0 0 2 2h4"/><circle cx="17" cy="15" r="1"/>';
  var ICON_REFRESH = '<path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/><path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16"/><path d="M8 16H3v5"/>';
  var ICON_SETTINGS = '<path d="M9.671 4.136a2.34 2.34 0 0 1 4.659 0 2.34 2.34 0 0 0 3.319 1.915 2.34 2.34 0 0 1 2.33 4.033 2.34 2.34 0 0 0 0 3.831 2.34 2.34 0 0 1-2.33 4.033 2.34 2.34 0 0 0-3.319 1.915 2.34 2.34 0 0 1-4.659 0 2.34 2.34 0 0 0-3.32-1.915 2.34 2.34 0 0 1-2.33-4.033 2.34 2.34 0 0 0 0-3.831A2.34 2.34 0 0 1 6.35 6.051a2.34 2.34 0 0 0 3.319-1.915"/><circle cx="12" cy="12" r="3"/>';

  var moreBtn = document.createElement('button');
  moreBtn.type = 'button';
  moreBtn.id = 'pt-more';
  moreBtn.className = 'pt-more-btn';
  moreBtn.setAttribute('aria-label', '更多操作');
  moreBtn.setAttribute('aria-expanded', 'false');
  moreBtn.title = '更多操作';
  // 图标换成状态灯前那个紫色 miot 图标（与连接图标同源），不再用三个点
  var moreImg = document.createElement('img');
  moreImg.src = CONN_PNG;
  moreImg.alt = '';
  moreImg.setAttribute('aria-hidden', 'true');
  moreBtn.appendChild(moreImg);

  var moreMenu = document.createElement('div');
  moreMenu.id = 'pt-more-menu';
  moreMenu.className = 'pt-more-menu';
  moreMenu.setAttribute('role', 'menu');
  var menuStatus = document.createElement('div');
  menuStatus.className = 'pt-menu-status';
  moreMenu.appendChild(menuStatus);
  function addMenuItem(act, iconPaths, label) {
    var b = document.createElement('button');
    b.type = 'button';
    b.className = 'pt-menu-item';
    b.setAttribute('role', 'menuitem');
    b.setAttribute('data-act', act);
    b.appendChild(svgEl(iconPaths, 'pt-menuitem-icon-' + act));
    var t = document.createElement('span');
    t.textContent = label;
    b.appendChild(t);
    moreMenu.appendChild(b);
  }
  addMenuItem('theme', ICON_SUN, '切换主题');
  addMenuItem('device', ICON_DEVICE, '选择设备');
  addMenuItem('refresh', ICON_REFRESH, '刷新');
  addMenuItem('settings', ICON_SETTINGS, '设置');

  function setToolbarMenuOpen(open) {
    var tb = moreBtn.closest ? moreBtn.closest('.player-toolbar') : null;
    if (tb) tb.classList.toggle('pt-menu-open', open);
  }
  function closeMoreMenu() {
    moreMenu.classList.remove('pt-open');
    setToolbarMenuOpen(false);
    moreBtn.setAttribute('aria-expanded', 'false');
  }
  moreBtn.addEventListener('click', function (e) {
    e.stopPropagation();
    var open = !moreMenu.classList.contains('pt-open');
    moreMenu.classList.toggle('pt-open', open);
    setToolbarMenuOpen(open);
    moreBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
  });
  moreMenu.addEventListener('click', function (e) {
    var item = e.target.closest ? e.target.closest('.pt-menu-item') : null;
    if (!item) return;
    e.stopPropagation();
    var act = item.getAttribute('data-act');
    if (act === 'theme') {
      themeEl.click();
    } else {
      var titleMap = { device: '选择设备', refresh: '刷新', settings: '设置' };
      var btn = document.querySelector('.miot-main-appbar .appbar-actions [title="' + titleMap[act] + '"]');
      if (btn) btn.click();
    }
    closeMoreMenu();
  });
  document.addEventListener('pointerdown', function (e) {
    if (!moreMenu.classList.contains('pt-open')) return;
    if (moreBtn.contains(e.target) || moreMenu.contains(e.target)) return;
    closeMoreMenu();
  }, true);

  /* ================================================ 飞牛音乐搜索（与语音点播同源）
     后端 /compat/library-search?full=1 调的是 music.searchSongs()，也就是上午
     语音点播接入的那条飞牛音乐 /music/api/v1/search/track（ext 在位时合并在线音源）。
     register() 已建立 id -> guid 映射，返回的 play_url 可直接交给 /mina/play-url。
     面板是独立的固定定位浮层，不去改 Vue 的 state.songs，避免被虚拟列表重渲染覆盖。 */
  var panel = document.createElement('div');
  panel.className = 'pt-search-panel';
  panel.id = 'pt-search-panel';
  (document.body || document.documentElement).appendChild(panel);

  var searchSeq = 0;
  var searchTimer = 0;
  var searchResults = [];
  var searchData = null;      // /compat/library-search 的完整四分类数据
  var activeTab = 'song';     // song | album | artist | playlist
  var detailResults = null;   // 非 null 表示正在看专辑/歌手/歌单的曲目列表
  var detailTitle = '';
  var rowHtml; // 由 renderResults 惰性初始化，分类下钻的曲目列表复用同一套行渲染
  var foldScrollTop = 0; // 展开本地歌曲前的滚动位置，收起时恢复，避免视图跳到在线段

  function escapeHtml(v) {
    return String(v == null ? '' : v)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function fmtDur(sec) {
    var n = Math.max(0, Math.floor(Number(sec) || 0));
    return Math.floor(n / 60) + ':' + ('0' + (n % 60)).slice(-2);
  }
  function searchBarEl() {
    return document.querySelector('.miot-page > .player-toolbar > .search-bar');
  }
  function placePanel(bar) {
    // 桌面端：面板内联在本地列表末尾（普通文档流），清掉行内 fixed 定位残留。
    // 手机端：fixed 浮层浮在搜索框下方，底部预留播放条高度。
    if (window.innerWidth >= 720) {
      panel.style.removeProperty('left');
      panel.style.removeProperty('top');
      panel.style.removeProperty('width');
      panel.style.removeProperty('max-height');
      return;
    }
    var r = bar.getBoundingClientRect();
    var w = Math.max(240, window.innerWidth - 24);
    w = Math.min(w, window.innerWidth - 16);
    var left = 12;
    var top = Math.max(8, r.bottom + 6);
    var maxH = Math.max(160, window.innerHeight - top - 96);
    panel.style.left = Math.max(8, left) + 'px';
    panel.style.top = top + 'px';
    panel.style.width = w + 'px';
    panel.style.maxHeight = maxH + 'px';
  }
  function hidePanel() {
    panel.classList.remove('show');
    var p = document.querySelector('.miot-page');
    if (p) p.classList.remove('pt-searching');
  }
  function onSearchInput() {
    var bar = searchBarEl();
    var inp = bar && bar.querySelector('input');
    var q = inp ? String(inp.value || '').trim() : '';
    clearTimeout(searchTimer);
    if (!q || !bar) { searchSeq++; hidePanel(); return; }
    placePanel(bar);
    panel.innerHTML = '<div class="pt-search-loading">正在搜索飞牛音乐…</div>';
    panel.classList.add('show');
    var page = document.querySelector('.miot-page');
    if (page) page.classList.add('pt-searching');
    searchTimer = setTimeout(function () { doSearch(q); }, 280);
  }
  function doSearch(q) {
    var seq = ++searchSeq;
    fetchJson(apiUrl('/compat/library-search?q=' + encodeURIComponent(q) + '&full=1'))
      .then(function (d) {
        if (seq !== searchSeq) return;
        // 统一浮层：桌面端与手机端都在面板里展示本地+在线全部结果，
        // 本地结果超 10 条折叠展开，避免桌面端内联列表被播放条遮挡的问题。
        var rows = (d && d.songs) || [];
        searchData = d || {};
        activeTab = 'song';
        detailResults = null;
        detailTitle = '';
        searchResults = rows;
        renderResults(d);
      })
      .catch(function (e) {
        if (seq !== searchSeq) return;
        panel.innerHTML = '<div class="pt-search-empty">搜索失败：'
          + escapeHtml(String((e && e.message) || e)) + '</div>';
      });
  }
  var TAB_DEFS = [
    ['song', '歌曲', 'songs'],
    ['album', '专辑', 'albums'],
    ['artist', '歌手', 'artists'],
    ['playlist', '歌单', 'playlists'],
  ];
  var CAT_LABEL = { album: '专辑', artist: '歌手', playlist: '歌单' };
  function tabsHtml() {
    var data = searchData || {};
    return '<div class="pt-search-tabs">' + TAB_DEFS.map(function (t) {
      var count = (data[t[2]] || []).length;
      return '<button type="button" class="pt-search-tab'
        + (activeTab === t[0] ? ' active' : '') + '" data-pt-tab="' + t[0] + '">'
        + t[1] + '<em>' + count + '</em></button>';
    }).join('') + '</div>';
  }
  function categoryRowsHtml(type, items) {
    if (!items || !items.length) {
      return '<div class="pt-search-empty">没有匹配的' + (CAT_LABEL[type] || '结果') + '</div>';
    }
    return items.map(function (item, i) {
      var cover = item.cover_id
        ? '<img class="pt-s-cover" src="' + escapeHtml(apiUrl('/compat/cover?coverId='
          + encodeURIComponent(item.cover_id)))
          + '" alt="" loading="lazy" onerror="this.style.display=\'none\'">'
        : '';
      return '<div class="pt-search-row pt-cat-row" data-pt-cat-idx="' + i
        + '" role="button" tabindex="0">'
        + '<span class="pt-s-num">' + (i + 1) + '</span>'
        + cover
        + '<span class="pt-s-title">' + escapeHtml(item.name) + '</span>'
        + '<span class="pt-s-artist">' + escapeHtml(item.subtitle || '') + '</span>'
        + '<span class="pt-s-dur">' + (item.track_count ? item.track_count + ' 首' : '') + '</span>'
        + '<span class="pt-s-action pt-cat-next">›</span>'
        + '</div>';
    }).join('');
  }
  function renderDetail(name, count) {
    panel.classList.remove('pt-expanded');
    var head = '<div class="pt-detail-bar" data-pt-act="back">'
      + '‹ 返回搜索结果 · ' + escapeHtml(name) + '</div>'
      + '<div class="pt-detail-count">共 ' + count + ' 首</div>';
    if (!count) {
      panel.innerHTML = head + '<div class="pt-search-empty">该列表暂无可播放曲目</div>';
      return;
    }
    var html = [head];
    for (var i = 0; i < count; i++) {
      html.push(rowHtml(detailResults[i], i, 'pt-search-row', i + 1, i % 2 === 1));
    }
    panel.innerHTML = html.join('');
  }
  function openCategory(type, idx) {
    var key = type === 'artist' ? 'artists' : type + 's';
    var items = (searchData && searchData[key]) || [];
    var item = items[idx];
    if (!item || !item.guid) return;
    var seq = ++searchSeq;
    panel.innerHTML = '<div class="pt-search-loading">正在加载' + CAT_LABEL[type] + '曲目…</div>';
    fetchJson(apiUrl('/compat/library-search-detail?type=' + encodeURIComponent(type)
      + '&guid=' + encodeURIComponent(item.guid) + '&page=1&size=200'))
      .then(function (d) {
        if (seq !== searchSeq) return;
        detailResults = (d && d.songs) || [];
        detailTitle = item.name;
        searchResults = detailResults;
        renderDetail(item.name, detailResults.length);
      })
      .catch(function (e) {
        if (seq !== searchSeq) return;
        panel.innerHTML = '<div class="pt-search-empty">加载失败：'
          + escapeHtml(String((e && e.message) || e)) + '</div>';
      });
  }
  function renderResults(d) {
    if (detailResults !== null) {
      renderDetail(detailTitle, detailResults.length);
      return;
    }
    var n = searchResults.length;
    panel.classList.remove('pt-expanded');
    if (activeTab !== 'song') {
      var key = activeTab === 'artist' ? 'artists' : activeTab + 's';
      panel.innerHTML = tabsHtml() + categoryRowsHtml(activeTab, (searchData && searchData[key]) || []);
      return;
    }
    var onlineCount = searchResults.filter(function (s) { return !!(s && s.is_online); }).length;
    // 表头与播放器列表同款 7 列（手机端 flex 下这些 span 自然横排，专辑/操作列 CSS 隐藏）。
    var head = '<div class="pt-search-head">'
      + '<span class="pt-h-index">#</span><span></span>'
      + '<span>标题</span><span>艺术家</span>'
      + '<span class="pt-h-album">专辑</span><span class="pt-h-dur">时长</span><span></span>'
      + '</div>';
    var extLink = '<a class="pt-ext-link" href="https://github.com/javycoder/fnos_music_ext" target="_blank" rel="noopener noreferrer">飞牛音乐扩展</a>';
    var emptyText = '没有匹配的在线歌曲，需安装' + extLink + '或更换音源';
    var emptyTip = '<div class="pt-search-empty">' + emptyText + '</div>';
    if (!n) {
      panel.innerHTML = tabsHtml() + head + emptyTip;
      return;
    }
    // 分区渲染：本地结果（前 10 条，其余折叠）→ 展开按钮 → 在线结果 → 安装提示。
    // data-pt-idx 始终用 searchResults 原始下标，保证点击行能取到正确歌曲。
    rowHtml = function (s, idx, cls, num, odd) {
      var cover = s.cover_url || '';
      var coverHtml = cover
        ? '<img class="pt-s-cover" src="' + escapeHtml(apiUrl(cover))
          + '" alt="" loading="lazy" onerror="this.style.display=\'none\'">'
        : '';
      if (odd) cls += ' pt-row-odd';
      // 本地歌曲才给播放/删除图标（有曲库 ID 可删）；在线歌曲留空占位。
      var actionHtml = '';
      if (!s.is_online) {
        actionHtml = '<button type="button" class="pt-s-action-btn pt-s-play"'
          + ' data-pt-act="play" title="播放此曲" aria-label="播放此曲">'
          + '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">' + ICON_PLAY + '</svg></button>'
          + '<button type="button" class="pt-s-action-btn pt-s-del"'
          + ' data-pt-act="del" title="从歌单删除" aria-label="从歌单删除">'
          + '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"'
          + ' stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + ICON_DELETE + '</svg></button>';
      }
      return '<div class="' + cls + '" data-pt-idx="' + idx
        + '" role="button" tabindex="0">'
        + '<span class="pt-s-num">' + num + '</span>'
        + coverHtml
        + '<span class="pt-s-title">'
        + (s.is_online ? '<span class="pt-search-online" title="在线音源">'
          + '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"'
          + ' stroke-linecap="round" stroke-linejoin="round" aria-label="在线音源">'
          + ICON_ONLINE + '</svg></span>' : '')
        + escapeHtml(s.title) + '</span>'
        + '<span class="pt-s-artist">' + escapeHtml(s.artist) + '</span>'
        + '<span class="pt-s-album">' + escapeHtml(s.album || '') + '</span>'
        + '<span class="pt-s-dur">' + fmtDur(s.duration) + '</span>'
        + '<span class="pt-s-action">' + actionHtml + '</span>'
        + '</div>';
    };
    var localHtml = [];
    var onlineHtml = [];
    var localSeen = 0;
    var onlineSeen = 0;
    var foldedLocal = 0;
    var visibleRow = 0; // 全区行序号（本地全部 + 在线），用于斑马纹奇偶；展开后仍连续
    for (var i = 0; i < n; i++) {
      var s = searchResults[i];
      if (s && s.is_online) {
        onlineSeen++;
        visibleRow++;
        onlineHtml.push(rowHtml(s, i, 'pt-search-row', onlineSeen, visibleRow % 2 === 1));
      } else {
        localSeen++;
        visibleRow++;
        var cls = 'pt-search-row';
        if (localSeen > 10) { cls += ' pt-local-fold'; foldedLocal++; }
        localHtml.push(rowHtml(s, i, cls, localSeen, visibleRow % 2 === 1));
      }
    }
    var html = [tabsHtml(), head].concat(localHtml);
    if (foldedLocal > 0) {
      html.push('<div class="pt-fold-toggle" role="button" tabindex="0">'
        + '展开更多本地歌曲（还有 ' + foldedLocal + ' 首）</div>');
    }
    html = html.concat(onlineHtml);
    // 有本地结果但完全没有在线音源时，同样提示安装扩展
    if (onlineCount === 0) html.push(emptyTip);
    panel.innerHTML = html.join('');
  }
  function playSearchSong(s, row) {
    if (!s || !s.play_url || row.getAttribute('data-pt-busy')) return;
    row.setAttribute('data-pt-busy', '1');
    row.style.opacity = '.55';
    fetchJson(apiUrl('/mina/devices'))
      .then(function (d) {
        var t = firstDevice(d && d.data);
        if (!t.device) throw new Error('没有可用的智能音箱');
        var id = t.device.deviceID || t.device.deviceId;
        // 走 /player/play-online：把歌曲加载进播放队列再推流，音箱播放的 URL 不变，
        // 但 /player/status 的 current_song 会同步更新，下方播放器信息跟着变。
        return fetch(apiUrl('/player/play-online'), {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            account_id: t.account,
            device_id: id,
            url: s.play_url,
            title: s.title || '',
            artist: s.artist || '',
            cover_url: s.cover_url || s.cover || '',
            duration: s.duration || 0,
            // 带上搜索结果的真实曲库/在线 id：ext 的 searchSongs() 在 register()
            // 时已建立 id->guid 映射，收藏时 guidOf(id) 才能拿到 online: guid，
            // 走 /favorite-track/create 触发 fnmusic-ext 收藏下载。缺了它后端只能
            // 用 id=0，收藏时 guidOf(0) 落空，搜索点播的歌就加不进收藏。
            song_id: s.id || 0,
          }),
        }).then(function (r) { return r.json(); });
      })
      .then(function (r) {
        row.removeAttribute('data-pt-busy');
        row.style.opacity = '';
        if (!r || r.success === false) throw new Error((r && r.error) || '播放失败');
        toast('已播放：' + s.title + (s.artist ? ' · ' + s.artist : ''));
      })
      .catch(function (e) {
        row.removeAttribute('data-pt-busy');
        row.style.opacity = '';
        toast('播放失败：' + String((e && e.message) || e));
      });
  }
  // 与播放器 ConfirmDialog 完全同款的删除确认弹窗：标题「从歌单删除」、说明、
  // 复选框「同时从曲库中永久删除歌曲文件」（默认不勾）、取消/删除按钮。
  // 复用宿主页面的 .dialog-* / .sl-button-* / .sl-checkbox 类，外观与播放器一致。
  function confirmDeleteDialog(song, onConfirm) {
    var name = song.title || '未知歌曲';
    var overlay = document.createElement('div');
    overlay.className = 'dialog-overlay pt-del-dialog';
    overlay.innerHTML = ''
      + '<div class="dialog" role="dialog" aria-modal="true">'
      + '<h2 class="dialog-title">从歌单删除</h2>'
      + '<div class="dialog-content">确定从当前歌单删除《' + escapeHtml(name) + '》吗？</div>'
      + '<label class="dialog-checkbox">'
      + '<input class="sl-checkbox" type="checkbox" aria-label="同时从曲库中永久删除歌曲文件">'
      + '<span>同时从曲库中永久删除歌曲文件</span>'
      + '</label>'
      + '<div class="dialog-actions">'
      + '<button type="button" class="sl-button sl-button-text" data-act="cancel">取消</button>'
      + '<button type="button" class="sl-button sl-button-filled" data-act="ok">删除</button>'
      + '</div>'
      + '</div>';
    var checkbox = overlay.querySelector('.sl-checkbox');
    function close() {
      if (overlay.parentNode) overlay.parentNode.removeChild(overlay);
      document.removeEventListener('keydown', onKey);
    }
    function onKey(e) { if (e.key === 'Escape') close(); }
    overlay.addEventListener('click', function (e) {
      // 弹窗独立于宿主 Vue 应用，吞噬点击避免冒泡到页面其它全局处理器
      // （否则手机端点取消会连带触发背景的搜索收起/歌单切换）。
      e.stopPropagation();
      if (e.target === overlay) { close(); return; }
      var btn = e.target && e.target.closest ? e.target.closest('button[data-act]') : null;
      if (!btn) return;
      var ok = btn.getAttribute('data-act') === 'ok';
      var checked = !!(checkbox && checkbox.checked);
      close();
      if (ok) onConfirm(checked);
    });
    document.addEventListener('keydown', onKey);
    (document.body || document.documentElement).appendChild(overlay);
    if (checkbox) checkbox.focus();
  }
  // 搜索结果是全库匹配、不属于某个具体歌单。与播放器一致：
  //   不勾选 → 只从当前列表移除（曲库文件保留），toast「已从歌单删除」；
  //   勾选   → 用虚拟全库歌单 id(2000000000) 调 /player/song/remove 且
  //            from_library=true，真正删除曲库文件（不可恢复）。
  function deleteSearchSong(s, btn, fromLibrary) {
    if (!s || s.is_online || !s.id || btn.getAttribute('data-pt-busy')) return;
    var name = s.title || '未知歌曲';
    function removeFromResult() {
      // 从结果集移除并重新渲染，行/序号/折叠数自动更新。
      searchResults = searchResults.filter(function (x) { return x !== s; });
      renderResults(null);
    }
    if (!fromLibrary) {
      toast('已从歌单删除');
      removeFromResult();
      return;
    }
    btn.setAttribute('data-pt-busy', '1');
    btn.style.opacity = '.45';
    fetchJson(apiUrl('/mina/devices'))
      .then(function (d) {
        var t = firstDevice(d && d.data);
        return fetch(apiUrl('/player/song/remove'), {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            playlist_id: 2000000000,
            song_id: Number(s.id),
            from_library: true,
            account_id: t.account,
            device_id: t.device ? (t.device.deviceID || t.device.deviceId) : '',
          }),
        }).then(function (r) { return r.json(); });
      })
      .then(function (r) {
        btn.removeAttribute('data-pt-busy');
        btn.style.opacity = '';
        if (!r || r.success === false) throw new Error((r && r.error) || '删除失败');
        toast('已从歌单和曲库删除');
        removeFromResult();
      })
      .catch(function (e) {
        btn.removeAttribute('data-pt-busy');
        btn.style.opacity = '';
        toast('删除失败：' + String((e && e.message) || e));
      });
  }
  panel.addEventListener('click', function (e) {
    var tab = e.target && e.target.closest ? e.target.closest('[data-pt-tab]') : null;
    if (tab) {
      activeTab = tab.getAttribute('data-pt-tab');
      detailResults = null;
      detailTitle = '';
      searchResults = (searchData && searchData.songs) || [];
      panel.scrollTop = 0;
      renderResults(searchData);
      return;
    }
    var back = e.target && e.target.closest ? e.target.closest('.pt-detail-bar') : null;
    if (back) {
      detailResults = null;
      detailTitle = '';
      searchResults = (searchData && searchData.songs) || [];
      panel.scrollTop = 0;
      renderResults(searchData);
      return;
    }
    var cat = e.target && e.target.closest ? e.target.closest('.pt-cat-row') : null;
    if (cat) {
      openCategory(activeTab, Number(cat.getAttribute('data-pt-cat-idx')));
      return;
    }
    var toggle = e.target && e.target.closest ? e.target.closest('.pt-fold-toggle') : null;
    if (toggle) {
      var expanded = panel.classList.toggle('pt-expanded');
      toggle.textContent = expanded ? '收起本地歌曲' : '展开更多本地歌曲';
      if (expanded) foldScrollTop = panel.scrollTop;
      else panel.scrollTop = foldScrollTop;
      return;
    }
    // 操作列按钮：播放/删除，命中即处理并 return，避免冒泡触发整行播放。
    var act = e.target && e.target.closest ? e.target.closest('.pt-s-action-btn') : null;
    if (act) {
      e.stopPropagation();
      var idx = Number(act.closest('.pt-search-row').getAttribute('data-pt-idx'));
      var song = searchResults[idx];
      if (act.getAttribute('data-pt-act') === 'del') {
        confirmDeleteDialog(song, function (checked) { deleteSearchSong(song, act, checked); });
      } else playSearchSong(song, act.closest('.pt-search-row'));
      return;
    }
    var row = e.target && e.target.closest ? e.target.closest('.pt-search-row') : null;
    if (row) playSearchSong(searchResults[Number(row.getAttribute('data-pt-idx'))], row);
  });
  panel.addEventListener('keydown', function (e) {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    var tab = e.target && e.target.closest ? e.target.closest('[data-pt-tab]') : null;
    if (tab) { e.preventDefault(); tab.click(); return; }
    var back = e.target && e.target.closest ? e.target.closest('.pt-detail-bar') : null;
    if (back) { e.preventDefault(); back.click(); return; }
    var cat = e.target && e.target.closest ? e.target.closest('.pt-cat-row') : null;
    if (cat) { e.preventDefault(); cat.click(); return; }
    var toggle = e.target && e.target.closest ? e.target.closest('.pt-fold-toggle') : null;
    if (toggle) {
      e.preventDefault();
      toggle.click();
      return;
    }
    // 操作列按钮交给它自身的 click 处理（button 默认会响应回车/空格），
    // 不在这里当整行播放，否则一次按键会触发两遍。
    if (e.target && e.target.closest && e.target.closest('.pt-s-action-btn')) return;
    var row = e.target && e.target.closest ? e.target.closest('.pt-search-row') : null;
    if (row) {
      e.preventDefault();
      playSearchSong(searchResults[Number(row.getAttribute('data-pt-idx'))], row);
    }
  });
  document.addEventListener('input', function (e) {
    var t = e.target;
    if (t && t.matches && t.matches('.miot-page .search-bar input')) onSearchInput();
  }, true);
  document.addEventListener('click', function (e) {
    var t = e.target;
    // 删除确认弹窗挂在 body 上、不在 panel/搜索栏内。手机端点弹窗的取消/删除/
    // 复选框时，这次捕获阶段点击会被误判成「点搜索框外面」而 hidePanel()，
    // 造成背景跳回原生列表。弹窗内的点击一律放行，交给弹窗自己的 handler。
    if (t && t.closest && t.closest('.pt-del-dialog')) return;
    var bar = searchBarEl();
    // Vue 的「清除搜索」按钮是程序化改 value，不会派发 input 事件
    if (bar && bar.contains(t) && t.closest && t.closest('button')) {
      setTimeout(function () {
        var inp = bar.querySelector('input');
        if (!inp || !String(inp.value || '').trim()) hidePanel();
      }, 80);
    }
    if (!panel.classList.contains('show')) return;
    if (panel.contains(t)) return;
    if (bar && (bar === t || bar.contains(t))) return;
    // 桌面端结果内联在页面里，属于页面内容：点空白处不收起（只有清空搜索词才收起）。
    if (!isPhoneWidth()) return;
    hidePanel();
  }, true);
  document.addEventListener('keydown', function (e) {
    if (e.key !== 'Escape') return;
    hidePanel();
    // 二级页展开时，Escape 也收起二级页回到上一级（与「取消」按钮等价）
    if (searchOpen) closeSearchPage(isPhoneWidth());
  });
  window.addEventListener('resize', function () {
    if (!panel.classList.contains('show')) return;
    var bar = searchBarEl();
    if (bar) placePanel(bar);
  });
  window.addEventListener('scroll', function () {
    if (!panel.classList.contains('show')) return;
    // 桌面端结果内联在列表下方随文档滚动，不做浮层的滚动收起/重定位。
    if (!isPhoneWidth()) return;
    var bar = searchBarEl();
    if (!bar || bar.getBoundingClientRect().bottom < 48) { hidePanel(); return; }
    placePanel(bar);
  }, true);


  /* ------------------------------------------------- 挂到面板应用栏（幂等） */
  var lastCtlW = 168;
  var lastWidthApplied = 0;
  var searchOpen = false;

  // 手机端搜索二级页的全屏遮罩：盖住主界面，点遮罩空白＝点外部，走下方收起逻辑。
  // append 到 body（不在 #app 内），避免被 MutationObserver→mount 观察到而形成循环。
  var searchMask = document.createElement('div');
  searchMask.className = 'pt-search-mask';
  searchMask.id = 'pt-search-mask';
  (document.body || document.documentElement).appendChild(searchMask);

  // 二级页「取消」按钮：独立挂 body（不能放进带 transform 动画的搜索框，
  // 否则它的 fixed 定位会被 transform 劫持）。只在手机端二级页显示。
  var cancelBtn = document.createElement('button');
  cancelBtn.type = 'button';
  cancelBtn.className = 'pt-search-cancel';
  cancelBtn.id = 'pt-search-cancel';
  cancelBtn.textContent = '取消';
  cancelBtn.setAttribute('aria-label', '取消搜索');
  cancelBtn.addEventListener('click', function (e) {
    if (e.stopPropagation) e.stopPropagation();
    if (e.preventDefault) e.preventDefault();
    closeSearchPage(true);
  });
  (document.body || document.documentElement).appendChild(cancelBtn);

  function isPhoneWidth() {
    return !!(window.matchMedia && window.matchMedia('(max-width: 719px)').matches);
  }

  function syncSearchWidth(toolbar) {
    // 桌面搜索框宽度固定 240px（原 120px 加倍）；「定位当前播放」已是 40px 圆钮，
    // 不能再拿按钮实宽当基准。清掉旧版遗留的行内变量即可。
    if (toolbar) toolbar.style.removeProperty('--pt-ctl-w');
  }

  function clearPlaceholder(search) {
    var inputs = search.querySelectorAll('input, textarea');
    for (var i = 0; i < inputs.length; i++) {
      if (inputs[i].getAttribute('placeholder')) {
        inputs[i].setAttribute('placeholder', '');
      }
    }
  }

  /* 手机端：点圆形搜索按钮进入全屏二级页；桌面端：仅保持搜索框常驻。
     applySearchState 统一维护展开态 class + 遮罩 + body 标记，二者互斥不会串到桌面。 */
  function applySearchState(focus) {
    var s = document.querySelector('.miot-page .search-bar');
    var tb = s ? (s.closest ? s.closest('.player-toolbar') : s.parentNode) : null;
    var phone = isPhoneWidth();
    // pt-open / pt-search-open 两端通用（bindSearch 的点击判断依赖 pt-open），桌面端行为不变
    if (s) s.classList.toggle('pt-open', searchOpen);
    if (tb) tb.classList.toggle('pt-search-open', searchOpen);
    // 遮罩与 body 标记只在手机端生效，桌面端搜索框常驻、不受影响
    if (searchMask) searchMask.classList.toggle('show', searchOpen && phone);
    if (document.body) document.body.classList.toggle('pt-search-mode', searchOpen && phone);
    if (searchOpen && focus) {
      var inp = s && s.querySelector('input');
      if (inp) {
        /* 光标“往后跳一格”根因：pt-open 切换后，input 从 display:none 变为
           flex:1，同时 search-bar 从 padding:0（圆形按钮）变成 padding:0 14px
           + gap:8px。若紧接着同一帧 focus，光标会按未展开的旧布局贴在放大镜旁，
           重排后才被推到真正起点。先强制同步重排，让光标一次定位到最终位置。 */
        void s.offsetWidth;
        /* 必须在用户点击的同步调用栈里 focus，手机 WebView（iOS/Android）
           才会拉起软键盘；放进 setTimeout 会脱离手势上下文，只亮光标不弹输入法。
           同步已成功时绝不二次 focus——键盘弹起期间 WebView 会短暂失焦，再 focus
           会把光标重定位。只有同步确实失败才安排延时兜底。 */
        var focused = false;
        try { inp.focus(); focused = (document.activeElement === inp); } catch (e) { /* ignore */ }
        /* 明确把光标放到文本末尾（空串即起点），避免 WebView 沿用旧的光标偏移。 */
        try {
          if (typeof inp.setSelectionRange === 'function') {
            var end = (inp.value || '').length;
            inp.setSelectionRange(end, end);
          }
        } catch (e) { /* ignore */ }
        if (!focused) {
          setTimeout(function () {
            if (document.activeElement !== inp) {
              try { inp.focus(); } catch (e) { /* ignore */ }
            }
          }, 60);
        }
      }
    }
  }
  /* 关闭二级页（取消 / 放大镜 / 点外部 / Escape 共用）：
     除了收起页面、收回软键盘，还要清空输入与上次搜索结果，避免下次进来残留旧内容。
     输入清空用原生 input 事件回写，让 SlInput 触发 update:modelValue 同步 Vue 的
     state.songSearch，否则 Vue 重渲染会把值填回去。 */
  function closeSearchPage(clearSession) {
    // 清空输入与结果：取消按钮 / 手机端各关闭路径需要；桌面端只收起、不清空。
    if (clearSession) {
      var s = document.querySelector('.miot-page .search-bar');
      var inp = s && s.querySelector('input');
      if (inp) {
        try { inp.blur(); } catch (err) { /* ignore */ }
        inp.value = '';
        try { inp.dispatchEvent(new Event('input', { bubbles: true })); } catch (err) { /* ignore */ }
      }
      clearTimeout(searchTimer);
      searchSeq++;
      searchResults = [];
      if (panel) panel.innerHTML = '';
    }
    hidePanel();
    searchOpen = false;
    applySearchState(false);
  }
  function bindSearch(search) {
    if (search.getAttribute('data-pt-bound')) return;
    search.setAttribute('data-pt-bound', '1');
    search.addEventListener('click', function (e) {
      if (search.classList.contains('pt-open')) {
        // 展开态：再点第一个子元素（放大镜图标）即收起，输入框失焦以收回软键盘。
        // 点输入框内容区 / 清除 / 定位按钮不收起，交给各自逻辑处理。
        var first = search.firstElementChild;
        if (first && (e.target === first || first.contains(e.target))) {
          closeSearchPage(true);
        }
        return;
      }
      searchOpen = true;
      applySearchState(true);
      setTimeout(function () {
        var inp = search.querySelector('input');
        if (inp && String(inp.value || '').trim()) onSearchInput();
      }, 40);
    });
  }
  document.addEventListener('click', function (e) {
    if (!searchOpen) return;
    // 删除确认弹窗挂在 body 上：点它的取消/删除/复选框不能被当成「点搜索框外面」
    // 而 closeSearchPage()，否则弹窗还在、背景已跳回原生列表（要点两次才消失）。
    if (e.target && e.target.closest && e.target.closest('.pt-del-dialog')) return;
    // 取消按钮独立挂在 body 上，由它自己的 handler 处理（含清空），这里必须放行
    if (cancelBtn && (e.target === cancelBtn || cancelBtn.contains(e.target))) return;
    var s = document.querySelector('.miot-page .search-bar');
    if (s && (e.target === s || s.contains(e.target))) return;
    // 搜索结果浮层属于搜索功能本身，点这里是要点歌，不能被当成「点外面」吞掉
    if (panel && panel.contains(e.target)) return;
    var isPhone = !!(window.matchMedia
      && window.matchMedia('(max-width: 719px)').matches);
    // 桌面端结果内联成页面内容：点外部只退出展开态，不 hidePanel
    // （否则结果消失、再点搜索框又重现）。手机端整页收起并清空会话。
    if (!isPhone) {
      searchOpen = false;
      applySearchState(false);
      return;
    }
    // 手机端：点搜索框以外任何地方，收起并清空会话，同时吞掉这一次点击，
    // 避免连带激活被点元素的原有功能（播放/切歌/打开面板等）。
    closeSearchPage(true);
    if (e.preventDefault) e.preventDefault();
    if (e.stopPropagation) e.stopPropagation();
  }, true);

  function handleChatActivity() {
    var el = document.querySelector('.chat-activity');
    if (!el) return;
    var stale = (el.textContent || '').indexOf('播报结束未确认') >= 0;
    el.classList.toggle('pt-stale', stale);
    if (stale) clearStaleChat();
  }

  /* 「定位当前播放」按钮点击后进入保持态（紫底常亮），直到用户做其他操作。
     状态放这里而不是 Vue，是为了让注入层 CSS 与 DOM 纠正都能读到同一份。 */
  var locatePinned = false;

  // 旧 WebView 内核不支持 ':scope >' 选择器（会抛 SYNTAX_ERR：The string did
  // not match the expected pattern.），统一用 children 遍历取直接子级。
  function firstChildByClass(node, cls) {
    if (!node) return null;
    var children = node.children;
    for (var i = 0; i < children.length; i++) {
      if (children[i].classList && children[i].classList.contains(cls)) return children[i];
    }
    return null;
  }

  function mount() {
    var toolbar = document.querySelector('.miot-page > .player-toolbar');
    // 设置页 / 全屏播放页没有工具行：不挂按钮、不显示状态灯。
    if (!toolbar) {
      closeMoreMenu();
      return;
    }

    // 状态灯全端进菜单顶部（AppBar 在手机/电脑端都已隐藏）。
    if (statusEl.parentNode !== menuStatus) menuStatus.appendChild(statusEl);

    // 搜索结果面板：桌面端内联到本地列表容器末尾（普通文档流，紧跟列表），
    // 手机端留在 body 配合二级页遮罩。Vue 会重渲染 .song-list，故每次 mount 幂等纠正。
    var songList = document.querySelector('.miot-page .song-list');
    if (!isPhoneWidth() && songList) {
      if (panel.parentNode !== songList || panel !== songList.lastElementChild) {
        songList.appendChild(panel);
      }
    } else {
      var body = document.body || document.documentElement;
      if (panel.parentNode !== body) body.appendChild(panel);
    }

    // 搜索栏原本是 .miot-page 的独立一行，搬到工具行（幂等，避免重复绑定/失焦）。
    var search = document.querySelector('.miot-page .search-bar');
    if (search) {
      if (search.parentNode !== toolbar) toolbar.appendChild(search);
      syncSearchWidth(toolbar);
      clearPlaceholder(search);
      bindSearch(search);
      applySearchState(false);
    }

    // 菜单按钮 + 菜单挂到工具行，紧跟在搜索框后面（手机 / 电脑端统一）。
    if (moreBtn.parentNode !== toolbar) toolbar.appendChild(moreBtn);
    if (moreMenu.parentNode !== toolbar) toolbar.appendChild(moreMenu);
    if (search && search.parentNode === toolbar) {
      if (search.nextElementSibling !== moreBtn) {
        toolbar.insertBefore(moreBtn, search.nextSibling);
      }
      if (moreBtn.nextElementSibling !== moreMenu) {
        toolbar.insertBefore(moreMenu, moreBtn.nextSibling);
      }
    }

    // 工具栏单图标按钮（现为「定位当前播放」）移到歌单选择框之前。Vue 的 v-if
    // 锚点会把它插回 .toolbar-field 之后，所以每次 mount 都幂等纠正一次；
    // 统一为「定位当前播放 / 歌单选择器 / 搜索 / 菜单按钮」。
    var resume = firstChildByClass(toolbar, 'sl-button');
    var field = firstChildByClass(toolbar, 'toolbar-field');
    if (resume && field && field.previousElementSibling !== resume) {
      toolbar.insertBefore(resume, field);
    }
    // Vue 重渲染可能重建按钮 DOM，这里按状态恢复保持类，避免紫底丢失。
    if (resume) resume.classList.toggle('pt-locate-active', locatePinned);
    // 歌单下拉面板（.sl-select-panel-fixed，z-index:300）被工具栏 isolation 困住，
    // 工具栏自身 z-index:auto 时会被下方歌曲列表行盖住、点不到。下拉打开期间同步
    // pt-select-open 提升工具栏层级，关闭即撤销（与菜单 pt-menu-open 同一手法）。
    var fieldOpen = !!(field && field.querySelector('.sl-select-panel'));
    toolbar.classList.toggle('pt-select-open', fieldOpen);
    handleChatActivity();
  }
  mount();

  /* iOS 上纯 CSS :active 需要元素先有 touchstart 监听才可靠触发；这里用
     .pt-pressed 类兜底，松开后延时移除，保证按下反馈看得见。CSS 只在
     触屏 / 窄屏生效，桌面不受影响。 */
  (function () {
    var pressed = [];
    function clear() {
      for (var i = 0; i < pressed.length; i++) {
        try { pressed[i].classList.remove('pt-pressed'); } catch (e) { /* ignore */ }
      }
      pressed = [];
    }
    function hit(e) {
      var t = e.target;
      if (!t || !t.closest) return null;
      return t.closest('button, .sl-button, .icon-button, .btn-icon, '
        + '.search-bar, [role="button"]');
    }
    function down(e) {
      var el = hit(e);
      if (!el) return;
      clear();
      el.classList.add('pt-pressed');
      pressed = [el];
    }
    function up() { setTimeout(clear, 110); }
    document.addEventListener('pointerdown', down, true);
    document.addEventListener('pointerup', up, true);
    document.addEventListener('pointercancel', clear, true);
    document.addEventListener('touchstart', down, true);
    document.addEventListener('touchend', up, true);
    document.addEventListener('touchcancel', clear, true);
  })();

  /* 「定位当前播放」保持态：点按钮 → 紫底常亮；用户主动操作 → 恢复。
     "其他操作" = 手指/鼠标按下页面任意处、滚轮滚动、键盘按键。定位自身
     调用的 setScrollTop 是程序化滚动，不产生这些事件，所以不会误清除。 */
  (function () {
    function locateBtn() {
      var toolbar = document.querySelector('.miot-page > .player-toolbar');
      return firstChildByClass(toolbar, 'sl-button');
    }
    function setPinned(v) {
      locatePinned = v;
      var btn = locateBtn();
      if (btn) btn.classList.toggle('pt-locate-active', v);
    }
    function isLocateBtn(target) {
      var btn = locateBtn();
      return !!(btn && target && btn.contains(target));
    }
    // 捕获阶段监听 click：只识别点在定位按钮上的那一次，进入保持态。
    document.addEventListener('click', function (e) {
      if (isLocateBtn(e.target)) setPinned(true);
    }, true);
    // 任何别的按下 / 滚动 / 按键都视为「其他操作」，取消保持态。
    function unpin(e) {
      if (!locatePinned) return;
      if (isLocateBtn(e.target)) return;
      setPinned(false);
    }
    document.addEventListener('pointerdown', unpin, true);
    document.addEventListener('wheel', unpin, true);
    document.addEventListener('keydown', unpin, true);
    // touchstart 在 iOS 上先于 click：点在按钮上不取消，点别处取消。
    document.addEventListener('touchstart', unpin, true);
  })();

  if (window.MutationObserver) {
    var appRoot = document.getElementById('app') || document.body;
    new MutationObserver(mount).observe(appRoot, { childList: true, subtree: true });
  } else {
    setInterval(mount, 800);
  }

  /* ------------------------------------------------------------------ 主题 */
  function readPref() {
    var v = null;
    try { v = localStorage.getItem(THEME_KEY); } catch (e) { /* ignore */ }
    return (v === 'light' || v === 'dark') ? v : 'auto';
  }
  function resolvedTheme() {
    var p = readPref();
    if (p === 'light' || p === 'dark') return p;
    return !!(window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches)
      ? 'dark' : 'light';
  }
  function paintTheme() {
    var theme = resolvedTheme();
    document.documentElement.setAttribute('data-theme', theme);
    var pref = readPref();
    /* 图标反映当前「模式」而非仅明暗：跟随系统=sun-moon、亮色=太阳、暗色=月亮。
       这样点击循环 auto→light→dark 时图标会跟着模式变化，auto 不再与亮色混淆。 */
    var paths = pref === 'dark' ? ICON_MOON : (pref === 'light' ? ICON_SUN : ICON_AUTO);
    var icon = themeEl.querySelector('#pt-theme-icon');
    if (icon) icon.innerHTML = paths;
    var menuIcon = moreMenu.querySelector('#pt-menuitem-icon-theme');
    if (menuIcon) menuIcon.innerHTML = paths;
    var prefLabel = pref === 'auto' ? '跟随系统' : (pref === 'dark' ? '深色主题' : '浅色主题');
    themeEl.title = prefLabel + '（点击切换，Alt+T）';
    var themeItem = moreMenu.querySelector('.pt-menu-item[data-act="theme"] span');
    if (themeItem) themeItem.textContent = prefLabel;
  }
  function cycleTheme() {
    var order = ['auto', 'light', 'dark'];
    var next = order[(order.indexOf(readPref()) + 1) % order.length];
    try { localStorage.setItem(THEME_KEY, next); } catch (e) { /* ignore */ }
    paintTheme();
    toast(next === 'auto' ? '跟随系统' : (next === 'dark' ? '深色主题' : '浅色主题'));
  }
  paintTheme();
  themeEl.addEventListener('click', cycleTheme);
  if (window.matchMedia) {
    var mq = window.matchMedia('(prefers-color-scheme: dark)');
    var onSys = function () { if (readPref() === 'auto') paintTheme(); };
    if (mq.addEventListener) mq.addEventListener('change', onSys);
    else if (mq.addListener) mq.addListener(onSys);
  }
  window.addEventListener('keydown', function (e) {
    if (e.defaultPrevented || !e.altKey || e.ctrlKey || e.metaKey) return;
    if ((e.key || '').toLowerCase() === 't') { e.preventDefault(); cycleTheme(); }
  });

  /* ------------------------------------------------------------ 状态圆点 a/b/c */
  function mark(dot, color) {
    dot.className = 'pt-dot-sm' + (color ? ' ' + color : '');
  }
  function tip(dot, text) { if (dot.title !== text) dot.title = text; }

  function fetchJson(url, opts) {
    return fetch(url, opts || { credentials: 'same-origin' })
      .then(function (r) {
        return r.ok ? r.json() : Promise.reject(new Error('HTTP ' + r.status));
      });
  }

  /* a: 音箱连接状态 —— 红=断开 / 蓝=待机 / 绿=播放中 */
  var lastChatClear = 0;
  function firstDevice(list) {
    var group, devs, i, j, acc = '', dev = null;
    for (i = 0; i < (list || []).length; i++) {
      group = list[i];
      devs = group.devices || [];
      for (j = 0; j < devs.length; j++) {
        if (!dev || devs[j].managed) { acc = group.account_id; dev = devs[j]; }
        if (devs[j].managed) break;
      }
      if (dev && dev.managed) break;
    }
    return { account: acc, device: dev };
  }

  function refreshSpeaker() {
    return fetchJson(apiUrl('/mina/devices'))
      .then(function (d) {
        var t = firstDevice(d && d.data);
        if (!t.device || t.device.presence === 'offline') {
          mark(speakerDot, 'red');
          tip(speakerDot, '智能音箱·断开');
          return t;
        }
        var id = t.device.deviceID || t.device.deviceId;
        return fetchJson(apiUrl('/player/status?account_id=' + encodeURIComponent(t.account)
          + '&device_id=' + encodeURIComponent(id)))
          .then(function (p) {
            var s = (p && p.data) || {};
            var playing = p && p.success !== false
              && (s.is_playing === true || s.state === 'playing');
            mark(speakerDot, playing ? 'green' : 'blue');
            tip(speakerDot, playing ? '智能音箱·播放中' : '智能音箱·待机');
          })
          .catch(function () {
            mark(speakerDot, 'red');
            tip(speakerDot, '智能音箱·断开');
          })
          .then(function () { return t; });
      })
      .catch(function () {
        mark(speakerDot, 'red');
        tip(speakerDot, '智能音箱·断开');
        return { account: '', device: null };
      });
  }

  /* b: 控制层在线 / 断开；c: 曲库已索引 / 未连接 */
  function refreshIndex() {
    return fetchJson(apiUrl('/indexing/status'))
      .then(function (d) {
        var online = d && d.success !== false;
        mark(controlDot, online ? 'green' : 'red');
        tip(controlDot, online ? '控制层·在线' : '控制层·断开');
        var s = (d && d.data) || {};
        var n = Number(s.song_count || 0);
        var ready = !!s.ready && n > 0;
        mark(libDot, ready ? 'green' : 'red');
        tip(libDot, '曲库' + n + '首·' + (ready ? '已索引' : '未连接'));
      })
      .catch(function () {
        mark(controlDot, 'red');
        tip(controlDot, '控制层·断开');
        mark(libDot, 'red');
        tip(libDot, '曲库0首·未连接');
      });
  }

  function refreshStatus() {
    refreshIndex();
    refreshSpeaker();
  }

  /* 播报结束未确认（phase=unknown）是终态，会一直挂在顶部。
     顺手调 /chat/cancel 把它清成 cancelled，避免设置页也一直显示残留。 */
  function clearStaleChat() {
    var now = Date.now();
    if (now - lastChatClear < 30000) return;
    lastChatClear = now;
    fetchJson(apiUrl('/mina/devices'))
      .then(function (d) {
        var t = firstDevice(d && d.data);
        if (!t.device) return null;
        var id = t.device.deviceID || t.device.deviceId;
        return fetch(apiUrl('/chat/cancel'), {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            account_id: t.account, device_id: id,
            close_session: false, resume_music: false,
          }),
        });
      })
      .catch(function () { /* 清理失败也不要影响页面 */ });
  }

  refreshStatus();
  setInterval(refreshStatus, 30000);
})();
