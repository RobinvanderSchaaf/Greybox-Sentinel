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
  const commandInput = document.getElementById("piCommand");
  const commandOutput = document.getElementById("piCommandOutput");
  const commandStatus = document.getElementById("piCommandStatus");
  const runButton = document.getElementById("runPiCommand");
  const allowedCommands = new Set(["update", "restart", "status", "logs", "temperature"]);
  async function runPiCommand() {
    const command = commandInput.value.trim().toLowerCase();
    if (!allowedCommands.has(command)) {
      commandStatus.style.color = "var(--red)";
      commandStatus.textContent = "Choose update, restart, status, logs, or temperature.";
      commandInput.focus();
      return;
    }
    runButton.disabled = true;
    commandStatus.style.color = "var(--muted)";
    commandStatus.textContent = "Running…";
    commandOutput.textContent = "Waiting for the Pi…";
    try {
      const response = await fetch("/api/pi-command", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ command }),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || "Pi command failed.");
      commandStatus.style.color = "var(--green)";
      commandStatus.textContent = result.message || "Command completed.";
      commandOutput.textContent = result.output || "Command completed.";
      if (command === "logs") logs.textContent = result.output || "No recent log entries.";
      if (command === "update") window.setTimeout(loadLogs, 4000);
    } catch (error) {
      commandStatus.style.color = "var(--red)";
      commandStatus.textContent = error.message || "Pi command failed.";
      commandOutput.textContent = "Check the Pi service log for details.";
    } finally {
      runButton.disabled = false;
    }
  }
  runButton.addEventListener("click", runPiCommand);
  commandInput.addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      event.preventDefault();
      runPiCommand();
    }
  });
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
