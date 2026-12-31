import { chromium } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";

const out = path.resolve("docs/screenshots");
const artifacts = "/opt/cursor/artifacts";
fs.mkdirSync(out, { recursive: true });
fs.mkdirSync(artifacts, { recursive: true });

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1280, height: 860 } });

async function shot(name) {
  const file = path.join(out, `${name}.png`);
  await page.screenshot({ path: file, fullPage: true });
  fs.copyFileSync(file, path.join(artifacts, `${name}.png`));
}

await page.goto("http://127.0.0.1:5173/#/home");
await page.getByRole("heading", { name: "Come for the show. Leave with the ticket." }).waitFor();
await shot("shows");

await page.getByRole("button", { name: "See seats" }).first().click();
await page.getByRole("button", { name: "Continue with email" }).click();
await page.getByRole("button", { name: "ORCH-A1" }).click();
await shot("seat_map");
await page.getByRole("button", { name: "Pay by card (test / dry-run)" }).click();
await page.getByRole("button", { name: "fan" }).click();
await page.getByAltText("Rotating gate code").waitFor();
await shot("fan_ticket");

await page.getByRole("button", { name: "artist" }).click();
const artistLogin = page.getByRole("button", { name: "Open artist desk" });
if (await artistLogin.count()) await artistLogin.click();
await page.getByRole("heading", { name: "Artist desk" }).waitFor();
await shot("artist_desk");

await page.getByRole("button", { name: "venue" }).click();
await shot("venue_desk");

const code = await page.goto("http://127.0.0.1:5173/#/fan").then(async () => {
  await page.getByLabel("Gate code").waitFor();
  return page.getByLabel("Gate code").inputValue();
});
await page.goto("http://127.0.0.1:5173/#/gate");
await page.getByRole("button", { name: "gate" }).click();
const clock = page.getByRole("button", { name: "Clock in" });
if (await clock.count()) await clock.click();
await page.locator("textarea").fill(code);
await page.getByRole("button", { name: "Check code" }).click();
await page.getByRole("status").waitFor();
await shot("gate_scan");

await browser.close();
console.log("screenshots written");
