const prefix = "data:image/jpeg;base64,";
const maxBytes = 1024 * 1024;

function check(ok) {
  if (!ok) throw new Error("invalid JPEG");
}

// Decode canonical Huffman codes just far enough to verify each block. No
// pixel buffer, inverse transform or lossy re-encoding is needed.
function huffman(bytes, start, end, ac) {
  check(start + 16 <= end);
  const limit = [],
    base = [];
  let count = 0,
    code = 0;
  const values = start + 16;
  for (let bits = 1; bits <= 16; bits++) {
    const n = bytes[start++];
    base.push(count - code);
    count += n;
    code += n;
    check(code < 1 << bits); // No oversubscription or all-ones code.
    limit.push(code);
    code *= 2;
  }
  check(count > 0 && count <= 256 && values + count <= end);
  const symbols = bytes.slice(values, values + count);
  for (const s of symbols) check(ac ? (s & 15) <= 10 : s <= 11);
  return { limit, base, symbols };
}

function scan(bytes, pos, parts, mcus, first, last, high, restart) {
  let current = 0,
    left = 0,
    eob = 0,
    sequence = 0;
  function read(bits) {
    let value = 0;
    while (bits-- > 0) {
      if (!left) {
        check(pos < bytes.length);
        current = bytes[pos++];
        if (current === 255) check(bytes[pos++] === 0); // Stuffed data byte.
        left = 8;
      }
      value = value * 2 + ((current >> --left) & 1);
    }
    return value;
  }
  function symbol(table) {
    let code = 0;
    for (let i = 0; i < 16; i++) {
      code = 2 * code + read(1);
      if (code < table.limit[i]) return table.symbols[table.base[i] + code];
    }
    throw new Error("invalid code");
  }
  function align() {
    const mask = (1 << left) - 1;
    check(!eob && (current & mask) === mask);
    left = 0;
  }
  const interleaved = parts.length > 1;
  const units = interleaved ? mcus : parts[0].component.blocks;
  for (let unit = 0; unit < units; unit++) {
    if (unit && restart && unit % restart === 0) {
      align();
      check(bytes[pos++] === 255);
      while (bytes[pos] === 255) pos++;
      check(bytes[pos++] === 0xd0 + (sequence++ % 8));
    }
    for (const { component, dc, ac } of parts) {
      const count = interleaved ? component.samples : 1;
      for (let b = 0; b < count; b++) {
        if (!first) {
          read(high ? 1 : symbol(dc));
          if (!last) continue;
        }
        // Progressive AC refinement carries one extra bit for every previously
        // nonzero coefficient, even in a run of otherwise empty blocks.
        const used = component.used;
        const offset = unit * 64;
        let k = first || 1;
        while (k <= last && !eob) {
          const s = symbol(ac);
          let zeros = s >> 4;
          const size = s & 15;
          if (!size && zeros < 15) {
            check(first || !zeros);
            eob = (1 << zeros) + read(zeros);
            break;
          }
          if (high && size) {
            check(size === 1);
            read(1);
          }
          while (k <= last) {
            if (high && used[offset + k]) read(1);
            else if (zeros) zeros--;
            else break;
            k++;
          }
          check(k <= last);
          if (size) {
            if (!high) read(size);
            if (first) used[offset + k] = 1;
          }
          k++;
        }
        if (eob) {
          if (high) for (; k <= last; k++) if (used[offset + k]) read(1);
          eob--;
        }
      }
    }
  }
  align();
  return pos;
}

// Accept the 8-bit grayscale and colour JPEGs used by the mobile encoder.
// Keep only coding segments and validated scans. APP0–APP15 and COM may
// include EXIF/GPS, XMP, profiles, thumbnails or arbitrary private text.
function strip(bytes) {
  const word = (p) => bytes[p] * 256 + bytes[p + 1];
  check(word(0) === 0xffd8);
  const components = new Map(),
    quant = new Set(),
    tables = new Map();
  let scans = 0,
    pos = 2,
    out = 2,
    progressive = false,
    mcus = 0,
    restart = 0;
  while (pos < bytes.length) {
    check(bytes[pos++] === 255);
    while (bytes[pos] === 255) pos++;
    const begin = pos - 1;
    const marker = bytes[pos++];
    if (marker === 0xd9) {
      check(pos === bytes.length && components.size);
      for (const c of components.values()) check(c.level[0] >= 0);
      bytes.copyWithin(out, begin, pos);
      return bytes.slice(0, out + 2);
    }
    const end = pos + word(pos);
    pos += 2;
    check(pos <= end && end <= bytes.length);
    if ((marker >= 0xe0 && marker <= 0xef) || marker === 0xfe) {
      pos = end;
      continue;
    }
    check(pos < end);
    if (marker === 0xdb) {
      // Quantization tables.
      while (pos < end) {
        const id = bytes[pos++];
        check(id < 4 && pos + 64 <= end);
        quant.add(id);
        for (let i = 0; i < 64; i++) check(bytes[pos++]);
      }
    } else if (marker === 0xc4) {
      while (pos < end) {
        const id = bytes[pos++];
        check(!(id & ~0x13));
        const table = huffman(bytes, pos, end, id >= 16);
        tables.set(id, table);
        pos += 16 + table.symbols.length;
      }
    } else if (marker === 0xdd) {
      check(end === pos + 2);
      restart = word(pos);
      pos = end;
    } else if (marker === 0xc0 || marker === 0xc2) {
      check(!components.size && bytes[pos] === 8);
      progressive = marker === 0xc2;
      const height = word(pos + 1),
        width = word(pos + 3),
        n = bytes[pos + 5];
      check(height && height <= 2048 && width && width <= 2048);
      check((n === 1 || n === 3) && pos + 6 + 3 * n === end);
      pos += 6;
      let maxH = 0,
        maxV = 0,
        total = 0;
      while (pos < end) {
        const id = bytes[pos++],
          hv = bytes[pos++],
          q = bytes[pos++];
        const h = hv >> 4,
          v = hv & 15;
        check(!components.has(id) && q < 4 && h && h <= 4 && v && v <= 4);
        total += h * v;
        maxH = Math.max(maxH, h);
        maxV = Math.max(maxV, v);
        components.set(id, {
          h,
          v,
          q,
          samples: h * v,
          level: new Int8Array(64).fill(-1),
        });
      }
      check(total <= 10);
      mcus = Math.ceil(width / (8 * maxH)) * Math.ceil(height / (8 * maxV));
      for (const c of components.values()) {
        c.blocks =
          Math.ceil((width * c.h) / (8 * maxH)) *
          Math.ceil((height * c.v) / (8 * maxV));
        if (progressive) c.used = new Uint8Array(c.blocks * 64);
      }
    } else if (marker === 0xda) {
      // A tiny progressive scan can describe thousands of empty blocks.
      // Limit repeated passes over the image as well as the byte count.
      check(++scans <= 64);
      const n = bytes[pos++];
      check(n && n <= components.size && pos + 2 * n + 3 === end);
      const first = bytes[end - 3],
        last = bytes[end - 2];
      const high = bytes[end - 1] >> 4,
        low = bytes[end - 1] & 15;
      if (progressive) {
        check(first ? n === 1 && first <= last && last <= 63 : last === 0);
        check(low <= 13 && high <= 13 && (!high || high === low + 1));
      } else check(!first && last === 63 && !high && !low);
      const parts = [];
      for (let i = 0; i < n; i++) {
        const c = components.get(bytes[pos++]),
          ids = bytes[pos++];
        check(c && quant.has(c.q) && !(ids & ~0x33));
        if (first) check(c.level[0] >= 0 && !(ids >> 4));
        if (!last) check(!(ids & 15));
        const dc = tables.get(ids >> 4),
          ac = tables.get(16 + (ids & 15));
        check((first || high || dc) && (!last || ac));
        for (let k = first; k <= last; k++) {
          check(c.level[k] === (high || -1));
          c.level[k] = low;
        }
        parts.push({ component: c, dc, ac });
      }
      pos = scan(bytes, end, parts, mcus, first, last, high, restart);
    } else return null;
    bytes.copyWithin(out, begin, pos);
    out += pos - begin;
  }
  return null;
}

export function cleanJpeg(dataUri) {
  if (
    typeof dataUri !== "string" ||
    !dataUri.startsWith(prefix) ||
    dataUri.length > prefix.length + 4 * Math.ceil(maxBytes / 3)
  )
    return null;
  try {
    const encoded = dataUri.slice(prefix.length);
    const binary = atob(encoded);
    if (binary.length > maxBytes || btoa(binary) !== encoded) return null;
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < bytes.length; i++) bytes[i] = binary.charCodeAt(i);
    return strip(bytes);
  } catch {
    return null;
  }
}
