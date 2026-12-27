# AJAIRA
Connect. Express. Discover. Enjoy. A social network built with HTML, CSS, vanilla JavaScript, Express, Socket.IO and MySQL 8.

## Change the pictures and developer details
- Pictures (logo, home photo, developer photo, log in and sign up art): replace the files in `frontend/assets/images/`, keeping the same names. See `HOW TO CHANGE IMAGES.txt` there.
- Developer name, role, text and links: edit `frontend/js/developer.js`.

## Run it on your computer
**Windows shortcut:** install Node.js and MySQL 8 (steps 1 and 2), extract the zip, then double-click `start.bat`.

1. Install **Node.js** (LTS, 20 or newer) from nodejs.org.
2. Install **MySQL 8** (Windows: MySQL Installer, choose "Server only", and remember the root password).
3. Unzip the project, open a terminal **inside the `ajaira` folder**, then run:
```
npm install
npm run setup
npm start
```
4. Open http://localhost:4000 and log in as `nusrat` / `Demo1234!`, or register your own account.

**Super admin (your computer only):** log in on the normal log in page as `superadmin` / `Admin1234!`. Admins open in the admin panel; "Use as a member" goes to the normal site. Change the password in Settings.

Stop the server with Ctrl+C. Next time only `npm start` is needed.

- Without Cloudinary and Brevo keys, uploads are saved to `backend/uploads` and emails (verify, reset) print in the terminal.
- **Admin panel:** register, run `npm run create-admin -- yourusername`, then open http://localhost:4000/admin.
- **On your phone** (same Wi-Fi): open `http://YOUR-COMPUTER-IP:4000` (find the IP with `ipconfig` on Windows, `ifconfig` on Mac). Allow Node.js through the firewall if asked.
- **Test chat:** use a normal window and a private window, logged in as two different accounts.

| Problem | Fix |
|---|---|
| `npm` is not recognised | Reinstall Node.js, then open a new terminal |
| "MySQL is not running" | Windows: Services, start MySQL80 |
| "Wrong MySQL password" | Run `npm run setup` again |
| Port 4000 already in use | Set `PORT=4001` and `APP_URL=http://localhost:4001` in `.env` |
| PowerShell blocks `npm` scripts | Use Command Prompt instead |

## Tests
Create an empty database for tests (it is wiped on each run), then:
```bash
TEST_DATABASE_URL=mysql://ajaira:choose-a-password@127.0.0.1:3306/ajaira_test npm test
```

## Deploy
1. Push this folder to GitHub.
2. **Railway:** add MySQL and copy its public connection URL.
3. **Cloudinary** and **Brevo:** create accounts, get `CLOUDINARY_URL`, an API key and a verified sender address.
4. **Render:** New > Blueprint (uses `render.yaml`). Set `DATABASE_URL`, `APP_URL` (your Netlify URL, no trailing slash), `CLOUDINARY_URL`, `BREVO_API_KEY`, `MAIL_FROM`. If Railway requires TLS, set `DB_SSL=true`. If login fails with a public key error, set `DB_ALLOW_KEY_RETRIEVAL=true` together with `DB_SSL=true`.
5. **Netlify:** import the repo (uses `netlify.toml`) and set `RENDER_URL` to the Render address.
6. Run `npm run smoke -- https://your-site.netlify.app` with `SMOKE_USER` and `SMOKE_PASSWORD` set, then test chat in two browsers.

## Before real users
- Try a large video upload through Netlify: its proxy has time limits. Lower the 30 MB limit if it fails.
- `TRUST_PROXY=2` assumes Netlify then Render. Confirm rate limits see real visitor addresses.
- Put your operator name and contact address in the legal pages and `frontend/js/config.js`, and have the policies reviewed.

## Layout
`backend/` (routes, controllers, services, middleware, sockets, validators, scripts, tests), `frontend/`, `database/`, `docs/` (API and decisions).
