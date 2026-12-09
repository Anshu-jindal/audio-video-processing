#!/usr/bin/env node
/**
 * Downloads the open-source whisper.cpp model(s) used by FFmpeg's `whisper` filter.
 *
 *   npm run models:download                 → ggml-small.en (default, ~488 MB)
 *   npm run models:download -- tiny.en      → ggml-tiny.en  (~78 MB, faster, less accurate)
 *   npm run models:download -- base.en      → ggml-base.en  (~148 MB, faster, less accurate)
 *   npm run models:download -- --vad        → also fetch the Silero VAD model
 *
 * Files are fetched once into backend/models and used fully offline afterwards.
 */
import { createWriteStream, existsSync, mkdirSync, renameSync, statSync } from 'node:fs';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';

const MODELS_DIR = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  '..',
  'backend',
  'models',
);
const WHISPER_BASE_URL = 'https://huggingface.co/ggerganov/whisper.cpp/resolve/main';
const VAD_URL = 'https://huggingface.co/ggml-org/whisper-vad/resolve/main/ggml-silero-v5.1.2.bin';

const args = process.argv.slice(2);
const variant = args.find((arg) => !arg.startsWith('--')) ?? 'small.en';

const downloads = [{ file: `ggml-${variant}.bin`, url: `${WHISPER_BASE_URL}/ggml-${variant}.bin` }];

if (args.includes('--vad')) {
  downloads.push({ file: 'ggml-silero-v5.1.2.bin', url: VAD_URL });
}

mkdirSync(MODELS_DIR, { recursive: true });

for (const { file, url } of downloads) {
  const target = path.join(MODELS_DIR, file);

  if (existsSync(target) && statSync(target).size > 0) {
    console.log(`✓ ${file} already present`);
    continue;
  }

  console.log(`↓ Downloading ${file} …`);

  const response = await fetch(url);

  if (!response.ok || !response.body) {
    console.error(`✗ Failed to download ${file}: HTTP ${response.status}`);
    process.exit(1);
  }

  const total = Number(response.headers.get('content-length') ?? 0);
  let received = 0;
  let lastPrinted = 0;

  const body = Readable.fromWeb(response.body);
  body.on('data', (chunk) => {
    received += chunk.length;
    const percent = total ? Math.floor((received / total) * 100) : 0;

    if (percent >= lastPrinted + 10) {
      lastPrinted = percent;
      process.stdout.write(`  ${percent}% (${(received / 1024 / 1024).toFixed(0)} MB)\n`);
    }
  });

  // Write to a temp file first so an interrupted download never leaves a corrupt model behind.
  const partial = `${target}.partial`;
  await pipeline(body, createWriteStream(partial));
  renameSync(partial, target);

  console.log(`✓ Saved ${path.relative(process.cwd(), target)}`);
}
