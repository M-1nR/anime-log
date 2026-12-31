import { Redis } from "@upstash/redis";

// 保存データの置き場所と、バックアップの共通処理
// animelog:<ユーザーID>                  今のデータ
// animelog:<ユーザーID>:backup:<名前>    バックアップ（期限が来ると自動で消える）
// animelog:<ユーザーID>:backups          バックアップの一覧 { <名前>: { at, rated } }
// 名前は、毎日の分が日付（2026-12-31）、戻す直前の分が restore-<時刻>

export const redis = new Redis({
  url: process.env.KV_REST_API_URL,
  token: process.env.KV_REST_API_TOKEN,
});

const KEEP_SECONDS = 14 * 24 * 60 * 60;

export const dataKey = (userId) => `animelog:${userId}`;
export const backupKey = (userId, name) => `animelog:${userId}:backup:${name}`;
const listKey = (userId) => `animelog:${userId}:backups`;

// 日本時間の日付
const today = () => new Date(Date.now() + 9 * 60 * 60 * 1000).toISOString().slice(0, 10);

// 評価を付けた作品の数（ratingは旧形式）
export function countRated(data) {
  return Object.values(data).filter(x => (x?.ratings ?? [x?.rating]).some(r => r)).length;
}

export async function createBackup(userId, name, data) {
  // 同時に保存された場合は、先に作られた方を残す
  if (!await redis.set(backupKey(userId, name), data, { nx: true, ex: KEEP_SECONDS })) return;
  await redis.hset(listKey(userId), { [name]: { at: Date.now(), rated: countRated(data) } });
  await redis.expire(listKey(userId), KEEP_SECONDS);
}

// その日最初の保存なら、変更前のデータを残す
export async function backupDaily(userId, data) {
  if (Object.keys(data).length === 0) return;
  const name = today();
  if (await redis.exists(backupKey(userId, name))) return;
  await createBackup(userId, name, data);
}

// 残っているバックアップの一覧（新しい順）。期限が切れたものは一覧からも消す
export async function listBackups(userId) {
  const all = Object.entries((await redis.hgetall(listKey(userId))) ?? {});
  const limit = Date.now() - KEEP_SECONDS * 1000;
  const expired = all.filter(([, x]) => x.at <= limit).map(([name]) => name);
  if (expired.length > 0) await redis.hdel(listKey(userId), ...expired);
  return all.filter(([, x]) => x.at > limit).map(([name, x]) => ({ name, ...x })).sort((a, b) => b.at - a.at);
}
