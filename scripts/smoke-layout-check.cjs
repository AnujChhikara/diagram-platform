const assert = require("node:assert/strict");
const { chromium } = require(process.env.DG_PLAYWRIGHT_MODULE || "playwright");
const { mkdirSync, readFileSync } = require("node:fs");
const { join } = require("node:path");
const { tmpdir } = require("node:os");

const base = process.env.DG_SMOKE_URL || "http://127.0.0.1:8787";
const target = new URL(base);
assert(target.protocol === "http:" && ["127.0.0.1", "localhost"].includes(target.hostname) && target.pathname === "/", "Use an isolated local server for this smoke test.");
const output = process.env.DG_SMOKE_OUTPUT || join(tmpdir(), "dg-layout-smoke");
mkdirSync(output, { recursive: true });

const clinic = readFileSync(join(__dirname, "../evals/quality-corpus/cases/usecase/dense-clinic-booking.dg"), "utf8");
const entry = "clinic.dg";

async function seed(context) {
  await context.addInitScript(({ source, name }) => {
    if (!localStorage.getItem("dg:workspace")) {
      localStorage.setItem("dg:workspace", JSON.stringify({ files: { [name]: source }, active: name }));
    }
  }, { source: clinic, name: entry });
}

async function openDialog(page) {
  await page.locator(".cm-editor").waitFor({ timeout: 15_000 });
  await page.locator(".export-button").click();
  await page.locator('[data-export="preset"]').click();
  const dialog = page.getByRole("dialog", { name: "Export for…" });
  await dialog.waitFor({ timeout: 10_000 });
  return dialog;
}

async function chooseGoogleDocs(page, dialog) {
  await dialog.getByRole("combobox", { name: "Destination", exact: true }).selectOption("google-docs");
  await dialog.getByText("Google Docs page width", { exact: true }).waitFor();
  await dialog.getByText(/Content area/).waitFor();
}

async function runCheck(page, dialog) {
  await dialog.getByRole("button", { name: "Check layout" }).click();
  await dialog.getByText("Current", { exact: true }).waitFor({ timeout: 20_000 });
}

async function metrics(dialog, layout) {
  return dialog.locator(`[data-layout="${layout}"] [data-metric]`).evaluateAll((nodes) =>
    Object.fromEntries(nodes.map((node) => [node.dataset.metric, node.textContent || ""])));
}

function cloudRoutes(context, { role, layoutOptimizer }) {
  return Promise.all([
    context.route("**/api/me", (route) => route.fulfill({
      json: {
        cloud: true,
        user: { id: "smoke-user", email: "smoke@example.com", name: "Smoke", avatarUrl: null },
        google: false,
        v1: true,
        layoutOptimizer,
      },
    })),
    context.route("**/api/teams", (route) => route.fulfill({ json: { teams: [] } })),
    context.route("**/api/diagrams?*", (route) => route.fulfill({
      json: { diagrams: [], sources: { [entry]: clinic }, role },
    })),
    context.route("**/api/export-preview", async (route) => {
      const response = await route.fetch();
      const json = await response.json();
      json.formatRuntimeCapability = { ...json.formatRuntimeCapability, runtime: "cloud" };
      await route.fulfill({ response, json });
    }),
  ]);
}

(async () => {
  const browser = await chromium.launch({ headless: true, executablePath: process.env.DG_CHROMIUM_PATH });
  const results = { passed: true };
  try {
    // 1. Manual check, honest metrics, explicit apply, re-render, and source agreement.
    {
      const context = await browser.newContext({ baseURL: base, viewport: { width: 1280, height: 900 } });
      await seed(context);
      const page = await context.newPage();
      const errors = [];
      const optimizeRequests = [];
      const previewRequests = [];
      const renderRequests = [];
      page.on("pageerror", (error) => errors.push(error.message));
      page.on("console", (message) => { if (message.type() === "error") errors.push(message.text()); });
      page.on("request", (request) => {
        if (request.url().endsWith("/api/optimize")) optimizeRequests.push(JSON.parse(request.postData() || "{}"));
        if (request.url().endsWith("/api/export-preview")) previewRequests.push(JSON.parse(request.postData() || "{}"));
        if (request.url().endsWith("/api/render")) renderRequests.push(JSON.parse(request.postData() || "{}"));
      });
      await page.goto("/editor");
      const dialog = await openDialog(page);
      await chooseGoogleDocs(page, dialog);
      assert.equal(await dialog.getByText("Layout check").count(), 1);
      assert.equal(await dialog.getByRole("button", { name: /Apply direction/ }).count(), 0);
      await runCheck(page, dialog);

      const current = await metrics(dialog, "current");
      const proposed = await metrics(dialog, "proposed");
      assert.equal(current.errors, "1");
      assert.equal(current.warnings, "1");
      assert.equal(proposed.errors, "0");
      assert.equal(proposed.warnings, "2");
      assert(parseFloat(proposed.smallest) > parseFloat(current.smallest), `${current.smallest} -> ${proposed.smallest}`);
      assert.match(await dialog.locator(".layout-check-verdict").innerText(), /Turning down improves/i);
      assert.match(await dialog.locator(".layout-recommendations").innerText(), /font-size/);
      assert.equal(optimizeRequests.length, 1);
      assert.equal(optimizeRequests[0].preset, "google-docs");
      assert.equal(optimizeRequests[0].entry, entry);
      assert.equal(optimizeRequests[0].files[entry], clinic);

      const sourceBefore = await page.evaluate((name) => JSON.parse(localStorage.getItem("dg:workspace")).files[name], entry);
      assert(!sourceBefore.includes("direction down"), "the check changed the source");
      const previewBefore = await page.locator(".preview-image").getAttribute("src");
      await dialog.locator(".layout-check").screenshot({ path: join(output, "layout-check-desktop.png") });

      await page.setViewportSize({ width: 390, height: 844 });
      assert(await dialog.evaluate((element) => element.scrollWidth <= element.clientWidth), "dialog overflows at 390px");
      await dialog.locator(".layout-check").screenshot({ path: join(output, "layout-check-mobile.png") });
      await page.setViewportSize({ width: 1280, height: 900 });

      const rendersBefore = renderRequests.length;
      await dialog.getByRole("button", { name: "Apply direction down" }).click();
      await dialog.waitFor({ state: "hidden", timeout: 10_000 });
      await page.waitForFunction((name) => JSON.parse(localStorage.getItem("dg:workspace")).files[name].includes("direction down"), entry);
      const sourceAfter = await page.evaluate((name) => JSON.parse(localStorage.getItem("dg:workspace")).files[name], entry);
      assert(sourceAfter.includes('boundary booking "Appointment booking"'));
      assert(sourceAfter.includes('person patient "Patient"'));
      assert(sourceAfter.includes('book --> login "include"'));
      await page.waitForFunction((before) => document.querySelector(".preview-image")?.getAttribute("src") !== before, previewBefore, { timeout: 15_000 });
      assert(renderRequests.slice(rendersBefore).some((body) => body.files?.[entry]?.includes("direction down")), "no re-render with the applied direction");
      await page.screenshot({ path: join(output, "layout-applied.png"), fullPage: false });

      await page.locator(".export-button").click();
      await page.locator('[data-export="preset"]').click();
      const reopened = page.getByRole("dialog", { name: "Export for…" });
      await reopened.waitFor();
      await chooseGoogleDocs(page, reopened);
      const latest = previewRequests.at(-1);
      assert(latest && latest.files[entry].includes("direction down"), "the reopened export did not use the applied source");
      assert.equal(await reopened.getByRole("button", { name: /Apply direction/ }).count(), 0);
      await page.keyboard.press("Escape");
      await reopened.waitFor({ state: "hidden" });
      assert.equal(errors.length, 0, errors.join("\n"));
      results.manualApply = { current, proposed, preset: optimizeRequests[0].preset };
      await context.close();
    }

    // 2. Closing during a delayed response cannot leave a stale proposal to apply.
    {
      const context = await browser.newContext({ baseURL: base, viewport: { width: 1280, height: 900 } });
      await seed(context);
      let release;
      const gate = new Promise((resolve) => { release = resolve; });
      await context.route("**/api/optimize", async (route) => {
        await gate;
        await route.continue();
      });
      const page = await context.newPage();
      await page.goto("/editor");
      const dialog = await openDialog(page);
      await chooseGoogleDocs(page, dialog);
      await dialog.getByRole("button", { name: "Check layout" }).click();
      await dialog.getByText("Checking…", { exact: true }).waitFor();
      await dialog.getByRole("button", { name: "Close export dialog" }).click();
      await dialog.waitFor({ state: "hidden" });
      release();
      await page.waitForTimeout(500);
      await page.locator(".export-button").click();
      await page.locator('[data-export="preset"]').click();
      const reopened = page.getByRole("dialog", { name: "Export for…" });
      await reopened.waitFor();
      assert.equal(await reopened.getByText("Current", { exact: true }).count(), 0);
      assert.equal(await reopened.getByRole("button", { name: /Apply direction/ }).count(), 0);
      await page.keyboard.press("Escape");
      await context.close();
      results.delayedClose = true;
    }

    // 3. A checked default placement cannot apply to a custom preview box.
    {
      const context = await browser.newContext({ baseURL: base, viewport: { width: 1280, height: 900 } });
      await seed(context);
      await context.route("**/api/export-preview", async (route) => {
        const response = await route.fetch();
        const json = await response.json();
        if (json.placement) json.placement.contentWidth = 600;
        await route.fulfill({ response, json });
      });
      const page = await context.newPage();
      await page.goto("/editor");
      const dialog = await openDialog(page);
      await chooseGoogleDocs(page, dialog);
      await runCheck(page, dialog);
      await dialog.getByText(/different content box/).waitFor();
      assert.equal(await dialog.getByRole("button", { name: /Apply direction/ }).count(), 0);
      await dialog.locator(".layout-check").screenshot({ path: join(output, "layout-placement-mismatch.png") });
      await page.keyboard.press("Escape");
      await context.close();
      results.customBoxGuard = true;
    }

    // 4. Capability off hides the action; a viewer can check but cannot apply.
    {
      const context = await browser.newContext({ baseURL: base, viewport: { width: 1280, height: 900 } });
      await seed(context);
      await cloudRoutes(context, { role: "owner", layoutOptimizer: false });
      const page = await context.newPage();
      await page.goto("/editor");
      const dialog = await openDialog(page);
      assert.equal(await dialog.getByText("Layout check").count(), 0);
      assert.equal(await dialog.getByRole("button", { name: "Check layout" }).count(), 0);
      await page.screenshot({ path: join(output, "layout-feature-off.png") });
      await page.keyboard.press("Escape");
      await context.close();
      results.featureOff = true;
    }
    {
      const context = await browser.newContext({ baseURL: base, viewport: { width: 1280, height: 900 } });
      await seed(context);
      await cloudRoutes(context, { role: "viewer", layoutOptimizer: true });
      const page = await context.newPage();
      await page.goto("/editor");
      const dialog = await openDialog(page);
      await chooseGoogleDocs(page, dialog);
      await runCheck(page, dialog);
      await dialog.getByText(/cannot apply a source change/).waitFor();
      assert.equal(await dialog.getByRole("button", { name: /Apply direction/ }).count(), 0);
      await dialog.locator(".layout-check").screenshot({ path: join(output, "layout-readonly.png") });
      await page.keyboard.press("Escape");
      await context.close();
      results.readOnly = true;
    }

    console.log(JSON.stringify({ ...results, screenshots: output, passed: true }));
  } finally {
    await browser.close();
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
