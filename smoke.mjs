import { chromium } from "playwright-core";
import assert from "node:assert/strict";

const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH || "/usr/bin/chromium",
});

try {
  for (const width of [390, 1440]) {
    const page = await browser.newPage({ viewport: { width, height: 860 } });
    await page.goto(process.env.BASE_URL || "http://localhost:5173");
    await page.getByText("Let AI find it.").waitFor();
    assert(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
    await page.getByRole("button", { name: /Switch to .* theme/ }).click();
    for (const type of ["lost", "found"]) {
      await page.getByText("I " + type + " something").click();
      await page.getByLabel(/Item name/).fill("Black backpack");
      await page.getByText("Save draft").click();
      await page.reload();
      assert.equal(
        await page.getByLabel(/Item name/).inputValue(),
        "Black backpack",
      );
      await page.getByText("Clear draft").click();
      await page.locator("a.logo").click();
    }
    await page.getByRole("link", { name: "Dashboard" }).first().click();
    await page.getByRole("heading", { name: "Overview" }).waitFor();
    await page.close();
    console.log(width, "passed");
  }
} finally {
  await browser.close();
}
