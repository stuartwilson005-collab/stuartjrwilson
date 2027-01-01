// Load this module only on the authenticated test dashboard (CSP connect-src 'self').
export async function mountSharedAmounts(container, table) {
  const definitions = {
    Income:{key:"income",label:row=>[row[1],row[2],row[3]].join(" · "),amountColumn:4},
    Commitments:{key:"commitments",label:row=>[row[2],row[4]].join(" · "),amountColumn:3}
  };
  const definition = definitions[table];
  if (!definition) throw new Error("Unknown worksheet");
  const message = document.createElement("p");
  message.setAttribute("role","status");
  container.replaceChildren(message);
  message.textContent = "Loading shared records…";

  try {
    const response = await fetch("/api/test-workbook",{cache:"no-store"});
    if (!response.ok) throw new Error("Unable to load shared records");
    const workbook = await response.json();
    message.textContent = "";
    const rows = workbook[definition.key];
    if (table === "Commitments" && !rows.some(row=>row[1]==="Savings" && row[2]==="Children's savings")) {
      rows.unshift(["COM-CHILDREN","Savings","Children's savings",0,"Monthly",0]);
    }
    for (const row of rows) {
      const form = document.createElement("form");
      const label = document.createElement("label");
      const amount = document.createElement("input");
      const save = document.createElement("button");
      const status = document.createElement("span");
      status.setAttribute("role","status");
      amount.type = "text";
      amount.inputMode = "decimal";
      amount.required = true;
      amount.value = (row[definition.amountColumn] / 100).toFixed(2);
      label.append(definition.label(row)+" (£) ",amount);
      save.textContent = row[5] === 0 ? "Add children’s savings" : "Save";
      if (table === "Commitments" && row[1] === "Savings" && row[2] === "Children's savings" && !document.getElementById("children-savings")) form.id = "children-savings";
      form.append(label,save,status);
      let revision = row[5];
      let pending;
      form.addEventListener("submit",async event=>{
        event.preventDefault();
        if (save.disabled) return;
        if (!pending) {
          const value = amount.value.trim();
          if (!/^\d{1,7}(\.\d{1,2})?$/.test(value)) {
            status.textContent = " Enter an amount with up to two decimal places.";
            return;
          }
          const amountPence = Math.round(Number(value)*100);
          if (amountPence > 100_000_000) {
            status.textContent = " Maximum amount is £1,000,000.";
            return;
          }
          pending = {table,recordId:row[0],requestId:crypto.randomUUID(),expectedRevision:revision,amountPence};
        }
        save.disabled = true;
        amount.disabled = true;
        status.textContent = " Saving…";
        try {
          const reply = await fetch("/api/test-workbook/edit",{
            method:"POST",
            headers:{"Content-Type":"application/json"},
            body:JSON.stringify(pending)
          });
          const result = await reply.json();
          if (reply.ok) {
            revision = result.revision;
            pending = undefined;
            save.textContent = "Save";
            status.textContent = " Saved.";
          } else if (reply.status === 409) {
            status.textContent = " Record changed. Refresh this page to review the latest value.";
            return;
          } else if (reply.status >= 500) {
            throw new Error("Save status unknown");
          } else {
            pending = undefined;
            save.textContent = "Save";
            status.textContent = " "+result.error;
          }
          amount.disabled = false;
          save.disabled = false;
        } catch {
          save.textContent = "Retry save";
          status.textContent = " Save could not be confirmed. Retry the same edit.";
          save.disabled = false;
        }
      });
      container.append(form);
    }
    if (location.hash === "#children-savings") document.getElementById("children-savings")?.scrollIntoView();
  } catch {
    message.textContent = "Could not load shared records. Refresh to try again.";
  }
}

// Keep this browser code as text so Worker bundling cannot inject runtime helpers.
export const editorScript = String.raw`// Load this module only on the authenticated test dashboard (CSP connect-src 'self').
async function mountSharedAmounts(container, table) {
  const definitions = {
    Income:{key:"income",label:row=>[row[1],row[2],row[3]].join(" · "),amountColumn:4},
    Commitments:{key:"commitments",label:row=>[row[2],row[4]].join(" · "),amountColumn:3}
  };
  const definition = definitions[table];
  if (!definition) throw new Error("Unknown worksheet");
  const message = document.createElement("p");
  message.setAttribute("role","status");
  container.replaceChildren(message);
  message.textContent = "Loading shared records…";

  try {
    const response = await fetch("/api/test-workbook",{cache:"no-store"});
    if (!response.ok) throw new Error("Unable to load shared records");
    const workbook = await response.json();
    message.textContent = "";
    const rows = workbook[definition.key];
    if (table === "Commitments" && !rows.some(row=>row[1]==="Savings" && row[2]==="Children's savings")) {
      rows.unshift(["COM-CHILDREN","Savings","Children's savings",0,"Monthly",0]);
    }
    for (const row of rows) {
      const form = document.createElement("form");
      const label = document.createElement("label");
      const amount = document.createElement("input");
      const save = document.createElement("button");
      const status = document.createElement("span");
      status.setAttribute("role","status");
      amount.type = "text";
      amount.inputMode = "decimal";
      amount.required = true;
      amount.value = (row[definition.amountColumn] / 100).toFixed(2);
      label.append(definition.label(row)+" (£) ",amount);
      save.textContent = row[5] === 0 ? "Add children’s savings" : "Save";
      if (table === "Commitments" && row[1] === "Savings" && row[2] === "Children's savings" && !document.getElementById("children-savings")) form.id = "children-savings";
      form.append(label,save,status);
      let revision = row[5];
      let pending;
      form.addEventListener("submit",async event=>{
        event.preventDefault();
        if (save.disabled) return;
        if (!pending) {
          const value = amount.value.trim();
          if (!/^\d{1,7}(\.\d{1,2})?$/.test(value)) {
            status.textContent = " Enter an amount with up to two decimal places.";
            return;
          }
          const amountPence = Math.round(Number(value)*100);
          if (amountPence > 100_000_000) {
            status.textContent = " Maximum amount is £1,000,000.";
            return;
          }
          pending = {table,recordId:row[0],requestId:crypto.randomUUID(),expectedRevision:revision,amountPence};
        }
        save.disabled = true;
        amount.disabled = true;
        status.textContent = " Saving…";
        try {
          const reply = await fetch("/api/test-workbook/edit",{
            method:"POST",
            headers:{"Content-Type":"application/json"},
            body:JSON.stringify(pending)
          });
          const result = await reply.json();
          if (reply.ok) {
            revision = result.revision;
            pending = undefined;
            save.textContent = "Save";
            status.textContent = " Saved.";
          } else if (reply.status === 409) {
            status.textContent = " Record changed. Refresh this page to review the latest value.";
            return;
          } else if (reply.status >= 500) {
            throw new Error("Save status unknown");
          } else {
            pending = undefined;
            save.textContent = "Save";
            status.textContent = " "+result.error;
          }
          amount.disabled = false;
          save.disabled = false;
        } catch {
          save.textContent = "Retry save";
          status.textContent = " Save could not be confirmed. Retry the same edit.";
          save.disabled = false;
        }
      });
      container.append(form);
    }
    if (location.hash === "#children-savings") document.getElementById("children-savings")?.scrollIntoView();
  } catch {
    message.textContent = "Could not load shared records. Refresh to try again.";
  }
}
mountSharedAmounts(document.getElementById("records"), document.body.dataset.table);
`;
