(() => {
  const form = document.getElementById("updatesForm");
  if (!form) return;
  const get = async (path) => {
    const response = await fetch(path, { credentials: "same-origin" });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || "Could not load repository settings.");
    return data;
  };
  const option = (select, value, label) => {
    const node = document.createElement("option"); node.value = value; node.textContent = label; select.append(node);
  };
  const status = document.getElementById("studioRepoStatus");
  const logs = document.getElementById("piServiceLogs");
  const loadLogs = () => get("/api/service-logs").then((data) => { logs.textContent = data.lines || "No recent log entries."; }).catch((error) => { logs.textContent = error.message; });
  document.getElementById("refreshPiLogs").addEventListener("click", loadLogs);
  void loadLogs();
  get("/api/settings").then((settings) => {
    const updates = settings.updates;
    for (const [id, key, placeholder] of [["sentinelUpdatesChannel", "sentinelUpdatesChannelId", "Select a channel"], ["studioUpdatesChannel", "studioUpdatesChannelId", "Select a channel"]]) {
      const select = document.getElementById(id); option(select, "", placeholder);
      for (const channel of settings.channels) option(select, channel.id, `#${channel.name}`);
      const defaultName = id === "sentinelUpdatesChannel" ? "sentinel-updates" : "studio-updates";
      select.value = updates[key] || settings.channels.find((channel) => channel.name.toLowerCase() === defaultName)?.id || "";
    }
    document.getElementById("sentinelRepository").value = updates.sentinelRepository;
    document.getElementById("studioRepository").value = updates.studioRepository;
    document.getElementById("studioBranch").value = updates.studioBranch;
  }).catch((error) => { status.textContent = error.message; });
  get("/api/repo-status").then((repo) => {
    if (!repo.configured) status.textContent = repo.message;
    else if (repo.error) status.textContent = `${repo.repository} · ${repo.branch}: ${repo.error}`;
    else {
      const parts = [`${repo.repository} · ${repo.branch}`];
      if (repo.commit) parts.push(`Latest commit ${repo.commit.sha} · ${repo.commit.message}`);
      if (repo.release) parts.push(`Latest release ${repo.release.name}`);
      else parts.push("No published release found");
      status.textContent = parts.join("\n");
      status.style.whiteSpace = "pre-line";
    }
  }).catch((error) => { status.textContent = `Repository status unavailable: ${error.message}`; });
})();
