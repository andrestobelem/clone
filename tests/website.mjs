import assert from "node:assert/strict";
import { test } from "node:test";
import { chromium } from "playwright";
import { checkWebsite } from "../scripts/check-website.mjs";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const root = process.env.STAGED_WEBSITE || ".";
const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));

test("Check the release tag and website commands without public services", async (t) => {
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    await page.route("**/*", (route) => {
      const path = new URL(route.request().url()).pathname;
      if (path === "/")
        return route.fulfill({
          path: join(root, "website/index.html"),
          contentType: "text/html",
        });
      if (path === "/script.js")
        return route.fulfill({
          path: join(root, "website/script.js"),
          contentType: "application/javascript",
        });
      return route.abort();
    });
    await t.test("The website matches the package", () =>
      checkWebsite(page, pkg.version, "v" + pkg.version),
    );
    await t.test(
      "A pending npm version cannot pass with a stale website",
      async () => {
        await assert.rejects(
          checkWebsite(page, pkg.version, "v99.0.0"),
          /npm latest/,
        );
      },
    );
    await t.test(
      "A stale install command identifies the affected mode",
      async () => {
        await assert.rejects(
          checkWebsite(page, "99.0.0"),
          /global command expected/,
        );
      },
    );
    await t.test(
      "A stale copy button fails even when the visible command is correct",
      async () => {
        await page.addInitScript(() => {
          document.addEventListener("click", (event) => {
            if (event.target.closest('[data-mode="local"]')) {
              document.querySelector(".command-wrap [data-copy]").dataset.copy =
                "old";
            }
          });
        });
        await assert.rejects(
          checkWebsite(page, pkg.version),
          /local copy button expected.*old/,
        );
      },
    );
  } finally {
    await browser.close();
  }
});
