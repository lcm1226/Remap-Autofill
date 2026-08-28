import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import vm from "node:vm";

const projectRoot = new URL("../", import.meta.url);
const html = await readFile(new URL("popup.html", projectRoot), "utf8");
const source = await readFile(new URL("popup.js", projectRoot), "utf8");
const styles = await readFile(new URL("popup.css", projectRoot), "utf8");
const contentSource = await readFile(new URL("content.js", projectRoot), "utf8");

class FakeClassList {
  constructor(initial = "") {
    this.values = new Set(String(initial).split(/\s+/).filter(Boolean));
  }

  add(...names) {
    names.forEach((name) => this.values.add(name));
  }

  remove(...names) {
    names.forEach((name) => this.values.delete(name));
  }

  toggle(name, force) {
    const enabled = force === undefined ? !this.values.has(name) : force;
    enabled ? this.values.add(name) : this.values.delete(name);
    return enabled;
  }

  contains(name) {
    return this.values.has(name);
  }
}

class FakeElement {
  constructor(id, className = "") {
    this.id = id;
    this.className = className;
    this.classList = new FakeClassList(className);
    this.attributes = new Map();
    this.listeners = new Map();
    this.disabled = false;
    this.innerHTML = "";
    this.textContent = "";
    this.value = "";
  }

  addEventListener(type, listener) {
    this.listeners.set(type, listener);
  }

  setAttribute(name, value) {
    this.attributes.set(name, String(value));
  }

  dispatch(type, event = {}) {
    return this.listeners.get(type)?.({ target: this, ...event });
  }
}

function createHarness(
  activeUrl = "https://mail.google.com/mail/u/0/#inbox",
  { siteTheme = "light", systemDark = false } = {}
) {
  const elements = new Map();
  const tagPattern = /<[^>]+\sid="([^"]+)"[^>]*>/g;
  let match;

  while ((match = tagPattern.exec(html))) {
    const classMatch = match[0].match(/\sclass="([^"]*)"/);
    elements.set(match[1], new FakeElement(match[1], classMatch?.[1] || ""));
  }

  let optionsOpenCount = 0;
  const identityState = {
    config: { version: 1, enabled: true, autoApply: true, activeProfileId: "profile-1" },
    profiles: [{
      id: "profile-1",
      label: "기본 본인인증",
      name: "홍길동",
      phone: "01012345678",
      birth: "19900101",
      carrier: "KT",
      authMethod: "PASS"
    }]
  };
  const settings = {
    version: 1,
    autofillRules: [{
      id: "autofill-1",
      label: "이름",
      urlPattern: "*://mail.google.com/*",
      selector: "input[name=name]",
      value: "홍길동",
      enabled: true,
      autoApply: true
    }],
    keyRemapRules: [{
      id: "key-1",
      label: "Gmail Delete",
      urlPattern: "*://mail.google.com/*",
      fromKey: "Delete",
      toKey: "Shift+3",
      enabled: true
    }]
  };

  const document = {
    documentElement: { dataset: {} },
    querySelector(selector) {
      return selector.startsWith("#") ? elements.get(selector.slice(1)) || null : null;
    }
  };
  const chrome = {
    runtime: {
      onMessage: { addListener() {} },
      async openOptionsPage() {
        optionsOpenCount += 1;
      },
      async sendMessage(message) {
        if (message.type === "IDENTITY_GET_STATE") {
          return { ok: true, ...identityState };
        }

        return { ok: true };
      }
    },
    storage: {
      local: { async get() { return {}; } },
      sync: { async get() { return { remapKeyAdvancedAutoFillSettings: settings }; } }
    },
    tabs: {
      async query() { return [{ id: 12, url: activeUrl }]; },
      async sendMessage(tabId, message) {
        if (message.type === "GET_PAGE_THEME") {
          return { ok: true, theme: siteTheme, source: siteTheme ? "background" : "unknown" };
        }

        return { ok: true, result: { applied: [] } };
      }
    }
  };
  const IdentityAutofillCore = {
    getDefaultConfig() { return { version: 1, enabled: false, autoApply: true, activeProfileId: null }; },
    maskBirth() { return "1990-**-**"; },
    maskPhone() { return "010-****-5678"; },
    orderProfilesForDisplay(profiles) { return profiles; }
  };
  const window = {
    close() {},
    matchMedia() {
      return { matches: systemDark, addEventListener() {} };
    },
    setTimeout(callback) { callback(); }
  };

  vm.runInNewContext(source, {
    chrome,
    console,
    document,
    IdentityAutofillCore,
    setTimeout,
    URL,
    window
  }, { filename: "popup.js" });

  return {
    elements,
    getOptionsOpenCount: () => optionsOpenCount,
    getTheme: () => document.documentElement.dataset.theme,
    getThemeSource: () => document.documentElement.dataset.themeSource
  };
}

async function settle() {
  await new Promise((resolve) => setTimeout(resolve, 0));
}

test("popup script references only IDs that exist in popup.html", () => {
  const htmlIds = new Set([...html.matchAll(/\sid="([^"]+)"/g)].map((match) => match[1]));
  const referencedIds = [...source.matchAll(/querySelector\("#([^"]+)"\)/g)].map((match) => match[1]);
  const missingIds = referencedIds.filter((id) => !htmlIds.has(id));

  assert.deepEqual(missingIds, []);
});

test("popup renders matching rules and switches to identity mode", async () => {
  const harness = createHarness();
  await settle();

  assert.equal(harness.elements.get("active-tab-host").textContent, "mail.google.com");
  assert.equal(harness.elements.get("matching-count").textContent, "2개");
  assert.match(harness.elements.get("matching-rule-list").innerHTML, /Gmail Delete/);
  assert.equal(harness.elements.get("identity-summary-name").textContent, "기본 본인인증");
  assert.equal(harness.elements.get("status").classList.contains("error"), false);

  harness.elements.get("tab-identity").dispatch("click");
  assert.equal(harness.elements.get("current-tab-view").classList.contains("hidden"), true);
  assert.equal(harness.elements.get("identity-view").classList.contains("hidden"), false);
  assert.equal(harness.elements.get("tab-identity").attributes.get("aria-selected"), "true");

  await harness.elements.get("open-options").dispatch("click");
  assert.equal(harness.getOptionsOpenCount(), 1);
});

test("popup disables page actions on restricted browser pages", async () => {
  const harness = createHarness("chrome://extensions/");
  await settle();

  assert.equal(harness.elements.get("start-picker").disabled, true);
  assert.equal(harness.elements.get("apply-now").disabled, true);
  assert.equal(harness.elements.get("active-tab-support").textContent, "사용 불가");
});

test("popup follows the active website theme before the system theme", async () => {
  const harness = createHarness(undefined, { siteTheme: "dark", systemDark: false });
  await settle();

  assert.equal(harness.getTheme(), "dark");
  assert.equal(harness.getThemeSource(), "background");
});

test("popup keeps a light website light even when the system theme is dark", async () => {
  const harness = createHarness(undefined, { siteTheme: "light", systemDark: true });
  await settle();

  assert.equal(harness.getTheme(), "light");
  assert.equal(harness.getThemeSource(), "background");
});

test("popup falls back to the system theme when the website theme is unknown", async () => {
  const harness = createHarness(undefined, { siteTheme: null, systemDark: true });
  await settle();

  assert.equal(harness.getTheme(), "dark");
  assert.equal(harness.getThemeSource(), "system");
});

test("popup dark theme and content-script detection stay locally implemented", () => {
  assert.match(styles, /:root\[data-theme="dark"\]/);
  assert.match(styles, /--text-on-accent:\s*#072b27/);
  assert.match(contentSource, /message\?\.type === "GET_PAGE_THEME"/);
  assert.match(contentSource, /function detectPageTheme\(\)/);
  assert.match(contentSource, /getComputedStyle\(root\)\.backgroundColor/);
});

test("current-site guidance stays inside its card with extra separation before matching rules", () => {
  assert.match(
    html,
    /class="panel current-site-card"[\s\S]*?Ctrl\+Shift\+Y로 필드 선택을 바로 시작할 수 있습니다\.[\s\S]*?<\/section>\s*<section class="panel matching-panel"/
  );
  assert.match(styles, /\.current-site-card\s*\{[^}]*height:\s*max-content;[^}]*overflow:\s*hidden;/s);
  assert.match(styles, /\.current-site-card \+ \.matching-panel\s*\{[^}]*margin-top:\s*4px;/s);
});
