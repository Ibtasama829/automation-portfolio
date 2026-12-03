"use strict";
// Structure checks for the n8n workflow files (Task 7.4). Node built-in test runner, no dependencies.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.join(__dirname, "..");
const WF_DIR = path.join(ROOT, "workflows");
const LOGIC = fs.readFileSync(path.join(ROOT, "logic", "gym-logic.js"), "utf8");
const MESSAGES = fs.readFileSync(path.join(ROOT, "messages.md"), "utf8").split("\r\n").join("\n");

const FILES = {
  send: "GM-Send-Message.json",
  error: "GM-Error-Handler.json",
  harness: "GM-Test-Send-Message.json",
};

// type -> the exact typeVersion used, as listed in the installed n8n 2.50.5 node definitions
// (n8n-nodes-base/dist/nodes/*). Any other version fails the test.
const ALLOWED_VERSIONS = {
  "n8n-nodes-base.set": [3.4],
  "n8n-nodes-base.code": [2],
  "n8n-nodes-base.if": [2.2],
  "n8n-nodes-base.filter": [2.2],
  "n8n-nodes-base.googleSheets": [4.7],
  "n8n-nodes-base.gmail": [2.2],
  "n8n-nodes-base.httpRequest": [4.5],
  "n8n-nodes-base.executeWorkflow": [1.3],
  "n8n-nodes-base.executeWorkflowTrigger": [1.1],
  "n8n-nodes-base.errorTrigger": [1],
  "n8n-nodes-base.manualTrigger": [1],
};
const ALLOWED_CREDENTIAL_NAMES = ["Google Sheets account", "Gmail account", "WhatsApp GM"];

function load(name) {
  const file = path.join(WF_DIR, name);
  assert.ok(fs.existsSync(file), name + " must exist");
  const text = fs.readFileSync(file, "utf8");
  return { text, wf: JSON.parse(text) };
}

// Phone-like numbers that are not on the allowed test list. UUIDs (8-4-4-4-12 hex, e.g. webhookId) are ignored.
function unexpectedPhones(s) {
  const stripped = s.replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, "");
  return (stripped.match(/\+?\d[\d ()\-]{6,}\d/g) || []).filter((m) => {
    const d = m.replace(/\D/g, "");
    return !(d.startsWith("447700900") || d.startsWith("07700900") || d.startsWith("9200000000") || d === "86400000"); // 86400000 = milliseconds per day, in the date code
  });
}

function codeNodes(wf) {
  return wf.nodes.filter((n) => n.type === "n8n-nodes-base.code");
}

// Every string value in the JSON, with a flag telling whether it is Code-node source.
function strings(value, out, isCode) {
  if (typeof value === "string") out.push({ s: value, code: isCode });
  else if (Array.isArray(value)) value.forEach((v) => strings(v, out, isCode));
  else if (value && typeof value === "object") {
    for (const k of Object.keys(value)) {
      if (k === "id") continue; // node and condition UUIDs
      strings(value[k], out, k === "jsCode");
    }
  }
  return out;
}

for (const name of Object.values(FILES)) {
  test(name + ": parses, nodes complete, versions match installed n8n", () => {
    const { wf } = load(name);
    assert.ok(Array.isArray(wf.nodes) && wf.nodes.length > 0);
    assert.equal(typeof wf.name, "string");
    const names = new Set();
    for (const n of wf.nodes) {
      for (const f of ["type", "typeVersion", "position", "parameters", "name"]) {
        assert.ok(n[f] !== undefined, n.name + " is missing " + f);
      }
      assert.ok(!names.has(n.name), "duplicate node name " + n.name);
      names.add(n.name);
      assert.ok(ALLOWED_VERSIONS[n.type], "unexpected node type " + n.type);
      assert.ok(ALLOWED_VERSIONS[n.type].includes(n.typeVersion), n.name + ": typeVersion " + n.typeVersion + " not valid for " + n.type);
      assert.ok(Array.isArray(n.position) && n.position.length === 2);
    }
    assert.equal(wf.nodes.filter((n) => n.name === "Config").length, 1, "exactly one Config node");
  });

  test(name + ": all connections point to existing nodes", () => {
    const { wf } = load(name);
    const names = new Set(wf.nodes.map((n) => n.name));
    for (const [from, outs] of Object.entries(wf.connections)) {
      assert.ok(names.has(from), "connection source missing: " + from);
      for (const kind of Object.values(outs)) {
        for (const branch of kind) {
          for (const t of branch || []) assert.ok(names.has(t.node), from + " -> missing node " + t.node);
        }
      }
    }
  });

  test(name + ": no secrets, real contacts or credential ids", () => {
    const { text, wf } = load(name);
    assert.doesNotMatch(text, /AIza[0-9A-Za-z_-]{20}|sk_(test|live)_|rk_(test|live)_|whsec_|EAA[A-Za-z0-9]{20}/);
    for (const m of text.match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g) || []) {
      assert.match(m, /@example\.com$/, "non-example email: " + m);
    }
    for (const { s, code } of strings(wf, [], false)) {
      const bad = unexpectedPhones(s);
      assert.deepEqual(bad, [], "unexpected phone-like number: " + bad.join(", "));
    }
    for (const n of wf.nodes) {
      for (const [type, cred] of Object.entries(n.credentials || {})) {
        assert.ok(ALLOWED_CREDENTIAL_NAMES.includes(cred.name), n.name + ": credential name " + cred.name + " (" + type + ")");
        assert.ok(cred.id === undefined || cred.id === "", n.name + ": credential id must be empty");
      }
    }
  });

  test(name + ": Code nodes that use the logic contain gym-logic.js verbatim", () => {
    const { wf } = load(name);
    for (const n of codeNodes(wf)) {
      const code = n.parameters.jsCode;
      assert.equal(typeof code, "string", n.name + " has jsCode");
      if (/\b(routeMessage|normalizePhone|todayIn)\(/.test(code)) {
        assert.ok(code.includes(LOGIC), n.name + " must contain the full text of gym-logic.js");
      }
    }
  });
}

test("GM Send Message: required nodes, trigger inputs, credentials, error workflow", () => {
  const { wf } = load(FILES.send);
  const byType = (t) => wf.nodes.filter((n) => n.type === t);
  const trig = byType("n8n-nodes-base.executeWorkflowTrigger");
  assert.equal(trig.length, 1);
  const fields = trig[0].parameters.workflowInputs.values.map((v) => v.name);
  for (const f of ["workflow", "sheet_id", "member_id", "name", "phone", "email", "language", "template_base", "vars", "email_subject"]) {
    assert.ok(fields.includes(f), "trigger input missing " + f);
  }
  const config = wf.nodes.find((n) => n.name === "Config");
  assert.match(JSON.stringify(config.parameters), /PASTE_WA_PHONE_NUMBER_ID/);
  assert.doesNotMatch(JSON.stringify(config.parameters), /\d{10,}/, "no real phone number id in Config");
  const http = byType("n8n-nodes-base.httpRequest");
  assert.equal(http.length, 1);
  assert.equal(http[0].parameters.authentication, "predefinedCredentialType");
  assert.equal(http[0].parameters.nodeCredentialType, "whatsAppApi");
  assert.equal(http[0].onError, "continueErrorOutput");
  assert.equal(http[0].credentials.whatsAppApi.name, "WhatsApp GM");
  assert.match(http[0].parameters.url, /graph\.facebook\.com\/v25\.0\//);
  const gmail = byType("n8n-nodes-base.gmail");
  assert.ok(gmail.length >= 1);
  for (const g of gmail) assert.equal(g.credentials.gmailOAuth2.name, "Gmail account");
  const sheets = byType("n8n-nodes-base.googleSheets");
  assert.ok(sheets.length >= 2, "Settings read + Log append");
  for (const s of sheets) assert.equal(s.credentials.googleSheetsOAuth2Api.name, "Google Sheets account");
  const append = sheets.find((s) => s.parameters.operation === "append");
  assert.equal(append.parameters.sheetName.value, "Log");
  assert.equal(append.parameters.options.cellFormat, "RAW");
  for (const c of ["time", "workflow", "member_id", "action", "channel", "result", "detail"]) {
    assert.ok(c in append.parameters.columns.value, "Log column " + c);
  }
  const read = sheets.find((s) => s.parameters.operation === "read" || s.parameters.operation === undefined);
  assert.equal(read.parameters.sheetName.value, "Settings");
  assert.equal(wf.settings.errorWorkflow, "PASTE_GM_ERROR_HANDLER_WORKFLOW_ID");
});

test("GM Send Message: contains all 9 message texts exactly as in messages.md", () => {
  const { wf } = load(FILES.send);
  const allCode = codeNodes(wf).map((n) => n.parameters.jsCode).join("\n");
  const re = /### \d+\. `(gym_[a-z_]+)`[^\n]*\n\n```\n([^\n]+)\n```/g;
  let m;
  let count = 0;
  while ((m = re.exec(MESSAGES))) {
    count++;
    assert.ok(allCode.includes(JSON.stringify(m[2])), "text of " + m[1] + " missing or changed");
    assert.ok(allCode.includes(JSON.stringify(m[1].replace(/^gym_/, ""))), "key for " + m[1]);
  }
  assert.equal(count, 9);
});

test("GM Error Handler: trigger, Config placeholder, log + email to operator", () => {
  const { wf } = load(FILES.error);
  assert.equal(wf.nodes.filter((n) => n.type === "n8n-nodes-base.errorTrigger").length, 1);
  const config = wf.nodes.find((n) => n.name === "Config");
  assert.match(JSON.stringify(config.parameters), /PASTE_IRON_OAK_SHEET_ID/);
  const append = wf.nodes.find((n) => n.type === "n8n-nodes-base.googleSheets" && n.parameters.operation === "append");
  assert.ok(append, "Log append node");
  assert.equal(append.onError, "continueRegularOutput");
  assert.equal(append.parameters.sheetName.value, "Log");
  const gmail = wf.nodes.find((n) => n.type === "n8n-nodes-base.gmail");
  assert.match(gmail.parameters.sendTo, /operator_email/);
  assert.match(gmail.parameters.subject, /GM error/);
  const build = wf.nodes.find((n) => n.name === "Build Error");
  assert.match(build.parameters.jsCode, /action: "error"/);
});

test("GM Test Send Message: cases A-F, only A enabled, F uses a bad sheet id", () => {
  const { wf } = load(FILES.harness);
  assert.equal(wf.nodes.filter((n) => n.type === "n8n-nodes-base.manualTrigger").length, 1);
  const exec = wf.nodes.filter((n) => n.type === "n8n-nodes-base.executeWorkflow");
  assert.equal(exec.length, 1);
  assert.equal(exec[0].parameters.workflowId.cachedResultName, "GM Send Message");
  for (const c of "ABCDEF") {
    const n = wf.nodes.find((x) => x.name.startsWith("Case " + c));
    assert.ok(n, "Case " + c);
    assert.equal(n.type, "n8n-nodes-base.set");
    if (c === "A") assert.ok(!n.disabled, "A enabled");
    else assert.equal(n.disabled, true, c + " disabled");
  }
  const f = wf.nodes.find((x) => x.name.startsWith("Case F"));
  assert.match(JSON.stringify(f.parameters), /bad-sheet-id/);
  const e = wf.nodes.find((x) => x.name.startsWith("Case E"));
  assert.match(JSON.stringify(e.parameters), /M0017/);
  assert.equal(wf.settings.errorWorkflow, "PASTE_GM_ERROR_HANDLER_WORKFLOW_ID");
  const config = wf.nodes.find((n) => n.name === "Config");
  assert.equal(config.parameters.assignments.assignments.find((x) => x.name === "sheet_id").value, "PASTE_IRON_OAK_SHEET_ID");
  assert.equal(exec[0].parameters.workflowId.value, "");
  assert.ok(!wf.nodes.some((n) => n.name.includes("break token")), "Case D name has no 'break token'");
  assert.equal(wf.nodes.find((n) => n.name.startsWith("Case D")).name, "Case D - same input as A (channels = whatsapp, unlisted operator number)");
});

// ---------- behavioural tests: run the Build Plan code with fake n8n helpers ----------
const OPERATOR_WA = "+44 7700 900999";
const BASE_SETTINGS = {
  gym_name: "Iron Oak Fitness", channels: "both", test_mode: "yes", operator_whatsapp: OPERATOR_WA,
  operator_email: "operator@example.com", timezone: "Europe/London", demo_today: "2026-12-15",
};
const REM_EN = ["Oliver", "Iron Oak Fitness", "17 Dec 2026", "40 GBP", "Please pay at the front desk."];
const MEMBER_A = { workflow: "t", member_id: "M0001", name: "Oliver Bennett", phone: "+44 7700 900101", email: "oliver.bennett@example.com", language: "en", template_base: "reminder", vars: REM_EN, email_subject: "", wa_phone_number_id: "1111111111" };

function runNode(nodeName, wfName, fakes) {
  const { wf } = load(wfName);
  const code = wf.nodes.find((n) => n.name === nodeName).parameters.jsCode;
  const lookup = (name) => ({ first: () => ({ json: fakes.nodes[name] }) });
  const out = new Function("$", "$input", code)(lookup, { all: () => (fakes.items || []).map((json) => ({ json })), first: () => ({ json: (fakes.items || [])[0] }) });
  return out.map((o) => o.json);
}
function plan(input, overrides) {
  const s = Object.assign({}, BASE_SETTINGS, overrides || {});
  const items = Object.entries(s).map(([key, value]) => ({ key, value }));
  return runNode("Build Plan", FILES.send, { nodes: { Config: input }, items })[0];
}

test("Build Plan case A: reminder en, test mode", () => {
  const p = plan(MEMBER_A);
  assert.equal(p.wa.send, true);
  assert.equal(p.wa.template, "gym_reminder_en");
  assert.equal(p.wa.payload.template.name, "gym_reminder_en");
  assert.equal(p.wa.payload.template.language.code, "en");
  assert.equal(p.wa.payload.template.components[0].parameters.length, 5);
  assert.deepEqual(p.wa.payload.template.components[0].parameters[0], { type: "text", text: "Oliver" });
  assert.equal(p.wa.payload.to, "447700900999");
  assert.equal(p.mail.primaryTo, "operator@example.com");
  assert.equal(p.mail.subject, "Your Iron Oak Fitness membership ends on 17 Dec 2026");
  assert.ok(p.mail.body.startsWith("[TEST to: Oliver Bennett] Hi Oliver, your Iron Oak Fitness membership ends on 17 Dec 2026"), p.mail.body);
  assert.equal(p.wa.testNote, " (test, meant for Oliver Bennett)");
});

test("Build Plan case B: Urdu template, body and subject", () => {
  const p = plan(Object.assign({}, MEMBER_A, { member_id: "M0015", name: "Zara Khan", phone: "+92 000 0000015", email: "zara.khan@example.com", language: "ur", vars: ["Zara", "Iron Oak Fitness", "17 Dec 2026", "40 GBP", "Fee front desk par jama karwayein."] }));
  assert.equal(p.wa.template, "gym_reminder_ur");
  assert.equal(p.wa.payload.template.language.code, "ur");
  assert.ok(p.mail.body.startsWith("[TEST to: Zara Khan] Assalam o Alaikum Zara, aap ki Iron Oak Fitness membership 17 Dec 2026 ko khatam ho rahi hai."), p.mail.body);
  assert.equal(p.mail.subject, "Aap ki Iron Oak Fitness membership 17 Dec 2026 ko khatam ho rahi hai");
});

test("Build Plan WA_LANG constant controls the template language code", () => {
  const { wf } = load(FILES.send);
  const code = wf.nodes.find((n) => n.name === "Build Plan").parameters.jsCode;
  assert.ok(code.includes('const WA_LANG = { en: "en", ur: "ur" };'));
  const p = plan(Object.assign({}, MEMBER_A, { language: "ur" }));
  assert.equal(p.wa.payload.template.name, "gym_reminder_ur");
  assert.equal(p.wa.payload.template.language.code, "ur");
});

test("Build Plan case C: invalid phone is skipped, email still planned", () => {
  const p = plan(Object.assign({}, MEMBER_A, { name: "Test Phone", phone: "07700 900123", email: "test.phone@example.com" }));
  assert.equal(p.wa.send, false);
  assert.equal(p.wa.applicable, true);
  assert.equal(p.wa.reason, "invalid phone");
  assert.equal(p.wa.payload, null);
  assert.equal(p.mail.primaryTo, "operator@example.com");
});

test("Build Plan case D: channels = whatsapp gives a fallback email", () => {
  const p = plan(MEMBER_A, { channels: "whatsapp" });
  assert.equal(p.wa.send, true);
  assert.equal(p.mail.wantsEmail, false);
  assert.equal(p.mail.fallbackTo, "operator@example.com");
});

test("Build Plan case E: no phone is skipped, email planned", () => {
  const p = plan(Object.assign({}, MEMBER_A, { member_id: "M0017", name: "Lily Adams", phone: "", email: "lily.adams@example.com" }));
  assert.equal(p.wa.send, false);
  assert.equal(p.wa.reason, "no phone");
  assert.equal(p.mail.wantsEmail, true);
  assert.equal(p.mail.primaryTo, "operator@example.com");
});

test("Build Plan live mode: member's own number and email, no prefix, no test note", () => {
  const p = plan(MEMBER_A, { test_mode: "no" });
  assert.equal(p.wa.payload.to, "447700900101");
  assert.equal(p.mail.primaryTo, "oliver.bennett@example.com");
  assert.ok(p.mail.body.startsWith("Hi Oliver, your Iron Oak Fitness"), p.mail.body);
  assert.equal(p.wa.testNote, "");
});

test("WhatsApp Sent detail: wamid, plus a test note in test mode", () => {
  const run = (note) => runNode("WhatsApp Sent", FILES.send, { nodes: { "Build Plan": { wa: { testNote: note } } }, items: [{ messages: [{ id: "wamid.FAKE1" }] }] })[0];
  assert.deepEqual(run(" (test, meant for Oliver Bennett)"), { wa_status: "sent", wa_detail: "wamid.FAKE1 (test, meant for Oliver Bennett)" });
  assert.equal(run("").wa_detail, "wamid.FAKE1");
});

test("GM Send Message wiring", () => {
  const { wf } = load(FILES.send);
  const c = wf.connections;
  assert.equal(c["Send WhatsApp"].main[1][0].node, "WhatsApp Failed");
  assert.equal(c["Send WhatsApp"].main[0][0].node, "WhatsApp Sent");
  assert.equal(c["Send WhatsApp?"].main.length, 2);
  assert.equal(c["Send Email?"].main.length, 2);
  assert.equal(c["Send Email"].main[1][0].node, "Email Failed");
  const read = wf.nodes.find((n) => n.name === "Read Settings");
  assert.equal(read.parameters.documentId.mode, "id");
  assert.equal(read.parameters.documentId.value, "={{ $json.sheet_id }}");
});

test("Build Error: masks tokens, collapses whitespace, caps at 300 (log detail and email body)", () => {
  const long = "x".repeat(400);
  const trigger = { workflow: { name: "GM Send Message" }, execution: { lastNodeExecuted: "Send WhatsApp", url: "http://localhost:5678/workflow/1/executions/2", error: { message: "Bad token Bearer abc123SECRET and EAAabcdefghijklmnopqrstuv\n\n  more " + long } } };
  const r = runNode("Build Error", FILES.error, { nodes: { "Error Trigger": trigger }, items: [{ key: "operator_email", value: "operator@example.com" }] })[0];
  for (const s of [r.detail, r.body]) {
    assert.ok(!s.includes("abc123SECRET"), "Bearer token masked");
    assert.ok(!s.includes("EAAabcdefghij"), "EAA token masked");
    assert.ok(!/\n\s*more/.test(r.detail), "whitespace collapsed in detail");
  }
  assert.ok(r.detail.includes("Bearer [hidden]") && r.detail.includes("[token]"));
  const bodyErr = r.body.split("\n").find((l) => l.startsWith("Error: "));
  assert.ok(bodyErr.length <= "Error: ".length + 300, "body error capped");
  assert.ok(r.detail.length <= "node: Send WhatsApp | ".length + 300);
  assert.equal(r.subject, "GM error \u2014 GM Send Message");
  assert.equal(r.operator_email, "operator@example.com");
});

test("phone check: real-looking phone is caught, UUID is ignored", () => {
  assert.equal(unexpectedPhones("call +92 300 1234567 now").length, 1);
  assert.deepEqual(unexpectedPhones("ae83baff-2a19-4871-8235-d2a3b3875530"), []);
  assert.deepEqual(unexpectedPhones("37e0d01d-4800-450d-ba96-aef024ed231b"), []);
  assert.equal(unexpectedPhones("id ae83baff-2a19-4871-8235-d2a3b3875530 phone +92 300 1234567").length, 1);
});
