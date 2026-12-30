import {applyEdit, sheetsBatch, validateEdit} from "./shared-edits.mjs";
import {sheetsToken} from "./sheets-reader.js";

const scope = "https://www.googleapis.com/auth/spreadsheets";
const response = (status, body) => Response.json(body, {status,headers:{"Cache-Control":"private, no-store","X-Content-Type-Options":"nosniff"}});

export class FinanceWorkbookWriter {
  constructor(state, env) {
    this.storage = state.storage;
    this.env = env;
    this.tail = Promise.resolve();
  }

  async google(path, options = {}) {
    const token = await sheetsToken(this.env.GOOGLE_SHEETS_SERVICE_ACCOUNT, scope);
    const id = encodeURIComponent(this.env.PRODUCTION_WORKBOOK_ID);
    const result = await fetch(`https://sheets.googleapis.com/v4/spreadsheets/${id}${path}`, {
      ...options, redirect:"manual",
      headers:{Authorization:"Bearer "+token,"Content-Type":"application/json"}
    });
    if (!result.ok) throw new Error("Sheets request failed");
    return result.json();
  }

  async read(table) {
    const query = new URLSearchParams({valueRenderOption:"UNFORMATTED_VALUE"});
    query.append("ranges",table+"!B6:G");
    query.append("ranges","Audit!B6:K");
    const {valueRanges} = await this.google("/values:batchGet?"+query);
    if (!Array.isArray(valueRanges) || valueRanges.length !== 2) throw new Error("Unexpected worksheet ranges");
    return {records:valueRanges[0].values ?? [],audit:valueRanges[1].values ?? []};
  }

  async write(table, plan) {
    const {sheets} = await this.google("?fields=sheets(properties(sheetId,title))");
    const lookup = name => sheets.find(sheet=>sheet.properties.title===name)?.properties.sheetId;
    const recordId = lookup(table);
    const auditId = lookup("Audit");
    if (!Number.isInteger(recordId) || !Number.isInteger(auditId)) throw new Error("Missing worksheet");
    await this.google(":batchUpdate",{method:"POST",body:JSON.stringify(sheetsBatch(plan,recordId,auditId))});
  }

  async fetch(request) {
    if (request.method !== "POST") return response(405,{error:"Method not allowed"});
    const {actor, edit} = await request.json();
    const validated = validateEdit(edit);
    if (!validated || typeof actor !== "string" || !actor) return response(400,{error:"Invalid edit"});

    // Serialize across awaited Google requests while the Durable Object is active.
    const run = this.tail.then(async () => {
      try {
        const result = await applyEdit({
          storage:this.storage,
          read:table=>this.read(table),
          write:(table,plan)=>this.write(table,plan)
        },validated,actor,new Date().toISOString());
        return response(result.status,result);
      } catch {
        return response(503,{error:"Workbook write could not be verified. Retry with the same request."});
      }
    });
    this.tail = run.then(()=>undefined,()=>undefined);
    return run;
  }
}

// The host Worker must call this only after validating the Access JWT.
export async function forwardWorkbookEdit(request, env, claims) {
  if (request.method !== "POST") return response(405,{error:"Method not allowed"});
  if (request.headers.get("Origin") !== new URL(request.url).origin) return response(403,{error:"Invalid origin"});
  if (request.headers.get("content-type")?.split(";")[0] !== "application/json") return response(415,{error:"Expected application/json"});
  const reader = request.body?.getReader();
  if (!reader) return response(400,{error:"Missing edit"});
  const decoder = new TextDecoder();
  let text = "";
  let length = 0;
  for (;;) {
    const {done,value} = await reader.read();
    if (done) break;
    length += value.byteLength;
    if (length > 4096) {
      await reader.cancel();
      return response(413,{error:"Edit too large"});
    }
    text += decoder.decode(value,{stream:true});
  }
  let edit;
  try { edit = validateEdit(JSON.parse(text+decoder.decode())); }
  catch { return response(400,{error:"Invalid JSON"}); }
  if (!edit) return response(400,{error:"Invalid edit"});
  const writer = env.FINANCE_WRITER.getByName("production-workbook");
  return writer.fetch("https://finance-writer.internal/edit",{
    method:"POST",
    body:JSON.stringify({actor:claims.email,edit})
  });
}
