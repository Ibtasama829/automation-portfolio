"use strict";
// Renders the explainer video: Edge headless takes one PNG per scene, ffmpeg joins them.
// Run: node portfolio-projects/02-gym-manager/video/render.js
// Uses only Node built-ins.
const { spawnSync } = require("child_process");
const fs = require("fs");
const path = require("path");

// Seconds per scene, scenes 1 to 10. Total must stay 180 or less.
const SCENE_SECONDS = [14, 15, 16, 14, 16, 16, 15, 18, 16, 12];
const FADE = 0.5;
const FPS = 30;
const WIDTH = 1280;
const HEIGHT = 720;

// Edge location: EDGE_PATH override first, then the two usual install folders.
const EDGE_CANDIDATES = [
  process.env.EDGE_PATH,
  "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
  "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
].filter(Boolean);

function findEdge() {
  const found = EDGE_CANDIDATES.find((p) => fs.existsSync(p));
  if (!found) throw new Error("Edge not found. Tried:\n" + EDGE_CANDIDATES.join("\n") + "\nSet EDGE_PATH to msedge.exe.");
  return found;
}

const HTML = path.join(__dirname, "scenes.html");
const OUT_DIR = path.join(__dirname, "out");
const MP4 = path.join(OUT_DIR, "gym-manager-explainer.mp4");

function pngPath(n) {
  return path.join(OUT_DIR, "scene-" + String(n).padStart(2, "0") + ".png");
}

// Builds the ffmpeg filter graph: each image is a clip, joined with crossfades.
function buildFilter(seconds) {
  const parts = [];
  for (let i = 0; i < seconds.length; i++) {
    parts.push("[" + i + ":v]fps=" + FPS + ",format=yuv420p,setsar=1[v" + i + "]");
  }
  let last = "v0";
  let elapsed = seconds[0];
  for (let i = 1; i < seconds.length; i++) {
    const offset = elapsed - FADE;
    const out = i === seconds.length - 1 ? "vout" : "x" + i;
    parts.push("[" + last + "][v" + i + "]xfade=transition=fade:duration=" + FADE + ":offset=" + offset + "[" + out + "]");
    last = out;
    elapsed = elapsed + seconds[i] - FADE;
  }
  return parts.join(";");
}

function totalSeconds(seconds) {
  return seconds.reduce((a, b) => a + b, 0) - FADE * (seconds.length - 1);
}

function fileUrl(p, n) {
  return "file:///" + p.replace(/\\/g, "/").split("/").map(encodeURIComponent).join("/").replace(/^([A-Za-z])%3A/, "$1:") + "?scene=" + n;
}

function shoot(edge, n, profileDir) {
  const png = pngPath(n);
  if (fs.existsSync(png)) fs.unlinkSync(png);
  const r = spawnSync(edge, [
    "--headless=new",
    "--disable-gpu",
    "--hide-scrollbars",
    "--no-first-run",
    "--disable-background-networking",
    "--disable-component-update",
    "--disable-sync",
    "--user-data-dir=" + profileDir,
    "--window-size=" + WIDTH + "," + HEIGHT,
    "--screenshot=" + png,
    fileUrl(HTML, n),
  ], { encoding: "utf8", timeout: 60000 });
  const made = fs.existsSync(png) && fs.statSync(png).size > 0;
  if (r.status !== 0 || !made) {
    throw new Error("Edge failed for scene " + n + " (exit " + r.status + ", PNG " + (made ? "ok" : "missing or empty") + "): " + png + "\n" + (r.stderr || "") + (r.error ? String(r.error) : ""));
  }
}

function main() {
  const edge = findEdge();
  fs.mkdirSync(OUT_DIR, { recursive: true });
  // Remove the old video first, so a failed run can never leave a stale one behind.
  if (fs.existsSync(MP4)) fs.unlinkSync(MP4);
  const profileDir = path.join(OUT_DIR, ".edge-profile");
  try {
    for (let n = 1; n <= SCENE_SECONDS.length; n++) {
      shoot(edge, n, profileDir);
      console.log("PNG " + pngPath(n));
    }
  } finally {
    try {
      fs.rmSync(profileDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    } catch (e) {
      console.warn("Could not remove temp profile " + profileDir + ": " + e.message);
    }
  }

  const args = ["-y", "-hide_banner", "-loglevel", "error"];
  for (let i = 0; i < SCENE_SECONDS.length; i++) {
    args.push("-loop", "1", "-framerate", String(FPS), "-t", String(SCENE_SECONDS[i]), "-i", pngPath(i + 1));
  }
  args.push(
    "-filter_complex", buildFilter(SCENE_SECONDS),
    "-map", "[vout]",
    "-c:v", "libx264", "-pix_fmt", "yuv420p", "-r", String(FPS),
    "-movflags", "+faststart",
    MP4
  );
  const r = spawnSync("ffmpeg", args, { encoding: "utf8" });
  if (r.status !== 0) throw new Error("ffmpeg failed\n" + (r.stderr || "") + (r.error ? String(r.error) : ""));
  console.log("MP4 " + MP4 + " (about " + totalSeconds(SCENE_SECONDS) + " s)");
}

module.exports = { SCENE_SECONDS, FADE, FPS, buildFilter, totalSeconds, fileUrl };

if (require.main === module) main();
