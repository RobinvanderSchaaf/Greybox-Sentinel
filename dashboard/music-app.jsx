import React, { useCallback, useEffect, useState } from "react";

async function request(path, options = {}) {
  const response = await fetch(path, {
    credentials: "same-origin",
    ...options,
    headers: { ...(options.body ? { "Content-Type": "application/json" } : {}), ...(options.headers || {}) },
  });
  const data = await response.json().catch(() => ({}));
  if (response.status === 401) throw new Error("Sign in required.");
  if (!response.ok) throw new Error(data.error || data.message || "Request failed.");
  return data;
}

function Icon({ name }) {
  const paths = {
    play: "M8 5v14l11-7z",
    pause: "M7 5h4v14H7zm6 0h4v14h-4z",
    next: "M6 5v14l10-7zm11 0h2v14h-2z",
    stop: "M6 6h12v12H6z",
    music: "M9 18V5l12-2v13M9 18a3 3 0 1 1-3-3c1.66 0 3 1.34 3 3zm12-2a3 3 0 1 1-3-3c1.66 0 3 1.34 3 3z",
    refresh: "M20 11a8 8 0 0 0-14.8-4L3 10m0-5v5h5m-5 3a8 8 0 0 0 14.8 4L20 14m0 5v-5h-5",
    logout: "M10 17l5-5-5-5m5 5H3m9-9h6a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-6",
  };
  return <svg className="icon" viewBox="0 0 24 24" aria-hidden="true"><path d={paths[name]} /></svg>;
}

function time(seconds) {
  const value = Math.max(0, Math.floor(seconds || 0));
  return `${Math.floor(value / 60)}:${String(value % 60).padStart(2, "0")}`;
}

function MusicDashboard() {
  const [user, setUser] = useState(null);
  const [session, setSession] = useState(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(Date.now());

  const refresh = useCallback(async () => {
    try {
      const data = await request("/api/music");
      setSession({ ...data, receivedAt: Date.now() });
      setError("");
    } catch (reason) {
      if (reason.message === "Sign in required.") {
        document.getElementById("app")?.classList.add("hidden");
        document.getElementById("login")?.classList.remove("hidden");
      } else setError(reason.message);
    }
  }, []);

  useEffect(() => {
    let alive = true;
    let pollTimer;
    (async () => {
      try {
        const account = await request("/api/me");
        if (!alive) return;
        setUser(account);
        document.getElementById("app")?.classList.remove("hidden");
        document.getElementById("login")?.classList.add("hidden");
        await refresh();
        pollTimer = window.setInterval(refresh, 5000);
      } catch {
        if (alive) {
          document.getElementById("app")?.classList.add("hidden");
          document.getElementById("login")?.classList.remove("hidden");
        }
      }
    })();
    const clockTimer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => { alive = false; window.clearInterval(pollTimer); window.clearInterval(clockTimer); };
  }, [refresh]);

  const control = async (action) => {
    setBusy(true);
    setNotice("");
    try {
      const result = await request("/api/music/control", { method: "POST", body: JSON.stringify({ action }) });
      setNotice(result.message);
      await refresh();
    } catch (reason) {
      setNotice(reason.message);
    } finally {
      setBusy(false);
    }
  };

  const signOut = async () => {
    await fetch("/auth/logout", { method: "POST", credentials: "same-origin" }).catch(() => undefined);
    window.location.reload();
  };

  const active = Boolean(session?.active);
  const current = session?.current;
  const elapsed = current ? (Number(current.elapsedSeconds) || 0) + (session.status === "playing" ? Math.floor((now - session.receivedAt) / 1000) : 0) : 0;
  const duration = Number(current?.durationSeconds) || 0;
  const ratio = duration ? Math.min(100, Math.max(0, (elapsed / duration) * 100)) : 0;

  return <main className="music-main">
    <header className="topbar music-topbar">
      <div><div className="eyebrow">Workspace / Audio</div><h1 className="title">Music</h1><p className="subtitle">Manage the active listening session and its queue.</p></div>
      <div className="music-account">
        {user?.avatar ? <img className="music-avatar" src={`https://cdn.discordapp.com/avatars/${encodeURIComponent(user.id)}/${encodeURIComponent(user.avatar)}.png?size=64`} alt="" /> : null}
        <span className="music-user">{user?.username || ""}</span>
        <button className="icon-button" type="button" onClick={refresh} aria-label="Refresh player"><Icon name="refresh" /></button>
        <button className="icon-button" type="button" onClick={signOut} aria-label="Sign out"><Icon name="logout" /></button>
      </div>
    </header>

    {error ? <div className="music-alert" role="alert">{error}</div> : null}
    {notice ? <div className="music-notice" role="status">{notice}</div> : null}
    <div className="music-stats">
      <div className="music-stat"><span>SESSION</span><strong className={active ? "status-live" : ""}>{active ? session.status === "playing" ? "Playing" : session.status === "paused" ? "Paused" : "Connected" : "Offline"}</strong></div>
      <div className="music-stat"><span>VOICE CHANNEL</span><strong>{active ? session.voiceChannelName : "—"}</strong></div>
      <div className="music-stat"><span>SESSION DJ</span><strong>{active ? session.djName : "—"}</strong></div>
    </div>

    <div className="music-grid">
      <section className="music-card now-card">
        <div className="section-heading"><div><span className="section-kicker">ON AIR</span><h2>Now playing</h2></div><span className={`live-pill${session?.status === "playing" ? " is-live" : ""}`}><i />{active ? session.status : "No session"}</span></div>
        {current ? <>
          <div className="current-track">
            {current.thumbnailUrl && /^https:\/\//i.test(current.thumbnailUrl) ? <img className="cover-art" src={current.thumbnailUrl} alt="Track artwork" /> : <div className="cover-art cover-empty"><Icon name="music" /></div>}
            <div className="track-info">
              <a className="current-title" href={current.url} target="_blank" rel="noopener noreferrer">{current.title}</a>
              <div className="track-subtitle">Added by {current.requesterName || current.requesterId}</div>
              <div className="track-source">{current.source}</div>
              <div className="progress-area"><div className="time-row"><span>{time(elapsed)}</span><span>{duration ? time(duration) : "Live"}</span></div><div className="progress-track"><div className="progress-fill" style={{ width: `${ratio}%` }} /></div></div>
            </div>
          </div>
        </> : <div className="music-empty"><div className="empty-icon"><Icon name="music" /></div><strong>{active ? "Nothing is playing" : "No active session"}</strong><span>{active ? "Add a song in the connected music channel." : "Start a music session in Discord to see it here."}</span></div>}

        {active && session.canControl ? <div className="transport">
          {(session.status === "paused" || (!current && session.queueLength > 0)) ? <button className="transport-primary" type="button" disabled={busy} onClick={() => control("start")}><Icon name="play" />{session.status === "paused" ? "Resume" : "Start"}</button> : null}
          {session.status === "playing" ? <button className="transport-button" type="button" disabled={busy} onClick={() => control("pause")}><Icon name="pause" />Pause</button> : null}
          <button className="transport-button" type="button" disabled={busy || !current} onClick={() => control("skip")}><Icon name="next" />Skip</button>
          <button className="transport-stop" type="button" disabled={busy} onClick={() => { if (window.confirm("Stop playback and disconnect the bot from voice?")) control("stop"); }}><Icon name="stop" />End session</button>
          {busy ? <span className="control-feedback">Updating player…</span> : null}
        </div> : active ? <p className="dj-note">Only the session DJ can control playback. Songs can still be queued in the connected music channel.</p> : null}
      </section>

      <section className="music-card queue-card">
        <div className="section-heading"><div><span className="section-kicker">UP NEXT</span><h2>Queue</h2></div><span className="queue-count">{session?.queueLength || 0} tracks</span></div>
        {!active ? <div className="queue-empty">The queue will appear when a session starts.</div> : session.queue?.length ? <ol className="queue-list">
          {session.queue.slice(0, 20).map((track, index) => <li className="queue-item" key={`${track.url}-${index}`}>
            <span className="queue-index">{String(index + 1).padStart(2, "0")}</span>
            {track.thumbnailUrl && /^https:\/\//i.test(track.thumbnailUrl) ? <img className="queue-art" src={track.thumbnailUrl} alt="" /> : <span className="queue-art queue-art-empty"><Icon name="music" /></span>}
            <span className="queue-track"><a href={track.url} target="_blank" rel="noopener noreferrer">{track.title}</a><small>Added by {track.requesterName || track.requesterId}</small></span>
            {track.durationSeconds ? <span className="queue-duration">{time(track.durationSeconds)}</span> : null}
          </li>)}
        </ol> : <div className="queue-empty">Nothing queued. Add a link in the connected music channel.</div>}
        {active && session.queueLength > 20 ? <div className="queue-more">Showing 20 of {session.queueLength} tracks</div> : null}
      </section>
    </div>
  </main>;
}

export default MusicDashboard;
