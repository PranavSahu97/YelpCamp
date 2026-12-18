"use strict";

// Image storage. Local disk by default; swap save()/remove() to move to S3/Cloudinary.
const fs = require("node:fs/promises");
const path = require("node:path");
const crypto = require("node:crypto");

const UPLOAD_DIR = process.env.UPLOAD_DIR || path.join(__dirname, "..", "uploads");
const URL_PREFIX = "/uploads/";
const FILE_RE = /^[a-f0-9]{32}\.(jpg|png|gif|webp)$/;

class UploadError extends Error {}

// Decide the type from the file's magic bytes, never from the client-supplied name/MIME type.
function detectExtension(buf) {
    if (buf.length < 12) return null;
    if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return "jpg";
    if (buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "png";
    const head = buf.subarray(0, 6).toString("latin1");
    if (head === "GIF87a" || head === "GIF89a") return "gif";
    if (buf.subarray(0, 4).toString("latin1") === "RIFF" && buf.subarray(8, 12).toString("latin1") === "WEBP") return "webp";
    return null;
}

async function save(buffer) {
    const ext = detectExtension(buffer);
    if (!ext) throw new UploadError("Image must be a JPEG, PNG, GIF or WebP file");
    const name = crypto.randomBytes(16).toString("hex") + "." + ext;
    await fs.mkdir(UPLOAD_DIR, { recursive: true });
    await fs.writeFile(path.join(UPLOAD_DIR, name), buffer, { flag: "wx" });
    return URL_PREFIX + name;
}

async function remove(url) {
    if (typeof url !== "string" || !url.startsWith(URL_PREFIX)) return;
    const name = url.slice(URL_PREFIX.length);
    if (!FILE_RE.test(name)) return;
    try {
        await fs.unlink(path.join(UPLOAD_DIR, name));
    } catch (err) {
        if (err.code !== "ENOENT") throw err;
    }
}

module.exports = { save, remove, detectExtension, UploadError, UPLOAD_DIR, URL_PREFIX, FILE_RE };
