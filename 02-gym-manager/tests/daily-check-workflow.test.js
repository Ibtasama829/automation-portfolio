"use strict";
// Checks for GM Daily Check (Task 7.7). Node built-in test runner, no dependencies.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.join(__dirname, "..");
const WF_DIR = path.join(ROOT, "workflows");
const TEMPLATE = path.join(ROOT, "sheet-template");
const LOGIC = fs.readFileSync(path.join(ROOT, "logic", "gym-logic.js"), "utf8");
const DAILY = "GM-Daily-Check.json";

const ALLOWED_VERSIONS = {
  "n8n-nodes-base.set": [3.4],
  "n8n-nodes-base.code": [2],
  "n8n-nodes-base.if": [2.2],
  "n8n-nodes-base.googleSheets": [4.7],
  "n8n-nodes-base.executeWorkflow": [1.3],
  "n8n-nodes-base.scheduleTrigger": [1.3],
  "n8n-nodes-base.manualTrigger": [1],
  "n8n-nodes-base.splitInBatches": [3],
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
function csvFile(file) {
  const lines = fs.readFileSync(file, "utf8").split(/\r?\n/).filter((l) => l.trim() !== "");
  const head = lines[0].split(",");
  return lines.slice(1).map((l) => {
    const c = l.split(",");
    const o = {};
    head.forEach((h, i) => { o[h] = c[i] === undefined ? "" : c[i]; });
    return o;
  });
}
const csv = (name) => csvFile(path.join(TEMPLATE, name));
const csvLocal = (name) => csvFile(path.join(TEMPLATE, "local", name));
function run(nodeName, nodes, items) {
  const { wf } = load(DAILY);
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
test("GM Daily Check: parses, node versions, settings, placeholders, no secrets", () => {
  const { text, wf } = load(DAILY);
  assert.equal(wf.name, "GM Daily Check");
  assert.deepEqual(wf.pinData, {});
  assert.deepEqual(wf.meta, {});
  assert.equal(wf.active, false);
  assert.equal(wf.id, undefined);
  assert.equal(wf.versionId, undefined);
  assert.equal(wf.settings.errorWorkflow, "PASTE_GM_ERROR_HANDLER_WORKFLOW_ID");
  assert.equal(wf.settings.timezone, "Europe/London");
  assert.equal(wf.settings.callerPolicy, "workflowsFromSameOwner");
  assert.equal(wf.settings.executionOrder, "v1");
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
  for (const [from, outs] of Object.entries(wf.connections)) {
    assert.ok(names.has(from), "source " + from);
    for (const kind of Object.values(outs)) for (const br of kind) for (const t of br || []) assert.ok(names.has(t.node), from + " -> " + t.node);
  }
  assert.doesNotMatch(text, /AIza[0-9A-Za-z_-]{20}|sk_(test|live)_|rk_(test|live)_|whsec_|EAA[A-Za-z0-9]{20}|Bearer |instanceId|cachedResultUrl/);
  for (const m of text.match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g) || []) assert.match(m, /@example\.com$/);
  const stripped = text.replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, "");
  for (const m of stripped.match(/\+?\d[\d ()\-]{6,}\d/g) || []) assert.ok(m.replace(/\D/g, "") === "86400000", "phone-like number in file: " + m);
});

test("GM Daily Check: schedule at 09:00 and manual trigger both feed Config; Config holds placeholders", () => {
  const { wf } = load(DAILY);
  const sched = wf.nodes.filter((n) => n.type === "n8n-nodes-base.scheduleTrigger");
  const manual = wf.nodes.filter((n) => n.type === "n8n-nodes-base.manualTrigger");
  assert.equal(sched.length, 1);
  assert.equal(manual.length, 1);
  assert.equal(sched[0].parameters.rule.interval[0].triggerAtHour, 9);
  assert.deepEqual(targets(wf, sched[0].name), ["Config"]);
  assert.deepEqual(targets(wf, manual[0].name), ["Config"]);
  const cfg = node(wf, "Config").parameters.assignments.assignments;
  assert.equal(cfg.find((a) => a.name === "sheet_id").value, "PASTE_IRON_OAK_SHEET_ID");
  assert.equal(cfg.find((a) => a.name === "workflow").value, "GM Daily Check");
  assert.deepEqual(targets(wf, "Config"), ["Read Settings"]);
  assert.deepEqual(targets(wf, "Read Settings"), ["Read Members"]);
  assert.deepEqual(targets(wf, "Read Members"), ["Read Plans"]);
  assert.deepEqual(targets(wf, "Read Plans"), ["Build Actions"]);
});

test("GM Daily Check: three reads, never stop on an empty sheet", () => {
  const { wf } = load(DAILY);
  const reads = wf.nodes.filter((n) => n.type === "n8n-nodes-base.googleSheets" && n.parameters.operation === undefined);
  assert.deepEqual(reads.map((n) => n.parameters.sheetName.value).sort(), ["Members", "Plans", "Settings"]);
  for (const r of reads) {
    assert.equal(r.alwaysOutputData, true);
    assert.equal(r.executeOnce, true);
    assert.equal(r.parameters.documentId.mode, "id");
    assert.match(r.parameters.documentId.value, /\$\('Config'\)\.first\(\)\.json\.sheet_id/);
  }
});

test("GM Daily Check: Code nodes that use the logic contain gym-logic.js verbatim", () => {
  const { wf } = load(DAILY);
  const used = wf.nodes.filter((n) => n.type === "n8n-nodes-base.code" && /\b(todayIn|dailyActions)\(/.test(n.parameters.jsCode));
  assert.ok(used.length >= 1);
  for (const n of used) assert.ok(n.parameters.jsCode.includes(LOGIC), n.name + " must contain gym-logic.js");
});

test("GM Daily Check: Build Actions fans out to status, error and send branches (sends last)", () => {
  const { wf } = load(DAILY);
  assert.deepEqual(targets(wf, "Build Actions"), ["Status Rows", "Error Rows", "Send Items"]);
  assert.deepEqual(targets(wf, "Status Rows"), ["Update Status"]);
  assert.deepEqual(targets(wf, "Error Rows"), ["Append Error Log"]);
  assert.deepEqual(targets(wf, "Send Items"), ["Loop Over Items"]);
  const upd = node(wf, "Update Status");
  assert.equal(upd.parameters.operation, "update");
  assert.equal(upd.parameters.sheetName.value, "Members");
  assert.deepEqual(upd.parameters.columns.matchingColumns, ["member_id"]);
  assert.deepEqual(Object.keys(upd.parameters.columns.value), ["member_id", "status"]);
  assert.equal(upd.parameters.options.cellFormat, "RAW");
  const logHeader = ["time", "workflow", "member_id", "action", "channel", "result", "detail"];
  for (const name of ["Append Error Log", "Append Skip Log"]) {
    const a = node(wf, name);
    assert.equal(a.parameters.operation, "append");
    assert.equal(a.parameters.sheetName.value, "Log");
    assert.equal(a.parameters.options.cellFormat, "RAW");
    assert.deepEqual(Object.keys(a.parameters.columns.value), logHeader);
    assert.deepEqual(a.parameters.columns.schema.map((s) => s.id), logHeader);
  }
});

test("GM Daily Check: Loop Over Items has batch size 1; Send Message inputs; loop wiring", () => {
  const { wf } = load(DAILY);
  const loop = node(wf, "Loop Over Items");
  assert.equal(loop.type, "n8n-nodes-base.splitInBatches");
  assert.ok(loop.parameters.batchSize === undefined || loop.parameters.batchSize === 1); // n8n strips the default (1) on export
  assert.deepEqual(targets(wf, "Loop Over Items", 0), []);
  assert.deepEqual(targets(wf, "Loop Over Items", 1), ["Send Message"]);
  const send = node(wf, "Send Message");
  assert.equal(send.type, "n8n-nodes-base.executeWorkflow");
  assert.equal(send.parameters.workflowId.mode, "id");
  assert.equal(send.parameters.workflowId.value, "PASTE_GM_SEND_MESSAGE_WORKFLOW_ID");
  assert.deepEqual(Object.keys(send.parameters.workflowInputs.value), ["workflow", "sheet_id", "member_id", "name", "phone", "email", "language", "template_base", "vars", "email_subject"]);
  assert.equal(send.parameters.workflowInputs.value.email_subject, "");
  assert.match(send.parameters.workflowInputs.value.workflow, /Config/);
  assert.equal(send.onError, "continueRegularOutput");
  assert.deepEqual(targets(wf, "Send Message"), ["Decide Guard"]);
  assert.deepEqual(targets(wf, "Decide Guard"), ["Sent?"]);
  assert.deepEqual(targets(wf, "Sent?", 0), ["Is Reminder?"]);
  assert.deepEqual(targets(wf, "Sent?", 1), ["Append Skip Log"]);
  assert.deepEqual(targets(wf, "Is Reminder?", 0), ["Write Reminder Guard"]);
  assert.deepEqual(targets(wf, "Is Reminder?", 1), ["Write Expired Guard"]);
  for (const n of ["Write Reminder Guard", "Write Expired Guard", "Append Skip Log"]) assert.deepEqual(targets(wf, n), ["Loop Over Items"]);
});

test("GM Daily Check: guard writes are reachable only after Send Message and only through the 'sent' check", () => {
  const { wf } = load(DAILY);
  const incoming = (target) => Object.entries(wf.connections).flatMap(([from, o]) => o.main.flatMap((br, i) => (br || []).filter((t) => t.node === target).map(() => from + ":" + i)));
  assert.deepEqual(incoming("Write Reminder Guard"), ["Is Reminder?:0"]);
  assert.deepEqual(incoming("Write Expired Guard"), ["Is Reminder?:1"]);
  assert.deepEqual(incoming("Is Reminder?"), ["Sent?:0"]);
  assert.deepEqual(incoming("Sent?"), ["Decide Guard:0"]);
  assert.deepEqual(incoming("Decide Guard"), ["Send Message:0"]);
  assert.deepEqual(incoming("Send Message"), ["Loop Over Items:1"]);
  // Nothing outside the send loop can reach a guard write.
  for (const start of ["Status Rows", "Error Rows"]) {
    const r = reach(wf, [start]);
    assert.ok(!r.has("Write Reminder Guard") && !r.has("Write Expired Guard"), start + " must not reach a guard write");
  }
  assert.match(JSON.stringify(node(wf, "Sent?").parameters.conditions), /\$json\.sent/);
  const w1 = node(wf, "Write Reminder Guard").parameters;
  const w2 = node(wf, "Write Expired Guard").parameters;
  assert.deepEqual(Object.keys(w1.columns.value), ["member_id", "reminder_sent_for"]);
  assert.deepEqual(Object.keys(w2.columns.value), ["member_id", "expired_notice_sent_for"]);
  for (const w of [w1, w2]) {
    assert.equal(w.operation, "update");
    assert.equal(w.sheetName.value, "Members");
    assert.deepEqual(w.columns.matchingColumns, ["member_id"]);
    assert.equal(w.options.cellFormat, "RAW");
  }
});

// ---------- behaviour ----------
const IRON = { members: csv("members.csv"), plans: csv("plans.csv"), settings: csv("settings.csv") };
const LOCAL = { members: csvLocal("members.csv"), plans: csvLocal("plans.csv"), settings: csvLocal("settings.csv") };
function build(d, over) {
  const o = over || {};
  return run("Build Actions", {
    Config: { sheet_id: "S", workflow: "GM Daily Check" },
    "Read Settings": o.settings || d.settings,
    "Read Members": o.members || d.members,
    "Read Plans": o.plans || d.plans,
  }, [])[0];
}
const STRIPE = "https://pay.example.com/monthly";
const withStripe = (plans) => plans.map((p) => (p.plan === "Monthly" ? Object.assign({}, p, { stripe_link: STRIPE }) : p));
const byId = (arr, id) => arr.find((s) => s.member_id === id);

test("Daily Check case A: exactly the 7 sends, with template, language and vars", () => {
  const r = build(IRON, { plans: withStripe(IRON.plans) });
  assert.equal(r.today, "2026-12-15");
  assert.deepEqual(r.sends.map((s) => s.member_id), ["M0001", "M0002", "M0003", "M0006", "M0015", "M0016", "M0017"]);
  const m1 = byId(r.sends, "M0001");
  assert.equal(m1.template_base, "reminder");
  assert.equal(m1.language, "en");
  assert.equal(m1.name, "Oliver Bennett");
  assert.equal(m1.phone, "+44 7700 900101");
  assert.equal(m1.email, "oliver.bennett@example.com");
  assert.deepEqual(m1.vars, ["Oliver", "Iron Oak Fitness", "17 Dec 2026", "40 GBP", "Pay online: " + STRIPE + "?client_reference_id=M0001"]);
  assert.equal(m1.guard_column, "reminder_sent_for");
  assert.equal(m1.guard_value, "2026-12-17");
  assert.equal(byId(r.sends, "M0002").guard_value, "2026-12-16");
  assert.equal(byId(r.sends, "M0003").guard_value, "2026-12-15");
  assert.equal(byId(r.sends, "M0003").vars[2], "15 Dec 2026");
  const m15 = byId(r.sends, "M0015");
  assert.equal(m15.language, "ur");
  assert.equal(m15.template_base, "reminder");
  const m6 = byId(r.sends, "M0006");
  assert.equal(m6.template_base, "expired");
  assert.deepEqual(m6.vars, ["Mia", "Iron Oak Fitness", "14 Dec 2026"]);
  assert.equal(m6.guard_column, "expired_notice_sent_for");
  assert.equal(m6.guard_value, "2026-12-14");
  assert.equal(byId(r.sends, "M0017").phone, "");
  assert.equal(byId(r.sends, "M0016").email, "");
  assert.deepEqual(r.error_rows, []);
});

test("Daily Check: front-desk text when the plan has no stripe link (Iron Oak sample) or Stripe is off", () => {
  const r = build(IRON);
  assert.equal(byId(r.sends, "M0001").vars[4], "Please pay at the front desk.");
  const off = build(IRON, { plans: withStripe(IRON.plans), settings: IRON.settings.map((s) => (s.key === "stripe_enabled" ? { key: "stripe_enabled", value: "no" } : s)) });
  assert.equal(byId(off.sends, "M0001").vars[4], "Please pay at the front desk.");
  assert.equal(byId(off.sends, "M0015").vars[4], "Fee front desk par jama karwayein.");
});

test("Daily Check case A: status changes for exactly M0001-M0005 and M0015-M0017", () => {
  const r = build(IRON);
  assert.deepEqual(r.status_updates.map((s) => s.member_id), ["M0001", "M0002", "M0003", "M0004", "M0005", "M0015", "M0016", "M0017"]);
  for (const s of r.status_updates) assert.deepEqual(Object.keys(s), ["member_id", "status"]);
  for (const s of r.status_updates) assert.equal(s.status, "expiring");
});

test("Daily Check: status compared trimmed and case-insensitive (no write when only case differs)", () => {
  const members = IRON.members.map((m) => (m.member_id === "M0001" ? Object.assign({}, m, { status: " Expiring " }) : m));
  const r = build(IRON, { members });
  assert.ok(!r.status_updates.some((s) => s.member_id === "M0001"));
  assert.ok(r.status_updates.some((s) => s.member_id === "M0002"));
});

test("Daily Check case B: re-run with guards set gives 0 sends and 0 status writes", () => {
  const r = build(IRON);
  const members = IRON.members.map((m) => {
    const s = byId(r.sends, m.member_id);
    const up = byId(r.status_updates, m.member_id);
    const o = Object.assign({}, m);
    if (up) o.status = up.status;
    if (s) o[s.guard_column] = s.guard_value;
    return o;
  });
  const again = build(IRON, { members });
  assert.deepEqual(again.sends, []);
  assert.deepEqual(again.status_updates, []);
  assert.deepEqual(again.error_rows, []);
});

test("Daily Check case C: bad date in M0010 gives one error row and the rest are processed", () => {
  const members = IRON.members.map((m) => (m.member_id === "M0010" ? Object.assign({}, m, { expiry_date: "32/13/2026" }) : m));
  const r = build(IRON, { members });
  assert.equal(r.error_rows.length, 1);
  const e = r.error_rows[0];
  assert.equal(e.workflow, "GM Daily Check");
  assert.equal(e.member_id, "M0010");
  assert.equal(e.action, "error");
  assert.equal(e.channel, "");
  assert.equal(e.result, "failed");
  assert.match(e.detail, /32\/13\/2026/);
  assert.match(e.time, /^\d{4}-\d{2}-\d{2}T/);
  assert.deepEqual(Object.keys(e), ["time", "workflow", "member_id", "action", "channel", "result", "detail"]);
  assert.deepEqual(r.sends.map((s) => s.member_id), ["M0001", "M0002", "M0003", "M0006", "M0015", "M0016", "M0017"]);
  assert.ok(!r.status_updates.some((s) => s.member_id === "M0010"));
});

test("Daily Check: bad guard text logs an error even when a status change is also reported", () => {
  const members = IRON.members.map((m) => (m.member_id === "M0001" ? Object.assign({}, m, { reminder_sent_for: "soon" }) : m));
  const r = build(IRON, { members });
  assert.ok(r.error_rows.some((e) => e.member_id === "M0001" && e.action === "error" && /Guard/.test(e.detail)));
  assert.ok(!r.sends.some((s) => s.member_id === "M0001"));
  assert.ok(r.status_updates.some((s) => s.member_id === "M0001"));
});

test("Daily Check case D: Shaheen sample (L0001 ur, L0004 en with front-desk text, L0002 expired)", () => {
  const r = build(LOCAL);
  assert.equal(r.today, "2026-12-15");
  assert.deepEqual(r.sends.map((s) => s.member_id), ["L0001", "L0002", "L0004"]);
  const l1 = byId(r.sends, "L0001");
  assert.equal(l1.language, "ur");
  assert.deepEqual(l1.vars, ["Ali", "Shaheen Fitness Club", "17 Dec 2026", "3000 PKR", "Fee front desk par jama karwayein."]);
  const l4 = byId(r.sends, "L0004");
  assert.equal(l4.language, "en");
  assert.deepEqual(l4.vars, ["Hina", "Shaheen Fitness Club", "16 Dec 2026", "3000 PKR", "Please pay at the front desk."]);
  const l2 = byId(r.sends, "L0002");
  assert.equal(l2.template_base, "expired");
  assert.equal(l2.language, "ur");
  assert.equal(l2.guard_value, "2026-12-14");
  assert.deepEqual(r.status_updates.map((s) => s.member_id), ["L0001", "L0004"]);
});

test("Daily Check: language falls back to Settings default_language", () => {
  const members = LOCAL.members.map((m) => (m.member_id === "L0004" ? Object.assign({}, m, { language: "" }) : m));
  const r = build(LOCAL, { members });
  assert.equal(byId(r.sends, "L0004").language, "ur");
});

test("Daily Check: plan not found -> error row for that member, no send, run continues", () => {
  const plans = IRON.plans.filter((p) => p.plan !== "Monthly");
  const r = build(IRON, { plans });
  assert.ok(!r.sends.some((s) => s.template_base === "reminder"));
  const e = r.error_rows.filter((x) => x.member_id === "M0001");
  assert.equal(e.length, 1);
  assert.equal(e[0].action, "error");
  assert.match(e[0].detail, /Monthly/);
  assert.ok(r.sends.some((s) => s.member_id === "M0006"), "expired notices need no plan");
});

test("Daily Check: empty or unreadable Settings throws a clear message", () => {
  assert.throws(() => build(IRON, { settings: [{}] }), /Settings tab is empty/);
  assert.throws(() => build(IRON, { settings: IRON.settings.filter((s) => s.key !== "reminder_days") }), /reminder_days/);
});

test("Daily Check: empty Members sheet gives nothing to do and no crash", () => {
  const r = build(IRON, { members: [{}] });
  assert.deepEqual(r.sends, []);
  assert.deepEqual(r.status_updates, []);
  assert.deepEqual(r.error_rows, []);
});

test("Daily Check: explode nodes return one item per entry and zero items when empty", () => {
  const r = build(IRON);
  assert.equal(run("Status Rows", {}, [r]).length, 8);
  assert.equal(run("Send Items", {}, [r]).length, 7);
  assert.equal(run("Error Rows", {}, [r]).length, 0);
  const none = { status_updates: [], sends: [], error_rows: [] };
  assert.equal(run("Status Rows", {}, [none]).length, 0);
  assert.equal(run("Send Items", {}, [none]).length, 0);
});

// ---------- guard decision ----------
const CUR = { member_id: "M0001", send: "reminder", guard_column: "reminder_sent_for", guard_value: "2026-12-17" };
const decide = (cur, out) => run("Decide Guard", { "Loop Over Items": cur }, [out])[0];

test("Decide Guard: sent/sent and sent/failed set the guard", () => {
  for (const out of [{ whatsapp: "sent", email: "sent" }, { whatsapp: "sent", email: "failed" }, { whatsapp: "failed", email: "sent" }, { whatsapp: "skipped", email: "sent" }]) {
    const d = decide(CUR, out);
    assert.equal(d.sent, true);
    assert.equal(d.member_id, "M0001");
    assert.equal(d.send, "reminder");
    assert.equal(d.guard_value, "2026-12-17");
  }
  const e = decide({ member_id: "M0006", send: "expired_notice", guard_column: "expired_notice_sent_for", guard_value: "2026-12-14" }, { whatsapp: "sent", email: "skipped" });
  assert.equal(e.sent, true);
  assert.equal(e.send, "expired_notice");
});

test("Decide Guard: skipped/skipped -> no guard, skipped Log row", () => {
  const d = decide({ member_id: "M0016", send: "reminder", guard_column: "reminder_sent_for", guard_value: "2026-12-16" }, { whatsapp: "skipped", email: "skipped" });
  assert.equal(d.sent, false);
  assert.equal(d.workflow, "GM Daily Check");
  assert.equal(d.member_id, "M0016");
  assert.equal(d.action, "reminder");
  assert.equal(d.channel, "none");
  assert.equal(d.result, "skipped");
  assert.equal(d.detail, "nothing sent; guard not set");
  assert.match(d.time, /^\d{4}-\d{2}-\d{2}T/);
  const x = decide({ member_id: "M0006", send: "expired_notice", guard_column: "expired_notice_sent_for", guard_value: "2026-12-14" }, { whatsapp: "failed", email: "failed" });
  assert.equal(x.sent, false);
  assert.equal(x.action, "expired");
});

test("Decide Guard: a Send Message error output is logged as failed, guard not set", () => {
  const d = decide(CUR, { error: "Workflow does not exist" });
  assert.equal(d.sent, false);
  assert.equal(d.result, "failed");
  assert.match(d.detail, /Workflow does not exist/);
  assert.match(d.detail, /guard not set/);
});
