# Sample Tracker: setup from your Android phone

Your data is saved in a Google Sheet in your personal Drive. Firebase is not needed.
Use Chrome. Turn on menu (three dots) > **Desktop site** for script.google.com.

## 1. Create the Google script
1. Sign in to Chrome's web page as **jumandie.pieterse@gmail.com** (only that account, to avoid mix-ups).
2. Go to script.google.com and tap **New project**.
3. Delete what is in the editor and paste everything from `google-script.txt`.
4. Replace `CHANGE-ME` with a new password (10+ characters, not your Gmail password). Tap Save.
5. In the function list at the top choose **setup**, then tap **Run**.
6. Allow access. If Google says the app is not verified: **Advanced > Go to (your project)**.
   It is your own script. A sheet called **Sample Tracker data** now appears in your Drive.
7. **Deploy > New deployment**, type **Web app**.
   Execute as: **Me**. Who has access: **Anyone**. Tap **Deploy**.
8. Copy the **Web app URL** (it ends in `/exec`).

"Anyone" is needed so the app can reach the script. The script gives nothing out without your email and password.

## 2. Put the app on GitHub
1. Unzip `sample-tracker.zip`.
2. Open your `sample-tracker` repository (or create a new **public** one).
3. **Add file > Upload files**, choose all the unzipped files, **Commit changes**. This replaces older copies.
4. Open `config.js`, tap the pencil, paste the web app URL between the quotes, commit.
5. If not done yet: **Settings > Pages**, "Deploy from a branch", `main`, `/ (root)`, **Save**.
6. You can delete `firestore.rules` from the repository.

Do **not** upload `google-script.txt` with your password to GitHub.

## 3. Install on each of the 3 phones
1. Open `https://YOUR-USERNAME.github.io/sample-tracker/` in Chrome.
2. Menu > **Add to Home screen** / **Install app**.
3. Sign in with **mandy.pieterse@lightdeepearth.com** and the password from step 1.4.
4. On one phone, tap **Team** and type the three names.

The phones check for each other's changes every 30 seconds while the app is open.
If you ever change the script, use **Deploy > Manage deployments > edit > New version**, so the URL stays the same.
