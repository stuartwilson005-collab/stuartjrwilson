// Set PRODUCTION_WORKBOOK_ID as a test Worker variable. Store the service account JSON in the encrypted Worker secret.
const GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token";
const GOOGLE_SCOPE = "https://www.googleapis.com/auth/spreadsheets.readonly";

function base64Url(input) {
  const bytes = typeof input === "string" ? new TextEncoder().encode(input) : new Uint8Array(input);
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

const cachedSheetsTokens = new Map();
export async function sheetsToken(secret, scope = GOOGLE_SCOPE) {
  const cached = cachedSheetsTokens.get(scope);
  if (cached?.secret === secret && cached.expiresAt > Date.now()) return cached.accessToken;
  const {client_email: email, private_key: pem} = JSON.parse(secret);
  const pkcs8 = Uint8Array.from(atob(pem.replace(/-----[^-]+-----|\s+/g, "")), c => c.charCodeAt(0));
  const algorithm = {name:"RSASSA-PKCS1-v1_5", hash:"SHA-256"};
  const key = await crypto.subtle.importKey("pkcs8", pkcs8, algorithm, false, ["sign"]);
  const now = Math.floor(Date.now() / 1000);
  const message = [
    base64Url(JSON.stringify({alg:"RS256",typ:"JWT"})),
    base64Url(JSON.stringify({iss:email,scope,aud:GOOGLE_TOKEN_URL,iat:now,exp:now+3600}))
  ].join(".");
  const signature = await crypto.subtle.sign(algorithm, key, new TextEncoder().encode(message));
  const response = await fetch(GOOGLE_TOKEN_URL, {
    method:"POST",
    redirect:"manual",
    headers:{"Content-Type":"application/x-www-form-urlencoded"},
    body:new URLSearchParams({grant_type:"urn:ietf:params:oauth:grant-type:jwt-bearer",assertion:message+"."+base64Url(signature)}).toString()
  });
  if (!response.ok) throw new Error("Google token request failed");
  const {access_token: accessToken,expires_in: expiresIn} = await response.json();
  if (typeof accessToken !== "string" || !Number.isFinite(expiresIn)) throw new Error("Invalid Google response");
  cachedSheetsTokens.set(scope,{secret,accessToken,expiresAt:Date.now()+Math.max(0,expiresIn-60)*1000});
  return accessToken;
}

export async function readWorkbook(env, includeMortgage = false) {
  const id = env.PRODUCTION_WORKBOOK_ID;
  const url = new URL("https://sheets.googleapis.com/v4/spreadsheets/"+encodeURIComponent(id)+"/values:batchGet");
  url.searchParams.append("ranges", "Income!B6:G");
  url.searchParams.append("ranges", "Commitments!B6:G");
  url.searchParams.append("ranges", "Transactions!B6:G");
  if (includeMortgage) url.searchParams.append("ranges", "Mortgage!A2:E2");
  url.searchParams.set("valueRenderOption", "UNFORMATTED_VALUE");
  const response = await fetch(url.toString(), {
    redirect:"manual",
    headers:{Authorization:"Bearer "+await sheetsToken(env.GOOGLE_SHEETS_SERVICE_ACCOUNT)}
  });
  if (!response.ok) throw new Error("Google Sheets read failed");
  const {valueRanges} = await response.json();
  if (!Array.isArray(valueRanges) || valueRanges.length !== (includeMortgage ? 4 : 3)) throw new Error("Unexpected workbook ranges");
  const [income,commitments,transactions,mortgage] = valueRanges.map(range => range.values ?? []);
  return {income,commitments,transactionCount:transactions.length,mortgage:mortgage?.[0]??null};
}
