import dotenv from 'dotenv';
import express from 'express';
import path from 'node:path';
import { createServer as createViteServer } from 'vite';
import { createApiRouter } from './src/server/app.js';
import { initDatabase } from './src/server/db.js';
import { ensureVaultDirectories } from './src/server/vault.js';

dotenv.config();

async function startServer() {
  const PORT = Number(process.env.PORT || 3000);
  ensureVaultDirectories();
  const db = initDatabase();

  const app = express();
  app.set('trust proxy', 1);

  // Mount versioned REST API
  app.use('/api/v1', createApiRouter(db));

  if (process.env.NODE_ENV === 'production') {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`ReguLens AI server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start ReguLens AI server:', err);
  process.exit(1);
});
