import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { ManifestSchema } from '@memoryfilm/contracts';
import { workspaceRoot } from '@memoryfilm/services';
import { verifyExport } from '../media/verify.ts';

const file = path.resolve(workspaceRoot(), process.argv[2] ?? 'out/rosa.mp4');
const manifest = ManifestSchema.parse(JSON.parse(await readFile(file.replace(/\.mp4$/, '.manifest.json'), 'utf8')));
console.log(JSON.stringify({ file, expectedSeconds: manifest.durationInFrames / manifest.fps, ...(await verifyExport(file, manifest)) }, null, 2));
