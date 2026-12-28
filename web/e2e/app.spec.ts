import { expect, test } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";

const outputDir = process.env.SG_TAX_SCREENSHOTS ?? "test-results";

test("shows the default result and updates after editing salary", async ({ page }) => {
  const pageErrors: string[] = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));
  // A Content-Security-Policy violation is logged as a console error.
  page.on("console", (message) => message.type() === "error" && pageErrors.push(message.text()));
  await page.goto("/");

  await expect(page.getByRole("heading", { name: "Know your tax. Plan your next move." })).toBeVisible();
  await expect(page.locator(".tax-amount")).toHaveText("$3,168");
  await expect(page.locator(".combined-plan .saving strong")).toHaveText("$1,631");
  await expect(page.getByText("Your figures stay in this browser")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

  await page.setViewportSize({ width: 1280, height: 1000 });
  await page.screenshot({ path: `${outputDir}/desktop.png`, fullPage: false });
  await page.setViewportSize({ width: 1280, height: 720 });

  const salary = page.getByRole("spinbutton", { name: /Monthly salary/ });
  await salary.fill("8000");
  await page.getByLabel("Annual bonus").fill("16000");
  await expect(page.locator(".tax-amount")).not.toHaveText("$3,168");
  expect(pageErrors).toEqual([]);
});

test("downloads a standalone report and reusable inputs", async ({ page }) => {
  await page.goto("/");
  const reportDownload = page.waitForEvent("download");
  await page.getByRole("button", { name: "Download report" }).first().click();
  const report = await reportDownload;
  expect(report.suggestedFilename()).toBe("sg-tax-plan-ya2027.html");
  const reportPath = resolve(outputDir, "sg-tax-plan-ya2027.html");
  await report.saveAs(reportPath);
  const html = await readFile(reportPath, "utf-8");
  expect(html).toContain("Estimated tax payable");
  expect(html).toContain("$3,168");
  expect(html).toContain("Inputs used");
  expect(html).toContain("Year-end plan");
  expect(html).not.toContain("<script");
  expect(html).toContain("Content-Security-Policy");
  expect(html).toContain("Non-residents are not supported");

  const reportPage = await page.context().newPage();
  await reportPage.goto(`file://${reportPath}`);
  await expect(reportPage.getByRole("heading", { name: "Singapore tax plan YA 2027" })).toBeVisible();
  await reportPage.screenshot({ path: `${outputDir}/report.png`, fullPage: false });
  await reportPage.close();

  const inputDownload = page.waitForEvent("download");
  await page.getByRole("button", { name: "Save inputs" }).first().click();
  const inputs = await inputDownload;
  const inputsPath = await inputs.path();
  const data = JSON.parse(await readFile(inputsPath, "utf-8"));
  expect(data.type).toBe("sg-tax-planner-inputs");
  expect(data.profile.monthlySalary).toBe(7000);

  await page.locator('input[type="file"]').setInputFiles(inputsPath);
  await expect(page.getByRole("spinbutton", { name: /Monthly salary/ })).toHaveValue("7000");
});

test("shows an error instead of an estimate for unsupported inputs", async ({ page }) => {
  await page.goto("/");
  await page.getByLabel("Year of Assessment").selectOption("2026");
  await page.getByRole("spinbutton", { name: "Age in income year" }).fill("58");
  await expect(page.getByRole("alert")).toContainText("Enter the employee CPF contribution manually");
  await expect(page.locator(".tax-amount")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Download report" }).first()).toBeDisabled();

  await page.getByText("Advanced CPF settings").click();
  await page.getByLabel(/Employee CPF/).first().selectOption("manual");
  await page.getByRole("spinbutton", { name: "Employee CPF for the year" }).fill("12000");
  await expect(page.locator(".error-banner")).toHaveCount(0);
  await expect(page.locator(".tax-amount")).toBeVisible();
});

test("shows the CPF rules for foreigners", async ({ page }) => {
  await page.goto("/");
  await page.getByLabel(/Residency and CPF status/).selectOption("foreigner");
  await expect(page.getByText("Foreigners cannot contribute to their own CPF account")).toBeVisible();
  await expect(page.getByLabel("Own CPF cash top-up")).toHaveCount(0);
  await expect(page.getByText("Foreigner cap: $35,700 a year.")).toBeVisible();
  await expect(page.getByText("Advanced CPF settings")).toHaveCount(0);
  await expect(page.locator(".tax-amount")).toBeVisible();
});

test("says who the estimate is for and what it leaves out", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByText("Non-residents are not supported.").first()).toBeVisible();
  await expect(page.getByRole("option", { name: "Foreigner, tax resident (183+ days in Singapore)" })).toBeAttached();

  await page.getByText("Provisional tax rules").click();
  const notIncluded = page.locator(".rule-warnings", { hasText: "Not included" });
  await expect(notIncluded).toContainText("Working Mother's Child Relief");
  await expect(notIncluded).toContainText("Parenthood Tax Rebate");
  await expect(notIncluded.getByRole("link", { name: "Full list of limitations" })).toHaveAttribute(
    "href",
    /docs\/LIMITATIONS\.md$/,
  );
});

test("reports a rejected saved case as an alert", async ({ page }) => {
  await page.goto("/");
  await page.locator('input[type="file"]').setInputFiles({
    name: "bad.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify({ type: "sg-tax-planner-inputs", version: 1, profile: { residency: "alien" } })),
  });
  await expect(page.getByRole("alert")).toContainText("invalid residency");
});

test("works on a narrow screen", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto("/");
  await expect(page.locator(".tax-amount")).toHaveText("$3,168");
  const salary = page.getByRole("spinbutton", { name: /Monthly salary/ });
  await salary.scrollIntoViewIfNeeded();
  await page.getByRole("button", { name: "See my results" }).click();
  await expect(page.locator(".tax-amount")).toBeInViewport();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await page.screenshot({ path: `${outputDir}/mobile.png`, fullPage: false });
});
