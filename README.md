# Infogentechnix website

Static company website for Infogentechnix: plain HTML pages in a shared dark theme (`css/dark.css`, plus `css/tw.css` and `css/pages.css` for the inner pages). Each page carries its own header and footer; shared behaviour is in `js/site.js`, social links and the WhatsApp number in `js/site-settings.js` (the homepage keeps its own copy in `index.html`), and form delivery in `js/forms.js`. The 3D hero scenes are `js/scene3d.js` (source in `tools/`).

Deploy by uploading the files in this folder to the web host's `public_html`.

## Photo gallery

`gallery.html` shows a timeline of photos. Photos can be added two ways:

- **Upload page (on Vercel):** sign in at `/gallery-admin` with the admin password, fill in the event details, pick photos and publish. Photos are resized in the browser and stored in the project's Vercel Blob store. The page is not linked anywhere and is marked noindex.
- **By hand:** add entries to `js/gallery-data.js` and put the photos in `assets/gallery/`. This also works on plain hosting such as Bluehost, where the upload page does not exist.

The upload page needs these Vercel environment variables (Project → Settings → Environment Variables), never committed to git:

| Variable | What it is |
| --- | --- |
| `BLOB_READ_WRITE_TOKEN` | Added automatically when a Vercel Blob store is connected to the project (Storage → Blob). |
| `GALLERY_ADMIN_PASSWORD` | The password for `/gallery-admin`, at least 12 characters. |
| `GALLERY_SESSION_SECRET` | A random string of at least 32 characters used to sign the sign-in cookie. Changing it signs everyone out. |

Sign-in is limited to 5 wrong attempts per 15 minutes for each IP address and function instance. For a limit across all instances, add a Vercel Firewall rate-limit rule for the path `/api/admin`.

## Tech news (Insights page)

The News section on `insights.html` lists technology and cyber security news, newest first, with Australia / World filters. Stories come from two places, merged together:

- **`data/news.json`:** edit by hand (works on any host, including Bluehost). Instructions are at the top of the file.
- **News admin page (on Vercel):** sign in at `/news-admin` with the same password as `/gallery-admin`, fill in the headline, a summary in your own words, the link to the original article, the source, the date, where (Australia or World) and the topic, then publish. Items are stored in the project's Vercel Blob store (`news/items.json`) and served by `api/news.js`. The page is not linked anywhere and is marked noindex.

Each story links out to its original source. Write headlines and summaries in your own words; do not copy whole articles.
