// Content script for NotebookLM pages (v20 - Robust Marker Injection)
// Injects explicit [N] markers into text selection to guarantee capture location

(function () {
  'use strict';

  let lastHoveredCitation = null;
  let lastHoverTime = 0;
  let citationMap = {};

  // --- 1. CLEANER ---
  function cleanTooltipText(text) {
    if (!text || text.length < 10) return null;
    let lines = text.split('\n').map(l => l.trim()).filter(l => l.length > 0);
    const garbageRegex = /^(delete|keep_pin|copy_all|thumb_up|thumb_down|more_vert|more_horiz|View source|Voir la source|Enregistrer dans|Les réponses|Guide sur)/i;
    lines = lines.filter(l => !garbageRegex.test(l));
    if (lines.length === 0) return null;

    // Safety net: if the title and quote were glued together ("Doc.pdfUsing the..."), split after the file extension
    if (lines.length >= 1) {
      const glued = lines[0].match(/^(.+?\.(?:pdf|docx?|txt|md|epub|pptx?|xlsx?|csv))(?=\S)(.+)$/i);
      if (glued) lines.splice(0, 1, glued[1], glued[2]);
    }

    let title = null, quote = null;
    if (lines.length > 1) {
      title = lines[0];
      quote = lines.slice(1).join('\n');
    } else {
      const single = lines[0];
      if (single.includes('http') || single.endsWith('.pdf')) title = single;
      else quote = single;
    }

    if (title && (title.length < 3 || /^(keep_pin|delete|copy|thumb|more_vert)/i.test(title))) title = null;
    // Fallback title from quote
    if (!title && quote) title = quote.substring(0, 40).replace(/\n/g, ' ') + "...";

    if (!quote && !title) return null;
    return { quote, title, timestamp: Date.now() };
  }

  // --- 2. CITATION HOVER & CAPTURE ---
  document.addEventListener('mouseover', (e) => {
    const target = e.target.closest ? e.target.closest('button, span, sup, a') : e.target;
    if (target) {
      const txt = target.textContent?.trim();
      if (txt && txt.match(/^[1-9][0-9]?$/)) {
        lastHoveredCitation = parseInt(txt);
        lastHoverTime = Date.now();
      }
    }
  }, true);

  const observer = new MutationObserver((mutations) => {
    if (!lastHoveredCitation || (Date.now() - lastHoverTime) > 1500) return;
    mutations.forEach(mutation => {
      mutation.addedNodes.forEach(node => {
        if (node.nodeType === Node.ELEMENT_NODE) {
          // innerText keeps line breaks between block elements, so the title and the quote stay separate
          const text = (node.innerText || node.textContent)?.trim();
          if (text && text.length > 20) {
            const isOverlay = node.matches('.cdk-overlay-pane, .mat-mdc-tooltip-surface, [class*="overlay"], [class*="popup"], [class*="tooltip"]');
            const hasOverlayChild = node.querySelector?.('.cdk-overlay-pane, [class*="tooltip"]');
            if (isOverlay || hasOverlayChild || node.clientHeight < 600) {
              const data = cleanTooltipText(text);
              if (data) {
                citationMap[lastHoveredCitation] = data;
                broadcastCapture(lastHoveredCitation, data);
              }
            }
          }
        }
      });
    });
  });
  observer.observe(document.body, { childList: true, subtree: true });

  function broadcastCapture(num, data) {
    if (!data) return;
    try { chrome.runtime.sendMessage({ action: 'tooltipCaptured', data: { num, title: data.title, quote: data.quote } }, () => { }); } catch (e) { }
  }


  // --- 3. ROBUST TEXT EXTRACTION ---
  function getRobustText() {
    const selection = window.getSelection();
    if (!selection || selection.rangeCount === 0 || selection.isCollapsed) return { text: '', citations: [] };

    const range = selection.getRangeAt(0);
    const container = range.commonAncestorContainer;

    // Clone the contents to manipulate without affecting page
    const fragment = range.cloneContents();

    // Find citation chips in the clone and replace them with text markers
    // Chips usually look like <button ...>1</button> or similar. 
    // We look for elements with single number text.
    const citations = [];

    // Remove Material icon ligatures (e.g. "more_horiz") that get copied as text
    const ICON_NAMES = /^(more_horiz|more_vert|keep_pin|content_copy|copy_all|thumb_up|thumb_down|delete|expand_more|expand_less|arrow_forward|close|add)$/;
    fragment.querySelectorAll('*').forEach(el => {
      const t = el.textContent?.trim();
      const cls = typeof el.className === 'string' ? el.className : '';
      if (el.children.length === 0 && t && (ICON_NAMES.test(t) || (/icon|symbol/i.test(cls) && /^[a-z]+(_[a-z]+)*$/.test(t)))) {
        el.remove();
      }
    });

    // Helper to walk tree
    const walker = document.createTreeWalker(fragment, NodeFilter.SHOW_ELEMENT);
    const nodesToReplace = [];

    while (walker.nextNode()) {
      const node = walker.currentNode;
      const text = node.textContent?.trim();
      if (text && text.match(/^[1-9][0-9]?$/)) {
        // It's a citation!
        const num = parseInt(text);
        if (!citations.includes(num)) citations.push(num);

        nodesToReplace.push({ node, num });
      }
    }

    // Perform replacement
    nodesToReplace.forEach(({ node, num }) => {
      const marker = document.createTextNode(`[${num}]`);
      if (node.parentNode) {
        node.parentNode.replaceChild(marker, node);
      }
    });

    return {
      text: (fragment.textContent || "").replace(/\b(more_horiz|more_vert|keep_pin|content_copy|copy_all|thumb_up|thumb_down)\b/g, '').replace(/[ \t]{2,}/g, ' ').trim(), // Now contains [1], [2] etc
      citations: citations.sort((a, b) => a - b)
    };
  }


  // --- 4. MESSAGE HANDLER ---
  chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
    if (request.action === 'getSelectedText') {
      const { text, citations } = getRobustText();

      let enrichedText = text;
      const sourcesForNotion = [];

      citations.forEach(num => {
        const data = citationMap[num];
        if (data) {
          let title = data.title || `Source ${num}`;
          try { title = decodeURIComponent(title); } catch (e) { }

          // Simple replace because we injected the brackets!
          if (title && !enrichedText.includes(`[${title}]`)) {
            enrichedText = enrichedText.split(`[${num}]`).join(`[${title}]`);
          }

          sourcesForNotion.push({
            number: num,
            title: title,
            quote: data.quote
          });
        }
      });

      sourcesForNotion.sort((a, b) => a.number - b.number);

      sendResponse({
        success: true,
        data: {
          originalText: text, // e.g "text [1] text"
          enrichedText: enrichedText, // e.g "text [Title] text"
          sources: sourcesForNotion,
          url: window.location.href,
          timestamp: new Date().toISOString()
        }
      });
    }
    return true;
  });

  console.log('[NotebookLM to Notion] Content script v20 (Robust Markers) loaded');
})();
