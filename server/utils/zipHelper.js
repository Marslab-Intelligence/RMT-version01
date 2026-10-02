import zlib from 'zlib';

// Precomputed CRC32 table
const crcTable = new Uint32Array(256);
for (let n = 0; n < 256; n++) {
  let c = n;
  for (let k = 0; k < 8; k++) {
    c = ((c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1));
  }
  crcTable[n] = c >>> 0;
}

export function crc32(buf) {
  let c = 0xFFFFFFFF;
  for (let i = 0; i < buf.length; i++) {
    c = (c >>> 8) ^ crcTable[(c ^ buf[i]) & 0xFF];
  }
  return (c ^ 0xFFFFFFFF) >>> 0;
}

/**
 * Creates a standard ZIP archive Buffer from a dictionary of filenames to Buffer/String contents.
 * Uses DEFLATE compression via Node's native zlib.
 * @param {Record<string, Buffer|string>} files
 * @returns {Buffer}
 */
export function createZip(files) {
  const localHeaders = [];
  const centralHeaders = [];
  let offset = 0;

  const now = new Date();
  const time = ((now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1)) & 0xFFFF;
  const date = (((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate()) & 0xFFFF;

  for (const [filename, content] of Object.entries(files)) {
    const rawData = Buffer.isBuffer(content) ? content : Buffer.from(content, 'utf8');
    const nameBuf = Buffer.from(filename, 'utf8');
    const checksum = crc32(rawData);
    const compressed = zlib.deflateRawSync(rawData);

    // Local file header (30 bytes + nameBuf.length)
    const localHeader = Buffer.alloc(30 + nameBuf.length);
    localHeader.writeUInt32LE(0x04034b50, 0);   // Local file header signature
    localHeader.writeUInt16LE(20, 4);           // Version needed to extract (2.0)
    localHeader.writeUInt16LE(0, 6);            // General purpose bit flag
    localHeader.writeUInt16LE(8, 8);            // Compression method (8 = Deflate)
    localHeader.writeUInt16LE(time, 10);        // Last mod file time
    localHeader.writeUInt16LE(date, 12);        // Last mod file date
    localHeader.writeUInt32LE(checksum, 14);    // CRC-32
    localHeader.writeUInt32LE(compressed.length, 18); // Compressed size
    localHeader.writeUInt32LE(rawData.length, 22);    // Uncompressed size
    localHeader.writeUInt16LE(nameBuf.length, 26);    // File name length
    localHeader.writeUInt16LE(0, 28);           // Extra field length
    nameBuf.copy(localHeader, 30);

    // Central directory header (46 bytes + nameBuf.length)
    const centralHeader = Buffer.alloc(46 + nameBuf.length);
    centralHeader.writeUInt32LE(0x02014b50, 0); // Central directory signature
    centralHeader.writeUInt16LE(20, 4);         // Version made by
    centralHeader.writeUInt16LE(20, 6);         // Version needed to extract
    centralHeader.writeUInt16LE(0, 8);          // General purpose bit flag
    centralHeader.writeUInt16LE(8, 10);         // Compression method (8 = Deflate)
    centralHeader.writeUInt16LE(time, 12);      // Last mod file time
    centralHeader.writeUInt16LE(date, 14);      // Last mod file date
    centralHeader.writeUInt32LE(checksum, 16);  // CRC-32
    centralHeader.writeUInt32LE(compressed.length, 20); // Compressed size
    centralHeader.writeUInt32LE(rawData.length, 24);    // Uncompressed size
    centralHeader.writeUInt16LE(nameBuf.length, 28);    // File name length
    centralHeader.writeUInt16LE(0, 30);         // Extra field length
    centralHeader.writeUInt16LE(0, 32);         // File comment length
    centralHeader.writeUInt16LE(0, 34);         // Disk number start
    centralHeader.writeUInt16LE(0, 36);         // Internal file attributes
    centralHeader.writeUInt32LE(0, 38);         // External file attributes
    centralHeader.writeUInt32LE(offset, 42);    // Relative offset of local header
    nameBuf.copy(centralHeader, 46);

    localHeaders.push(localHeader, compressed);
    centralHeaders.push(centralHeader);

    offset += localHeader.length + compressed.length;
  }

  const centralDirOffset = offset;
  const centralDir = Buffer.concat(centralHeaders);
  const centralDirSize = centralDir.length;
  const totalEntries = Object.keys(files).length;

  // End of central directory record (22 bytes)
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);            // Signature
  eocd.writeUInt16LE(0, 4);                     // Number of this disk
  eocd.writeUInt16LE(0, 6);                     // Disk where central directory starts
  eocd.writeUInt16LE(totalEntries, 8);          // Number of central directory records on this disk
  eocd.writeUInt16LE(totalEntries, 10);         // Total number of central directory records
  eocd.writeUInt32LE(centralDirSize, 12);       // Size of central directory
  eocd.writeUInt32LE(centralDirOffset, 16);     // Offset of start of central directory
  eocd.writeUInt16LE(0, 20);                    // Comment length

  return Buffer.concat([...localHeaders, centralDir, eocd]);
}
