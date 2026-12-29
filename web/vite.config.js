import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import os from 'node:os';
import fs from 'node:fs';
import {
  testPlcConnection,
  readSlmpBlock,
  writeSlmpDevice,
  readSlmpAddressList,
  syncSlmpMirror,
  syncSlmpExchange,
} from './server/slmpBridge.mjs';

function readJsonBody(req) {
  return new Promise((resolve) => {
    let raw = '';
    req.on('data', (chunk) => {
      raw += chunk;
    });
    req.on('end', () => {
      try {
        resolve(JSON.parse(raw || '{}'));
      } catch {
        resolve({});
      }
    });
  });
}

function networkInfoPlugin() {
  return {
    name: 'initial-network-info',
    configureServer(server) {
      server.middlewares.use('/api', async (req, res, next) => {
        const urlPath = (req.url || '').split('?')[0];
        const sendJson = (status, payload) => {
          res.statusCode = status;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify(payload));
        };

        try {
          if (urlPath === '/network-interfaces') {
            const ifaces = os.networkInterfaces();
            const adapters = [];
            for (const [name, list] of Object.entries(ifaces)) {
              if (!list) continue;
              const v4 = list.filter((a) => a.family === 'IPv4' && !a.internal);
              if (v4.length === 0) continue;
              const nonApipa = v4.filter((a) => !a.address.startsWith('169.254.'));
              const chosen = nonApipa.length > 0 ? nonApipa : v4;
              for (const a of chosen) {
                adapters.push({
                  name,
                  address: a.address,
                  netmask: a.netmask,
                  cidr: a.cidr,
                  mac: a.mac,
                  isEthernet: /ethernet|realtek|gbe|lan/i.test(name),
                });
              }
            }
            adapters.sort((a, b) => Number(b.isEthernet) - Number(a.isEthernet));
            sendJson(200, { adapters });
            return;
          }

          if (urlPath === '/plc/test') {
            if (req.method !== 'POST') return sendJson(405, { ok: false, msg: 'Method Not Allowed' });
            const body = await readJsonBody(req);
            const result = await testPlcConnection({
              ip: body.ip || '192.168.3.10',
              port: Number(body.port) || 5010,
              protocol: body.protocol || 'slmp_3e_bin',
              localIp: body.localIp || '',
            });
            return sendJson(200, result);
          }

          if (urlPath === '/plc/read') {
            if (req.method !== 'POST') return sendJson(405, { ok: false, msg: 'Method Not Allowed' });
            const body = await readJsonBody(req);
            const result = await readSlmpBlock({
              ip: body.ip || '192.168.3.10',
              port: Number(body.port) || 5010,
              localIp: body.localIp || '',
              device: body.device || 'M',
              head: Number(body.head) || 0,
              count: Number(body.count) || 16,
            });
            return sendJson(200, result);
          }

          if (urlPath === '/plc/read-batch') {
            if (req.method !== 'POST') return sendJson(405, { ok: false, msg: 'Method Not Allowed' });
            const body = await readJsonBody(req);
            const result = await readSlmpAddressList({
              ip: body.ip || '192.168.3.10',
              port: Number(body.port) || 5010,
              localIp: body.localIp || '',
              addresses: Array.isArray(body.addresses) ? body.addresses : [],
            });
            return sendJson(200, result);
          }

          if (urlPath === '/plc/write') {
            if (req.method !== 'POST') return sendJson(405, { ok: false, msg: 'Method Not Allowed' });
            const body = await readJsonBody(req);
            const result = await writeSlmpDevice({
              ip: body.ip || '192.168.3.10',
              port: Number(body.port) || 5010,
              localIp: body.localIp || '',
              address: body.address || '',
              value: body.value,
            });
            return sendJson(200, result);
          }

          if (urlPath === '/plc/sync-mirror') {
            if (req.method !== 'POST') return sendJson(405, { ok: false, msg: 'Method Not Allowed' });
            const body = await readJsonBody(req);
            const result = await syncSlmpMirror({
              ip: body.ip || '192.168.3.10',
              port: Number(body.port) || 5010,
              localIp: body.localIp || '',
              writes: Array.isArray(body.writes) ? body.writes : [],
            });
            return sendJson(200, result);
          }

          if (urlPath === '/plc/sync-exchange') {
            if (req.method !== 'POST') return sendJson(405, { ok: false, msg: 'Method Not Allowed' });
            const body = await readJsonBody(req);
            const result = await syncSlmpExchange({
              ip: body.ip || '192.168.3.10',
              port: Number(body.port) || 5010,
              localIp: body.localIp || '',
              writes: Array.isArray(body.writes) ? body.writes : [],
              reads: Array.isArray(body.reads) ? body.reads : [],
            });
            return sendJson(200, result);
          }

          next();
        } catch (err) {
          sendJson(500, { ok: false, msg: `Server Error: ${err?.message || String(err)}` });
        }
      });
    },
  };
}

const pkg = JSON.parse(fs.readFileSync(new URL('./package.json', import.meta.url), 'utf8'));
const buildUpdatedAt = (() => {
  const now = new Date();
  const datePart = new Intl.DateTimeFormat('th-TH', {
    timeZone: 'Asia/Bangkok',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(now);
  const timePart = new Intl.DateTimeFormat('th-TH', {
    timeZone: 'Asia/Bangkok',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(now);
  return `${datePart} · ${timePart} น.`;
})();

export default defineConfig({
  plugins: [react(), networkInfoPlugin()],
  define: {
    __APP_VERSION__: JSON.stringify(pkg.version || '1.8.3'),
    __APP_UPDATED_AT__: JSON.stringify(buildUpdatedAt),
  },
  server: {
    port: 5173,
    fs: {
      allow: ['..']
    }
  },
  optimizeDeps: {
    exclude: ['sim-engine']
  }
});
