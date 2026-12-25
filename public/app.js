const VOTER_ID_KEY = 'mn_hiphop_voter_id';
const ADMIN_TOKEN_KEY = 'mn_hiphop_admin_token';

function getVoterId() {
  let id = localStorage.getItem(VOTER_ID_KEY);
  if (!id) {
    id = 'v_' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
    localStorage.setItem(VOTER_ID_KEY, id);
  }
  return id;
}

const voterId = getVoterId();
let adminToken = localStorage.getItem(ADMIN_TOKEN_KEY) || '';
let isAdmin = false;
let activeCategoryFilter = 'ALL';
let appState = null;

// DOM Elements
const viewerCountEl = document.getElementById('viewerCount');
const totalVotesEl = document.getElementById('totalVotes');
const votingClosedBanner = document.getElementById('votingClosedBanner');
const categoryTabsEl = document.getElementById('categoryTabs');
const categoriesContainerEl = document.getElementById('categoriesContainer');

const adminCornerBtn = document.getElementById('adminCornerBtn');
const adminCornerIcon = document.getElementById('adminCornerIcon');
const adminCornerLabel = document.getElementById('adminCornerLabel');
const adminPanelEl = document.getElementById('adminPanel');
const resetVotesBtn = document.getElementById('resetVotesBtn');
const toggleVotingBtn = document.getElementById('toggleVotingBtn');
const adminLogoutBtn = document.getElementById('adminLogoutBtn');
const addCategoryForm = document.getElementById('addCategoryForm');

const adminModal = document.getElementById('adminModal');
const closeAdminModal = document.getElementById('closeAdminModal');
const cancelAdminModal = document.getElementById('cancelAdminModal');
const adminLoginForm = document.getElementById('adminLoginForm');
const adminPasswordInput = document.getElementById('adminPasswordInput');
const adminLoginError = document.getElementById('adminLoginError');
const toastEl = document.getElementById('toast');

let toastTimer = null;
function showToast(message) {
  toastEl.textContent = message;
  toastEl.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    toastEl.classList.add('hidden');
  }, 2800);
}

async function apiFetch(url, options = {}) {
  const headers = { 'Content-Type': 'application/json', ...(options.headers || {}) };
  if (adminToken) {
    headers['Authorization'] = `Bearer ${adminToken}`;
  }
  const res = await fetch(url, { ...options, headers });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || 'Алдаа гарлаа');
  }
  return data;
}

function updateAdminUI() {
  if (isAdmin) {
    adminCornerBtn.classList.add('active');
    adminCornerIcon.textContent = '⚡';
    adminCornerLabel.textContent = 'Admin Mode';
    adminPanelEl.classList.remove('hidden');
  } else {
    adminCornerBtn.classList.remove('active');
    adminCornerIcon.textContent = '🔒';
    adminCornerLabel.textContent = 'Admin Login';
    adminPanelEl.classList.add('hidden');
  }
  if (appState) {
    toggleVotingBtn.textContent = appState.votingOpen
      ? '⏸ Санал хураалт хаах'
      : '▶ Санал хураалт нээх';
  }
}

function renderTabs() {
  if (!appState) return;
  const tabs = [{ id: 'ALL', title: 'Бүх номинаци' }, ...appState.categories];
  categoryTabsEl.innerHTML = '';

  tabs.forEach((tab) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `tab-btn ${activeCategoryFilter === tab.id ? 'active' : ''}`;
    btn.textContent = tab.title;
    btn.addEventListener('click', () => {
      activeCategoryFilter = tab.id;
      renderTabs();
      renderCategories();
    });
    categoryTabsEl.appendChild(btn);
  });
}

function renderCategories() {
  if (!appState) return;

  viewerCountEl.textContent = appState.activeViewers ?? 1;
  totalVotesEl.textContent = appState.totalVotes ?? 0;
  votingClosedBanner.classList.toggle('hidden', appState.votingOpen);
  updateAdminUI();

  const visibleCategories =
    activeCategoryFilter === 'ALL'
      ? appState.categories
      : appState.categories.filter((c) => c.id === activeCategoryFilter);

  // Preserve any typed text in "Others" inputs before re-render
  const draftInputs = {};
  document.querySelectorAll('[data-other-input]').forEach((input) => {
    if (input.value) draftInputs[input.dataset.otherInput] = input.value;
  });

  categoriesContainerEl.innerHTML = '';

  if (visibleCategories.length === 0) {
    categoriesContainerEl.innerHTML =
      '<div class="category-card"><p class="category-desc">Одоогоор номинаци байхгүй байна.</p></div>';
    return;
  }

  visibleCategories.forEach((cat) => {
    const card = document.createElement('article');
    card.className = 'category-card';

    // Header
    const header = document.createElement('div');
    header.className = 'category-header';

    const titleWrap = document.createElement('div');
    const titleEl = document.createElement('h3');
    titleEl.className = 'category-title';
    titleEl.textContent = cat.title;
    titleWrap.appendChild(titleEl);

    if (cat.description) {
      const descEl = document.createElement('p');
      descEl.className = 'category-desc';
      descEl.textContent = cat.description;
      titleWrap.appendChild(descEl);
    }

    const metaWrap = document.createElement('div');
    metaWrap.style.display = 'flex';
    metaWrap.style.alignItems = 'center';
    metaWrap.style.gap = '8px';

    const metaEl = document.createElement('span');
    metaEl.className = 'category-meta';
    metaEl.textContent = `${cat.totalVotes} санал`;
    metaWrap.appendChild(metaEl);

    if (isAdmin) {
      const delCatBtn = document.createElement('button');
      delCatBtn.type = 'button';
      delCatBtn.className = 'btn btn-danger-outline btn-sm';
      delCatBtn.textContent = 'Устгах';
      delCatBtn.addEventListener('click', () => handleDeleteCategory(cat.id, cat.title));
      metaWrap.appendChild(delCatBtn);
    }

    header.appendChild(titleWrap);
    header.appendChild(metaWrap);
    card.appendChild(header);

    // Nominees List
    const list = document.createElement('div');
    list.className = 'nominees-list';

    const myChoice = appState.myVotes ? appState.myVotes[cat.id] : null;

    if (cat.nominees.length === 0) {
      const emptyEl = document.createElement('p');
      emptyEl.className = 'category-desc';
      emptyEl.textContent = 'Нэр дэвшигч хараахан алга. Доорх Others хэсгээр нэмээрэй!';
      list.appendChild(emptyEl);
    } else {
      cat.nominees.forEach((nom, idx) => {
        const pct = cat.totalVotes > 0 ? Math.round((nom.votes / cat.totalVotes) * 100) : 0;
        const isVoted = myChoice === nom.id;

        const item = document.createElement('div');
        item.className = `nominee-item ${isVoted ? 'voted' : ''}`;
        item.addEventListener('click', (e) => {
          if (e.target.closest('button')) return;
          handleVote(cat.id, nom.id, nom.name);
        });

        const progress = document.createElement('div');
        progress.className = 'nominee-progress';
        progress.style.width = `${pct}%`;
        item.appendChild(progress);

        const content = document.createElement('div');
        content.className = 'nominee-content';

        const left = document.createElement('div');
        left.className = 'nominee-left';

        const rank = document.createElement('div');
        rank.className = `rank-badge ${idx === 0 && nom.votes > 0 ? 'top-1' : ''}`;
        rank.textContent = `#${idx + 1}`;
        left.appendChild(rank);

        const info = document.createElement('div');
        info.className = 'nominee-info';

        const nameRow = document.createElement('div');
        nameRow.className = 'nominee-name-row';

        const nameEl = document.createElement('span');
        nameEl.className = 'nominee-name';
        nameEl.textContent = nom.name;
        nameRow.appendChild(nameEl);

        if (nom.addedByViewer) {
          const vTag = document.createElement('span');
          vTag.className = 'viewer-tag';
          vTag.textContent = 'Үзэгч нэмсэн';
          nameRow.appendChild(vTag);
        }

        if (isVoted) {
          const myTag = document.createElement('span');
          myTag.className = 'voted-tag';
          myTag.textContent = '✓ Таны санал';
          nameRow.appendChild(myTag);
        }

        info.appendChild(nameRow);

        if (nom.subtitle) {
          const subEl = document.createElement('div');
          subEl.className = 'nominee-subtitle';
          subEl.textContent = nom.subtitle;
          info.appendChild(subEl);
        }

        left.appendChild(info);

        const right = document.createElement('div');
        right.className = 'nominee-right';

        const stats = document.createElement('div');
        stats.className = 'vote-stats';
        stats.innerHTML = `<div class="vote-pct">${pct}%</div><div class="vote-count">${nom.votes} санал</div>`;
        right.appendChild(stats);

        if (isAdmin) {
          const delNomBtn = document.createElement('button');
          delNomBtn.type = 'button';
          delNomBtn.className = 'btn btn-danger-outline btn-sm';
          delNomBtn.textContent = '✕';
          delNomBtn.title = 'Нэр дэвшигчийг хасах';
          delNomBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            handleDeleteNominee(cat.id, nom.id, nom.name);
          });
          right.appendChild(delNomBtn);
        }

        content.appendChild(left);
        content.appendChild(right);
        item.appendChild(content);
        list.appendChild(item);
      });
    }

    card.appendChild(list);

    // "Others" Live Add Section for Viewers
    const othersBox = document.createElement('div');
    othersBox.className = 'others-box';

    const othersLabel = document.createElement('div');
    othersLabel.className = 'others-label';
    othersLabel.textContent = '➕ Others — Өөр артист / нэр дэвшигч live нэмэх';
    othersBox.appendChild(othersLabel);

    const othersForm = document.createElement('form');
    othersForm.className = 'others-form';

    const otherInput = document.createElement('input');
    otherInput.type = 'text';
    otherInput.placeholder = 'Артист эсвэл дууны нэр...';
    otherInput.maxLength = 60;
    otherInput.required = true;
    otherInput.dataset.otherInput = cat.id;
    if (draftInputs[cat.id]) otherInput.value = draftInputs[cat.id];

    const otherBtn = document.createElement('button');
    otherBtn.type = 'submit';
    otherBtn.className = 'btn btn-gold btn-sm';
    otherBtn.textContent = 'Нэмээд санал өгөх';

    othersForm.appendChild(otherInput);
    othersForm.appendChild(otherBtn);
    othersForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const name = otherInput.value.trim();
      if (!name) return;
      try {
        const res = await apiFetch('/api/nominees/other', {
          method: 'POST',
          body: JSON.stringify({ categoryId: cat.id, name, voterId }),
        });
        otherInput.value = '';
        appState = res.state;
        renderCategories();
        showToast(
          res.created
            ? `🔥 "${res.nominee.name}" live нэмэгдэж санал бүртгэгдлээ!`
            : `✓ "${res.nominee.name}" руу таны санал бүртгэгдлээ!`
        );
      } catch (err) {
        showToast(`⚠️ ${err.message}`);
      }
    });

    othersBox.appendChild(othersForm);
    card.appendChild(othersBox);

    // Admin Inline Add Official Nominee
    if (isAdmin) {
      const adminCatControls = document.createElement('div');
      adminCatControls.className = 'admin-cat-controls';

      const addNomForm = document.createElement('form');
      addNomForm.className = 'admin-add-nominee-form';

      const nomNameInput = document.createElement('input');
      nomNameInput.type = 'text';
      nomNameInput.placeholder = 'Admin: Албан ёсны нэр дэвшигч...';
      nomNameInput.maxLength = 60;
      nomNameInput.required = true;

      const nomSubInput = document.createElement('input');
      nomSubInput.type = 'text';
      nomSubInput.placeholder = 'Тайлбар (заавал биш)';
      nomSubInput.maxLength = 50;

      const addNomBtn = document.createElement('button');
      addNomBtn.type = 'submit';
      addNomBtn.className = 'btn btn-secondary btn-sm';
      addNomBtn.textContent = '+ Нэмэх';

      addNomForm.appendChild(nomNameInput);
      addNomForm.appendChild(nomSubInput);
      addNomForm.appendChild(addNomBtn);
      addNomForm.addEventListener('submit', async (e) => {
        e.preventDefault();
        try {
          const res = await apiFetch('/api/admin/nominees', {
            method: 'POST',
            body: JSON.stringify({
              categoryId: cat.id,
              name: nomNameInput.value.trim(),
              subtitle: nomSubInput.value.trim(),
            }),
          });
          nomNameInput.value = '';
          nomSubInput.value = '';
          appState = { ...res.state, myVotes: appState?.myVotes || {} };
          renderCategories();
          showToast(`✓ "${res.nominee.name}" нэмэгдлээ`);
        } catch (err) {
          showToast(`⚠️ ${err.message}`);
        }
      });

      adminCatControls.appendChild(addNomForm);
      card.appendChild(adminCatControls);
    }

    categoriesContainerEl.appendChild(card);
  });
}

// Actions
async function handleVote(categoryId, nomineeId, nomineeName) {
  try {
    const res = await apiFetch('/api/vote', {
      method: 'POST',
      body: JSON.stringify({ categoryId, nomineeId, voterId }),
    });
    appState = res.state;
    renderCategories();
    if (res.changed) {
      showToast(`🔥 "${nomineeName}" дээр санал бүртгэгдлээ!`);
    } else {
      showToast(`✓ Та "${nomineeName}"-д саналаа өгсөн байна.`);
    }
  } catch (err) {
    showToast(`⚠️ ${err.message}`);
  }
}

async function handleDeleteCategory(categoryId, title) {
  if (!confirm(`"${title}" номинацийг устгах уу?`)) return;
  try {
    const res = await apiFetch(`/api/admin/categories/${encodeURIComponent(categoryId)}`, {
      method: 'DELETE',
    });
    if (activeCategoryFilter === categoryId) activeCategoryFilter = 'ALL';
    appState = { ...res.state, myVotes: appState?.myVotes || {} };
    renderTabs();
    renderCategories();
    showToast('🗑 Номинаци устгагдлаа');
  } catch (err) {
    showToast(`⚠️ ${err.message}`);
  }
}

async function handleDeleteNominee(categoryId, nomineeId, name) {
  if (!confirm(`"${name}" нэр дэвшигчийг хасах уу?`)) return;
  try {
    const res = await apiFetch(
      `/api/admin/nominees/${encodeURIComponent(categoryId)}/${encodeURIComponent(nomineeId)}`,
      { method: 'DELETE' }
    );
    appState = { ...res.state, myVotes: appState?.myVotes || {} };
    renderCategories();
    showToast('🗑 Нэр дэвшигч хасагдлаа');
  } catch (err) {
    showToast(`⚠️ ${err.message}`);
  }
}

// Admin Modal & Auth
adminCornerBtn.addEventListener('click', () => {
  if (isAdmin) {
    adminPanelEl.scrollIntoView({ behavior: 'smooth' });
    return;
  }
  adminLoginError.classList.add('hidden');
  adminPasswordInput.value = '';
  adminModal.classList.remove('hidden');
  setTimeout(() => adminPasswordInput.focus(), 50);
});

function closeModal() {
  adminModal.classList.add('hidden');
}

closeAdminModal.addEventListener('click', closeModal);
cancelAdminModal.addEventListener('click', closeModal);
adminModal.addEventListener('click', (e) => {
  if (e.target === adminModal) closeModal();
});

adminLoginForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  adminLoginError.classList.add('hidden');
  try {
    const res = await apiFetch('/api/admin/login', {
      method: 'POST',
      body: JSON.stringify({ password: adminPasswordInput.value }),
    });
    adminToken = res.token;
    localStorage.setItem(ADMIN_TOKEN_KEY, adminToken);
    isAdmin = true;
    closeModal();
    updateAdminUI();
    renderCategories();
    showToast('⚡ Admin эрхээр амжилттай нэвтэрлээ!');
  } catch (err) {
    adminLoginError.textContent = err.message;
    adminLoginError.classList.remove('hidden');
  }
});

adminLogoutBtn.addEventListener('click', async () => {
  await apiFetch('/api/admin/logout', { method: 'POST' }).catch(() => {});
  adminToken = '';
  isAdmin = false;
  localStorage.removeItem(ADMIN_TOKEN_KEY);
  updateAdminUI();
  renderCategories();
  showToast('Admin эрхээс гарлаа');
});

toggleVotingBtn.addEventListener('click', async () => {
  try {
    const res = await apiFetch('/api/admin/toggle-voting', { method: 'POST' });
    appState.votingOpen = res.votingOpen;
    renderCategories();
    showToast(res.votingOpen ? '▶ Санал хураалт нээгдлээ' : '⏸ Санал хураалт хаагдлаа');
  } catch (err) {
    showToast(`⚠️ ${err.message}`);
  }
});

resetVotesBtn.addEventListener('click', async () => {
  if (!confirm('Бүх саналын тоог 0 болгож тэглэх үү?')) return;
  try {
    const res = await apiFetch('/api/admin/reset-votes', { method: 'POST' });
    appState = { ...res.state, myVotes: {} };
    renderCategories();
    showToast('🔄 Бүх санал 0 болж тэглэгдлээ');
  } catch (err) {
    showToast(`⚠️ ${err.message}`);
  }
});

addCategoryForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  const title = document.getElementById('newCatTitle').value.trim();
  const description = document.getElementById('newCatDesc').value.trim();
  if (!title) return;
  try {
    const res = await apiFetch('/api/admin/categories', {
      method: 'POST',
      body: JSON.stringify({ title, description }),
    });
    document.getElementById('newCatTitle').value = '';
    document.getElementById('newCatDesc').value = '';
    appState = { ...res.state, myVotes: appState?.myVotes || {} };
    renderTabs();
    renderCategories();
    showToast(`✓ "${title}" номинаци нэмэгдлээ`);
  } catch (err) {
    showToast(`⚠️ ${err.message}`);
  }
});

// Initial load & Real-time SSE
async function init() {
  if (adminToken) {
    try {
      const me = await apiFetch('/api/admin/me');
      isAdmin = Boolean(me.isAdmin);
      if (!isAdmin) {
        adminToken = '';
        localStorage.removeItem(ADMIN_TOKEN_KEY);
      }
    } catch {
      isAdmin = false;
    }
  }

  const initial = await apiFetch(`/api/state?voterId=${encodeURIComponent(voterId)}`);
  appState = initial;
  renderTabs();
  renderCategories();

  const evtSource = new EventSource('/api/stream');
  const onStateEvent = (event) => {
    try {
      const incoming = JSON.parse(event.data);
      // Keep local voter's myVotes intact when receiving broadcast
      appState = {
        ...incoming,
        myVotes: appState?.myVotes || {},
      };
      renderTabs();
      renderCategories();
    } catch {
      // ignore malformed event
    }
  };
  evtSource.addEventListener('state', onStateEvent);
  evtSource.addEventListener('viewers', onStateEvent);
}

init();
