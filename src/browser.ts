import { Connection, browserWsUrl } from "./cdp/connection.ts";
import { Page } from "./cdp/page.ts";

interface TargetInfo {
  targetId: string;
  type: string;
  url: string;
  title: string;
}

/**
 * Connexion à un Chrome déjà lancé (par l'orchestrateur ou à la main).
 * `close()` coupe la connexion sans fermer Chrome : le profil reste ouvert pour la suite.
 */
export class Browser {
  private constructor(readonly conn: Connection) {}

  /** `endpoint` : http://127.0.0.1:PORT ou l'URL ws:// du navigateur. */
  static async connect(endpoint: string): Promise<Browser> {
    return new Browser(await Connection.connect(await browserWsUrl(endpoint)));
  }

  async tabs(): Promise<TargetInfo[]> {
    const { targetInfos } = await this.conn.send<{ targetInfos: TargetInfo[] }>("Target.getTargets");
    return targetInfos.filter((t) => t.type === "page" && !t.url.startsWith("devtools://"));
  }

  /** Prend le premier onglet existant (ou en ouvre un). */
  async page(): Promise<Page> {
    const [first] = await this.tabs();
    if (first) return Page.attach(this.conn, first.targetId);
    return this.newPage();
  }

  async newPage(url = "about:blank"): Promise<Page> {
    const { targetId } = await this.conn.send<{ targetId: string }>("Target.createTarget", { url });
    return Page.attach(this.conn, targetId);
  }

  async closePage(page: Page): Promise<void> {
    await this.conn.send("Target.closeTarget", { targetId: page.targetId });
  }

  close(): void {
    this.conn.close();
  }
}
