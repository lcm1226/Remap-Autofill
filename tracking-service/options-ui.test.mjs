import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const projectRoot = new URL("../", import.meta.url);
const html = await readFile(new URL("options.html", projectRoot), "utf8");
const script = await readFile(new URL("options.js", projectRoot), "utf8");
const styles = await readFile(new URL("options.css", projectRoot), "utf8");

function getHtmlIds() {
  return [...html.matchAll(/\sid="([^"]+)"/g)].map((match) => match[1]);
}

test("options script references only IDs that exist in options.html", () => {
  const htmlIds = new Set(getHtmlIds());
  const referencedIds = [...script.matchAll(/querySelector\("#([^"]+)"\)/g)].map((match) => match[1]);
  const missingIds = referencedIds.filter((id) => !htmlIds.has(id));

  assert.deepEqual(missingIds, []);
});

test("redesigned manager preserves every functional control ID", () => {
  const htmlIds = new Set(getHtmlIds());
  const requiredIds = [
    "autofill-form",
    "autofill-list",
    "key-remap-form",
    "key-remap-list",
    "add-gmail-preset",
    "identity-profile-form",
    "identity-profile-list",
    "identity-export-passphrase",
    "identity-sync-code",
    "export-identity-profiles",
    "copy-identity-profiles",
    "import-identity-profiles",
    "open-signal-form",
    "open-signal-history",
    "sync-code",
    "export-code",
    "copy-code",
    "import-code",
    "draft-card",
    "use-draft",
    "clear-draft",
    "theme-toggle"
  ];

  requiredIds.forEach((id) => assert.equal(htmlIds.has(id), true, `missing #${id}`));
  assert.equal(htmlIds.size, getHtmlIds().length, "options.html contains duplicate IDs");
});

test("every manager navigation target has a matching view", () => {
  const viewTargets = new Set(
    [...html.matchAll(/data-view-target="([^"]+)"/g)].map((match) => match[1])
  );
  const views = new Set(
    [...html.matchAll(/data-settings-view="([^"]+)"/g)].map((match) => match[1])
  );

  assert.deepEqual([...viewTargets].sort(), [...views].sort());
  assert.deepEqual([...views].sort(), [
    "autofill",
    "gmail",
    "identity",
    "key-remap",
    "overview",
    "transfer"
  ]);
});

test("manager uses committed Figma indicators without remote runtime assets", () => {
  assert.match(styles, /--nav-indicator-active:\s*url\("data:image\/svg\+xml;base64,/);
  assert.match(styles, /--nav-indicator-default:\s*url\("data:image\/svg\+xml;base64,/);
  assert.doesNotMatch(styles, /figma\.com\/api\/mcp\/asset/);
});

test("manager persists the bold Figma DARK and LIGHT theme control", () => {
  assert.match(html, /id="theme-toggle"[^>]*>DARK<\/button>/);
  assert.match(script, /const THEME_KEY = "remapKeyAdvancedAutoFillTheme"/);
  assert.match(script, /chrome\.storage\.local\.set\(\{ \[THEME_KEY\]: nextTheme \}\)/);
  assert.match(script, /themeToggle\.textContent = isDark \? "LIGHT" : "DARK"/);
  assert.match(styles, /\.theme-toggle\s*\{[^}]*font-weight:\s*700;/s);
  assert.match(styles, /:root\[data-theme="dark"\]/);
});
