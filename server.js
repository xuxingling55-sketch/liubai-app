const express = require("express");
const initSqlJs = require("sql.js");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const multer = require("multer");
const cors = require("cors");
const path = require("path");
const fs = require("fs");

const app = express();
const PORT = process.env.PORT || 3000;
const JWT_SECRET = process.env.JWT_SECRET || "liubai-secret-" + Date.now();
const UPLOADS_DIR = path.join(__dirname, "uploads");
const DB_PATH = path.join(__dirname, "liubai.db");

if (!fs.existsSync(UPLOADS_DIR)) fs.mkdirSync(UPLOADS_DIR, { recursive: true });

// ===== Database (sql.js) =====
let db;
let SQL;

async function initDb() {
  SQL = await initSqlJs();
  if (fs.existsSync(DB_PATH)) {
    const buf = fs.readFileSync(DB_PATH);
    db = new SQL.Database(buf);
  } else {
    db = new SQL.Database();
  }
  db.run("PRAGMA foreign_keys = ON");
  return db;
}

function saveDb() {
  const data = db.export();
  const buf = Buffer.from(data);
  fs.writeFileSync(DB_PATH, buf);
}

// SQLite helpers (mimicking better-sqlite3 API)
function dbRun(sql, params = []) {
  db.run(sql, params);
  saveDb();
}
function dbGet(sql, params = []) {
  const stmt = db.prepare(sql);
  stmt.bind(params);
  let result = null;
  if (stmt.step()) result = stmt.getAsObject();
  stmt.free();
  return result;
}
function dbAll(sql, params = []) {
  const stmt = db.prepare(sql);
  stmt.bind(params);
  const results = [];
  while (stmt.step()) results.push(stmt.getAsObject());
  stmt.free();
  return results;
}

function setupTables() {
  db.run(`CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    email TEXT UNIQUE NOT NULL,
    username TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  )`);
  db.run(`CREATE TABLE IF NOT EXISTS posts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL,
    type TEXT NOT NULL CHECK(type IN ('text','link','image')),
    content TEXT,
    title TEXT,
    link_url TEXT,
    image_url TEXT,
    quote TEXT,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (user_id) REFERENCES users(id)
  )`);
  db.run(`CREATE TABLE IF NOT EXISTS comments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    post_id INTEGER NOT NULL,
    user_id INTEGER NOT NULL,
    content TEXT NOT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (post_id) REFERENCES posts(id) ON DELETE CASCADE,
    FOREIGN KEY (user_id) REFERENCES users(id)
  )`);
  db.run(`CREATE TABLE IF NOT EXISTS likes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    post_id INTEGER NOT NULL,
    user_id INTEGER NOT NULL,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(post_id, user_id),
    FOREIGN KEY (post_id) REFERENCES posts(id) ON DELETE CASCADE,
    FOREIGN KEY (user_id) REFERENCES users(id)
  )`);
  db.run("CREATE INDEX IF NOT EXISTS idx_posts_created ON posts(created_at)");
  db.run("CREATE INDEX IF NOT EXISTS idx_comments_post ON comments(post_id)");
  db.run("CREATE INDEX IF NOT EXISTS idx_likes_post ON likes(post_id)");
  saveDb();
}

// Middleware
app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, "public")));
app.use("/uploads", express.static(UPLOADS_DIR));

const storage = multer.diskStorage({
  destination: UPLOADS_DIR,
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname);
    cb(null, Date.now() + "-" + Math.round(Math.random() * 1e9) + ext);
  },
});
const upload = multer({
  storage,
  limits: { fileSize: 10 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    cb(null, /\.(jpg|jpeg|png|gif|webp)$/i.test(path.extname(file.originalname)));
  },
});

// ============ Auth Middleware ============
function auth(req, res, next) {
  const header = req.headers.authorization;
  if (!header || !header.startsWith("Bearer ")) return res.status(401).json({ error: "请先登录" });
  try {
    req.user = jwt.verify(header.split(" ")[1], JWT_SECRET);
    next();
  } catch (e) {
    res.status(401).json({ error: "登录已过期，请重新登录" });
  }
}

// ============ Auth Routes ============
app.post("/api/register", (req, res) => {
  const { email, username, password } = req.body;
  if (!email || !username || !password) return res.status(400).json({ error: "请填写所有字段" });
  if (password.length < 6) return res.status(400).json({ error: "密码至少6位" });
  if (dbGet("SELECT id FROM users WHERE email = ?", [email])) {
    return res.status(400).json({ error: "该邮箱已注册" });
  }
  const hash = bcrypt.hashSync(password, 10);
  dbRun("INSERT INTO users (email, username, password_hash) VALUES (?, ?, ?)", [email, username, hash]);
  const user = dbGet("SELECT id, email, username FROM users WHERE email = ?", [email]);
  const token = jwt.sign({ id: user.id, username: user.username, email: user.email }, JWT_SECRET, { expiresIn: "30d" });
  res.json({ token, user });
});

app.post("/api/login", (req, res) => {
  const { email, password } = req.body;
  if (!email || !password) return res.status(400).json({ error: "请输入邮箱和密码" });
  const user = dbGet("SELECT * FROM users WHERE email = ?", [email]);
  if (!user || !bcrypt.compareSync(password, user.password_hash)) {
    return res.status(401).json({ error: "邮箱或密码错误" });
  }
  const token = jwt.sign({ id: user.id, username: user.username, email: user.email }, JWT_SECRET, { expiresIn: "30d" });
  res.json({ token, user: { id: user.id, username: user.username, email: user.email } });
});

app.get("/api/me", auth, (req, res) => res.json(req.user));

// ============ Post Routes ============
app.post("/api/posts", auth, upload.single("image"), (req, res) => {
  const { type, content, title, link_url, quote } = req.body;
  if (!type || !["text", "link", "image"].includes(type)) return res.status(400).json({ error: "类型无效" });
  let image_url = null;
  if (req.file) image_url = "/uploads/" + req.file.filename;

  dbRun(
    "INSERT INTO posts (user_id, type, content, title, link_url, image_url, quote) VALUES (?, ?, ?, ?, ?, ?, ?)",
    [req.user.id, type, content || null, title || null, link_url || null, image_url, quote || null]
  );
  const newPost = dbGet("SELECT id FROM posts ORDER BY id DESC LIMIT 1");
  const post = dbGet(
    `SELECT p.*, u.username, u.email,
      (SELECT COUNT(*) FROM likes WHERE post_id = p.id) as like_count,
      (SELECT COUNT(*) FROM comments WHERE post_id = p.id) as comment_count
    FROM posts p JOIN users u ON p.user_id = u.id WHERE p.id = ?`,
    [newPost.id]
  );
  res.json({ post });
});

app.get("/api/posts", (req, res) => {
  const page = parseInt(req.query.page) || 1;
  const limit = parseInt(req.query.limit) || 20;
  const offset = (page - 1) * limit;

  const posts = dbAll(
    `SELECT p.*, u.username, u.email,
      (SELECT COUNT(*) FROM likes WHERE post_id = p.id) as like_count,
      (SELECT COUNT(*) FROM comments WHERE post_id = p.id) as comment_count
    FROM posts p JOIN users u ON p.user_id = u.id
    ORDER BY p.created_at DESC LIMIT ? OFFSET ?`,
    [limit, offset]
  );

  let userId = null;
  try {
    const h = req.headers.authorization;
    if (h?.startsWith("Bearer ")) userId = jwt.verify(h.split(" ")[1], JWT_SECRET).id;
  } catch (e) {}

  if (userId) {
    const liked = dbAll("SELECT post_id FROM likes WHERE user_id = ?", [userId]).map((r) => r.post_id);
    posts.forEach((p) => (p.liked = liked.includes(p.id)));
  }

  const total = dbGet("SELECT COUNT(*) as count FROM posts").count;
  res.json({ posts, total, page, hasMore: offset + limit < total });
});

app.get("/api/posts/:id", (req, res) => {
  const post = dbGet(
    `SELECT p.*, u.username, u.email,
      (SELECT COUNT(*) FROM likes WHERE post_id = p.id) as like_count,
      (SELECT COUNT(*) FROM comments WHERE post_id = p.id) as comment_count
    FROM posts p JOIN users u ON p.user_id = u.id WHERE p.id = ?`,
    [req.params.id]
  );
  if (!post) return res.status(404).json({ error: "内容不存在" });

  const comments = dbAll(
    "SELECT c.*, u.username FROM comments c JOIN users u ON c.user_id = u.id WHERE c.post_id = ? ORDER BY c.created_at ASC",
    [req.params.id]
  );

  try {
    const h = req.headers.authorization;
    if (h?.startsWith("Bearer ")) {
      const uid = jwt.verify(h.split(" ")[1], JWT_SECRET).id;
      post.liked = !!dbGet("SELECT id FROM likes WHERE post_id = ? AND user_id = ?", [post.id, uid]);
    }
  } catch (e) {}

  res.json({ post, comments });
});

app.delete("/api/posts/:id", auth, (req, res) => {
  const post = dbGet("SELECT * FROM posts WHERE id = ?", [req.params.id]);
  if (!post) return res.status(404).json({ error: "内容不存在" });
  if (post.user_id !== req.user.id) return res.status(403).json({ error: "不能删除别人的内容" });
  dbRun("DELETE FROM posts WHERE id = ?", [req.params.id]);
  res.json({ success: true });
});

// ============ Comments ============
app.post("/api/posts/:id/comments", auth, (req, res) => {
  const { content } = req.body;
  if (!content?.trim()) return res.status(400).json({ error: "评论不能为空" });
  if (!dbGet("SELECT id FROM posts WHERE id = ?", [req.params.id])) return res.status(404).json({ error: "内容不存在" });

  dbRun("INSERT INTO comments (post_id, user_id, content) VALUES (?, ?, ?)", [req.params.id, req.user.id, content.trim()]);
  const newComment = dbGet("SELECT id FROM comments ORDER BY id DESC LIMIT 1");
  const comment = dbGet(
    "SELECT c.*, u.username FROM comments c JOIN users u ON c.user_id = u.id WHERE c.id = ?",
    [newComment.id]
  );
  res.json({ comment });
});

// ============ Likes ============
app.post("/api/posts/:id/like", auth, (req, res) => {
  if (!dbGet("SELECT id FROM posts WHERE id = ?", [req.params.id])) return res.status(404).json({ error: "内容不存在" });

  const existing = dbGet("SELECT id FROM likes WHERE post_id = ? AND user_id = ?", [req.params.id, req.user.id]);
  if (existing) {
    dbRun("DELETE FROM likes WHERE id = ?", [existing.id]);
  } else {
    dbRun("INSERT INTO likes (post_id, user_id) VALUES (?, ?)", [req.params.id, req.user.id]);
  }
  const count = dbGet("SELECT COUNT(*) as count FROM likes WHERE post_id = ?", [req.params.id]).count;
  res.json({ liked: !existing, like_count: count });
});

// ============ User ============
app.get("/api/users/:id/posts", (req, res) => {
  const posts = dbAll(
    `SELECT p.*, u.username, u.email,
      (SELECT COUNT(*) FROM likes WHERE post_id = p.id) as like_count,
      (SELECT COUNT(*) FROM comments WHERE post_id = p.id) as comment_count
    FROM posts p JOIN users u ON p.user_id = u.id WHERE p.user_id = ? ORDER BY p.created_at DESC`,
    [req.params.id]
  );
  const user = dbGet("SELECT username, email FROM users WHERE id = ?", [req.params.id]);
  res.json({ user, posts });
});

app.get("*", (req, res) => {
  if (!req.path.startsWith("/api") && !req.path.startsWith("/uploads")) {
    res.sendFile(path.join(__dirname, "public", "index.html"));
  }
});

// Health check
app.get("/health", (req, res) => res.json({ status: "ok", time: new Date().toISOString() }));

// ============ Start ============
initDb()
  .then(() => {
    setupTables();
    app.listen(PORT, "0.0.0.0", () => {
      console.log(`留白已启动 → http://0.0.0.0:${PORT}`);
      console.log(`Health check → http://0.0.0.0:${PORT}/health`);
    });
  })
  .catch((err) => {
    console.error("数据库初始化失败:", err.message);
    console.error(err.stack);
    // Start anyway so Railway logs are accessible
    app.listen(PORT, "0.0.0.0", () => {
      console.log(`服务已启动但数据库异常 → http://0.0.0.0:${PORT}`);
    });
  });
