# PromptShelf

**AI chat folders and a reusable prompt library, as a Chrome extension (Manifest V3).**
By Wild Canary, LLC.

PromptShelf organizes ChatGPT, Claude, and Grok chats into color-tagged folders, keeps a library of reusable prompts with `{{variable}}` placeholders, and searches everything instantly. Everything is stored locally in `chrome.storage.local`: no accounts, no analytics, no servers.

## Features

- **Save chats into folders.** Save the current chat from the toolbar popup or the side drawer on ChatGPT, Claude, and Grok. The platform, title, and link are detected automatically.
- **Folders.** Create, rename, color-tag, reorder, and delete folders.
- **Prompt library.** Create, edit, tag, favorite, and organize prompts. Prompts with `{{variable}}` placeholders ask you to fill in values before inserting.
- **Insert prompts.** Insert a saved prompt into the chat's message box; if the box can't be reached, the prompt is copied to the clipboard instead.
- **Search.** Search across saved chats, prompts, tags, and folders. Press `Ctrl+Shift+P` (`Cmd+Shift+P` on Mac) to jump to search.
- **Backup.** Export and import JSON backups (merge or replace).
- **Free and Pro.** Free allows 2 folders and 10 saved chats and prompts combined. Pro removes those limits and is unlocked by a `WC1.<payload>.<signature>` license key verified offline with Ed25519. Existing data is never deleted when a limit is reached.
- **Minimal permissions.** Only the `storage` permission, plus host access to the supported chat sites.

## Repository layout

```
extension/            Unpacked extension (load this folder in chrome://extensions)
  manifest.json
  config.js           License public key, checkout links, plan limits and terms
  background.js       Service worker (keyboard command, open manager tab)
  lib/core.js         Data model, folders, chats, prompts, variables, search, import/export
  lib/license.js      Offline WC1 Ed25519 license verification
  lib/storage.js      chrome.storage.local helpers and license status
  popup/              Toolbar popup
  content/            Side button and drawer on the supported chat sites
  manager/            Full-page manager (library, folders, backup, plan and settings)
  icons/              16/32/48/128 PNG icons
store/                Privacy policy and store graphics
web/                  Landing page and hosted privacy policy
scripts/              pack.mjs (ZIP builder), validate-manifest.mjs (MV3 checks), build-web.mjs
tests/                node:test unit tests
```

## Install for development

1. Open `chrome://extensions`.
2. Turn on **Developer mode**.
3. Click **Load unpacked** and select the `extension/` folder.

Requires Chrome 116 or later.

## Test, validate, and package

Requires Node.js 20 or later. There are no runtime dependencies.

```bash
npm test          # unit tests
npm run validate  # Manifest V3 validation
npm run pack      # test + validate + build release/promptshelf-v1.0.0.zip
npm run build:web # copy store/privacy.html to web/privacy/index.html
```

## License

[MIT](LICENSE) © 2026 Wild Canary, LLC

PromptShelf is an independent product by Wild Canary, LLC and is not affiliated with OpenAI, Anthropic, or xAI. ChatGPT, Claude, and Grok are trademarks of their respective owners.
