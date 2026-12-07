# Gemini Notebook (formerly NotebookLM) to Notion - Chrome Extension

Capture selected text from NotebookLM, automatically replace citation numbers with document titles, add tags, and send to Notion as sub-pages.

## Features

- 📝 **Text Capture**: Select text with citations like `[1]`, `[2]` in Gemini Notebook
- 🔄 **Citation Replacement**: Automatically replaces `[x]` with actual document titles
- 🏷️ **Tag Support**: Add custom tags to organize your notes
- 📤 **Notion Integration**: Creates sub-pages with timestamps inside your parent page

## Installation

### 1. Load Extension in Chrome

1. Open Chrome and navigate to `chrome://extensions/`
2. Enable **Developer mode** (toggle in top right)
3. Click **Load unpacked**
4. Select this folder: `notebooklm-to-notion`
5. Pin the extension to your toolbar

### 2. Set Up Notion Integration

1. Go to [notion.so/my-integrations](https://www.notion.so/my-integrations)
2. Click **New integration**
3. Name it (e.g., "NotebookLM Capture")
4. Copy the **Internal Integration Token**

### 3. Create Your Parent Page

1. Create a page in Notion called **"NotebookLM sources"** (or any name you want)
2. Share this page with your integration:
   - Click `...` → `Connections` → Add your integration
3. Get the **Page ID**:
   - Click "Share" → "Copy link"
   - URL looks like: `notion.so/Page-Name-abc123def456...`
   - Copy the **32-character ID** at the end (remove dashes)

### 4. Configure Extension

1. Click the extension icon in Chrome
2. Go to ⚙️ Settings tab
3. Paste your Notion Token and Page ID
4. Click **Save Settings**

## Usage

1. Open [notebook.google.com](https://notebook.google.com) (formerly notebooklm.google.com)
2. Load sources and start a conversation
3. Select text containing citations (e.g., "According to the research [1]...")
4. Click the extension icon
5. Click **🔄 Refresh Selection** to capture the text
6. Add tags (press Enter after each tag)
7. Optionally set a custom note title
8. Click **📤 Send to Notion**

Notes are created as sub-pages with format: **DD/MM/YYYY HH:MM - Your Title**

## Troubleshooting

| Issue | Solution |
|-------|----------|
| "Please open Gemini Notebook first" | Make sure Gemini Notebook is the active tab |
| "Invalid Notion token" | Regenerate your integration token |
| "Parent page not found" | Verify Page ID and ensure integration has access |
| "Access denied" | Share your page with the integration |

## File Structure

```
notebooklm-to-notion/
├── manifest.json      # Extension configuration
├── popup.html         # Popup UI
├── popup.js           # Popup logic
├── content.js         # DOM scraping & text processing
├── background.js      # Notion API calls
├── styles.css         # Popup styling
├── icons/             # Extension icons
└── README.md          # This file
```

## License

Personal use only.
