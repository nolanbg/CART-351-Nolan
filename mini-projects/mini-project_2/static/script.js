// Front end for The Daily Panderer
// Map data: world-atlas (Natural Earth) via d3-geo and topojson-client.
// Sound: Tone.js.

let swarms = [];          // each: { id, ageHours, fade, o: {lat, lon}, nodes: [...] }
let revealed = false;
let hoveredNode = null;
let land, flatProj, globeProj, graticule;
let viewMode = "flat";    // "flat" | "globe"
let globeRot = 20;        // degrees; the globe's centre longitude is -globeRot
let focusLon = null;      // when set, the globe eases round to face this rotation
let warpHours = 0;        // demo tool: pretend this much time has passed
let hasLoaded = false;
let toastTimer = null;
let qTimer = null;

const VOICE_COLORS = {
  outraged: [230, 60, 60],
  concerned: [240, 170, 40],
  cheerful: [70, 190, 120],
  sloppy: [120, 140, 230],
};

const FLIGHT_MS = 1400;
const PULSE_MS = 900;
const GLOW_MS = 1500;
const ARC_FADE_MS = 1200;
const GHOST_FADE_MS = 1500;
const POLL_MS = 30000;
const VISIT_KEY = "panderer:lastSeen";
const GLOBE_TILT = -20;
const HEADER_PX = 310;       // space taken by everything above the canvas; tweak to fit

// ---------- small helpers ----------

function on(id, event, handler) {
  const el = document.getElementById(id);
  if (!el) { console.warn("Missing element #" + id); return; }
  el.addEventListener(event, handler);
}

function fieldValue(id) {
  const el = document.getElementById(id);
  return el ? el.value.trim() : "";
}

function showToast(msg, ms = 5000) {
  const el = document.getElementById("toast");
  if (!el) return;
  el.textContent = msg;
  el.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove("show"), ms);
}

const easeOutCubic = (t) => 1 - Math.pow(1 - t, 3);
const ageFade = (hours) => constrain(1 - hours / 240, 0.35, 1);

// ---------- sound (Tone.js) ----------
// Browsers only allow audio after a click, so the Sound button starts it.

let soundOn = false;
let synth = null;
let thud = null;
let burst = 0;        // how many blips in the current burst; pitch climbs with it
let lastBlip = 0;
const SCALE_STEPS = [0, 2, 4, 7, 9];   // pentatonic, so any pile-up still sounds okay

async function toggleSound() {
  if (typeof Tone === "undefined") { showToast("Sound library didn't load."); return; }
  if (!soundOn) {
    await Tone.start();
    if (!synth) {
      synth = new Tone.PolySynth(Tone.Synth);
      synth.set({
        oscillator: { type: "triangle" },
        envelope: { attack: 0.005, decay: 0.15, sustain: 0, release: 0.1 },
      });
      synth.volume.value = -18;
      synth.toDestination();
      thud = new Tone.MembraneSynth().toDestination();
      thud.volume.value = -14;
    }
  }
  soundOn = !soundOn;
  const btn = document.getElementById("sound");
  if (btn) btn.textContent = soundOn ? "Sound: on" : "Sound: off";
}

// One blip per landing. Each blip in a burst is higher than the last,
// so a swarm sounds like a rising alarm; it resets after a quiet moment.
function playLand() {
  if (!soundOn || !synth) return;
  const ms = millis();
  if (ms - lastBlip > 1500) burst = 0;
  if (ms - lastBlip < 45) return;                  // throttle: at most ~20 blips a second
  lastBlip = ms;
  const i = burst++ % 15;
  const semis = 12 * Math.floor(i / 5) + SCALE_STEPS[i % 5];
  const freq = 261.63 * Math.pow(2, semis / 12);   // C4 upward
  synth.triggerAttackRelease(freq, "32n");
}

// Two-note alert when you post a claim.
function playAlert() {
  if (!soundOn || !synth) return;
  synth.triggerAttackRelease(440, "16n");
  synth.triggerAttackRelease(660, "16n", Tone.now() + 0.14);
}

// A low thud for bans (up to three, so a purge doesn't deafen anyone).
function playBan(count) {
  if (!soundOn || !thud) return;
  for (let i = 0; i < Math.min(count, 3); i++) {
    thud.triggerAttackRelease("C2", "8n", Tone.now() + i * 0.12);
  }
}

// ---------- map and projections ----------

// Needs width/height, so call after createCanvas and again on resize.
function buildProjection() {
  flatProj = d3.geoEquirectangular().fitSize([width, height], { type: "Sphere" });
  const r = Math.min(width, height) / 2 - 12;
  globeProj = d3.geoOrthographic()
    .scale(r)
    .translate([width / 2, height / 2])
    .clipAngle(90)
    .rotate([globeRot, GLOBE_TILT]);
  graticule = d3.geoGraticule10();
}

async function loadMap() {
  try {
    const res = await fetch("/static/land-110.json");
    if (!res.ok) throw new Error("Map file not found: " + res.status);
    const world = await res.json();
    land = topojson.feature(world, world.objects.land);
  } catch (err) {
    console.error("Map failed to load, continuing without it:", err);
  }
}

function drawMap(dark) {
  if (!land || !flatProj) return;
  const globe = viewMode === "globe";
  const ctx = drawingContext;
  const path = d3.geoPath(globe ? globeProj : flatProj, ctx);
  const fill = dark ? "rgba(255,255,255,0.10)" : "rgba(0,0,0,0.10)";
  const line = dark ? "rgba(255,255,255,0.28)" : "rgba(0,0,0,0.28)";

  ctx.save();
  if (globe) {
    ctx.beginPath(); path({ type: "Sphere" });             // ocean disc
    ctx.fillStyle = dark ? "rgba(255,255,255,0.04)" : "rgba(0,0,0,0.04)";
    ctx.fill();
    ctx.beginPath(); path(graticule);                      // lat/long grid
    ctx.strokeStyle = dark ? "rgba(255,255,255,0.08)" : "rgba(0,0,0,0.08)";
    ctx.lineWidth = 0.5;
    ctx.stroke();
  }
  ctx.beginPath(); path(land);
  ctx.fillStyle = fill;
  ctx.strokeStyle = line;
  ctx.lineWidth = 0.6;
  ctx.fill();
  ctx.stroke();
  if (globe) {
    ctx.beginPath(); path({ type: "Sphere" });             // rim
    ctx.strokeStyle = line;
    ctx.lineWidth = 1.2;
    ctx.stroke();
  }
  ctx.restore();
}

// Slowly spin the globe. It pauses while the mouse is over a dot (so tooltips
// are readable) and eases round to face a new swarm's origin.
function spinGlobe(paused) {
  if (focusLon !== null) {
    const d = ((focusLon - globeRot + 540) % 360) - 180;   // shortest way round
    globeRot += d * 0.08;
    if (Math.abs(d) < 0.5) focusLon = null;
  } else if (!paused) {
    globeRot += 0.12 * (deltaTime / 16.7);
  }
  globeRot = ((globeRot % 360) + 360) % 360;
  globeProj.rotate([globeRot, GLOBE_TILT]);
}

function toggleView() {
  viewMode = viewMode === "flat" ? "globe" : "flat";
  const btn = document.getElementById("view");
  if (btn) btn.textContent = viewMode === "flat" ? "Globe view" : "Flat map";
}

// ---------- positions along a flight ----------
// Every node stores lat/lon for where it started and where it lands, and its
// screen position is worked out each frame, so switching views just works.

// Flat map: quadratic bezier, bowed upward.
function flatPoint(n, u) {
  const o = flatProj([n.lon0, n.lat0]);
  const t = flatProj([n.lon1, n.lat1]);
  if (!o || !t) return null;
  const dx = t[0] - o[0], dy = t[1] - o[1];
  const len = Math.hypot(dx, dy) || 1;
  let px = -dy / len, py = dx / len;
  if (py > 0) { px = -px; py = -py; }
  const lift = len * 0.3;
  const cx = (o[0] + t[0]) / 2 + px * lift;
  const cy = (o[1] + t[1]) / 2 + py * lift;
  const m = 1 - u;
  return {
    x: m * m * o[0] + 2 * m * u * cx + u * u * t[0],
    y: m * m * o[1] + 2 * m * u * cy + u * u * t[1],
    visible: true,
  };
}

// Globe: follow the great circle, lifted off the surface mid-flight.
function globePoint(n, u) {
  const [lon, lat] = n.interp(u);
  const q = globeProj([lon, lat]);
  if (!q) return null;
  const centre = [-globeRot, -GLOBE_TILT];                  // the point facing the viewer
  const facing = d3.geoDistance([lon, lat], centre) < Math.PI / 2 - 0.02;
  const lift = 1 + 0.18 * Math.sin(Math.PI * u);
  const cx = width / 2, cy = height / 2;
  return { x: cx + (q[0] - cx) * lift, y: cy + (q[1] - cy) * lift, visible: facing };
}

function pointAt(n, u) {
  if (!flatProj) return null;
  return viewMode === "globe" ? globePoint(n, u) : flatPoint(n, u);
}

// ---------- p5 lifecycle ----------

async function setup() {
  const holder = document.getElementById("canvas-holder");
  holder.style.height = `calc(100vh - ${HEADER_PX}px)`;
  const c = createCanvas(holder.clientWidth, holder.clientHeight);
  c.parent(holder);
  textFont("monospace");

  on("send", "click", sendClaim);
  on("reveal", "click", () => (revealed = !revealed));
  on("reset", "click", resetAll);
  on("warp", "click", skipAhead);
  on("view", "click", toggleView);
  on("sound", "click", toggleSound);
  on("claim", "keydown", (e) => { if (e.key === "Enter") sendClaim(); });
  on("theme-toggle", "click", () => {
    document.body.classList.toggle("theme-alarm");
    document.body.classList.toggle("theme-satire");
  });

  // Filters become the query string of the GET request (and then a Mongo query).
  on("voice-filter", "change", () => loadSwarms(true));
  on("since-filter", "change", () => loadSwarms(true));
  on("q-filter", "input", () => {
    clearTimeout(qTimer);
    qTimer = setTimeout(() => loadSwarms(true), 400);   // wait until typing pauses
  });

  buildProjection();
  await loadMap();
  await loadSwarms(true);
  setInterval(() => loadSwarms(false), POLL_MS);
}

function draw() {
  const dark = document.body.classList.contains("theme-alarm");
  background(dark ? 10 : 244);

  const paused = hoveredNode !== null;     // from last frame
  hoveredNode = null;
  if (viewMode === "globe" && globeProj) spinGlobe(paused);
  drawMap(dark);

  const now = millis();
  for (const swarm of swarms) {
    for (const n of swarm.nodes) {
      const elapsed = now - n.startAt;
      if (elapsed < 0) continue;                         // not "posted" yet

      const t = constrain(elapsed / n.flight, 0, 1);
      const e = easeOutCubic(t);
      const p = pointAt(n, e);
      if (!p) continue;
      n.x = p.x;
      n.y = p.y;
      n.visible = p.visible;
      const since = elapsed - n.flight;                  // ms since landing

      if (!n.sounded && since >= 0) {
        n.sounded = true;
        if (!n.isOriginal) playLand();
      }

      // Trail while flying; once revealed, every bot keeps a faint line to its source.
      if (!n.isOriginal) {
        const trail = (t < 1 ? 130 : 130 * (1 - since / ARC_FADE_MS)) * swarm.fade;
        const reveal = revealed ? 45 * swarm.fade : 0;
        drawArcPath(n, e, colorFor(n), Math.max(trail, reveal));
      }

      if (!n.visible) continue;                          // far side of the globe
      drawNode(n, swarm, since);
      if (dist(mouseX, mouseY, n.x, n.y) < n.r + 3) hoveredNode = n;
    }
  }

  updateTooltip();
  updateTrendCounter();
}

function windowResized() {
  const holder = document.getElementById("canvas-holder");
  resizeCanvas(holder.clientWidth, holder.clientHeight);
  buildProjection();   // nodes work from lat/lon, so no rebuild is needed
}

// ---------- drawing ----------

function colorFor(n) {
  if (revealed && n.isOriginal) return [255, 255, 255];
  return VOICE_COLORS[n.voice] || [200, 200, 200];
}

// Draw the flight path from the start up to progress uEnd, in short segments.
// Segments on the far side of the globe are skipped.
function drawArcPath(n, uEnd, col, alpha) {
  if (alpha < 2) return;
  stroke(col[0], col[1], col[2], alpha);
  strokeWeight(1);
  noFill();
  let prev = pointAt(n, 0);
  for (let i = 1; i <= 16; i++) {
    const q = pointAt(n, (uEnd * i) / 16);
    if (prev && q && prev.visible && q.visible) line(prev.x, prev.y, q.x, q.y);
    prev = q;
  }
}

function drawNode(n, swarm, since) {
  let col = colorFor(n);
  const revealedHuman = revealed && n.isOriginal;
  let alpha = 200 * swarm.fade;
  let size = revealedHuman ? n.r * 3 : n.r * 2;

  let ghost = 0;
  if (n.banned) {
    ghost = n.bannedAt === null ? 1 : constrain((millis() - n.bannedAt) / GHOST_FADE_MS, 0, 1);
    alpha = lerp(alpha, 40, ghost);
    size = lerp(size, n.r * 1.4, ghost);
    col = col.map((c) => lerp(c, 120, ghost));
  }

  // Landing effects. Skipped for the original, so it stays hidden until Reveal.
  if (!n.isOriginal && !n.banned && since >= 0) {
    if (since < PULSE_MS) {
      const k = since / PULSE_MS;
      noFill();
      stroke(col[0], col[1], col[2], 160 * (1 - k) * swarm.fade);
      strokeWeight(1.5);
      circle(n.x, n.y, size + k * 34);
    }
    if (since < GLOW_MS) {
      noStroke();
      fill(col[0], col[1], col[2], 60 * (1 - since / GLOW_MS) * swarm.fade);
      circle(n.x, n.y, size * 2.6);
    }
  }

  noStroke();
  fill(col[0], col[1], col[2], alpha);
  circle(n.x, n.y, size);

  if (ghost > 0.5) {
    stroke(col[0], col[1], col[2], alpha);
    strokeWeight(1);
    const d = size * 0.5;
    line(n.x - d, n.y - d, n.x + d, n.y + d);
    line(n.x - d, n.y + d, n.x + d, n.y - d);
  }
}

// ---------- building swarm objects from server data ----------

// o = the swarm's origin {lat, lon}; animate = fly in vs. appear instantly.
function makeNode(src, isOriginal, o, animate, delay) {
  const hasPos = src.lat !== undefined && !isOriginal;
  const lat1 = isOriginal ? o.lat : (hasPos ? src.lat : o.lat) + random(-1.2, 1.2);
  const lon1 = isOriginal ? o.lon : (hasPos ? src.lon : o.lon) + random(-1.2, 1.2);

  return {
    id: src.id || src.handle,
    handle: src.handle,
    text: src.text,
    // The original has no voice, so it borrows a random bot colour: no tell.
    voice: src.voice || Object.keys(VOICE_COLORS)[Math.floor(random(4))],
    mutations: src.mutations || [],
    wave: src.wave || 0,
    isOriginal,
    r: 4,                                   // same size as the bots on purpose
    lat0: o.lat, lon0: o.lon,
    lat1, lon1,
    interp: d3.geoInterpolate([o.lon, o.lat], [lon1, lat1]),   // great-circle path
    x: 0, y: 0, visible: false,
    startAt: animate ? millis() + delay : -1e9,
    flight: isOriginal ? 1 : FLIGHT_MS,
    sounded: !animate,                      // only newly flown-in bots make a sound
    banned: !!src.banned,
    bannedAt: null,
  };
}

function buildSwarm(data, animate) {
  const o = (data.original.lat !== undefined)
    ? { lat: data.original.lat, lon: data.original.lon }
    : { lat: 45.5, lon: -73.6 };            // fallback: Montréal

  const swarm = {
    id: data.id,
    ageHours: data.age_hours || 0,
    fade: ageFade(data.age_hours || 0),
    o,
    nodes: [],
  };
  swarm.nodes.push(makeNode({ ...data.original, id: data.id + "_orig" }, true, o, animate, 0));
  for (const b of data.bots) swarm.nodes.push(makeNode(b, false, o, animate, b.delay_ms || 0));
  return swarm;
}

// ---------- keeping in sync with the server ----------

function syncSwarms(payload, initial) {
  const byId = new Map(swarms.map((s) => [s.id, s]));
  const animate = !initial;
  let newSwarms = 0, joined = 0, bans = 0;
  const next = [];

  for (const data of payload.swarms) {
    let s = byId.get(data.id);
    if (!s) {
      s = buildSwarm(data, animate);
      if (animate) newSwarms++;
    } else {
      s.ageHours = data.age_hours;
      s.fade = ageFade(data.age_hours);
      const known = new Map(s.nodes.map((n) => [n.id, n]));
      for (const b of data.bots) {
        const n = known.get(b.id);
        if (!n) {
          s.nodes.push(makeNode(b, false, s.o, true, b.delay_ms || 0));
          joined++;
        } else if (b.banned && !n.banned) {
          n.banned = true;
          n.bannedAt = millis();
          bans++;
        }
      }
    }
    next.push(s);
  }
  swarms = next;

  const daily = payload.swarms.filter((s) => s.daily_date).pop();
  const dailyEl = document.getElementById("daily");
  if (dailyEl && daily) dailyEl.textContent = "TRENDING TODAY: " + daily.original.text;

  if (!initial) {
    const parts = [];
    if (newSwarms) parts.push(`${newSwarms} new swarm${newSwarms > 1 ? "s" : ""}`);
    if (joined) parts.push(`${joined} more accounts joined in`);
    if (bans) parts.push(`${bans} accounts banned`);
    if (parts.length) showToast(parts.join(" · "));
    if (bans) playBan(bans);
  }

  if (!hasLoaded) {
    let last = null;
    try { last = localStorage.getItem(VISIT_KEY); } catch (e) { /* storage blocked */ }
    if (last) {
      const msg = awaySummary(payload, last);
      if (msg) showToast(msg, 8000);
    }
  }
  try { localStorage.setItem(VISIT_KEY, payload.now); } catch (e) { /* ignore */ }
  hasLoaded = true;
}

function awaySummary(payload, last) {
  let newS = 0, joined = 0, banned = 0;
  for (const s of payload.swarms) {
    if (s.created_at > last) newS++;
    for (const b of s.bots) {
      if (b.wave > 0 && b.available_at > last && b.available_at <= payload.now) joined++;
      if (b.banned_at && b.banned_at > last && b.banned_at <= payload.now) banned++;
    }
  }
  const parts = [];
  if (newS) parts.push(`${newS} new swarm${newS > 1 ? "s" : ""}`);
  if (joined) parts.push(`${joined} accounts joined existing swarms`);
  if (banned) parts.push(`${banned} accounts were banned`);
  return parts.length ? "Since you left: " + parts.join(", ") + "." : "";
}

// ---------- fetch calls ----------

// Turn the filter controls into a query string.
function buildQuery() {
  const p = new URLSearchParams();
  p.set("warp_hours", warpHours);
  const voice = fieldValue("voice-filter");
  const q = fieldValue("q-filter");
  const since = fieldValue("since-filter");
  if (voice) p.set("voice", voice);
  if (q) p.set("q", q);
  if (since) p.set("since_hours", since);
  return p.toString();
}

// GET: load saved swarms matching the filters. initial=true rebuilds from scratch.
async function loadSwarms(initial = false) {
  try {
    const res = await fetch("/api/swarms?" + buildQuery());
    if (!res.ok) throw new Error("Server said " + res.status);
    const payload = await res.json();
    if (initial) swarms = [];
    syncSwarms(payload, initial);
  } catch (err) {
    console.error("Could not load swarms:", err);
  }
}

// POST: send one claim, get the first wave back, animate it in.
async function sendClaim() {
  const input = document.getElementById("claim");
  const text = input.value.trim();
  if (!text) return;

  try {
    const res = await fetch("/api/amplify", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text }),
    });
    if (!res.ok) {
      const err = await res.json();
      alert(err.error || "Something went wrong.");
      return;
    }
    const data = await res.json();
    const s = buildSwarm(data, true);
    swarms.push(s);
    if (viewMode === "globe") focusLon = -s.o.lon;   // turn the globe to face the new origin
    playAlert();
    input.value = "";
  } catch (err) {
    console.error("Amplify failed:", err);
  }
}

async function resetAll() {
  await fetch("/api/reset", { method: "POST" });
  revealed = false;
  warpHours = 0;
  await loadSwarms(true);
}

function skipAhead() {
  warpHours += 24;
  showToast(`Time skipped: ${warpHours / 24} day${warpHours > 24 ? "s" : ""} ahead`);
  loadSwarms(false);
}

// ---------- UI text ----------

function updateTooltip() {
  const tip = document.getElementById("tooltip");
  if (!tip) return;
  if (!hoveredNode) { tip.style.display = "none"; return; }

  const n = hoveredNode;
  tip.style.display = "block";
  const rect = document.getElementById("canvas-holder").getBoundingClientRect();
  tip.style.left = rect.left + mouseX + 15 + "px";
  tip.style.top = rect.top + window.scrollY + mouseY + 15 + "px";

  const human = revealed && n.isOriginal ? " (the human)" : "";
  const wave = n.wave > 0 ? ` [wave ${n.wave}]` : "";
  const banned = n.banned ? " [BANNED]" : "";
  tip.textContent = `@${n.handle}${human}${wave}${banned}: ${n.text}`;
}

function updateTrendCounter() {
  const el = document.getElementById("trend");
  if (!el) return;
  let live = 0;
  const now = millis();
  for (const s of swarms) {
    for (const n of s.nodes) if (now >= n.startAt && !n.banned) live++;
  }
  const shown = live * 103;
  const txt = shown >= 1000 ? (shown / 1000).toFixed(1) + "K" : String(shown);
  el.textContent = `TRENDING · ${txt} posts`;
}
