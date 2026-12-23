import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { chromium } from "playwright";

async function serve(directory) {
  const socket = createServer();
  socket.listen(0, "127.0.0.1");
  await once(socket, "listening");
  const { port } = socket.address();
  await new Promise((resolve) => socket.close(resolve));
  const child = spawn(
    process.execPath,
    ["bin/clone.js", "--data-dir", directory, "serve", "--port", String(port)],
    {
      env: { ...process.env, CLONE_HOST: "127.0.0.1" },
      stdio: ["ignore", "pipe", "inherit"],
    },
  );
  const exited = once(child, "exit");
  const stop = async () => {
    child.kill();
    await exited;
  };
  try {
    await Promise.race([
      once(child.stdout, "data", { signal: AbortSignal.timeout(15000) }),
      exited.then(() => {
        throw new Error("Clone failed to start");
      }),
    ]);
    return { stop, url: `http://127.0.0.1:${port}` };
  } catch (error) {
    await stop();
    throw error;
  }
}

test("Agent workflows in Chromium", async (t) => {
  const directory = mkdtempSync(join(tmpdir(), "clone-browser-"));
  const env = { ...process.env };
  delete env.CLONE_ACTOR_ID;
  function cli(...args) {
    return JSON.parse(
      execFileSync(
        process.execPath,
        ["bin/clone.js", "--data-dir", directory, ...args, "--json"],
        { env, encoding: "utf8" },
      ),
    );
  }
  let browser, server;
  try {
    cli("init", "--demo");
    const agent = (key) =>
      cli("agents", "create", "--actor", "1", "--key", key, "--name", key)
        .agent;
    const a = agent("builder"),
      b = agent("reviewer");
    for (const [actor, result, reference] of [
      [a, "fail", "build failed"],
      [a, "pass", "build passed"],
      [b, "fail", "review failed"],
    ]) {
      cli(
        "issues",
        "evidence",
        "PRO-93",
        "--actor",
        String(actor.id),
        "--kind",
        "test",
        "--reference",
        reference,
        "--result",
        result,
      );
    }
    server = await serve(directory);
    browser = await chromium.launch();
    const page = await browser.newPage();
    page.setDefaultTimeout(8000);
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    const button = (name) => page.getByRole("button", { name });
    const open = async () => {
      await page.goto(server.url);
      await button(/^PRO-93 /).click();
    };
    await t.test(
      "Save evidence and verify the stored actor and result",
      async () => {
        await open();
        await button("Add evidence").click();
        const dialog = page.getByRole("dialog");
        await dialog.getByLabel("Evidence type").selectOption("test");
        await dialog.getByLabel("Result").selectOption("fail");
        await dialog.getByLabel("Reference").fill("human check");
        await dialog.getByLabel("Summary").fill("Example failure");
        await dialog.getByRole("button", { name: "Save evidence" }).click();
        await page.getByText("human check", { exact: true }).waitFor();
        const stored = cli("issues", "show", "PRO-93").evidence.filter(
          (e) => e.reference === "human check",
        );
        assert.equal(stored.length, 1);
        assert.deepEqual(
          [stored[0].actor_id, stored[0].result, stored[0].summary],
          [1, "fail", "Example failure"],
        );
      },
    );
    await t.test(
      "Open a dependent issue and return through its blocker",
      async () => {
        await open();
        await page.getByRole("heading", { name: "Blocks (1)" }).waitFor();
        await button(/^PRO-241 ·/).click();
        await page.getByRole("heading", { name: "Blocked by (1)" }).waitFor();
        await button(/^PRO-93 ·/).click();
        await page.getByRole("heading", { name: "Blocks (1)" }).waitFor();
      },
    );
    await t.test("Require a verified criterion before completion", async () => {
      await open();
      const read = () => cli("issues", "show", "PRO-93");
      const status = page.locator('select[name="status"]');
      const before = await status.inputValue();
      await button("Add criteria").click();
      await page.locator('[name="criteria"]').fill("Build passes <main>");
      await page
        .locator('select[name="reviewMode"]')
        .selectOption("independent");
      await button("Save criteria").click();
      await page.getByText(/0 of 1 verified/).waitFor();
      await status.selectOption("Done");
      await page
        .getByRole("alert")
        .getByText(/Build passes <main>/)
        .waitFor();
      await button("Back to work").click();
      assert.equal(await status.inputValue(), before);
      assert.equal(read().status, before);
      await button("Pending reviews").click();
      await page.reload();
      await page.getByText("Build passes <main>", { exact: true }).waitFor();
      await page.locator("article summary").click();
      await page.getByText("build passed", { exact: true }).waitFor();
      await button(/^PRO-93 ·/).click();
      await button(/^Verify$/).click();
      const evidence = page.locator('select[name="evidenceId"]');
      const choose = (result) =>
        evidence.selectOption(
          String(read().evidence.find((e) => e.result === result).id),
        );
      await choose("fail");
      await button("Confirm verification").click();
      await page.getByText("Provide successful evidence").waitFor();
      await choose("pass");
      await button("Confirm verification").click();
      await page.getByText(/1 of 1 verified/).waitFor();
      await button("← Pending reviews").click();
      await page.getByText("No pending reviews across teams.").waitFor();
      await page.getByRole("button", { name: "Issues", exact: true }).click();
      await button(/^PRO-93 /).click();
      const reviewed = read();
      assert.equal(reviewed.reviewMode, "independent");
      assert.equal(
        reviewed.criteria[0].verification.evidenceId,
        reviewed.evidence.find((e) => e.result === "pass").id,
      );
      await button("Request changes").click();
      const reason = "Explain <offline> coverage";
      await page.getByLabel("Reason").fill("   ");
      await button("Send request").click();
      await page
        .getByText("Enter a reason for the correction request")
        .waitFor();
      await page.getByLabel("Reason").fill(reason);
      await button("Send request").click();
      await page.getByText(/0 of 1 verified/).waitFor();
      assert.equal(read().criteria[0].corrections[0].reason, reason);
      await status.selectOption("Done");
      await page
        .getByRole("alert")
        .getByText(/Explain <offline>/)
        .waitFor();
      await button("Back to work").click();
      await button("Pending reviews").click();
      await page
        .locator("article")
        .getByText(/Explain <offline>/)
        .waitFor();
      await button(/^PRO-93 ·/).click();
      await button(/^Verify$/).click();
      await choose("pass");
      await button("Confirm verification").click();
      await page.getByText(/1 of 1 verified/).waitFor();
      await page.getByText("Correction history (1)").click();
      await page
        .locator(".correction-history p")
        .getByText(/build passed/)
        .waitFor();
      assert.deepEqual(
        read().criteria[0].corrections[0].verification,
        reviewed.criteria[0].verification,
      );
      await status.selectOption("Done");
      await page.getByText(/Reopen the issue/).waitFor();
      assert.equal(read().status, "Done");
    });
    await t.test("Claim Todo work and preserve a competing claim", async () => {
      const claim = button("Claim issue");
      for (const race of [false, true]) {
        const issue = cli(
          "issues",
          "create",
          "--team-id",
          "1",
          "--title",
          "Claim example",
          "--status",
          "Todo",
          "--actor",
          "1",
        ).issue;
        await page.goto(server.url + "/?claim=" + issue.identifier + "#issues");
        await button(new RegExp("^" + issue.identifier + " ")).click();
        await claim.waitFor();
        if (race)
          cli(
            "issues",
            "claim",
            issue.identifier,
            "--actor",
            String(a.id),
            "--if-revision",
            String(issue.revision),
          );
        await claim.click();
        await claim.waitFor({ state: "detached" });
        const stored = cli("issues", "show", issue.identifier);
        assert.equal(stored.assignee_id, race ? a.id : 1);
        assert.equal(stored.status, "In Progress");
        assert.equal(
          await page.locator('select[name="assigneeId"]').inputValue(),
          String(stored.assignee_id),
        );
        if (race)
          assert.match(
            await page.locator("#toast").innerText(),
            /Could not claim/,
          );
      }
    });
    await t.test(
      "Filter failures by agent and keep the selection after navigation",
      async () => {
        await page.setViewportSize({ width: 390, height: 844 });
        await page.goto(server.url);
        await button("Agent activity").click();
        const agentFilter = page.getByRole("combobox", {
          name: "Agent",
          exact: true,
        });
        const show = page.getByRole("combobox", { name: "Show" });
        const references = page.locator("main code");
        await show.selectOption("failed");
        assert.deepEqual((await references.allTextContents()).sort(), [
          "build failed",
          "review failed",
        ]);
        await agentFilter.selectOption(String(a.id));
        assert.deepEqual(await references.allTextContents(), ["build failed"]);
        await button(/^PRO-93 ·/).click();
        await button("← Agent activity").click();
        assert.equal(await agentFilter.inputValue(), String(a.id));
        assert.equal(await show.inputValue(), "failed");
        assert.deepEqual(await references.allTextContents(), ["build failed"]);
      },
    );
    await t.test(
      "Inspect inactive assignments and retain the local threshold",
      async () => {
        const issue = cli(
          "issues",
          "create",
          "--team-id",
          "1",
          "--title",
          "Waiting for review",
          "--actor",
          "1",
          "--assignee-id",
          String(b.id),
        ).issue;
        const since = Date.parse(issue.created_at);
        await page.clock.setFixedTime(new Date(since + 5 * 3600000));
        await page.goto(server.url + "/?inactive#agent-activity");
        const show = page.getByRole("combobox", { name: "Show" });
        await page
          .getByRole("combobox", { name: "Agent", exact: true })
          .selectOption(String(b.id));
        await show.selectOption("inactive");
        const hours = page.getByRole("spinbutton", { name: /Inactive for/ });
        assert.equal(await hours.inputValue(), "24");
        await page
          .getByText("No open assignments meet this threshold.")
          .waitFor();
        await hours.fill("5");
        await hours.press("Tab");
        await page.getByText("5h inactive").waitFor();
        await page.getByText(/No agent activity · Assigned/).waitFor();
        await button(new RegExp("^" + issue.identifier + " ·")).click();
        await button("← Agent activity").click();
        assert.equal(await show.inputValue(), "inactive");
        cli(
          "issues",
          "comment",
          issue.identifier,
          "--actor",
          String(b.id),
          "--body",
          "Review started",
        );
        await page.reload();
        await show.selectOption("inactive");
        assert.equal(await hours.inputValue(), "5");
        await page.clock.setFixedTime(new Date(since + 10 * 3600000));
        await button(/^Refresh$/).click();
        await page.getByText(/Last activity · commented/).waitFor();
        await page.clock.setFixedTime(new Date(since + 3600000));
        await button(/^Refresh$/).click();
        await page
          .getByText("No open assignments meet this threshold.")
          .waitFor();
      },
    );
    await t.test(
      "Inspect work metrics and open blocked work on mobile",
      async () => {
        const create = (title, status) =>
          cli(
            "issues",
            "create",
            "--team-id",
            "1",
            "--actor",
            "1",
            "--title",
            title,
            "--status",
            status,
            "--assignee-id",
            String(b.id),
          ).issue;
        const closed = create("Completed <report>", "Done");
        const waiting = create("Waiting on another team", "Todo");
        cli(
          "issues",
          "relate",
          waiting.identifier,
          "--actor",
          "1",
          "--type",
          "blocked by",
          "--related-issue-id",
          "PRO-241",
        );
        await page.clock.setFixedTime(
          new Date(Date.parse(closed.created_at) + 10 * 86400000),
        );
        await page.goto(server.url + "/?metrics#work-metrics");
        await button("Work metrics").click();
        const choice = (name) => page.locator('[data-metric="' + name + '"]');
        await choice("team").selectOption("1");
        await choice("assignee").selectOption(String(b.id));
        const totals = () =>
          page.locator(".metric-cards strong").allTextContents();
        assert.deepEqual(await totals(), ["1", "< 1 min", "1"]);
        await button(new RegExp("^" + closed.identifier + " ·")).click();
        await button("← Work metrics").click();
        await choice("days").selectOption("7");
        assert.deepEqual(await totals(), ["0", "—", "1"]);
        await button(new RegExp("^" + waiting.identifier + " ·")).click();
        await button("← Work metrics").click();
        assert.equal(await choice("days").inputValue(), "7");
        assert.equal(await choice("assignee").inputValue(), String(b.id));
        cli(
          "issues",
          "update",
          "PRO-241",
          "--actor",
          "1",
          "--if-revision",
          String(cli("issues", "show", "PRO-241").revision),
          "--status",
          "Done",
        );
        await button(/^Refresh$/).click();
        await page.getByText("No blocked issues.").waitFor();
        assert.deepEqual(await totals(), ["0", "—", "0"]);
      },
    );
    assert.deepEqual(errors, []);
    assert.equal(cli("doctor").healthy, true);
  } finally {
    await browser?.close();
    await server?.stop();
    rmSync(directory, { recursive: true, force: true });
  }
});
