import { defineConfig, loadEnv, type Connect, type Plugin, type ProxyOptions } from 'vite';
import react from '@vitejs/plugin-react';
import type { ClientRequest } from 'node:http';
import { checkApiRequestOrigin, isApiPath } from './src/lib/originCheck';

// Rejects cross-site /api requests before the proxy (which adds the token) ever sees them.
// Registered directly in configureServer/configurePreviewServer, so it runs ahead of Vite's
// built-in proxy middleware.
const apiOriginGuard: Connect.NextHandleFunction = (req, res, next) => {
  if (!isApiPath(req.url)) return next();
  const check = checkApiRequestOrigin(req.headers);
  if (check.ok) return next();
  res.statusCode = 403;
  res.setHeader('content-type', 'application/json');
  res.end(
    JSON.stringify({
      error: { code: 'FORBIDDEN', message: `Cross-site API request refused: ${check.reason}` },
    }),
  );
};

function apiCsrfGuard(): Plugin {
  return {
    name: 'jobhunt-api-csrf-guard',
    configureServer(server) {
      server.middlewares.use(apiOriginGuard);
    },
    configurePreviewServer(server) {
      server.middlewares.use(apiOriginGuard);
    },
  };
}

// The API token stays on the dev server: the browser calls /api and the proxy adds x-api-token.
export default defineConfig(({ mode }) => {
  // Read the repo-root .env (one level up from dashboard/).
  const env = loadEnv(mode, '..', '');
  const apiUrl = env.CORE_API_URL || `http://127.0.0.1:${env.CORE_API_PORT || '4000'}`;
  const token = env.CORE_API_TOKEN ?? '';

  // Shared by dev and preview; both run apiCsrfGuard first.
  const proxy: Record<string, ProxyOptions> = {
    '/api': {
      target: apiUrl,
      changeOrigin: true,
      rewrite: (path) => path.replace(/^\/api/, ''),
      configure: (p) => {
        p.on('proxyReq', (proxyReq: ClientRequest) => {
          proxyReq.setHeader('x-api-token', token);
        });
      },
    },
  };

  return {
    plugins: [apiCsrfGuard(), react()],
    server: {
      host: '127.0.0.1',
      port: 5173,
      proxy,
    },
    preview: {
      host: '127.0.0.1',
      port: 5173,
      proxy,
    },
  };
});
