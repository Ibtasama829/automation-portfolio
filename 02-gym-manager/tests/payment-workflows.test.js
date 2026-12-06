"use strict";
// Checks for GM Apply Payment and GM Record Payment (Task 7.5). Node built-in test runner, no dependencies.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.join(__dirname, "..");
const WF_DIR = path.join(ROOT, "workflows");
const TEMPLATE = path.join(ROOT, "sheet-template");
const LOGIC = fs.readFileSync(path.join(ROOT, "logic", "gym-logic.js"), "utf8");

const APPLY = "GM-Apply-Payment.json";
const RECORD = "GM-Record-Payment.json";
const SEND = "GM-Send-Message.json";

// type -> allowed typeVersions, as listed in the installed n8n 2.50.5 node definitions.
const ALLOWED_VERSIONS = {
  "n8n-nodes-base.set": [3.4],
  "n8n-nodes-base.code": [2],
  "n8n-nodes-base.if": [2.2],
  "n8n-nodes-base.googleSheets": [4.7],
  "n8n-nodes-base.executeWorkflow": [1.3],
  "n8n-nodes-base.executeWorkflowTrigger": [1.1],
  "n8n-nodes-base.formTrigger": [2.6, 2.7],
  "n8n-nodes-base.form": [2.6],
};

function load(name) {
  const file = path.join(WF_DIR, name);
  assert.ok(fs.existsSync(file), name + " must exist");
  const text = fs.readFileSync(file, "utf8");
  return { text, wf: JSON.parse(text) };
}
const node = (wf, name) => {
  const n = wf.nodes.find((x) => x.name === name);
  assert.ok(n, "node " + name);
  return n;
};
const targets = (wf, from, branch) => (((wf.connections[from] || {}).main || [])[branch || 0] || []).map((t) => t.node);

function csv(name) {
  const lines = fs.readFileSync(path.join(TEMPLATE, name), "utf8").split(/\r?\n/).filter((l) => l.trim() !== "");
  const head = lines[0].split(",");
  return lines.slice(1).map((l) => {
    const c = l.split(",");
    const o = {};
    head.forEach((h, i) => { o[h] = c[i] === undefined ? "" : c[i]; });
    return o;
  });
}
const settingsItems = () => csv("settings.csv");

// Run a Code node's real jsCode with fake `$` / `$input`. `nodes` maps node name -> object or array of objects.
function run(wfName, nodeName, nodes, items) {
  const { wf } = load(wfName);
  const code = node(wf, nodeName).parameters.jsCode;
  const lookup = (name) => {
    const v = nodes[name];
    const arr = v === undefined ? [] : Array.isArray(v) ? v : [v];
    return { first: () => ({ json: arr[0] }), all: () => arr.map((json) => ({ json })) };
  };
  const list = items || [];
  const out = new Function("$", "$input", code)(lookup, { all: () => list.map((json) => ({ json })), first: () => ({ json: list[0] }) });
  return out.map((o) => o.json);
}

// ---------- structure ----------
for (const name of [APPLY, RECORD]) {
  test(name + ": parses, node versions match n8n 2.50.5, connections valid, settings, no secrets", () => {
    const { text, wf } = load(name);
    assert.equal(typeof wf.name, "string");
    assert.deepEqual(wf.pinData, {});
    assert.deepEqual(wf.meta, {});
    assert.equal(wf.active, false);
    assert.equal(wf.id, undefined);
    assert.equal(wf.versionId, undefined);
    assert.equal(wf.settings.errorWorkflow, "PASTE_GM_ERROR_HANDLER_WORKFLOW_ID");
    const names = new Set();
    for (const n of wf.nodes) {
      for (const f of ["type", "typeVersion", "position", "parameters", "name"]) assert.ok(n[f] !== undefined, n.name + " missing " + f);
      assert.ok(!names.has(n.name), "duplicate node " + n.name);
      names.add(n.name);
      assert.ok(ALLOWED_VERSIONS[n.type], "unexpected node type " + n.type);
      assert.ok(ALLOWED_VERSIONS[n.type].includes(n.typeVersion), n.name + " typeVersion " + n.typeVersion);
      for (const [, cred] of Object.entries(n.credentials || {})) {
        assert.equal(cred.name, "Google Sheets account");
        assert.ok(cred.id === undefined || cred.id === "");
      }
    }
    assert.equal(wf.nodes.filter((n) => n.name === "Config").length, 1);
    for (const [from, outs] of Object.entries(wf.connections)) {
      assert.ok(names.has(from), "source " + from);
      for (const kind of Object.values(outs)) for (const br of kind) for (const t of br || []) assert.ok(names.has(t.node), from + " -> " + t.node);
    }
    assert.doesNotMatch(text, /AIza[0-9A-Za-z_-]{20}|sk_(test|live)_|rk_(test|live)_|whsec_|EAA[A-Za-z0-9]{20}|Bearer /);
    for (const m of text.match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g) || []) assert.match(m, /@example\.com$/);
    const stripped = text.replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, "");
    for (const m of stripped.match(/\+?\d[\d ()\-]{6,}\d/g) || []) {
      const d = m.replace(/\D/g, "");
      assert.ok(d === "86400000", "phone-like number in file: " + m); // 86400000 = ms per day, inside gym-logic.js
    }
  });

  test(name + ": every Code node that uses the logic contains gym-logic.js verbatim", () => {
    const { wf } = load(name);
    const used = wf.nodes.filter((n) => n.type === "n8n-nodes-base.code" && /\b(todayIn|parseAmount|newExpiry|nextId)\(/.test(n.parameters.jsCode));
    assert.ok(used.length >= 1, "at least one logic Code node");
    for (const n of used) assert.ok(n.parameters.jsCode.includes(LOGIC), n.name + " must contain gym-logic.js");
  });
}

test("GM Apply Payment: trigger inputs, nodes, wiring", () => {
  const { wf } = load(APPLY);
  const trig = wf.nodes.filter((n) => n.type === "n8n-nodes-base.executeWorkflowTrigger");
  assert.equal(trig.length, 1);
  assert.equal(trig[0].name, "When Executed by Another Workflow");
  const fields = trig[0].parameters.workflowInputs.values.map((v) => v.name);
  assert.deepEqual(fields, ["sheet_id", "member_id", "plan", "amount", "method", "date", "source", "external_ref", "mode", "notify"]);
  const reads = wf.nodes.filter((n) => n.type === "n8n-nodes-base.googleSheets" && n.parameters.operation === undefined);
  assert.deepEqual(reads.map((n) => n.parameters.sheetName.value).sort(), ["Members", "Payments", "Plans", "Settings"]);
  for (const r of reads) {
    assert.equal(r.alwaysOutputData, true, r.name + " must not stop on an empty sheet");
    assert.equal(r.parameters.documentId.mode, "id");
    assert.match(r.parameters.documentId.value, /sheet_id/);
  }
  const append = node(wf, "Append Payment");
  assert.equal(append.parameters.operation, "append");
  assert.equal(append.parameters.sheetName.value, "Payments");
  assert.equal(append.parameters.options.cellFormat, "RAW");
  const header = fs.readFileSync(path.join(TEMPLATE, "payments.csv"), "utf8").split(/\r?\n/)[0].split(",");
  assert.deepEqual(Object.keys(append.parameters.columns.value), header);
  const update = node(wf, "Update Member");
  assert.equal(update.parameters.operation, "update");
  assert.equal(update.parameters.sheetName.value, "Members");
  assert.deepEqual(update.parameters.columns.matchingColumns, ["member_id"]);
  assert.deepEqual(Object.keys(update.parameters.columns.value).sort(), ["expiry_date", "member_id", "plan", "status"]);
  assert.equal(update.parameters.options.cellFormat, "RAW");
  const send = node(wf, "Send Payment Message");
  assert.equal(send.type, "n8n-nodes-base.executeWorkflow");
  assert.equal(send.parameters.workflowId.mode, "id");
  assert.equal(send.parameters.workflowId.value, "PASTE_GM_SEND_MESSAGE_WORKFLOW_ID");
  assert.deepEqual(Object.keys(send.parameters.workflowInputs.value), ["workflow", "sheet_id", "member_id", "name", "phone", "email", "language", "template_base", "vars", "email_subject"]);
  assert.equal(send.parameters.workflowInputs.value.template_base, "payment");
  // order: Build Payment -> IF -> (true) Append -> Update -> Send Message? -> (true) Send -> Build Output; (false) -> Build Output; (IF false) Return Error, nothing written
  assert.deepEqual(targets(wf, "Build Payment"), ["Payment OK?"]);
  assert.deepEqual(targets(wf, "Payment OK?", 0), ["Append Payment"]);
  assert.deepEqual(targets(wf, "Payment OK?", 1), ["Return Error"]);
  assert.deepEqual(targets(wf, "Append Payment"), ["Update Member"]);
  assert.deepEqual(targets(wf, "Update Member"), ["Send Message?"]);
  assert.deepEqual(targets(wf, "Send Message?", 0), ["Send Payment Message"]);
  assert.deepEqual(targets(wf, "Send Message?", 1), ["Build Output"]);
  assert.deepEqual(targets(wf, "Send Payment Message"), ["Build Output"]);
  assert.deepEqual(targets(wf, "Return Error"), []);
});

// every node reachable from the given start nodes
function reach(wf, starts) {
  const seen = new Set();
  const stack = [...starts];
  while (stack.length) {
    const n = stack.pop();
    if (seen.has(n)) continue;
    seen.add(n);
    for (const kind of Object.values(wf.connections[n] || {})) for (const br of kind) for (const t of br || []) stack.push(t.node);
  }
  return seen;
}

test("GM Apply Payment: the no-message branch skips Send Payment Message but still reaches Build Output exactly once per path", () => {
  const { wf } = load(APPLY);
  const gate = node(wf, "Send Message?");
  assert.equal(gate.type, "n8n-nodes-base.if");
  assert.match(JSON.stringify(gate.parameters.conditions), /Build Payment.*.send/);
  const no = reach(wf, targets(wf, "Send Message?", 1));
  assert.ok(!no.has("Send Payment Message"), "false branch must not reach Send Payment Message");
  assert.ok(no.has("Build Output"), "false branch must reach Build Output");
  const yes = reach(wf, targets(wf, "Send Message?", 0));
  assert.ok(yes.has("Send Payment Message") && yes.has("Build Output"));
  // Build Output has exactly two incoming edges, one per path, so it runs once either way
  const incoming = Object.entries(wf.connections).flatMap(([from, o]) => o.main.flatMap((br, i) => (br || []).filter((t) => t.node === "Build Output").map(() => from + ":" + i)));
  assert.deepEqual(incoming.sort(), ["Send Message?:1", "Send Payment Message:0"]);
  // the unknown-member error path never reaches the message gate
  assert.ok(!reach(wf, ["Return Error"]).has("Send Message?"));
});

test("GM Record Payment: form fields, Config, Apply Payment call, completion page", () => {
  const { wf } = load(RECORD);
  const form = wf.nodes.find((n) => n.type === "n8n-nodes-base.formTrigger");
  assert.ok(form);
  const f = form.parameters.formFields.values;
  const by = (label) => f.find((x) => x.fieldLabel === label);
  assert.deepEqual(f.map((x) => x.fieldLabel), ["Member ID", "Plan", "Amount", "Method", "Payment date"]);
  assert.equal(by("Member ID").fieldType ?? "text", "text"); // n8n strips the default
  assert.equal(by("Member ID").requiredField, true);
  assert.equal(by("Plan").fieldType, "dropdown");
  assert.deepEqual(by("Plan").fieldOptions.values.map((o) => o.option), ["Monthly", "Quarterly", "Student Monthly"]);
  assert.equal(by("Amount").fieldType ?? "text", "text"); // n8n strips the default
  assert.equal(by("Amount").requiredField, true);
  assert.equal(by("Method").fieldType, "dropdown");
  assert.deepEqual(by("Method").fieldOptions.values.map((o) => o.option), ["cash", "card", "bank"]);
  assert.equal(by("Payment date").fieldType, "date");
  assert.ok(!by("Payment date").requiredField, "date optional: empty defaults to today in code");
  const config = node(wf, "Config");
  assert.equal(config.parameters.assignments.assignments.find((a) => a.name === "sheet_id").value, "PASTE_IRON_OAK_SHEET_ID");
  const apply = node(wf, "Apply Payment");
  assert.equal(apply.type, "n8n-nodes-base.executeWorkflow");
  assert.equal(apply.parameters.workflowId.mode, "id");
  assert.equal(apply.parameters.workflowId.value, "PASTE_GM_APPLY_PAYMENT_WORKFLOW_ID");
  const v = apply.parameters.workflowInputs.value;
  assert.deepEqual(Object.keys(v), ["sheet_id", "member_id", "plan", "amount", "method", "date", "source", "external_ref", "mode"]);
  assert.equal(v.mode, "renewal");
  assert.equal(v.source, "form");
  assert.equal(v.external_ref, "");
  const end = wf.nodes.find((n) => n.type === "n8n-nodes-base.form");
  assert.equal(end.parameters.operation, "completion");
  assert.match(end.parameters.completionMessage, /\$json\.message/);
  // a bad amount must reach the completion page without calling Apply Payment
  assert.deepEqual(targets(wf, "Input OK?", 0), ["Apply Payment"]);
  assert.deepEqual(targets(wf, "Input OK?", 1), ["Build Result"]);
  assert.deepEqual(targets(wf, "Apply Payment"), ["Build Result"]);
  assert.deepEqual(targets(wf, "Build Result"), [end.name]);
});

// ---------- behaviour: GM Apply Payment (Build Payment + Build Output) ----------
const TODAY = "2026-12-15";
const MEMBERS = csv("members.csv");
const PLANS = csv("plans.csv");
const PAYMENTS = csv("payments.csv");
const TIP = "Payment received — Iron Oak Fitness";

function apply(input, over) {
  const o = over || {};
  const full = Object.assign({ sheet_id: "S", workflow: "GM Apply Payment", member_id: "M0018", plan: "Monthly", amount: 40, method: "card", date: TODAY, source: "form", external_ref: "", mode: "renewal" }, input);
  return run(APPLY, "Build Payment", {
    Config: full,
    "Read Members": o.members || MEMBERS,
    "Read Plans": o.plans || PLANS,
    "Read Payments": o.payments || PAYMENTS,
    "Read Settings": o.settings || settingsItems(),
  })[0];
}

const CASES = [
  { id: "A", in: { member_id: "M0018", plan: "Monthly", amount: 40, method: "card" }, expiry: "2027-01-28", display: "28 Jan 2027", check: "ok", name: "Ryan Cooper", amount: "40 GBP" },
  { id: "B", in: { member_id: "M0019", plan: "Monthly", amount: 40, method: "cash" }, expiry: "2027-01-14", display: "14 Jan 2027", check: "ok", name: "Emily Ward", amount: "40 GBP" },
  { id: "C", in: { member_id: "M0020", plan: "Monthly", amount: 40, method: "bank" }, expiry: "2027-02-07", display: "7 Feb 2027", check: "ok", name: "Lucas Baker", amount: "40 GBP" },
  { id: "D", in: { member_id: "M0002", plan: "Monthly", amount: 30, method: "cash" }, expiry: "2027-01-15", display: "15 Jan 2027", check: "underpaid", name: "Amelia Clarke", amount: "30 GBP" },
];
for (const c of CASES) {
  test("Apply Payment case " + c.id + ": " + c.in.member_id + " -> " + c.expiry + " (" + c.check + ")", () => {
    const r = apply(c.in);
    assert.equal(r.ok, true);
    assert.deepEqual(r.payment, {
      payment_id: "P0005", member_id: c.in.member_id, date: TODAY, amount: c.in.amount, currency: "GBP",
      method: c.in.method, source: "form", external_ref: "", check: c.check, new_expiry: c.expiry,
    });
    assert.equal(typeof r.payment.amount, "number");
    assert.deepEqual(r.member_update, { member_id: c.in.member_id, expiry_date: c.expiry, plan: "Monthly", status: "active" });
    const m = r.message;
    assert.equal(m.template_base, "payment");
    assert.equal(m.member_id, c.in.member_id);
    assert.equal(m.name, c.name);
    assert.deepEqual(m.vars, [c.name.split(" ")[0], c.amount, "Monthly", c.display]);
    assert.equal(m.email_subject, TIP);
    assert.equal(m.sheet_id, "S");
    assert.equal(m.workflow, "GM Apply Payment");
    const out = run(APPLY, "Build Output", { "Build Payment": r })[0];
    assert.deepEqual(out, { payment_id: "P0005", new_expiry: c.expiry, check: c.check });
  });
}

test("Apply Payment: message goes through the real GM Send Message Build Plan (case A text and subject)", () => {
  const r = apply(CASES[0].in);
  const m = r.message;
  const settings = Object.assign({}, ...settingsItems().map((s) => ({ [s.key]: s.value })));
  const items = Object.entries(settings).map(([key, value]) => ({ key, value }));
  const input = Object.assign({ wa_phone_number_id: "1" }, m);
  const plan = run(SEND, "Build Plan", { Config: input, "When Executed by Another Workflow": input }, items)[0];
  assert.equal(plan.wa.template, "gym_payment_en");
  assert.equal(plan.mail.subject, TIP);
  assert.equal(plan.mail.body, "[TEST to: Ryan Cooper] Hi Ryan, thank you! We received 40 GBP for your Monthly membership. It is now active until 28 Jan 2027.");
});

test("Apply Payment: member id match is trimmed and case-insensitive; sheet id is used for the row", () => {
  const r = apply({ member_id: "  m0018 " });
  assert.equal(r.ok, true);
  assert.equal(r.payment.member_id, "M0018");
  assert.equal(r.member_update.member_id, "M0018");
});

test("Apply Payment: payment id continues after the highest existing id; empty Payments gives P0001", () => {
  assert.equal(apply({}, { payments: [{ payment_id: "P0001" }, { payment_id: "P0012" }] }).payment.payment_id, "P0013");
  assert.equal(apply({}, { payments: [{}] }).payment.payment_id, "P0001");
});

test("Apply Payment case E: unknown member returns the error, writes and sends nothing", () => {
  const r = apply({ member_id: "M9999" });
  assert.equal(r.ok, false);
  assert.equal(r.error, "Member M9999 not found");
  assert.equal(r.payment, undefined);
  assert.equal(r.member_update, undefined);
  assert.equal(r.message, undefined);
  const { wf } = load(APPLY);
  // the false branch of the IF leads only to Return Error, which has no further connections
  assert.deepEqual(targets(wf, "Payment OK?", 1), ["Return Error"]);
  assert.equal(wf.connections["Return Error"], undefined);
});

test("Apply Payment: unknown plan returns a clear error, nothing written", () => {
  const r = apply({ plan: "Gold" });
  assert.equal(r.ok, false);
  assert.equal(r.error, "Plan Gold not found");
});

test("Apply Payment: bad amount returns an error and writes nothing", () => {
  const r = apply({ amount: "free" });
  assert.equal(r.ok, false);
  assert.match(r.error, /positive number/);
});

test("Apply Payment: mode new uses the payment date as start", () => {
  const r = apply({ mode: "new", member_id: "M0018", date: "2026-12-15" });
  assert.equal(r.payment.new_expiry, "2027-01-14");
});

test("Apply Payment: Urdu member leaves the subject empty so GM Send Message picks the Urdu subject", () => {
  const members = MEMBERS.map((m) => (m.member_id === "M0018" ? Object.assign({}, m, { language: "ur" }) : m));
  const r = apply({}, { members });
  assert.equal(r.message.language, "ur");
  assert.equal(r.message.email_subject, "");
});

test("Apply Payment: blank date defaults to today (demo_today)", () => {
  const r = apply({ date: "" });
  assert.equal(r.payment.date, TODAY);
});

test("Apply Payment: notify blank or missing with consent yes -> send true", () => {
  assert.equal(apply({}).send, true);
  assert.equal(apply({ notify: "" }).send, true);
  assert.equal(apply({ notify: "yes" }).send, true);
  assert.equal(apply({ notify: " YES " }).send, true);
});

test("Apply Payment: notify no -> send false, payment and member update still built", () => {
  const r = apply({ notify: "no" });
  assert.equal(r.ok, true);
  assert.equal(r.send, false);
  assert.equal(r.payment.payment_id, "P0005");
  assert.equal(r.member_update.expiry_date, "2027-01-28");
});

test("Apply Payment case E: member without consent (M0005) -> P0005, 2027-01-16, send false", () => {
  const r = apply({ member_id: "M0005", method: "cash" });
  assert.equal(r.ok, true);
  assert.equal(r.send, false);
  assert.equal(r.payment.payment_id, "P0005");
  assert.equal(r.payment.new_expiry, "2027-01-16");
  assert.equal(r.payment.check, "ok");
  assert.equal(r.member_update.expiry_date, "2027-01-16");
  assert.deepEqual(run(APPLY, "Build Output", { "Build Payment": r })[0], { payment_id: "P0005", new_expiry: "2027-01-16", check: "ok" });
});

test("Apply Payment: consent is trimmed and case-insensitive; anything but yes means no message", () => {
  const withConsent = (c) => apply({}, { members: MEMBERS.map((m) => (m.member_id === "M0018" ? Object.assign({}, m, { consent: c }) : m)) }).send;
  assert.equal(withConsent(" Yes "), true);
  assert.equal(withConsent("no"), false);
  assert.equal(withConsent(""), false);
});

// ---------- behaviour: GM Record Payment ----------
function prepare(form) {
  return run(RECORD, "Prepare Input", { "Config": { sheet_id: "S" }, "Record Payment Form": form }, settingsItems())[0];
}
function result(j) {
  return run(RECORD, "Build Result", {}, [j])[0];
}

test("Record Payment: valid form, empty date defaults to demo today 2026-12-15", () => {
  const p = prepare({ "Member ID": " M0018 ", Plan: "Monthly", Amount: "£40", Method: "card", "Payment date": "" });
  assert.deepEqual(p, { ok: true, error: "", sheet_id: "S", member_id: "M0018", plan: "Monthly", amount: 40, method: "card", date: TODAY });
});

test("Record Payment: typed date is kept", () => {
  const p = prepare({ "Member ID": "M0018", Plan: "Monthly", Amount: "40", Method: "card", "Payment date": "2026-12-20" });
  assert.equal(p.date, "2026-12-20");
});

test("Record Payment case D: amount £30 becomes the number 30", () => {
  assert.equal(prepare({ "Member ID": "M0002", Plan: "Monthly", Amount: "£30", Method: "cash", "Payment date": "" }).amount, 30);
});

test("Record Payment case F: amount 'free' does not throw, error shows the text and says positive number", () => {
  const p = prepare({ "Member ID": "M0018", Plan: "Monthly", Amount: "free", Method: "card", "Payment date": "" });
  assert.equal(p.ok, false);
  assert.match(p.error, /positive number/);
  assert.match(p.error, /free/);
  const page = result(p);
  assert.equal(page.title, "Payment not saved");
  assert.equal(page.message, p.error);
});

test("Record Payment: bad date is shown as an error, not thrown", () => {
  const p = prepare({ "Member ID": "M0018", Plan: "Monthly", Amount: "40", Method: "card", "Payment date": "tomorrow" });
  assert.equal(p.ok, false);
  assert.match(p.error, /Date must be/);
});

test("Record Payment: completion page text for success and for 'not found'", () => {
  assert.deepEqual(result({ payment_id: "P0005", new_expiry: "2027-01-28", check: "ok" }), { title: "Payment saved", message: "Payment P0005 saved. New expiry: 28 Jan 2027. Check: ok." });
  assert.equal(result({ payment_id: "P0005", new_expiry: "2027-02-07", check: "ok" }).message, "Payment P0005 saved. New expiry: 7 Feb 2027. Check: ok.");
  assert.equal(result({ payment_id: "P0005", new_expiry: "2027-01-15", check: "underpaid" }).message, "Payment P0005 saved. New expiry: 15 Jan 2027. Check: underpaid.");
  assert.equal(result({ error: "Member M9999 not found" }).message, "Member M9999 not found");
});
