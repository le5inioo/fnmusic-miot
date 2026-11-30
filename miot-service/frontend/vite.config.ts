import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// 设置页显示的版本号来自仓库根 VERSION 文件，构建时注入为编译期常量，
// 避免运行时依赖 QuickJS 读文件（面板是纯静态 bundle）。
const FE_DIR = path.dirname(fileURLToPath(import.meta.url));
let appVersion = 'unknown';
try {
  appVersion = fs.readFileSync(path.resolve(FE_DIR, '../../VERSION'), 'utf8').trim() || 'unknown';
} catch { /* 保持 unknown */ }

export default defineConfig({
  base: './',
  define: {
    __APP_VERSION__: JSON.stringify(appVersion),
  },
  plugins: [
    vue(),
    {
      name: 'songloft-html-transform',
      apply: 'build',
      transformIndexHtml(html) {
        let output = html.replace(/"\.\//g, '"static/');
        output = output.replace(/\s+crossorigin(?==|\s|>)/g, '');
        // 静态资源文件名固定（app.js/style.css/panel-tools.js），飞牛 App 的
        // WebView 会长期缓存，导致改了 JS/CSS 但用户端一直是旧版。加构建时
        // 缓存串（版本号+时间戳），每次重新打包 URL 都变，强制重新加载。
        const bust = appVersion + '-' + Date.now().toString(36);
        output = output
          .replace('src="static/panel-tools.js"', `src="static/panel-tools.js?v=${bust}"`)
          .replace('href="static/css/style.css"', `href="static/css/style.css?v=${bust}"`)
          .replace('src="static/js/app.js"', `src="static/js/app.js?v=${bust}"`);
        const script = output.match(
          /<script\b[^>]*\bsrc="static\/js\/app\.js\?v=[^"]*"[^>]*><\/script>/,
        );
        if (!script) {
          throw new Error('没有生成 builder 要求的 static/js/app.js 引用');
        }
        output = output.replace(script[0], '');
        return output
          .replace(/[ \t]+$/gm, '')
          .replace('</body>', `${script[0]}\n  </body>`);
      },
    },
  ],
  build: {
    outDir: '../static',
    emptyOutDir: true,
    cssTarget: 'chrome61',
    // 图标已改为 Lucide 内联 SVG（src/ui/lucideIcons.ts），无字体文件。
    // 保留 16KB 内联阈值用于其它潜在小资源，不影响图标。
    assetsInlineLimit: 16 * 1024,
    rollupOptions: {
      output: {
        inlineDynamicImports: true,
        entryFileNames: 'js/app.js',
        assetFileNames: (assetInfo) =>
          assetInfo.name?.endsWith('.css')
            ? 'css/style.css'
            : 'assets/[name].[ext]',
      },
    },
  },
  server: {
    proxy: {
      '/api': {
        target: 'http://127.0.0.1:58091',
        changeOrigin: true,
      },
    },
  },
});
