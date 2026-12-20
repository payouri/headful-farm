/**
 * Vérifie qu'un profil en marche annonce bien ce que sa config prévoit
 * (langue, fuseau, écran) et qu'aucun signal d'automatisation ne fuit.
 * Le test se fait dans un onglet temporaire, sans toucher aux onglets de l'agent.
 */
import { Browser } from "../browser.ts";
import type { ProfileConfig } from "./store.ts";

export type Level = "ok" | "warn" | "fail" | "info";

export interface Check {
  name: string;
  level: Level;
  detail: string;
}

interface Probe {
  ua: string;
  webdriver: boolean;
  languages: string[];
  tz: string;
  screen: [number, number];
  inner: [number, number];
  outer: [number, number];
  webgl: string | null;
  touch: number;
  plugins: number;
  h264: string;
  aac: string;
  webgpu: { vendor: string; architecture: string; description: string } | null | "absent";
}

const PROBE = `(async () => {
  const gl = document.createElement('canvas').getContext('webgl');
  const dbg = gl && gl.getExtension('WEBGL_debug_renderer_info');
  return {
    ua: navigator.userAgent,
    webdriver: navigator.webdriver,
    languages: [...navigator.languages],
    tz: Intl.DateTimeFormat().resolvedOptions().timeZone,
    screen: [screen.width, screen.height],
    inner: [innerWidth, innerHeight],
    outer: [outerWidth, outerHeight],
    webgl: gl ? (dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : 'masqué') : null,
    touch: navigator.maxTouchPoints,
    plugins: navigator.plugins.length,
    h264: document.createElement('video').canPlayType('video/mp4; codecs="avc1.42E01E"'),
    aac: document.createElement('audio').canPlayType('audio/mp4; codecs="mp4a.40.2"'),
    webgpu: !navigator.gpu ? 'absent' : await Promise.race([
      navigator.gpu.requestAdapter().then(a => a ? { vendor: a.info.vendor, architecture: a.info.architecture, description: a.info.description } : null),
      new Promise(r => setTimeout(() => r(null), 3000)),
    ]).catch(() => null),
  };
})()`;

/**
 * `internalPort` : port CDP vu depuis Chrome lui-même. L'onglet de test charge
 * http://127.0.0.1:<port>/json/version : une page locale, donc un contexte sécurisé
 * (sans quoi navigator.gpu n'existe pas), sans dépendre du réseau.
 */
export async function probeProfile(endpoint: string, p: ProfileConfig, internalPort?: number): Promise<Check[]> {
  const checks: Check[] = [];
  const add = (name: string, level: Level, detail: string) => checks.push({ name, level, detail });

  const version = (await (await fetch(`${endpoint}/json/version`)).json()) as { Browser: string };
  add("version", "info", version.Browser);

  const browser = await Browser.connect(endpoint);
  const page = await browser.newPage("about:blank");
  let r: Probe;
  try {
    if (internalPort) await page.goto(`http://127.0.0.1:${internalPort}/json/version`).catch(() => {});
    r = await page.evaluateIsolated<Probe>(PROBE);
  } finally {
    await browser.closePage(page).catch(() => {});
    browser.close();
  }

  add("user-agent", /Headless/i.test(r.ua) ? "fail" : "ok", r.ua.replace(/^Mozilla\/5\.0 /, ""));
  add("navigator.webdriver", r.webdriver ? "fail" : "ok", String(r.webdriver));

  const wantLang = p.lang.toLowerCase();
  add("langue", r.languages[0]?.toLowerCase() === wantLang ? "ok" : "fail", `${r.languages.join(", ")} (attendu ${p.lang} en premier)`);
  add("fuseau", r.tz === p.tz ? "ok" : "fail", `${r.tz} (attendu ${p.tz})`);

  const screenOk = r.screen[0] === p.screen.w && r.screen[1] === p.screen.h;
  add("écran", screenOk ? "ok" : "warn", `${r.screen.join("x")} (attendu ${p.screen.w}x${p.screen.h})`);

  // Barre d'onglets + barre d'adresse ≈ 80-110 px. Au-delà, un bandeau est probablement affiché.
  const chromeUi = r.outer[1] - r.inner[1];
  add("interface", chromeUi > 140 ? "warn" : "ok", `${chromeUi} px de barres${chromeUi > 140 ? " : bandeau probable (Chrome for Testing, --no-sandbox, traduction…)" : ""}`);

  if (!r.webgl) add("webgl", "fail", "absent");
  else if (/swiftshader|llvmpipe|software/i.test(r.webgl)) add("webgl", "warn", `rendu logiciel : ${r.webgl}`);
  else add("webgl", "ok", r.webgl);

  // WebGL et WebGPU doivent décrire le même GPU : un écart trahit une configuration bricolée.
  const soft = (x: string) => /swiftshader|llvmpipe|software/i.test(x);
  if (r.webgpu === "absent") add("webgpu", "info", "non exposé");
  else if (!r.webgpu) add("webgpu", "info", "aucun adaptateur");
  else {
    const g = `${r.webgpu.vendor} ${r.webgpu.architecture} ${r.webgpu.description}`.trim();
    const coherent = !r.webgl || soft(r.webgl) === soft(g) && (soft(g) || r.webgl.toLowerCase().includes(r.webgpu.vendor.toLowerCase()));
    add("webgpu", coherent ? "ok" : "warn", `${g || "adaptateur anonyme"}${coherent ? "" : " : ne correspond pas à WebGL"}`);
  }
  add("tactile", r.touch > 0 ? "warn" : "ok", `maxTouchPoints=${r.touch}`);
  add("plugins", r.plugins > 0 ? "ok" : "warn", String(r.plugins));
  // Chrome sait toujours lire H.264 et AAC ; un Chromium sans codecs propriétaires se trahit ici.
  const codecsOk = r.h264 !== "" && r.aac !== "";
  add("codecs", codecsOk ? "ok" : "warn", `H.264 : ${r.h264 || "non"}, AAC : ${r.aac || "non"}`);
  if (!p.proxy) add("proxy", "warn", "aucun : le profil sort avec l'IP de la machine");
  return checks;
}
