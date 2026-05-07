// ===== State =====
const API = "";
let token = localStorage.getItem("liubai_token");
let user = JSON.parse(localStorage.getItem("liubai_user") || "null");
let currentView = "feed";

// ===== API Helpers =====
async function api(path, options = {}) {
  const headers = { "Content-Type": "application/json" };
  if (token) headers["Authorization"] = `Bearer ${token}`;
  if (options.body && !(options.body instanceof FormData)) {
    options.body = JSON.stringify(options.body);
  }
  if (options.body instanceof FormData) {
    delete headers["Content-Type"];
  }
  const res = await fetch(API + path, { headers, ...options });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || "出错了");
  return data;
}

// ===== Auth =====
function logout() {
  token = null;
  user = null;
  localStorage.removeItem("liubai_token");
  localStorage.removeItem("liubai_user");
  showView("feed");
  renderApp();
}

async function login(email, password) {
  const data = await api("/api/login", { method: "POST", body: { email, password } });
  token = data.token;
  user = data.user;
  localStorage.setItem("liubai_token", token);
  localStorage.setItem("liubai_user", JSON.stringify(user));
  showView("feed");
  renderApp();
}

async function register(email, username, password) {
  const data = await api("/api/register", { method: "POST", body: { email, username, password } });
  token = data.token;
  user = data.user;
  localStorage.setItem("liubai_token", token);
  localStorage.setItem("liubai_user", JSON.stringify(user));
  showView("feed");
  renderApp();
}

// ===== Routing =====
function showView(view, data = {}) {
  currentView = view;
  const pages = {
    feed: document.getElementById("feed-page"),
    login: document.getElementById("login-page"),
    register: document.getElementById("register-page"),
    create: document.getElementById("create-page"),
    detail: document.getElementById("detail-page"),
    user: document.getElementById("user-page"),
  };
  Object.values(pages).forEach((p) => p?.classList.add("hidden"));
  if (pages[view]) pages[view].classList.remove("hidden");
  window.scrollTo(0, 0);
}

// ===== Post Card Render =====
function renderPostCard(post, showFull = false) {
  const card = document.createElement("div");
  card.className = "post-card";
  card.setAttribute("data-id", post.id);

  const date = new Date(post.created_at + "Z").toLocaleDateString("zh-CN", {
    year: "numeric", month: "2-digit", day: "2-digit",
  });

  let html = `
    <div class="post-meta">
      <span class="author">${esc(post.username)}</span>
      <span>${date}</span>
    </div>`;

  if (post.title) {
    html += `<div class="post-title">${post.link_url
      ? `<a href="${esc(post.link_url)}" target="_blank" rel="noopener">${esc(post.title)}</a>`
      : esc(post.title)}</div>`;
  }

  if (post.quote) {
    html += `<div class="post-quote">${esc(post.quote)}</div>`;
  }

  if (post.image_url) {
    html += `<div class="post-image"><img src="${esc(post.image_url)}" alt="" loading="lazy" /></div>`;
  }

  if (post.link_url && !post.title) {
    html += `<a href="${esc(post.link_url)}" target="_blank" rel="noopener" class="post-link">
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/></svg>
      ${esc(post.link_url)}
    </a>`;
  }

  if (post.content) {
    const content = showFull ? post.content : (post.content.length > 200 ? post.content.slice(0, 200) + "..." : post.content);
    html += `<div class="post-content">${esc(content)}</div>`;
  }

  html += `
    <div class="post-actions">
      <button class="btn-icon like-btn ${post.liked ? "liked" : ""}" onclick="toggleLike(${post.id}, this)" data-id="${post.id}">
        <svg width="14" height="14" viewBox="0 0 24 24" fill="${post.liked ? "#e55" : "none"}" stroke="${post.liked ? "#e55" : "currentColor"}" stroke-width="2"><path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z"/></svg>
        <span class="like-count">${post.like_count || 0}</span>
      </button>
      <button class="comments-link" onclick="viewDetail(${post.id})">
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>
        ${post.comment_count || 0}
      </button>
      <button onclick="sharePost(${post.id})" title="分享">
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><line x1="8.59" y1="13.51" x2="17.42" y2="17.49"/><line x1="15.41" y1="6.51" x2="14.59" y2="10.49"/></svg>
      </button>
    </div>`;

  card.innerHTML = html;
  return card;
}

// ===== Feed =====
async function loadFeed(append = false) {
  const container = document.getElementById("feed-container");
  try {
    const data = await api("/api/posts?limit=20");
    if (!append) container.innerHTML = "";
    if (data.posts.length === 0 && !append) {
      container.innerHTML = '<p style="text-align:center;color:#ccc;padding:60px 0">还没有人留下什么。<br>来做第一个吧。</p>';
      return;
    }
    data.posts.forEach((post) => container.appendChild(renderPostCard(post)));
  } catch (e) {
    if (!append) container.innerHTML = `<p style="text-align:center;color:#ccc;padding:60px 0">加载失败：${esc(e.message)}</p>`;
  }
}

// ===== Detail =====
async function viewDetail(postId) {
  showView("detail");
  document.getElementById("detail-container").innerHTML = '<p style="text-align:center;color:#ccc;padding:40px">加载中...</p>';
  try {
    const data = await api(`/api/posts/${postId}`);
    const container = document.getElementById("detail-container");
    container.innerHTML = "";
    container.appendChild(renderPostCard(data.post, true));
    renderComments(data.comments, data.post.id);
  } catch (e) {
    document.getElementById("detail-container").innerHTML = `<p style="color:#c44">${esc(e.message)}</p>`;
  }
}

function renderComments(comments, postId) {
  const section = document.getElementById("comments-section");
  const list = document.getElementById("comments-list");
  section.classList.remove("hidden");

  if (comments.length === 0) {
    list.innerHTML = '<p style="color:#ccc;font-size:14px">还没有评论</p>';
  } else {
    list.innerHTML = comments
      .map(
        (c) => `
      <div class="comment-item">
        <div class="comment-header">
          <span class="comment-author">${esc(c.username)}</span>
          <span class="comment-time">${new Date(c.created_at + "Z").toLocaleDateString("zh-CN")}</span>
        </div>
        <div class="comment-body">${esc(c.content)}</div>
      </div>`
      )
      .join("");
  }

  document.getElementById("comment-input").setAttribute("data-post-id", postId);
}

async function submitComment() {
  const input = document.getElementById("comment-input");
  const postId = input.getAttribute("data-post-id");
  const content = input.value.trim();
  if (!content) return;
  if (!user) { toast("请先登录"); return; }

  try {
    const data = await api(`/api/posts/${postId}/comments`, {
      method: "POST",
      body: { content },
    });
    input.value = "";
    viewDetail(postId);
  } catch (e) {
    toast(e.message);
  }
}

// ===== Like =====
async function toggleLike(postId, btn) {
  if (!user) { toast("请先登录"); return; }

  const likeBtn = btn || document.querySelector(`.like-btn[data-id="${postId}"]`);
  const countEl = likeBtn?.querySelector(".like-count");
  const svg = likeBtn?.querySelector("svg");

  try {
    const data = await api(`/api/posts/${postId}/like`, { method: "POST" });
    if (likeBtn) {
      if (data.liked) {
        likeBtn.classList.add("liked");
        if (svg) { svg.setAttribute("fill", "#e55"); svg.setAttribute("stroke", "#e55"); }
      } else {
        likeBtn.classList.remove("liked");
        if (svg) { svg.setAttribute("fill", "none"); svg.setAttribute("stroke", "currentColor"); }
      }
      if (countEl) countEl.textContent = data.like_count;
    }
  } catch (e) {
    toast(e.message);
  }
}

// ===== Create Post =====
function switchPostType(type) {
  document.querySelectorAll(".type-tab").forEach((t) => t.classList.remove("active"));
  document.querySelector(`.type-tab[data-type="${type}"]`).classList.add("active");
  document.getElementById("create-type").value = type;
  document.getElementById("text-fields").classList.toggle("hidden", type !== "text");
  document.getElementById("link-fields").classList.toggle("hidden", type !== "link");
  document.getElementById("image-fields").classList.toggle("hidden", type !== "image");
}

async function createPost() {
  const type = document.getElementById("create-type").value;
  const form = new FormData();
  form.append("type", type);

  if (type === "text") {
    const content = document.getElementById("text-content").value.trim();
    if (!content) { toast("写点什么吧"); return; }
    form.append("content", content);
  } else if (type === "link") {
    const title = document.getElementById("link-title").value.trim();
    const url = document.getElementById("link-url").value.trim();
    const quote = document.getElementById("link-quote").value.trim();
    const thought = document.getElementById("link-thought").value.trim();
    if (!title || !url) { toast("至少填标题和链接"); return; }
    form.append("title", title);
    form.append("link_url", url);
    if (quote) form.append("quote", quote);
    if (thought) form.append("content", thought);
  } else if (type === "image") {
    const file = document.getElementById("image-file").files[0];
    const desc = document.getElementById("image-desc").value.trim();
    if (!file && !desc) { toast("上传图片或写点描述"); return; }
    if (file) form.append("image", file);
    if (desc) form.append("content", desc);
  }

  try {
    const headers = {};
    if (token) headers["Authorization"] = `Bearer ${token}`;
    const res = await fetch(API + "/api/posts", {
      method: "POST",
      headers,
      body: form,
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error);
    showView("feed");
    loadFeed();
    toast("已发布");
  } catch (e) {
    toast(e.message);
  }
}

// ===== Share =====
function sharePost(postId) {
  const url = `${window.location.origin}${window.location.pathname}#detail-${postId}`;
  if (navigator.clipboard) {
    navigator.clipboard.writeText(url).then(() => toast("链接已复制，可以发给朋友了"));
  }
}

// ===== User Page =====
async function viewUser(userId) {
  showView("user");
  document.getElementById("user-container").innerHTML = '<p style="text-align:center;color:#ccc;padding:40px">加载中...</p>';
  try {
    const data = await api(`/api/users/${userId}/posts`);
    const container = document.getElementById("user-container");
    container.innerHTML = "";
    if (data.posts.length === 0) {
      container.innerHTML = '<p style="text-align:center;color:#ccc;padding:40px">这里还是空的</p>';
      return;
    }
    data.posts.forEach((post) => container.appendChild(renderPostCard(post)));
  } catch (e) {
    document.getElementById("user-container").innerHTML = `<p style="color:#c44">${esc(e.message)}</p>`;
  }
}

// ===== Toast =====
function toast(msg) {
  const el = document.getElementById("toast");
  el.textContent = msg;
  el.classList.add("show");
  setTimeout(() => el.classList.remove("show"), 2000);
}

// ===== Escape =====
function esc(str) {
  if (!str) return "";
  const d = document.createElement("div");
  d.textContent = str;
  return d.innerHTML;
}

// ===== Init =====
function renderApp() {
  const loggedOut = document.querySelectorAll(".logged-out");
  const loggedIn = document.querySelectorAll(".logged-in");
  const usernameEl = document.getElementById("current-username");

  if (user) {
    loggedOut.forEach((el) => el.classList.add("hidden"));
    loggedIn.forEach((el) => el.classList.remove("hidden"));
    if (usernameEl) usernameEl.textContent = user.username;
  } else {
    loggedOut.forEach((el) => el.classList.remove("hidden"));
    loggedIn.forEach((el) => el.classList.add("hidden"));
  }

  if (currentView === "feed") loadFeed();
}

// Handle hash for direct post links
function handleHash() {
  const hash = window.location.hash;
  if (hash.startsWith("#detail-")) {
    const postId = hash.replace("#detail-", "");
    viewDetail(postId);
  }
}

// Event listeners
document.addEventListener("DOMContentLoaded", () => {
  renderApp();
  handleHash();
  switchPostType("text");
});

window.addEventListener("hashchange", handleHash);

// Login form
document.getElementById("login-form")?.addEventListener("submit", async (e) => {
  e.preventDefault();
  const email = document.getElementById("login-email").value;
  const password = document.getElementById("login-password").value;
  const err = document.getElementById("login-error");
  try {
    await login(email, password);
  } catch (ex) {
    err.textContent = ex.message;
  }
});

// Register form
document.getElementById("register-form")?.addEventListener("submit", async (e) => {
  e.preventDefault();
  const email = document.getElementById("reg-email").value;
  const username = document.getElementById("reg-username").value;
  const password = document.getElementById("reg-password").value;
  const err = document.getElementById("reg-error");
  try {
    await register(email, username, password);
  } catch (ex) {
    err.textContent = ex.message;
  }
});

// Comment submit on Enter
document.getElementById("comment-input")?.addEventListener("keydown", (e) => {
  if (e.key === "Enter") submitComment();
});
