(() => {
  const formIds = ["brandingForm", "onboardingForm", "xpForm", "automodForm", "featureForm", "protectionForm", "blockedTermsForm", "rewardForm", "shopForm"];
  const dirty = new Set();
  const byId = (id) => document.getElementById(id);
  const values = (id) => [...byId(id).selectedOptions].map((option) => option.value).filter(Boolean);
  const statusIds = {
    brandingForm: "brandingStatus",
    onboardingForm: "onboardingStatus",
    xpForm: "xpStatus",
    automodForm: "automodStatus",
    featureForm: "featureStatus",
    protectionForm: "protectionStatus",
    blockedTermsForm: "blockedTermsStatus",
    rewardForm: null,
    shopForm: null,
  };
  const button = document.createElement("button");
  button.id = "floatingSaveChanges";
  button.type = "button";
  button.hidden = true;
  button.setAttribute("aria-live", "polite");
  const label = document.createElement("span");
  label.textContent = "Save changes";
  const count = document.createElement("span");
  count.className = "save-count";
  button.append(label, count);
  document.body.append(button);

  function refreshButton() {
    count.textContent = String(dirty.size);
    if (dirty.size) {
      button.hidden = false;
      button.classList.remove("saved");
      label.textContent = "Save changes";
    } else if (!button.classList.contains("saved")) {
      button.hidden = true;
      label.textContent = "Save changes";
    }
  }

  function markDirty(formId) {
    if (!formIds.includes(formId)) return;
    dirty.add(formId);
    button.classList.remove("saved");
    refreshButton();
  }

  document.addEventListener("input", (event) => markDirty(event.target.closest("form")?.id), true);
  document.addEventListener("change", (event) => markDirty(event.target.closest("form")?.id), true);
  document.addEventListener("submit", (event) => {
    const form = event.target;
    if (!(form instanceof HTMLFormElement) || !formIds.includes(form.id)) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    markDirty(form.id);
  }, true);

  function payloadFor(formId) {
    if (formId === "brandingForm") return {
      action: "branding",
      theme: byId("themePreset").value,
      staffRoleIds: values("dashboardStaffRoles"),
      botName: byId("botName").value,
      communityName: byId("communityName").value,
      currencyName: byId("currencyName").value,
      accentColor: byId("accentColor").value,
      backgroundColor: byId("backgroundColor").value,
      panelColor: byId("panelColor").value,
      textColor: byId("textColor").value,
      logoUrl: byId("logoUrl").value,
      backgroundImageUrl: byId("backgroundImageUrl").value,
    };
    if (formId === "onboardingForm") return {
      action: "onboarding",
      welcomeChannelId: byId("welcomeChannel").value,
      welcomeRoleId: byId("residentRole").value,
      unverifiedRoleId: byId("unverifiedRole").value,
    };
    if (formId === "xpForm" || formId === "automodForm") return {
      action: "update",
      enabled: byId("enabled").checked,
      minimum: Number(byId("minimum").value),
      maximum: Number(byId("maximum").value),
      cooldownSeconds: Number(byId("cooldown").value),
      multiplierRoleId: byId("multiplierRole").value,
      multiplierPercent: Number(byId("multiplierPercent").value),
      excludedChannelIds: values("excluded"),
      applicationChannelId: byId("applications").value,
      blockedTermAction: byId("blockedAction").value,
      blockedTermTimeoutMinutes: Number(byId("blockedTimeout").value),
    };
    if (formId === "featureForm") {
      const selfIds = ["selfRoleGaming", "selfRoleSimracing", "selfRoleFps", "selfRoleRpg", "selfRoleStreams", "selfRoleVideos", "selfRoleAnnouncements", "selfRoleGiveaways", "selfRoleEvents"];
      return {
        action: "features",
        modLogChannelId: byId("modLogChannel").value,
        announcementsChannelId: byId("announcementsChannel").value,
        suggestionsChannelId: byId("suggestionsChannel").value,
        ticketPanelChannelId: byId("ticketPanelChannel").value,
        ticketCategoryId: byId("ticketCategory").value,
        ticketLogChannelId: byId("ticketLogChannel").value,
        voiceCreateChannelId: byId("voiceCreateChannel").value,
        voiceCategoryId: byId("voiceCategory").value,
        ticketStaffRoleIds: values("ticketStaffRoles"),
        selfAssignableRoleIds: selfIds.map((id) => byId(id).value),
        ticketsEnabled: byId("ticketsEnabled").checked,
        suggestionsEnabled: byId("suggestionsEnabled").checked,
        musicEnabled: byId("musicEnabled").checked,
        dynamicVoiceEnabled: byId("dynamicVoiceEnabled").checked,
        musicDeleteLinkMessages: byId("musicDeleteLinks").checked,
        musicMaxTrackDurationSeconds: Number(byId("musicDuration").value),
        ticketDeleteDelaySeconds: Number(byId("ticketDeleteDelay").value),
        ticketInactivityHours: Number(byId("ticketInactivity").value),
        voiceDefaultUserLimit: Number(byId("voiceDefaultLimit").value),
        pokemonScheduleEnabled: byId("pokemonScheduleEnabled").checked,
        pokemonChannelId: byId("pokemonChannel").value,
        pokemonIntervalMinutes: Number(byId("pokemonIntervalMinutes").value),
      };
    }
    if (formId === "protectionForm") return {
      action: "protection",
      spamProtection: byId("spamProtection").checked,
      inviteProtection: byId("inviteProtection").checked,
      linkProtection: byId("linkProtection").checked,
      warnTimeoutThreshold: Number(byId("warnTimeoutThreshold").value),
      warnTimeoutMinutes: Number(byId("warnTimeoutMinutes").value),
      warnLongTimeout: Number(byId("warnLongTimeout").value),
      warnLongTimeoutMinutes: Number(byId("warnLongTimeoutMinutes").value),
      warnKickThreshold: Number(byId("warnKickThreshold").value),
      warnBanThreshold: Number(byId("warnBanThreshold").value),
    };
    if (formId === "blockedTermsForm") return { action: "blocked-terms", terms: byId("blockedTerms").value };
    if (formId === "rewardForm") return {
      action: "save-reward",
      level: Number(byId("rewardLevel").value),
      roleId: byId("rewardRole").value,
    };
    return {
      action: "save-shop-item",
      name: byId("shopName").value,
      price: Number(byId("shopPrice").value),
      roleId: byId("shopRole").value,
      description: byId("shopDescription").value,
    };
  }

  async function postSettings(payload) {
    const response = await fetch("/api/settings", {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(result.error || "Could not save settings.");
    return result;
  }

  async function applyBranding() {
    const response = await fetch("/api/branding", { credentials: "same-origin", cache: "no-store" });
    if (response.ok) window.applyCommunityBranding?.(await response.json());
  }

  button.addEventListener("click", async () => {
    const initialDirty = [...dirty];
    for (const formId of initialDirty) {
      const form = byId(formId);
      if (form && !form.reportValidity()) return;
    }
    button.disabled = true;
    label.textContent = "Saving…";
    const xpDirty = initialDirty.some((id) => id === "xpForm" || id === "automodForm");
    const groups = [
      { ids: ["brandingForm"], active: initialDirty.includes("brandingForm") },
      { ids: ["onboardingForm"], active: initialDirty.includes("onboardingForm") },
      { ids: ["xpForm", "automodForm"], active: xpDirty },
      { ids: ["featureForm"], active: initialDirty.includes("featureForm") },
      { ids: ["protectionForm"], active: initialDirty.includes("protectionForm") },
      { ids: ["blockedTermsForm"], active: initialDirty.includes("blockedTermsForm") },
      { ids: ["rewardForm"], active: initialDirty.includes("rewardForm") },
      { ids: ["shopForm"], active: initialDirty.includes("shopForm") },
    ].filter((group) => group.active);
    const controls = [...new Set(initialDirty.map((id) => byId(id)).filter(Boolean))]
      .flatMap((form) => [...form.querySelectorAll("input,select,textarea")]);
    controls.forEach((control) => { control.disabled = true; });
    try {
      for (const group of groups) {
        const formId = group.ids.find((id) => initialDirty.includes(id));
        const result = await postSettings(payloadFor(formId));
        for (const id of group.ids) {
          if (!dirty.has(id)) continue;
          dirty.delete(id);
          const status = byId(statusIds[id]);
          if (status) {
            status.textContent = result.message || "Saved.";
            status.style.color = "var(--green)";
          }
        }
        if (formId === "brandingForm") await applyBranding();
        refreshButton();
      }
      if (initialDirty.includes("rewardForm") || initialDirty.includes("shopForm")) {
        window.location.reload();
        return;
      }
      if (!dirty.size) {
        label.textContent = "Saved";
        count.textContent = "✓";
        button.classList.add("saved");
        button.hidden = false;
        window.setTimeout(() => {
          if (!dirty.size) {
            button.classList.remove("saved");
            button.hidden = true;
            label.textContent = "Save changes";
          }
        }, 1500);
      }
    } catch (error) {
      const failedId = groups.find((group) => group.ids.some((id) => dirty.has(id)))?.ids.find((id) => dirty.has(id));
      const status = failedId ? byId(statusIds[failedId]) : null;
      if (status) {
        status.textContent = error.message;
        status.style.color = "var(--red)";
      }
    } finally {
      controls.forEach((control) => { control.disabled = false; });
      button.disabled = false;
      refreshButton();
    }
  });
})();
