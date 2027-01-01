// All mutations to a workbook must pass through the same Durable Object.
const tables = new Map([
  ["Income", { id: /^INC-[1-9][0-9]*$/, amountColumn: 4 }],
  ["Commitments", { id: /^COM-(?:[1-9][0-9]*|CHILDREN)$/, amountColumn: 3 }]
]);

export function validateEdit(input) {
  const table = tables.get(input?.table);
  if (!table || typeof input.recordId !== "string" || !table.id.test(input.recordId) ||
      typeof input.requestId !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(input.requestId) ||
      !Number.isSafeInteger(input.expectedRevision) || input.expectedRevision < 0 || (input.expectedRevision === 0 && (input.table !== "Commitments" || input.recordId !== "COM-CHILDREN")) || input.expectedRevision >= Number.MAX_SAFE_INTEGER ||
      !Number.isSafeInteger(input.amountPence) || input.amountPence < 0 || input.amountPence > 100_000_000) {
    return null;
  }
  return {table:input.table,recordId:input.recordId,requestId:input.requestId,expectedRevision:input.expectedRevision,amountPence:input.amountPence};
}

// actor comes from the verified Access token, never the client's JSON.
export function planEdit({records, audit}, edit, actor, timestamp) {
  const prior = audit.find(row => row[0] === edit.requestId);
  if (prior) {
    const same = prior[2] === actor && prior[3] === edit.table && prior[4] === edit.recordId &&
      prior[5] === edit.expectedRevision + 1 && prior[9] === edit.amountPence;
    return same ? {status:200,revision:prior[5],replayed:true} : {status:409,error:"Request ID already used"};
  }
  const matches = records.map((row,index)=>({row,index})).filter(({row})=>row[0]===edit.recordId);
  if (edit.expectedRevision === 0) {
    if (matches.length || records.some(row => row[1] === "Savings" && row[2] === "Children's savings")) {
      return {status:409,error:"Children's savings already exists. Refresh to edit it."};
    }
    return {
      status:200, revision:1, create:true,
      updated:[edit.recordId,"Savings","Children's savings",edit.amountPence,"Monthly",1],
      auditRow:[edit.requestId,timestamp,actor,edit.table,edit.recordId,1,"create","amountPence",0,edit.amountPence]
    };
  }
  if (matches.length === 0) return {status:404,error:"Record not found"};
  if (matches.length !== 1) return {status:409,error:"Duplicate record ID in workbook"};
  const [{row,index}] = matches;
  const revision = row[5];
  if (revision !== edit.expectedRevision) return {status:409,error:"Record changed. Reload and review the latest amount.",revision};
  const {amountColumn} = tables.get(edit.table);
  if (!Number.isSafeInteger(row[amountColumn])) return {status:409,error:"Invalid amount in workbook"};
  const updated = [...row];
  updated[amountColumn] = edit.amountPence;
  updated[5] = revision + 1;
  return {
    status:200,
    revision:updated[5],
    rowIndex:index + 5,
    updated,
    auditRow:[edit.requestId,timestamp,actor,edit.table,edit.recordId,updated[5],"update","amountPence",row[amountColumn],edit.amountPence]
  };
}

function cell(value) {
  return {userEnteredValue:typeof value === "number" ? {numberValue:value} : {stringValue:value}};
}

// Both operations are submitted in the same spreadsheets.batchUpdate call.
export function sheetsBatch(plan, recordSheetId, auditSheetId) {
  return {requests:[
    plan.create ? {appendCells:{
      sheetId:recordSheetId,
      rows:[{values:[{},...plan.updated.map(cell)]}],
      fields:"userEnteredValue"
    }} : {updateCells:{
      start:{sheetId:recordSheetId,rowIndex:plan.rowIndex,columnIndex:1},
      rows:[{values:plan.updated.map(cell)}],
      fields:"userEnteredValue"
    }},
    {appendCells:{
      sheetId:auditSheetId,
      rows:[{values:[{},...plan.auditRow.map(cell)]}],
      fields:"userEnteredValue"
    }}
  ]};
}

// Storage and sheet I/O belong to the calling Durable Object. Even a network timeout
// can mean Sheets committed, so a pending write blocks later writes until audit proves it.
export async function applyEdit({storage,read,write}, edit, actor, timestamp) {
  const pending = await storage.get("pending-sheet-write");
  const snapshot = await read(edit.table);
  if (pending) {
    if (!snapshot.audit.some(row=>row[0]===pending)) {
      return {status:503,error:"Previous write could not be confirmed. Workbook edits are paused."};
    }
    await storage.delete("pending-sheet-write");
  }
  const plan = planEdit(snapshot,edit,actor,timestamp);
  if (!plan.updated) return plan;
  await storage.put("pending-sheet-write",edit.requestId);
  await write(edit.table,plan);
  await storage.delete("pending-sheet-write");
  return {status:200,revision:plan.revision};
}
