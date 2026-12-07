import { access, copyFile, mkdir, readdir, rename, writeFile } from 'node:fs/promises';

const vision = new URL('../public/vision/', import.meta.url);
const packageRoot = new URL('../node_modules/@mediapipe/tasks-vision/', import.meta.url);
const wasm = new URL('wasm/', packageRoot);
const model = new URL('pose_landmarker_lite.task', vision);
await mkdir(vision, { recursive: true });
for (const file of await readdir(wasm)) {
  await copyFile(new URL(file, wasm), new URL(file, vision));
}
await copyFile(new URL('vision_bundle.mjs', packageRoot), new URL('vision_bundle.mjs', vision));

try {
  await access(model);
} catch (error) {
  if (error.code !== 'ENOENT') throw error;
  const response = await fetch(
    'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task',
    { signal: AbortSignal.timeout(60_000) },
  );
  if (!response.ok) throw new Error(`Pose model download failed (HTTP ${response.status})`);
  const temporary = new URL('pose_landmarker_lite.task.tmp', vision);
  await writeFile(temporary, Buffer.from(await response.arrayBuffer()));
  await rename(temporary, model);
}
