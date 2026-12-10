// ==========================================
// PROFESSIONAL LAW DIARY PRO - CORE ENGINE
// Offline IndexedDB + Auth + Google Drive Sync
// ==========================================

const DB_NAME = 'LawDiaryProDB';
const DB_VERSION = 1;
const STORE_NAME = 'appStore';

let appData = {
  auth: {
    isSetup: false,
    advocateName: '',
    chamberName: '',
    passwordHash: '',
    recoveryPinHash: '',
    requireLogin: true
  },
  cases: [],
  accused: [],
  settings: {
    darkMode: false,
    driveUrl: '',
    driveSecret: '',
    lastSync: ''
  }
};

let currentView = 'dashboard';
let currentCauseFilter = 'today';
let currentCaseStatusFilter = 'all';

// ---------- UTILITY HELPERS ----------
function getLocalDateStr(offsetDays = 0) {
  const d = new Date();
  d.setDate(d.getDate() + offsetDays);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function formatDateBn(dateStr) {
  if (!dateStr) return 'নির্ধারিত নয়';
  const parts = dateStr.split('-');
  if (parts.length !== 3) return dateStr;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}

function escapeHtml(str) {
  if (str === null || str === undefined) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function genId(prefix = 'id') {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
}

async function hashText(text) {
  if (window.crypto && window.crypto.subtle) {
    const enc = new TextEncoder().encode(text);
    const buf = await crypto.subtle.digest('SHA-256', enc);
    return Array.from(new Uint8Array(buf)).map(b => b.toString(16).padStart(2, '0')).join('');
  }
  let h = 0;
  for (let i = 0; i < text.length; i++) {
    h = ((h << 5) - h) + text.charCodeAt(i);
    h |= 0;
  }
  return 'fb_' + Math.abs(h).toString(16);
}

function showToast(msg) {
  const t = document.getElementById('toast');
  t.textContent = msg;
  t.classList.remove('hidden');
  clearTimeout(window._toastTimer);
  window._toastTimer = setTimeout(() => t.classList.add('hidden'), 2800);
}

// ---------- INDEXEDDB OFFLINE STORAGE ----------
function openDB() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = (e) => {
      const db = e.target.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function loadFromDB() {
  try {
    const db = await openDB();
    return new Promise((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get('mainData');
      req.onsuccess = () => {
        if (req.result) {
          appData = {
            ...appData,
            ...req.result,
            auth: { ...appData.auth, ...(req.result.auth || {}) },
            settings: { ...appData.settings, ...(req.result.settings || {}) }
          };
        }
        resolve();
      };
      req.onerror = () => resolve();
    });
  } catch (err) {
    const raw = localStorage.getItem('law_diary_fallback');
    if (raw) appData = JSON.parse(raw);
  }
}

async function saveToDB() {
  try {
    const db = await openDB();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(appData, 'mainData');
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch (err) {
    localStorage.setItem('law_diary_fallback', JSON.stringify(appData));
  }
}

// ---------- INIT & AUTHENTICATION ----------
window.addEventListener('DOMContentLoaded', async () => {
  await loadFromDB();
  applyTheme();
  updateNetStatus();
  window.addEventListener('online', updateNetStatus);
  window.addEventListener('offline', updateNetStatus);

  if (!appData.auth.isSetup) {
    document.getElementById('setupForm').classList.remove('hidden');
  } else if (appData.auth.requireLogin) {
    document.getElementById('loginWelcomeUser').textContent =
      `স্বাগতম, ${appData.auth.advocateName || 'অ্যাডভোকেট'}`;
    document.getElementById('loginForm').classList.remove('hidden');
  } else {
    enterApp();
  }
});

function updateNetStatus() {
  const badge = document.getElementById('netBadge');
  const sub = document.getElementById('headerSub');
  if (navigator.onLine) {
    badge.className = 'net-badge online';
    badge.title = 'অনলাইন';
    sub.textContent = 'অনলাইন (অটো অফলাইন সেভ চালু)';
  } else {
    badge.className = 'net-badge offline';
    badge.title = 'অফলাইন';
    sub.textContent = 'অফলাইন মোড (সব ডেটা নিরাপদ)';
  }
}

document.getElementById('setupForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const name = document.getElementById('setupName').value.trim();
  const chamber = document.getElementById('setupChamber').value.trim();
  const pass = document.getElementById('setupPass').value;
  const pass2 = document.getElementById('setupPassConfirm').value;
  const pin = document.getElementById('setupPin').value.trim();

  if (pass !== pass2) return showToast('দুইটি পাসওয়ার্ড মিলছে না!');
  appData.auth.isSetup = true;
  appData.auth.advocateName = name;
  appData.auth.chamberName = chamber;
  appData.auth.passwordHash = await hashText(pass);
  appData.auth.recoveryPinHash = await hashText(pin);
  appData.auth.requireLogin = true;
  await saveToDB();
  enterApp();
  showToast('স্বাগতম! আপনার ল ডায়েরী প্রস্তুত');
});

document.getElementById('loginForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const pass = document.getElementById('loginPass').value;
  const hashed = await hashText(pass);
  if (hashed === appData.auth.passwordHash) {
    document.getElementById('loginPass').value = '';
    enterApp();
  } else {
    showToast('ভুল পাসওয়ার্ড! আবার চেষ্টা করুন');
  }
});

function toggleResetBox() {
  document.getElementById('loginForm').classList.toggle('hidden');
  document.getElementById('resetForm').classList.toggle('hidden');
}

document.getElementById('resetForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const pin = document.getElementById('resetPin').value.trim();
  const newPass = document.getElementById('resetNewPass').value;
  const pinHash = await hashText(pin);
  if (pinHash === appData.auth.recoveryPinHash) {
    appData.auth.passwordHash = await hashText(newPass);
    await saveToDB();
    showToast('পাসওয়ার্ড রিসেট সফল! এখন লগইন করুন');
    toggleResetBox();
  } else {
    showToast('রিকভারি পিন সঠিক নয়!');
  }
});

function enterApp() {
  document.getElementById('authScreen').classList.add('hidden');
  document.getElementById('appScreen').classList.remove('hidden');
  refreshAllViews();
}

function lockApp() {
  closeDrawer();
  document.getElementById('appScreen').classList.add('hidden');
  document.getElementById('authScreen').classList.remove('hidden');
  document.getElementById('setupForm').classList.add('hidden');
  document.getElementById('resetForm').classList.add('hidden');
  document.getElementById('loginForm').classList.remove('hidden');
  document.getElementById('loginWelcomeUser').textContent =
    `স্বাগতম, ${appData.auth.advocateName || 'অ্যাডভোকেট'}`;
}

// ---------- NAVIGATION & DRAWER ----------
function openDrawer() {
  document.getElementById('sideDrawer').classList.add('open');
  document.getElementById('drawerOverlay').classList.remove('hidden');
}
function closeDrawer() {
  document.getElementById('sideDrawer').classList.remove('open');
  document.getElementById('drawerOverlay').classList.add('hidden');
}

const VIEW_TITLES = {
  dashboard: 'ড্যাশবোর্ড',
  causelist: 'কজ লিস্ট',
  cases: 'সব মামলা',
  accused: 'আসামী তালিকা',
  fees: 'ফিস ও বকেয়া',
  sync: 'গুগল ড্রাইভ সিঙ্ক',
  settings: 'সেটিংস'
};

function switchView(viewName) {
  currentView = viewName;
  document.querySelectorAll('.view').forEach(v => v.classList.remove('active'));
  document.getElementById(`view-${viewName}`).classList.add('active');
  document.getElementById('headerTitle').textContent = VIEW_TITLES[viewName] || 'Law Diary Pro';

  document.querySelectorAll('.bnav-item').forEach(b => {
    b.classList.toggle('active', b.dataset.view === viewName);
  });
  refreshAllViews();
}

function openCauseFilter(filter) {
  switchView('causelist');
  setCauseFilter(filter);
}

// ---------- REFRESH ALL VIEWS ----------
function refreshAllViews() {
  document.getElementById('drawerAdvocateName').textContent = appData.auth.advocateName || 'অ্যাডভোকেট';
  document.getElementById('drawerChamberName').textContent = appData.auth.chamberName || 'চেম্বার';

  renderDashboard();
  renderCauseList();
  renderCasesList();
  renderAccusedList();
  renderFeesView();
  loadSettingsUI();
}

// ---------- CASE & ACCUSED RELATIONAL HELPERS ----------
function getAccusedById(id) {
  return appData.accused.find(a => a.id === id);
}

function getCasesForAccused(accusedId) {
  return appData.cases.filter(c => (c.accusedIds || []).includes(accusedId));
}

function statusBadgeHtml(status) {
  if (status === 'নিষ্পত্তি') return `<span class="badge badge-done">নিষ্পত্তি</span>`;
  if (status === 'স্থগিত') return `<span class="badge badge-stay">স্থগিত</span>`;
  return `<span class="badge badge-run">চলমান</span>`;
}

function buildCaseCard(c) {
  const accusedNames = (c.accusedIds || [])
    .map(id => getAccusedById(id))
    .filter(Boolean)
    .map(a => escapeHtml(a.name));

  const accusedText = accusedNames.length ? accusedNames.join(', ') : 'কোনো আসামী যুক্ত নেই';

  return `
    <div class="case-card" onclick="openCaseDetail('${c.id}')">
      <div class="case-top">
        <span class="case-title">${escapeHtml(c.type)} - ${escapeHtml(c.number)}</span>
        ${statusBadgeHtml(c.status)}
      </div>
      <div class="case-meta">🏛️ ${escapeHtml(c.court)}${c.thana ? ` | থানা: ${escapeHtml(c.thana)}` : ''}</div>
      <div class="case-meta">👤 আসামী: ${accusedText}</div>
      ${c.stage ? `<div class="case-meta">📌 পর্যায়: ${escapeHtml(c.stage)}</div>` : ''}
      <div class="case-footer">
        <span>📅 পরবর্তী: <strong>${formatDateBn(c.nextDate)}</strong></span>
        <button class="btn btn-sm btn-outline" onclick="event.stopPropagation(); openHearingModal('${c.id}')">তারিখ আপডেট</button>
      </div>
    </div>
  `;
}

// ---------- DASHBOARD ----------
function renderDashboard() {
  const today = getLocalDateStr(0);
  const tomorrow = getLocalDateStr(1);

  const todayCases = appData.cases.filter(c => c.nextDate === today && c.status !== 'নিষ্পত্তি');
  const tomorrowCases = appData.cases.filter(c => c.nextDate === tomorrow && c.status !== 'নিষ্পত্তি');
  const runningCases = appData.cases.filter(c => c.status === 'চলমান');

  document.getElementById('statToday').textContent = todayCases.length;
  document.getElementById('statTomorrow').textContent = tomorrowCases.length;
  document.getElementById('statRunning').textContent = runningCases.length;
  document.getElementById('statAccused').textContent = appData.accused.length;

  document.getElementById('dashTodayList').innerHTML = todayCases.length
    ? todayCases.map(buildCaseCard).join('')
    : '<div class="card muted">আজকের জন্য কোনো শুনানি নেই।</div>';

  document.getElementById('dashTomorrowList').innerHTML = tomorrowCases.length
    ? tomorrowCases.map(buildCaseCard).join('')
    : '<div class="card muted">কালকের জন্য কোনো শুনানি নেই।</div>';
}

// ---------- CAUSE LIST ----------
function setCauseFilter(filter) {
  currentCauseFilter = filter;
  document.querySelectorAll('#causeTabs .pill').forEach(p => {
    p.classList.toggle('active', p.dataset.filter === filter);
  });
  document.getElementById('causeDatePickerWrap').classList.toggle('hidden', filter !== 'date');
  if (filter === 'date' && !document.getElementById('causeCustomDate').value) {
    document.getElementById('causeCustomDate').value = getLocalDateStr(0);
  }
  renderCauseList();
}

function getFilteredCauseCases(filter) {
  const today = getLocalDateStr(0);
  const tomorrow = getLocalDateStr(1);
  const activeCases = appData.cases.filter(c => c.status !== 'নিষ্পত্তি');

  if (filter === 'today') return activeCases.filter(c => c.nextDate === today);
  if (filter === 'tomorrow') return activeCases.filter(c => c.nextDate === tomorrow);
  if (filter === 'upcoming') return activeCases.filter(c => c.nextDate > today).sort((a,b) => a.nextDate.localeCompare(b.nextDate));
  if (filter === 'overdue') return activeCases.filter(c => c.nextDate && c.nextDate < today).sort((a,b) => b.nextDate.localeCompare(a.nextDate));
  if (filter === 'date') {
    const picked = document.getElementById('causeCustomDate').value;
    return activeCases.filter(c => c.nextDate === picked);
  }
  return activeCases;
}

function renderCauseList() {
  const list = getFilteredCauseCases(currentCauseFilter);
  document.getElementById('causeListCount').textContent = `মোট ${list.length}টি মামলা`;
  document.getElementById('causeListContainer').innerHTML = list.length
    ? list.map(buildCaseCard).join('')
    : '<div class="card muted">এই তালিকায় কোনো মামলা পাওয়া যায়নি।</div>';
}

async function shareCauseList(filter) {
  const list = getFilteredCauseCases(filter);
  if (!list.length) return showToast('শেয়ার করার মতো কোনো মামলা নেই!');

  let title = 'কজ লিস্ট';
  if (filter === 'today') title = `আজকের কজ লিস্ট (${formatDateBn(getLocalDateStr(0))})`;
  if (filter === 'tomorrow') title = `কালকের কজ লিস্ট (${formatDateBn(getLocalDateStr(1))})`;

  let text = `⚖️ ${appData.auth.advocateName || 'ল ডায়েরী'}\n📅 ${title}\n-------------------------\n`;
  list.forEach((c, idx) => {
    const acc = (c.accusedIds || []).map(id => getAccusedById(id)?.name).filter(Boolean).join(', ');
    text += `${idx + 1}. ${c.type} ${c.number}\n   আদালত: ${c.court}\n   আসামী: ${acc || '-'}\n   পর্যায়: ${c.stage || '-'} | তারিখ: ${formatDateBn(c.nextDate)}\n\n`;
  });

  if (window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform()) {
    try {
      await window.Capacitor.Plugins.Share.share({ title, text });
      return;
    } catch (e) {}
  }
  if (navigator.share) {
    try { await navigator.share({ title, text }); return; } catch (e) {}
  }
  await navigator.clipboard.writeText(text);
  showToast('কজ লিস্ট ক্লিপবোর্ডে কপি হয়েছে!');
}

// ---------- ALL CASES ----------
function setCaseStatusFilter(status) {
  currentCaseStatusFilter = status;
  document.querySelectorAll('#caseStatusTabs .pill').forEach(p => {
    p.classList.toggle('active', p.dataset.status === status);
  });
  renderCasesList();
}

function renderCasesList() {
  const q = (document.getElementById('caseSearchInput').value || '').toLowerCase().trim();
  const filtered = appData.cases.filter(c => {
    if (currentCaseStatusFilter !== 'all' && c.status !== currentCaseStatusFilter) return false;
    if (!q) return true;
    const accStr = (c.accusedIds || []).map(id => getAccusedById(id)?.name || '').join(' ').toLowerCase();
    return (
      (c.number || '').toLowerCase().includes(q) ||
      (c.type || '').toLowerCase().includes(q) ||
      (c.court || '').toLowerCase().includes(q) ||
      (c.thana || '').toLowerCase().includes(q) ||
      (c.section || '').toLowerCase().includes(q) ||
      (c.client || '').toLowerCase().includes(q) ||
      accStr.includes(q)
    );
  }).sort((a, b) => (a.nextDate || '').localeCompare(b.nextDate || ''));

  document.getElementById('allCasesList').innerHTML = filtered.length
    ? filtered.map(buildCaseCard).join('')
    : '<div class="card muted">কোনো মামলা পাওয়া যায়নি। নতুন মামলা যোগ করতে "+ মামলা" চাপুন।</div>';
}

// ---------- CASE FORM & DETAILS ----------
function renderAccusedChecklist(selectedIds = []) {
  const container = document.getElementById('cfAccusedChecklist');
  if (!appData.accused.length) {
    container.innerHTML = '<div class="muted" style="font-size:13px;">এখনো কোনো আসামী যোগ করা হয়নি। উপরের "+ নতুন আসামী" থেকে যোগ করুন।</div>';
    return;
  }
  container.innerHTML = appData.accused.map(a => `
    <label class="check-item">
      <input type="checkbox" value="${a.id}" ${selectedIds.includes(a.id) ? 'checked' : ''} />
      <span><strong>${escapeHtml(a.name)}</strong> ${a.father ? `(পিতা: ${escapeHtml(a.father)})` : ''}</span>
    </label>
  `).join('');
}

function toggleQuickAccusedBox() {
  document.getElementById('quickAccusedBox').classList.toggle('hidden');
}

async function saveQuickAccused() {
  const name = document.getElementById('qaName').value.trim();
  if (!name) return showToast('আসামীর নাম দিন');
  const newAcc = {
    id: genId('acc'),
    name,
    father: document.getElementById('qaFather').value.trim(),
    phone: document.getElementById('qaPhone').value.trim(),
    address: '',
    note: ''
  };
  appData.accused.unshift(newAcc);
  await saveToDB();

  const currentChecked = Array.from(document.querySelectorAll('#cfAccusedChecklist input:checked')).map(i => i.value);
  currentChecked.push(newAcc.id);
  renderAccusedChecklist(currentChecked);

  document.getElementById('qaName').value = '';
  document.getElementById('qaFather').value = '';
  document.getElementById('qaPhone').value = '';
  document.getElementById('quickAccusedBox').classList.add('hidden');
  showToast('আসামী যোগ হয়েছে');
}

function openCaseModal(caseId = null) {
  document.getElementById('caseForm').reset();
  document.getElementById('quickAccusedBox').classList.add('hidden');

  if (caseId) {
    const c = appData.cases.find(x => x.id === caseId);
    if (!c) return;
    document.getElementById('caseModalTitle').textContent = 'মামলার তথ্য এডিট';
    document.getElementById('cfId').value = c.id;
    document.getElementById('cfType').value = c.type;
    document.getElementById('cfNumber').value = c.number;
    document.getElementById('cfCourt').value = c.court;
    document.getElementById('cfThana').value = c.thana || '';
    document.getElementById('cfSection').value = c.section || '';
    document.getElementById('cfClient').value = c.client || '';
    document.getElementById('cfClientPhone').value = c.clientPhone || '';
    document.getElementById('cfPrevDate').value = c.prevDate || '';
    document.getElementById('cfNextDate').value = c.nextDate || '';
    document.getElementById('cfStage').value = c.stage || '';
    document.getElementById('cfStatus').value = c.status || 'চলমান';
    document.getElementById('cfTotalFee').value = c.totalFee || 0;
    document.getElementById('cfPaidFee').value = c.paidFee || 0;
    document.getElementById('cfNotes').value = c.notes || '';
    renderAccusedChecklist(c.accusedIds || []);
  } else {
    document.getElementById('caseModalTitle').textContent = 'নতুন মামলা যোগ করুন';
    document.getElementById('cfId').value = '';
    document.getElementById('cfNextDate').value = getLocalDateStr(1);
    renderAccusedChecklist([]);
  }
  document.getElementById('caseFormModal').classList.remove('hidden');
}

document.getElementById('caseForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const id = document.getElementById('cfId').value;
  const accusedIds = Array.from(document.querySelectorAll('#cfAccusedChecklist input:checked')).map(i => i.value);

  const existing = id ? appData.cases.find(c => c.id === id) : null;
  const caseObj = {
    id: id || genId('case'),
    type: document.getElementById('cfType').value,
    number: document.getElementById('cfNumber').value.trim(),
    court: document.getElementById('cfCourt').value.trim(),
    thana: document.getElementById('cfThana').value.trim(),
    section: document.getElementById('cfSection').value.trim(),
    client: document.getElementById('cfClient').value.trim(),
    clientPhone: document.getElementById('cfClientPhone').value.trim(),
    accusedIds,
    prevDate: document.getElementById('cfPrevDate').value,
    nextDate: document.getElementById('cfNextDate').value,
    stage: document.getElementById('cfStage').value.trim(),
    status: document.getElementById('cfStatus').value,
    totalFee: Number(document.getElementById('cfTotalFee').value || 0),
    paidFee: Number(document.getElementById('cfPaidFee').value || 0),
    notes: document.getElementById('cfNotes').value.trim(),
    history: existing ? (existing.history || []) : []
  };

  if (existing) {
    const idx = appData.cases.findIndex(c => c.id === id);
    appData.cases[idx] = caseObj;
  } else {
    appData.cases.unshift(caseObj);
  }

  await saveToDB();
  closeModal('caseFormModal');
  refreshAllViews();
  showToast('মামলা সেভ হয়েছে');
});

function openCaseDetail(caseId) {
  const c = appData.cases.find(x => x.id === caseId);
  if (!c) return;

  document.getElementById('cdTitle').textContent = `${c.type} - ${c.number}`;
  const due = Math.max(0, (c.totalFee || 0) - (c.paidFee || 0));

  const accusedChips = (c.accusedIds || []).map(id => {
    const a = getAccusedById(id);
    if (!a) return '';
    return `<button class="chip" onclick="closeModal('caseDetailModal'); openAccusedProfile('${a.id}')">👤 ${escapeHtml(a.name)}</button>`;
  }).join('');

  const historyHtml = (c.history || []).length
    ? c.history.map(h => `
      <div class="history-item">
        <div style="font-size:12px;color:var(--muted);">শুনানি: ${formatDateBn(h.date)} → পরবর্তী: ${formatDateBn(h.nextDate)}</div>
        <div style="font-size:14px;">${escapeHtml(h.order)}</div>
      </div>
    `).join('')
    : '<p class="muted">এখনো কোনো শুনানির ইতিহাস নেই।</p>';

  document.getElementById('cdBody').innerHTML = `
    <div style="margin-bottom:10px;">${statusBadgeHtml(c.status)}</div>
    <div class="detail-row"><span>আদালত</span><span>${escapeHtml(c.court)}</span></div>
    <div class="detail-row"><span>থানা</span><span>${escapeHtml(c.thana || '-')}</span></div>
    <div class="detail-row"><span>ধারা</span><span>${escapeHtml(c.section || '-')}</span></div>
    <div class="detail-row"><span>বাদী / মক্কেল</span><span>${escapeHtml(c.client || '-')} ${c.clientPhone ? `(${escapeHtml(c.clientPhone)})` : ''}</span></div>
    <div class="detail-row"><span>পূর্ববর্তী তারিখ</span><span>${formatDateBn(c.prevDate)}</span></div>
    <div class="detail-row"><span>পরবর্তী তারিখ</span><span style="color:var(--primary);">${formatDateBn(c.nextDate)}</span></div>
    <div class="detail-row"><span>ধার্য বিষয়</span><span>${escapeHtml(c.stage || '-')}</span></div>
    <div class="detail-row"><span>ফিস হিসাব</span><span>মোট: ৳${c.totalFee || 0} | আদায়: ৳${c.paidFee || 0} | বকেয়া: ৳${due}</span></div>

    <div style="margin-top:12px;">
      <strong style="font-size:13px;">যুক্ত আসামীগণ (ক্লিক করে প্রোফাইল দেখুন):</strong>
      <div class="chip-wrap">${accusedChips || '<span class="muted">কোনো আসামী যুক্ত নেই</span>'}</div>
    </div>

    ${c.notes ? `<div style="margin-top:12px;"><strong style="font-size:13px;">নোট / বিবরণ:</strong><p class="muted" style="margin-top:4px;">${escapeHtml(c.notes)}</p></div>` : ''}

    <div class="btn-row" style="margin-top:16px;">
      <button class="btn btn-primary" onclick="closeModal('caseDetailModal'); openHearingModal('${c.id}')">📅 তারিখ আপডেট</button>
      <button class="btn btn-outline" onclick="closeModal('caseDetailModal'); openCaseModal('${c.id}')">✏️ এডিট</button>
    </div>
    <button class="btn btn-danger btn-full" style="margin-top:8px;" onclick="deleteCase('${c.id}')">🗑️ মামলা মুছুন</button>

    <hr style="margin:16px 0; border-color:var(--border);" />
    <h4 style="margin-bottom:10px;">📜 পূর্ববর্তী তারিখের ইতিহাস</h4>
    ${historyHtml}
  `;
  document.getElementById('caseDetailModal').classList.remove('hidden');
}

async function deleteCase(caseId) {
  if (!confirm('আপনি কি নিশ্চিতভাবে এই মামলাটি মুছে ফেলতে চান?')) return;
  appData.cases = appData.cases.filter(c => c.id !== caseId);
  await saveToDB();
  closeModal('caseDetailModal');
  refreshAllViews();
  showToast('মামলা মুছে ফেলা হয়েছে');
}

// ---------- HEARING / NEXT DATE UPDATER ----------
function openHearingModal(caseId) {
  const c = appData.cases.find(x => x.id === caseId);
  if (!c) return;
  document.getElementById('hfCaseId').value = c.id;
  document.getElementById('hfDate').value = c.nextDate || getLocalDateStr(0);
  document.getElementById('hfOrder').value = '';
  document.getElementById('hfNextDate').value = '';
  document.getElementById('hfStage').value = c.stage || '';
  document.getElementById('hfStatus').value = c.status || 'চলমান';
  document.getElementById('hearingModal').classList.remove('hidden');
}

document.getElementById('hearingForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const id = document.getElementById('hfCaseId').value;
  const c = appData.cases.find(x => x.id === id);
  if (!c) return;

  const hDate = document.getElementById('hfDate').value;
  const hOrder = document.getElementById('hfOrder').value.trim();
  const nextDate = document.getElementById('hfNextDate').value;

  c.history = c.history || [];
  c.history.unshift({ date: hDate, order: hOrder, nextDate });
  c.prevDate = hDate;
  c.nextDate = nextDate;
  c.stage = document.getElementById('hfStage').value.trim();
  c.status = document.getElementById('hfStatus').value;

  await saveToDB();
  closeModal('hearingModal');
  refreshAllViews();
  showToast('পরবর্তী তারিখ ও আদেশ আপডেট হয়েছে');
});

// ---------- ACCUSED DIRECTORY & PROFILE ----------
function renderAccusedList() {
  const q = (document.getElementById('accusedSearchInput').value || '').toLowerCase().trim();
  const filtered = appData.accused.filter(a => {
    if (!q) return true;
    return (
      (a.name || '').toLowerCase().includes(q) ||
      (a.father || '').toLowerCase().includes(q) ||
      (a.phone || '').toLowerCase().includes(q) ||
      (a.address || '').toLowerCase().includes(q)
    );
  });

  document.getElementById('accusedListContainer').innerHTML = filtered.length
    ? filtered.map(a => {
        const cases = getCasesForAccused(a.id);
        return `
          <div class="case-card" onclick="openAccusedProfile('${a.id}')">
            <div class="case-top">
              <span class="case-title">👤 ${escapeHtml(a.name)}</span>
              <span class="badge badge-count">মোট মামলা: ${cases.length}টি</span>
            </div>
            ${a.father ? `<div class="case-meta">পিতা/স্বামী: ${escapeHtml(a.father)}</div>` : ''}
            ${a.phone ? `<div class="case-meta">📞 ${escapeHtml(a.phone)}</div>` : ''}
            ${a.address ? `<div class="case-meta">📍 ${escapeHtml(a.address)}</div>` : ''}
          </div>
        `;
      }).join('')
    : '<div class="card muted">কোনো আসামী পাওয়া যায়নি। নতুন আসামী যোগ করুন।</div>';
}

function openAccusedModal(accId = null) {
  document.getElementById('accusedForm').reset();
  if (accId) {
    const a = getAccusedById(accId);
    if (!a) return;
    document.getElementById('accModalTitle').textContent = 'আসামীর তথ্য এডিট';
    document.getElementById('afId').value = a.id;
    document.getElementById('afName').value = a.name;
    document.getElementById('afFather').value = a.father || '';
    document.getElementById('afPhone').value = a.phone || '';
    document.getElementById('afAddress').value = a.address || '';
    document.getElementById('afNote').value = a.note || '';
  } else {
    document.getElementById('accModalTitle').textContent = 'নতুন আসামী যোগ করুন';
    document.getElementById('afId').value = '';
  }
  document.getElementById('accusedFormModal').classList.remove('hidden');
}

document.getElementById('accusedForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const id = document.getElementById('afId').value;
  const accObj = {
    id: id || genId('acc'),
    name: document.getElementById('afName').value.trim(),
    father: document.getElementById('afFather').value.trim(),
    phone: document.getElementById('afPhone').value.trim(),
    address: document.getElementById('afAddress').value.trim(),
    note: document.getElementById('afNote').value.trim()
  };

  if (id) {
    const idx = appData.accused.findIndex(a => a.id === id);
    appData.accused[idx] = accObj;
  } else {
    appData.accused.unshift(accObj);
  }

  await saveToDB();
  closeModal('accusedFormModal');
  refreshAllViews();
  showToast('আসামীর তথ্য সেভ হয়েছে');
});

function openAccusedProfile(accId) {
  const a = getAccusedById(accId);
  if (!a) return;

  const cases = getCasesForAccused(accId);
  const running = cases.filter(c => c.status === 'চলমান').length;
  const disposed = cases.filter(c => c.status === 'নিষ্পত্তি').length;

  const caseCards = cases.length
    ? cases.map(c => `
      <div class="case-card" onclick="closeModal('accusedProfileModal'); openCaseDetail('${c.id}')">
        <div class="case-top">
          <span class="case-title">${escapeHtml(c.type)} - ${escapeHtml(c.number)}</span>
          ${statusBadgeHtml(c.status)}
        </div>
        <div class="case-meta">🏛️ ${escapeHtml(c.court)}</div>
        <div class="case-meta">📅 পরবর্তী তারিখ: ${formatDateBn(c.nextDate)} | ধারা: ${escapeHtml(c.section || '-')}</div>
      </div>
    `).join('')
    : '<p class="muted">এই আসামীর নামে এখনো কোনো মামলা যুক্ত নেই।</p>';

  document.getElementById('apBody').innerHTML = `
    <h2 style="font-size:20px;color:var(--primary);margin-bottom:8px;">${escapeHtml(a.name)}</h2>
    <div class="detail-row"><span>পিতা/স্বামী</span><span>${escapeHtml(a.father || '-')}</span></div>
    <div class="detail-row"><span>মোবাইল</span><span>${escapeHtml(a.phone || '-')}</span></div>
    <div class="detail-row"><span>ঠিকানা</span><span>${escapeHtml(a.address || '-')}</span></div>
    <div class="detail-row"><span>নোট / এনআইডি</span><span>${escapeHtml(a.note || '-')}</span></div>

    <div class="stats-grid" style="grid-template-columns: repeat(3, 1fr); margin-top:14px;">
      <div class="stat-card blue"><span class="stat-num">${cases.length}</span><span class="stat-label">মোট মামলা</span></div>
      <div class="stat-card amber"><span class="stat-num">${running}</span><span class="stat-label">চলমান</span></div>
      <div class="stat-card teal"><span class="stat-num">${disposed}</span><span class="stat-label">নিষ্পত্তি</span></div>
    </div>

    <div class="btn-row" style="margin-bottom:16px;">
      <button class="btn btn-outline btn-sm" onclick="closeModal('accusedProfileModal'); openAccusedModal('${a.id}')">✏️ এডিট</button>
      <button class="btn btn-danger btn-sm" onclick="deleteAccused('${a.id}')">🗑️ মুছুন</button>
    </div>

    <h4 style="margin-bottom:10px;">📁 আসামীর সকল মামলার তালিকা (${cases.length}টি):</h4>
    <div class="card-list">${caseCards}</div>
  `;
  document.getElementById('accusedProfileModal').classList.remove('hidden');
}

async function deleteAccused(accId) {
  if (!confirm('আসামীর প্রোফাইল মুছে ফেলবেন?')) return;
  appData.accused = appData.accused.filter(a => a.id !== accId);
  appData.cases.forEach(c => {
    if (c.accusedIds) c.accusedIds = c.accusedIds.filter(id => id !== accId);
  });
  await saveToDB();
  closeModal('accusedProfileModal');
  refreshAllViews();
  showToast('আসামীর প্রোফাইল মুছে ফেলা হয়েছে');
}

// ---------- FEES VIEW ----------
function renderFeesView() {
  let total = 0, paid = 0;
  appData.cases.forEach(c => {
    total += Number(c.totalFee || 0);
    paid += Number(c.paidFee || 0);
  });
  const due = Math.max(0, total - paid);

  document.getElementById('feeTotal').textContent = `৳${total}`;
  document.getElementById('feePaid').textContent = `৳${paid}`;
  document.getElementById('feeDue').textContent = `৳${due}`;

  const feeCases = appData.cases.filter(c => (c.totalFee || 0) > 0 || (c.paidFee || 0) > 0);
  document.getElementById('feesListContainer').innerHTML = feeCases.length
    ? feeCases.map(c => {
        const cDue = Math.max(0, (c.totalFee || 0) - (c.paidFee || 0));
        return `
          <div class="case-card" onclick="openCaseDetail('${c.id}')">
            <div class="case-top">
              <span class="case-title">${escapeHtml(c.type)} - ${escapeHtml(c.number)}</span>
              <span class="badge ${cDue > 0 ? 'badge-count' : 'badge-done'}">বকেয়া: ৳${cDue}</span>
            </div>
            <div class="case-meta">মক্কেল: ${escapeHtml(c.client || '-')} | মোট: ৳${c.totalFee || 0} | আদায়: ৳${c.paidFee || 0}</div>
          </div>
        `;
      }).join('')
    : '<div class="card muted">কোনো মামলায় এখনো ফিস এন্ট্রি করা হয়নি।</div>';
}

// ---------- GOOGLE DRIVE SYNC & FILE BACKUP ----------
async function syncToGoogleDrive() {
  if (!navigator.onLine) return showToast('ইন্টারনেট সংযোগ নেই!');
  const url = (appData.settings.driveUrl || '').trim();
  const secret = (appData.settings.driveSecret || '').trim();
  if (!url) return showToast('প্রথমে সেটিংস থেকে Google Apps Script URL দিন!');

  showToast('Google Drive-এ সিঙ্ক হচ্ছে...');
  try {
    const res = await fetch(url, {
      method: 'POST',
      redirect: 'follow',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ action: 'backup', secret, data: appData })
    });
    const json = await res.json();
    if (json.ok) {
      appData.settings.lastSync = new Date().toLocaleString('bn-BD');
      await saveToDB();
      loadSettingsUI();
      showToast('Google Drive-এ ব্যাকআপ সফল হয়েছে!');
    } else {
      showToast('ত্রুটি: ' + (json.error || 'সিঙ্ক ব্যর্থ'));
    }
  } catch (err) {
    showToast('Google Drive সংযোগে সমস্যা হয়েছে');
  }
}

async function restoreFromGoogleDrive() {
  if (!navigator.onLine) return showToast('ইন্টারনেট সংযোগ নেই!');
  const url = (appData.settings.driveUrl || '').trim();
  const secret = (appData.settings.driveSecret || '').trim();
  if (!url) return showToast('প্রথমে সেটিংস থেকে Google Apps Script URL দিন!');
  if (!confirm('Google Drive থেকে ডেটা আনলে বর্তমান ডেটার ওপর রিপ্লেস হবে। এগোবেন?')) return;

  showToast('Google Drive থেকে ডেটা আনা হচ্ছে...');
  try {
    const res = await fetch(url, {
      method: 'POST',
      redirect: 'follow',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ action: 'restore', secret })
    });
    const json = await res.json();
    if (json.ok && json.data && json.data.cases) {
      appData.cases = json.data.cases || [];
      appData.accused = json.data.accused || [];
      appData.settings.lastSync = new Date().toLocaleString('bn-BD');
      await saveToDB();
      refreshAllViews();
      showToast('Google Drive থেকে সফলভাবে রিস্টোর হয়েছে!');
    } else {
      showToast('ত্রুটি: ' + (json.error || 'ব্যাকআপ পাওয়া যায়নি'));
    }
  } catch (err) {
    showToast('রিস্টোর করা যায়নি');
  }
}

async function exportBackupFile() {
  const fileName = `LawDiary_Backup_${getLocalDateStr(0)}.json`;
  const jsonStr = JSON.stringify(appData, null, 2);

  if (window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform()) {
    try {
      const { Filesystem, Share } = window.Capacitor.Plugins;
      await Filesystem.writeFile({
        path: fileName,
        data: jsonStr,
        directory: 'CACHE',
        encoding: 'utf8'
      });
      const uriRes = await Filesystem.getUri({ path: fileName, directory: 'CACHE' });
      await Share.share({
        title: 'Law Diary Backup',
        text: 'প্রফেশনাল ল ডায়েরী ব্যাকআপ ফাইল',
        url: uriRes.uri,
        dialogTitle: 'Google Drive-এ সেভ বা শেয়ার করুন'
      });
      return;
    } catch (err) {
      showToast('শেয়ার ব্যর্থ: ' + err.message);
    }
  }

  const blob = new Blob([jsonStr], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = fileName;
  a.click();
  showToast('ব্যাকআপ ফাইল ডাউনলোড হয়েছে');
}

function importBackupFile(event) {
  const file = event.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = async (e) => {
    try {
      const parsed = JSON.parse(e.target.result);
      if (!Array.isArray(parsed.cases) || !Array.isArray(parsed.accused)) {
        return showToast('সঠিক ব্যাকআপ ফাইল নয়!');
      }
      if (!confirm('ফাইল থেকে ডেটা রিস্টোর করবেন?')) return;
      appData.cases = parsed.cases;
      appData.accused = parsed.accused;
      await saveToDB();
      refreshAllViews();
      showToast('ব্যাকআপ সফলভাবে রিস্টোর হয়েছে!');
    } catch (err) {
      showToast('ফাইল পড়তে সমস্যা হয়েছে');
    }
  };
  reader.readAsText(file);
  event.target.value = '';
}

// ---------- SETTINGS ----------
function loadSettingsUI() {
  document.getElementById('setAdvocateName').value = appData.auth.advocateName || '';
  document.getElementById('setChamberName').value = appData.auth.chamberName || '';
  document.getElementById('setDriveUrl').value = appData.settings.driveUrl || '';
  document.getElementById('setDriveSecret').value = appData.settings.driveSecret || '';
  document.getElementById('setRequireLogin').checked = appData.auth.requireLogin !== false;
  document.getElementById('setDarkMode').checked = !!appData.settings.darkMode;
  document.getElementById('lastSyncInfo').textContent =
    `শেষ সিঙ্ক: ${appData.settings.lastSync || 'কখনো করা হয়নি'}`;
}

function applyTheme() {
  document.body.classList.toggle('dark', !!appData.settings.darkMode);
}

async function saveProfileSettings() {
  appData.auth.advocateName = document.getElementById('setAdvocateName').value.trim();
  appData.auth.chamberName = document.getElementById('setChamberName').value.trim();
  await saveToDB();
  refreshAllViews();
  showToast('প্রোফাইল আপডেট হয়েছে');
}

async function saveDriveSettings() {
  appData.settings.driveUrl = document.getElementById('setDriveUrl').value.trim();
  appData.settings.driveSecret = document.getElementById('setDriveSecret').value.trim();
  await saveToDB();
  showToast('Google Drive সেটিং সেভ হয়েছে');
}

async function toggleRequireLogin() {
  appData.auth.requireLogin = document.getElementById('setRequireLogin').checked;
  await saveToDB();
  showToast('নিরাপত্তা সেটিং আপডেট হয়েছে');
}

async function toggleDarkMode() {
  appData.settings.darkMode = document.getElementById('setDarkMode').checked;
  applyTheme();
  await saveToDB();
}

async function changePassword() {
  const np = document.getElementById('setNewPass').value;
  if (np.length < 4) return showToast('পাসওয়ার্ড কমপক্ষে ৪ অক্ষরের হতে হবে');
  appData.auth.passwordHash = await hashText(np);
  document.getElementById('setNewPass').value = '';
  await saveToDB();
  showToast('পাসওয়ার্ড পরিবর্তন সফল!');
}

async function loadDemoData() {
  if (!confirm('নমুনা হিসেবে ২টি মামলা ও ৩ জন আসামীর তথ্য যোগ করবেন?')) return;
  const a1 = { id: 'acc_demo_1', name: 'মোঃ রফিকুল ইসলাম', father: 'মৃত আব্দুল করিম', phone: '01711000111', address: 'মিরপুর-১০, ঢাকা', note: 'জামিনে আছেন' };
  const a2 = { id: 'acc_demo_2', name: 'মোঃ সোহেল মিয়া', father: 'জয়নাল আবেদীন', phone: '01812000222', address: 'সাভার, ঢাকা', note: '' };
  const a3 = { id: 'acc_demo_3', name: 'জাহাঙ্গীর আলম', father: 'আবুল কাশেম', phone: '01913000333', address: 'উত্তরা, ঢাকা', note: '' };

  appData.accused.push(a1, a2, a3);
  appData.cases.push(
    {
      id: 'case_demo_1',
      type: 'জি.আর (GR)',
      number: '২১৪/২০২৬',
      court: 'চিফ জুডিশিয়াল ম্যাজিস্ট্রেট আদালত, ঢাকা',
      thana: 'সাভার',
      section: '৩২৩/৩২৫/৩০৭ পেনাল কোড',
      client: 'মোঃ জামাল উদ্দিন',
      clientPhone: '01700000001',
      accusedIds: [a1.id, a2.id],
      prevDate: getLocalDateStr(-10),
      nextDate: getLocalDateStr(0),
      stage: 'চার্জ গঠন শুনানি',
      status: 'চলমান',
      totalFee: 15000,
      paidFee: 10000,
      notes: 'সকল আসামীর হাজিরা প্রয়োজন',
      history: [{ date: getLocalDateStr(-10), order: 'আসামী হাজিরা দিয়েছে, চার্জ শুনানির দিন ধার্য।', nextDate: getLocalDateStr(0) }]
    },
    {
      id: 'case_demo_2',
      type: 'সি.আর (CR)',
      number: '৮৯/২০২৬',
      court: 'মেট্রোপলিটন ম্যাজিস্ট্রেট আদালত-৪, ঢাকা',
      thana: 'মিরপুর',
      section: '১৩৮ এনআই অ্যাক্ট (চেক ডিসঅনার)',
      client: 'এবি ট্রেডার্স',
      clientPhone: '01700000002',
      accusedIds: [a1.id, a3.id],
      prevDate: getLocalDateStr(-5),
      nextDate: getLocalDateStr(1),
      stage: 'সাক্ষ্য গ্রহণ',
      status: 'চলমান',
      totalFee: 20000,
      paidFee: 5000,
      notes: 'মূল চেক আদালতে দাখিল আছে',
      history: []
    }
  );
  await saveToDB();
  refreshAllViews();
  showToast('নমুনা ডেটা লোড হয়েছে! রফিকুল ইসলামের প্রোফাইল দেখুন (২টি মামলা দেখাবে)।');
}

async function clearAllData() {
  if (!confirm('সতর্কতা! সব মামলা ও আসামীর তথ্য চিরতরে মুছে যাবে। নিশ্চিত?')) return;
  appData.cases = [];
  appData.accused = [];
  await saveToDB();
  refreshAllViews();
  showToast('সব ডেটা মুছে ফেলা হয়েছে');
}

function closeModal(id) {
  document.getElementById(id).classList.add('hidden');
}
