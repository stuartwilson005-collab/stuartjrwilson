import {planningHtml} from "./planning-dashboard.mjs";
import {FinanceWorkbookWriter, forwardWorkbookEdit} from "./workbook-writer.mjs";
import {readWorkbook} from "./sheets-reader.js";
import {editorScript} from "./shared-editor.mjs";

export {FinanceWorkbookWriter};

const appearanceBootstrap = `<script>
try {
  const saved = localStorage.getItem('finance-appearance');
  if (['light','dark','system'].includes(saved)) document.documentElement.dataset.appearance = saved;
} catch {}
</script>`;
const appearanceControl = `<label class="appearance">Appearance <select id="finance-appearance">
<option value="system">System</option><option value="light">Light</option><option value="dark">Dark</option>
</select></label><script>
const appearancePicker = document.getElementById('finance-appearance');
appearancePicker.value = document.documentElement.dataset.appearance || 'system';
appearancePicker.addEventListener('change', () => {
  document.documentElement.dataset.appearance = appearancePicker.value;
  try { localStorage.setItem('finance-appearance', appearancePicker.value); } catch {}
});
</script>`;
const darkPalette = 'color-scheme:dark;--page:#111b26;--panel:#182635;--text:#e5edf6;--line:#34465a;--link:#a8c9ff;--muted:#b5c2d2;--track:#26394a;--bar:#79aaff;--deficit:#ff988e';
const appearanceStyles = `<style>
:root{color-scheme:light;--page:#f6f8fb;--panel:#fff;--text:#203349;--line:#dae3ee;--link:#174e7e;--muted:#475b6c;--track:#e6edf5;--bar:#27678d;--deficit:#a33b34}
:root[data-appearance="dark"]{${darkPalette}}
@media(prefers-color-scheme:dark){:root[data-appearance="system"],:root:not([data-appearance]){${darkPalette}}}
html body{background:var(--page);color:var(--text)}
html a{color:var(--link)}
html section{background:var(--panel);border-color:var(--line)}
html :is(th,td,form){border-color:var(--line)}
html .chart-note{color:var(--muted)}
html .chart-track{background:var(--track)}
html .chart-bar{background:var(--bar)}
html .chart-bar.deficit{background:var(--deficit)}
.appearance{display:inline-flex;align-items:center;gap:.5rem;margin:12px 0}.appearance select{font:inherit}
</style>`;

function editorPage(table) {
  return `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Shared ${table.toLowerCase()}</title>${appearanceBootstrap}<style>body{font:15px system-ui;max-width:900px;margin:24px auto;padding:0 16px;color:#203349}form{display:flex;flex-wrap:wrap;align-items:center;gap:8px;padding:8px 0;border-bottom:1px solid #dde4ea}input,button{font:inherit;padding:6px}input{width:8em}nav{display:flex;gap:12px}</style>${appearanceStyles}<body data-table="${table}"><nav><a href="/">Dashboard</a><a href="/shared/income">Income</a><a href="/shared/commitments">Commitments</a></nav>${appearanceControl}<h1>Shared ${table.toLowerCase()}</h1><main id="records"></main><script>${editorScript}</script></body></html>`;
}

const HOST = "finance.stuartjrwilson.com";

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

function budgetChart(title, entries, money, description = "") {
  const scale = Math.max(1, ...entries.map(([, amount]) => Math.abs(amount)));
  const bars = entries.map(([label, amount]) => {
    const width = Math.abs(amount) / scale * 100;
    const colour = amount < 0 ? "chart-bar deficit" : "chart-bar";
    return '<li><div class="chart-label"><span>' + label + '</span><strong>' + money(amount) +
      '</strong></div><div class="chart-track" aria-hidden="true"><div class="' + colour +
      '" style="width:' + width.toFixed(2) + '%"></div></div></li>';
  }).join("");
  return '<section><h2>' + title + '</h2>' + (description ? '<p class="chart-note">' + description + '</p>' : '') +
    '<ul class="chart-bars">' + bars + '</ul></section>';
}

function recurringIncome(income) {
  const today = new Intl.DateTimeFormat("sv-SE", {timeZone:"Europe/London"}).format(new Date());
  const effectiveDate = today < "2027-01-01" ? "2027-01-01" : today;
  const latest = (source, type) => {
    const rows = income.filter(row => row[2] === source && row[3] === type && row[1] <= effectiveDate)
      .sort((a,b) => b[1].localeCompare(a[1]));
    if (!rows.length) return null;
    if (rows[0][1] === rows[1]?.[1] || !Number.isSafeInteger(rows[0][4])) throw new Error("Invalid recurring income");
    return rows[0][4];
  };
  const salary = latest("Employment","Salary");
  const drawings = latest("Partnership","Regular drawings");
  return {salary, drawings};
}

function renderPlanning(income, commitments, mortgage) {
  const {salary, drawings} = recurringIncome(income);
  const json = value => JSON.stringify(value).replaceAll("<", "\\u003c");
  const tags = '<script id="shared-income" type="application/json">' +
    json({salary: salary === null ? null : salary / 100, partner: drawings === null ? null : drawings / 100}) +
    '</script><script id="shared-commitments" type="application/json">' +
    json(commitments) + '</script><script id="shared-mortgage" type="application/json">' + json(mortgage) + '</script>';
  return planningHtml.replace('<script>\nconst money=', () => tags + '<script>\nconst money=');
}

function productionOverview(income, commitments) {
  const {salary, drawings} = recurringIncome(income);
  const total = salary === null || drawings === null ? null : salary + drawings;
  const divisor = {Monthly:1,Termly:4,Annual:12};
  const outgoing = Math.round(commitments.reduce((sum,row) => sum + row[3]/divisor[row[4]],0));
  const currency = new Intl.NumberFormat("en-GB",{style:"currency",currency:"GBP"});
  const money = p => p === null ? "Pending" : currency.format(p / 100);
  const escape = s => s.replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;");
  const ranked = commitments.map(row => [escape(row[2]), row[3]/divisor[row[4]]])
    .sort((a,b) => b[1] - a[1]);
  const largest = ranked.slice(0,6);
  const remaining = ranked.slice(6);
  if (remaining.length) largest.push(["Other recorded commitments", remaining.reduce((sum,row) => sum+row[1],0)]);
  const overviewChart = total === null ? "" : budgetChart("Monthly budget", [
    ["Household income", total], ["Recorded commitments", outgoing],
    [total >= outgoing ? "Surplus after commitments" : "Shortfall after commitments", total - outgoing]
  ], money, "Based on the current income figures and recorded monthly provisions.");
  const incomeSources = [["Employment take-home", salary], ["Partnership after tax provision", drawings]]
    .filter(([, amount]) => amount !== null);
  const incomeChart = incomeSources.length ? budgetChart("Income sources", incomeSources, money) : "";
  const commitmentChart = budgetChart("Largest monthly commitments", largest, money,
    "Annual and termly payments are shown as monthly provisions.");
  const items = commitments.map(row => '<tr><th scope="row">' + escape(row[2]) + '</th><td>' + money(row[3]/divisor[row[4]]) + '</td></tr>').join("");
  return '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
    '<title>Household Finance</title>' + appearanceBootstrap + '<style>body{font:16px system-ui;color:#203349;background:#f6f8fb;max-width:900px;margin:32px auto;padding:0 18px}a{color:#174e7e}nav{display:flex;gap:18px;flex-wrap:wrap}section{background:white;border:1px solid #dae3ee;border-radius:12px;padding:18px;margin:16px 0}dt,dd{padding:4px}dd{font-weight:600;margin:0}dl{display:grid;grid-template-columns:1fr auto}table{border-collapse:collapse;width:100%}th,td{text-align:left;padding:8px 4px;border-bottom:1px solid #dde4ea}td{text-align:right}.chart-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,340px),1fr));gap:16px}.chart-grid section{margin:0}.chart-bars{list-style:none;margin:16px 0 0;padding:0;display:grid;gap:13px}.chart-label{display:flex;justify-content:space-between;gap:10px;margin-bottom:4px}.chart-track{height:10px;background:#e6edf5;border-radius:6px;overflow:hidden}.chart-bar{height:100%;background:#27678d;border-radius:6px}.chart-bar.deficit{background:#a33b34}.chart-note{color:#475b6c;line-height:1.4}</style>' + appearanceStyles +
    '<nav><a href="/planning">Full dashboard</a><a href="/shared/income">Edit income</a><a href="/shared/commitments">Edit commitments</a></nav>' + appearanceControl + '<main><h1>Household Finance</h1>' +
    '<section><h2>Monthly overview</h2><dl><dt>Employment take-home</dt><dd>' + money(salary) +
    '</dd><dt>Partnership drawings after tax provision</dt><dd>' + money(drawings) +
    '</dd><dt>Household income</dt><dd>' + money(total) + '</dd><dt>Monthly commitments</dt><dd>' + money(outgoing) +
    '</dd><dt>Surplus after recorded commitments</dt><dd>' + money(total === null ? null : total - outgoing) + '</dd></dl></section>' +
    '<div class="chart-grid">' + overviewChart + incomeChart + '</div>' + commitmentChart +
    '<section><h2>Commitments</h2><table><thead><tr><th scope="col">Payment</th><td>Monthly provision</td></tr></thead><tbody>' + items + '</tbody></table></section></main></html>';
}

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
        const result = await readWorkbook(env);
        return new Response(request.method === "HEAD" ? null : JSON.stringify(result), {headers});
      } catch {
        return new Response(request.method === "HEAD" ? null : JSON.stringify({error:"Production workbook unavailable"}), {status:502,headers});
      }
    }

    if (url.pathname === "/shared/income" || url.pathname === "/shared/commitments") {
      const table = url.pathname.endsWith("/income") ? "Income" : "Commitments";
      const headers = {...HEADERS, "Content-Security-Policy":HEADERS["Content-Security-Policy"].replace("connect-src 'none'","connect-src 'self'").replace("form-action 'none'","form-action 'self'")};
      return new Response(request.method === "HEAD" ? null : editorPage(table), {headers});
    }

    if (url.pathname !== "/" && url.pathname !== "/planning") {
      return new Response("Not found", {
        status: 404,
        headers: HEADERS
      });
    }

    // Stage 3: Load the shared production workbook.
    try {
      const {commitments, income, mortgage} = await readWorkbook(env, url.pathname === "/planning");
      const ids = new Set(commitments.map(row => row[0]));
      if (ids.size !== commitments.length ||
          commitments.some(row => row.length !== 6 || typeof row[0] !== "string" ||
            typeof row[1] !== "string" || typeof row[2] !== "string" ||
            !Number.isSafeInteger(row[3]) || row[3] < 0 ||
            !["Monthly", "Termly", "Annual"].includes(row[4])) ||
          commitments.filter(row => row[1] === "Mortgage" && row[4] === "Monthly").length !== 1 ||
          commitments.filter(row => row[1] === "Mortgage").length !== 1) {
        throw new Error("Invalid shared commitments");
      }
      const html = url.pathname === "/planning" ? renderPlanning(income, commitments, mortgage) : productionOverview(income, commitments);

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
