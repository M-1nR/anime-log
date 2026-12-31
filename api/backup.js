import { verifyToken } from "./_verify.js";
import { redis, dataKey, backupKey, countRated, createBackup, listBackups } from "./_store.js";

// 戻した内容を最新として扱うため、すべての作品の更新時刻を今にする
// （そうしないと、他の端末に残る「戻す前」のデータの方が新しいとみなされ、元の状態に戻ってしまう）
// バックアップの後に増えた作品も、除くだけでは他の端末から復活するので、消した記録にする
function restoredData(backup, current) {
  const now = Date.now();
  const out = {};
  for (const id of new Set([...Object.keys(backup), ...Object.keys(current)])) {
    // 時計が進んだ端末で付けた、今より先の時刻にも負けないようにする
    const updatedAt = Math.max(now, (current[id]?.updatedAt ?? 0) + 1);
    out[id] = backup[id] ? { ...backup[id], updatedAt }
      : id === "_settings" ? { ratingTargets: null, updatedAt }
      : { cleared: true, updatedAt };
  }
  return out;
}

export default async function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method not allowed" });
  }

  const viewer = await verifyToken(req.body?.token);
  if (!viewer) {
    return res.status(401).json({ error: "Invalid Annict token" });
  }

  const { action, name } = req.body;
  try {
    if (action === "list") {
      return res.status(200).json({ backups: await listBackups(viewer.id) });
    }
    if (action === "restore" && /^(\d{4}-\d{2}-\d{2}|restore-\d+)$/.test(String(name))) {
      const backup = await redis.get(backupKey(viewer.id, name));
      if (!backup) return res.status(404).json({ error: "Backup not found" });
      const current = (await redis.get(dataKey(viewer.id))) ?? {};
      // やり直せるように、戻す直前の状態も残す（残せなければ戻さない）
      await createBackup(viewer.id, `restore-${Date.now()}`, current);
      const data = restoredData(backup, current);
      await redis.set(dataKey(viewer.id), data);
      return res.status(200).json({ data, rated: countRated(data) });
    }
    return res.status(400).json({ error: "Invalid request" });
  } catch {
    return res.status(500).json({ error: "Backup request failed" });
  }
}
