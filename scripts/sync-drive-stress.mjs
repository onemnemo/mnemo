#!/usr/bin/env node
// Stress run for sync against a real cloud account with several running app instances.
//
//   node scripts/sync-drive-stress.mjs setup --from <signed-in profile> --root <dir> --count 5
//       Makes profiles <root>/s1..sN. Each gets only the saved sign-in and the library key ring
//       from the signed-in profile. It never gets the sync state. Every profile is therefore a new device.
//   node scripts/sync-drive-stress.mjs proxy --root <dir> --count 5 [--port 18470]
//       One HTTP CONNECT proxy per instance on port+1..port+N, and a control port on port.
//       Start each instance with HTTPS_PROXY pointing at its own proxy so the run can cut its network.
//   node scripts/sync-drive-stress.mjs run --root <dir> --count 5 [--phases a,b,c] [--out report.json]
//       Finds each running instance from its log, drives edits through the HTTP API, waits for every
//       instance to hold the same library and reports the delay from an edit to its arrival elsewhere.
//
// The instances themselves are started by whoever runs this, with one profile each.

import fs from "node:fs";
import http from "node:http";
import net from "node:net";
import path from "node:path";
import crypto from "node:crypto";

const RING_SECRET = "sync.library.ring";
const GOOGLE_SECRET = "sync.google.refresh-token";

const args = parseArgs(process.argv.slice(2));
const command = args._[0];
const root = args.root;
const count = Number(args.count ?? 5);
const proxyPort = Number(args.port ?? 18470);


function parseArgs(list) {
  const out = { _: [] };
  for (let i = 0; i < list.length; i++) {
    if (list[i].startsWith("--")) out[list[i].slice(2)] = list[i + 1]?.startsWith("--") || list[i + 1] === undefined ? "1" : list[++i];
    else out._.push(list[i]);
  }
  return out;
}

function secretFile(key) {
  return crypto.createHash("sha256").update(key, "utf8").digest("hex").slice(0, 32) + ".secret";
}

// ---- setup ------------------------------------------------------------------------------------

async function setup() {
  const from = path.join(args.from, "sync", "secrets");
  for (let i = 1; i <= count; i++) {
    const profile = path.join(root, `s${i}`);
    if (fs.existsSync(path.join(profile, "sync", "state.db"))) {
      console.log(`${profile}: already a device, left alone`);
      continue;
    }
    const secrets = path.join(profile, "sync", "secrets");
    fs.mkdirSync(secrets, { recursive: true });
    for (const name of [secretFile(RING_SECRET), secretFile(GOOGLE_SECRET)]) fs.copyFileSync(path.join(from, name), path.join(secrets, name));
    fs.writeFileSync(
      path.join(profile, "sync", "config.json"),
      JSON.stringify({ enabled: true, transport: "google-drive", userPaused: false }, null, 2),
    );
    console.log(`${profile}: ready`);
  }
}

// ---- proxy ------------------------------------------------------------------------------------

async function proxy() {
  const state = [];
  for (let i = 1; i <= count; i++) {
    const entry = { dropped: false, sockets: new Set(), connects: 0, refused: 0 };
    state[i] = entry;
    const server = http.createServer((req, res) => {
      res.writeHead(405);
      res.end();
    });
    server.on("connect", (req, client, head) => {
      if (entry.dropped) {
        entry.refused++;
        client.end("HTTP/1.1 502 Bad Gateway\r\n\r\n");
        return;
      }
      entry.connects++;
      const [host, port] = req.url.split(":");
      const upstream = net.connect(Number(port || 443), host, () => {
        client.write("HTTP/1.1 200 Connection Established\r\n\r\n");
        if (head?.length) upstream.write(head);
        upstream.pipe(client);
        client.pipe(upstream);
      });
      const pair = { client, upstream };
      entry.sockets.add(pair);
      const close = () => {
        entry.sockets.delete(pair);
        client.destroy();
        upstream.destroy();
      };
      upstream.on("error", close);
      client.on("error", close);
      upstream.on("close", close);
      client.on("close", close);
    });
    server.listen(proxyPort + i, "127.0.0.1");
  }

  http
    .createServer((req, res) => {
      const url = new URL(req.url, "http://x");
      const i = Number(url.searchParams.get("i"));
      if (url.pathname === "/drop" && state[i]) {
        state[i].dropped = true;
        for (const pair of state[i].sockets) {
          pair.client.destroy();
          pair.upstream.destroy();
        }
        state[i].sockets.clear();
      } else if (url.pathname === "/restore" && state[i]) {
        state[i].dropped = false;
      }
      res.setHeader("content-type", "application/json");
      res.end(JSON.stringify(state.slice(1).map((s, k) => ({ i: k + 1, dropped: s.dropped, connects: s.connects, refused: s.refused, open: s.sockets.size }))));
    })
    .listen(proxyPort, "127.0.0.1");
  console.log(`proxies on ${proxyPort + 1}..${proxyPort + count}, control on ${proxyPort}`);
}

async function control(action, i) {
  const res = await fetch(`http://127.0.0.1:${proxyPort}/${action}?i=${i}`);
  return res.json();
}

// ---- instances --------------------------------------------------------------------------------

function todayLog(profile) {
  const dir = path.join(profile, "logs");
  if (!fs.existsSync(dir)) return null;
  const files = fs.readdirSync(dir).filter((f) => f.startsWith("log_")).sort();
  return files.length ? path.join(dir, files[files.length - 1]) : null;
}

async function discover(i) {
  const profile = path.join(root, `s${i}`);
  const log = todayLog(profile);
  if (!log) return null;
  const text = fs.readFileSync(log, "utf8");
  const matches = [...text.matchAll(/API listening on (http:\/\/[^\s]+)/g)];
  if (!matches.length) return null;
  const base = matches[matches.length - 1][1].replace(/\/$/, "");
  try {
    const page = await (await fetch(base + "/", { signal: AbortSignal.timeout(3000) })).text();
    const token = /__MNEMO_TOKEN__ = "([0-9a-f]+)"/.exec(page)?.[1];
    if (!token) return null;
    return { i, name: `s${i}`, profile, base, token, log };
  } catch {
    return null;
  }
}

async function api(inst, method, route, body) {
  for (let attempt = 0; ; attempt++) {
    try {
      const res = await fetch(inst.base + "/api" + route, {
        method,
        headers: { authorization: "Bearer " + inst.token, ...(body === undefined ? {} : { "content-type": "application/json" }) },
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(30000),
      });
      const text = await res.text();
      const json = text ? safeJson(text) : null;
      // A restarted instance has a new token and may have a new port.
      if (res.status === 401 && attempt < 2) {
        Object.assign(inst, (await discover(inst.i)) ?? {});
        continue;
      }
      if (!res.ok && res.status !== 409) {
        const error = new Error(`${inst.name} ${method} ${route}: ${res.status} ${text.slice(0, 300)}`);
        error.status = res.status;
        error.body = json;
        throw error;
      }
      return { status: res.status, body: json };
    } catch (error) {
      if (error.status || attempt >= 2) throw error;
      await sleep(500);
      Object.assign(inst, (await discover(inst.i)) ?? {});
    }
  }
}

function safeJson(text) {
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---- library digest ---------------------------------------------------------------------------

// Fields that are local to one device and are allowed to differ.
const LOCAL_KEYS = new Set(["sid", "ver", "modifiedAt", "folderPath", "revision", "baseRevision", "updatedAt", "lastOpenedAt", "sessionId"]);

function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === "object") {
    const out = {};
    for (const key of Object.keys(value).sort()) if (!LOCAL_KEYS.has(key)) out[key] = canonical(value[key]);
    return out;
  }
  return value;
}

async function snapshot(inst) {
  const out = {};
  const folders = (await api(inst, "GET", "/library/folders")).body;
  for (const f of folders) out[`folder:${f.id}`] = { name: f.name, parentId: f.parentId, order: f.order };
  const notes = (await api(inst, "GET", "/notes")).body;
  for (const s of notes) {
    const note = (await api(inst, "GET", `/notes/${s.id}`)).body;
    out[`note:${s.id}`] = canonical({
      title: note.title,
      folderId: note.folderId,
      parentNoteId: note.parentNoteId,
      blocks: note.blocks,
      tags: note.tags,
      meta: note.meta,
    });
  }
  const decks = (await api(inst, "GET", "/decks")).body;
  for (const d of decks) {
    out[`deck:${d.id}`] = canonical({ name: d.name, folderId: d.folderId });
    const cards = (await api(inst, "GET", `/decks/${d.id}/cards`)).body;
    const list = Array.isArray(cards) ? cards : cards.items ?? cards.cards ?? [];
    for (const c of list) out[`card:${c.id}`] = canonical({ deckId: c.deckId, front: c.front, back: c.back, state: c.state, tags: c.tags });
  }
  const maps = (await api(inst, "GET", "/mindmaps")).body;
  for (const m of maps) {
    const doc = (await api(inst, "GET", `/mindmaps/${m.id}`)).body;
    out[`map:${m.id}`] = canonical(doc);
  }
  const trash = (await api(inst, "GET", "/trash")).body;
  const entries = Array.isArray(trash) ? trash : trash.entries ?? trash.items ?? [];
  out.trash = entries.map((e) => `${e.kind}:${e.itemId ?? e.id}`).sort();
  return out;
}

function digest(snap) {
  return crypto.createHash("sha256").update(JSON.stringify(canonical(snap))).digest("hex").slice(0, 12);
}

function diff(a, b) {
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  const out = [];
  for (const k of [...keys].sort()) {
    const x = JSON.stringify(a[k]);
    const y = JSON.stringify(b[k]);
    if (x !== y) out.push({ key: k, a: x?.slice(0, 400), b: y?.slice(0, 400) });
  }
  return out;
}

async function converge(instances, { timeoutMs = 180000, label = "" } = {}) {
  const started = Date.now();
  let last = null;
  let stableSince = 0;
  while (Date.now() - started < timeoutMs) {
    const snaps = await Promise.all(instances.map((inst) => snapshot(inst).catch((e) => ({ __error: String(e) }))));
    const digests = snaps.map(digest);
    const same = digests.every((d) => d === digests[0]);
    // Two equal readings five seconds apart. A run that is still applying then does not count.
    if (same && last === digests[0]) {
      if (!stableSince) stableSince = Date.now();
      return { ok: true, ms: Date.now() - started, digest: digests[0], snaps };
    }
    last = same ? digests[0] : null;
    await sleep(5000);
    if (Date.now() - started >= timeoutMs) {
      const differences = instances.slice(1).map((inst, k) => ({ against: inst.name, diff: diff(snaps[0], snaps[k + 1]).slice(0, 20) }));
      return { ok: false, ms: Date.now() - started, digests, differences, snaps };
    }
  }
  return { ok: false, ms: Date.now() - started };
}

// ---- notes helpers ----------------------------------------------------------------------------

function paragraph(text, id) {
  return { id: id ?? crypto.randomUUID(), type: "Text", spans: [{ kind: "text", text }] };
}

function blockText(block) {
  return (block?.spans ?? []).map((s) => s.text ?? "").join("");
}

async function readNote(inst, id) {
  const res = await api(inst, "GET", `/notes/${id}`).catch((e) => (e.status === 404 ? null : Promise.reject(e)));
  return res?.body ?? null;
}

async function commit(inst, id, mutate) {
  for (let attempt = 0; attempt < 5; attempt++) {
    const note = await readNote(inst, id);
    // Numbered by position like the editor does on every save.
    const blocks = mutate(structuredClone(note.blocks ?? [])).map((b, i) => ({ ...b, order: i }));
    const res = await api(inst, "PUT", `/notes/${id}/content`, { baseVer: note.ver, requestId: crypto.randomUUID(), blocks });
    if (res.status !== 409) return res.body;
  }
  throw new Error(`${inst.name}: commit to ${id} stayed stale`);
}

// Polls the others until `test` holds on each and returns the delay per instance.
async function arrival(instances, test, { timeoutMs = 90000 } = {}) {
  const started = Date.now();
  const seen = new Map();
  while (seen.size < instances.length && Date.now() - started < timeoutMs) {
    await Promise.all(
      instances
        .filter((inst) => !seen.has(inst.name))
        .map(async (inst) => {
          if (await test(inst).catch(() => false)) seen.set(inst.name, Date.now() - started);
        }),
    );
    await sleep(250);
  }
  return Object.fromEntries(instances.map((inst) => [inst.name, seen.get(inst.name) ?? null]));
}

function stats(values) {
  const v = values.filter((x) => x != null).sort((a, b) => a - b);
  if (!v.length) return null;
  const at = (p) => v[Math.min(v.length - 1, Math.floor(p * v.length))];
  return { n: v.length, min: v[0], p50: at(0.5), p90: at(0.9), max: v[v.length - 1] };
}

// ---- phases -----------------------------------------------------------------------------------

const report = { startedAt: new Date().toISOString(), phases: {}, faults: [] };
function fault(phase, text, detail) {
  console.log(`FAULT [${phase}] ${text}`);
  report.faults.push({ phase, text, detail });
}

async function run() {
  const instances = (await Promise.all(Array.from({ length: count }, (_, k) => discover(k + 1)))).filter(Boolean);
  console.log(`found ${instances.map((x) => `${x.name}@${x.base}`).join(", ")}`);
  if (instances.length < 2) throw new Error("need at least two running instances");

  const runId = args.run ?? new Date().toISOString().slice(11, 19).replace(/:/g, "");
  const ctx = { instances, runId, statePath: path.join(root, `stress-${runId}.json`) };
  ctx.state = fs.existsSync(ctx.statePath) ? JSON.parse(fs.readFileSync(ctx.statePath, "utf8")) : {};
  const phases = (args.phases ?? "converge,latency,paragraphs,items,folders,cards,maps,converge").split(",");
  for (const phase of phases) {
    const fn = PHASES[phase];
    if (!fn) throw new Error(`unknown phase ${phase}`);
    console.log(`--- ${phase}`);
    const started = Date.now();
    const result = await fn(ctx);
    report.phases[phase + (report.phases[phase] ? `#${Object.keys(report.phases).length}` : "")] = { ms: Date.now() - started, ...result };
    fs.writeFileSync(ctx.statePath, JSON.stringify(ctx.state, null, 2));
  }
  report.load = driveLoad(instances, Date.parse(report.startedAt));
  const out = args.out ?? path.join(root, `report-${runId}.json`);
  fs.writeFileSync(out, JSON.stringify(report, null, 2));
  console.log(`report: ${out}`);
  console.log(JSON.stringify({ faults: report.faults.map((f) => f.text), load: report.load }, null, 2));
}

async function stressFolder(ctx) {
  if (ctx.state.folderId) return ctx.state.folderId;
  const created = await api(ctx.instances[0], "POST", "/library/folders", { name: `Stress ${ctx.runId}` });
  ctx.state.folderId = created.body.id;
  await arrival(ctx.instances.slice(1), async (inst) => (await api(inst, "GET", "/library/folders")).body.some((f) => f.id === ctx.state.folderId));
  return ctx.state.folderId;
}

const PHASES = {
  async converge(ctx) {
    const result = await converge(ctx.instances, { timeoutMs: Number(args.convergeMs ?? 240000) });
    if (!result.ok) fault("converge", "instances did not reach the same library", result.differences);
    const counts = result.snaps ? Object.keys(result.snaps[0]).length : null;
    return { ok: result.ok, ms: result.ms, digest: result.digest ?? result.digests, entities: counts };
  },

  // One edit at a time from each instance in turn, timed until every other instance shows it.
  async latency(ctx) {
    const folderId = await stressFolder(ctx);
    const { instances } = ctx;
    const created = await api(instances[0], "POST", "/notes", { title: `Latency ${ctx.runId}`, folderId });
    const id = created.body.id;
    const block = crypto.randomUUID();
    await commit(instances[0], id, () => [paragraph("start", block)]);
    await arrival(instances.slice(1), async (inst) => (await readNote(inst, id)) != null);
    const samples = [];
    const rounds = Number(args.rounds ?? 3);
    for (let r = 0; r < rounds; r++) {
      for (const writer of instances) {
        const marker = `m${r}${writer.name}${crypto.randomBytes(2).toString("hex")}`;
        await commit(writer, id, (blocks) => blocks.map((b) => (b.id === block ? paragraph(marker, block) : b)));
        const others = instances.filter((x) => x !== writer);
        const delays = await arrival(others, async (inst) => blockText((await readNote(inst, id)).blocks.find((b) => b.id === block)) === marker);
        samples.push({ writer: writer.name, delays });
        const missing = Object.entries(delays).filter(([, v]) => v == null);
        if (missing.length) fault("latency", `edit from ${writer.name} did not reach ${missing.map(([k]) => k).join(", ")} in 90 s`);
        console.log(`  ${writer.name} -> ${JSON.stringify(delays)}`);
      }
    }
    return { samples, stats: stats(samples.flatMap((s) => Object.values(s.delays))) };
  },

  // Several instances edit one note at once. Two of them edit the same paragraph and the rest one each.
  async paragraphs(ctx) {
    const folderId = await stressFolder(ctx);
    const { instances } = ctx;
    const created = await api(instances[0], "POST", "/notes", { title: `Paragraphs ${ctx.runId}`, folderId });
    const id = created.body.id;
    const shared = crypto.randomUUID();
    const own = instances.map(() => crypto.randomUUID());
    await commit(instances[0], id, () => [
      paragraph("the quick brown fox jumps over the lazy dog", shared),
      ...own.map((b, k) => paragraph(`paragraph of ${instances[k].name}`, b)),
    ]);
    await arrival(instances.slice(1), async (inst) => ((await readNote(inst, id))?.blocks?.length ?? 0) === own.length + 1);

    const words = [];
    const rounds = Number(args.rounds ?? 3);
    for (let r = 0; r < rounds; r++) {
      await Promise.all(
        instances.map(async (inst, k) => {
          const word = `w${r}${inst.name}`;
          words.push(word);
          await commit(inst, id, (blocks) =>
            blocks.map((b) => {
              if (b.id === own[k]) return paragraph(`${blockText(b)} ${word}`, b.id);
              // Several instances edit one note at once. Two of them edit the same paragraph and the rest one each.
              if (b.id === shared && k === 0) return paragraph(`${word} ${blockText(b)}`, b.id);
              if (b.id === shared && k === 1) return paragraph(`${blockText(b)} ${word}`, b.id);
              return b;
            }),
          );
        }),
      );
      await sleep(Number(args.gapMs ?? 2000));
    }
    const result = await converge(instances, { timeoutMs: 180000 });
    if (!result.ok) fault("paragraphs", "instances differ after concurrent paragraph edits", result.differences);
    const note = await readNote(instances[0], id);
    const text = note.blocks.map(blockText).join("\n");
    const lost = words.filter((w) => !text.includes(w));
    if (lost.length) fault("paragraphs", `words lost: ${lost.join(", ")}`, text);
    const conflictCopies = note.blocks.filter((b) => b.meta?.syncConflict).length;
    return { ok: result.ok, ms: result.ms, words: words.length, lost, conflictCopies, blocks: note.blocks.length };
  },

  // Creates, deletes to the trash and restores, from different instances at once.
  async items(ctx) {
    const folderId = await stressFolder(ctx);
    const { instances } = ctx;
    const made = await Promise.all(
      instances.map(async (inst) => {
        const ids = [];
        for (let k = 0; k < 3; k++) {
          const note = (await api(inst, "POST", "/notes", { title: `Item ${inst.name} ${k}`, folderId })).body;
          await commit(inst, note.id, () => [paragraph(`body ${inst.name} ${k}`)]);
          ids.push(note.id);
        }
        return ids;
      }),
    );
    const all = made.flat();
    await arrival(instances, async (inst) => {
      const notes = (await api(inst, "GET", "/notes")).body;
      return all.every((id) => notes.some((n) => n.id === id));
    });
    // Each instance trashes a note made by the next one. One note is trashed on two at once.
    const doubly = made[0][0];
    await Promise.all(
      instances.map(async (inst, k) => {
        const victim = made[(k + 1) % made.length][1];
        await api(inst, "DELETE", `/notes/${victim}`);
        if (k < 2) await api(inst, "DELETE", `/notes/${doubly}`).catch((e) => (e.status === 404 ? null : Promise.reject(e)));
      }),
    );
    // A delete on one side while another side edits the same note.
    const contested = made[1][2];
    await Promise.all([
      api(instances[0], "DELETE", `/notes/${contested}`),
      commit(instances[1], contested, (blocks) => [...blocks, paragraph("edited while deleted elsewhere")]),
    ]);
    const result = await converge(instances, { timeoutMs: 180000 });
    if (!result.ok) fault("items", "instances differ after creates and deletes", result.differences);
    const snap = result.snaps?.[0] ?? (await snapshot(instances[0]));
    const contestedState = snap[`note:${contested}`] ? "kept" : snap.trash.some((t) => t.endsWith(contested)) ? "trashed" : "gone";
    const trashedOk = instances.every((_, k) => !snap[`note:${made[(k + 1) % made.length][1]}`]);
    if (!trashedOk) fault("items", "a trashed note came back");
    // Restore one from the trash on another instance.
    const restoreOn = instances[instances.length - 1];
    const trash = (await api(restoreOn, "GET", "/trash")).body;
    const entries = Array.isArray(trash) ? trash : trash.entries ?? trash.items ?? [];
    const entry = entries.find((e) => (e.itemId ?? e.id) === made[1][1] || JSON.stringify(e).includes(made[1][1]));
    if (entry) await api(restoreOn, "POST", "/trash/restore", { entryIds: [entry.id] });
    else fault("items", `trashed note ${made[1][1]} not found in ${restoreOn.name}'s trash`);
    const restored = await arrival(instances, async (inst) => (await readNote(inst, made[1][1])) != null);
    if (Object.values(restored).some((v) => v == null)) fault("items", "a restored note did not reach every instance", restored);
    const after = await converge(instances, { timeoutMs: 180000 });
    if (!after.ok) fault("items", "instances differ after a restore", after.differences);
    return { ok: result.ok && after.ok, created: all.length, contested: contestedState, restored };
  },

  // Folder moves, including two instances moving two folders into each other at the same time.
  async folders(ctx) {
    const folderId = await stressFolder(ctx);
    const { instances } = ctx;
    const a = (await api(instances[0], "POST", "/library/folders", { name: "Fold A", parentId: folderId })).body.id;
    const b = (await api(instances[0], "POST", "/library/folders", { name: "Fold B", parentId: folderId })).body.id;
    const c = (await api(instances[0], "POST", "/library/folders", { name: "Fold C", parentId: folderId })).body.id;
    const note = (await api(instances[0], "POST", "/notes", { title: "Mover", folderId: a })).body.id;
    await arrival(instances.slice(1), async (inst) => (await readNote(inst, note)) != null);
    const move = (inst, id, parentId) => api(inst, "PUT", `/library/folders/${id}`, { parentId }).catch((e) => ({ refused: e.status }));
    const moveNote = async (inst, target) => {
      const n = await readNote(inst, note);
      return api(inst, "PUT", `/notes/${note}/metadata`, { title: n.title, folderId: target, parentNoteId: null, order: n.order ?? 0, isFavorite: false, tags: n.tags ?? [] });
    };
    await Promise.all([move(instances[0], a, b), move(instances[1], b, a), moveNote(instances[2 % instances.length], c), moveNote(instances[3 % instances.length], b)]);
    const result = await converge(instances, { timeoutMs: 180000 });
    if (!result.ok) fault("folders", "instances differ after crossed folder moves", result.differences);
    const folders = (await api(instances[0], "GET", "/library/folders")).body;
    const byId = new Map(folders.map((f) => [f.id, f]));
    const cycle = [a, b].some((start) => {
      const seen = new Set();
      for (let at = start; at; at = byId.get(at)?.parentId) {
        if (seen.has(at)) return true;
        seen.add(at);
      }
      return false;
    });
    if (cycle) fault("folders", "crossed moves left a folder cycle", folders.filter((f) => [a, b].includes(f.id)));
    const missing = [a, b, c].filter((id) => !byId.has(id));
    if (missing.length) fault("folders", `folders vanished: ${missing.join(", ")}`);
    const placed = await readNote(instances[0], note);
    return { ok: result.ok, cycle, noteFolder: placed?.folderId, folders: [a, b, c].map((id) => ({ id, parentId: byId.get(id)?.parentId })) };
  },

  // A deck made on one instance, studied on two at once.
  async cards(ctx) {
    const folderId = await stressFolder(ctx);
    const { instances } = ctx;
    const deck = (await api(instances[0], "POST", "/decks", { name: `Deck ${ctx.runId}`, folderId })).body;
    const cards = [];
    for (let k = 0; k < 6; k++) cards.push((await api(instances[0], "POST", `/decks/${deck.id}/cards`, { type: "basic", front: `front ${k}`, back: `back ${k}`, tags: [] })).body);
    const cardIds = cards.map((c) => c.id ?? c.card?.id);
    await arrival(instances.slice(1), async (inst) => {
      const list = (await api(inst, "GET", `/decks/${deck.id}/cards`)).body;
      const items = Array.isArray(list) ? list : list.items ?? list.cards ?? [];
      return items.length === cardIds.length;
    });
    const study = async (inst, grades) => {
      const session = (await api(inst, "POST", "/study/sessions", { deckId: deck.id, mode: "learn", scope: "all" }).catch(() =>
        api(inst, "POST", "/study/sessions", { deckId: deck.id, mode: "review", scope: "all" }),
      )).body;
      let current = session;
      let graded = 0;
      for (const grade of grades) {
        if (!current.current) break;
        current = (await api(inst, "POST", `/study/sessions/${session.sessionId}/grade`, { cardId: current.current.id, grade })).body;
        graded++;
      }
      await api(inst, "DELETE", `/study/sessions/${session.sessionId}`).catch(() => null);
      return graded;
    };
    const graded = await Promise.all([study(instances[1], ["good", "good", "again", "easy"]), study(instances[2 % instances.length], ["hard", "good", "good"])]);
    // An edit to a card on one side while the other side studies it.
    await api(instances[0], "PUT", `/cards/${cardIds[0]}`, { type: "basic", front: "front 0 edited", back: "back 0", tags: [], deckId: deck.id });
    const result = await converge(instances, { timeoutMs: 180000 });
    if (!result.ok) fault("cards", "instances differ after concurrent study", result.differences);
    return { ok: result.ok, graded };
  },

  // A map made on one instance, edited on several at once, one node renamed on two.
  async maps(ctx) {
    const folderId = await stressFolder(ctx);
    const { instances } = ctx;
    const map = (await api(instances[0], "POST", "/mindmaps", { title: `Map ${ctx.runId}`, folderId })).body;
    const mapId = map.id ?? map.map?.id;
    const doc = (await api(instances[0], "GET", `/mindmaps/${mapId}`)).body;
    const rootId = doc.rootId ?? doc.root?.id ?? doc.nodes?.[0]?.id;
    const added = await api(instances[0], "POST", `/mindmaps/${mapId}/ops`, { expectedRevision: doc.revision, ops: [{ op: "add", nodes: [{ ref: "n", t: "shared node" }] }] });
    const shared = Object.values(added.body.createdIds ?? {})[0];
    await api(instances[0], "POST", `/mindmaps/${mapId}/ops`, { expectedRevision: added.body.revision, ops: [{ op: "move", id: shared, under: rootId }] }).catch(() => null);
    await arrival(instances.slice(1), async (inst) => JSON.stringify((await api(inst, "GET", `/mindmaps/${mapId}`)).body).includes(shared));
    const edit = async (inst, ops) => {
      for (let attempt = 0; attempt < 5; attempt++) {
        const current = (await api(inst, "GET", `/mindmaps/${mapId}`)).body;
        const res = await api(inst, "POST", `/mindmaps/${mapId}/ops`, { expectedRevision: current.revision, ops });
        if (res.status !== 409) return res.body;
      }
      return null;
    };
    await Promise.all(
      instances.map((inst, k) =>
        edit(inst, k < 2 ? [{ op: "set", id: shared, t: `renamed by ${inst.name}` }] : [{ op: "add", nodes: [{ ref: "x", t: `child from ${inst.name}` }] }]),
      ),
    );
    const result = await converge(instances, { timeoutMs: 180000 });
    if (!result.ok) fault("maps", "instances differ after concurrent map edits", result.differences);
    const final = JSON.stringify((await api(instances[0], "GET", `/mindmaps/${mapId}`)).body);
    const lostChildren = instances.slice(2).filter((inst) => !final.includes(`child from ${inst.name}`)).map((x) => x.name);
    if (lostChildren.length) fault("maps", `map nodes lost from ${lostChildren.join(", ")}`);
    const rename = /renamed by (s\d+)/.exec(final)?.[1] ?? null;
    return { ok: result.ok, lostChildren, renameWinner: rename };
  },

  // Edits on every instance while the last one's network is cut, then restored.
  async network(ctx) {
    const folderId = await stressFolder(ctx);
    const { instances } = ctx;
    const cut = instances[instances.length - 1];
    const note = (await api(instances[0], "POST", "/notes", { title: `Offline ${ctx.runId}`, folderId })).body.id;
    await commit(instances[0], note, () => instances.map((inst) => paragraph(`line ${inst.name}`, `b-${inst.name}`)));
    await arrival(instances.slice(1), async (inst) => ((await readNote(inst, note))?.blocks?.length ?? 0) === instances.length);
    await control("drop", cut.i);
    const offlineMs = Number(args.offlineMs ?? 45000);
    const until = Date.now() + offlineMs;
    let round = 0;
    while (Date.now() < until) {
      await Promise.all(instances.map((inst) => commit(inst, note, (blocks) => blocks.map((b) => (b.id === `b-${inst.name}` ? paragraph(`${blockText(b)} o${round}`, b.id) : b)))));
      round++;
      await sleep(5000);
    }
    const status = (await api(cut, "GET", "/sync/state")).body;
    const restoredAt = Date.now();
    await control("restore", cut.i);
    const back = await arrival(instances.filter((x) => x !== cut), async (inst) => blockText((await readNote(inst, note)).blocks.find((b) => b.id === `b-${cut.name}`)).includes(`o${round - 1}`), { timeoutMs: 180000 });
    const result = await converge(instances, { timeoutMs: 240000 });
    if (!result.ok) fault("network", "instances differ after the network came back", result.differences);
    const final = await readNote(instances[0], note);
    const lost = [];
    for (const inst of instances) for (let r = 0; r < round; r++) if (!blockText(final.blocks.find((b) => b.id === `b-${inst.name}`)).includes(`o${r}`)) lost.push(`${inst.name}:o${r}`);
    if (lost.length) fault("network", `edits lost: ${lost.join(", ")}`);
    return { ok: result.ok, offlineState: { state: status.state, error: status.error, nextRetryAt: status.nextRetryAt }, rounds: round, reconnectMs: back, sinceRestoreMs: Date.now() - restoredAt, lost };
  },

  // Keeps editing on every instance for a while so one can be closed and reopened by hand meanwhile.
  async churn(ctx) {
    const folderId = await stressFolder(ctx);
    const { instances } = ctx;
    const note = ctx.state.churnNote ?? (await api(instances[0], "POST", "/notes", { title: `Churn ${ctx.runId}`, folderId })).body.id;
    ctx.state.churnNote = note;
    if (!(await readNote(instances[0], note))?.blocks?.length) await commit(instances[0], note, () => []);
    await arrival(instances.slice(1), async (inst) => Boolean(await readNote(inst, note)));
    const until = Date.now() + Number(args.churnMs ?? 60000);
    const written = [];
    let round = 0;
    while (Date.now() < until) {
      await Promise.all(
        instances.map(async (inst) => {
          const word = `c${round}${inst.name}`;
          try {
            await commit(inst, note, (blocks) => [...blocks, paragraph(word)]);
            written.push(word);
          } catch (error) {
            console.log(`  ${inst.name} unreachable: ${String(error.message).slice(0, 80)}`);
          }
        }),
      );
      round++;
      await sleep(3000);
    }
    ctx.state.churnWords = [...(ctx.state.churnWords ?? []), ...written];
    return { rounds: round, written: written.length };
  },

  async churncheck(ctx) {
    const result = await converge(ctx.instances, { timeoutMs: 240000 });
    if (!result.ok) fault("churncheck", "instances differ after churn", result.differences);
    const text = (await readNote(ctx.instances[0], ctx.state.churnNote)).blocks.map(blockText).join(" ");
    const lost = (ctx.state.churnWords ?? []).filter((w) => !text.includes(w));
    if (lost.length) fault("churncheck", `churn lines lost: ${lost.join(", ")}`);
    return { ok: result.ok, lost, words: ctx.state.churnWords?.length };
  },
};

// Requests to the cloud per minute, read from the Debug run lines each instance logs.
function driveLoad(instances, since) {
  const out = {};
  for (const inst of instances) {
    const text = fs.readFileSync(inst.log, "utf8");
    let requests = 0;
    let runs = 0;
    let first = null;
    let last = null;
    for (const line of text.split("\n")) {
      const m = /^\[(\d{4}-\d\d-\d\d \d\d:\d\d:\d\d)\].*Sync run .* Drive: (\d+) requests/.exec(line);
      if (!m) continue;
      const at = Date.parse(m[1].replace(" ", "T"));
      if (at < since - 1000) continue;
      requests += Number(m[2]);
      runs++;
      first ??= at;
      last = at;
    }
    const minutes = first && last > first ? (last - first) / 60000 : null;
    out[inst.name] = { runs, requests, perMinute: minutes ? Math.round(requests / minutes) : null };
  }
  return out;
}


if (command === "setup") await setup();
else if (command === "proxy") await proxy();
else if (command === "run") await run();
else {
  console.error("usage: sync-drive-stress.mjs setup|proxy|run --root <dir> --count <n>");
  process.exit(2);
}
