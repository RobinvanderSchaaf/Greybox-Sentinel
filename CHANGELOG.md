# Changelog

## 1.3.1

- Restored the Settings page loading status so its controls become visible after configuration loads.

## 1.3.0

- Rebuilt the Nexus dashboard shell and navigation around a simpler, consistent workspace.
- Reorganized all settings into expandable groups while keeping every existing feature available.
- Removed duplicate page styling and aligned the pages under one vibrant, minimal visual system.

## 1.2.1

- Removed boxed card surfaces and tile styling across Nexus pages; content now uses open sections and rows.

## 1.2.0

- Reworked the Nexus dashboard with a vibrant glass theme, shared navigation, and a professional sans-serif font.
- Removed the overview tile grid and shortened page guidance for quicker scanning.

## 1.1.1

- Wait for a published GitHub Release before announcing a version, so a tag cannot be marked as posted before its release notes are ready.
- Catch up published stable releases in version order after downtime, so intermediate updates are not skipped.

## 1.1.2

- Added a controlled Pi command panel in Nexus for updates, bot restart, service status, recent logs, and CPU temperature.
- Restricted elevated actions to the existing update and bot systemd units; the dashboard does not execute arbitrary shell commands.
- Added audit entries for update and restart actions and included update service output in the Pi log view.
- Documented the one-time Pi sudoers rule required for update and restart controls.
