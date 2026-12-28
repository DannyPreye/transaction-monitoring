import { strToU8, ZipDeflate } from "fflate";

type Part = { name: Uint8Array; crc: number; size: number; packed: Uint8Array[]; packedSize: number };

/**
 * A ZIP file that is made a part at a time. What goes in is packed at once, so only the packed bytes are kept. The size
 * of each part stands in front of it, where every program looks. Writing it behind the part is easier, and allowed, but
 * some programs refuse such a file.
 */
export class Zipped {
  private readonly parts: Part[] = [];
  /** Starts a part. Give it all of its bytes, in as many pieces as you like, and say which is the last. */
  add(path: string): (bytes: Uint8Array | string, last?: boolean) => void {
    const file = new ZipDeflate(path, { level: 6 }),
      part: Part = { name: strToU8(path), crc: 0, size: 0, packed: [], packedSize: 0 };
    file.ondata = (error, bytes, last) => {
      if (error) throw error;
      part.packed.push(bytes);
      part.packedSize += bytes.length;
      if (last) [part.crc, part.size] = [file.crc, file.size];
    };
    this.parts.push(part);
    return (bytes, last = false) => file.push(typeof bytes === "string" ? strToU8(bytes) : bytes, last);
  }
  finish(at: Date): Uint8Array<ArrayBuffer> {
    const names = this.parts.reduce((a, p) => a + p.name.length, 0),
      all = new Uint8Array(this.parts.reduce((a, p) => a + p.packedSize, 0) + 76 * this.parts.length + 2 * names + 22),
      view = new DataView(all.buffer),
      time = (at.getUTCHours() << 11) | (at.getUTCMinutes() << 5) | (at.getUTCSeconds() >> 1),
      day = ((at.getUTCFullYear() - 1980) << 9) | ((at.getUTCMonth() + 1) << 5) | at.getUTCDate(),
      starts: number[] = [];
    let to = 0;
    const two = (n: number) => (view.setUint16(to, n, true), (to += 2)),
      four = (n: number) => (view.setUint32(to, n >>> 0, true), (to += 4)),
      put = (bytes: Uint8Array) => (all.set(bytes, to), (to += bytes.length)),
      /** What both headers of a part say about it. */
      facts = (p: Part) => {
        two(20); // the version that can read it
        two(0x800); // names are in UTF-8
        two(8); // packed with "deflate"
        two(time);
        two(day);
        four(p.crc);
        four(p.packedSize);
        four(p.size);
        two(p.name.length);
        two(0);
      };
    for (const p of this.parts) {
      starts.push(to);
      four(0x04034b50);
      facts(p);
      put(p.name);
      for (const bytes of p.packed) put(bytes);
      p.packed = [];
    }
    const list = to;
    for (const [i, p] of this.parts.entries()) {
      four(0x02014b50);
      two(20);
      facts(p);
      two(0);
      two(0);
      two(0);
      four(0);
      four(starts[i]);
      put(p.name);
    }
    const size = to - list;
    four(0x06054b50);
    four(0);
    two(this.parts.length);
    two(this.parts.length);
    four(size);
    four(list);
    two(0);
    return all;
  }
}
