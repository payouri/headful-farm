/**
 * Exemple : un agent qui lit la page au moindre coût puis agit par refs.
 *   farm start p1                     # affiche http://127.0.0.1:9300
 *   npm run demo -- http://127.0.0.1:9300 https://example.com
 */
import { Browser } from "../src/index.ts";

const [endpoint = "http://127.0.0.1:9300", url = "https://example.com"] = process.argv.slice(2);

const browser = await Browser.connect(endpoint);
const page = await browser.page();
await page.goto(url, { waitUntil: "load" });

// 1. Ce que l'agent reçoit pour décider : refs + rôles + noms, quelques centaines de tokens.
const snap = await page.snapshot({ interactiveOnly: true });
console.log(snap);

// 2. Il choisit une ref, on agit comme un humain (souris, clavier).
const firstLink = /\[ref=(e\d+)\]/.exec(snap)?.[1];
if (firstLink) {
  const r = await page.click(firstLink);
  console.log("clic", r);
  await new Promise((res) => setTimeout(res, 1500));
  // 3. Étape suivante : seulement ce qui a changé.
  console.log(await page.diff({ interactiveOnly: true }));
}

browser.close(); // coupe la connexion, Chrome et le profil restent ouverts
