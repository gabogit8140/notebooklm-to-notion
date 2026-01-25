// Background service worker for Manifest V3
// Handles Notion API communication AND Floating Window Management

/**
 * Handle Extension Icon Click
 * Opens the popup in a detached floating window
 */
chrome.action.onClicked.addListener((tab) => {
    // Check if window already exists
    chrome.storage.local.get(['floatingWindowId'], async (result) => {
        if (result.floatingWindowId) {
            try {
                // Try to focus existing window
                await chrome.windows.update(result.floatingWindowId, { focused: true, drawAttention: true });
                return;
            } catch (e) {
                // Window probably closed, create new one
            }
        }

        // Create new floating window
        const width = 420;
        const height = 650;

        // Position it roughly near the top right, but not off screen
        // We can't easily get screen coords in SW, so we trust default or set a standard offset

        chrome.windows.create({
            url: 'popup.html',
            type: 'popup',
            width: width,
            height: height,
            focused: true
        }, (window) => {
            // Save ID
            chrome.storage.local.set({ floatingWindowId: window.id });
        });
    });
});

/**
 * Listen for messages from popup/content
 */
chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
    if (request.action === 'sendToNotion') {
        handleSendToNotion(request.data)
            .then(result => sendResponse(result))
            .catch(error => sendResponse({ success: false, error: error.message }));
        return true;
    }
});

/**
 * Format timestamp for page title (French format)
 */
function formatTimestamp(isoString) {
    const date = new Date(isoString || Date.now());
    const day = date.getDate().toString().padStart(2, '0');
    const month = (date.getMonth() + 1).toString().padStart(2, '0');
    const year = date.getFullYear();
    const hours = date.getHours().toString().padStart(2, '0');
    const minutes = date.getMinutes().toString().padStart(2, '0');
    return `${day}/${month}/${year} ${hours}:${minutes}`;
}

/**
 * Send content to Notion API - Create a sub-page inside parent page
 */
async function handleSendToNotion(data) {
    const { title, content, tags, sources, timestamp, notionToken, parentPageId } = data;

    if (!notionToken || !parentPageId) {
        throw new Error('Missing Notion credentials');
    }

    const horodatage = formatTimestamp(timestamp);
    const pageTitle = title ? `${horodatage} - ${title}` : horodatage;

    // Build page content blocks with toggle blocks for sources
    const children = buildContentBlocks(content, tags, sources);

    const response = await fetch('https://api.notion.com/v1/pages', {
        method: 'POST',
        headers: {
            'Authorization': `Bearer ${notionToken}`,
            'Content-Type': 'application/json',
            'Notion-Version': '2022-06-28'
        },
        body: JSON.stringify({
            parent: { page_id: parentPageId },
            properties: {
                title: {
                    title: [{ text: { content: pageTitle } }]
                }
            },
            children: children
        })
    });

    if (!response.ok) {
        const errorData = await response.json().catch(() => ({}));
        console.error('Notion API error:', errorData);

        if (response.status === 401) {
            throw new Error('Invalid Notion token.');
        } else if (response.status === 404) {
            throw new Error('Parent page not found.');
        } else if (response.status === 403) {
            throw new Error('Access denied. Share the page with your integration.');
        } else if (response.status === 400) {
            throw new Error(`Invalid request: ${errorData.message || 'Check configuration'}`);
        } else {
            throw new Error(`Notion API error: ${response.status}`);
        }
    }

    const result = await response.json();
    console.log('[NotebookLM to Notion] Page created:', result.url);

    return {
        success: true,
        pageUrl: result.url,
        pageId: result.id
    };
}

/**
 * Build Notion content blocks from text
 * Creates toggle blocks for sources
 */
function buildContentBlocks(content, tags, sources) {
    const blocks = [];

    // Add tags as callout if present
    if (tags && tags.length > 0) {
        blocks.push({
            object: 'block',
            type: 'callout',
            callout: {
                icon: { emoji: '🏷️' },
                color: 'blue_background',
                rich_text: [{
                    type: 'text',
                    text: { content: `Tags: ${tags.join(', ')}` },
                    annotations: { bold: true }
                }]
            }
        });
    }

    // Add main content paragraphs
    const paragraphs = content.split('\n\n').filter(p => p.trim());
    for (const paragraph of paragraphs) {
        const lines = paragraph.split('\n');
        for (const line of lines) {
            if (!line.trim()) continue;

            // Skip if this is the sources section we're adding separately
            if (line.includes('Sources référencées:')) continue;
            if (line.match(/^•\s*\[\d+\]/)) continue;
            if (line === '---') continue;

            blocks.push({
                object: 'block',
                type: 'paragraph',
                paragraph: {
                    rich_text: parseRichText(line)
                }
            });
        }
    }

    // Add sources section with toggle blocks
    if (sources && sources.length > 0) {
        // Add divider before sources
        blocks.push({
            object: 'block',
            type: 'divider',
            divider: {}
        });

        // Add sources heading
        blocks.push({
            object: 'block',
            type: 'heading_3',
            heading_3: {
                rich_text: [{
                    type: 'text',
                    text: { content: '📚 Sources référencées' },
                    annotations: { bold: true }
                }]
            }
        });

        // Add each source as a toggle block
        for (const source of sources) {
            const toggleBlock = {
                object: 'block',
                type: 'toggle',
                toggle: {
                    rich_text: [{
                        type: 'text',
                        text: { content: `[${source.number}] ${source.title}` },
                        annotations: { bold: true, color: 'blue' }
                    }],
                    children: []
                }
            };

            // Add quote as child of toggle if available
            if (source.quote && source.quote.length > 5) {
                // Split long quotes into chunks to avoid 2000 char limit blocks
                const chunks = source.quote.match(/.{1,1900}/g) || [source.quote];

                chunks.forEach(chunk => {
                    toggleBlock.toggle.children.push({
                        object: 'block',
                        type: 'quote',
                        quote: {
                            rich_text: [{
                                type: 'text',
                                text: { content: chunk },
                                annotations: { italic: true }
                            }]
                        }
                    });
                });
            } else {
                toggleBlock.toggle.children.push({
                    object: 'block',
                    type: 'paragraph',
                    paragraph: {
                        rich_text: [{
                            type: 'text',
                            text: { content: '(Aucune citation capturée)' },
                            annotations: { italic: true, color: 'gray' }
                        }]
                    }
                });
            }

            blocks.push(toggleBlock);
        }
    }

    return blocks;
}

/**
 * Parse text into Notion rich text format with citation highlighting
 */
function parseRichText(text) {
    const richText = [];
    const citationRegex = /\[([^\]]+)\]/g;
    let lastIndex = 0;
    let match;

    while ((match = citationRegex.exec(text)) !== null) {
        if (match.index > lastIndex) {
            richText.push({
                type: 'text',
                text: { content: text.substring(lastIndex, match.index) }
            });
        }

        richText.push({
            type: 'text',
            text: { content: match[0] },
            annotations: { bold: true, color: 'blue' }
        });

        lastIndex = match.index + match[0].length;
    }

    if (lastIndex < text.length) {
        richText.push({
            type: 'text',
            text: { content: text.substring(lastIndex) }
        });
    }

    if (richText.length === 0) {
        return [{ type: 'text', text: { content: text } }];
    }

    return richText;
}

console.log('[NotebookLM to Notion] Background service worker loaded');
