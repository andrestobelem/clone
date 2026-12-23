import { chromium } from "playwright";

const website = "https://clone.andrestobelem.dev/";
const registry = "https://registry.npmjs.org/@andrestobelem%2fclone/latest";

export async function checkWebsite(page, latest, tag) {
  if (tag && tag !== "v" + latest) {
    throw new Error(`Release tag is ${tag}. npm latest is ${latest}.`);
  }
  page.setDefaultTimeout(10000);
  const response = await page.goto(website, { waitUntil: "domcontentloaded" });
  if (!response?.ok())
    throw new Error(`Website returned HTTP ${response?.status()}`);
  const command = "npx @andrestobelem/clone@" + latest;
  const differences = [];
  function check(label, actual, expected) {
    if (actual !== expected)
      differences.push(`${label} expected "${expected}", found "${actual}".`);
  }
  check(
    "Agent command",
    await page.locator(".agent-command").first().innerText(),
    command,
  );
  for (const mode of ["initial", "local", "global"]) {
    const expected = mode === "local" ? command + " --local" : command;
    if (mode !== "initial") await page.locator(`[data-mode="${mode}"]`).click();
    check(
      mode + " command",
      await page.locator("#command-value").innerText(),
      expected,
    );
    check(
      mode + " copy button",
      await page.locator(".command-wrap [data-copy]").getAttribute("data-copy"),
      expected,
    );
  }
  if (differences.length) throw new Error(differences.join("\n"));
}

async function main() {
  const response = await fetch(registry, {
    signal: AbortSignal.timeout(15000),
  });
  if (!response.ok) throw new Error(`npm returned HTTP ${response.status}`);
  const { version } = await response.json();
  if (!version) throw new Error("npm did not return a version.");
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    await checkWebsite(page, version, process.env.RELEASE_TAG);
    console.log(
      `Verified global, local and agent commands at ${website} against npm latest ${version}.`,
    );
  } finally {
    await browser.close();
  }
}

if (import.meta.main) {
  main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
