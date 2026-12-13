import Ajv from 'ajv';
import schema from './study-pack.schema.json';

const validator = new Ajv({ strict: false }).compile(schema);
const MAX_UNZIPPED = 24 * 1024 * 1024;
const MAX_COLLECTION_ZIP = 48 * 1024 * 1024;
const MAX_COLLECTION_CONTENT = 96 * 1024 * 1024;
const MAX_TOPICS = 160;
const slug = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const assetPath = /^assets\/[a-z0-9][a-z0-9.-]*\.(png|jpe?g)$/;
const packPath = /^(?:packs\/)?[a-z0-9][a-z0-9._ -]{0,180}\.zip$/i;
const decoder = new TextDecoder('utf-8', { fatal: true });
const encoder = new TextEncoder();

function expect(ok, message) {
  if (!ok) throw new Error(message);
}

function text(value) {
  return typeof value === 'string' && value.trim().length > 0;
}

function list(value, label) {
  expect(Array.isArray(value), `Missing or invalid ${label}.`);
  return value;
}

export function validatePack(pack) {
  const { manifest, assets } = pack;
  expect(validator(manifest), `Invalid manifest: ${validator.errors?.[0]?.instancePath || 'pack'} ${validator.errors?.[0]?.message ?? ''}.`);
  const { format_version, revision, pack_id, title, subject, subtopics, recall = [], vignettes = [], questions = [] } = manifest;
  expect(format_version === 1, 'This pack uses an unsupported format.');
  expect(Number.isSafeInteger(revision) && revision > 0 && slug.test(pack_id) && text(title) &&
    typeof subject === 'string', 'The pack identity is invalid.');
  expect(assets && typeof assets === 'object' && !Array.isArray(assets), 'The pack assets are invalid.');
  expect(list(subtopics, 'subtopics').length > 0, 'The pack has no subtopics.');
  const ids = new Set();
  const blocks = new Map();
  const referenced = new Set();
  const identify = item => {
    expect(item && text(item.id) && slug.test(item.id) && !ids.has(item.id),
      `Invalid or duplicate item ID: ${item?.id ?? 'missing'}.`);
    ids.add(item.id);
  };
  const requireText = (item, ...names) => expect(names.every(name => text(item[name])),
    `Missing content in ${item.id}.`);
  for (const subtopic of subtopics) {
    identify(subtopic);
    requireText(subtopic, 'title');
    for (const block of list(subtopic.blocks, 'lesson blocks')) {
      identify(block);
      blocks.set(block.id, { block, subtopicId: subtopic.id });
      switch (block.type) {
        case 'text':
        case 'pitfall': requireText(block, 'text'); break;
        case 'equation': requireText(block, 'label', 'latex'); break;
        case 'table':
          requireText(block, 'caption');
          expect(list(block.columns, 'table columns').length && block.columns.every(text) &&
            list(block.rows, 'table rows').every(row => Array.isArray(row) && row.length === block.columns.length &&
              row.every(cell => cell === null || typeof cell === 'string' || Number.isFinite(cell))),
          `Table ${block.id} has invalid cells.`);
          break;
        case 'image': {
          requireText(block, 'caption', 'alt', 'path');
          const mime = block.path.endsWith('.png') ? 'png' : 'jpeg';
          expect(assetPath.test(block.path) && typeof assets[block.path] === 'string' &&
            new RegExp(`^data:image/${mime};base64,[a-zA-Z0-9+/]+={0,2}$`).test(assets[block.path]),
          `Missing or invalid image ${block.path}.`);
          referenced.add(block.path);
          break;
        }
        case 'worked_example':
          requireText(block, 'prompt', 'result');
          expect(list(block.steps, 'worked steps').length && block.steps.every(text),
            `Example ${block.id} has invalid steps.`);
          break;
        default: throw new Error(`Unknown lesson block type: ${block.type}.`);
      }
    }
  }
  expect(Object.keys(assets).every(key => referenced.has(key)), 'The pack includes unreferenced assets.');
  const validLink = item => expect(blocks.get(item.feedback_block_id)?.subtopicId === item.subtopic_id,
    `Invalid explanation link for ${item.id}.`);
  for (const item of list(recall, 'recall items')) {
    identify(item); requireText(item, 'prompt', 'answer'); validLink(item);
  }
  const checkQuestion = item => {
    identify(item); requireText(item, 'prompt'); validLink(item);
    if (!item.options) return;
    const options = list(item.options, 'question choices');
    options.forEach(option => requireText(option, 'id', 'text', 'rationale'));
    const optionIds = new Set(options.map(option => option.id));
    expect(options.length >= 2 && options.length === optionIds.size && optionIds.has(item.correct_option_id),
      `Invalid answer in ${item.id}.`);
  };
  questions.forEach(checkQuestion);
  for (const vignette of list(vignettes, 'vignettes')) {
    identify(vignette);
    requireText(vignette, 'title', 'setup');
    expect(list(vignette.exhibit_ids, 'exhibit links').every(id =>
      ['table', 'image', 'equation'].includes(blocks.get(id)?.block.type)), `Invalid exhibit in ${vignette.id}.`);
    expect(list(vignette.questions, 'quiz questions').length, `No questions in ${vignette.id}.`);
    vignette.questions.forEach(checkQuestion);
  }
  return pack;
}

function checksum(bytes) {
  let crc = -1;
  for (const byte of bytes) {
    crc ^= byte;
    for (let i = 0; i < 8; i++) crc = (crc >>> 1) ^ (0xEDB88320 & -(crc & 1));
  }
  return (crc ^ -1) >>> 0;
}

async function unzip(data, method, size) {
  if (method === 0) return data;
  expect(method === 8, 'This ZIP compression method is unsupported.');
  const reader = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
  const buffer = new Uint8Array(size);
  let offset = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      expect(offset + value.length <= size, 'The declared ZIP entry size is incorrect.');
      buffer.set(value, offset);
      offset += value.length;
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
  return buffer.subarray(0, offset);
}

function dataUrl(bytes, name) {
  const png = name.endsWith('.png');
  expect(png ? bytes[0] === 137 && bytes[1] === 80 && bytes[2] === 78 && bytes[3] === 71
    : bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255, `Invalid image: ${name}.`);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 8192) binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return `data:image/${png ? 'png' : 'jpeg'};base64,${btoa(binary)}`;
}

async function readZip(bytes, allows, limit) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const get16 = offset => view.getUint16(offset, true);
  const get32 = offset => view.getUint32(offset, true);
  let end = bytes.length - 22;
  while (end >= Math.max(0, bytes.length - 65557) &&
    (get32(end) !== 0x06054b50 || end + 22 + get16(end + 20) !== bytes.length)) end--;
  expect(end >= Math.max(0, bytes.length - 65557) && get16(end + 4) === 0 && get16(end + 6) === 0,
    'Expected a single-volume ZIP.');
  const count = get16(end + 10);
  let pointer = get32(end + 16);
  let total = 0;
  const entries = new Map();
  expect(count > 0 && count <= 512 && pointer + get32(end + 12) === end, 'Invalid ZIP directory.');
  for (let i = 0; i < count; i++) {
    expect(pointer + 46 <= end && get32(pointer) === 0x02014b50, 'Invalid ZIP entry.');
    const nameLength = get16(pointer + 28);
    const next = pointer + 46 + nameLength + get16(pointer + 30) + get16(pointer + 32);
    expect(next <= end, 'Invalid ZIP filename.');
    const name = decoder.decode(bytes.subarray(pointer + 46, pointer + 46 + nameLength));
    expect(allows(name) && !entries.has(name), `Unexpected or duplicate ZIP entry: ${name}.`);
    const method = get16(pointer + 10);
    const compressed = get32(pointer + 20);
    const size = get32(pointer + 24);
    const offset = get32(pointer + 42);
    const expectedCrc = get32(pointer + 16);
    total += size;
    expect(total <= limit && !(get16(pointer + 8) & 1) && offset + 30 <= end &&
      get32(offset) === 0x04034b50, 'ZIP entry is encrypted, corrupt, or too large.');
    const start = offset + 30 + get16(offset + 26) + get16(offset + 28);
    expect(start + compressed <= end, 'ZIP entry exceeds archive bounds.');
    const data = await unzip(bytes.subarray(start, start + compressed), method, size);
    expect(data.length === size && checksum(data) === expectedCrc, `ZIP checksum failed: ${name}.`);
    entries.set(name, data);
    pointer = next;
  }
  expect(pointer === end, 'Invalid ZIP directory.');
  return { entries, total };
}

const isLessonFile = name => name === 'manifest.json' || assetPath.test(name);

function packFromEntries(entries, total) {
  expect(total <= MAX_UNZIPPED, 'The pack is too large. Limit: 24 MB.');
  expect(entries.has('manifest.json') && [...entries.keys()].every(isLessonFile), 'The pack ZIP must contain a manifest and its lesson assets.');
  const assets = Object.fromEntries([...entries].filter(([name]) => name !== 'manifest.json')
    .map(([name, bytes]) => [name, dataUrl(bytes, name)]));
  return validatePack({ manifest: JSON.parse(decoder.decode(entries.get('manifest.json'))), assets });
}

export async function readPack(file) {
  expect(file.size <= MAX_UNZIPPED, 'The pack is too large. Limit: 24 MB.');
  const { entries, total } = await readZip(new Uint8Array(await file.arrayBuffer()), isLessonFile, MAX_UNZIPPED);
  return packFromEntries(entries, total);
}

const titleText = (value, limit) => text(value) && value.trim().length <= limit;

export async function readStudyArchive(file) {
  expect(file.size <= MAX_COLLECTION_ZIP, 'The import ZIP is too large. Limit: 48 MB.');
  const { entries, total } = await readZip(new Uint8Array(await file.arrayBuffer()),
    name => isLessonFile(name) || name === 'collection.json' || name === 'packs/' || packPath.test(name), MAX_COLLECTION_ZIP);
  if (entries.has('manifest.json')) {
    expect(file.size <= MAX_UNZIPPED, 'The pack is too large. Limit: 24 MB.');
    return { kind: 'pack', pack: packFromEntries(entries, total) };
  }
  if (entries.has('packs/')) {
    expect(entries.get('packs/').length === 0, 'Invalid packs directory.');
    entries.delete('packs/');
  }
  const metadata = entries.get('collection.json');
  entries.delete('collection.json');
  expect(entries.size > 0 && entries.size <= MAX_TOPICS && [...entries.keys()].every(path => packPath.test(path)),
    `A collection ZIP must contain between 1 and ${MAX_TOPICS} individual pack ZIPs.`);
  const definition = metadata ? JSON.parse(decoder.decode(metadata)) : null;
  if (metadata) {
    expect(definition?.format_version === 1 && titleText(definition.title, 120) &&
      titleText(definition.project, 120) && Array.isArray(definition.packs) && definition.packs.length === entries.size &&
      new Set(definition.packs.map(entry => entry?.path)).size === entries.size &&
      definition.packs.every(entry => entries.has(entry?.path) && titleText(entry?.subject, 120)),
    'Invalid collection manifest. Each member ZIP needs a unique path and subject.');
  }
  let remaining = MAX_COLLECTION_CONTENT;
  const topics = [];
  const seen = new Set();
  for (const { path, subject } of definition?.packs ?? [...entries.keys()].map(path => ({ path }))) {
    const bytes = entries.get(path);
    expect(bytes.length <= MAX_UNZIPPED, `The pack ${path} exceeds 24 MB.`);
    const lesson = await readZip(bytes, isLessonFile, Math.min(MAX_UNZIPPED, remaining));
    remaining -= lesson.total;
    const pack = packFromEntries(lesson.entries, lesson.total);
    expect(!seen.has(pack.manifest.pack_id), `The collection contains more than one copy of ${pack.manifest.title}.`);
    seen.add(pack.manifest.pack_id);
    topics.push({ pack, subject: subject?.trim() || pack.manifest.subject.trim() || 'General' });
  }
  const projects = new Set(topics.map(({ pack }) => pack.manifest.project?.trim()).filter(Boolean));
  const inferredProject = projects.size === 1 ? [...projects][0] : 'My studies';
  return { kind: 'collection', title: definition?.title.trim() || file.name?.replace(/\.zip$/i, '') || 'Study collection',
    project: definition?.project.trim() || inferredProject, entries: topics };
}

// An uncompressed ZIP for entries that are already compressed or small.
function writeZip(entries, limit) {
  const files = [];
  let offset = 0;
  for (const [path, value] of entries) {
    const name = encoder.encode(path);
    const crc = checksum(value);
    const local = new Uint8Array(30 + name.length);
    const header = new DataView(local.buffer);
    header.setUint32(0, 0x04034b50, true);
    header.setUint16(4, 20, true);
    header.setUint16(12, 33, true);
    header.setUint32(14, crc, true);
    header.setUint32(18, value.length, true);
    header.setUint32(22, value.length, true);
    header.setUint16(26, name.length, true);
    local.set(name, 30);

    const central = new Uint8Array(46 + name.length);
    const entry = new DataView(central.buffer);
    entry.setUint32(0, 0x02014b50, true);
    entry.setUint16(4, 20, true);
    central.set(local.subarray(4, 28), 6);
    entry.setUint32(42, offset, true);
    central.set(name, 46);
    files.push({ local, value, central });
    offset += local.length + value.length;
  }
  const directory = files.map(file => file.central);
  const size = directory.reduce((sum, entry) => sum + entry.length, 0);
  expect(offset + size + 22 <= limit, 'The exported ZIP exceeds the import size limit. Export a smaller collection.');
  const end = new Uint8Array(22);
  const footer = new DataView(end.buffer);
  footer.setUint32(0, 0x06054b50, true);
  footer.setUint16(8, files.length, true);
  footer.setUint16(10, files.length, true);
  footer.setUint32(12, size, true);
  footer.setUint32(16, offset, true);
  return new Blob([...files.flatMap(file => [file.local, file.value]), ...directory, end], { type: 'application/zip' });
}

export async function createCollectionZip(title, project, entries) {
  expect(titleText(title, 120) && titleText(project, 120) && entries.length > 0 && entries.length <= MAX_TOPICS,
    `A collection needs a title, a project and between 1 and ${MAX_TOPICS} packs.`);
  const packs = [];
  const files = [];
  const seen = new Set();
  let total = 0;
  for (const { pack, subject } of entries) {
    const { manifest, assets } = validatePack(pack);
    expect(titleText(subject, 120) && !seen.has(manifest.pack_id), 'Each exported pack needs a subject and a distinct pack ID.');
    seen.add(manifest.pack_id);
    const path = `packs/${String(packs.length + 1).padStart(3, '0')}.zip`;
    const lessonFiles = [['manifest.json', encoder.encode(JSON.stringify(manifest))],
      ...Object.entries(assets).map(([name, value]) =>
        [name, Uint8Array.from(atob(value.split(',')[1]), char => char.charCodeAt(0))])];
    const lessonZip = writeZip(lessonFiles, MAX_UNZIPPED);
    total += lessonZip.size;
    expect(total <= MAX_COLLECTION_ZIP, 'The collection exceeds 48 MB. Export a smaller selection.');
    packs.push({ path, subject });
    files.push([path, new Uint8Array(await lessonZip.arrayBuffer())]);
  }
  return writeZip([['collection.json', encoder.encode(JSON.stringify({ format_version: 1, title, project, packs }))],
    ...files], MAX_COLLECTION_ZIP);
}
