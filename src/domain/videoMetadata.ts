/**
 * Privacy scrub of uploaded MP4 / MOV videos (ISO base media and QuickTime files). Pure TypeScript.
 *
 * Phone recordings carry metadata in `udta` and `meta` boxes: the recording GPS location
 * (QuickTime `com.apple.quicktime.location.ISO6709`, the `©xyz` atom), the device make and
 * model, software and tags; XMP packets live in `uuid` boxes. Demos are public, so those boxes
 * are turned into `free` boxes of the same size with zeroed contents. Nothing moves: chunk
 * offsets (stco / co64) stay valid and the video plays exactly as before, with no re-encoding.
 *
 * Scrubbed: such boxes at the top level, under `moov` and under each `trak`.
 */

export interface BoxHeader {
  type: string;
  /** 8, or 16 with a 64-bit size. */
  headerSize: number;
  /** Whole box, header included. */
  size: number;
}

/** Boxes whose children are scrubbed too. */
const CONTAINERS = new Set(["moov", "trak"]);
/** User metadata boxes (location, device, tags). */
const METADATA_TYPES = new Set(["udta", "meta"]);
/** `uuid` user type of an XMP packet. */
const XMP_UUID = "be7acfcb97a942e89c71999491e3afac";

const FREE = [0x66, 0x72, 0x65, 0x65]; // "free"

const fourCc = (bytes: Uint8Array, at: number) => String.fromCharCode(bytes[at]!, bytes[at + 1]!, bytes[at + 2]!, bytes[at + 3]!);

/**
 * Header of the box starting at `offset` of `bytes`, where the enclosing container ends
 * `available` bytes after `offset`. Size 0 means "up to the end of the container", size 1 a
 * 64-bit size. Null when the header is incomplete or the box does not fit.
 */
export function readBoxHeader(bytes: Uint8Array, offset: number, available: number): BoxHeader | null {
  if (available < 8 || bytes.length < offset + 8) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const size32 = view.getUint32(offset);
  const type = fourCc(bytes, offset + 4);
  let headerSize = 8;
  let size = size32;
  if (size32 === 1) {
    if (bytes.length < offset + 16) return null;
    const large = view.getBigUint64(offset + 8);
    if (large > BigInt(Number.MAX_SAFE_INTEGER)) return null;
    size = Number(large);
    headerSize = 16;
  } else if (size32 === 0) {
    size = available;
  }
  if (size < headerSize || size > available) return null;
  return { type, headerSize, size };
}

/** True for a box that only carries user metadata (needs the 16-byte user type of a `uuid` box in `bytes`). */
export function isMetadataBox(bytes: Uint8Array, offset: number, header: BoxHeader): boolean {
  if (METADATA_TYPES.has(header.type)) return true;
  if (header.type !== "uuid" || header.size < header.headerSize + 16) return false;
  const start = offset + header.headerSize;
  if (bytes.length < start + 16) return false;
  return Array.from(bytes.subarray(start, start + 16), (b) => b.toString(16).padStart(2, "0")).join("") === XMP_UUID;
}

/** Turns the box at `offset` into a `free` box of the same size with zeroed contents (in place). */
export function neutralizeBox(bytes: Uint8Array, offset: number, header: BoxHeader): void {
  bytes.set(FREE, offset + 4);
  bytes.fill(0, offset + header.headerSize, offset + header.size);
}

/**
 * Scrubs the children of a container occupying [start, end) of `bytes` (e.g. a whole `moov`
 * box's payload), descending into `moov` and `trak`. Returns how many boxes were neutralized,
 * or null when the structure is malformed (a child does not fit).
 */
export function scrubMetadataBoxes(bytes: Uint8Array, start: number, end: number): number | null {
  let count = 0;
  let offset = start;
  // Fewer than 8 trailing bytes cannot hold a box (some writers pad containers with zeros).
  while (end - offset >= 8) {
    const header = readBoxHeader(bytes, offset, end - offset);
    if (!header) return null;
    if (isMetadataBox(bytes, offset, header)) {
      neutralizeBox(bytes, offset, header);
      count++;
    } else if (CONTAINERS.has(header.type)) {
      const inner = scrubMetadataBoxes(bytes, offset + header.headerSize, offset + header.size);
      if (inner === null) return null;
      count += inner;
    }
    offset += header.size;
  }
  return count;
}
