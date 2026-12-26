# Shelf Expression

A beautiful, animated bookshelf for your website. Show off up to 48 books you love on a Vitsoe-style shelf, an IKEA Billy bookcase, a dark walnut Athenaeum library bookcase, Ledge floating wood shelves or a minimal gallery, in light or dark. Click a cover and it lifts off the shelf, flies to the center and shows its synopsis and a Goodreads link. Page through with the arrow keys or, on a phone, a swipe that follows your finger.

Built with React, TypeScript, Tailwind CSS and Vite. It's a fully static site, so it's fast, free to host and has no database.

## Make it yours

### 1. Get your own copy

Click **Use this template**, then **Create a new repository** at the top of this page. Clone your new repo and install:

```bash
npm install
npm run dev
```

Open the address it prints (usually http://localhost:5173).

### 2. Set your site details

Open the editor with **Cmd+Shift+U** (Mac) or **Ctrl+Shift+U** (Windows and Linux) and tap **Site details**. Fill in your site name, heading, the line under it and your menu links. **Save** writes them into `content/site.ts` for you. Your GitHub repo is filled in automatically.

### 3. Choose a look

In the editor, below the book grid, are two switches. Pick one of each:

- **Shelf:** **Vitsoe**, a 606-style shelf with slim aluminum tracks and off-white steel shelves, where a hovered book leans from a corner and lifts as if you're picking it off the shelf. **Billy**, IKEA's classic white bookcase (black-brown in dark mode), two units side by side on a computer and one on a phone, with books a size smaller in its roomy compartments. **Athenaeum**, a Georgian library bookcase in dark walnut, after the old London club library, with a crown cornice, fluted posts and forest green leather edging on each shelf, laid out like Billy. **Ledge**, floating oak shelves on a plain wall (walnut in dark mode), one plank per row with its ends tucked back to the wall. Or **Minimal**, covers on a flat background that grow slightly on hover.
- **Mode:** **Light**, **Dark** (a near-black page, with a graphite shelf on a charcoal wall), or **Auto**, which follows each visitor's device setting.
- **Wear:** **New**, **Light** or **Well-loved**. New is a glossy paperback straight from the shop. The others look read and handled, with spine creases, rubbed edges, soft corners and a little fading. Each book gets its own wear, and it always looks the same. Share Studio has the same choice for images, starting from the shelf's setting.

They're saved in `content/books.json` as `useVitsoeShelf` (`true` or `false`) plus `shelf: "billy"`, `"athenaeum"` or `"ledge"` for those shelves, `colorMode` (`light`, `dark` or `auto`) and `wear` (`light` or `heavy`, left out means new).

### 4. Add your books

Open the editor with **Cmd+Shift+U** on a Mac or **Ctrl+Shift+U** on Windows and Linux. On a phone or tablet, tap the big heading five times. The same keystroke closes it.

1. Tap **Add book**, then type the title and author. The editor searches **Apple Books, Google Books and OpenLibrary** at once.
2. Pick the right book. The title, author, year, ISBN, synopsis and **Goodreads page** fill in.
   - **Have a Goodreads library?** Tap the arrow next to **Add book** and choose **Import from Goodreads**. On Goodreads, open [Import and export](https://www.goodreads.com/review/import), tap **Export Library** and download the .csv file. Choose it in the editor, pick books from any of your shelves (newest read first), and they're added with their covers and synopses. Imported books show a **New** badge so you can check them over. The file stays on your device.
3. Choose a cover. They're sorted sharpest first and labeled with their size. Anything too small to look crisp is flagged *Low-res*. You can also upload your own.
4. Tap a book to edit it, and drag its number to reorder. Each book also has **Share** and **Remove**.
5. Tap **Add decoration** to put a cactus, snow globe, figure, speaker, film camera, trophy or reed diffuser on the shelf, or a **Photo frame** with any photo you choose. It takes a slot like a book, stands at its real size next to your paperbacks, and moves and removes the same way. To use your own, choose **Upload your own**, pick a PNG with a transparent background, and set how tall it stands next to a paperback. They look best used sparingly, to fill an empty spot at the end of the bottom or top shelf. Decorations show on the **Vitsoe**, **Billy**, **Athenaeum** and **Ledge** shelves, not the **Minimal** one.
6. Choose how visitors see your books with **Sort**: **Manual** (your own order), **Year** (newest or oldest first), **Title** (ignoring "The" and "A"), **Author** (by surname, like a bookshop) or **Random** (a new order every visit). Decorations stay where you put them, and the editor's list always keeps your own order, so you can switch back to Manual at any time.
7. Tap **Save** at the top. Covers are already in `content/covers/`, and Save writes your books, look and share footer into `content/books.json`.

### 5. Publish

When you're happy with it, commit and push your repo to GitHub. Then pick a host. Both have free plans:

- **Vercel:** go to [vercel.com/new](https://vercel.com/new), import your repo and tap **Deploy**.
- **Netlify:** go to [app.netlify.com/start](https://app.netlify.com/start), choose **GitHub**, pick your repo and tap **Deploy**.

You don't need to change any settings. The build command (`npm run build`) and output folder (`dist`) fill themselves in, from `netlify.toml` on Netlify. From then on, every push to `main` goes live.

The site is fully static. Covers are saved in your repo, so it never depends on other websites at runtime. The Goodreads lookup and cover fetching on the live site use two small functions, which run on both Vercel and Netlify. Any other static host works too, but there, add books locally with `npm run dev`.

From then on, you can also edit right on your live site. The editor first asks for a GitHub key that can write to your repo. Make one at GitHub → Settings → Developer settings → [Fine-grained tokens](https://github.com/settings/personal-access-tokens/new). Choose **only your shelf's repo**, and give it **Contents: Read and write**. Add **Deployments: Read-only** to follow the build of a test preview. The key stays on that device, and anyone else who finds the editor can't get past this step.

On the live site, **Publish** takes the place of Save. It commits your books and covers to GitHub, and your host rebuilds the site. To try changes first, choose **Test preview** next to Publish. That sends them to the `editor-test` branch, for a preview. Vercel builds it by itself. On Netlify, turn it on once: go to **Site configuration → Build & deploy → Continuous deployment → Branches and deploy contexts**, set **Branch deploys** to **Let me add individual branches**, and add `editor-test`. Until you publish, your changes are kept on the device as a draft, which you can restore or discard the next time you open the editor. **Site details** saves straight to your live site too, and the old copy-and-paste tools sit under **Advanced: load or copy books.json** at the bottom.

### 6. Share your favorites

Tap **Create image** in the editor, or **Share** on a book. Pick up to 12 books in the order you want them, then tap **Next**. Share Studio fills the screen with a live preview. Drag the thumbnails to reorder or tap their X to drop one. You can choose:

- **Sizes:** Story (9:16), Post (4:5) and Square.
- **Layouts:** Grid, with optional titles, Shelf (Vitsoe, Billy, Athenaeum or Ledge, the shelves from your site, or Stack, Fan and Still Life, picked from a menu; Still Life has four lights: low sun, soft, window and neon), or Feature, aligned left or centered, with an optional synopsis. Feature with several books makes a carousel, one slide per book.
- **Backgrounds:** Paper, White, Dark, a color taken from a cover (use the arrows beside the Cover swatch to choose which book), or any color you pick with Custom.
- **Text:** an optional heading, and a footer line such as your website. The footer is remembered, and saved with your books when you publish.
- **Add just for sharing:** tap **Add** at the end of the thumbnails to bring in a book that isn't on your shelf (search for it, flip through the covers found, and check the synopsis; **Copy** and **Paste** let you shorten it in an AI app and bring it back) or a decoration, including your own transparent PNG. These show with a dashed outline. They stay while you go back and forth to pick more books, and go when you close Share Studio. They're never saved, published or exported. You can even tap **Next** with nothing picked and build a set from scratch.
- **Carousel:** with more than one book, turn on **Add a slide for each book**. After the main image, each book gets its own feature slide, all on one background (each book's own cover color, Paper, White, Dark, or a custom color), with or without its synopsis. Decorations stay in the main image. Use the dots under the preview to look through the slides.

On an iPhone, **Share** opens the share sheet, so you can save the image to Photos or post it straight to Instagram. Elsewhere, it downloads. A carousel's **Save images** shows every slide in order, each with its own **Save** button, plus **Share all** (or, on a computer, **Download all** as a zip).

### 7. Host it yourself, without GitHub

You don't need GitHub, Vercel or Netlify to have a shelf. In the editor, tap **Export site** (under *Host it yourself*). Fill in your site name, link, heading, the line under it (`{count}` becomes the number of books) and up to five menu links, then tap **Download**.

You get a zip with a complete website: your books, every cover, and your shelf style, mode and share footer. If you export from your own computer (`npm run dev`), the editor also saves your books, look and share footer into `content/books.json`, and the site details into `content/site.ts`. Next time you run it, everything is just as you left it. Unzip it and upload the folder to any web host, such as Netlify Drop, Cloudflare Pages, Neocities or your own server. Put it at the top of an address (like `books.example.com`), not in a subfolder.

Turn on **Include the editor** to edit on that site later. It opens the same way (the keystroke or five taps), with no key and no Publish. Make your changes, tap **Export site** again, and upload the new folder over the old one. On a plain host, some covers can't be fetched from book sites, but uploading your own image always works.

**Guest mode.** Anyone who finds the editor on your site can tap **Continue as guest** to try it, make share images or create a static site. Nothing is ever published. To turn that off, untick **Let visitors try the editor** in **Site details**. Then the editor only opens with your GitHub key.

### 8. Keep it up to date

When a new version of Shelf Expression comes out, the editor on your live site shows a card saying so. Tap **See what's new** to read what changed, then:

- **Preview first** puts the new version on a branch called `shelf-update`. Vercel and Netlify build a preview of it, and the editor links to it when it's ready. Happy? Tap **Make it live**.
- **Update** makes it live straight away.

Your books, covers, site details, README and `.env` are never touched. Only the app's own files change. If you've edited any of those yourself, the editor lists them before replacing them, and your old versions stay in GitHub's history. The editor's footer shows which version you have.

This works for copies made from version 3.9.0 or later. For an older copy, make a fresh one from this template and copy your `content` folder across, once.

## Optional API keys

Everything works without keys. Add these to a `.env` file in the project folder to unlock extras:

| Variable | What it does |
|----------|--------------|
| `VITE_GOOGLE_BOOKS_API_KEY` | Raises Google Books' rate limits for search and covers. |
| `VITE_OPENROUTER_API_KEY` | Adds a **Summarize** button to the editor that tightens long synopses using an [OpenRouter](https://openrouter.ai/keys) model. Local only. |

> **Important:** anything starting with `VITE_` ends up in the JavaScript visitors download. Never add `VITE_OPENROUTER_API_KEY` to your host. Keep it in your local `.env`, which isn't committed. To use the Google Books key on your live site, add it under **Environment variables** in your Vercel or Netlify project settings, then redeploy. Restrict it to your domain and the Books API in Google Cloud Console.

## Book fields

`content/books.json` holds your books in shelf order. Each one looks like this:

| Field | Description |
|-------|-------------|
| `id` | Position on the shelf, as a string (`"1"`, `"2"`…). |
| `isbn` | Used to find covers and to name the saved cover file. |
| `title`, `author`, `year` | Shown in the detail view. |
| `synopsis` | Short description shown in the detail view. |
| `gr` | Goodreads book ID, used for the "View on Goodreads" link. |
| `coverUrl` | The saved cover, such as `/covers/9780441478125.jpg`. |

Up to four settings sit alongside the books: `useVitsoeShelf` (with `shelf: "billy"`, `"athenaeum"` or `"ledge"` for those shelves), `colorMode` (`light`, `dark` or `auto`, left out means light), `wear` (`light` or `heavy`, left out means new), and `share.footer` (the footer line on share images).

## How it's put together

```
content/site.ts           Your site name, heading, menu, GitHub repo and guest mode (Site details in the editor writes it)
content/books.json        Your books, shelf style, mode and share footer
content/covers/           Saved cover images (served at /covers/)
digital_bookshelf.tsx     The shelf, animations and detail view
src/AdminGate.tsx         Asks for a GitHub key before the editor opens on the live site
src/UpdateTool.tsx        The editor
src/exportSite.ts         Export site: zips the site with your books inside
src/StaticSitePanel.tsx   The Export site sheet (site details and Download)
src/SiteDetailsPanel.tsx  The Site details sheet: saves to content/site.ts, or to GitHub on the live site
src/shelfData.ts          Reads your books and site details (or a static site's own copy)
src/publish.ts            Publishing to GitHub, drafts and deploy status
src/share/                Share images: drawing and the share studio
src/bookSearch.ts         Apple Books / Google Books / OpenLibrary search
api/, server/lookup.ts    Goodreads and cover lookups (Vercel functions, and the dev server)
netlify/, netlify.toml    The same lookups and settings for Netlify
scripts/measure-covers.ts Measures saved covers at build time
vite.config.ts            Local-only helpers for the editor (saving covers and books)
```

Fonts (DM Serif Text, Google Sans Flex, Newsreader and Barlow Condensed) are self-hosted, so no requests go to Google.

## Full site or exported zip?

Both look identical to visitors. The difference is how you edit them.

| | Full site (GitHub + Vercel or Netlify) | Exported zip (any host) |
|---|---|---|
| Where your books live | `content/` in your repo, with history | Baked into the zip's `index.html` |
| Editing | The editor, unlocked with your GitHub key | The editor, if you included it, with no key |
| Going live | **Publish**, or **Test preview** first | **Export site** again and upload the new folder |
| Unsaved changes | Kept as a draft on your device | Lost unless you export |
| Book search | Works | Mostly works |
| Goodreads lookup and fetching covers | Works | Not on a plain host. Uploading your own cover always works |
| Where it can sit | Any address your host gives it | The top of an address, not a subfolder |

Choose the full site if you'll update often. The zip suits a shelf you set and forget, or anyone who'd rather skip GitHub.

## Credits

Made by Brandon Lee ([sangsara.net](https://sangsara.net)). Free for non-commercial use under the [PolyForm Noncommercial License 1.0.0](LICENSE): use it, change it and share it for your own shelf, a hobby, a school or a charity, but not to make money. Versions up to 3.18.0 were released under the MIT License.
