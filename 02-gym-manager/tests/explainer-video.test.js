"use strict";
// Checks for the explainer video (Task 7.10 Step 4). Node built-in test runner, no dependencies.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const VIDEO = path.join(__dirname, "..", "video");
const HTML_PATH = path.join(VIDEO, "scenes.html");
const RENDER_PATH = path.join(VIDEO, "render.js");

const html = fs.existsSync(HTML_PATH) ? fs.readFileSync(HTML_PATH, "utf8") : "";
const renderSrc = fs.existsSync(RENDER_PATH) ? fs.readFileSync(RENDER_PATH, "utf8") : "";

function sceneBlocks() {
  const parts = html.split(/<section class="scene"/).slice(1);
  return parts.map((p) => p.split("</section>")[0]);
}

test("scenes.html has exactly 10 scenes", () => {
  assert.equal(sceneBlocks().length, 10);
});

test("every scene has a non-empty caption", () => {
  const blocks = sceneBlocks();
  assert.equal(blocks.length, 10);
  blocks.forEach((b, i) => {
    const m = b.match(/<p class="caption">([\s\S]*?)<\/p>/);
    assert.ok(m, "scene " + (i + 1) + " has no caption");
    const text = m[1].replace(/<[^>]+>/g, "").trim();
    assert.ok(text.length > 10, "scene " + (i + 1) + " caption is empty");
  });
});

test("caption font size is at least 28px", () => {
  const m = html.match(/\.caption\s*\{[^}]*font-size:\s*(\d+)px/);
  assert.ok(m, "no .caption font-size in px");
  assert.ok(Number(m[1]) >= 28);
});

test("scene ids run 1 to 10 and ?scene=N is supported", () => {
  for (let i = 1; i <= 10; i++) assert.ok(html.includes('id="scene-' + i + '"'), "missing scene-" + i);
  assert.ok(/scene=/.test(html) || /URLSearchParams/.test(html));
});

test("render.js exports 10 durations that total 180 s or less", () => {
  assert.ok(renderSrc.length > 0, "render.js missing");
  const r = require(RENDER_PATH);
  assert.ok(Array.isArray(r.SCENE_SECONDS));
  assert.equal(r.SCENE_SECONDS.length, 10);
  r.SCENE_SECONDS.forEach((s) => assert.ok(s >= 12 && s <= 18, "scene length out of range: " + s));
  const total = r.SCENE_SECONDS.reduce((a, b) => a + b, 0);
  assert.ok(total <= 180, "total " + total);
});

test("render.js uses only Node built-ins", () => {
  const mods = [...renderSrc.matchAll(/require\(\s*["']([^"']+)["']\s*\)/g)].map((m) => m[1]);
  assert.ok(mods.length > 0);
  const allowed = new Set(["child_process", "fs", "path", "node:child_process", "node:fs", "node:path"]);
  mods.forEach((m) => assert.ok(allowed.has(m), "unexpected require: " + m));
});

test("page is self-contained: no external links, fonts, images or scripts", () => {
  assert.ok(html.length > 0);
  assert.ok(!/https?:\/\//i.test(html), "http(s) URL found");
  assert.ok(!/<link\b/i.test(html));
  assert.ok(!/@import/i.test(html));
  assert.ok(!/<img\b/i.test(html));
  assert.ok(!/<script[^>]+src=/i.test(html));
  assert.ok(!/url\(/i.test(html));
});

test("morning report scene uses the checklist 7.9 case A figures", () => {
  assert.ok(html.includes("Morning report — Iron Oak Fitness — 15 Dec 2026"));
  ["15", "10", "4", "Sophie Turner", "150 GBP", "190 GBP"].forEach((s) => assert.ok(html.includes(s), s));
  assert.ok(html.includes("Good morning Sam: 15 active, 10 expiring this week, 4 unpaid. Full report in your email."));
});

test("scenes 3 and 4 show the new sign-up Noah Patel (M0021, Monthly, 30 days)", () => {
  const b = sceneBlocks();
  assert.equal(b.length, 10);
  [b[2], b[3]].forEach((s, i) => {
    assert.ok(!s.includes("Oliver") && !s.includes("M0001"), "scene " + (i + 3) + " still shows Oliver");
    assert.ok(s.includes("Noah"), "scene " + (i + 3) + " missing Noah");
  });
  assert.ok(b[2].includes("Noah Patel"));
  assert.ok(b[2].includes("+44 7700 900121"));
  assert.ok(b[2].includes("<td>M0021</td><td>Noah Patel</td><td>Monthly</td><td>2027-01-14</td>"));
  assert.ok(b[3].includes("Hi Noah, welcome to Iron Oak Fitness! Your Monthly membership is active until 14 Jan 2027. See you at the gym."));
});

test("scene 5 keeps Oliver expiring 17 Dec and the Daily Check time is 09:00", () => {
  const s = sceneBlocks()[4];
  assert.ok(s.includes("Hi Oliver"));
  assert.ok(s.includes("17 Dec 2026"));
  assert.ok(s.includes('<span class="time">09:00</span>'));
  assert.ok(!s.includes("08:00"));
});

test("only the morning report scene (8) mentions 08:00", () => {
  sceneBlocks().forEach((s, i) => {
    if (i !== 7) assert.ok(!s.includes("08:00"), "scene " + (i + 1) + " mentions 08:00");
  });
});

test("scene 9 chip does not pretend to be scan output", () => {
  const s = sceneBlocks()[8];
  assert.ok(s.includes('<span class="code">credentials live in n8n</span>'));
  assert.ok(!s.includes("0 keys in git"));
});

test("totalSeconds is 147.5 for the current scene lengths", () => {
  const r = require(RENDER_PATH);
  assert.equal(r.totalSeconds(r.SCENE_SECONDS), 147.5);
  assert.equal(r.FADE, 0.5);
});

test("buildFilter xfade offsets are the exact cumulative values", () => {
  const r = require(RENDER_PATH);
  const filter = r.buildFilter(r.SCENE_SECONDS);
  const offsets = [...filter.matchAll(/xfade=transition=fade:duration=0\.5:offset=([0-9.]+)/g)].map((m) => Number(m[1]));
  assert.deepEqual(offsets, [13.5, 28, 43.5, 57, 72.5, 88, 102.5, 120, 135.5]);
  assert.ok(filter.endsWith("[vout]"));
});

test("fileUrl handles an apostrophe and a space in the path", () => {
  const r = require(RENDER_PATH);
  assert.equal(
    r.fileUrl("C:\\Users\\Jo Bloggs\\O'Brien\\scenes.html", 3),
    "file:///C:/Users/Jo%20Bloggs/O'Brien/scenes.html?scene=3"
  );
});

test("render.js hardening: stale MP4, cleanup, Edge lookup, flags, exit check", () => {
  assert.ok(/unlinkSync\(\s*MP4\s*\)|rmSync\(\s*MP4/.test(renderSrc), "MP4 is not deleted before ffmpeg");
  assert.ok(/maxRetries:\s*5/.test(renderSrc) && /retryDelay:\s*200/.test(renderSrc), "cleanup retries missing");
  assert.ok(/console\.warn/.test(renderSrc), "cleanup failure should only warn");
  assert.ok(renderSrc.includes("Program Files (x86)") && renderSrc.includes("C:\\\\Program Files\\\\Microsoft"), "both Edge paths");
  assert.ok(renderSrc.includes("EDGE_PATH"), "EDGE_PATH override");
  ["--no-first-run", "--disable-background-networking", "--disable-component-update", "--disable-sync"].forEach((f) =>
    assert.ok(renderSrc.includes(f), f)
  );
  assert.ok(/r\.status\s*!==\s*0/.test(renderSrc), "Edge exit status not checked");
  assert.ok(/\.size\s*(>|===?|!==?)\s*0|size\s*<=\s*0/.test(renderSrc), "PNG size check missing");
});

const files = [
  ["scenes.html", html],
  ["render.js", renderSrc],
];

test("scanned files exist and are not empty", () => {
  files.forEach(([name, text]) => assert.ok(text.trim().length > 0, name + " is missing or empty"));
});

test("only example.com emails appear", () => {
  files.forEach(([name, text]) => {
    assert.ok(text.trim().length > 0, name + " is missing or empty");
    const found = text.match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+/g) || [];
    found.forEach((e) => assert.ok(/@example\.com$/.test(e), name + ": " + e));
  });
});

test("only sample +44 7700 900xxx phone numbers appear", () => {
  files.forEach(([name, text]) => {
    assert.ok(text.trim().length > 0, name + " is missing or empty");
    const plus = text.match(/\+\d[\d ]*\d/g) || [];
    plus.forEach((p) => assert.ok(/^\+44 7700 900\d{3}$/.test(p), name + ": " + p));
    assert.ok(!/\d{10,}/.test(text), name + ": long digit run");
    assert.ok(!/\b0\d{3,4}[ -]\d{3}[ -]?\d{3,4}\b/.test(text), name + ": local phone format");
  });
});

test("no secret-like patterns", () => {
  files.forEach(([name, text]) => {
    assert.ok(text.trim().length > 0, name + " is missing or empty");
    ["whsec_", "sk_live", "sk_test", "AIza", "EAA"].forEach((p) => assert.ok(!text.includes(p), name + ": " + p));
    assert.ok(!/[A-Za-z0-9_-]{44}/.test(text), name + ": 44-char id-like string");
  });
});
