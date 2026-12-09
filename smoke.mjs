import { chromium } from "playwright-core";
import assert from "node:assert/strict";
const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH || "/usr/bin/chromium",
});
try {
  for (const width of [390, 1440]) {
    const p = await browser.newPage({ viewport: { width, height: 860 } });
    await p.goto(process.env.BASE_URL || "http://localhost:5173");
    await p.getByText("Let AI find it.").waitFor();
    assert(
      await p.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
    await p.getByLabel("Toggle theme").click();
    for (const type of ["lost", "found"]) {
      await p.getByText("I " + type + " something").click();
      await p.getByLabel("Item name").fill("Black backpack");
      await p.getByText("Save draft").click();
      await p.reload();
      assert.equal(
        await p.getByLabel("Item name").inputValue(),
        "Black backpack",
      );
      await p.getByText("Clear draft").click();
      await p.locator("a.logo").click();
    }
    await p.getByRole("link", { name: "Dashboard" }).click();
    await p.getByRole("heading", { name: "Overview" }).waitFor();
    await p.close();
    console.log(width, "passed");
  }
} finally {
  await browser.close();
}
