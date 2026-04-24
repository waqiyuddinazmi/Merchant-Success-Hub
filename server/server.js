import { createServer } from "node:http";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import crypto from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const projectRoot = path.resolve(__dirname, "..");
const defaultDataDir = path.join(__dirname, "data");
const dataDir = process.env.DATA_DIR ? path.resolve(process.env.DATA_DIR) : defaultDataDir;
const dataPath = path.join(dataDir, "state.json");
const seedPath = path.join(__dirname, "data", "seed.json");
const distPath = path.join(projectRoot, "dist");
const port = Number(process.env.PORT || 3001);
const host = process.env.HOST || "0.0.0.0";
const allowOrigin = process.env.ALLOW_ORIGIN || "*";

function envValue(name, fallback) {
  return `${process.env[name] || fallback}`.trim();
}

const sessions = new Map();
const users = [
  {
    id: "u1",
    email: envValue("LEAD_USER_EMAIL", "waqiyuddin@merchantsuccesshub.app"),
    password: envValue("LEAD_USER_PASSWORD", "demo123"),
    name: envValue("LEAD_USER_NAME", "Waqiyuddin Azmi"),
    role: "Lead Merchant Success Manager",
    permissions: [
      "state:read",
      "analytics:view",
      "notes:create",
      "tasks:create",
      "tasks:update",
      "campaigns:create",
      "campaigns:update",
      "tickets:create",
      "tickets:update",
      "retention:create",
      "retention:update",
      "workspace:reset"
    ]
  },
  {
    id: "u2",
    email: envValue("STRATEGIST_USER_EMAIL", "marcus@merchantsuccesshub.app"),
    password: envValue("STRATEGIST_USER_PASSWORD", "demo123"),
    name: envValue("STRATEGIST_USER_NAME", "Marcus Lee"),
    role: "Merchant Growth Strategist",
    permissions: [
      "state:read",
      "analytics:view",
      "notes:create",
      "tasks:create",
      "tasks:update",
      "retention:create",
      "retention:update"
    ]
  }
];

async function readState() {
  if (!existsSync(dataPath)) {
    return readSeedState();
  }
  const content = await readFile(dataPath, "utf8");
  return syncRetentionAutomation(JSON.parse(content));
}

async function readSeedState() {
  const content = await readFile(seedPath, "utf8");
  return syncRetentionAutomation(JSON.parse(content));
}

async function writeState(state) {
  await mkdir(dataDir, { recursive: true });
  await writeFile(dataPath, `${JSON.stringify(syncRetentionAutomation(state), null, 2)}\n`, "utf8");
}

async function readBody(request) {
  const chunks = [];
  for await (const chunk of request) {
    chunks.push(chunk);
  }
  const raw = Buffer.concat(chunks).toString("utf8");
  return raw ? JSON.parse(raw) : {};
}

function sendJson(response, statusCode, payload) {
  response.writeHead(statusCode, {
    "Content-Type": "application/json",
    "Access-Control-Allow-Origin": allowOrigin,
    "Access-Control-Allow-Methods": "GET,POST,PATCH,OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type,Authorization"
  });
  response.end(JSON.stringify(payload));
}

function sendText(response, statusCode, payload, contentType = "text/plain; charset=utf-8") {
  response.writeHead(statusCode, {
    "Content-Type": contentType,
    "Access-Control-Allow-Origin": allowOrigin,
    "Access-Control-Allow-Methods": "GET,POST,PATCH,OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type,Authorization"
  });
  response.end(payload);
}

function notFound(response) {
  sendJson(response, 404, { error: "Not found" });
}

function unauthorized(response, message = "Authentication required") {
  sendJson(response, 401, { error: message });
}

function forbidden(response, message = "Permission denied") {
  sendJson(response, 403, { error: message });
}

function badRequest(response, message = "Invalid request") {
  sendJson(response, 400, { error: message });
}

function merchantStatus(health) {
  if (health >= 80) {
    return "healthy";
  }
  if (health >= 65) {
    return "watch";
  }
  return "risk";
}

function nowLabel() {
  return "Just now";
}

function advanceTaskStage(stage) {
  if (stage === "today") {
    return "thisWeek";
  }
  if (stage === "thisWeek") {
    return "done";
  }
  return "today";
}

function advanceCampaignStatus(status) {
  if (status === "Planning") {
    return "Active";
  }
  if (status === "Active") {
    return "Urgent";
  }
  return "Planning";
}

function advanceRetentionStage(stage) {
  if (stage === "atRisk") {
    return "negotiating";
  }
  if (stage === "negotiating") {
    return "saved";
  }
  return "atRisk";
}

function createSession(user) {
  const token = crypto.randomUUID();
  const session = {
    token,
    user: {
      id: user.id,
      email: user.email,
      name: user.name,
      role: user.role,
      permissions: user.permissions
    }
  };
  sessions.set(token, session);
  return session;
}

function sessionFromRequest(request) {
  const header = request.headers.authorization || "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : "";
  return token ? sessions.get(token) : null;
}

function requirePermission(response, session, permission, message) {
  if (!session.user.permissions.includes(permission)) {
    forbidden(response, message);
    return false;
  }
  return true;
}

function appendAuditLog(state, { actor, action, targetType, targetName, detail }) {
  if (!Array.isArray(state.auditLogs)) {
    state.auditLogs = [];
  }
  state.auditLogs.unshift({
    id: `a${Date.now()}${Math.floor(Math.random() * 1000)}`,
    time: nowLabel(),
    actor,
    action,
    targetType,
    targetName,
    detail
  });
}

function syncRetentionAutomation(state) {
  const plays = Array.isArray(state.retentionPlays) ? state.retentionPlays : [];
  const merchants = Array.isArray(state.merchants) ? state.merchants : [];
  if (!state.deliverySettings) {
    state.deliverySettings = {
      email: { enabled: true, target: "retention@merchantsuccesshub.app" },
      slack: { enabled: true, target: "#merchant-retention" },
      inApp: { enabled: true, target: "Workspace Inbox" }
    };
  }
  if (!Array.isArray(state.deliveryLogs)) {
    state.deliveryLogs = [];
  }
  const alerts = [];
  const reminders = [];
  const existingNotifications = Array.isArray(state.notifications) ? state.notifications : [];
  const readMap = new Map(existingNotifications.map((item) => [item.id, item.isRead]));

  merchants.forEach((merchant) => {
    const retention = merchant.retention || {};
    const daysToRenewal = daysUntilDate(retention.renewalDate);
    const activePlay = plays.find((play) => play.merchantId === merchant.id);
    const churnRisk = Number(retention.churnRisk || activePlay?.churnRisk || 0);

    if (churnRisk >= 70) {
      alerts.push({
        id: `alert-risk-${merchant.id}`,
        merchantId: merchant.id,
        severity: "high",
        title: `${merchant.name} is in churn danger`,
        detail: `Churn risk is ${churnRisk}% and needs an active save motion.`,
        dueInDays: daysToRenewal
      });
    } else if (churnRisk >= 40) {
      alerts.push({
        id: `alert-watch-${merchant.id}`,
        merchantId: merchant.id,
        severity: "medium",
        title: `${merchant.name} needs retention review`,
        detail: `Churn risk is ${churnRisk}% and should be reviewed before renewal.`,
        dueInDays: daysToRenewal
      });
    }

    if (Number.isFinite(daysToRenewal) && daysToRenewal <= 45) {
      reminders.push({
        id: `renewal-${merchant.id}`,
        merchantId: merchant.id,
        title: `${merchant.name} renewal is coming up`,
        dueInDays: daysToRenewal,
        renewalDate: retention.renewalDate,
        owner: activePlay?.owner || merchant.manager || "Success Team",
        detail: daysToRenewal <= 14
          ? "Renewal is within two weeks. Confirm offer, executive outreach, and renewal call."
          : "Renewal is within 45 days. Start reminder outreach and prepare a save or expansion motion."
      });
    }
  });

  state.retentionAlerts = alerts.sort((left, right) => severityRank(left.severity) - severityRank(right.severity));
  state.renewalReminders = reminders.sort((left, right) => left.dueInDays - right.dueInDays);
  state.notifications = buildNotifications(state.retentionAlerts, state.renewalReminders, readMap);
  return state;
}

function buildNotifications(alerts, reminders, readMap) {
  const alertNotifications = alerts.map((alert) => ({
    id: `notification-${alert.id}`,
    sourceType: "alert",
    severity: alert.severity,
    title: alert.title,
    detail: alert.detail,
    merchantId: alert.merchantId,
    dueInDays: alert.dueInDays,
    isRead: readMap.get(`notification-${alert.id}`) || false
  }));

  const reminderNotifications = reminders.map((reminder) => ({
    id: `notification-${reminder.id}`,
    sourceType: "reminder",
    severity: reminder.dueInDays <= 14 ? "high" : "medium",
    title: reminder.title,
    detail: reminder.detail,
    merchantId: reminder.merchantId,
    dueInDays: reminder.dueInDays,
    isRead: readMap.get(`notification-${reminder.id}`) || false
  }));

  return [...alertNotifications, ...reminderNotifications].sort((left, right) => {
    const severityDelta = severityRank(left.severity) - severityRank(right.severity);
    if (severityDelta !== 0) {
      return severityDelta;
    }
    return left.dueInDays - right.dueInDays;
  });
}

function dispatchNotification(state, notification, channel, actor) {
  const setting = state.deliverySettings?.[channel];
  if (!setting?.enabled) {
    return { error: `${titleCaseWord(channel)} channel is disabled` };
  }
  state.deliveryLogs.unshift({
    id: `delivery-${Date.now()}-${Math.floor(Math.random() * 1000)}`,
    notificationId: notification.id,
    channel,
    target: setting.target,
    title: notification.title,
    deliveredAt: nowLabel(),
    actor
  });
  appendAuditLog(state, {
    actor,
    action: "notification_dispatched",
    targetType: "notification",
    targetName: notification.title,
    detail: `${titleCaseWord(channel)} delivery queued to ${setting.target}.`
  });
  return { ok: true };
}

function titleCaseWord(value) {
  return value.charAt(0).toUpperCase() + value.slice(1);
}

function contentTypeFor(filePath) {
  const extension = path.extname(filePath).toLowerCase();
  if (extension === ".html") {
    return "text/html; charset=utf-8";
  }
  if (extension === ".js") {
    return "text/javascript; charset=utf-8";
  }
  if (extension === ".css") {
    return "text/css; charset=utf-8";
  }
  if (extension === ".json") {
    return "application/json; charset=utf-8";
  }
  if (extension === ".svg") {
    return "image/svg+xml";
  }
  if (extension === ".png") {
    return "image/png";
  }
  if (extension === ".jpg" || extension === ".jpeg") {
    return "image/jpeg";
  }
  if (extension === ".ico") {
    return "image/x-icon";
  }
  return "application/octet-stream";
}

async function serveStaticAsset(response, filePath) {
  if (!existsSync(filePath)) {
    return false;
  }
  const content = await readFile(filePath);
  sendText(response, 200, content, contentTypeFor(filePath));
  return true;
}

function daysUntilDate(dateString) {
  if (!dateString) {
    return Number.POSITIVE_INFINITY;
  }
  const target = new Date(dateString);
  if (Number.isNaN(target.getTime())) {
    return Number.POSITIVE_INFINITY;
  }
  const now = new Date();
  const diff = target.getTime() - now.getTime();
  return Math.ceil(diff / (1000 * 60 * 60 * 24));
}

function severityRank(severity) {
  if (severity === "high") {
    return 0;
  }
  if (severity === "medium") {
    return 1;
  }
  return 2;
}

function readString(value, { field, max = 160, required = true } = {}) {
  const nextValue = `${value ?? ""}`.trim();
  if (!nextValue) {
    return required ? { error: `${field} is required` } : { value: "" };
  }
  if (nextValue.length > max) {
    return { error: `${field} must be ${max} characters or fewer` };
  }
  return { value: nextValue };
}

function readNumber(value, { field, min = 0, max = Number.POSITIVE_INFINITY } = {}) {
  const nextValue = Number(value);
  if (!Number.isFinite(nextValue) || nextValue < min || nextValue > max) {
    return { error: `${field} must be a valid number` };
  }
  return { value: nextValue };
}

function readEnum(value, { field, allowed } = {}) {
  if (!allowed.includes(value)) {
    return { error: `${field} must be one of: ${allowed.join(", ")}` };
  }
  return { value };
}

function readDate(value, { field } = {}) {
  const nextValue = `${value ?? ""}`.trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(nextValue)) {
    return { error: `${field} must be a valid date in YYYY-MM-DD format` };
  }
  return { value: nextValue };
}

function resolveMerchant(state, merchantId) {
  return state.merchants.find((item) => item.id === merchantId);
}

const server = createServer(async (request, response) => {
  const url = new URL(request.url, `http://${host}:${port}`);

  if (request.method === "OPTIONS") {
    sendJson(response, 200, {});
    return;
  }

  try {
    if (request.method === "GET" && url.pathname === "/health") {
      sendJson(response, 200, {
        ok: true,
        service: "merchant-success-hub",
        time: new Date().toISOString()
      });
      return;
    }

    if (request.method === "POST" && url.pathname === "/api/login") {
      const body = await readBody(request);
      const user = users.find((item) => item.email === body.email && item.password === body.password);
      if (!user) {
        unauthorized(response, "Invalid email or password");
        return;
      }
      sendJson(response, 200, createSession(user));
      return;
    }

    if (request.method === "GET" && url.pathname === "/api/session") {
      const session = sessionFromRequest(request);
      if (!session) {
        unauthorized(response);
        return;
      }
      sendJson(response, 200, session);
      return;
    }

    if (request.method === "POST" && url.pathname === "/api/logout") {
      const session = sessionFromRequest(request);
      if (session) {
        sessions.delete(session.token);
      }
      sendJson(response, 200, { ok: true });
      return;
    }

    let session = null;
    if (url.pathname.startsWith("/api/")) {
      session = sessionFromRequest(request);
      if (!session) {
        unauthorized(response);
        return;
      }
    }

    if (request.method === "GET" && url.pathname === "/api/state") {
      if (!requirePermission(response, session, "state:read", "Your role cannot access workspace data")) {
        return;
      }
      sendJson(response, 200, await readState());
      return;
    }

    if (request.method === "POST" && url.pathname === "/api/reset") {
      if (!requirePermission(response, session, "workspace:reset", "Only workspace leads can reset demo data")) {
        return;
      }
      const state = await readSeedState();
      appendAuditLog(state, {
        actor: session.user.name,
        action: "workspace_reset",
        targetType: "workspace",
        targetName: "Merchant Success Hub",
        detail: "Workspace data was reset to the seeded demo state."
      });
      await writeState(state);
      sendJson(response, 200, state);
      return;
    }

    if (request.method === "POST" && url.pathname === "/api/notes") {
      if (!requirePermission(response, session, "notes:create", "Your role cannot create notes")) {
        return;
      }
      const state = await readState();
      const body = await readBody(request);
      const merchant = resolveMerchant(state, body.merchantId);
      const authorResult = readString(body.author, { field: "Author", max: 80 });
      const noteResult = readString(body.body, { field: "Note", max: 400 });
      if (!merchant) {
        badRequest(response, "Merchant not found");
        return;
      }
      if (authorResult.error || noteResult.error) {
        badRequest(response, authorResult.error || noteResult.error);
        return;
      }
      state.notes.unshift({
        id: `n${Date.now()}`,
        merchantId: body.merchantId,
        author: authorResult.value,
        body: noteResult.value,
        time: nowLabel()
      });
      appendAuditLog(state, {
        actor: session.user.name,
        action: "note_created",
        targetType: "merchant",
        targetName: merchant.name,
        detail: `Internal note added by ${authorResult.value || session.user.name}.`
      });
      await writeState(state);
      sendJson(response, 200, state);
      return;
    }

    if (request.method === "POST" && url.pathname === "/api/tasks") {
      if (!requirePermission(response, session, "tasks:create", "Your role cannot create tasks")) {
        return;
      }
      const state = await readState();
      const body = await readBody(request);
      const titleResult = readString(body.title, { field: "Task title", max: 140 });
      const ownerResult = readString(body.owner, { field: "Owner", max: 80 });
      const stageResult = readEnum(body.stage, { field: "Stage", allowed: ["today", "thisWeek", "done"] });
      const priorityResult = readEnum(body.priority, { field: "Priority", allowed: ["high", "medium", "low"] });
      const merchant = resolveMerchant(state, body.merchantId);
      if (!merchant) {
        badRequest(response, "Merchant not found");
        return;
      }
      if (titleResult.error || ownerResult.error || stageResult.error || priorityResult.error) {
        badRequest(response, titleResult.error || ownerResult.error || stageResult.error || priorityResult.error);
        return;
      }
      state.tasks.unshift({
        id: `t${Date.now()}`,
        title: titleResult.value,
        merchantId: body.merchantId,
        owner: ownerResult.value,
        stage: stageResult.value,
        priority: priorityResult.value
      });
      appendAuditLog(state, {
        actor: session.user.name,
        action: "task_created",
        targetType: "task",
        targetName: titleResult.value,
        detail: `New ${priorityResult.value} priority task created for ${merchant.name}.`
      });
      await writeState(state);
      sendJson(response, 200, state);
      return;
    }

    if (request.method === "POST" && url.pathname === "/api/campaigns") {
      if (!requirePermission(response, session, "campaigns:create", "Your role cannot create campaigns")) {
        return;
      }
      const state = await readState();
      const body = await readBody(request);
      const titleResult = readString(body.title, { field: "Campaign title", max: 140 });
      const ownerResult = readString(body.owner, { field: "Owner", max: 80 });
      const goalResult = readString(body.goal, { field: "Goal", max: 180 });
      const summaryResult = readString(body.summary, { field: "Summary", max: 400, required: false });
      const statusResult = readEnum(body.status, { field: "Status", allowed: ["Planning", "Active", "Urgent"] });
      const budgetResult = readNumber(body.budget, { field: "Budget", min: 0 });
      const reachResult = readNumber(body.reach, { field: "Projected reach", min: 0 });
      const merchant = resolveMerchant(state, body.merchantId);
      if (!merchant) {
        badRequest(response, "Merchant not found");
        return;
      }
      if (titleResult.error || ownerResult.error || goalResult.error || summaryResult.error || statusResult.error || budgetResult.error || reachResult.error) {
        badRequest(response, titleResult.error || ownerResult.error || goalResult.error || summaryResult.error || statusResult.error || budgetResult.error || reachResult.error);
        return;
      }
      state.campaigns.unshift({
        id: `c${Date.now()}`,
        title: titleResult.value,
        merchantId: body.merchantId,
        owner: ownerResult.value,
        goal: goalResult.value,
        status: statusResult.value,
        budget: budgetResult.value,
        reach: reachResult.value,
        summary: summaryResult.value
      });
      appendAuditLog(state, {
        actor: session.user.name,
        action: "campaign_created",
        targetType: "campaign",
        targetName: titleResult.value,
        detail: `Campaign created for ${merchant.name} with goal "${goalResult.value}".`
      });
      await writeState(state);
      sendJson(response, 200, state);
      return;
    }

    if (request.method === "POST" && url.pathname === "/api/tickets") {
      if (!requirePermission(response, session, "tickets:create", "Your role cannot create tickets")) {
        return;
      }
      const state = await readState();
      const body = await readBody(request);
      const titleResult = readString(body.title, { field: "Ticket title", max: 140 });
      const assigneeResult = readString(body.assignee, { field: "Assignee", max: 80 });
      const detailResult = readString(body.detail, { field: "Detail", max: 400 });
      const priorityResult = readEnum(body.priority, { field: "Priority", allowed: ["high", "medium", "low"] });
      const statusResult = readEnum(body.status, { field: "Status", allowed: ["Open", "Resolved"] });
      const merchant = resolveMerchant(state, body.merchantId);
      if (!merchant) {
        badRequest(response, "Merchant not found");
        return;
      }
      if (titleResult.error || assigneeResult.error || detailResult.error || priorityResult.error || statusResult.error) {
        badRequest(response, titleResult.error || assigneeResult.error || detailResult.error || priorityResult.error || statusResult.error);
        return;
      }
      state.tickets.unshift({
        id: `s${Date.now()}`,
        merchantId: body.merchantId,
        title: titleResult.value,
        priority: priorityResult.value,
        assignee: assigneeResult.value,
        status: statusResult.value,
        detail: detailResult.value,
        created: nowLabel()
      });

      if (statusResult.value !== "Resolved") {
        merchant.issues += 1;
        merchant.health = Math.max(0, merchant.health - 2);
        merchant.status = merchantStatus(merchant.health);
      }
      appendAuditLog(state, {
        actor: session.user.name,
        action: "ticket_created",
        targetType: "ticket",
        targetName: titleResult.value,
        detail: `${priorityResult.value} priority ticket logged for ${merchant.name}.`
      });

      await writeState(state);
      sendJson(response, 200, state);
      return;
    }

    if (request.method === "POST" && url.pathname === "/api/retention") {
      if (!requirePermission(response, session, "retention:create", "Your role cannot create retention plays")) {
        return;
      }
      const state = await readState();
      const body = await readBody(request);
      const merchant = resolveMerchant(state, body.merchantId);
      const titleResult = readString(body.title, { field: "Retention play title", max: 140 });
      const ownerResult = readString(body.owner, { field: "Owner", max: 80 });
      const offerResult = readString(body.offer, { field: "Save offer", max: 180 });
      const summaryResult = readString(body.summary, { field: "Summary", max: 400 });
      const stageResult = readEnum(body.stage, { field: "Stage", allowed: ["atRisk", "negotiating", "saved"] });
      const impactResult = readEnum(body.impact, { field: "Impact", allowed: ["high", "medium", "low"] });
      const riskResult = readNumber(body.churnRisk, { field: "Churn risk", min: 0, max: 100 });
      const dateResult = readDate(body.renewalDate, { field: "Renewal date" });
      if (!merchant) {
        badRequest(response, "Merchant not found");
        return;
      }
      if (titleResult.error || ownerResult.error || offerResult.error || summaryResult.error || stageResult.error || impactResult.error || riskResult.error || dateResult.error) {
        badRequest(response, titleResult.error || ownerResult.error || offerResult.error || summaryResult.error || stageResult.error || impactResult.error || riskResult.error || dateResult.error);
        return;
      }
      const play = {
        id: `r${Date.now()}`,
        merchantId: body.merchantId,
        title: titleResult.value,
        owner: ownerResult.value,
        offer: offerResult.value,
        summary: summaryResult.value,
        stage: stageResult.value,
        impact: impactResult.value,
        churnRisk: riskResult.value,
        renewalDate: dateResult.value
      };
      if (!Array.isArray(state.retentionPlays)) {
        state.retentionPlays = [];
      }
      state.retentionPlays.unshift(play);
      merchant.retention = {
        ...(merchant.retention || {}),
        churnRisk: play.churnRisk,
        renewalDate: play.renewalDate,
        playStatus: play.stage,
        lastOffer: play.offer
      };
      appendAuditLog(state, {
        actor: session.user.name,
        action: "retention_play_created",
        targetType: "retention",
        targetName: play.title,
        detail: `Retention play opened for ${merchant.name} with offer "${play.offer}".`
      });
      await writeState(state);
      sendJson(response, 200, state);
      return;
    }

    if (request.method === "PATCH" && url.pathname.startsWith("/api/tasks/")) {
      if (!requirePermission(response, session, "tasks:update", "Your role cannot update task stages")) {
        return;
      }
      const state = await readState();
      const taskId = url.pathname.split("/").pop();
      const task = state.tasks.find((item) => item.id === taskId);
      if (!task) {
        notFound(response);
        return;
      }
      task.stage = advanceTaskStage(task.stage);
      appendAuditLog(state, {
        actor: session.user.name,
        action: "task_stage_changed",
        targetType: "task",
        targetName: task.title,
        detail: `Task moved to ${task.stage}.`
      });
      await writeState(state);
      sendJson(response, 200, state);
      return;
    }

    if (request.method === "PATCH" && url.pathname.startsWith("/api/campaigns/")) {
      if (!requirePermission(response, session, "campaigns:update", "Your role cannot update campaign status")) {
        return;
      }
      const state = await readState();
      const campaignId = url.pathname.split("/").pop();
      const campaign = state.campaigns.find((item) => item.id === campaignId);
      if (!campaign) {
        notFound(response);
        return;
      }
      campaign.status = advanceCampaignStatus(campaign.status);
      appendAuditLog(state, {
        actor: session.user.name,
        action: "campaign_status_changed",
        targetType: "campaign",
        targetName: campaign.title,
        detail: `Campaign status changed to ${campaign.status}.`
      });
      await writeState(state);
      sendJson(response, 200, state);
      return;
    }

    if (request.method === "PATCH" && url.pathname.startsWith("/api/tickets/")) {
      if (!requirePermission(response, session, "tickets:update", "Your role cannot resolve tickets")) {
        return;
      }
      const state = await readState();
      const ticketId = url.pathname.split("/").pop();
      const ticket = state.tickets.find((item) => item.id === ticketId);
      if (!ticket) {
        notFound(response);
        return;
      }

      const merchant = state.merchants.find((item) => item.id === ticket.merchantId);
      const wasResolved = ticket.status === "Resolved";
      ticket.status = wasResolved ? "Open" : "Resolved";

      if (merchant) {
        merchant.issues = Math.max(0, merchant.issues + (wasResolved ? 1 : -1));
        merchant.health = Math.max(0, Math.min(100, merchant.health + (wasResolved ? -2 : 2)));
        merchant.status = merchantStatus(merchant.health);
      }
      appendAuditLog(state, {
        actor: session.user.name,
        action: "ticket_status_changed",
        targetType: "ticket",
        targetName: ticket.title,
        detail: `Ticket marked ${ticket.status.toLowerCase()} for ${merchant?.name || "unknown merchant"}.`
      });

      await writeState(state);
      sendJson(response, 200, state);
      return;
    }

    if (request.method === "PATCH" && url.pathname.startsWith("/api/retention/")) {
      if (!requirePermission(response, session, "retention:update", "Your role cannot update retention plays")) {
        return;
      }
      const state = await readState();
      const retentionId = url.pathname.split("/").pop();
      const play = (state.retentionPlays || []).find((item) => item.id === retentionId);
      if (!play) {
        notFound(response);
        return;
      }
      play.stage = advanceRetentionStage(play.stage);
      const merchant = resolveMerchant(state, play.merchantId);
      if (merchant) {
        merchant.retention = {
          ...(merchant.retention || {}),
          churnRisk: play.stage === "saved" ? Math.max(0, play.churnRisk - 25) : play.stage === "negotiating" ? Math.max(0, play.churnRisk - 10) : play.churnRisk,
          renewalDate: play.renewalDate,
          playStatus: play.stage,
          lastOffer: play.offer
        };
      }
      appendAuditLog(state, {
        actor: session.user.name,
        action: "retention_stage_changed",
        targetType: "retention",
        targetName: play.title,
        detail: `Retention play moved to ${play.stage} for ${merchant?.name || "unknown merchant"}.`
      });
      await writeState(state);
      sendJson(response, 200, state);
      return;
    }

    if (request.method === "PATCH" && url.pathname.startsWith("/api/notifications/")) {
      if (!requirePermission(response, session, "state:read", "Your role cannot update notifications")) {
        return;
      }
      const state = await readState();
      const notificationId = url.pathname.split("/").pop();
      const notification = (state.notifications || []).find((item) => item.id === notificationId);
      if (!notification) {
        notFound(response);
        return;
      }
      notification.isRead = !notification.isRead;
      await writeState(state);
      sendJson(response, 200, state);
      return;
    }

    if (request.method === "POST" && url.pathname === "/api/delivery-settings") {
      if (!requirePermission(response, session, "workspace:reset", "Only workspace leads can change delivery settings")) {
        return;
      }
      const state = await readState();
      const body = await readBody(request);
      const channelResult = readEnum(body.channel, { field: "Channel", allowed: ["email", "slack", "inApp"] });
      const targetResult = readString(body.target, { field: "Target", max: 160 });
      if (channelResult.error || targetResult.error) {
        badRequest(response, channelResult.error || targetResult.error);
        return;
      }
      state.deliverySettings[channelResult.value] = {
        enabled: Boolean(body.enabled),
        target: targetResult.value
      };
      appendAuditLog(state, {
        actor: session.user.name,
        action: "delivery_settings_updated",
        targetType: "delivery",
        targetName: channelResult.value,
        detail: `${channelResult.value} delivery updated to ${targetResult.value}.`
      });
      await writeState(state);
      sendJson(response, 200, state);
      return;
    }

    if (request.method === "POST" && url.pathname.startsWith("/api/notifications/") && url.pathname.endsWith("/dispatch")) {
      if (!requirePermission(response, session, "state:read", "Your role cannot dispatch notifications")) {
        return;
      }
      const state = await readState();
      const parts = url.pathname.split("/");
      const notificationId = parts[3];
      const body = await readBody(request);
      const channelResult = readEnum(body.channel, { field: "Channel", allowed: ["email", "slack", "inApp"] });
      if (channelResult.error) {
        badRequest(response, channelResult.error);
        return;
      }
      const notification = (state.notifications || []).find((item) => item.id === notificationId);
      if (!notification) {
        notFound(response);
        return;
      }
      const delivery = dispatchNotification(state, notification, channelResult.value, session.user.name);
      if (delivery.error) {
        badRequest(response, delivery.error);
        return;
      }
      await writeState(state);
      sendJson(response, 200, state);
      return;
    }

    if (!url.pathname.startsWith("/api/") && request.method === "GET" && existsSync(distPath)) {
      const requestedPath = url.pathname === "/" ? "index.html" : url.pathname.replace(/^\/+/, "");
      const assetPath = path.join(distPath, requestedPath);
      const normalizedAssetPath = path.normalize(assetPath);
      if (normalizedAssetPath.startsWith(distPath) && await serveStaticAsset(response, normalizedAssetPath)) {
        return;
      }
      const indexPath = path.join(distPath, "index.html");
      if (await serveStaticAsset(response, indexPath)) {
        return;
      }
    }

    notFound(response);
  } catch (error) {
    sendJson(response, 500, { error: error.message || "Server error" });
  }
});

server.listen(port, host, () => {
  console.log(`Merchant Success Hub API listening on http://${host}:${port}`);
});
