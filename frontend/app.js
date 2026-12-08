(function () {
  'use strict';

  const STORAGE_KEY = 'kanon_history_v1';
  const SIDEBAR_KEY = 'kanon_sidebar_collapsed';
  const MAX_HISTORY = 12;

  const RULE_PACKS = [
    {
      id: 'standard',
      lens: 'All Visitors',
      name: 'Standard Discoverability',
      rulesCount: 7,
      summary: 'Balances site access, page readability, brand recognition, and visitor flow.'
    },
    {
      id: 'commerce',
      lens: 'Product Buyers',
      name: 'Product & Storefront',
      rulesCount: 7,
      summary: 'Emphasizes pricing consistency, product clarity, and buyer conversion paths.'
    },
    {
      id: 'editorial',
      lens: 'Editorial Readers',
      name: 'Editorial & Portfolio',
      rulesCount: 7,
      summary: 'Focuses on reading hierarchy, author attribution, and distraction-free layout.'
    },
    {
      id: 'docs',
      lens: 'Docs & Guides',
      name: 'Documentation & Guides',
      rulesCount: 7,
      summary: 'Prioritizes direct answerability, structured headings, and clean reference links.'
    }
  ];

  const SKILL_CATALOG = [
    {
      name: 'Site Access & Visibility',
      layer: 'Access Layer',
      purpose: 'Checks whether search and answer engines can reach your public pages without blocks.'
    },
    {
      name: 'Page Readability',
      layer: 'Content Layer',
      purpose: 'Compares raw page text against dynamic scripts so key copy is never hidden from readers.'
    },
    {
      name: 'Brand Identity & Context',
      layer: 'Identity Layer',
      purpose: 'Verifies clear brand naming and machine-readable identity signals across the page.'
    },
    {
      name: 'External Recognition & Freshness',
      layer: 'Authority Layer',
      purpose: 'Cross-checks public brand recognition and recency across independent web sources.'
    },
    {
      name: 'Visitor Experience & Flow',
      layer: 'Engagement Layer',
      purpose: 'Evaluates above-the-fold clarity, primary calls to action, and intrusive overlays.'
    },
    {
      name: 'Structured Content Signals',
      layer: 'Metadata Layer',
      purpose: 'Reviews FAQs, breadcrumbs, social previews, canonical links, and sitemap freshness.'
    },
    {
      name: 'Unified Index Scoring',
      layer: 'Scoring Layer',
      purpose: 'Normalizes all signals into a single 0–100 index and prioritizes actionable fixes.'
    }
  ];

  const PHASE_COPY = [
    'Checking site access and visibility rules...',
    'Reading page structure and content clarity...',
    'Verifying public brand recognition and freshness...',
    'Reviewing visitor experience and assembling index...'
  ];

  let activePack = RULE_PACKS[0];
  let activeHistoryUrl = null;
  let currentReport = null;
  let currentFilter = 'all';
  let historyQuery = '';
  let activeEventSource = null;
  let activeAbortController = null;
  let timerInterval = null;
  let evalStartTime = 0;
  let lastLoggedStep = -1;
  let historyItems = loadHistory();

  // DOM References
  const appShell = document.getElementById('app-shell');
  const sidebarCollapseBtn = document.getElementById('sidebar-collapse-btn');
  const sidebarExpandBtn = document.getElementById('sidebar-expand-btn');
  const sidebarSearchBtn = document.getElementById('sidebar-search-btn');
  const sidebarSearchWrap = document.getElementById('sidebar-search-wrap');
  const sidebarSearchInput = document.getElementById('sidebar-search-input');

  const viewEvaluator = document.getElementById('view-evaluator');
  const viewResult = document.getElementById('view-result');
  const viewMarketplace = document.getElementById('view-marketplace');

  const linkForm = document.getElementById('link-form');
  const linkInput = document.getElementById('link-input');
  const inputError = document.getElementById('input-error');

  const miniAccessWindow = document.getElementById('mini-access-window');
  const miniAccessUrl = document.getElementById('mini-access-url');
  const miniAccessTimer = document.getElementById('mini-access-timer');
  const miniAccessLog = document.getElementById('mini-access-log');
  const progressTrack = document.getElementById('progress-track');
  const progressBar = document.getElementById('progress-bar');
  const progressStatus = document.getElementById('progress-status-text');
  const progressSteps = document.getElementById('progress-steps');

  const resultUrl = document.getElementById('result-url');
  const resultPackTag = document.getElementById('result-pack-tag');
  const resultScore = document.getElementById('result-score');
  const scoreArc = document.getElementById('score-arc');
  const resultBand = document.getElementById('result-band');
  const resultSummary = document.getElementById('result-summary');
  const resultAiPreview = document.getElementById('result-ai-preview');
  const signalPillars = document.getElementById('signal-pillars');

  const toggleRulesBtn = document.getElementById('toggle-rules-btn');
  const toggleRulesLabel = document.getElementById('toggle-rules-label');
  const toggleRulesIcon = document.getElementById('toggle-rules-icon');
  const resultRulesPanel = document.getElementById('result-rules-panel');
  const resultRulesList = document.getElementById('result-rules-list');

  const historyList = document.getElementById('history-list');
  const historyEmpty = document.getElementById('history-empty');
  const marketplaceGrid = document.getElementById('marketplace-grid');
  const skillsGrid = document.getElementById('skills-grid');

  // Sidebar open/close state
  function setSidebarCollapsed(collapsed) {
    appShell.classList.toggle('sidebar-collapsed', collapsed);
    sidebarCollapseBtn.setAttribute('aria-expanded', String(!collapsed));
    try {
      localStorage.setItem(SIDEBAR_KEY, collapsed ? '1' : '0');
    } catch (_) {
      // Ignore storage errors
    }
  }

  function initSidebarState() {
    try {
      const saved = localStorage.getItem(SIDEBAR_KEY);
      if (saved === '1') {
        setSidebarCollapsed(true);
      }
    } catch (_) {
      // Default open
    }
  }

  function loadHistory() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch (_) {
      return [];
    }
  }

  function saveHistory() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(historyItems.slice(0, MAX_HISTORY)));
    } catch (_) {
      // Ignore storage quota errors
    }
  }

  function showView(target) {
    [viewEvaluator, viewResult, viewMarketplace].forEach((el) => {
      el.classList.add('hidden');
      el.classList.remove('is-active');
    });
    target.classList.remove('hidden');
    target.classList.add('is-active');

    const headerMarketplaceBtn = document.getElementById('header-marketplace-btn');
    if (headerMarketplaceBtn) {
      headerMarketplaceBtn.classList.toggle('hidden', target === viewMarketplace);
    }
  }

  function normalizeTargetUrl(raw) {
    const trimmed = raw.trim();
    if (!trimmed) return '';
    if (/^https?:\/\//i.test(trimmed)) return trimmed;
    return 'https://' + trimmed;
  }

  function displayHost(rawUrl) {
    return String(rawUrl || '')
      .trim()
      .replace(/^https?:\/\//i, '')
      .replace(/^www\./i, '')
      .replace(/\/+$/, '');
  }

  function isValidAddress(raw) {
    const cleaned = raw.trim();
    if (!cleaned || !cleaned.includes('.')) return false;
    try {
      const parsed = new URL(normalizeTargetUrl(cleaned));
      return Boolean(parsed.hostname && parsed.hostname.includes('.'));
    } catch (_) {
      return false;
    }
  }

  function setActiveLens(packId) {
    const found = RULE_PACKS.find((p) => p.id === packId);
    if (!found) return;
    activePack = found;
    document.querySelectorAll('.lens-pill').forEach((pill) => {
      const match = pill.getAttribute('data-lens-id') === packId;
      pill.classList.toggle('is-active', match);
    });
  }

  function stopTimer() {
    if (timerInterval) {
      clearInterval(timerInterval);
      timerInterval = null;
    }
  }

  function startTimer() {
    stopTimer();
    evalStartTime = performance.now();
    miniAccessTimer.textContent = '0.0s';
    timerInterval = setInterval(() => {
      const elapsed = ((performance.now() - evalStartTime) / 1000).toFixed(1);
      miniAccessTimer.textContent = `${elapsed}s`;
    }, 100);
  }

  function appendAccessLog(message) {
    const elapsed = evalStartTime ? ((performance.now() - evalStartTime) / 1000).toFixed(1) : '0.0';
    const li = document.createElement('li');
    li.className = 'mini-log-entry';

    const msgSpan = document.createElement('span');
    msgSpan.textContent = message;

    const timeSpan = document.createElement('span');
    timeSpan.className = 'mini-log-time tabular-nums';
    timeSpan.textContent = `+${elapsed}s`;

    li.appendChild(msgSpan);
    li.appendChild(timeSpan);
    miniAccessLog.appendChild(li);
    miniAccessLog.scrollTop = miniAccessLog.scrollHeight;
  }

  function cancelActiveEvaluation() {
    if (activeEventSource) {
      activeEventSource.close();
      activeEventSource = null;
    }
    if (activeAbortController) {
      activeAbortController.abort();
      activeAbortController = null;
    }
    stopTimer();
    miniAccessWindow.classList.add('hidden');
  }

  function updateProgressStep(stepIndex, customLabel) {
    const clamped = Math.max(0, Math.min(3, Number(stepIndex) || 0));
    const pct = [18, 46, 74, 92][clamped];
    progressBar.style.width = pct + '%';
    progressTrack.setAttribute('aria-valuenow', String(pct));
    const label = customLabel || PHASE_COPY[clamped];
    progressStatus.textContent = label;

    progressSteps.querySelectorAll('.mini-step').forEach((li) => {
      const idx = Number(li.getAttribute('data-step'));
      li.classList.toggle('is-done', idx < clamped);
      li.classList.toggle('is-current', idx === clamped);
    });

    if (clamped > lastLoggedStep) {
      lastLoggedStep = clamped;
      appendAccessLog(label);
    }
  }

  function computeScoreFromReport(report) {
    if (typeof report.ai_readiness_score === 'number') {
      return report.ai_readiness_score;
    }
    const s = report.summary || {};
    const penalty =
      (Number(s.critical) || 0) * 20 +
      (Number(s.high) || 0) * 8 +
      (Number(s.medium) || 0) * 3 +
      (Number(s.low) || 0) * 1;
    return Math.max(0, 100 - penalty);
  }

  function bandForScore(score, report) {
    if (report && report.score_band) return report.score_band;
    if (score >= 80) return 'Excellent';
    if (score >= 60) return 'Good';
    if (score >= 40) return 'Fair';
    return 'Poor';
  }

  function buildPlainVerdict(score, band, summary) {
    const critical = Number(summary.critical) || 0;
    const high = Number(summary.high) || 0;
    if (band === 'Excellent') {
      return 'Strong site clarity and structure make this link easy for external systems to read, cite, and recommend to visitors.';
    }
    if (band === 'Good') {
      return 'Solid foundation overall. Addressing a few targeted visibility or visitor-flow gaps will improve how often external systems surface this page.';
    }
    if (band === 'Fair') {
      return `Visitors can reach the page, but ${critical + high || 'several'} notable barriers limit off-site citation and post-click clarity.`;
    }
    return 'Significant access, readability, or engagement barriers prevent external systems from reliably indexing and recommending this link.';
  }

  function buildCorroborationSummary(report) {
    const cw = report.cross_web_corroboration || {};
    const brand = cw.brand_name || displayHost(report.site);
    const recognized = cw.wikidata_entity_found
      ? `${brand} is recognized in public knowledge graphs`
      : `${brand} has limited public knowledge-graph recognition`;
    const yearNote = cw.offsite_year_max
      ? `Latest external reference observed from ${cw.offsite_year_max}.`
      : 'No recent external publication date was detected.';
    return `${recognized}. ${yearNote}`;
  }

  function classifyPillar(finding) {
    const ref = `${finding.id || ''} ${finding.check_ref || ''} ${finding.title || ''}`.toLowerCase();
    if (ref.includes('robot') || ref.includes('waf') || ref.includes('crawl') || ref.includes('llms') || ref.includes('redirect') || ref.includes('ttfb')) {
      return 'access';
    }
    if (ref.includes('render') || ref.includes('hydrat') || ref.includes('csr') || ref.includes('dom') || ref.includes('visual')) {
      return 'readability';
    }
    if (ref.includes('entity') || ref.includes('schema') || ref.includes('sameas') || ref.includes('wikidata') || ref.includes('corrobor') || ref.includes('fresh')) {
      return 'identity';
    }
    return 'experience';
  }

  function renderSignalPillars(findings) {
    const counts = {
      access: { label: 'Site Access', issues: 0 },
      readability: { label: 'Readability', issues: 0 },
      identity: { label: 'Brand Identity', issues: 0 },
      experience: { label: 'Visitor Flow', issues: 0 }
    };

    findings.forEach((f) => {
      if (f.type === 'proactive') return;
      const key = classifyPillar(f);
      counts[key].issues += 1;
    });

    signalPillars.innerHTML = '';
    Object.values(counts).forEach((pillar) => {
      const cell = document.createElement('div');
      cell.className = 'pillar-cell';

      const name = document.createElement('span');
      name.className = 'pillar-name';
      name.textContent = pillar.label;

      const status = document.createElement('span');
      status.className = 'pillar-status' + (pillar.issues > 0 ? ' is-warn' : '');
      status.textContent = pillar.issues === 0 ? 'Clear' : `${pillar.issues} ${pillar.issues === 1 ? 'note' : 'notes'}`;

      cell.appendChild(name);
      cell.appendChild(status);
      signalPillars.appendChild(cell);
    });
  }

  function friendlyPriorityLabel(finding) {
    if (finding.type === 'proactive') return 'Strength';
    const sev = (finding.severity || 'medium').toLowerCase();
    if (sev === 'critical') return 'Critical';
    if (sev === 'high') return 'High priority';
    if (sev === 'medium') return 'Moderate';
    return 'Minor';
  }

  function renderFindingsList() {
    if (!currentReport) return;
    const all = Array.isArray(currentReport.findings) ? currentReport.findings : [];
    const filtered = all.filter((f) => {
      if (currentFilter === 'attention') return f.type !== 'proactive';
      if (currentFilter === 'positive') return f.type === 'proactive';
      return true;
    });

    resultRulesList.innerHTML = '';
    if (filtered.length === 0) {
      const emptyLi = document.createElement('li');
      emptyLi.className = 'finding-row';
      const msg = document.createElement('p');
      msg.className = 'finding-action';
      msg.textContent = 'No items in this category for the current page.';
      emptyLi.appendChild(msg);
      resultRulesList.appendChild(emptyLi);
      return;
    }

    filtered.forEach((f) => {
      const li = document.createElement('li');
      li.className = 'finding-row';

      const top = document.createElement('div');
      top.className = 'finding-top';

      const title = document.createElement('span');
      title.className = 'finding-title';
      title.textContent = f.title || 'Evaluation signal';

      const tag = document.createElement('span');
      const sev = (f.severity || '').toLowerCase();
      tag.className = 'finding-tag' + (f.type !== 'proactive' && (sev === 'critical' || sev === 'high') ? ` is-${sev}` : '');
      tag.textContent = friendlyPriorityLabel(f);

      top.appendChild(title);
      top.appendChild(tag);
      li.appendChild(top);

      const actionSummary = f.suggested_action && f.suggested_action.summary ? f.suggested_action.summary : '';
      if (actionSummary) {
        const actionP = document.createElement('p');
        actionP.className = 'finding-action';
        actionP.textContent = actionSummary;
        li.appendChild(actionP);
      }

      if (f.evidence) {
        const evP = document.createElement('p');
        evP.className = 'finding-evidence';
        evP.textContent = f.evidence;
        li.appendChild(evP);
      }

      resultRulesList.appendChild(li);
    });
  }

  function renderReport(report) {
    stopTimer();
    miniAccessWindow.classList.add('hidden');

    currentReport = report;
    const cleanHost = displayHost(report.site || '');
    const score = computeScoreFromReport(report);
    const band = bandForScore(score, report);
    const summary = report.summary || {};
    const findings = Array.isArray(report.findings) ? report.findings : [];

    activeHistoryUrl = cleanHost;
    const existingIdx = historyItems.findIndex((h) => h.url === cleanHost);
    const entry = { url: cleanHost, fullUrl: report.site, score, band, report };
    if (existingIdx >= 0) {
      historyItems.splice(existingIdx, 1);
    }
    historyItems.unshift(entry);
    if (historyItems.length > MAX_HISTORY) {
      historyItems = historyItems.slice(0, MAX_HISTORY);
    }
    saveHistory();
    renderHistory();

    resultUrl.textContent = cleanHost || report.site;
    resultPackTag.textContent = activePack.lens;
    resultScore.textContent = String(score);
    resultBand.textContent = band;

    const circumference = 326.7;
    const offset = circumference - (circumference * score) / 100;
    scoreArc.setAttribute('stroke-dashoffset', String(circumference));
    requestAnimationFrame(() => {
      scoreArc.setAttribute('stroke-dashoffset', String(offset));
    });

    resultSummary.textContent = buildPlainVerdict(score, band, summary);
    resultAiPreview.textContent = buildCorroborationSummary(report);

    renderSignalPillars(findings);

    const totalCount = findings.length;
    toggleRulesLabel.textContent = `What shaped this score (${totalCount})`;
    resultRulesPanel.classList.add('hidden');
    toggleRulesBtn.setAttribute('aria-expanded', 'false');
    toggleRulesIcon.textContent = 'expand_more';

    currentFilter = 'all';
    document.querySelectorAll('#severity-filters .filter-chip').forEach((chip) => {
      chip.classList.toggle('is-active', chip.getAttribute('data-filter') === 'all');
    });
    renderFindingsList();
    showView(viewResult);
  }

  function renderHistory() {
    historyList.innerHTML = '';
    const q = historyQuery.trim().toLowerCase();
    const visible = q ? historyItems.filter((item) => item.url.toLowerCase().includes(q)) : historyItems;

    historyEmpty.classList.toggle('hidden', visible.length > 0);
    historyEmpty.textContent = q ? 'No matching evaluations.' : 'No links evaluated yet.';

    visible.forEach((item) => {
      const li = document.createElement('li');
      const isActive = item.url === activeHistoryUrl;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'history-btn' + (isActive ? ' is-active' : '');

      const urlSpan = document.createElement('span');
      urlSpan.className = 'history-url';
      urlSpan.textContent = item.url;

      const scoreSpan = document.createElement('span');
      scoreSpan.className = 'history-score tabular-nums';
      scoreSpan.textContent = String(item.score);

      btn.appendChild(urlSpan);
      btn.appendChild(scoreSpan);
      btn.addEventListener('click', () => {
        cancelActiveEvaluation();
        if (item.report) {
          renderReport(item.report);
        } else {
          runEvaluation(item.fullUrl || item.url);
        }
      });

      li.appendChild(btn);
      historyList.appendChild(li);
    });
  }

  function renderMarketplace() {
    marketplaceGrid.innerHTML = '';
    RULE_PACKS.forEach((pack) => {
      const isSelected = pack.id === activePack.id;
      const card = document.createElement('div');
      card.setAttribute('role', 'button');
      card.setAttribute('tabindex', '0');
      card.className = 'pack-card' + (isSelected ? ' is-selected' : '');

      const top = document.createElement('div');
      const head = document.createElement('div');
      head.className = 'pack-card-head';

      const title = document.createElement('h3');
      title.className = 'pack-title';
      title.textContent = pack.name;

      const count = document.createElement('span');
      count.className = 'pack-count tabular-nums';
      count.textContent = `${pack.rulesCount} skills`;

      head.appendChild(title);
      head.appendChild(count);

      const desc = document.createElement('p');
      desc.className = 'pack-desc';
      desc.textContent = pack.summary;

      top.appendChild(head);
      top.appendChild(desc);

      const status = document.createElement('span');
      status.className = 'pack-status';
      status.textContent = isSelected ? 'Active lens' : 'Switch to lens';

      card.appendChild(top);
      card.appendChild(status);

      const activate = () => {
        setActiveLens(pack.id);
        renderMarketplace();
        showView(viewEvaluator);
      };
      card.addEventListener('click', activate);
      card.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          activate();
        }
      });

      marketplaceGrid.appendChild(card);
    });

    skillsGrid.innerHTML = '';
    SKILL_CATALOG.forEach((skill) => {
      const row = document.createElement('div');
      row.className = 'skill-item';

      const info = document.createElement('div');
      const name = document.createElement('div');
      name.className = 'skill-name';
      name.textContent = skill.name;

      const purpose = document.createElement('div');
      purpose.className = 'skill-purpose';
      purpose.textContent = skill.purpose;

      info.appendChild(name);
      info.appendChild(purpose);

      const layer = document.createElement('span');
      layer.className = 'skill-layer';
      layer.textContent = skill.layer;

      row.appendChild(info);
      row.appendChild(layer);
      skillsGrid.appendChild(row);
    });
  }

  async function runPostFallback(targetUrl) {
    activeAbortController = new AbortController();
    const response = await fetch('/api/audit', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ url: targetUrl }),
      signal: activeAbortController.signal
    });
    if (!response.ok) {
      const errBody = await response.json().catch(() => ({}));
      throw new Error(errBody.detail || `Evaluation failed (${response.status})`);
    }
    return response.json();
  }

  function runEvaluation(rawUrl) {
    if (!isValidAddress(rawUrl)) {
      inputError.textContent = 'Enter a valid website address, such as example.com or https://linear.app';
      inputError.classList.remove('hidden');
      return;
    }

    cancelActiveEvaluation();
    inputError.classList.add('hidden');
    showView(viewEvaluator);

    const targetUrl = normalizeTargetUrl(rawUrl);
    const host = displayHost(targetUrl);

    lastLoggedStep = -1;
    miniAccessLog.innerHTML = '';
    miniAccessUrl.textContent = host;
    miniAccessWindow.classList.remove('hidden');

    startTimer();
    appendAccessLog(`Connecting to ${host}...`);
    updateProgressStep(0, PHASE_COPY[0]);

    let completed = false;
    const streamUrl = `/api/audit/stream?url=${encodeURIComponent(targetUrl)}`;
    const es = new EventSource(streamUrl);
    activeEventSource = es;

    es.onmessage = (event) => {
      try {
        const payload = JSON.parse(event.data);
        if (payload.event === 'phase') {
          updateProgressStep(payload.step, PHASE_COPY[payload.step] || payload.label);
        } else if (payload.event === 'complete' && payload.report) {
          completed = true;
          es.close();
          activeEventSource = null;
          progressBar.style.width = '100%';
          appendAccessLog('Index ready.');
          setTimeout(() => renderReport(payload.report), 260);
        } else if (payload.event === 'error') {
          completed = true;
          es.close();
          activeEventSource = null;
          stopTimer();
          miniAccessWindow.classList.add('hidden');
          inputError.textContent = payload.detail || 'Could not evaluate that link.';
          inputError.classList.remove('hidden');
        }
      } catch (_) {
        // Ignore malformed SSE chunks
      }
    };

    es.onerror = async () => {
      if (completed) return;
      es.close();
      activeEventSource = null;
      try {
        updateProgressStep(1, 'Running full evaluation...');
        const report = await runPostFallback(targetUrl);
        renderReport(report);
      } catch (err) {
        if (err && err.name === 'AbortError') return;
        stopTimer();
        miniAccessWindow.classList.add('hidden');
        inputError.textContent = (err && err.message) || 'Unable to reach the evaluation service.';
        inputError.classList.remove('hidden');
      }
    };
  }

  // Event Listeners
  sidebarCollapseBtn.addEventListener('click', () => {
    setSidebarCollapsed(true);
  });

  sidebarExpandBtn.addEventListener('click', () => {
    setSidebarCollapsed(false);
  });

  sidebarSearchBtn.addEventListener('click', () => {
    const isHidden = sidebarSearchWrap.classList.toggle('hidden');
    if (!isHidden) {
      sidebarSearchInput.focus();
    } else {
      historyQuery = '';
      sidebarSearchInput.value = '';
      renderHistory();
    }
  });

  sidebarSearchInput.addEventListener('input', (e) => {
    historyQuery = e.target.value || '';
    renderHistory();
  });

  linkForm.addEventListener('submit', (e) => {
    e.preventDefault();
    runEvaluation(linkInput.value);
  });

  document.querySelectorAll('.lens-pill').forEach((pill) => {
    pill.addEventListener('click', () => {
      setActiveLens(pill.getAttribute('data-lens-id'));
    });
  });

  document.querySelectorAll('.example-chip').forEach((chip) => {
    chip.addEventListener('click', () => {
      const url = chip.getAttribute('data-example-url');
      linkInput.value = url;
      runEvaluation(url);
    });
  });

  document.getElementById('new-check-btn').addEventListener('click', () => {
    cancelActiveEvaluation();
    activeHistoryUrl = null;
    linkInput.value = '';
    inputError.classList.add('hidden');
    renderHistory();
    showView(viewEvaluator);
    linkInput.focus();
  });

  document.getElementById('result-new-check-btn').addEventListener('click', () => {
    cancelActiveEvaluation();
    activeHistoryUrl = null;
    linkInput.value = '';
    inputError.classList.add('hidden');
    renderHistory();
    showView(viewEvaluator);
    linkInput.focus();
  });

  document.getElementById('result-rerun-btn').addEventListener('click', () => {
    if (currentReport && currentReport.site) {
      linkInput.value = currentReport.site;
      runEvaluation(currentReport.site);
    }
  });

  document.getElementById('cancel-eval-btn').addEventListener('click', () => {
    cancelActiveEvaluation();
  });

  toggleRulesBtn.addEventListener('click', () => {
    const expanded = toggleRulesBtn.getAttribute('aria-expanded') === 'true';
    toggleRulesBtn.setAttribute('aria-expanded', String(!expanded));
    resultRulesPanel.classList.toggle('hidden', expanded);
    toggleRulesIcon.textContent = expanded ? 'expand_more' : 'expand_less';
  });

  document.querySelectorAll('#severity-filters .filter-chip').forEach((chip) => {
    chip.addEventListener('click', () => {
      currentFilter = chip.getAttribute('data-filter') || 'all';
      document.querySelectorAll('#severity-filters .filter-chip').forEach((c) => {
        c.classList.toggle('is-active', c === chip);
      });
      renderFindingsList();
    });
  });

  function openMarketplace() {
    cancelActiveEvaluation();
    renderMarketplace();
    showView(viewMarketplace);
  }

  document.getElementById('marketplace-nav-btn').addEventListener('click', openMarketplace);
  document.getElementById('header-marketplace-btn').addEventListener('click', openMarketplace);
  document.getElementById('close-marketplace-btn').addEventListener('click', () => {
    showView(viewEvaluator);
  });

  document.addEventListener('keydown', (e) => {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      cancelActiveEvaluation();
      showView(viewEvaluator);
      linkInput.focus();
    } else if ((e.metaKey || e.ctrlKey) && e.key === '\\') {
      e.preventDefault();
      setSidebarCollapsed(!appShell.classList.contains('sidebar-collapsed'));
    }
  });

  // Initialize
  initSidebarState();
  renderHistory();
  renderMarketplace();
})();
