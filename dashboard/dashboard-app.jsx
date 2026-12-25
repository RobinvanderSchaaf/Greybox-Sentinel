import React from "react";
import { createRoot } from "react-dom/client";
import MusicDashboard from "./music-app.jsx";

const navigation = [
  { label: "Nexus", links: [["Overview", "/"]] },
  { label: "Operations", links: [["Moderation", "/moderation"], ["Members", "/members"], ["Suggestions", "/suggestions"], ["Community", "/community"], ["Music", "/music"]] },
  { label: "Control", links: [["Audit history", "/audit"], ["Settings", "/settings"]] },
];

function DashboardNavigation() {
  const currentPath = window.location.pathname;
  const activePath = /^\/members\/\d{17,20}$/.test(currentPath) ? "/members" : currentPath;
  return <>
    <a className="brand" href="/" aria-label="Greybox Nexus home"><img className="brand-logo" src="/greybox-logo.png" alt="" /><span>GREYBOX NEXUS</span></a>
    <nav className="nav" aria-label="Main navigation">
      {navigation.map((section) => <section className="nav-section" key={section.label}>
        <div className="nav-label">{section.label}</div>
        {section.links.map(([label, href]) => <a className={`nav-link${activePath === href ? " active" : ""}`} href={href} key={href} aria-current={activePath === href ? "page" : undefined}>
          {label}
        </a>)}
      </section>)}
    </nav>
    <div className="side-note">GREYBOX STUDIOS<br />Sentinel control plane</div>
  </>;
}

const mount = document.getElementById("dashboardSidebar");
if (mount) createRoot(mount).render(<DashboardNavigation />);
const musicMount = document.getElementById("musicRoot");
if (musicMount) createRoot(musicMount).render(<MusicDashboard />);
