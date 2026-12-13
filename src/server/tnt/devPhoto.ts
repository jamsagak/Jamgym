/**
 * DEVELOPMENT-ONLY synthetic member photo for the fake TNT: a generated PNG (flat
 * background, a head and shoulders silhouette). Not a real person: just shapes.
 */
import { crc32, deflateSync } from "node:zlib";

function chunk(type: string, data: Buffer): Buffer {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([length, body, crc]);
}

type Rgb = readonly [number, number, number];

/** A `size`×`size` RGB PNG of a silhouette on `background`. */
export function syntheticPortraitPng(size = 240, background: Rgb = [92, 110, 130], figure: Rgb = [226, 230, 236]): Uint8Array {
  const rows: Buffer[] = [];
  const headX = size / 2;
  const headY = size * 0.4;
  const headR = size * 0.18;
  const shoulderY = size * 0.98;
  const shoulderRx = size * 0.36;
  const shoulderRy = size * 0.32;
  for (let y = 0; y < size; y += 1) {
    const row = Buffer.alloc(1 + size * 3);
    row[0] = 0; // filter: none
    for (let x = 0; x < size; x += 1) {
      const inHead = (x - headX) ** 2 + (y - headY) ** 2 <= headR ** 2;
      const inShoulders = ((x - headX) / shoulderRx) ** 2 + ((y - shoulderY) / shoulderRy) ** 2 <= 1;
      const [r, g, b] = inHead || inShoulders ? figure : background;
      row[1 + x * 3] = r;
      row[2 + x * 3] = g;
      row[3 + x * 3] = b;
    }
    rows.push(row);
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  header[8] = 8; // bit depth
  header[9] = 2; // colour type: RGB
  const png = Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", header),
    chunk("IDAT", deflateSync(Buffer.concat(rows))),
    chunk("IEND", Buffer.alloc(0)),
  ]);
  return new Uint8Array(png);
}
