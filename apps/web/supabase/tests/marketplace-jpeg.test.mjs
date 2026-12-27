import assert from "node:assert/strict";
import test from "node:test";
import { cleanJpeg } from "../functions/marketplace-pilot/clean-jpeg.mjs";

// Pillow-encoded 19x17 grayscale and RGB gradients, with restart intervals.
const baseline = Buffer.from(
  "/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAUDBAQEAwUEBAQFBQUGBwwIBwcHBw8LCwkMEQ8SEhEPERETFhwXExQaFRERGCEYGh0dHx8fExciJCIeJBweHx7/wAALCAARABMBAREA/8QAFgABAQEAAAAAAAAAAAAAAAAACAYH/8QAKRAAAAMHAgUFAAAAAAAAAAAAAQURAAIDBAYHFBITIiMxQ4E1QVFhcv/dAAQAA//aAAgBAQAAPwAjFRflJwqrVpVReUnKVfpqKFa/VDB7H6h8N//QOduS/K2+FVRknbmi8rb5Sqns2lTkjQBLMCWHdYUyWT8F13dlZw0gQYsPUAPBqceeAQV0QEFDoIC3/9HDLPdnwzNs92fDAIq9Ogflv//Z",
  "base64",
);
const progressive = Buffer.from(
  "/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAUDBAQEAwUEBAQFBQUGBwwIBwcHBw8LCwkMEQ8SEhEPERETFhwXExQaFRERGCEYGh0dHx8fExciJCIeJBweHx7/2wBDAQUFBQcGBw4ICA4eFBEUHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh4eHh7/wgARCAARABMDASIAAhEBAxEB/8QAFwABAQEBAAAAAAAAAAAAAAAAAAUGB//EABkBAAIDAQAAAAAAAAAAAAAAAAIHAwQFBv/dAAQAA//aAAwDAQACEAMQAAAB53ZvX80Ms3g+umaAoKb/0NyFzP8A/8QAHBAAAwABBQAAAAAAAAAAAAAAAAMEAQITITEy/9oACAEBAAEFAkzCZTEnH//QRMIlNjQf/9GcV4x1/8QAGhEAAgIDAAAAAAAAAAAAAAAAAAUBEQIhMf/aAAgBAwEBPwFY3qtkOMqFvYP/0IP/xAAeEQACAQMFAAAAAAAAAAAAAAAAAQIDBDETJDNxkf/aAAgBAgEBPwGjPXNqs1I+osuJ9H//0Fg//8QAGBABAQEBAQAAAAAAAAAAAAAAADEQAXH/2gAIAQEABj8CiI//0Imf/9F3zP/EABoQAQACAwEAAAAAAAAAAAAAAAABMREhoUH/2gAIAQEAAT8hpKTSP//QrKyIoxnj/9Hw6Ct//9oADAMBAAIAAwAAABBY8L//0P8A/8QAGBEAAgMAAAAAAAAAAAAAAAAAADEBEBH/2gAIAQMBAT8QMZDqf//QSD//xAAbEQACAQUAAAAAAAAAAAAAAAAAARExQaGx8P/aAAgBAgEBPxAzmhB9XM9o/9Ckf//EAB0QAAICAQUAAAAAAAAAAAAAAAABEdFRQYGRofD/2gAIAQEAAT8QloJaTaGD/9CWglpFlklLRmuUf//RLwMHUP/Z",
  "base64",
);

const prefix = "data:image/jpeg;base64,";
const uri = (bytes) => prefix + bytes.toString("base64");
const clean = (bytes) => cleanJpeg(uri(bytes));
const insert = (bytes, pos, extra) =>
  Buffer.concat([bytes.subarray(0, pos), extra, bytes.subarray(pos)]);

function segment(marker, data) {
  const length = data.length + 2;
  return Buffer.concat([Buffer.from([255, marker, length >> 8, length]), data]);
}

test("removes every APP and COM segment, even between scans, without changing image data", () => {
  for (const input of [baseline, progressive]) {
    const stripped = Buffer.concat([input.subarray(0, 2), input.subarray(20)]); // No JFIF.
    let marked = insert(
      input,
      2,
      segment(0xe1, Buffer.from("Exif\0\0GPSLocation")),
    );
    for (let m = 0xe0; m <= 0xef; m++) {
      marked = insert(
        marked,
        2,
        segment(m, Buffer.from([255, 217, 255, 216, 255, 218])),
      );
    }
    marked = insert(
      marked,
      marked.lastIndexOf(Buffer.from([255, 218])),
      segment(0xfe, Buffer.from("private text")),
    );
    marked = insert(
      marked,
      marked.length - 2,
      segment(0xe2, Buffer.from("ICC_PROFILE")),
    );
    const result = clean(marked);
    assert.ok(result instanceof Uint8Array);
    assert.deepEqual(Buffer.from(result.buffer), stripped);
    assert.deepEqual(clean(stripped), result);
  }
});

test("requires a canonical JPEG data URI", () => {
  const valid = uri(baseline);
  for (const input of [
    undefined,
    null,
    {},
    123,
    baseline,
    "",
    prefix,
    valid.slice(prefix.length),
    valid.replace("jpeg", "png"),
    valid.replace("jpeg", "jpg"),
    valid + "\n",
    prefix + "%%%=",
    prefix + "SGVsbG8=",
    prefix + "/9j/2Q==",
    valid + "==",
  ])
    assert.equal(cleanJpeg(input), null);
});

test("bounds the original bytes including discarded metadata", () => {
  const parts = [baseline.subarray(0, 2)];
  let remaining = 1024 * 1024 - baseline.length;
  while (remaining) {
    const size = Math.min(remaining, 65537);
    parts.push(segment(0xe1, Buffer.alloc(size - 4)));
    remaining -= size;
  }
  parts.push(baseline.subarray(2));
  const exact = Buffer.concat(parts);
  assert.equal(exact.length, 1024 * 1024);
  assert.deepEqual(clean(exact), clean(baseline));
  assert.equal(clean(insert(exact, 2, Buffer.of(255))), null); // Valid marker padding, over limit.
  assert.equal(cleanJpeg(uri(exact).replace(/==$/, "")), null);
});

test("rejects bad marker lengths, tables, frame dimensions, references and restart order", () => {
  for (const [marker, offset, value] of [
    [0xe0, 2, 65535],
    [0xe0, 2, 1],
    [0xdb, 2, 66],
    [0xdb, 5, 0],
    [0xc4, 5, 2],
    [0xc0, 4, 12],
    [0xc0, 5, 0],
    [0xc0, 7, 0],
    [0xc0, 5, 2049],
    [0xc0, 7, 2049],
    [0xc0, 11, 0],
    [0xc0, 12, 3],
    [0xda, 4, 0],
    [0xda, 5, 9],
    [0xda, 6, 0x22],
    [0xdd, 4, 0],
    [0xd0, 1, 0xd1],
    [0xd1, 1, 0],
    [0xda, 8, 62],
  ]) {
    const copy = Buffer.from(baseline);
    const pos = copy.indexOf(Buffer.from([255, marker])) + offset;
    if (
      offset === 2 ||
      (marker === 0xc0 && [5, 7].includes(offset)) ||
      marker === 0xdd
    )
      copy.writeUInt16BE(value, pos);
    else copy[pos] = value;
    assert.equal(clean(copy), null, [marker, offset, value].join("/"));
  }
});

test("rejects truncated scans, unrecognized markers, duplicate frames and trailing data", () => {
  for (const input of [baseline, progressive]) {
    for (let i = 0; i < input.length; i++)
      assert.equal(clean(input.subarray(0, i)), null);
    const scan = input.indexOf(Buffer.from([255, 218]));
    const payload = scan + 2 + input.readUInt16BE(scan + 2);
    const frame = input.indexOf(
      Buffer.from([255, input === baseline ? 192 : 194]),
    );
    for (const bad of [
      insert(input, 2, Buffer.from([255, 216])),
      insert(input, 2, segment(0xc8, Buffer.from("bad"))),
      insert(
        input,
        frame,
        input.subarray(frame, frame + 2 + input.readUInt16BE(frame + 2)),
      ),
      insert(input, payload, Buffer.from([255, 217])),
      insert(input, input.length - 2, Buffer.from("extra")),
      Buffer.concat([input, Buffer.of(0)]),
      Buffer.concat([input, input]),
      Buffer.concat([input.subarray(0, input.length - 3), Buffer.of(255, 217)]),
    ])
      assert.equal(clean(bad), null);
  }
});
