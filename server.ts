import express from "express";
import { createServer as createViteServer } from "vite";
import { createServer } from "http";
import { Server } from "socket.io";
import Database from "better-sqlite3";
import path from "path";
import { fileURLToPath } from "url";
import dotenv from "dotenv";

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const db = new Database("mural.db");
console.log("Database connected.");

try {
  const test = db.prepare("SELECT 1").get();
  console.log("Database test query successful:", test);
} catch (e) {
  console.error("Database test query failed:", e);
}

// Initialize Database
db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY,
    email TEXT UNIQUE,
    name TEXT,
    role TEXT DEFAULT 'student',
    points INTEGER DEFAULT 0,
    last_login TEXT
  );
`);

// Migration: Add columns if they don't exist
try {
  db.prepare("ALTER TABLE users ADD COLUMN last_login TEXT").run();
} catch (e: any) {}

try {
  db.prepare("ALTER TABLE activities ADD COLUMN subject TEXT").run();
} catch (e: any) {}

try {
  db.prepare("ALTER TABLE activities ADD COLUMN pdf_data TEXT").run();
} catch (e: any) {}

try {
  db.prepare("ALTER TABLE announcements ADD COLUMN is_important INTEGER DEFAULT 0").run();
} catch (e: any) {}

db.exec(`
  CREATE TABLE IF NOT EXISTS announcements (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT,
    content TEXT,
    date TEXT,
    is_important INTEGER DEFAULT 0,
    author_id TEXT,
    FOREIGN KEY(author_id) REFERENCES users(id)
  );

  CREATE TABLE IF NOT EXISTS activities (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT,
    description TEXT,
    deadline TEXT,
    points INTEGER,
    subject TEXT,
    pdf_data TEXT,
    author_id TEXT,
    FOREIGN KEY(author_id) REFERENCES users(id)
  );

  CREATE TABLE IF NOT EXISTS activity_completions (
    activity_id INTEGER,
    user_id TEXT,
    points_awarded INTEGER,
    PRIMARY KEY (activity_id, user_id),
    FOREIGN KEY(activity_id) REFERENCES activities(id),
    FOREIGN KEY(user_id) REFERENCES users(id)
  );

  CREATE TABLE IF NOT EXISTS announcement_views (
    announcement_id INTEGER,
    user_id TEXT,
    PRIMARY KEY (announcement_id, user_id),
    FOREIGN KEY(announcement_id) REFERENCES announcements(id),
    FOREIGN KEY(user_id) REFERENCES users(id)
  );

  CREATE TABLE IF NOT EXISTS student_activity_status (
    activity_id INTEGER,
    user_id TEXT,
    status TEXT DEFAULT 'pending',
    PRIMARY KEY (activity_id, user_id),
    FOREIGN KEY(activity_id) REFERENCES activities(id),
    FOREIGN KEY(user_id) REFERENCES users(id)
  );
`);

async function startServer() {
  console.log("Starting server...");
  const app = express();
  const httpServer = createServer(app);
  const io = new Server(httpServer, {
    cors: {
      origin: "*",
      methods: ["GET", "POST"]
    }
  });
  const PORT = 3000;

  const onlineUsers = new Set<string>();

  app.use(express.json({ limit: "5gb" }));

  io.on("connection", (socket) => {
    console.log("User connected:", socket.id);
    
    socket.on("user:identify", (userId) => {
      socket.data.userId = userId;
      onlineUsers.add(userId);
      console.log(`User identified: ${userId}`);
      broadcastUpdate("users:updated");
    });

    socket.on("disconnect", () => {
      if (socket.data.userId) {
        onlineUsers.delete(socket.data.userId);
        console.log(`User disconnected: ${socket.data.userId}`);
        broadcastUpdate("users:updated");
      }
    });
  });

  // Helper to broadcast updates
  const broadcastUpdate = (event: string, data?: any) => {
    io.emit(event, data);
  };

  app.get("/api/health", (req, res) => {
    res.json({ status: "ok", time: new Date().toISOString() });
  });

  // Middleware to check if user is leader
  const isLeader = (req: express.Request, res: express.Response, next: express.NextFunction) => {
    const userId = req.headers["x-user-id"] as string;
    if (!userId) return res.status(401).json({ error: "Unauthorized" });
    
    const user = db.prepare("SELECT role FROM users WHERE id = ?").get(userId) as { role: string } | undefined;
    if (user?.role === "leader") {
      next();
    } else {
      res.status(403).json({ error: "Forbidden" });
    }
  };

  // --- Backup & Persistence Routes ---
  app.get("/api/admin/export", isLeader, (req, res) => {
    try {
      const users = db.prepare("SELECT * FROM users").all();
      const announcements = db.prepare("SELECT * FROM announcements").all();
      const activities = db.prepare("SELECT * FROM activities").all();
      const completions = db.prepare("SELECT * FROM activity_completions").all();
      const views = db.prepare("SELECT * FROM announcement_views").all();
      const studentStatus = db.prepare("SELECT * FROM student_activity_status").all();

      res.json({
        version: "1.0",
        timestamp: new Date().toISOString(),
        data: {
          users,
          announcements,
          activities,
          completions,
          views,
          studentStatus
        }
      });
    } catch (e) {
      res.status(500).json({ error: "Export failed" });
    }
  });

  app.post("/api/admin/import", isLeader, (req, res) => {
    const { data } = req.body;
    if (!data) return res.status(400).json({ error: "No data provided" });

    try {
      const currentUserId = req.headers["x-user-id"] as string;
      // Get current user data before clearing
      const currentUser = db.prepare("SELECT * FROM users WHERE id = ?").get(currentUserId) as any;
      
      if (!currentUser) {
        return res.status(400).json({ error: "Current user not found in database" });
      }

      db.transaction(() => {
        // Clear existing content but be careful with users
        db.prepare("DELETE FROM announcement_views").run();
        db.prepare("DELETE FROM activity_completions").run();
        db.prepare("DELETE FROM student_activity_status").run();
        db.prepare("DELETE FROM announcements").run();
        db.prepare("DELETE FROM activities").run();
        
        // We DON'T delete all users anymore to prevent them from "disappearing"
        // if they joined after the backup. We will just update/insert from backup.
        
        // 1. Insert users from backup
        if (data.users && Array.isArray(data.users)) {
          const insertUser = db.prepare(`
            INSERT OR REPLACE INTO users (id, email, name, role, points, last_login)
            VALUES (?, ?, ?, ?, ?, ?)
          `);
          data.users.forEach((u: any) => {
            insertUser.run(u.id, u.email, u.name, u.role, u.points, u.last_login);
          });
        }

        // 2. Ensure current user exists and is a leader
        const checkUser = db.prepare("SELECT * FROM users WHERE id = ?").get(currentUserId);
        if (!checkUser) {
          db.prepare(`
            INSERT INTO users (id, email, name, role, points, last_login)
            VALUES (?, ?, ?, ?, ?, ?)
          `).run(currentUser.id, currentUser.email, currentUser.name, "leader", currentUser.points, currentUser.last_login);
        } else {
          db.prepare("UPDATE users SET role = 'leader' WHERE id = ?").run(currentUserId);
        }

        // 3. Insert other data
        if (data.activities && Array.isArray(data.activities)) {
          const insertActivity = db.prepare(`
            INSERT OR REPLACE INTO activities (id, title, description, deadline, points, subject, pdf_data, author_id)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
          `);
          data.activities.forEach((a: any) => insertActivity.run(a.id, a.title, a.description, a.deadline, a.points, a.subject, a.pdf_data, a.author_id));
        }

        if (data.announcements && Array.isArray(data.announcements)) {
          const insertAnnouncement = db.prepare(`
            INSERT OR REPLACE INTO announcements (id, title, content, date, is_important, author_id)
            VALUES (?, ?, ?, ?, ?, ?)
          `);
          data.announcements.forEach((an: any) => insertAnnouncement.run(an.id, an.title, an.content, an.date, an.is_important, an.author_id));
        }

        if (data.completions && Array.isArray(data.completions)) {
          const insertCompletion = db.prepare(`
            INSERT OR REPLACE INTO activity_completions (user_id, activity_id, points_awarded)
            VALUES (?, ?, ?)
          `);
          data.completions.forEach((c: any) => insertCompletion.run(c.user_id, c.activity_id, c.points_awarded || 0));
        }

        if (data.views && Array.isArray(data.views)) {
          const insertView = db.prepare(`
            INSERT OR REPLACE INTO announcement_views (user_id, announcement_id)
            VALUES (?, ?)
          `);
          data.views.forEach((v: any) => insertView.run(v.user_id, v.announcement_id));
        }

        if (data.studentStatus && Array.isArray(data.studentStatus)) {
          const insertStatus = db.prepare(`
            INSERT OR REPLACE INTO student_activity_status (activity_id, user_id, status)
            VALUES (?, ?, ?)
          `);
          data.studentStatus.forEach((s: any) => insertStatus.run(s.activity_id, s.user_id, s.status || 'completed'));
        }
      })();
      
      res.json({ message: "Backup restaurado com sucesso" });
      broadcastUpdate("backup:restored");
    } catch (e) {
      console.error("Import error:", e);
      res.status(500).json({ error: `Falha na importação: ${e instanceof Error ? e.message : 'Erro desconhecido'}` });
    }
  });

  // Auth / User Routes
  app.post("/api/auth/sync", (req, res) => {
    const { id, email, name } = req.body;

    const leaderEmails = [
      (process.env.LEADER_EMAIL || "vlp2@aluno.ifnmg.edu.br").toLowerCase(),
      "jblc@aluno.ifnmg.edu.br",
      "victorlopes177777@gmail.com"
    ];
    const userEmail = (email || "").toLowerCase();
    const role = leaderEmails.includes(userEmail) ? "leader" : "student";
    const lastLogin = new Date().toISOString();

    const existingUser = db.prepare("SELECT * FROM users WHERE id = ?").get(id) as any;
    if (!existingUser) {
      db.prepare("INSERT INTO users (id, email, name, role, last_login) VALUES (?, ?, ?, ?, ?)").run(id, email, name, role, lastLogin);
    } else {
      db.prepare("UPDATE users SET name = ?, role = ?, last_login = ? WHERE id = ?").run(name, role, lastLogin, id);
    }

    const user = db.prepare("SELECT * FROM users WHERE id = ?").get(id);
    broadcastUpdate("users:updated");
    res.json(user);
  });

  app.get("/api/users", (req, res) => {
    const users = db.prepare("SELECT id, name, email, points, role, last_login FROM users ORDER BY points DESC").all() as any[];
    const usersWithStatus = users.map(u => ({
      ...u,
      isOnline: onlineUsers.has(u.id)
    }));
    res.json(usersWithStatus);
  });

  // Announcements Routes
  app.get("/api/announcements", (req, res) => {
    const announcements = db.prepare("SELECT * FROM announcements ORDER BY date DESC").all();
    res.json(announcements);
  });

  app.post("/api/announcements", isLeader, (req, res) => {
    const { title, content, is_important, author_id } = req.body;
    const date = new Date().toISOString();
    const result = db.prepare("INSERT INTO announcements (title, content, date, is_important, author_id) VALUES (?, ?, ?, ?, ?)").run(title, content, date, is_important ? 1 : 0, author_id);
    broadcastUpdate("announcements:updated");
    res.json({ id: result.lastInsertRowid });
  });

  app.put("/api/announcements/:id", isLeader, (req, res) => {
    const { title, content, is_important } = req.body;
    db.prepare("UPDATE announcements SET title = ?, content = ?, is_important = ? WHERE id = ?").run(title, content, is_important ? 1 : 0, req.params.id);
    broadcastUpdate("announcements:updated");
    res.json({ success: true });
  });

  app.delete("/api/announcements/:id", isLeader, (req, res) => {
    db.prepare("DELETE FROM announcements WHERE id = ?").run(req.params.id);
    broadcastUpdate("announcements:updated");
    res.json({ success: true });
  });

  // Activities Routes
  app.get("/api/activities", (req, res) => {
    const activities = db.prepare("SELECT * FROM activities ORDER BY deadline ASC").all();
    res.json(activities);
  });

  app.post("/api/activities", isLeader, (req, res) => {
    const { title, description, deadline, points, subject, pdf_data, author_id } = req.body;
    const result = db.prepare("INSERT INTO activities (title, description, deadline, points, subject, pdf_data, author_id) VALUES (?, ?, ?, ?, ?, ?, ?)").run(title, description, deadline, points, subject, pdf_data, author_id);
    broadcastUpdate("activities:updated");
    res.json({ id: result.lastInsertRowid });
  });

  app.put("/api/activities/:id", isLeader, (req, res) => {
    const { title, description, deadline, points, subject, pdf_data } = req.body;
    db.prepare("UPDATE activities SET title = ?, description = ?, deadline = ?, points = ?, subject = ?, pdf_data = ? WHERE id = ?").run(title, description, deadline, points, subject, pdf_data, req.params.id);
    broadcastUpdate("activities:updated");
    res.json({ success: true });
  });

  app.delete("/api/activities/:id", isLeader, (req, res) => {
    db.prepare("DELETE FROM activities WHERE id = ?").run(req.params.id);
    broadcastUpdate("activities:updated");
    res.json({ success: true });
  });

  // Points Management
  app.get("/api/activities/:id/completions", isLeader, (req, res) => {
    const completions = db.prepare("SELECT user_id FROM activity_completions WHERE activity_id = ?").all();
    res.json(completions.map((c: any) => c.user_id));
  });

  app.post("/api/activities/:id/toggle-completion", isLeader, (req, res) => {
    const { userId, points } = req.body;
    const activityId = req.params.id;

    const existing = db.prepare("SELECT * FROM activity_completions WHERE activity_id = ? AND user_id = ?").get(activityId, userId);

    if (existing) {
      // Remove points
      db.prepare("DELETE FROM activity_completions WHERE activity_id = ? AND user_id = ?").run(activityId, userId);
      db.prepare("UPDATE users SET points = points - ? WHERE id = ?").run(points, userId);
      broadcastUpdate("users:updated");
      res.json({ status: "removed" });
    } else {
      // Add points
      db.prepare("INSERT INTO activity_completions (activity_id, user_id, points_awarded) VALUES (?, ?, ?)").run(activityId, userId, points);
      db.prepare("UPDATE users SET points = points + ? WHERE id = ?").run(points, userId);
      broadcastUpdate("users:updated");
      res.json({ status: "added" });
    }
  });

  // Manual points adjustment
  app.post("/api/users/:id/adjust-points", isLeader, (req, res) => {
    const { amount } = req.body;
    db.prepare("UPDATE users SET points = points + ? WHERE id = ?").run(amount, req.params.id);
    broadcastUpdate("users:updated");
    res.json({ success: true });
  });

  // Announcement Views
  app.get("/api/announcements/views", (req, res) => {
    const userId = req.headers["x-user-id"] as string;
    const views = db.prepare("SELECT announcement_id FROM announcement_views WHERE user_id = ?").all(userId);
    res.json(views.map((v: any) => v.announcement_id));
  });

  app.post("/api/announcements/:id/view", (req, res) => {
    const userId = req.headers["x-user-id"] as string;
    const announcementId = req.params.id;
    db.prepare("INSERT OR IGNORE INTO announcement_views (announcement_id, user_id) VALUES (?, ?)").run(announcementId, userId);
    res.json({ success: true });
  });

  // Student Activity Status
  app.get("/api/activities/status", (req, res) => {
    const userId = req.headers["x-user-id"] as string;
    const status = db.prepare("SELECT activity_id FROM student_activity_status WHERE user_id = ? AND status = 'completed'").all(userId);
    res.json(status.map((s: any) => s.activity_id));
  });

  app.post("/api/activities/:id/toggle-status", (req, res) => {
    const userId = req.headers["x-user-id"] as string;
    const activityId = req.params.id;
    
    const existing = db.prepare("SELECT * FROM student_activity_status WHERE activity_id = ? AND user_id = ?").get(activityId, userId);
    if (existing) {
      db.prepare("DELETE FROM student_activity_status WHERE activity_id = ? AND user_id = ?").run(activityId, userId);
      broadcastUpdate("activities:updated"); // Trigger refresh for status
      res.json({ status: "pending" });
    } else {
      db.prepare("INSERT INTO student_activity_status (activity_id, user_id, status) VALUES (?, ?, 'completed')").run(activityId, userId);
      broadcastUpdate("activities:updated"); // Trigger refresh for status
      res.json({ status: "completed" });
    }
  });

  // Vite middleware for development
  if (process.env.NODE_ENV !== "production") {
    console.log("Initializing Vite middleware...");
    try {
      const vite = await createViteServer({
        server: { middlewareMode: true },
        appType: "spa",
      });
      app.use(vite.middlewares);
      console.log("Vite middleware initialized.");
    } catch (e) {
      console.error("Failed to initialize Vite middleware:", e);
    }
  } else {
    app.use(express.static(path.join(__dirname, "dist")));
    app.get("*", (req, res) => {
      res.sendFile(path.join(__dirname, "dist", "index.html"));
    });
  }

  httpServer.listen(PORT, "0.0.0.0", () => {
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

startServer();
