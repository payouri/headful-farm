export { Browser } from "./browser.ts";
export { Page, type ClickResult, type GotoOptions } from "./cdp/page.ts";
export { Connection, CDPError, browserWsUrl } from "./cdp/connection.ts";
export { renderSnapshot, diffLines, parseRef, refFor, type SnapshotOptions } from "./cdp/snapshot.ts";
export { mousePath, pickPointInBox } from "./human/mouse.ts";
