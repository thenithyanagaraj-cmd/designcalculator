# Hosting Guide

## Option 1: Self-Hosted Office Server (Recommended for 7–8 Team Members)

Runs with zero external packages using Node.js 22+ and built-in SQLite (`node:sqlite`):

1. On the shared office PC or internal VM, run:
   ```bash
   node server.js
   ```
   *(Optional environment variables: `PORT=8080`, `HOST=0.0.0.0`, `DB_PATH=./data/power_suite.db`)*
2. Find the host PC's LAN IP (`ipconfig getifaddr en0` on macOS, `ipconfig` on Windows).
3. Share `http://<office-pc-ip>:8080` with the team.
4. Click **Setup Admin** once to create the admin account, then click **Team Accounts** in the top bar to add individual logins for your 7–8 engineers.
5. **Backup**: Periodically back up `data/power_suite.db` (or use **Backup JSON** inside Saved Designs).

---

## Option 2: Static Hosting (No Shared Database)

If you deploy statically on GitHub Pages ([.github/workflows/pages.yml](.github/workflows/pages.yml)) or Netlify Drop, the calculators still run 100% client-side, falling back to browser `localStorage` per device.
