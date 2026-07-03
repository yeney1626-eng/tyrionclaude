const API = '/api';

let state = {
  token: localStorage.getItem('relay_token') || null,
  user: JSON.parse(localStorage.getItem('relay_user') || 'null'),
  projects: [],
  activeProject: null,
  threads: [],
  activeThread: null,
};

// ---------- helpers ----------

function showToast(message, isError = false) {
  const el = document.getElementById('toast');
  el.textContent = message;
  el.className = 'toast is-visible' + (isError ? ' is-error' : '');
  clearTimeout(showToast._t);
  showToast._t = setTimeout(() => el.classList.remove('is-visible'), 3200);
}

async function api(path, options = {}) {
  const headers = { 'Content-Type': 'application/json', ...(options.headers || {}) };
  if (state.token) headers.Authorization = `Bearer ${state.token}`;

  const res = await fetch(`${API}${path}`, { ...options, headers });
  const data = await res.json().catch(() => ({}));

  if (!res.ok) {
    if (res.status === 401) doLogout();
    throw new Error(data.error || 'Something went wrong.');
  }
  return data;
}

function initials(name) {
  return name.split(' ').map((p) => p[0]).join('').slice(0, 2).toUpperCase();
}

function timeAgo(iso) {
  const diffMs = Date.now() - new Date(iso + 'Z').getTime();
  const mins = Math.round(diffMs / 60000);
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.round(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  return `${Math.round(hrs / 24)}d ago`;
}

// ---------- auth ----------

function persistSession(token, user) {
  state.token = token;
  state.user = user;
  localStorage.setItem('relay_token', token);
  localStorage.setItem('relay_user', JSON.stringify(user));
}

function doLogout() {
  state = { token: null, user: null, projects: [], activeProject: null, threads: [], activeThread: null };
  localStorage.removeItem('relay_token');
  localStorage.removeItem('relay_user');
  render();
}

document.querySelectorAll('.auth-tab').forEach((tab) => {
  tab.addEventListener('click', () => {
    document.querySelectorAll('.auth-tab').forEach((t) => t.classList.remove('is-active'));
    tab.classList.add('is-active');
    const isLogin = tab.dataset.tab === 'login';
    document.getElementById('form-login').hidden = !isLogin;
    document.getElementById('form-register').hidden = isLogin;
  });
});

document.getElementById('form-login').addEventListener('submit', async (e) => {
  e.preventDefault();
  try {
    const data = await api('/auth/login', {
      method: 'POST',
      body: JSON.stringify({
        email: document.getElementById('login-email').value,
        password: document.getElementById('login-password').value,
      }),
    });
    persistSession(data.token, data.user);
    await bootApp();
  } catch (err) {
    showToast(err.message, true);
  }
});

document.getElementById('form-register').addEventListener('submit', async (e) => {
  e.preventDefault();
  try {
    const data = await api('/auth/register', {
      method: 'POST',
      body: JSON.stringify({
        name: document.getElementById('reg-name').value,
        email: document.getElementById('reg-email').value,
        password: document.getElementById('reg-password').value,
      }),
    });
    persistSession(data.token, data.user);
    await bootApp();
  } catch (err) {
    showToast(err.message, true);
  }
});

document.getElementById('btn-logout').addEventListener('click', doLogout);

// ---------- projects ----------

async function loadProjects() {
  state.projects = await api('/projects');
  renderProjectList();
}

function renderProjectList() {
  const list = document.getElementById('project-list');
  list.innerHTML = '';
  state.projects.forEach((p) => {
    const li = document.createElement('li');
    li.textContent = p.name;
    if (state.activeProject && state.activeProject.id === p.id) li.classList.add('is-active');
    li.addEventListener('click', () => openProject(p));
    list.appendChild(li);
  });
}

async function openProject(project) {
  state.activeProject = project;
  state.activeThread = null;
  document.getElementById('main-empty').hidden = true;
  document.getElementById('main-project').hidden = false;
  document.getElementById('project-title').textContent = project.name;
  renderProjectList();
  renderMembers();
  await loadThreads();
  document.getElementById('chat-panel').hidden = true;
  document.getElementById('chat-panel-empty').hidden = false;
}

function renderMembers() {
  const wrap = document.getElementById('member-avatars');
  wrap.innerHTML = '';
  (state.activeProject.members || []).forEach((m) => {
    const div = document.createElement('div');
    div.className = 'avatar';
    div.title = `${m.name} <${m.email}>`;
    div.textContent = initials(m.name);
    wrap.appendChild(div);
  });
}

// ---------- threads ----------

async function loadThreads() {
  state.threads = await api(`/projects/${state.activeProject.id}/threads`);
  renderThreadList();
}

function renderThreadList() {
  const list = document.getElementById('thread-list');
  list.innerHTML = '';
  state.threads.forEach((t) => {
    const li = document.createElement('li');
    if (state.activeThread && state.activeThread.id === t.id) li.classList.add('is-active');

    const title = document.createElement('div');
    title.className = 'thread-title';
    title.textContent = t.title;
    li.appendChild(title);

    if (t.last) {
      const preview = document.createElement('div');
      preview.className = 'thread-preview';
      const who = t.last.role === 'assistant' ? 'Claude' : t.last.user_name || 'Someone';
      preview.textContent = `${who}: ${t.last.content}`;
      li.appendChild(preview);
    }

    li.addEventListener('click', () => openThread(t));
    list.appendChild(li);
  });
}

async function openThread(thread) {
  state.activeThread = thread;
  renderThreadList();
  document.getElementById('chat-panel-empty').hidden = true;
  document.getElementById('chat-panel').hidden = false;
  await loadMessages();
}

// ---------- messages ----------

async function loadMessages() {
  const messages = await api(`/threads/${state.activeThread.id}/messages`);
  renderMessages(messages);
  renderRelayStrip(messages);
}

function renderMessages(messages) {
  const scroll = document.getElementById('chat-scroll');
  scroll.innerHTML = '';
  messages.forEach((m) => appendMessageEl(m));
  scroll.scrollTop = scroll.scrollHeight;
}

function appendMessageEl(m, pending = false) {
  const scroll = document.getElementById('chat-scroll');
  const wrap = document.createElement('div');
  wrap.className = `msg msg-${m.role}` + (pending ? ' msg-pending' : '');

  const meta = document.createElement('div');
  meta.className = 'msg-meta';
  const who = m.role === 'assistant' ? 'Claude' : m.user_name || state.user.name;
  const when = m.created_at ? timeAgo(m.created_at) : 'sending…';
  meta.textContent = `${who} · ${when}`;
  wrap.appendChild(meta);

  const bubble = document.createElement('div');
  bubble.className = 'msg-bubble';
  bubble.textContent = m.content;
  wrap.appendChild(bubble);

  scroll.appendChild(wrap);
  scroll.scrollTop = scroll.scrollHeight;
  return wrap;
}

// The relay strip: who has touched this thread, in order, ending in "you".
function renderRelayStrip(messages) {
  const strip = document.getElementById('relay-strip');
  strip.innerHTML = '';

  const contributors = [];
  messages
    .filter((m) => m.role === 'user')
    .forEach((m) => {
      if (contributors[contributors.length - 1] !== m.user_name) contributors.push(m.user_name);
    });

  if (contributors.length === 0) {
    strip.innerHTML = `<span class="relay-node is-current">You open this thread</span>`;
    return;
  }

  contributors.forEach((name, i) => {
    if (i > 0) {
      const arrow = document.createElement('span');
      arrow.className = 'relay-arrow';
      arrow.textContent = '→';
      strip.appendChild(arrow);
    }
    const node = document.createElement('span');
    const isLast = i === contributors.length - 1;
    node.className = 'relay-node' + (isLast ? ' is-current' : '');
    node.textContent = name;
    strip.appendChild(node);
  });
}

document.getElementById('form-message').addEventListener('submit', async (e) => {
  e.preventDefault();
  const input = document.getElementById('message-input');
  const content = input.value.trim();
  if (!content) return;

  const sendBtn = document.getElementById('btn-send');
  input.value = '';
  sendBtn.disabled = true;

  appendMessageEl({ role: 'user', content, user_name: state.user.name });
  const pendingEl = appendMessageEl({ role: 'assistant', content: 'Thinking…' }, true);

  try {
    const reply = await api(`/threads/${state.activeThread.id}/messages`, {
      method: 'POST',
      body: JSON.stringify({ content }),
    });
    pendingEl.remove();
    appendMessageEl(reply);
    await loadMessages();
    await loadThreads();
  } catch (err) {
    pendingEl.remove();
    showToast(err.message, true);
  } finally {
    sendBtn.disabled = false;
  }
});

document.getElementById('message-input').addEventListener('input', (e) => {
  e.target.style.height = 'auto';
  e.target.style.height = Math.min(e.target.scrollHeight, 140) + 'px';
});
document.getElementById('message-input').addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.shiftKey) {
    e.preventDefault();
    document.getElementById('form-message').requestSubmit();
  }
});

// ---------- modals ----------

function openModal(id) { document.getElementById(id).hidden = false; }
function closeModal(id) { document.getElementById(id).hidden = true; }

document.querySelectorAll('[data-close-modal]').forEach((btn) =>
  btn.addEventListener('click', () => btn.closest('.modal').setAttribute('hidden', ''))
);

document.getElementById('btn-new-project').addEventListener('click', () => openModal('modal-project'));
document.getElementById('form-project').addEventListener('submit', async (e) => {
  e.preventDefault();
  const nameInput = document.getElementById('project-name');
  try {
    await api('/projects', { method: 'POST', body: JSON.stringify({ name: nameInput.value }) });
    nameInput.value = '';
    closeModal('modal-project');
    await loadProjects();
    showToast('Project created.');
  } catch (err) {
    showToast(err.message, true);
  }
});

document.getElementById('btn-new-thread').addEventListener('click', () => openModal('modal-thread'));
document.getElementById('form-thread').addEventListener('submit', async (e) => {
  e.preventDefault();
  const titleInput = document.getElementById('thread-title');
  try {
    await api(`/projects/${state.activeProject.id}/threads`, {
      method: 'POST',
      body: JSON.stringify({ title: titleInput.value }),
    });
    titleInput.value = '';
    closeModal('modal-thread');
    await loadThreads();
  } catch (err) {
    showToast(err.message, true);
  }
});

document.getElementById('btn-invite').addEventListener('click', () => openModal('modal-invite'));
document.getElementById('form-invite').addEventListener('submit', async (e) => {
  e.preventDefault();
  const emailInput = document.getElementById('invite-email');
  try {
    const member = await api(`/projects/${state.activeProject.id}/members`, {
      method: 'POST',
      body: JSON.stringify({ email: emailInput.value }),
    });
    emailInput.value = '';
    closeModal('modal-invite');
    showToast(`${member.name} added to the project.`);
    await loadProjects();
    state.activeProject = state.projects.find((p) => p.id === state.activeProject.id);
    renderMembers();
  } catch (err) {
    showToast(err.message, true);
  }
});

// ---------- boot ----------

async function bootApp() {
  document.getElementById('view-auth').hidden = true;
  document.getElementById('view-app').hidden = false;
  document.getElementById('who-am-i').innerHTML = `Signed in as<br><strong>${state.user.name}</strong>`;
  await loadProjects();
}

function render() {
  if (state.token && state.user) {
    bootApp();
  } else {
    document.getElementById('view-auth').hidden = false;
    document.getElementById('view-app').hidden = true;
  }
}

render();
