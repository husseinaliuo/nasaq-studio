/*
 * Joins the parts of a long video into one MP4 file, inside the Worker, without decoding a frame.
 * Every part comes from the same model at the same size, so their pictures and sound are coded
 * the same way: the joined file keeps each part's coded bytes as they are, one after the other,
 * and only rebuilds the index (moov) that says where each frame is and when it plays.
 *
 * When the parts are coded differently (another size, another sound format), they cannot share
 * one index: joinPlan() says why, and the parts are kept as separate files instead.
 *
 * Nothing here holds a whole video in memory: the index is built from the parts' small index
 * boxes, read by range, and the joined file is then streamed range by range.
 */

/** A file that can be read in pieces (an R2 object, or bytes in a test). */
export interface Source {
  size: number;
  read(offset: number, length: number): Promise<Uint8Array>;
}

export const bytesSource = (bytes: Uint8Array): Source => ({
  size: bytes.length,
  read: async (offset, length) => bytes.subarray(offset, offset + length),
});

/** A piece of the joined file: bytes built here, or a range copied from one part. */
export type Piece =
  | { kind: 'bytes'; bytes: Uint8Array }
  | { kind: 'range'; part: number; offset: number; length: number };

export type JoinPlan =
  { ok: true; size: number; pieces: Piece[]; seconds: number } | { ok: false; reason: string };

// ---- Reading boxes ----

interface Box {
  type: string;
  /** Where the box starts in its file or parent, and its whole size. */
  start: number;
  size: number;
  headerSize: number;
}

const CONTAINERS = new Set(['moov', 'trak', 'mdia', 'minf', 'stbl', 'dinf']);

const typeAt = (b: Uint8Array, at: number) =>
  String.fromCharCode(b[at]!, b[at + 1]!, b[at + 2]!, b[at + 3]!);

class Reader {
  private readonly view: DataView;
  constructor(readonly bytes: Uint8Array) {
    this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  }
  u8 = (at: number) => this.view.getUint8(at);
  u16 = (at: number) => this.view.getUint16(at);
  u32 = (at: number) => this.view.getUint32(at);
  i32 = (at: number) => this.view.getInt32(at);
  u64 = (at: number) => Number(this.view.getBigUint64(at));
}

/** The boxes inside bytes[from, to). */
function boxesIn(bytes: Uint8Array, from = 0, to = bytes.length): Box[] {
  const r = new Reader(bytes);
  const boxes: Box[] = [];
  let at = from;
  while (at + 8 <= to) {
    let size = r.u32(at);
    const type = typeAt(bytes, at + 4);
    let headerSize = 8;
    if (size === 1) {
      size = r.u64(at + 8);
      headerSize = 16;
    } else if (size === 0) size = to - at;
    if (size < headerSize || at + size > to) throw new Error(`Broken "${type}" box`);
    boxes.push({ type, start: at, size, headerSize });
    at += size;
  }
  return boxes;
}

/** The top-level boxes of a file, read by their headers only (a part may be megabytes). */
async function topBoxes(src: Source): Promise<Box[]> {
  const boxes: Box[] = [];
  let at = 0;
  while (at + 8 <= src.size) {
    const head = await src.read(at, Math.min(16, src.size - at));
    const r = new Reader(head);
    let size = r.u32(0);
    const type = typeAt(head, 4);
    let headerSize = 8;
    if (size === 1) {
      size = r.u64(8);
      headerSize = 16;
    } else if (size === 0) size = src.size - at;
    if (size < headerSize || at + size > src.size) throw new Error(`Broken "${type}" box`);
    boxes.push({ type, start: at, size, headerSize });
    at += size;
  }
  return boxes;
}

const child = (bytes: Uint8Array, parent: Box, type: string) =>
  boxesIn(bytes, parent.start + parent.headerSize, parent.start + parent.size).find(
    (b) => b.type === type,
  );
const children = (bytes: Uint8Array, parent: Box) =>
  boxesIn(bytes, parent.start + parent.headerSize, parent.start + parent.size);

// ---- One part's tracks ----

interface Track {
  handler: string;
  timescale: number;
  /** The whole stsd box, kept from the first part. */
  stsd: Uint8Array;
  /** How the samples are coded, without the bit rates that differ from file to file. */
  coding: string;
  /** Per sample. */
  sizes: number[];
  durations: number[];
  /** Composition offsets, when the part has them. */
  offsets: number[] | null;
  /** 1-based sync sample numbers; null when every sample is a sync sample. */
  syncs: number[] | null;
  /** Per chunk: where it starts in the file and how many samples it holds. */
  chunks: Array<{ offset: number; count: number }>;
  /**
   * Where playback starts in the track's own time, from its edit list: the encoder's delay
   * (B-frames, sound priming), the same in every part from one model.
   */
  mediaTime: number;
}

interface Part {
  ftyp: Uint8Array;
  moov: Uint8Array;
  movieTimescale: number;
  tracks: Track[];
  /** The span of the file that holds every sample. */
  dataStart: number;
  dataEnd: number;
}

function readTrack(moov: Uint8Array, trak: Box): Track {
  const mdia = child(moov, trak, 'mdia');
  const mdhd = mdia && child(moov, mdia, 'mdhd');
  const hdlr = mdia && child(moov, mdia, 'hdlr');
  const minf = mdia && child(moov, mdia, 'minf');
  const stbl = minf && child(moov, minf, 'stbl');
  if (!mdhd || !hdlr || !stbl) throw new Error('A track is missing its index');
  const r = new Reader(moov);
  let mediaTime = 0;
  const edts = child(moov, trak, 'edts');
  const elst = edts && child(moov, edts, 'elst');
  if (elst) {
    const el = elst.start + elst.headerSize;
    const v1 = r.u8(el) === 1;
    const size = v1 ? 20 : 12;
    for (let e = 0; e < r.u32(el + 4); e++) {
      const at = el + 8 + size * e;
      const time = v1 ? Number(new DataView(moov.buffer).getBigInt64(at + 8)) : r.i32(at + 4);
      // An empty edit (time -1) only delays the start; the first real one says where it is.
      if (time >= 0) {
        mediaTime = time;
        break;
      }
    }
  }
  const md = mdhd.start + mdhd.headerSize;
  const timescale = r.u8(md) === 1 ? r.u32(md + 20) : r.u32(md + 12);
  const handler = typeAt(moov, hdlr.start + hdlr.headerSize + 8);
  const find = (type: string) => child(moov, stbl, type);
  const stsd = find('stsd');
  const stts = find('stts');
  const stsc = find('stsc');
  const stsz = find('stsz');
  const stco = find('stco') ?? find('co64');
  if (!stsd || !stts || !stsc || !stsz || !stco) throw new Error('A track is missing a table');

  // Sample sizes.
  const sz = stsz.start + stsz.headerSize;
  const fixed = r.u32(sz + 4);
  const count = r.u32(sz + 8);
  const sizes = Array.from({ length: count }, (_, i) => fixed || r.u32(sz + 12 + 4 * i));

  // Sample durations.
  const durations: number[] = [];
  const tt = stts.start + stts.headerSize;
  for (let e = 0; e < r.u32(tt + 4); e++) {
    const n = r.u32(tt + 8 + 8 * e);
    const delta = r.u32(tt + 12 + 8 * e);
    for (let i = 0; i < n; i++) durations.push(delta);
  }
  if (durations.length !== count) throw new Error('A track has more times than samples');

  // Composition offsets.
  let offsets: number[] | null = null;
  const ctts = find('ctts');
  if (ctts) {
    offsets = [];
    const ct = ctts.start + ctts.headerSize;
    const signed = r.u8(ct) === 1;
    for (let e = 0; e < r.u32(ct + 4); e++) {
      const n = r.u32(ct + 8 + 8 * e);
      const v = signed ? r.i32(ct + 12 + 8 * e) : r.u32(ct + 12 + 8 * e);
      for (let i = 0; i < n; i++) offsets.push(v);
    }
    if (offsets.length !== count) throw new Error('A track has more offsets than samples');
  }

  // Sync samples.
  let syncs: number[] | null = null;
  const stss = find('stss');
  if (stss) {
    const ss = stss.start + stss.headerSize;
    syncs = Array.from({ length: r.u32(ss + 4) }, (_, i) => r.u32(ss + 8 + 4 * i));
  }

  // Chunks: where each starts, and how many samples each holds.
  const co = stco.start + stco.headerSize;
  const wide = stco.type === 'co64';
  const chunkCount = r.u32(co + 4);
  const starts = Array.from({ length: chunkCount }, (_, i) =>
    wide ? r.u64(co + 8 + 8 * i) : r.u32(co + 8 + 4 * i),
  );
  const sc = stsc.start + stsc.headerSize;
  const runs = Array.from({ length: r.u32(sc + 4) }, (_, e) => ({
    first: r.u32(sc + 8 + 12 * e),
    count: r.u32(sc + 12 + 12 * e),
    description: r.u32(sc + 16 + 12 * e),
  }));
  if (runs.some((run) => run.description !== 1)) {
    throw new Error('A track uses more than one sample description');
  }
  const chunks = starts.map((offset, i) => {
    const run = runs.filter((x) => x.first <= i + 1).at(-1);
    return { offset, count: run?.count ?? 0 };
  });
  if (chunks.reduce((s, c) => s + c.count, 0) !== count) {
    throw new Error('A track has chunks that do not add up to its samples');
  }
  return {
    handler,
    timescale,
    stsd: moov.slice(stsd.start, stsd.start + stsd.size),
    coding: codingOf(moov.slice(stsd.start, stsd.start + stsd.size)),
    sizes,
    durations,
    offsets,
    syncs,
    chunks,
    mediaTime,
  };
}

/** Skips an MPEG-4 descriptor's tag and its variable-length size; returns where its body starts. */
function descriptorBody(b: Uint8Array, at: number): { body: number; size: number } {
  let size = 0;
  let i = at + 1;
  for (let n = 0; n < 4; n++) {
    const byte = b[i++]!;
    size = (size << 7) | (byte & 0x7f);
    if (!(byte & 0x80)) break;
  }
  return { body: i, size };
}

/**
 * The coding of a track's samples, from its stsd box: each sample entry's kind, its size or
 * sound format, and its codec boxes. Bit rate notes (btrt, and the rates inside esds) are left
 * out: an encoder writes them per file, and they do not change how the samples decode.
 */
function codingOf(stsd: Uint8Array): string {
  const top: Box = { type: 'stsd', start: 0, size: stsd.length, headerSize: 8 };
  const hex = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
  // Entries start after the full box header and the entry count.
  const entries = boxesIn(stsd, top.headerSize + 8, stsd.length);
  return entries
    .map((e) => {
      const body = e.start + e.headerSize;
      // Visual entries hold 78 bytes before their boxes, sound entries 28.
      const visual = /^(avc|hvc|hev|vp0|av01|mp4v)/.test(e.type);
      const fixed = visual ? 78 : 28;
      const head = stsd.slice(body + 8, body + fixed);
      const inner = boxesIn(stsd, body + fixed, e.start + e.size)
        .filter((b) => b.type !== 'btrt')
        .map((b) => {
          const bytes = stsd.slice(b.start, b.start + b.size);
          if (b.type === 'esds') {
            // ES_Descriptor (tag 3) holds DecoderConfigDescriptor (tag 4): zero its buffer size
            // and its two bit rates.
            if (bytes[12] === 0x03) {
              const es = descriptorBody(bytes, 12);
              const flags = bytes[es.body + 2] ?? 0;
              let at = es.body + 3;
              if (flags & 0x80) at += 2; // depends on another stream
              if (flags & 0x40) at += 1 + (bytes[at] ?? 0); // a URL
              if (flags & 0x20) at += 2; // OCR stream
              if (bytes[at] === 0x04) {
                const d = descriptorBody(bytes, at);
                if (d.body + 13 <= bytes.length) bytes.fill(0, d.body + 2, d.body + 13);
              }
            }
          }
          return hex(bytes);
        });
      return `${e.type}:${hex(head)}:${inner.join(',')}`;
    })
    .join('|');
}

async function readPart(src: Source): Promise<Part> {
  const top = await topBoxes(src);
  if (top.some((b) => b.type === 'moof')) throw new Error('The part is fragmented');
  const ftypBox = top.find((b) => b.type === 'ftyp');
  const moovBox = top.find((b) => b.type === 'moov');
  if (!ftypBox || !moovBox) throw new Error('The part has no ftyp or moov box');
  const ftyp = await src.read(ftypBox.start, ftypBox.size);
  const moov = (await src.read(moovBox.start, moovBox.size)).slice();
  const root: Box = { type: 'moov', start: 0, size: moov.length, headerSize: moovBox.headerSize };
  const mvhd = child(moov, root, 'mvhd');
  if (!mvhd) throw new Error('The part has no mvhd box');
  const r = new Reader(moov);
  const mv = mvhd.start + mvhd.headerSize;
  const movieTimescale = r.u8(mv) === 1 ? r.u32(mv + 20) : r.u32(mv + 12);
  const tracks = children(moov, root)
    .filter((b) => b.type === 'trak')
    .map((trak) => readTrack(moov, trak));
  let dataStart = Infinity;
  let dataEnd = 0;
  for (const t of tracks) {
    let sample = 0;
    for (const c of t.chunks) {
      let length = 0;
      for (let i = 0; i < c.count; i++) length += t.sizes[sample++]!;
      if (c.count === 0) continue;
      dataStart = Math.min(dataStart, c.offset);
      dataEnd = Math.max(dataEnd, c.offset + length);
    }
  }
  if (!(dataEnd > dataStart) || dataEnd > src.size) throw new Error('The part has no samples');
  return { ftyp: ftyp.slice(), moov, movieTimescale, tracks, dataStart, dataEnd };
}

// ---- Writing boxes ----

class Writer {
  private chunks: number[] = [];
  u8(v: number) {
    this.chunks.push(v & 0xff);
    return this;
  }
  u16(v: number) {
    return this.u8(v >>> 8).u8(v);
  }
  u32(v: number) {
    return this.u8(v >>> 24)
      .u8(v >>> 16)
      .u8(v >>> 8)
      .u8(v);
  }
  u64(v: number) {
    return this.u32(Math.floor(v / 2 ** 32)).u32(v >>> 0);
  }
  bytes(b: Uint8Array) {
    for (const x of b) this.chunks.push(x);
    return this;
  }
  done() {
    return Uint8Array.from(this.chunks);
  }
}

function box(type: string, body: Uint8Array): Uint8Array {
  const out = new Uint8Array(8 + body.length);
  new DataView(out.buffer).setUint32(0, out.length);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(body, 8);
  return out;
}
const fullBox = (type: string, version: number, flags: number, body: Uint8Array) =>
  box(
    type,
    new Writer()
      .u8(version)
      .u8(flags >>> 16)
      .u16(flags)
      .bytes(body)
      .done(),
  );
const concat = (parts: Uint8Array[]) => {
  const out = new Uint8Array(parts.reduce((s, p) => s + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
};

/** Values as (count, value) runs, the way stts and ctts store them. */
function runsOf(values: readonly number[]): Array<[number, number]> {
  const runs: Array<[number, number]> = [];
  for (const v of values) {
    const last = runs.at(-1);
    if (last && last[1] === v) last[0] += 1;
    else runs.push([1, v]);
  }
  return runs;
}

/** The joined tables of one track, before the chunk offsets are known. */
interface Joined {
  durations: number[];
  offsets: number[] | null;
  sizes: number[];
  syncs: number[] | null;
  /** Per chunk: the part it comes from, its offset in that part, and its sample count. */
  chunks: Array<{ part: number; offset: number; count: number }>;
}

function sampleTable(t: Joined, chunkOffsets: readonly number[], wide: boolean): Uint8Array {
  const tables: Uint8Array[] = [];
  const stts = new Writer().u32(runsOf(t.durations).length);
  for (const [n, v] of runsOf(t.durations)) stts.u32(n).u32(v);
  tables.push(fullBox('stts', 0, 0, stts.done()));
  if (t.offsets) {
    const runs = runsOf(t.offsets);
    const signed = t.offsets.some((v) => v < 0);
    const w = new Writer().u32(runs.length);
    for (const [n, v] of runs) w.u32(n).u32(v >>> 0);
    tables.push(fullBox('ctts', signed ? 1 : 0, 0, w.done()));
  }
  if (t.syncs) {
    const w = new Writer().u32(t.syncs.length);
    for (const s of t.syncs) w.u32(s);
    tables.push(fullBox('stss', 0, 0, w.done()));
  }
  const stscRuns: Array<{ first: number; count: number }> = [];
  t.chunks.forEach((c, i) => {
    if (stscRuns.at(-1)?.count !== c.count) stscRuns.push({ first: i + 1, count: c.count });
  });
  const stsc = new Writer().u32(stscRuns.length);
  for (const run of stscRuns) stsc.u32(run.first).u32(run.count).u32(1);
  tables.push(fullBox('stsc', 0, 0, stsc.done()));
  const stsz = new Writer().u32(0).u32(t.sizes.length);
  for (const s of t.sizes) stsz.u32(s);
  tables.push(fullBox('stsz', 0, 0, stsz.done()));
  const co = new Writer().u32(chunkOffsets.length);
  for (const o of chunkOffsets) {
    if (wide) co.u64(o);
    else co.u32(o);
  }
  tables.push(fullBox(wide ? 'co64' : 'stco', 0, 0, co.done()));
  return concat(tables);
}

/** Sets the duration field of an mvhd, tkhd or mdhd box (version 0 or 1) in place. */
function setDuration(bytes: Uint8Array, b: Box, kind: 'mvhd' | 'tkhd' | 'mdhd', value: number) {
  const r = new Reader(bytes);
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const at = b.start + b.headerSize;
  const v1 = r.u8(at) === 1;
  // tkhd keeps a track id (and a reserved word) between the times and the duration.
  const offset = kind === 'tkhd' ? (v1 ? 28 : 20) : v1 ? 24 : 16;
  if (v1) view.setBigUint64(at + offset, BigInt(Math.round(value)));
  else view.setUint32(at + offset, Math.min(0xffffffff, Math.round(value)));
}

/** Rebuilds a box tree: containers are walked, stbl gets new tables, edit lists are dropped. */
interface TrakParts {
  stbl: (old: Uint8Array) => Uint8Array;
  /** The track's new edit list, or nothing. */
  edts: () => Uint8Array;
}

function rebuild(
  bytes: Uint8Array,
  b: Box,
  onTrak: (trakIndex: number) => TrakParts,
  state = { trak: -1 },
  current?: TrakParts,
): Uint8Array {
  if (b.type === 'edts') return current ? current.edts() : new Uint8Array(0);
  if (b.type === 'stbl' && current) {
    return box('stbl', current.stbl(bytes));
  }
  if (!CONTAINERS.has(b.type)) return bytes.slice(b.start, b.start + b.size);
  let here = current;
  if (b.type === 'trak') {
    state.trak += 1;
    here = onTrak(state.trak);
  }
  const inner = children(bytes, b).map((c) => rebuild(bytes, c, onTrak, state, here));
  return box(b.type, concat(inner));
}

// ---- The join ----

/**
 * Works out the joined file. Each part's tracks must match the first part's (same kinds, same
 * coding): otherwise the answer says why and nothing is joined.
 */
export async function joinPlan(sources: readonly Source[]): Promise<JoinPlan> {
  if (sources.length === 0) return { ok: false, reason: 'no parts' };
  let parts: Part[];
  try {
    parts = await Promise.all(sources.map(readPart));
  } catch (err) {
    return { ok: false, reason: err instanceof Error ? err.message : String(err) };
  }
  const first = parts[0]!;
  const videoIndex = first.tracks.findIndex((t) => t.handler === 'vide');
  if (videoIndex < 0) return { ok: false, reason: 'the first part has no picture' };
  for (const [p, part] of parts.entries()) {
    if (part.tracks.length !== first.tracks.length) {
      return { ok: false, reason: `part ${p + 1} has another number of tracks` };
    }
    for (const [i, t] of part.tracks.entries()) {
      const f = first.tracks[i]!;
      if (t.handler !== f.handler) return { ok: false, reason: `part ${p + 1} track ${i + 1}` };
      if (t.coding !== f.coding) {
        return { ok: false, reason: `part ${p + 1} is coded differently (track ${i + 1})` };
      }
    }
  }

  // Where each part starts, in seconds: the picture's length sets each part's length.
  const seconds = (t: Track, durations = t.durations) =>
    durations.reduce((s, d) => s + d, 0) / t.timescale;
  const partSeconds = parts.map((p) => seconds(p.tracks[videoIndex]!));

  const joined: Joined[] = first.tracks.map((ft, i) => {
    const out: Joined = {
      durations: [],
      offsets: parts.some((p) => p.tracks[i]!.offsets) ? [] : null,
      sizes: [],
      syncs: parts.some((p) => p.tracks[i]!.syncs) ? [] : null,
      chunks: [],
    };
    // How far this track has run, in its own time, against where the parts start.
    let elapsed = 0;
    let target = 0;
    parts.forEach((part, p) => {
      const t = part.tracks[i]!;
      const scale = ft.timescale / t.timescale;
      let durations = t.durations.map((d) => Math.max(1, Math.round(d * scale)));
      let count = durations.length;
      target += Math.round(partSeconds[p]! * ft.timescale);
      if (i !== videoIndex) {
        // Sound may run a frame or two past the picture: drop trailing frames while that brings
        // the sound's end nearer the picture's, so the parts never drift apart.
        let end = elapsed + durations.reduce((s, d) => s + d, 0);
        while (
          count > 1 &&
          Math.abs(end - durations[count - 1]! - target) < Math.abs(end - target)
        ) {
          end -= durations[count - 1]!;
          count -= 1;
        }
        durations = durations.slice(0, count);
      } else if (p < parts.length - 1) {
        // Ends exactly where the next part starts.
        const end = elapsed + durations.reduce((s, d) => s + d, 0);
        durations[count - 1] = Math.max(1, durations[count - 1]! + target - end);
      }
      const before = out.sizes.length;
      out.durations.push(...durations);
      elapsed += durations.reduce((s, d) => s + d, 0);
      out.sizes.push(...t.sizes.slice(0, count));
      if (out.offsets) {
        out.offsets.push(
          ...(t.offsets ?? new Array<number>(t.sizes.length).fill(0))
            .slice(0, count)
            .map((o) => Math.round(o * scale)),
        );
      }
      if (out.syncs) {
        const syncs = t.syncs ?? Array.from({ length: t.sizes.length }, (_, k) => k + 1);
        out.syncs.push(...syncs.filter((s) => s <= count).map((s) => s + before));
      }
      let left = count;
      for (const c of t.chunks) {
        if (left <= 0) break;
        const n = Math.min(c.count, left);
        left -= n;
        if (n > 0) out.chunks.push({ part: p, offset: c.offset, count: n });
      }
    });
    return out;
  });

  // Where each part's data lands in the joined file, once the header's size is known.
  const dataLengths = parts.map((p) => p.dataEnd - p.dataStart);
  const dataTotal = dataLengths.reduce((s, n) => s + n, 0);
  const longMdat = dataTotal + 8 > 0xffffffff;
  const build = (wide: boolean, base: number) => {
    const starts: number[] = [];
    dataLengths.reduce((at, n, p) => {
      starts[p] = at;
      return at + n;
    }, base);
    /** How long track k plays, in the movie's time: its samples, less the encoder's delay. */
    const shownOf = (k: number) =>
      Math.round(
        ((joined[k]!.durations.reduce((s, d) => s + d, 0) - first.tracks[k]!.mediaTime) /
          first.tracks[k]!.timescale) *
          first.movieTimescale,
      );
    const movieSeconds = Math.max(...joined.map((_, k) => shownOf(k))) / first.movieTimescale;
    const moov = first.moov;
    const root: Box = { type: 'moov', start: 0, size: moov.length, headerSize: 8 };
    const out = rebuild(moov, root, (k) => ({
      stbl: () => {
        const j = joined[k]!;
        const offsets = j.chunks.map((c) => c.offset - parts[c.part]!.dataStart + starts[c.part]!);
        return concat([first.tracks[k]!.stsd, sampleTable(j, offsets, wide)]);
      },
      edts: () => {
        const t = first.tracks[k]!;
        if (!t.mediaTime) return new Uint8Array(0);
        const shown = shownOf(k);
        const entry = new Writer().u32(1).u32(shown).u32(t.mediaTime).u16(1).u16(0).done();
        return box('edts', fullBox('elst', 0, 0, entry));
      },
    }));
    // The times in the headers.
    const top: Box = { type: 'moov', start: 0, size: out.length, headerSize: 8 };
    const mvhd = child(out, top, 'mvhd')!;
    setDuration(out, mvhd, 'mvhd', movieSeconds * first.movieTimescale);
    children(out, top)
      .filter((b) => b.type === 'trak')
      .forEach((trak, k) => {
        const own = joined[k]!.durations.reduce((s, d) => s + d, 0);
        const tkhd = child(out, trak, 'tkhd');
        if (tkhd) setDuration(out, tkhd, 'tkhd', shownOf(k));
        const mdia = child(out, trak, 'mdia');
        const mdhd = mdia && child(out, mdia, 'mdhd');
        if (mdhd) setDuration(out, mdhd, 'mdhd', own);
      });
    return { moov: out, seconds: movieSeconds };
  };

  const mdatHeader = longMdat ? 16 : 8;
  // The header's size does not depend on the offsets' values, only on their width.
  const sizing = build(true, 0);
  const total = first.ftyp.length + sizing.moov.length + mdatHeader + dataTotal;
  const wide = total > 0xffffffff;
  const header = wide ? sizing : build(false, 0);
  const base = first.ftyp.length + header.moov.length + mdatHeader;
  const final = build(wide, base);
  const mdat = longMdat
    ? new Writer()
        .u32(1)
        .bytes(new TextEncoder().encode('mdat'))
        .u64(dataTotal + 16)
        .done()
    : new Writer()
        .u32(dataTotal + 8)
        .bytes(new TextEncoder().encode('mdat'))
        .done();
  const head = concat([first.ftyp, final.moov, mdat]);
  return {
    ok: true,
    size: head.length + dataTotal,
    seconds: final.seconds,
    pieces: [
      { kind: 'bytes', bytes: head },
      ...parts.map((p, i): Piece => ({
        kind: 'range',
        part: i,
        offset: p.dataStart,
        length: dataLengths[i]!,
      })),
    ],
  };
}

/** The joined file as bytes (tests, and small files). */
export async function joinBytes(sources: readonly Source[]): Promise<Uint8Array | null> {
  const plan = await joinPlan(sources);
  if (!plan.ok) return null;
  const pieces = await Promise.all(
    plan.pieces.map((p) =>
      p.kind === 'bytes' ? p.bytes : sources[p.part]!.read(p.offset, p.length),
    ),
  );
  return concat(pieces);
}

/** Reads a joined (or any plain) MP4 back: per track, its kind, samples and seconds. */
export async function describe(src: Source) {
  const part = await readPart(src);
  return part.tracks.map((t) => ({
    handler: t.handler,
    samples: t.sizes.length,
    seconds: t.durations.reduce((s, d) => s + d, 0) / t.timescale,
  }));
}
