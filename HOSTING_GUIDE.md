# 🌐 How to Host the Power Supply Calculator Suite for Free

This guide provides step-by-step instructions to host the Power Supply Design Calculator Suite **100% for free**, so your employees can access it anytime from their phones, tablets, and laptops.

---

## ⚡ Option Comparison

| Method | Setup Time | Cost | Cold Start Delay | Best For |
| :--- | :---: | :---: | :---: | :--- |
| **1. Netlify Drop (Recommended)** | **30 seconds** | **$0 / Free Forever** | **0 ms (Instant)** | **Easiest, no code/terminal, 1-click drag & drop** |
| **2. GitHub Pages** | **2 minutes** | **$0 / Free Forever** | **0 ms (Instant)** | **Free permanent company URL with git tracking** |
| **3. Render.com Web Service** | **3 minutes** | **$0 / Free** | ~50s on first open | **Running the Python backend in the cloud** |
| **4. Office Wi-Fi / Local Network** | **10 seconds** | **$0** | **0 ms** | **Internal office use with zero cloud exposure** |
| **5. Cloudflare Tunnel** | **1 minute** | **$0** | **0 ms** | **Secure HTTPS link directly from your office PC** |

---

## 🚀 Option 1: Netlify Drop (Easiest & Fastest — 30 Seconds)

Because the web application contains a complete **built-in calculation engine in [`index.html`](file:///Users/niyu/Downloads/power%20calculator/index.html)**, it can run statically in the browser with **zero backend servers**, **zero maintenance**, and **instant loading speed**.

### Steps:
1. Open your browser and go to **[app.netlify.com/drop](https://app.netlify.com/drop)** (sign up for a free account if not already logged in).
2. Create a small folder (e.g. `power-calculator-web`) and put [`index.html`](file:///Users/niyu/Downloads/power%20calculator/index.html) inside it.
3. Drag and drop the folder onto the Netlify Drop page.
4. **Done!** Netlify will instantly give you a live HTTPS link (e.g., `https://brave-curie-12345.netlify.app`).
5. *(Optional)* Click **Site configuration** → **Change site name** to customize your link to something like:
   `https://acdc-power-calculator.netlify.app`
6. Share this link with your employees via Slack, Teams, email, or WhatsApp. They can add it to their phone home screen as a web app!

---

## 🐙 Option 2: GitHub Pages (100% Free Forever)

If you already use GitHub or want a permanent company URL:

### Steps:
1. Go to [github.com/new](https://github.com/new) and create a free public or private repository (e.g. `power-calculator`).
2. Upload [`index.html`](file:///Users/niyu/Downloads/power%20calculator/index.html) to the root of the repository (or push this entire project folder with `git push`).
3. In your GitHub repository:
   - Click **Settings** (top tab).
   - In the left sidebar, click **Pages**.
   - Under **Build and deployment** → **Branch**, select `main` (or `master`) and folder `/ (root)`.
   - Click **Save**.
4. Within 1 minute, GitHub will give you your free live URL:
   `https://<your-username>.github.io/power-calculator/`

---

## ☁️ Option 3: Render.com (Free Python Web Service)

If you prefer having the full Python web server ([`web_app.py`](file:///Users/niyu/Downloads/power%20calculator/web_app.py)) running in the cloud:

All required configuration files are already set up in this repository:
- [`requirements.txt`](file:///Users/niyu/Downloads/power%20calculator/requirements.txt)
- [`Procfile`](file:///Users/niyu/Downloads/power%20calculator/Procfile)
- [`render.yaml`](file:///Users/niyu/Downloads/power%20calculator/render.yaml)

### Steps:
1. Push this project folder to a GitHub repository.
2. Go to **[dashboard.render.com](https://dashboard.render.com)** (sign in with GitHub).
3. Click **New +** → **Web Service**.
4. Select your GitHub repository.
5. Render will automatically detect the settings:
   - **Environment**: `Python 3`
   - **Build Command**: `pip install -r requirements.txt` (or leave empty)
   - **Start Command**: `python3 web_app.py`
   - **Instance Type**: `Free`
6. Click **Create Web Service**.
7. In ~1 minute, your app will be live at `https://your-app-name.onrender.com`.

> [!NOTE]
> On Render's free tier, the server sleeps after 15 minutes of inactivity and takes ~30–50 seconds to wake up on the first visit. For instant response with 0 delay, **Option 1 (Netlify Drop)** or **Option 2 (GitHub Pages)** is recommended!

---

## 🏢 Option 4: Local Office Wi-Fi (No Internet/Cloud Required)

If your employees are working in the same office or connected to the same company Wi-Fi network, you can host it directly from your computer:

### Steps:
1. Run the local server on your computer:
   ```bash
   python3 run.py
   ```
2. Find your computer's local IP address:
   - **On Mac**: Open Terminal and run:
     ```bash
     ipconfig getifaddr en0
     ```
     *(Example output: `192.168.1.45`)*
   - **On Windows**: Open Command Prompt and run:
     ```cmd
     ipconfig
     ```
     *(Look for "IPv4 Address", e.g., `192.168.1.45`)*
3. Give your employees the link:
   ```text
   http://192.168.1.45:8080
   ```
   Any employee connected to the office Wi-Fi can open this link from their mobile phone or PC browser.

---

## 🛡️ Option 5: Free Cloudflare Tunnel (Office Server with Public HTTPS)

If you run `python3 run.py` on an office PC and want employees outside the office to access it securely over HTTPS for free:

1. Download the free Cloudflare Tunnel tool:
   - **Mac**: `brew install cloudflared`
   - **Windows**: `winget install --id Cloudflare.cloudflared`
2. Run:
   ```bash
   cloudflared tunnel --url http://localhost:8080
   ```
3. Cloudflare will output a free, encrypted HTTPS URL like:
   `https://random-words-1234.trycloudflare.com`
4. Anyone with this link can access the calculator from anywhere in the world!

---

## 📱 Mobile Experience for Employees

Once hosted:
- Employees can open the link in **Safari (iOS)** or **Chrome (Android)**.
- Tap **Share** (iOS) or the **Three Dots menu** (Android) → **"Add to Home Screen"**.
- The calculator will now function like a dedicated native mobile app on their phone with responsive layouts, touch-friendly inputs, and full calculation reports.

---

## 💾 Saved Calculations & History (Built-in $0 Storage)

Every employee can save their custom project calculations:
- Click **"💾 Save Design"** to give the calculation a project name (e.g. *"54V 1.2kW Telecom Project"*).
- Click **"📜 History"** at any time (today, tomorrow, next week) to see all past calculations.
- Click **"📂 Load This Design"** to instantly restore all specifications and recalculate.
- **Auto-Draft Recovery**: If a user accidentally closes the tab or their device reboots, their active draft is automatically restored on their next visit.
- **Export Formats**: Employees can export clean **Microsoft Word reports (`.docx`)**, **Excel spreadsheets (`.csv`)**, or raw backup files (`.json`) with a single click.
- **Zero Cost**: Stored locally in the browser with `localStorage` — requires **no databases, no accounts, and 0 charges forever**.

