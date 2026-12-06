"use strict";
// Checks for GM Add Member (Task 7.6). Node built-in test runner, no dependencies.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.join(__dirname, "..");
const WF_DIR = path.join(ROOT, "workflows");
const TEMPLATE = path.join(ROOT, "sheet-template");
const LOGIC = fs.readFileSync(path.join(ROOT, "logic", "gym-logic.js"), "utf8");

const ADD = "GM-Add-Member.json";
const SEND = "GM-Send-Message.json";

// type -> allowed typeVersions, as listed in the installed n8n 2.50.5 node definitions.
const ALLOWED_VERSIONS = {
  "n8n-nodes-base.set": [3.4],
  "n8n-nodes-base.code": [2],
  "n8n-nodes-base.if": [2.2],
  "n8n-nodes-base.googleSheets": [4.7],
  "n8n-nodes-base.executeWorkflow": [1.3],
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
test("GM Add Member: parses, node versions match n8n 2.50.5, connections valid, settings, no secrets", () => {
  const { text, wf } = load(ADD);
  assert.equal(wf.name, "GM Add Member");
  assert.deepEqual(wf.pinData, {});
  assert.deepEqual(wf.meta, {});
  assert.equal(wf.active, false);
  assert.equal(wf.id, undefined);
  assert.equal(wf.versionId, undefined);
  assert.equal(wf.settings.errorWorkflow, "PASTE_GM_ERROR_HANDLER_WORKFLOW_ID");
  const names = new Set();
  const ids = new Set();
  for (const n of wf.nodes) {
    for (const f of ["type", "typeVersion", "position", "parameters", "name", "id"]) assert.ok(n[f] !== undefined, n.name + " missing " + f);
    assert.ok(!names.has(n.name), "duplicate node " + n.name);
    assert.ok(!ids.has(n.id), "duplicate id " + n.id);
    names.add(n.name);
    ids.add(n.id);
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
    assert.ok(m.replace(/\D/g, "") === "86400000", "phone-like number in file: " + m);
  }
});

test("GM Add Member: Code nodes that use the logic contain gym-logic.js verbatim", () => {
  const { wf } = load(ADD);
  const used = wf.nodes.filter((n) => n.type === "n8n-nodes-base.code" && /\b(todayIn|parseAmount|newExpiry|nextId)\(/.test(n.parameters.jsCode));
  assert.ok(used.length >= 1);
  for (const n of used) assert.ok(n.parameters.jsCode.includes(LOGIC), n.name + " must contain gym-logic.js");
});

test("GM Add Member: form fields", () => {
  const { wf } = load(ADD);
  const form = wf.nodes.find((n) => n.type === "n8n-nodes-base.formTrigger");
  assert.ok(form);
  const f = form.parameters.formFields.values;
  const by = (label) => f.find((x) => x.fieldLabel === label);
  const opts = (label) => by(label).fieldOptions.values.map((o) => o.option);
  assert.deepEqual(f.map((x) => x.fieldLabel), ["Name", "Phone", "Email", "Plan", "Start date", "Language", "Consent to messages", "First payment amount", "Payment method"]);
  assert.equal(by("Name").requiredField, true);
  assert.ok(!by("Phone").requiredField);
  assert.ok(!by("Email").requiredField);
  assert.equal(by("Plan").fieldType, "dropdown");
  assert.deepEqual(opts("Plan"), ["Monthly", "Quarterly", "Student Monthly"]);
  assert.equal(by("Start date").fieldType, "date");
  assert.ok(!by("Start date").requiredField, "empty start date defaults to today in code");
  assert.deepEqual(opts("Language"), ["en", "ur"]);
  assert.deepEqual(opts("Consent to messages"), ["yes", "no"]);
  assert.equal(by("First payment amount").requiredField, true);
  assert.equal(by("First payment amount").fieldType ?? "text", "text");
  assert.deepEqual(opts("Payment method"), ["cash", "card", "bank", "jazzcash", "easypaisa"]);
});

test("GM Add Member: Config, three reads, Append Members, Apply Payment and Send Welcome parameters", () => {
  const { wf } = load(ADD);
  const cfg = node(wf, "Config").parameters.assignments.assignments;
  assert.equal(cfg.find((a) => a.name === "sheet_id").value, "PASTE_IRON_OAK_SHEET_ID");
  assert.equal(cfg.find((a) => a.name === "workflow").value, "GM Add Member");
  const reads = wf.nodes.filter((n) => n.type === "n8n-nodes-base.googleSheets" && n.parameters.operation === undefined);
  assert.deepEqual(reads.map((n) => n.parameters.sheetName.value).sort(), ["Members", "Plans", "Settings"]);
  for (const r of reads) {
    assert.equal(r.alwaysOutputData, true, r.name + " must not stop on an empty sheet");
    assert.equal(r.parameters.documentId.mode, "id");
    assert.match(r.parameters.documentId.value, /sheet_id/);
  }
  const append = node(wf, "Append Member");
  assert.equal(append.parameters.operation, "append");
  assert.equal(append.parameters.sheetName.value, "Members");
  assert.equal(append.parameters.options.cellFormat, "RAW");
  const header = fs.readFileSync(path.join(TEMPLATE, "members.csv"), "utf8").split(/\r?\n/)[0].split(",");
  assert.deepEqual(Object.keys(append.parameters.columns.value), header);
  assert.deepEqual(append.parameters.columns.schema.map((s) => s.id), header);
  const apply = node(wf, "Apply Payment");
  assert.equal(apply.type, "n8n-nodes-base.executeWorkflow");
  assert.equal(apply.parameters.workflowId.mode, "id");
  assert.equal(apply.parameters.workflowId.value, "PASTE_GM_APPLY_PAYMENT_WORKFLOW_ID");
  const av = apply.parameters.workflowInputs.value;
  assert.deepEqual(Object.keys(av), ["sheet_id", "member_id", "plan", "amount", "method", "date", "source", "external_ref", "mode", "notify"]);
  assert.equal(av.source, "form");
  assert.equal(av.external_ref, "");
  assert.equal(av.mode, "new");
  assert.equal(av.notify, "no");
  const welcome = node(wf, "Send Welcome");
  assert.equal(welcome.type, "n8n-nodes-base.executeWorkflow");
  assert.equal(welcome.parameters.workflowId.mode, "id");
  assert.equal(welcome.parameters.workflowId.value, "PASTE_GM_SEND_MESSAGE_WORKFLOW_ID");
  assert.deepEqual(Object.keys(welcome.parameters.workflowInputs.value), ["workflow", "sheet_id", "member_id", "name", "phone", "email", "language", "template_base", "vars", "email_subject"]);
  assert.equal(welcome.parameters.workflowInputs.value.template_base, "welcome");
  const end = wf.nodes.find((n) => n.type === "n8n-nodes-base.form");
  assert.equal(end.parameters.operation, "completion");
  assert.match(end.parameters.completionMessage, /\$json\.message/);
  assert.match(end.parameters.completionTitle, /\$json\.title/);
});

test("GM Add Member: wiring (validation failure writes and calls nothing; welcome only on consent yes)", () => {
  const { wf } = load(ADD);
  const form = wf.nodes.find((n) => n.type === "n8n-nodes-base.formTrigger").name;
  assert.deepEqual(targets(wf, form), ["Config"]);
  assert.deepEqual(targets(wf, "Config"), ["Read Members"]);
  assert.deepEqual(targets(wf, "Read Members"), ["Read Plans"]);
  assert.deepEqual(targets(wf, "Read Plans"), ["Read Settings"]);
  assert.deepEqual(targets(wf, "Read Settings"), ["Prepare Member"]);
  assert.deepEqual(targets(wf, "Prepare Member"), ["Input OK?"]);
  assert.deepEqual(targets(wf, "Input OK?", 0), ["Append Member"]);
  assert.deepEqual(targets(wf, "Input OK?", 1), ["Build Result"]);
  const fail = reach(wf, targets(wf, "Input OK?", 1));
  for (const n of fail) {
    const t = node(wf, n).type;
    assert.ok(t !== "n8n-nodes-base.googleSheets" && t !== "n8n-nodes-base.executeWorkflow", "validation failure must not reach " + n);
  }
  assert.deepEqual(targets(wf, "Append Member"), ["Apply Payment"]);
  assert.deepEqual(targets(wf, "Apply Payment"), ["Apply OK?"]);
  assert.deepEqual(targets(wf, "Apply OK?", 0), ["Send Welcome?"]);
  assert.deepEqual(targets(wf, "Apply OK?", 1), ["Build Result"]);
  assert.deepEqual(targets(wf, "Send Welcome?", 0), ["Send Welcome"]);
  assert.deepEqual(targets(wf, "Send Welcome?", 1), ["Build Result"]);
  assert.deepEqual(targets(wf, "Send Welcome"), ["Build Result"]);
  assert.deepEqual(targets(wf, "Build Result"), [wf.nodes.find((n) => n.type === "n8n-nodes-base.form").name]);
  assert.match(JSON.stringify(node(wf, "Send Welcome?").parameters.conditions), /Prepare Member.*send_welcome/);
  // Send Welcome has exactly one incoming edge, the consent-yes branch
  const incoming = Object.entries(wf.connections).flatMap(([from, o]) => o.main.flatMap((br, i) => (br || []).filter((t) => t.node === "Send Welcome").map(() => from + ":" + i)));
  assert.deepEqual(incoming, ["Send Welcome?:0"]);
});

// ---------- behaviour ----------
const TODAY = "2026-12-15";
const MEMBERS = csv("members.csv");
const PLANS = csv("plans.csv");
const SETTINGS = csv("settings.csv");

const FORM = { Name: "Test Person", Phone: "+44 7700 900121", Email: "test.person@example.com", Plan: "Monthly", "Start date": "", Language: "en", "Consent to messages": "yes", "First payment amount": "40", "Payment method": "cash" };
function prepare(over, o) {
  const opt = o || {};
  return run(ADD, "Prepare Member", {
    Config: { sheet_id: "S", workflow: "GM Add Member" },
    "Add Member Form": Object.assign({}, FORM, over),
    "Read Members": opt.members || MEMBERS,
    "Read Plans": opt.plans || PLANS,
  }, SETTINGS)[0];
}
function page(prep, apply) {
  return run(ADD, "Build Result", { "Prepare Member": prep, "Apply Payment": apply }, [])[0];
}
function sendPlan(msg) {
  const items = SETTINGS;
  const input = Object.assign({ wa_phone_number_id: "1" }, msg);
  return run(SEND, "Build Plan", { Config: input, "When Executed by Another Workflow": input }, items)[0];
}

test("Add Member case A: M0021, expiry 2027-01-14, row, Apply Payment args, welcome inputs", () => {
  const p = prepare({});
  assert.equal(p.ok, true);
  assert.equal(p.error, "");
  assert.deepEqual(p.member, {
    member_id: "M0021", name: "Test Person", phone: "+44 7700 900121", email: "test.person@example.com", plan: "Monthly",
    start_date: TODAY, expiry_date: "2027-01-14", status: "active", consent: "yes", language: "en",
    reminder_sent_for: "", expired_notice_sent_for: "", notes: "",
  });
  assert.deepEqual(p.apply, {
    sheet_id: "S", member_id: "M0021", plan: "Monthly", amount: 40, method: "cash", date: TODAY,
    source: "form", external_ref: "", mode: "new", notify: "no",
  });
  assert.equal(typeof p.apply.amount, "number");
  assert.equal(p.send_welcome, true);
  assert.deepEqual(p.welcome, {
    workflow: "GM Add Member", sheet_id: "S", member_id: "M0021", name: "Test Person", phone: "+44 7700 900121",
    email: "test.person@example.com", language: "en", template_base: "welcome",
    vars: ["Test", "Iron Oak Fitness", "Monthly", "14 Jan 2027"], email_subject: "Welcome to Iron Oak Fitness",
  });
  assert.deepEqual(Object.keys(p.member), Object.keys(node(load(ADD).wf, "Append Member").parameters.columns.value));
});

test("Add Member case A: welcome through the real Send Message Build Plan (text, subject, WhatsApp to the operator)", () => {
  const plan = sendPlan(prepare({}).welcome);
  assert.equal(plan.wa.template, "gym_welcome_en");
  assert.equal(plan.wa.send, true);
  assert.equal(plan.mail.subject, "Welcome to Iron Oak Fitness");
  assert.equal(plan.mail.body, "[TEST to: Test Person] Hi Test, welcome to Iron Oak Fitness! Your Monthly membership is active until 14 Jan 2027. See you at the gym.");
});

test("Add Member case A: completion page has the member id and display date", () => {
  const p = prepare({});
  const r = page(p, { payment_id: "P0005", new_expiry: "2027-01-14", check: "ok" });
  assert.deepEqual(r, { title: "Member added", message: "Member M0021 added. Expiry: 14 Jan 2027." });
});

test("Add Member case B: consent no -> member and payment still built, no welcome", () => {
  const p = prepare({ "Consent to messages": "no" });
  assert.equal(p.ok, true);
  assert.equal(p.member.consent, "no");
  assert.equal(p.member.member_id, "M0021");
  assert.equal(p.member.expiry_date, "2027-01-14");
  assert.equal(p.apply.member_id, "M0021");
  assert.equal(p.send_welcome, false);
});

test("Add Member case C: phone typed locally is kept as typed; Send Message skips WhatsApp as invalid phone", () => {
  const p = prepare({ Phone: "07700 900123" });
  assert.equal(p.ok, true);
  assert.equal(p.member.phone, "07700 900123");
  assert.equal(p.welcome.phone, "07700 900123");
  const plan = sendPlan(p.welcome);
  assert.equal(plan.wa.send, false);
  assert.equal(plan.wa.reason, "invalid phone");
  assert.equal(plan.mail.primaryTo, "operator@example.com");
});

test("Add Member case F: amount 'free' -> error naming the text, no row, no apply, page says Member not added", () => {
  const p = prepare({ "First payment amount": "free" });
  assert.equal(p.ok, false);
  assert.match(p.error, /positive number/);
  assert.match(p.error, /free/);
  assert.equal(p.member, undefined);
  assert.equal(p.apply, undefined);
  assert.equal(p.welcome, undefined);
  assert.deepEqual(page(p, undefined), { title: "Member not added", message: p.error });
});

test("Add Member: empty or blank name is rejected before any write", () => {
  for (const name of ["", "   "]) {
    const p = prepare({ Name: name });
    assert.equal(p.ok, false);
    assert.match(p.error, /Name is required/);
    assert.equal(p.member, undefined);
  }
});

test("Add Member: unknown plan is rejected", () => {
  const p = prepare({ Plan: "Gold" });
  assert.equal(p.ok, false);
  assert.equal(p.error, "Plan Gold not found");
});

test("Add Member: typed start date 2026-12-20 -> expiry 2027-01-19 and payment date follows the start", () => {
  const p = prepare({ "Start date": "2026-12-20" });
  assert.equal(p.member.start_date, "2026-12-20");
  assert.equal(p.member.expiry_date, "2027-01-19");
  assert.equal(p.apply.date, "2026-12-20");
  assert.equal(p.welcome.vars[3], "19 Jan 2027");
});

test("Add Member: DD/MM/YYYY start date is normalised; bad start date is rejected", () => {
  assert.equal(prepare({ "Start date": "20/12/2026" }).member.start_date, "2026-12-20");
  const p = prepare({ "Start date": "tomorrow" });
  assert.equal(p.ok, false);
  assert.match(p.error, /Date must be/);
});

test("Add Member: Quarterly plan and £ amount", () => {
  const p = prepare({ Plan: "Quarterly", "First payment amount": "£110" });
  assert.equal(p.member.expiry_date, "2027-03-15");
  assert.equal(p.apply.amount, 110);
});

test("Add Member: Urdu language leaves the subject empty so Send Message uses its Urdu default", () => {
  const p = prepare({ Language: "ur" });
  assert.equal(p.member.language, "ur");
  assert.equal(p.welcome.language, "ur");
  assert.equal(p.welcome.email_subject, "");
  const plan = sendPlan(p.welcome);
  assert.equal(plan.wa.template, "gym_welcome_ur");
  assert.equal(plan.mail.subject, "Iron Oak Fitness mein khush aamdeed");
});

test("Add Member: new id continues after the highest existing id; empty Members gives M0001", () => {
  assert.equal(prepare({}, { members: [{ member_id: "M0003" }, { member_id: "M0040" }] }).member.member_id, "M0041");
  assert.equal(prepare({}, { members: [{}] }).member.member_id, "M0001");
});

test("Add Member: consent is trimmed and case-insensitive, anything but yes stores no", () => {
  assert.equal(prepare({ "Consent to messages": " YES " }).member.consent, "yes");
  assert.equal(prepare({ "Consent to messages": "maybe" }).member.consent, "no");
});

test("Add Member: name, phone and email are trimmed; empty phone and email are kept empty", () => {
  const p = prepare({ Name: "  Test Person ", Phone: "", Email: "" });
  assert.equal(p.member.name, "Test Person");
  assert.equal(p.member.phone, "");
  assert.equal(p.member.email, "");
  assert.equal(p.welcome.vars[0], "Test");
});

test("Add Member: if Apply Payment returns an error the page says so and keeps the member id", () => {
  const p = prepare({});
  const r = page(p, { error: "Plan Monthly not found" });
  assert.equal(r.title, "Member added, payment not saved");
  assert.match(r.message, /M0021/);
  assert.match(r.message, /Plan Monthly not found/);
  const none = page(p, {});
  assert.equal(none.title, "Member added, payment not saved");
});
