import { defineConfig, Plugin } from 'vite';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';

const pkg = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));

/** Dev-only: POST a PNG data URL to /__snap?name=x to save it (used for visual testing) */
function snapPlugin(): Plugin {
  return {
    name: 'plotline-snap',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use('/__snap', (req, res) => {
        const dir = process.env.PLOTLINE_SNAP_DIR;
        if (!dir || req.method !== 'POST') {
          res.statusCode = 404;
          res.end();
          return;
        }
        const name = (new URL(req.url ?? '', 'http://x').searchParams.get('name') ?? 'snap').replace(/[^\w-]/g, '');
        let body = '';
        req.on('data', (c) => (body += c));
        req.on('end', () => {
          // never let a bad path take down the dev server
          try {
            mkdirSync(dir, { recursive: true });
            writeFileSync(`${dir}/${name}.png`, Buffer.from(body.replace(/^data:image\/png;base64,/, ''), 'base64'));
            res.end('ok');
          } catch (e) {
            res.statusCode = 500;
            res.end(String(e));
          }
        });
      });
    },
  };
}

export default defineConfig({
  base: './',
  define: { __APP_VERSION__: JSON.stringify(pkg.version) },
  plugins: [snapPlugin()],
  build: {
    outDir: 'dist',
    target: 'es2022',
    chunkSizeWarningLimit: 2000,
  },
  server: { port: 5199, strictPort: true },
  test: { include: ['tests/**/*.test.ts'] },
} as any);
