// Inspecciona un .glb: lista meshes/materiales/texturas y extrae las
// imagenes embebidas a disco para poder abrirlas y verlas.
//
// Uso: node scripts/inspect-glb.js public/models/mi_modelo.glb
import fs from 'node:fs';
import path from 'node:path';

const inputPath = process.argv[2];
if (!inputPath) {
  console.error('Uso: node scripts/inspect-glb.js <ruta-al-archivo.glb>');
  process.exit(1);
}

const buf = fs.readFileSync(inputPath);
if (buf.toString('ascii', 0, 4) !== 'glTF') {
  console.error('No parece un .glb valido (falta el magic "glTF")');
  process.exit(1);
}

let offset = 12;
const jsonChunkLength = buf.readUInt32LE(offset);
offset += 8;
const json = JSON.parse(buf.toString('utf8', offset, offset + jsonChunkLength));
offset += jsonChunkLength;

let binStart = null;
if (offset < buf.length) {
  const binChunkLength = buf.readUInt32LE(offset);
  offset += 8;
  binStart = offset;
  void binChunkLength;
}

console.log('=== MESHES ===');
(json.meshes || []).forEach((m, i) =>
  console.log(i, m.name, 'materiales:', JSON.stringify(m.primitives.map((p) => p.material)))
);

console.log('\n=== MATERIALES ===');
(json.materials || []).forEach((m, i) =>
  console.log(i, m.name, JSON.stringify(m.pbrMetallicRoughness || {}))
);

console.log('\n=== TEXTURAS / IMAGENES ===');
(json.images || []).forEach((im, i) =>
  console.log(i, im.name || '(sin nombre)', im.uri || '(embebida)', im.mimeType || '')
);

console.log('\n=== NODOS ===');
(json.nodes || []).forEach((n, i) => console.log(i, n.name, 'mesh:', n.mesh));

// Extraer imagenes embebidas a disco
const outDir = path.join(path.dirname(inputPath), path.basename(inputPath, '.glb') + '_textures');
let extracted = 0;
(json.images || []).forEach((im, i) => {
  if (im.bufferView == null || binStart == null) return;
  const bufferView = json.bufferViews[im.bufferView];
  const start = binStart + (bufferView.byteOffset || 0);
  const data = buf.subarray(start, start + bufferView.byteLength);
  const ext = im.mimeType === 'image/jpeg' ? 'jpg' : 'png';
  fs.mkdirSync(outDir, { recursive: true });
  const outFile = path.join(outDir, `${i}_${(im.name || 'texture').replace(/[^a-z0-9_-]/gi, '_')}.${ext}`);
  fs.writeFileSync(outFile, data);
  console.log('Extraida:', outFile);
  extracted++;
});

if (extracted === 0) {
  console.log('\n(No se encontraron imagenes embebidas para extraer)');
}
