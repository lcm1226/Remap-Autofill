const SETTINGS_KEY = "remapKeyAdvancedAutoFillSettings";
const DRAFT_KEY = "remapKeyAdvancedAutoFillDraft";
const MAX_VISIBLE_RULES = 3;
const systemThemeQuery = window.matchMedia("(prefers-color-scheme: dark)");
let popupThemeSource = "system";

applyPopupTheme(getSystemTheme(), "system");
systemThemeQuery.addEventListener?.("change", handleSystemThemeChange);

const state = {
  activeTab: null,
  settings: getDefaultSettings(),
  draft: null,
  identity: {
    config: IdentityAutofillCore.getDefaultConfig(),
    profiles: []
  }
};

const elements = {
  activeTabHost: document.querySelector("#active-tab-host"),
  activeTabSupport: document.querySelector("#active-tab-support"),
  activeTabUrl: document.querySelector("#active-tab-url"),
  applyIdentityNow: document.querySelector("#apply-identity-now"),
  applyNow: document.querySelector("#apply-now"),
  connectionStatus: document.querySelector("#connection-status"),
  currentTabView: document.querySelector("#current-tab-view"),
  draftCard: document.querySelector("#draft-card"),
  draftDescriptor: document.querySelector("#draft-descriptor"),
  draftSelector: document.querySelector("#draft-selector"),
  identityActiveProfile: document.querySelector("#identity-active-profile"),
  identityProfileCount: document.querySelector("#identity-profile-count"),
  identityProfileMeta: document.querySelector("#identity-profile-meta"),
  identityProfileName: document.querySelector("#identity-profile-name"),
  identitySummaryCount: document.querySelector("#identity-summary-count"),
  identitySummaryName: document.querySelector("#identity-summary-name"),
  identityView: document.querySelector("#identity-view"),
  matchingCount: document.querySelector("#matching-count"),
  matchingRuleList: document.querySelector("#matching-rule-list"),
  matchingRuleNote: document.querySelector("#matching-rule-note"),
  startPicker: document.querySelector("#start-picker"),
  status: document.querySelector("#status"),
  tabCurrent: document.querySelector("#tab-current"),
  tabIdentity: document.querySelector("#tab-identity")
};

elements.tabCurrent.addEventListener("click", () => selectView("current"));
elements.tabIdentity.addEventListener("click", () => selectView("identity"));
document.querySelector("#open-identity-tab").addEventListener("click", () => selectView("identity"));
document.querySelector("#start-picker").addEventListener("click", handleStartPicker);
document.querySelector("#apply-now").addEventListener("click", handleApplyNow);
document.querySelector("#continue-draft").addEventListener("click", openOptionsPage);
document.querySelector("#clear-draft").addEventListener("click", handleClearDraft);
document.querySelector("#open-options").addEventListener("click", openOptionsPage);
document.querySelector("#manage-identity").addEventListener("click", openOptionsPage);
elements.identityActiveProfile.addEventListener("change", handleIdentityProfileChange);
elements.applyIdentityNow.addEventListener("click", handleApplyIdentityNow);
elements.matchingRuleList.addEventListener("click", handleMatchingRuleClick);

chrome.runtime.onMessage.addListener((message) => {
  if (message?.type === "DRAFT_UPDATED") {
    loadState().then(render).catch((error) => setStatus(error.message, true));
  }
});

init().catch((error) => setStatus(error.message, true));

async function init() {
  await loadState();
  await resolvePopupTheme();
  render();
}

async function loadState() {
  const [tabs, synced, local, identityResponse] = await Promise.all([
    chrome.tabs.query({ active: true, currentWindow: true }),
    chrome.storage.sync.get(SETTINGS_KEY),
    chrome.storage.local.get(DRAFT_KEY),
    chrome.runtime.sendMessage({ type: "IDENTITY_GET_STATE" })
  ]);

  state.activeTab = tabs[0] || null;
  state.settings = normalizeSettings(synced[SETTINGS_KEY]);
  state.draft = local[DRAFT_KEY] || null;

  if (identityResponse?.ok) {
    state.identity = {
      config: identityResponse.config,
      profiles: identityResponse.profiles
    };
  }
}

async function resolvePopupTheme() {
  if (state.activeTab?.id && isSupportedPage(state.activeTab.url)) {
    try {
      const response = await chrome.tabs.sendMessage(state.activeTab.id, { type: "GET_PAGE_THEME" });
      const pageTheme = normalizeTheme(response?.theme);

      if (response?.ok && pageTheme) {
        applyPopupTheme(pageTheme, response.source || "page");
        return;
      }
    } catch (error) {
      // A tab opened before the extension was reloaded may not have the content script yet.
    }
  }

  applyPopupTheme(getSystemTheme(), "system");
}

function handleSystemThemeChange() {
  if (popupThemeSource === "system") {
    applyPopupTheme(getSystemTheme(), "system");
  }
}

function applyPopupTheme(theme, source) {
  const resolvedTheme = normalizeTheme(theme) || getSystemTheme();
  popupThemeSource = source || "system";
  document.documentElement.dataset.theme = resolvedTheme;
  document.documentElement.dataset.themeSource = popupThemeSource;
}

function getSystemTheme() {
  return systemThemeQuery.matches ? "dark" : "light";
}

function normalizeTheme(value) {
  return value === "dark" || value === "light" ? value : null;
}

function render() {
  renderActiveTab();
  renderDraft();
  renderMatchingRules();
  renderIdentity();
}

function renderActiveTab() {
  const url = state.activeTab?.url || "";
  const supported = isSupportedPage(url);
  let host = "열린 탭 없음";

  if (url) {
    try {
      host = new URL(url).hostname || "현재 탭";
    } catch (error) {
      host = "지원하지 않는 페이지";
    }
  }

  elements.activeTabHost.textContent = host;
  elements.activeTabUrl.textContent = url || "일반 웹페이지를 연 뒤 다시 시도하세요.";
  elements.activeTabSupport.textContent = supported ? "규칙 가능" : "사용 불가";
  elements.activeTabSupport.className = supported ? "status-chip" : "status-chip danger";
  elements.connectionStatus.textContent = supported ? "연결됨" : "연결 안 됨";
  elements.connectionStatus.className = supported ? "status-chip" : "status-chip neutral";
  elements.startPicker.disabled = !supported;
  elements.applyNow.disabled = !supported;
}

function renderDraft() {
  if (!state.draft) {
    elements.draftCard.classList.add("hidden");
    return;
  }

  elements.draftCard.classList.remove("hidden");
  elements.draftDescriptor.textContent = state.draft.descriptor || "선택한 필드";
  elements.draftSelector.textContent = state.draft.selector || "선택자 없음";
}

function renderMatchingRules() {
  const pageUrl = state.activeTab?.url || "";
  const autofillRules = state.settings.autofillRules
    .filter((rule) => matchesUrlPattern(rule.urlPattern, pageUrl))
    .map((rule) => ({ ...rule, ruleType: "autofill" }));
  const keyRemapRules = state.settings.keyRemapRules
    .filter((rule) => matchesUrlPattern(rule.urlPattern, pageUrl))
    .map((rule) => ({ ...rule, ruleType: "key-remap" }));
  const rules = [...autofillRules, ...keyRemapRules];

  elements.matchingCount.textContent = String(rules.length) + "개";

  if (!rules.length) {
    elements.matchingRuleList.className = "rule-list empty-state";
    elements.matchingRuleList.textContent = "현재 주소와 일치하는 저장 규칙이 없습니다.";
    elements.matchingRuleNote.textContent = "필드 선택으로 새 자동입력 규칙을 만들 수 있습니다.";
    return;
  }

  elements.matchingRuleList.className = "rule-list";
  elements.matchingRuleList.innerHTML = rules.slice(0, MAX_VISIBLE_RULES).map(renderRuleItem).join("");
  const remaining = rules.length - MAX_VISIBLE_RULES;
  elements.matchingRuleNote.textContent = remaining > 0
    ? "나머지 " + remaining + "개 규칙은 전체 관리자에서 확인할 수 있습니다."
    : "주소 패턴과 일치하는 저장 규칙만 표시합니다.";
}

function renderRuleItem(rule) {
  const enabled = rule.enabled !== false;
  const title = rule.label || rule.descriptor || (rule.ruleType === "autofill" ? rule.selector : rule.fromKey + " → " + rule.toKey);
  const details = rule.ruleType === "autofill"
    ? "자동입력 · " + (rule.autoApply === false ? "직접 적용" : "바로 적용")
    : "키 바꾸기 · " + rule.fromKey + " → " + rule.toKey;
  const stateLabel = enabled ? "켜짐" : "꺼짐";

  return "<article class=\"rule-item" + (enabled ? " active" : "") + "\">"
    + "<div class=\"rule-copy\">"
    + "<strong>" + escapeHtml(title) + "</strong>"
    + "<span class=\"rule-meta\">" + escapeHtml(details) + " · " + stateLabel + "</span>"
    + "</div>"
    + "<button class=\"ghost compact\" data-manage-rule type=\"button\">관리</button>"
    + "</article>";
}

function renderIdentity() {
  const { config, profiles } = state.identity;
  const orderedProfiles = IdentityAutofillCore.orderProfilesForDisplay(profiles, config.activeProfileId);
  const activeProfile = orderedProfiles.find((profile) => profile.id === config.activeProfileId) || null;

  elements.identityActiveProfile.innerHTML = orderedProfiles.length
    ? orderedProfiles.map((profile) => {
      const label = escapeHtml(profile.label || profile.name);
      return "<option value=\"" + escapeHtml(profile.id) + "\">" + label + "</option>";
    }).join("")
    : "<option value=\"\">저장된 정보 없음</option>";
  elements.identityActiveProfile.value = activeProfile?.id || "";
  elements.identityProfileCount.textContent = String(profiles.length) + "개";
  elements.identitySummaryName.textContent = activeProfile?.label || activeProfile?.name || "저장된 정보 없음";
  elements.identitySummaryCount.textContent = "자동 입력에 사용 · 저장 " + profiles.length + "개";
  elements.identityProfileName.textContent = activeProfile?.label || activeProfile?.name || "저장된 정보 없음";
  elements.identityProfileMeta.textContent = activeProfile
    ? getIdentityProfileMeta(activeProfile)
    : "전체 관리자에서 본인인증 정보를 먼저 저장하세요.";
  elements.applyIdentityNow.disabled = !activeProfile || !isSupportedPage(state.activeTab?.url);
}

function getIdentityProfileMeta(profile) {
  const method = profile.authMethod === "PASS" ? "PASS 앱" : "SMS";
  return IdentityAutofillCore.maskPhone(profile.phone)
    + " · " + IdentityAutofillCore.maskBirth(profile.birth)
    + " · " + formatCarrier(profile.carrier)
    + " · " + method;
}

function selectView(view) {
  const showIdentity = view === "identity";
  elements.currentTabView.classList.toggle("hidden", showIdentity);
  elements.identityView.classList.toggle("hidden", !showIdentity);
  elements.tabCurrent.classList.toggle("is-active", !showIdentity);
  elements.tabIdentity.classList.toggle("is-active", showIdentity);
  elements.tabCurrent.setAttribute("aria-selected", String(!showIdentity));
  elements.tabIdentity.setAttribute("aria-selected", String(showIdentity));
}

async function handleStartPicker() {
  setButtonBusy(elements.startPicker, true);

  try {
    const result = await chrome.runtime.sendMessage({ type: "START_PICKER" });

    if (!result?.ok) {
      setStatus(result?.error || "필드 선택을 시작하지 못했습니다.", true);
      return;
    }

    setStatus("페이지에서 자동 입력할 필드를 클릭하세요.");
    window.setTimeout(() => window.close(), 450);
  } catch (error) {
    setStatus("필드 선택을 시작하지 못했습니다.", true);
  } finally {
    setButtonBusy(elements.startPicker, false);
  }
}

async function handleApplyNow() {
  if (!state.activeTab?.id) {
    setStatus("활성 탭을 찾지 못했습니다.", true);
    return;
  }

  setButtonBusy(elements.applyNow, true);

  try {
    const response = await chrome.tabs.sendMessage(state.activeTab.id, { type: "APPLY_AUTOFILL_NOW" });
    const appliedCount = response?.result?.applied?.length || 0;
    setStatus(appliedCount > 0
      ? String(appliedCount) + "개 필드에 값을 넣었습니다."
      : "현재 페이지에서 적용할 빈 필드를 찾지 못했습니다.");
  } catch (error) {
    setStatus("페이지에 연결하지 못했습니다. 탭을 새로고침한 뒤 다시 시도하세요.", true);
  } finally {
    setButtonBusy(elements.applyNow, false);
  }
}

async function handleClearDraft() {
  try {
    const response = await chrome.runtime.sendMessage({ type: "CLEAR_DRAFT" });

    if (!response?.ok) {
      setStatus(response?.error || "선택한 필드를 비우지 못했습니다.", true);
      return;
    }

    state.draft = null;
    renderDraft();
    setStatus("선택한 필드를 비웠습니다.");
  } catch (error) {
    setStatus("선택한 필드를 비우지 못했습니다.", true);
  }
}

async function handleIdentityProfileChange(event) {
  if (!event.target.value) {
    return;
  }

  try {
    const response = await chrome.runtime.sendMessage({
      type: "IDENTITY_SELECT_PROFILE",
      id: event.target.value
    });

    if (!response?.ok) {
      setStatus(response?.error || "사용할 본인인증 정보를 선택하지 못했습니다.", true);
      return;
    }

    state.identity = {
      config: response.config,
      profiles: response.profiles
    };
    renderIdentity();
    setStatus("자동 입력에 사용할 본인인증 정보를 변경했습니다.");
  } catch (error) {
    setStatus("사용할 본인인증 정보를 선택하지 못했습니다.", true);
  }
}

async function handleApplyIdentityNow() {
  if (!state.activeTab?.id) {
    setStatus("활성 탭을 찾지 못했습니다.", true);
    return;
  }

  setButtonBusy(elements.applyIdentityNow, true);

  try {
    const response = await chrome.tabs.sendMessage(state.activeTab.id, { type: "IDENTITY_APPLY_NOW" });

    if (!response?.ok) {
      setStatus(response?.error || "현재 인증창에 본인인증 정보를 채우지 못했습니다.", true);
      return;
    }

    const count = response.result?.applied?.length || 0;
    setStatus(count > 0
      ? String(count) + "개 종류의 본인인증 정보를 채웠습니다."
      : "현재 인증창에서 채울 수 있는 빈 입력란을 찾지 못했습니다.");
  } catch (error) {
    setStatus("지원하는 휴대폰 본인인증 창에서만 사용할 수 있습니다.", true);
  } finally {
    setButtonBusy(elements.applyIdentityNow, false);
  }
}

function handleMatchingRuleClick(event) {
  if (event.target.closest("[data-manage-rule]")) {
    openOptionsPage();
  }
}

function openOptionsPage() {
  chrome.runtime.openOptionsPage().catch((error) => setStatus("전체 관리자를 열지 못했습니다.", true));
}

function setButtonBusy(button, busy) {
  button.disabled = busy;
  button.setAttribute("aria-busy", String(busy));
}

function setStatus(message, isError = false) {
  elements.status.textContent = message;
  elements.status.classList.toggle("error", isError);
}

function normalizeSettings(stored) {
  const defaults = getDefaultSettings();
  return {
    version: 1,
    autofillRules: Array.isArray(stored?.autofillRules) ? stored.autofillRules : defaults.autofillRules,
    keyRemapRules: Array.isArray(stored?.keyRemapRules) ? stored.keyRemapRules : defaults.keyRemapRules
  };
}

function getDefaultSettings() {
  return {
    version: 1,
    autofillRules: [],
    keyRemapRules: [
      {
        id: "gmail-delete-to-shift-3",
        label: "Gmail Delete -> Shift+3",
        urlPattern: "*://mail.google.com/*",
        fromKey: "Delete",
        toKey: "Shift+3",
        enabled: true
      }
    ]
  };
}

function matchesUrlPattern(pattern, url) {
  if (!pattern) {
    return true;
  }

  const escaped = String(pattern)
    .replace(/[|\\{}()[\]^$+?.]/g, "\\$&")
    .replace(/\*/g, ".*");

  return new RegExp("^" + escaped + "$", "i").test(url || "");
}

function isSupportedPage(url) {
  return /^https?:\/\//i.test(String(url || ""));
}

function formatCarrier(value) {
  const labels = {
    SKT: "SKT",
    KT: "KT",
    LGU: "LG U+",
    SKT_MVNO: "SKT 알뜰폰",
    KT_MVNO: "KT 알뜰폰",
    LGU_MVNO: "LG U+ 알뜰폰"
  };
  return labels[value] || value || "-";
}

function escapeHtml(value) {
  return String(value || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/\"/g, "&quot;")
    .replace(/'/g, "&#39;");
}
