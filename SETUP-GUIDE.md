# BlocklyDuino Classroom: Setup Guide

When you're done, students open a web page, build a program with blocks, and click **Upload**. The code is compiled on your own small cloud server and sent to the Arduino over USB through Chrome. They don't need an account, an extension or any installed software.

You can do the whole setup in a web browser, even on a Chromebook. Plan on about 45 minutes. Do it at home on your own network and with your **personal** Google account, because school accounts usually can't create cloud projects.

```
 Student's Chromebook / PC (Chrome)                     Internet
┌───────────────────────────────────┐         ┌────────────────────────────┐
│ BlocklyDuino page (GitHub Pages)  │──code──▶│ Compile server (Cloud Run) │
│                                   │◀──.hex──│ arduino-cli + libraries    │
│ Upload over USB (Web Serial) ─┐   │         └────────────────────────────┘
└───────────────────────────────┼───┘
                                ▼
                          Arduino Uno
```

There are three parts:

1. **Compile server**: Google Cloud Run (free tier)
2. **Website**: GitHub Pages (free)
3. **School check**: test on a student device, and ask IT to allow two web addresses if needed

---

## Part 1: Compile server (Google Cloud Run)

### 1.1 Create a Google Cloud project
1. Go to **https://console.cloud.google.com** and sign in with your personal Google account.
2. Accept the terms. At the top, click the project picker, choose **New Project**, name it `blocklyduino`, and click **Create**.
3. Google asks you to set up **billing** with a card. Cloud Run's free tier covers a classroom easily (2 million requests a month), but Google requires a card on file.
4. Set a spending alert so nothing can surprise you. Go to **Billing**, then **Budgets & alerts**, then **Create budget**. Set the amount to **$1** and keep the email alerts on.

> Expected cost: $0 for compiling. Storing the server image (about 1 GB) may cost a few cents a month.

### 1.2 Open Cloud Shell and upload the project
1. In the Cloud Console, click the **Cloud Shell** icon (`>_`) at the top right. A terminal opens at the bottom of the page.
2. In the Cloud Shell toolbar, click the **⋮** menu, choose **Upload**, and pick `blocklyduino-classroom.zip`.
3. Type these commands, pressing Enter after each:
   ```bash
   unzip blocklyduino-classroom.zip
   cd blocklyduino-classroom/server
   ```

### 1.3 Deploy the server
Paste this whole command and press Enter:
```bash
gcloud run deploy blocklyduino-compiler \
  --source . \
  --region us-central1 \
  --allow-unauthenticated \
  --memory 1Gi --cpu 1 \
  --concurrency 4 --max-instances 4 \
  --timeout 120 \
  --set-env-vars MAX_PARALLEL=2
```
- If it asks to **enable APIs** (Cloud Run, Cloud Build, Artifact Registry), type `y`.
- If it asks to **create an Artifact Registry repository**, type `y`.
- The first build takes **5–10 minutes**. During the build, the server compiles a test program for every library and every BlocklyDuino block that uses one. If a library is missing, the build stops and names it.
- When it finishes, it prints a **Service URL** like
  `https://blocklyduino-compiler-abc123xyz-uc.a.run.app`. **Copy it**, because you'll need it in Part 2.

### 1.4 Check it works
Open the Service URL in a new browser tab. You should see text starting with
`{"ok":true,"service":"BlocklyDuino Classroom compile server"...` followed by the list of installed libraries.

---

## Part 2: Website (GitHub Pages)

### 2.1 Put your server address in the settings file
Still in Cloud Shell:
```bash
cd ~/blocklyduino-classroom
cloudshell edit web/config.js
```
An editor opens. Replace `PASTE-YOUR-COMPILE-SERVER-ADDRESS-HERE` with your Service URL. Keep the quotes and leave off the slash at the end. The file saves automatically.

### 2.2 Create a GitHub account and publish
1. If you don't have one, create a free account at **https://github.com**.
2. Back in Cloud Shell, sign in to GitHub:
   ```bash
   gh auth login
   ```
   Choose **GitHub.com**, then **HTTPS**, then **Login with a web browser**, and follow the code it shows.
3. Publish the project:
   ```bash
   cd ~/blocklyduino-classroom
   git init -b main
   git add .
   git commit -m "BlocklyDuino Classroom"
   gh repo create blocklyduino-classroom --public --source=. --push
   ```
4. On GitHub, open your new repository and go to **Settings**, then **Pages**. Under **Source**, choose **GitHub Actions**.
5. Go to the **Actions** tab. The "Publish website" job runs. If it hasn't started, click it and choose **Run workflow**. After about a minute your site is live at:
   **`https://YOUR-GITHUB-NAME.github.io/blocklyduino-classroom/`**

### 2.3 Lock the server to your website (recommended)
This stops other websites from using your compile server. In Cloud Shell:
```bash
gcloud run services update blocklyduino-compiler --region us-central1 \
  --update-env-vars ALLOWED_ORIGINS=https://YOUR-GITHUB-NAME.github.io
```
(Use only the `https://name.github.io` part, without the `/blocklyduino-classroom` path.)

### 2.4 Try it at home
1. Open your site in **Chrome** and plug in an Arduino Uno.
2. Drag in "put the LEDs on the card to logic HIGH", a delay, "LOW", and another delay.
3. Click **Upload** (the arrow-out icon). Chrome shows a list of USB devices. Pick the Arduino and click **Connect**.
4. The status shows *Compiling…*, then *Uploading*, then **Uploaded!**, and the board's LED blinks.

---

## Part 3: At school

### 3.1 Test on a student Chromebook
Open the site and click the **✓ Verify** button.

| What you see | What it means |
|---|---|
| "Compiled OK" | Everything works. Try an Upload with a board. |
| The page itself won't load | The filter blocks `github.io`. Ask IT (see 3.2). |
| "Could not reach the compile server" | The filter blocks your `run.app` address. Ask IT. |
| "USB access is blocked on this computer" | The Chrome serial policy is off. Ask IT. |
| Chrome's USB list is empty | Check the cable (some are charge-only) and try another USB port. |

### 3.2 Message for IT (copy and edit)
> Hi, I'd like to use a free, browser-based Arduino programming tool with my students. Nothing gets installed; it runs in Chrome. Could you please:
> 1. Allow these two web addresses through the web filter:
>    - `https://YOUR-GITHUB-NAME.github.io` (the editor page)
>    - `https://blocklyduino-compiler-….run.app` (my compile server)
> 2. Make sure the Chrome **Web Serial** setting lets this site ask for USB access. In the Google Admin console this is the **"Serial API"** setting. The policy names are `DefaultSerialGuardSetting` (should not be set to "Do not allow") or `SerialAskForUrls` with `https://YOUR-GITHUB-NAME.github.io` added.
>
> Students pick the board from Chrome's own device prompt each time. Thank you!

### 3.3 Classroom tips
- **Boards**: browser upload works for **Uno, Nano (new and old bootloader), Mini, Pro Mini and LilyPad**. Mega, Leonardo, Micro and the newer Uno R4 can still use **Verify**, but they need the Arduino IDE to upload.
- **Clone boards with a CH340 USB chip** work on Chromebooks. On Windows they need the CH340 driver, which Windows Update usually installs automatically.
- **Serial Monitor**: click the magnifier icon or the **Serial Monitor** button in the bottom panel. The speed must match the program (BlocklyDuino uses 9600). Close it before using the board in another tab.
- **Shortcuts**: Ctrl+U uploads and Ctrl+R verifies, the same as in the Arduino IDE.
- **Editing the C++**: the code panel on the right shows the generated C++. Students can type in it directly, and Verify/Upload will use their edited code. Moving blocks afterwards regenerates the code and replaces the hand edits.
- **If an upload fails**: unplug the board, plug it back in, and try again. If it keeps failing, press the board's RESET button just as "Connecting…" appears.

---

## Adding a library later
1. Edit `server/libraries.txt` and add the library's exact name from the Arduino Library Manager on its own line.
2. Optionally, add a small test sketch to `server/test/` (copy one of the existing files).
3. Redeploy from Cloud Shell:
   ```bash
   cd ~/blocklyduino-classroom/server
   gcloud run deploy blocklyduino-compiler --source . --region us-central1
   ```

## Changing the default board or serial speed
Edit `web/config.js`, then publish from Cloud Shell:
```bash
cd ~/blocklyduino-classroom && git commit -am "settings" && git push
```

## Plan B: Render instead of Google Cloud
Use this if you'd rather not put a card on Google Cloud. Render's free plan works the same way, but the server **sleeps after 15 minutes** and takes about a minute to wake up, so open the page before class starts.
1. Sign up at **https://render.com** with your GitHub account.
2. Click **New**, then **Blueprint**, pick your `blocklyduino-classroom` repository, and click **Apply**. It uses `render.yaml`.
3. When it's live, copy its address (`https://blocklyduino-compiler-xxxx.onrender.com`) into `web/config.js` and push (see above).

## Running the server on any computer (optional)
Anything that runs Docker works:
```bash
cd server
docker build -t blocklyduino-compiler .
docker run -p 8080:8080 blocklyduino-compiler
```
