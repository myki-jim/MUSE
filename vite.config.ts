import path from 'path';
import { spawn } from 'child_process';
import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, '.', '');
  return {
    server: {
      port: 3000,
      host: '0.0.0.0',
    },
    plugins: [
      react(),
      {
        name: 'muse-report-mail-api',
        configureServer(server) {
          server.middlewares.use('/api/report/send', async (req, res, next) => {
            if (req.method !== 'POST') {
              next();
              return;
            }

            try {
              const bodyRaw = await new Promise<string>((resolve, reject) => {
                let data = '';
                req.on('data', (chunk) => {
                  data += chunk;
                  if (data.length > 2 * 1024 * 1024) {
                    reject(new Error('payload too large'));
                  }
                });
                req.on('end', () => resolve(data));
                req.on('error', reject);
              });

              const body = JSON.parse(bodyRaw || '{}') as { to?: string; subject?: string; html?: string };
              const to = String(body.to || '').trim();
              const subject = String(body.subject || '').trim();
              const html = String(body.html || '').trim();

              if (!to || !subject || !html) {
                res.statusCode = 400;
                res.setHeader('Content-Type', 'application/json; charset=utf-8');
                res.end(JSON.stringify({ error: '缺少 to / subject / html' }));
                return;
              }

              const prefix = env.MAIL_SUBJECT_PREFIX || '';
              const fullSubject = `${prefix ? `${prefix} ` : ''}${subject}`.trim();
              const scriptPath = path.resolve(process.cwd(), 'scripts/send_mail.py');

              const result = await new Promise<{ code: number | null; stdout: string; stderr: string }>((resolve) => {
                const child = spawn('python3', [scriptPath], {
                  env: {
                    ...process.env,
                    MAIL_SERVER: env.MAIL_SERVER,
                    MAIL_PORT: env.MAIL_PORT,
                    MAIL_USE_TLS: env.MAIL_USE_TLS,
                    MAIL_USERNAME: env.MAIL_USERNAME,
                    MAIL_PASSWORD: env.MAIL_PASSWORD,
                    MAIL_SENDER: env.MAIL_SENDER,
                  },
                });

                let stdout = '';
                let stderr = '';
                child.stdout.on('data', (chunk) => {
                  stdout += String(chunk);
                });
                child.stderr.on('data', (chunk) => {
                  stderr += String(chunk);
                });
                child.on('close', (code) => resolve({ code, stdout, stderr }));
                child.stdin.write(JSON.stringify({ to, subject: fullSubject, html }));
                child.stdin.end();
              });

              if (result.code !== 0) {
                const fallback = result.stderr || result.stdout || 'unknown mail send error';
                res.statusCode = 500;
                res.setHeader('Content-Type', 'application/json; charset=utf-8');
                res.end(JSON.stringify({ error: fallback }));
                return;
              }

              res.statusCode = 200;
              res.setHeader('Content-Type', 'application/json; charset=utf-8');
              res.end(JSON.stringify({ ok: true }));
            } catch (error) {
              res.statusCode = 500;
              res.setHeader('Content-Type', 'application/json; charset=utf-8');
              res.end(JSON.stringify({ error: error instanceof Error ? error.message : 'send failed' }));
            }
          });
        },
      },
    ],
    define: {
      'process.env.API_KEY': JSON.stringify(env.GEMINI_API_KEY),
      'process.env.GEMINI_API_KEY': JSON.stringify(env.GEMINI_API_KEY),
    },
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
  };
});
