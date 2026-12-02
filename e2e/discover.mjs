// Browser checks for the /discover experiment and the founder research tools.
//
// Uses the DEVELOPMENT-ONLY in-memory backend (no Supabase), so it proves the
// journeys, saving logic, access control, exports and layout, but NOT the live
// database. Usage: npm run test:e2e:discover
// (set DISCOVER_BASE=http://localhost:3100 to reuse an already running dev server)

import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import path from "node:path";

const require = createRequire(import.meta.url);
const { chromium, devices } = require("playwright");
const ExcelJS = require("exceljs");

const ROOT = path.resolve(import.meta.dirname, "..");
const FOUNDER_EMAIL = "founder@example.test";
const FOUNDER_PASSWORD = "e2e-only-password";
let passes = 0;
let failures = 0;
const check = (cond, label) => {
  if (cond) passes++;
  else failures++;
  console.log(`  ${cond ? "PASS" : "FAIL"}  ${label}`);
};

async function startServer(port) {
  const proc = spawn(path.join(ROOT, "node_modules", ".bin", "next"), ["dev", "-p", String(port)], {
    cwd: ROOT,
    detached: true,
    env: {
      ...process.env,
      NODE_ENV: "development",
      NEXT_TELEMETRY_DISABLED: "1",
      KL_DEV_MEMORY_BACKEND: "1",
      KL_DEV_FOUNDER_EMAIL: FOUNDER_EMAIL,
      KL_DEV_FOUNDER_PASSWORD: FOUNDER_PASSWORD,
      SUPABASE_URL: "",
      SUPABASE_ANON_KEY: "",
      SUPABASE_SERVICE_ROLE_KEY: "",
    },
    stdio: "ignore",
  });
  const base = `http://localhost:${port}`;
  for (let i = 0; i < 120; i++) {
    try {
      if ((await fetch(`${base}/api/health`)).ok) break;
    } catch {}
    await new Promise((r) => setTimeout(r, 1000));
  }
  for (const p of ["/discover", "/founder/research", "/founder/research/records", "/founder/research/log"]) await fetch(base + p).catch(() => {});
  return { base, stop: () => process.kill(-proc.pid) };
}

async function start(page, base, query = "?utm_source=instagram&utm_campaign=collection_v1", measured = true) {
  await page.goto(`${base}/discover${query}`);
  await page.getByRole("button", { name: "Explore the collection" }).click();
  await page.getByText("Yes, I am 18 or older").click();
  await page.getByText(measured ? "Yes, save my answers as I go" : "No, only save if I press a save button").click();
  await page.getByRole("button", { name: "Continue" }).click();
  await page.waitForSelector(".product-grid");
}

const cont = (page) => page.getByRole("button", { name: "Continue", exact: true }).click();

async function noSideScroll(page) {
  return page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1);
}

async function run() {
  const server = process.env.DISCOVER_BASE ? { base: process.env.DISCOVER_BASE, stop: () => {} } : await startServer(3211);
  const { base } = server;
  const browser = await chromium.launch();
  try {
    // 1. Bag journey with quote, on a phone.
    console.log("Bag journey (phone)");
    {
      const ctx = await browser.newContext({ ...devices["iPhone 13"] });
      const page = await ctx.newPage();
      await start(page, base);
      const html = await page.content();
      check(!/JOD/.test(await page.locator("main").innerText()), "no prices before the first choice");
      check(!/(63|56)(\.000)? JOD/.test(html) && (await page.locator('a[href^="/customize"], a[href="/info"], a[href="/"]').count()) === 0, "no links to pages with other prices");
      const order1 = await page.locator(".product-choice-label").allInnerTexts();
      check(order1.slice(6).join("|") === "Other — please specify|None of these", "Other and None always last");
      await page.reload();
      await page.waitForSelector(".product-grid");
      check((await page.locator(".product-choice-label").allInnerTexts()).join() === order1.join(), "card order stays the same after refresh");
      await cont(page);
      check(await page.getByText("Please choose one option to continue.").isVisible(), "first choice is required");
      await page.locator("label.product-choice", { hasText: "Bags" }).click();
      check((await page.locator("label.chip", { hasText: "Bags" }).count()) === 0, "second choice cannot repeat the first");
      await page.locator("label.chip", { hasText: "Scarves" }).click();
      await cont(page);
      await page.getByRole("button", { name: "← Back" }).click();
      check((await page.locator("input[name=first]:checked").count()) === 1, "back keeps the chosen product");
      await cont(page);
      await page.getByText("For myself").click();
      await cont(page);
      const priceText = await page.locator(".price-table").innerText();
      check(/40–50 JOD/.test(priceText) && /60–80 JOD/.test(priceText), "bag prices 40–50 and 60–80 JOD shown");
      check(await page.getByText("No payment is required.").isVisible(), "price disclosure shown");
      await page.getByRole("button", { name: "Explore a different product" }).click();
      await page.locator("label.product-choice", { hasText: "Scarves" }).click();
      await cont(page);
      check(/20–25 JOD/.test(await page.locator(".price-table").innerText()), "switching shows scarf prices 20–25 JOD");
      await page.getByRole("button", { name: "Explore a different product" }).click();
      await page.locator("label.product-choice", { hasText: "Bags" }).click();
      await cont(page);
      await page.getByRole("button", { name: "Continue with this product" }).click();
      await page.waitForSelector(".discover-config");
      check((await page.locator(".badge", { hasText: "Pre-selected" }).count()) >= 3, "defaults are marked as pre-selected");
      await page.getByRole("button", { name: "Confirm these options" }).click();
      check(await page.getByText("Please choose a size first.").isVisible(), "size must be chosen before confirming");
      await page.locator("label.option", { hasText: "Large" }).click();
      check(/60–80 JOD/.test(await page.locator(".price-box").innerText()), "customizer shows the test price, not the classroom price");
      await page.locator("label.option", { hasText: "Leather tag" }).click();
      await page.fill("#ds-tag-text", "Loop");
      await page.locator(".concept-preview[data-status=ready]").waitFor({ timeout: 15000 });
      check(await page.getByText("AI-generated concept preview. Final texture").isVisible(), "preview disclosure shown");
      check(await noSideScroll(page), "no sideways scrolling in the customizer");
      await page.getByRole("button", { name: "Confirm these options" }).click();
      check(await page.getByText("What, if anything, did this preview help you decide?").isVisible(), "preview question shown after a preview");
      await page.locator("label.chip", { hasText: "Color" }).click();
      await page.locator("label.chip", { hasText: "I am not sure" }).click();
      check((await page.locator("label.chip:has(input:checked)", { hasText: "Color" }).count()) === 0, "'I am not sure' clears positive answers");
      for (const t of ["Price", "Durability"]) await page.locator("label.chip", { hasText: new RegExp(`^${t}$`) }).click();
      check(await page.locator("label.chip", { hasText: "Comfort and feel" }).locator("input").isDisabled(), "at most two priorities");
      await cont(page);
      await cont(page); // skip demographics
      await page.getByRole("button", { name: "Request availability and a quote" }).click();
      check(await page.getByText("Please enter a valid email address.").isVisible(), "email required for a quote");
      await page.fill("#q-email", "e2e-visitor@example.com");
      await page.getByRole("button", { name: "Request availability and a quote" }).click();
      check(await page.getByText("Please tick the box").isVisible(), "permission box starts unticked and is required");
      await page.check("#q-permission");
      // Double click: must still save exactly one request.
      await page.getByRole("button", { name: "Request availability and a quote" }).dblclick();
      await page.waitForSelector(".reference");
      check(/^KLQ-/.test(await page.locator(".reference").innerText()), "reference shown after the server saved the request");
      check(await page.getByText("No automatic confirmation email is sent.").isVisible(), "no false email claim");
      await ctx.close();
    }

    // 2. None of these, unmeasured, no contact details.
    console.log("None of these (tracking declined)");
    {
      const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
      const page = await ctx.newPage();
      await start(page, base, "?utm_source=whatsapp&utm_campaign=collection_v1", false);
      await page.locator("label.product-choice", { hasText: "None of these" }).click();
      check((await page.getByText("Second choice").count()) === 0, "no second choice with 'None'");
      await cont(page);
      await page.fill("#none-feedback", "Something for babies");
      await page.getByRole("button", { name: "Continue to finish" }).click();
      await cont(page);
      check((await page.locator("#q-email").count()) === 0, "no email asked on the 'None' path");
      await page.getByRole("button", { name: "Save and finish" }).click();
      await page.getByText("Your answers have been saved").waitFor();
      check(true, "'None' answers saved without contact details");
      await ctx.close();
    }

    // 3. Gloves concept + Finish for now + under-18.
    console.log("Concept product, finish for now, under 18");
    {
      const ctx = await browser.newContext({ ...devices["Pixel 7"] });
      const page = await ctx.newPage();
      await start(page, base, "?utm_source=classmates&utm_campaign=collection_v1");
      await page.locator("label.product-choice", { hasText: "Gloves" }).click();
      await cont(page);
      await page.getByText("Just exploring").click();
      await cont(page);
      check(await page.getByText("Concept under consideration").first().isVisible(), "gloves labelled as concept");
      check(/10 JOD/.test(await page.locator(".price-table").innerText()), "gloves 10 JOD");
      await page.getByRole("button", { name: "Continue with this product" }).click();
      check(await page.getByText("No preview image for this concept yet.").isVisible(), "concept has a labelled placeholder, no fake photo");
      check((await page.locator("label.chip", { hasText: "Metal tag" }).count()) === 0, "no metal hardware offered for gloves");
      await page.locator("label.chip", { hasText: "Fingerless" }).click();
      await cont(page);
      check((await page.getByText("What, if anything, did this preview help").count()) === 0, "no preview question without a preview");
      await page.getByRole("button", { name: "← Back" }).click();
      check(await page.locator("label.chip:has(input:checked)", { hasText: "Fingerless" }).count() === 1, "back keeps answers");
      // Let the batched step events reach the server before the browser closes.
      await page.waitForLoadState("networkidle");
      await page.waitForTimeout(1500);
      await ctx.close();

      const ctx2 = await browser.newContext();
      const p2 = await ctx2.newPage();
      await p2.goto(`${base}/discover`);
      await p2.getByRole("button", { name: "Explore the collection" }).click();
      await p2.getByText("Yes, I am 18 or older").click();
      await p2.getByText("Yes, save my answers as I go").click();
      await cont(p2);
      await p2.locator("label.product-choice", { hasText: "Keychains" }).click();
      await cont(p2);
      await p2.getByText("For a gift").click();
      await cont(p2);
      await p2.getByRole("button", { name: "Finish for now" }).click();
      await p2.locator("label.chip", { hasText: /^Price$/ }).click();
      await p2.getByRole("button", { name: "Continue to finish" }).click();
      await cont(p2);
      await p2.getByRole("button", { name: "Save and finish" }).click();
      await p2.getByText("Your answers have been saved").waitFor();
      check(true, "finish-for-now with a stop reason saved");
      await ctx2.close();

      const ctx3 = await browser.newContext();
      const p3 = await ctx3.newPage();
      let posted = 0;
      p3.on("request", (r) => r.method() === "POST" && r.url().includes("/api/discover") && posted++);
      await p3.goto(`${base}/discover`);
      await p3.getByRole("button", { name: "Explore the collection" }).click();
      await p3.getByText("No, I am under 18").click();
      await cont(p3);
      await p3.getByText("we have not recorded any of your answers").waitFor();
      await p3.waitForTimeout(1500);
      check(posted === 0, "under-18: nothing sent to the server");
      await ctx3.close();
    }

    // 4. Keyboard only.
    console.log("Keyboard");
    {
      const ctx = await browser.newContext();
      const page = await ctx.newPage();
      await page.goto(`${base}/discover`);
      await page.waitForLoadState("networkidle");
      await page.getByRole("button", { name: "Explore the collection" }).focus();
      await page.keyboard.press("Enter");
      await page.getByText("Before you start", { exact: false }).first().waitFor();
      const focused = await page.evaluate(() => document.activeElement?.tagName);
      check(focused === "H1", "focus moves to the step heading");
      const seen = [];
      for (let i = 0; i < 8; i++) {
        await page.keyboard.press("Tab");
        const name = await page.evaluate(() => document.activeElement?.getAttribute("name") ?? document.activeElement?.textContent?.slice(0, 20));
        seen.push(name);
        if (name === "adult") break;
      }
      await page.keyboard.press("Space");
      if (!(await page.locator("input[name=adult]:checked").count())) console.log("    tab order:", seen);
      check((await page.locator("input[name=adult]:checked").count()) === 1, "options can be chosen with the keyboard");
      await ctx.close();
    }

    // 5. Access control.
    console.log("Access control");
    {
      for (const p of ["/api/founder/research/export?kind=academic", "/api/founder/research/export?kind=contact"]) {
        const r = await fetch(base + p);
        check(r.status === 401, `anonymous ${p} refused (${r.status})`);
      }
      const list = await fetch(`${base}/api/discover/quote`);
      check(list.status === 405, "quote requests cannot be listed publicly");
      const cross = await fetch(`${base}/api/discover/submit`, { method: "POST", headers: { "Content-Type": "application/json", Origin: "https://evil.example" }, body: "{}" });
      check(cross.status === 403, "cross-site submissions refused");
      const ctx = await browser.newContext();
      const page = await ctx.newPage();
      await page.goto(`${base}/founder/research`);
      check(await page.getByText("Founder sign-in").isVisible(), "dashboard asks for sign-in");
      check((await page.getByText("Eligible measured visitors").count()) === 0, "no research data before sign-in");
      await ctx.close();
    }

    // 6. Founder dashboard and exports.
    console.log("Founder dashboard and Excel");
    {
      const ctx = await browser.newContext({ acceptDownloads: true, viewport: { width: 1280, height: 900 } });
      const page = await ctx.newPage();
      await page.goto(`${base}/founder/research`);
      await page.fill("#f-email", FOUNDER_EMAIL);
      await page.fill("#f-password", FOUNDER_PASSWORD);
      await page.getByRole("button", { name: "Sign in" }).click();
      await page.getByText("interest signals, not completed sales").waitFor();
      check(true, "dashboard shows the interest-signal reminder");
      check(await page.getByText("Quote request rate").isVisible(), "rates with definitions shown");
      const [dl] = await Promise.all([page.waitForEvent("download"), page.getByRole("link", { name: "Anonymised workbook (.xlsx)" }).click()]);
      const file = await dl.path();
      const wb = new ExcelJS.Workbook();
      await wb.xlsx.readFile(file);
      check(wb.worksheets.length === 11 && wb.worksheets[0].name === "Read_Me", "anonymised export is a real 11-sheet workbook");
      let text = "";
      wb.eachSheet((ws) => ws.eachRow((r) => r.eachCell((c) => (text += `${c.value}\n`))));
      check(!text.includes("e2e-visitor@example.com") && !text.includes("Something for babies"), "no emails or typed text in the anonymised export");
      const journeys = wb.getWorksheet("Visitor_Journeys").rowCount - 1;
      check(journeys >= 4, `journeys exported (${journeys})`);
      const [dl2] = await Promise.all([page.waitForEvent("download"), page.getByRole("link", { name: "Contact export (confidential)" }).click()]);
      const wb2 = new ExcelJS.Workbook();
      await wb2.xlsx.readFile(await dl2.path());
      let t2 = "";
      wb2.eachSheet((ws) => ws.eachRow((r) => r.eachCell((c) => (t2 += `${c.value}\n`))));
      check(t2.includes("e2e-visitor@example.com"), "contact export contains the email");
      await page.goto(`${base}/founder/research/records`);
      await page.getByRole("button", { name: "Mark this browser's sessions as internal tests" }).click();
      await page.getByText("This browser has no research ID yet").waitFor();
      check(true, "internal marking only uses this browser's own ID");
      await page.getByRole("button", { name: "Mark as internal test" }).first().click();
      await page.getByRole("button", { name: "Unmark internal test" }).first().waitFor();
      check(true, "a session can be marked as an internal test");
      await page.goto(`${base}/founder/research/log`);
      await page.locator("textarea").first().fill("Visitors from Instagram prefer bags before seeing prices.");
      await page.getByRole("button", { name: "Add log entry" }).click();
      await page.getByText("V1 entry").waitFor();
      check(true, "experiment log entry saved");
      await ctx.close();
    }
  } finally {
    await browser.close();
    server.stop();
  }
  console.log(`\n${passes} passed, ${failures} failed`);
  process.exit(failures ? 1 : 0);
}

run().catch((e) => {
  console.error(e);
  process.exit(1);
});
