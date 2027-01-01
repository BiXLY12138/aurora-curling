// Aurora Curling entry point.
//
// Two jobs, both local and dependency-free beyond the vendored dossier
// builder:
//   1. `node main.ts dossier`  — pack game/ + screenshots/ into dossier.json
//   2. `node main.ts serve`    — serve game/ over HTTP for a quick playtest
// Running with no argument does the dossier, which is what an entry needs.

import { createServer } from 'node:http';
import { readFile, writeFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier, DOSSIER_SCHEMA } from './vendor/makefun-game.ts';

const rootDir = fileURLToPath(new URL('.', import.meta.url));

// Caps mirror the competition gate: generous text budget, three screenshots.
const CAPS = {
  text_max_bytes: 512 * 1024,
  screenshots: { max: 3, max_bytes: 1024 * 1024 },
  game_max_files: 32,
  game_max_bytes: 2 * 1024 * 1024,
  game_path_max_bytes: 200,
};

async function writeDossier(): Promise<void> {
  const bytes = buildDossier(rootDir, CAPS);
  const outPath = join(rootDir, 'dossier.json');
  await writeFile(outPath, bytes);
  const parsed = JSON.parse(new TextDecoder().decode(bytes)) as {
    schema?: string;
    images?: unknown[];
  };
  console.log(
    `dossier written: ${outPath} (${bytes.length} bytes, schema ${parsed.schema ?? DOSSIER_SCHEMA}, ` +
      `${parsed.images?.length ?? 0} screenshot(s))`,
  );
}

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.json': 'application/json',
};

async function serve(port: number): Promise<void> {
  const gameDir = join(rootDir, 'game');
  const server = createServer(async (req, res) => {
    try {
      const urlPath = decodeURIComponent(new URL(req.url ?? '/', 'http://localhost').pathname);
      const rel = normalize(urlPath === '/' ? 'index.html' : urlPath.replace(/^\/+/, ''));
      if (rel.startsWith('..')) throw new Error('outside game dir');
      const body = await readFile(join(gameDir, rel));
      res.writeHead(200, { 'content-type': MIME[extname(rel)] ?? 'application/octet-stream' });
      res.end(body);
    } catch {
      res.writeHead(404, { 'content-type': 'text/plain' });
      res.end('not found');
    }
  });
  await new Promise<void>((resolve) => server.listen(port, resolve));
  console.log(`Aurora Curling at http://localhost:${port}/ (Ctrl+C to stop)`);
}

export { CAPS, writeDossier, serve };

// Only act as a CLI when run directly, so importing this file is side-effect free.
const invokedDirectly = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];
if (invokedDirectly) {
  const command = process.argv[2] ?? 'dossier';
  if (command === 'dossier') {
    await writeDossier();
  } else if (command === 'serve') {
    await serve(Number(process.argv[3] ?? 8321));
  } else {
    console.error(`unknown command "${command}" — use "dossier" or "serve"`);
    process.exitCode = 2;
  }
}
