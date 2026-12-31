// 「Annictでログイン」ボタンの遷移先
// Annictの認可ページへリダイレクトする
// クライアントIDは環境変数から読むため、HTMLに書く必要がない

export default function handler(req, res) {
  const clientId = process.env.ANNICT_CLIENT_ID;
  if (!clientId) {
    return res.status(500).send("ANNICT_CLIENT_ID is not configured");
  }
  // 合言葉（ログインを始めたブラウザが作る使い捨ての値）。戻ってきた時にブラウザ側で照合する
  const state = req.query?.state;
  if (typeof state !== "string" || !/^[0-9a-f]{64}$/.test(state)) {
    return res.redirect(302, "/#login_error=state");
  }
  const redirectUri = `https://${req.headers.host}/api/callback`;
  const url =
    "https://annict.com/oauth/authorize" +
    `?client_id=${encodeURIComponent(clientId)}` +
    `&redirect_uri=${encodeURIComponent(redirectUri)}` +
    "&response_type=code" +
    "&scope=read" +
    `&state=${state}`;
  res.redirect(302, url);
}
