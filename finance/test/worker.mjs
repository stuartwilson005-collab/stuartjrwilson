import {FinanceWorkbookWriter, forwardWorkbookEdit} from "./workbook-writer.mjs";
import {readTestWorkbook} from "./sheets-reader.js";
import {mountSharedAmounts} from "./shared-editor.mjs";

export {FinanceWorkbookWriter};

function editorPage() {
  const script = mountSharedAmounts.toString() + `; mountSharedAmounts(document.getElementById("records"), document.body.dataset.table);`;
  return table => `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Shared ${table}</title><style>body{font:15px system-ui;max-width:900px;margin:24px auto;padding:0 16px;color:#203349}form{display:flex;flex-wrap:wrap;align-items:center;gap:8px;padding:8px 0;border-bottom:1px solid #dde4ea}input,button{font:inherit;padding:6px}input{width:8em}nav{display:flex;gap:12px}</style><body data-table="${table}"><nav><a href="/">Dashboard</a><a href="/shared/income">Income</a><a href="/shared/commitments">Commitments</a></nav><h1>Shared ${table.toLowerCase()}</h1><main id="records"></main><script>${script}</script></body></html>`;
}

const HOST = "finance-test.stuartjrwilson.com";
const DASHBOARD = "https://raw.githubusercontent.com/stuartwilson005-collab/stuartjrwilson/974ea2326f26f28c8bbb4a0ab670048351dfcc27/finance/index.html";

function decodeBase64Url(value) {
  const base64 = value.replace(/-/g, "+").replace(/_/g, "/");
  return Uint8Array.from(atob(base64), c => c.charCodeAt(0));
}

async function validateToken(token, {ACCESS_ISSUER: TEAM_DOMAIN, ACCESS_AUDIENCE: AUD}) {
  if (!token) throw new Error("Missing authentication token");

  const parts = token.split(".");
  if (parts.length !== 3) throw new Error("Invalid token");

  const [header, payload, signature] = parts;
  const decoder = new TextDecoder();

  const metadata = JSON.parse(
    decoder.decode(decodeBase64Url(header))
  );

  const claims = JSON.parse(
    decoder.decode(decodeBase64Url(payload))
  );

  if (metadata.alg !== "RS256") {
    throw new Error("Invalid algorithm");
  }

  const response = await fetch(
    `${TEAM_DOMAIN}/cdn-cgi/access/certs`
  );

  if (!response.ok) {
    throw new Error("Signing key retrieval failed");
  }

  const { keys } = await response.json();
  const jwk = keys.find(key => key.kid === metadata.kid);

  if (!jwk) throw new Error("Unknown signing key");

  const key = await crypto.subtle.importKey(
    "jwk",
    jwk,
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["verify"]
  );

  const valid = await crypto.subtle.verify(
    "RSASSA-PKCS1-v1_5",
    key,
    decodeBase64Url(signature),
    new TextEncoder().encode(`${header}.${payload}`)
  );

  if (!valid) throw new Error("Invalid signature");

  const now = Math.floor(Date.now() / 1000);

  if (claims.iss !== TEAM_DOMAIN) {
    throw new Error("Invalid issuer");
  }

  if (!Array.isArray(claims.aud) || !claims.aud.includes(AUD)) {
    throw new Error("Invalid audience");
  }

  if (!Number.isFinite(claims.exp) || claims.exp <= now) {
    throw new Error("Expired token");
  }

  if (claims.nbf !== undefined &&
      (!Number.isFinite(claims.nbf) || claims.nbf > now)) {
    throw new Error("Token not yet valid");
  }

  if (!claims.email) {
    throw new Error("Missing identity");
  }

  return claims;
}

const HEADERS = {
  "Content-Type": "text/html; charset=UTF-8",
  "Cache-Control": "private, no-store",
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  "Referrer-Policy": "no-referrer",
  "X-Robots-Tag": "noindex, nofollow",
  "Content-Security-Policy": "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src 'self' data:; connect-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'"
};

export default {
  async fetch(request, env) {
    let claims;

    // Stage 1: Verify authentication.
    try {
      if (new URL(request.url).hostname !== HOST) {
        throw new Error("Invalid hostname");
      }

      claims = await validateToken(request.headers.get("Cf-Access-Jwt-Assertion"), env);

      console.log("Authentication successful");

    } catch (error) {
      console.error("Authentication failed:", error.message);

      return new Response(
        "<h1>Access denied</h1><p>Authentication validation failed.</p>",
        { status: 403, headers: HEADERS }
      );
    }

    // Stage 2: Handle permitted requests.
    const url = new URL(request.url);

    if (url.pathname === "/api/test-workbook/edit") return forwardWorkbookEdit(request, env, claims);

    if (request.method !== "GET" && request.method !== "HEAD") {
      return new Response("Method not allowed", {
        status: 405,
        headers: { ...HEADERS, "Allow": "GET, HEAD" }
      });
    }

    if (url.pathname === "/favicon.ico") {
      return new Response(null, {
        status: 204,
        headers: HEADERS
      });
    }

    if (url.pathname === "/api/test-workbook") {
      const headers = {...HEADERS, "Content-Type":"application/json; charset=UTF-8"};
      try {
        const result = await readTestWorkbook(env);
        return new Response(request.method === "HEAD" ? null : JSON.stringify(result), {headers});
      } catch {
        return new Response(request.method === "HEAD" ? null : JSON.stringify({error:"Test workbook unavailable"}), {status:502,headers});
      }
    }

    if (url.pathname === "/shared/income" || url.pathname === "/shared/commitments") {
      const table = url.pathname.endsWith("/income") ? "Income" : "Commitments";
      const headers = {...HEADERS, "Content-Security-Policy":HEADERS["Content-Security-Policy"].replace("connect-src 'none'","connect-src 'self'").replace("form-action 'none'","form-action 'self'")};
      return new Response(request.method === "HEAD" ? null : editorPage()(table), {headers});
    }

    if (url.pathname !== "/") {
      return new Response("Not found", {
        status: 404,
        headers: HEADERS
      });
    }

    // Stage 3: Retrieve the fictional dashboard.
    try {
      const demo = await fetch(DASHBOARD, {
        redirect: "manual",
        cf: { cacheTtl: 0 }
      });

      console.log("Dashboard retrieval status:", demo.status);

      if (!demo.ok) {
        throw new Error(`GitHub returned HTTP ${demo.status}`);
      }

      const html = (await demo.text()).replace("<main>", '<main><p><a href="/shared/income">Shared income</a> · <a href="/shared/commitments">Shared commitments</a></p>');

      if (!html.toLowerCase().includes("<!doctype html>")) {
        throw new Error("Unexpected dashboard content");
      }

      console.log("Dashboard loaded successfully");

      return new Response(
        request.method === "HEAD" ? null : html,
        {
          status: 200,
          headers: HEADERS
        }
      );

    } catch (error) {
      console.error("Dashboard retrieval failed:", error.message);

      return new Response(
        "<h1>Dashboard temporarily unavailable</h1><p>Authentication was successful, but the dashboard could not be loaded.</p>",
        { status: 502, headers: HEADERS }
      );
    }
  }
};
