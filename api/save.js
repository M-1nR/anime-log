import { verifyToken } from "./_verify.js";
import { redis, dataKey, backupDaily } from "./_store.js";

// 作品ごとに updatedAt が新しい方を残す（同じ・記録なしなら、今送られてきた方）
// 送られてきた内容で丸ごと上書きすると、開いたままの古い画面からの保存で、他の端末の新しい評価が消えるため
// newer: 送られてきた内容より新しかった（または含まれていなかった）作品。端末側に取り込んでもらう
function mergeSaved(current, incoming) {
  const merged = { ...incoming }, newer = {};
  for (const id of Object.keys(current)) {
    const c = current[id], i = incoming[id];
    if (!i || (c?.updatedAt ?? 0) > (i.updatedAt ?? 0)) merged[id] = newer[id] = c;
  }
  return { merged, newer };
}

export default async function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method not allowed" });
  }

  const token = req.body?.token;
  const data  = req.body?.data;

  const viewer = await verifyToken(token);
  if (!viewer) {
    return res.status(401).json({ error: "Invalid Annict token" });
  }

  if (typeof data !== "object" || data === null || Array.isArray(data)) {
    return res.status(400).json({ error: "Invalid data" });
  }

  try {
    // ユーザーIDをキーに丸ごと保存（@upstash/redis はオブジェクトをJSON化して保存）
    const key = dataKey(viewer.id);
    const current = (await redis.get(key)) ?? {};
    // バックアップを作れなくても、評価の保存は続ける
    await backupDaily(viewer.id, current).catch(e => console.error("backup failed:", e?.message));
    const { merged, newer } = mergeSaved(current, data);
    await redis.set(key, merged);
    return res.status(200).json({ ok: true, newer });
  } catch (e) {
    return res.status(500).json({ error: "Failed to save data" });
  }
}
