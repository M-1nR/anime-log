// 画像プロキシ: CORS非対応の外部画像を自ドメイン経由で取得する
// Canvas出力（toDataURL）はCORSヘッダー付きの画像しか扱えないため、
// AniList以外の画像（Annict REST/OGP由来の外部サイト画像）はここを経由する
// 自ドメインから返すので、通すのは下の普通の画像形式だけにする（SVGなどは通さない）。
// 相手サーバーが名乗る種類ではなく中身の先頭で判定する

const MAX_BYTES = 4 * 1024 * 1024; // Vercelの応答の上限（4.5MB）より少し小さくする
const TIMEOUT_MS = 10000;

function imageType(buf) {
  const ascii = (from, to) => buf.toString("latin1", from, to);
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return "image/jpeg";
  if (ascii(0, 8) === "\x89PNG\r\n\x1a\n") return "image/png";
  if (ascii(0, 6) === "GIF87a" || ascii(0, 6) === "GIF89a") return "image/gif";
  if (ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP") return "image/webp";
  if (ascii(4, 12) === "ftypavif" || ascii(4, 12) === "ftypavis") return "image/avif";
  return null;
}

// 上限を超えた時点で読み込みをやめ、nullを返す
async function readLimited(r) {
  if (Number(r.headers.get("content-length")) > MAX_BYTES) return null;
  const chunks = [];
  let size = 0;
  for await (const chunk of r.body ?? []) {
    size += chunk.length;
    if (size > MAX_BYTES) return null;
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

export default async function handler(req, res) {
  // どの応答も、直接開かれた時にページやスクリプトとして動かないようにする
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Content-Security-Policy", "default-src 'none'; sandbox");

  const url = req.query?.url;
  if (!url || typeof url !== "string") {
    return res.status(400).send("Missing url");
  }
  let parsed;
  try { parsed = new URL(url); } catch { return res.status(400).send("Invalid url"); }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    return res.status(400).send("Invalid protocol");
  }

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const r = await fetch(url, {
      headers: { "User-Agent": "Mozilla/5.0 (compatible; AnimeLog/1.0)" },
      signal: ctrl.signal,
    });
    if (!r.ok) return res.status(502).send("Fetch failed");

    const buf = await readLimited(r);
    if (!buf) return res.status(413).send("Image too large");
    const type = imageType(buf);
    if (!type) return res.status(415).send("Unsupported image type");

    res.setHeader("Content-Type", type);
    res.setHeader("Access-Control-Allow-Origin", "*");
    // 1日エッジキャッシュで外部サイトへの負荷を抑える
    res.setHeader("Cache-Control", "s-maxage=86400, stale-while-revalidate=604800");
    return res.status(200).send(buf);
  } catch {
    return res.status(502).send("Fetch error");
  } finally {
    clearTimeout(timer);
    ctrl.abort(); // 途中でやめた時に、残りの受信も止める
  }
}
