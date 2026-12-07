// Popup script - handles UI interactions and communication
// v2.4 - Bad Data Deletion Fix & String ID Support

document.addEventListener('DOMContentLoaded', init);

// State
let currentData = null;
let tags = [];
let capturedSources = {};
let savedPages = [];
let currentTargetPageId = null;

// DOM Elements
const elements = {
    preview: null,
    tagsInput: null,
    tagsDisplay: null,
    pageTitle: null,
    sendBtn: null,
    refreshBtn: null,
    status: null,
    notionToken: null,
    pageSelector: null,
    pagesList: null,
    newPageName: null,
    newPageId: null,
    addPageBtn: null,
    managePagesLink: null,
    saveSettingsBtn: null,
    settingsStatus: null,
    tabBtns: null,
    sourceHistory: null
};

async function init() {
    cacheElements();
    setupEventListeners();
    await loadSettings();
    setTimeout(refreshSelection, 500);
}

function cacheElements() {
    elements.preview = document.getElementById('preview');
    elements.tagsInput = document.getElementById('tags-input');
    elements.tagsDisplay = document.getElementById('tags-display');
    elements.pageTitle = document.getElementById('page-title');
    elements.sendBtn = document.getElementById('send-btn');
    elements.refreshBtn = document.getElementById('refresh-btn');
    elements.status = document.getElementById('status');
    elements.notionToken = document.getElementById('notion-token');
    elements.pageSelector = document.getElementById('page-selector');
    elements.pagesList = document.getElementById('pages-list');
    elements.newPageName = document.getElementById('new-page-name');
    elements.newPageId = document.getElementById('new-page-id');
    elements.addPageBtn = document.getElementById('add-page-btn');
    elements.managePagesLink = document.getElementById('manage-pages-link');
    elements.saveSettingsBtn = document.getElementById('save-settings-btn');
    elements.settingsStatus = document.getElementById('settings-status');
    elements.tabBtns = document.querySelectorAll('.tab-btn');
    elements.sourceHistory = document.getElementById('source-history');
}

function setupEventListeners() {
    elements.refreshBtn.addEventListener('click', refreshSelection);
    elements.sendBtn.addEventListener('click', sendToNotion);
    elements.tagsInput.addEventListener('keydown', handleTagInput);
    elements.pageSelector.addEventListener('change', handlePageSelection);
    elements.saveSettingsBtn.addEventListener('click', saveToken);
    elements.addPageBtn.addEventListener('click', addNewPage);
    elements.managePagesLink.addEventListener('click', (e) => { e.preventDefault(); switchTab('settings-tab'); });
    elements.tabBtns.forEach(btn => btn.addEventListener('click', () => switchTab(btn.dataset.tab)));

    chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
        if (request.action === 'tooltipCaptured') handleCapturedSource(request.data);
    });

    elements.sourceHistory.addEventListener('click', (e) => {
        if (e.target.classList.contains('source-delete-btn')) {
            e.stopPropagation();
            // CHANGE: Use getAttribute to support string keys (handling "undefined" or bad Ids)
            const id = e.target.getAttribute('data-num');
            removeCapturedSource(id);
            return;
        }
        const item = e.target.closest('.captured-item');
        if (item) item.classList.toggle('expanded');
    });
}

function switchTab(tabId) {
    document.querySelectorAll('.tab-content').forEach(tab => tab.classList.remove('active'));
    document.querySelectorAll('.tab-btn').forEach(btn => btn.classList.remove('active'));
    document.getElementById(tabId).classList.add('active');
    document.querySelector(`[data-tab="${tabId}"]`).classList.add('active');
}

async function loadSettings() {
    try {
        const result = await chrome.storage.local.get(['notionToken', 'savedPages', 'lastPageId', 'parentPageId']);
        if (result.notionToken) elements.notionToken.value = result.notionToken;
        let pages = result.savedPages || [];
        if (pages.length === 0 && result.parentPageId) {
            pages.push({ name: 'Page Principale', id: result.parentPageId });
            await chrome.storage.local.set({ savedPages: pages });
        }
        savedPages = pages;
        renderPageSelector(result.lastPageId);
        renderPagesList();
    } catch (error) { console.error('Error loading settings:', error); }
}

function renderPageSelector(selectedId) {
    elements.pageSelector.innerHTML = '<option value="" disabled selected>Choisir une page...</option>';
    savedPages.forEach(page => {
        const option = document.createElement('option');
        option.value = page.id;
        option.textContent = page.name;
        elements.pageSelector.appendChild(option);
    });
    if (selectedId && savedPages.find(p => p.id === selectedId)) {
        elements.pageSelector.value = selectedId;
        currentTargetPageId = selectedId;
    } else if (savedPages.length === 1) {
        elements.pageSelector.value = savedPages[0].id;
        currentTargetPageId = savedPages[0].id;
    }
    updateSendButton();
}

function renderPagesList() {
    if (savedPages.length === 0) {
        elements.pagesList.innerHTML = '<div style="padding:8px; text-align:center; color:var(--text-secondary); font-size:12px;">Aucune page configurée.</div>';
        return;
    }
    elements.pagesList.innerHTML = savedPages.map((page, index) => `
        <div class="page-item">
            <div class="details"><span class="name">${escapeHtml(page.name)}</span><span class="id-preview">${page.id}</span></div>
            <div class="delete-btn" data-index="${index}" title="Supprimer">✕</div>
        </div>
    `).join('');
    elements.pagesList.querySelectorAll('.delete-btn').forEach(btn => btn.addEventListener('click', (e) => removePage(parseInt(e.target.dataset.index))));
}

async function addNewPage() {
    const name = elements.newPageName.value.trim();
    const id = elements.newPageId.value.trim().replace(/-/g, '');
    if (!name || !id) { showStatus(elements.settingsStatus, 'Nom et ID requis', 'error'); return; }
    if (id.length !== 32) { showStatus(elements.settingsStatus, 'ID invalide (32 chars)', 'error'); return; }
    savedPages.push({ name, id });
    await chrome.storage.local.set({ savedPages: savedPages });
    elements.newPageName.value = ''; elements.newPageId.value = '';
    renderPagesList(); renderPageSelector(id); showStatus(elements.settingsStatus, 'Page ajoutée !', 'success');
}

async function removePage(index) {
    if (confirm('Supprimer cette page ?')) {
        const removedId = savedPages[index].id;
        savedPages.splice(index, 1);
        await chrome.storage.local.set({ savedPages: savedPages });
        renderPagesList();
        if (currentTargetPageId === removedId) { currentTargetPageId = null; renderPageSelector(null); } else { renderPageSelector(currentTargetPageId); }
    }
}

async function handlePageSelection(e) {
    currentTargetPageId = e.target.value;
    await chrome.storage.local.set({ lastPageId: currentTargetPageId });
    updateSendButton();
}

async function saveToken() {
    const token = elements.notionToken.value.trim();
    if (!token) { showStatus(elements.settingsStatus, 'Token requis', 'error'); return; }
    await chrome.storage.local.set({ notionToken: token });
    showStatus(elements.settingsStatus, 'Token enregistré !', 'success');
    updateSendButton();
}

// --- Source Management ---

function handleCapturedSource(data) {
    // Safety check: Don't add if num is missing
    if (data.num === undefined || data.num === null) return;

    if (!capturedSources[data.num]) {
        capturedSources[data.num] = { ...data };
        renderCapturedSources();
    } else {
        if (!capturedSources[data.num].quote && data.quote) {
            capturedSources[data.num] = { ...data };
            renderCapturedSources();
        }
    }
}

function removeCapturedSource(id) {
    // Determine key type (int or string)
    let key = id;
    if (capturedSources[key] === undefined && capturedSources[parseInt(key)] !== undefined) {
        key = parseInt(key);
    }

    if (capturedSources[key]) {
        delete capturedSources[key];
        renderCapturedSources();
        const latestEnriched = enrichText(currentData?.originalText || '', capturedSources);
        if (currentData) {
            currentData.enrichedText = latestEnriched.text;
            displayPreview(currentData);
        }
    }
}

function renderCapturedSources() {
    const keys = Object.keys(capturedSources);
    if (keys.length === 0) {
        elements.sourceHistory.innerHTML = '<em class="placeholder">Survolez les citations pour les capturer...</em>';
        return;
    }

    // Sort logic handling bad keys gracefully
    const sortedKeys = keys.sort((a, b) => (parseInt(a) || 0) - (parseInt(b) || 0));

    elements.sourceHistory.innerHTML = sortedKeys.map(key => {
        const item = capturedSources[key];
        const displayNum = item.num !== undefined ? item.num : '?';
        return `
        <div class="captured-item" title="Click to see quote">
            <div class="item-header">
                <span class="num">[${displayNum}]</span>
                <span class="title">${escapeHtml(item.title || '(Sans Titre)')}</span>
                <span class="tick">✓</span>
                <span class="source-delete-btn" data-num="${key}" title="Supprimer source">✕</span>
            </div>
            <div class="item-quote">
                ${item.quote ? escapeHtml(item.quote) : '<em>(Titre seul)</em>'}
            </div>
        </div>
    `}).join('');
}

async function findNotebookLMTab() {
    const tabs = await chrome.tabs.query({ url: ["*://notebook.google.com/*", "*://notebooklm.google.com/*"] });
    return tabs.length > 0 ? (tabs.find(t => t.active) || tabs[0]) : null;
}

async function refreshSelection() {
    elements.refreshBtn.disabled = true;
    elements.refreshBtn.textContent = '⏳ Loading...';
    try {
        const tab = await findNotebookLMTab();
        if (!tab) { elements.preview.innerHTML = '<p class="placeholder">⚠️ Gemini Notebook introuvable.</p>'; currentData = null; updateSendButton(); return; }

        try { await chrome.scripting.executeScript({ target: { tabId: tab.id }, files: ['content.js'] }); } catch (e) { }

        const response = await chrome.tabs.sendMessage(tab.id, { action: 'getSelectedText' });

        if (response?.success && response.data) {
            currentData = response.data;
            if (response.data.sources) {
                response.data.sources.forEach(s => {
                    handleCapturedSource(s); // Use strict adder
                });
                renderCapturedSources();
            }
            const latestEnriched = enrichText(currentData.originalText, capturedSources);
            currentData.enrichedText = latestEnriched.text;
            displayPreview(currentData);
        } else {
            elements.preview.innerHTML = '<p class="placeholder">Sélectionnez du texte...</p>';
        }
    } catch (error) { elements.preview.innerHTML = '<p class="placeholder">⚠️ Erreur de connexion.</p>'; currentData = null; }
    finally { elements.refreshBtn.disabled = false; elements.refreshBtn.textContent = '🔄 Rafraîchir la sélection'; updateSendButton(); }
}

function enrichText(originalText, sourcesMap) {
    if (!originalText) return { text: '', sources: [] };
    let text = originalText;
    const sourcesList = [];
    // Sort descending by number to safe replace
    // Filter out bad keys not numbers
    const sortedNums = Object.keys(sourcesMap)
        .map(Number)
        .filter(n => !isNaN(n))
        .sort((a, b) => b - a);

    sortedNums.forEach(num => {
        const src = sourcesMap[num];
        const title = src.title || `Source ${num}`;
        const displayNum = num; // Assumed valid

        const regex = new RegExp(`(^|[\\s(])(${displayNum})(?=[\\s.,;)]|$)`, 'g');
        if (regex.test(text)) text = text.replace(regex, `$1[${title}]`);

        const markerRegex = new RegExp(`\\[${displayNum}\\]`, 'g');
        if (markerRegex.test(text) && !text.includes(`[${title}]`)) {
            text = text.replace(markerRegex, `[${title}]`);
        }

        sourcesList.push({ number: num, title: title, quote: src.quote || null });
    });
    sourcesList.sort((a, b) => a.number - b.number);
    return { text, sources: sourcesList };
}

function displayPreview(data) {
    let html = escapeHtml(data.enrichedText);
    html = html.replace(/\[([^\]]+)\]/g, '<span class="citation">[$1]</span>');
    elements.preview.innerHTML = `<p>${html}</p>`;
}

function handleTagInput(e) {
    if (e.key === 'Enter' || e.key === ',') {
        e.preventDefault();
        const value = elements.tagsInput.value.trim().replace(/,/g, '');
        if (value && !tags.includes(value)) { tags.push(value); renderTags(); }
        elements.tagsInput.value = '';
    }
}

function renderTags() {
    elements.tagsDisplay.innerHTML = tags.map((tag, i) => `
    <span class="tag">${escapeHtml(tag)}<span class="remove-tag" data-index="${i}">✕</span></span>
  `).join('');
    elements.tagsDisplay.querySelectorAll('.remove-tag').forEach(btn => btn.addEventListener('click', (e) => { tags.splice(e.target.dataset.index, 1); renderTags(); }));
}

async function updateSendButton() {
    const hasToken = elements.notionToken.value.trim().length > 0;
    const hasPage = currentTargetPageId !== null;
    const hasData = currentData && currentData.originalText;

    elements.sendBtn.disabled = !(hasToken && hasPage && hasData);
    if (!hasToken) elements.sendBtn.textContent = '⚠️ Configurer Token';
    else if (!hasPage) elements.sendBtn.textContent = '⚠️ Choisir Page Cible';
    else if (!hasData) elements.sendBtn.textContent = '⚠️ Sélectionner Texte';
    else elements.sendBtn.textContent = '📤 Envoyer à Notion';
}

async function sendToNotion() {
    const pendingTag = elements.tagsInput.value.trim().replace(/,/g, '');
    if (pendingTag && !tags.includes(pendingTag)) tags.push(pendingTag);
    if (!currentData || !currentData.originalText) return;

    elements.sendBtn.disabled = true;
    elements.sendBtn.innerHTML = '<span class="spinner"></span> Envoi...';
    showStatus(elements.status, 'Envoi en cours...', 'loading');

    const processed = enrichText(currentData.originalText, capturedSources);

    try {
        const pageTitle = elements.pageTitle.value.trim() || processed.text.split('\n')[0].substring(0, 50);
        const response = await chrome.runtime.sendMessage({
            action: 'sendToNotion',
            data: {
                title: pageTitle,
                content: processed.text,
                tags: tags,
                sources: processed.sources,
                timestamp: currentData.timestamp,
                notionToken: elements.notionToken.value.trim(),
                parentPageId: currentTargetPageId
            }
        });

        if (response?.success) {
            showStatus(elements.status, '✓ Envoyé à Notion!', 'success');
            currentData = null;
            tags = [];
            capturedSources = {};
            renderTags();
            renderCapturedSources();
            elements.pageTitle.value = '';
            elements.preview.innerHTML = '<p class="placeholder">✓ Envoyé ! Suivant...</p>';
        } else {
            throw new Error(response?.error || 'Unknown error');
        }
    } catch (error) {
        console.error('Error sending:', error);
        showStatus(elements.status, `❌ Erreur: ${error.message}`, 'error');
    } finally {
        updateSendButton();
    }
}

function showStatus(element, message, type) {
    element.textContent = message;
    element.className = `status ${type}`;
    if (type === 'success') setTimeout(() => element.classList.add('hidden'), 3000);
}

function escapeHtml(text) {
    const div = document.createElement('div');
    div.textContent = text;
    return div.innerHTML;
}
