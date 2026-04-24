import { useEffect, useState } from "react";

const SESSION_KEY = "merchant-success-hub-session";

const sections = [
  { id: "overview", label: "Overview" },
  { id: "notifications", label: "Notifications" },
  { id: "merchants", label: "Merchants" },
  { id: "playbooks", label: "Playbooks" },
  { id: "campaigns", label: "Campaigns" },
  { id: "support", label: "Support Desk" },
  { id: "retention", label: "Retention" },
  { id: "analytics", label: "Analytics" }
];

function App() {
  const [session, setSession] = useState(null);
  const [state, setState] = useState(null);
  const [currentSection, setCurrentSection] = useState("overview");
  const [search, setSearch] = useState("");
  const [merchantFilter, setMerchantFilter] = useState("all");
  const [selectedMerchantId, setSelectedMerchantId] = useState(null);
  const [isBusy, setIsBusy] = useState(false);
  const [error, setError] = useState("");
  const [booting, setBooting] = useState(true);

  useEffect(() => {
    bootstrap();
  }, []);

  async function bootstrap() {
    const savedSession = readSession();
    if (!savedSession?.token) {
      setBooting(false);
      return;
    }

    setIsBusy(true);
    try {
      const activeSession = await request("/api/session", {
        token: savedSession.token
      });
      setSession(activeSession);
      await loadState(activeSession.token);
    } catch (requestError) {
      clearSession();
      setError(requestError.message);
    } finally {
      setIsBusy(false);
      setBooting(false);
    }
  }

  async function request(url, { method = "GET", body, token } = {}) {
    const response = await fetch(url, {
      method,
      headers: {
        ...(body ? { "Content-Type": "application/json" } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {})
      },
      ...(body ? { body: JSON.stringify(body) } : {})
    });

    const payload = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw new Error(payload.error || "Request failed.");
    }
    return payload;
  }

  async function loadState(token = session?.token) {
    if (!token) {
      return;
    }
    const data = await request("/api/state", { token });
    setState(data);
    setSelectedMerchantId((current) => current ?? data.merchants[0]?.id ?? null);
  }

  async function postJson(url, body) {
    if (!session?.token) {
      return;
    }
    setIsBusy(true);
    setError("");
    try {
      const nextState = await request(url, {
        method: "POST",
        body,
        token: session.token
      });
      setState(nextState);
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setIsBusy(false);
    }
  }

  async function patchJson(url, body) {
    if (!session?.token) {
      return;
    }
    setIsBusy(true);
    setError("");
    try {
      const nextState = await request(url, {
        method: "PATCH",
        body,
        token: session.token
      });
      setState(nextState);
    } catch (requestError) {
      setError(requestError.message);
    } finally {
      setIsBusy(false);
    }
  }

  async function handleLogin(credentials) {
    setIsBusy(true);
    setError("");
    try {
      const nextSession = await request("/api/login", {
        method: "POST",
        body: credentials
      });
      setSession(nextSession);
      writeSession(nextSession);
      await loadState(nextSession.token);
    } catch (requestError) {
      setError(requestError.message);
      throw requestError;
    } finally {
      setIsBusy(false);
      setBooting(false);
    }
  }

  async function handleLogout() {
    try {
      if (session?.token) {
        await request("/api/logout", {
          method: "POST",
          token: session.token
        });
      }
    } catch {
      // Continue local cleanup even if the server call fails.
    }

    clearSession();
    setSession(null);
    setState(null);
    setSearch("");
    setError("");
    setCurrentSection("overview");
    setSelectedMerchantId(null);
  }

  if (booting) {
    return (
      <div className="loading-screen">
        <div className="loading-card">
          <p className="eyebrow">Merchant Success Hub</p>
          <h1>Restoring your workspace...</h1>
          {error ? <p className="error-text">{error}</p> : null}
        </div>
      </div>
    );
  }

  if (!session) {
    return <LoginScreen onLogin={handleLogin} error={error} isBusy={isBusy} />;
  }

  if (!state) {
    return (
      <div className="loading-screen">
        <div className="loading-card">
          <p className="eyebrow">Merchant Success Hub</p>
          <h1>Loading the command center...</h1>
          {error ? <p className="error-text">{error}</p> : null}
        </div>
      </div>
    );
  }

  const permissions = session.user.permissions || [];
  const canReset = hasPermission(permissions, "workspace:reset");
  const canCreateNotes = hasPermission(permissions, "notes:create");
  const canCreateTasks = hasPermission(permissions, "tasks:create");
  const canUpdateTasks = hasPermission(permissions, "tasks:update");
  const canCreateCampaigns = hasPermission(permissions, "campaigns:create");
  const canUpdateCampaigns = hasPermission(permissions, "campaigns:update");
  const canCreateTickets = hasPermission(permissions, "tickets:create");
  const canUpdateTickets = hasPermission(permissions, "tickets:update");
  const canCreateRetention = hasPermission(permissions, "retention:create");
  const canUpdateRetention = hasPermission(permissions, "retention:update");
  const canManageDelivery = hasPermission(permissions, "workspace:reset");
  const unreadNotifications = (state.notifications || []).filter((item) => !item.isRead).length;

  const normalizedSearch = search.toLowerCase();
  const filteredMerchants = state.merchants.filter((merchant) => {
    const matchesFilter = merchantFilter === "all" || merchant.status === merchantFilter;
    const searchable = [
      merchant.name,
      merchant.segment,
      merchant.manager,
      merchant.notes,
      merchant.nextAction
    ].join(" ").toLowerCase();
    return matchesFilter && searchable.includes(normalizedSearch);
  });

  const filteredTasks = state.tasks.filter((task) => {
    const merchant = merchantById(state, task.merchantId);
    return [task.title, task.owner, merchant?.name, merchant?.segment].join(" ").toLowerCase().includes(normalizedSearch);
  });

  const filteredCampaigns = state.campaigns.filter((campaign) => {
    const merchant = merchantById(state, campaign.merchantId);
    return [campaign.title, campaign.goal, campaign.summary, campaign.owner, merchant?.name].join(" ").toLowerCase().includes(normalizedSearch);
  });

  const filteredTickets = state.tickets.filter((ticket) => {
    const merchant = merchantById(state, ticket.merchantId);
    return [ticket.title, ticket.detail, ticket.assignee, merchant?.name].join(" ").toLowerCase().includes(normalizedSearch);
  });

  const filteredRetention = (state.retentionPlays || []).filter((play) => {
    const merchant = merchantById(state, play.merchantId);
    return [play.title, play.offer, play.summary, play.owner, merchant?.name, merchant?.segment].join(" ").toLowerCase().includes(normalizedSearch);
  });

  const selectedMerchant =
    state.merchants.find((merchant) => merchant.id === selectedMerchantId) ??
    filteredMerchants[0] ??
    state.merchants[0] ??
    null;

  const summary = buildSummary(state);

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand-block">
          <p className="eyebrow">Merchant Operations</p>
          <h1>Success Hub</h1>
          <p className="brand-copy">A protected workspace for merchant growth, retention, support execution, and analytics.</p>
        </div>

        <div className="user-panel">
          <div>
            <strong>{session.user.name}</strong>
            <p className="muted">{session.user.role}</p>
          </div>
          <button className="ghost-button small-button" type="button" onClick={handleLogout}>
            Sign out
          </button>
        </div>

        <section className="sidebar-panel permission-panel">
          <p className="panel-label">Access level</p>
          <div className="chip-grid">
            {permissions.map((permission) => (
              <span className="permission-chip" key={permission}>{permission.replace(":", " ")}</span>
            ))}
          </div>
        </section>

        <nav className="sidebar-nav">
          {sections.map((section) => (
            <button
              key={section.id}
              className={`nav-link ${currentSection === section.id ? "active" : ""}`}
              onClick={() => setCurrentSection(section.id)}
              type="button"
            >
              {section.label}
            </button>
          ))}
        </nav>

        <section className="sidebar-panel">
          <p className="panel-label">Team pulse</p>
          <div className="team-pulse">
            <PulseItem value={state.merchants.length} label="managed merchants" meta="Live" />
            <PulseItem value={unreadNotifications} label="unread notifications" meta="Inbox" variant="watch" />
            <PulseItem value={summary.riskMerchants} label="at-risk accounts" meta="Needs focus" variant="risk" />
            <PulseItem value={summary.openTickets} label="open support tickets" meta="Queued" variant="watch" />
            <PulseItem value={summary.activeCampaigns} label="active growth campaigns" meta="Scaling" variant="positive" />
          </div>
        </section>
      </aside>

      <main className="main-content">
        <header className="topbar">
          <div>
            <p className="eyebrow">Merchant Success Hub</p>
            <h2>{sections.find((section) => section.id === currentSection)?.label ?? "Overview"}</h2>
          </div>
          <div className="topbar-actions">
            <label className="search-field">
              <span>Search</span>
              <input
                type="search"
                value={search}
                placeholder="Find merchant, campaign, or task"
                onChange={(event) => setSearch(event.target.value)}
              />
            </label>
            <button className="ghost-button" type="button" onClick={() => postJson("/api/reset", {})} disabled={!canReset}>
              Reset demo data
            </button>
          </div>
        </header>

        {error ? <div className="banner-error">{error}</div> : null}
        {isBusy ? <div className="banner-info">Saving changes...</div> : null}
        {!canReset ? <div className="banner-neutral">Your role can explore live data, but only workspace leads can reset the dataset.</div> : null}

        {currentSection === "overview" ? (
          <OverviewSection summary={summary} merchants={filteredMerchants} state={state} onJump={setCurrentSection} />
        ) : null}

        {currentSection === "notifications" ? (
          <NotificationsSection
            notifications={state.notifications || []}
            merchants={state.merchants}
            deliverySettings={state.deliverySettings || {}}
            deliveryLogs={state.deliveryLogs || []}
            onToggleNotification={(notificationId) => patchJson(`/api/notifications/${notificationId}`, {})}
            onDispatch={(notificationId, channel) => postJson(`/api/notifications/${notificationId}/dispatch`, { channel })}
            onSaveChannel={(channel, payload) => postJson("/api/delivery-settings", { channel, ...payload })}
            canManageDelivery={canManageDelivery}
          />
        ) : null}

        {currentSection === "merchants" ? (
          <MerchantsSection
            merchants={filteredMerchants}
            state={state}
            merchantFilter={merchantFilter}
            onFilterChange={setMerchantFilter}
            selectedMerchant={selectedMerchant}
            onSelectMerchant={setSelectedMerchantId}
            onAddNote={(payload) => postJson("/api/notes", payload)}
            canCreateNotes={canCreateNotes}
          />
        ) : null}

        {currentSection === "playbooks" ? (
          <PlaybooksSection
            merchants={state.merchants}
            tasks={filteredTasks}
            onAddTask={(payload) => postJson("/api/tasks", payload)}
            onAdvanceTask={(taskId) => patchJson(`/api/tasks/${taskId}`, {})}
            canCreateTasks={canCreateTasks}
            canUpdateTasks={canUpdateTasks}
          />
        ) : null}

        {currentSection === "campaigns" ? (
          <CampaignsSection
            campaigns={filteredCampaigns}
            merchants={state.merchants}
            onAddCampaign={(payload) => postJson("/api/campaigns", payload)}
            onAdvanceCampaign={(campaignId) => patchJson(`/api/campaigns/${campaignId}`, {})}
            canCreateCampaigns={canCreateCampaigns}
            canUpdateCampaigns={canUpdateCampaigns}
          />
        ) : null}

        {currentSection === "support" ? (
          <SupportSection
            tickets={filteredTickets}
            merchants={state.merchants}
            onAddTicket={(payload) => postJson("/api/tickets", payload)}
            onToggleTicket={(ticketId) => patchJson(`/api/tickets/${ticketId}`, {})}
            canCreateTickets={canCreateTickets}
            canUpdateTickets={canUpdateTickets}
          />
        ) : null}

        {currentSection === "retention" ? (
          <RetentionSection
            retentionPlays={filteredRetention}
            merchants={state.merchants}
            summary={summary}
            onAddRetention={(payload) => postJson("/api/retention", payload)}
            onAdvanceRetention={(retentionId) => patchJson(`/api/retention/${retentionId}`, {})}
            canCreateRetention={canCreateRetention}
            canUpdateRetention={canUpdateRetention}
          />
        ) : null}

        {currentSection === "analytics" ? (
          <AnalyticsSection state={state} summary={summary} />
        ) : null}
      </main>
    </div>
  );
}

function LoginScreen({ onLogin, error, isBusy }) {
  const [email, setEmail] = useState("waqiyuddin@merchantsuccesshub.app");
  const [password, setPassword] = useState("demo123");

  async function handleSubmit(event) {
    event.preventDefault();
    await onLogin({ email, password });
  }

  return (
    <div className="login-shell">
      <div className="login-hero">
        <p className="eyebrow">Merchant Success Hub</p>
        <h1>Success teams, campaigns, support, merchant health, and analytics in one protected workspace.</h1>
        <p className="login-copy">
          Use the lead account for full workspace control or the strategist account to preview restricted-role access with analytics and limited execution permissions.
        </p>
        <div className="login-hints">
          <div className="hint-card">
            <strong>Lead account</strong>
            <span>waqiyuddin@merchantsuccesshub.app</span>
            <span>demo123</span>
          </div>
          <div className="hint-card">
            <strong>Strategist account</strong>
            <span>marcus@merchantsuccesshub.app</span>
            <span>demo123</span>
          </div>
        </div>
      </div>

      <form className="login-card" onSubmit={handleSubmit}>
        <p className="section-kicker">Sign in</p>
        <h2>Welcome back</h2>
        <label className="login-field">
          <span>Email</span>
          <input type="email" value={email} onChange={(event) => setEmail(event.target.value)} required />
        </label>
        <label className="login-field">
          <span>Password</span>
          <input type="password" value={password} onChange={(event) => setPassword(event.target.value)} required />
        </label>
        {error ? <div className="banner-error">{error}</div> : null}
        <button className="primary-button login-button" type="submit" disabled={isBusy}>
          {isBusy ? "Signing in..." : "Sign in to workspace"}
        </button>
      </form>
    </div>
  );
}

function OverviewSection({ summary, merchants, state, onJump }) {
  const spotlight = merchants.slice(0, 3);
  const activity = (state.auditLogs || []).slice(0, 6);

  return (
    <section className="view-section active">
      <div className="stats-row">
        <StatCard label="Health score" value={summary.avgHealth} trend={healthClass(summary.avgHealth)} footnote="Average across managed merchants" />
        <StatCard label="MRR" value={formatCurrency(summary.totalMrr)} trend="positive" footnote="Monthly recurring revenue supported" />
        <StatCard label="Open tickets" value={summary.openTickets} trend="watch" footnote="Cross-functional support workload" />
        <StatCard label="Campaigns" value={state.campaigns.length} trend="positive" footnote="Growth programs in motion" />
      </div>

      <article className="glass-card hero-card">
        <div className="hero-layout">
          <div className="hero-copy">
            <p className="section-kicker">Today's command center</p>
            <h3>
              Grow healthy merchants, <span className="serif">rescue fragile ones</span>, and keep every team in sync.
            </h3>
            <p>Merchant Success Hub now includes lightweight role-based permissions plus a dedicated analytics view for portfolio, revenue, and risk monitoring.</p>
            <div className="hero-actions">
              <button className="primary-button" type="button" onClick={() => onJump("merchants")}>
                Review merchant portfolio
              </button>
              <button className="ghost-button" type="button" onClick={() => onJump("analytics")}>
                Open analytics
              </button>
            </div>
          </div>
          <div className="health-panel">
            <p className="section-kicker">Portfolio health</p>
            <div className="health-score">
              <strong>{summary.avgHealth}</strong>
              <div>
                <div className={healthClass(summary.avgHealth)}>{portfolioLabel(summary.avgHealth)}</div>
                <span>Average merchant health score</span>
              </div>
            </div>
            <div className="mini-bars">
              <MetricBar label="Activation" value={summary.activation} />
              <MetricBar label="Retention" value={summary.retention} />
              <MetricBar label="Support" value={summary.support} />
            </div>
          </div>
        </div>
      </article>

      <div className="chart-grid">
        <article className="drawer-card chart-card">
          <div className="section-header">
            <div>
              <p className="section-kicker">Merchant mix</p>
              <h3>Health distribution</h3>
            </div>
          </div>
          <HealthDonutChart summary={summary} />
        </article>

        <article className="drawer-card chart-card">
          <div className="section-header">
            <div>
              <p className="section-kicker">Revenue concentration</p>
              <h3>MRR by merchant</h3>
            </div>
          </div>
          <RevenueBarChart merchants={state.merchants} />
        </article>

        <article className="drawer-card chart-card">
          <div className="section-header">
            <div>
              <p className="section-kicker">Risk monitor</p>
              <h3>Issues vs health</h3>
            </div>
          </div>
          <RiskScatter merchants={state.merchants} />
        </article>
      </div>

      <div className="metrics-row">
        <MetricCard label="MRR under management" value={formatCurrency(summary.totalMrr)} footnote={`${state.merchants.length} merchant relationships`} />
        <MetricCard label="Average portfolio growth" value={`${summary.avgGrowth}%`} footnote="Driven by expansion and rescue motions" />
        <MetricCard label="Open playbook items" value={summary.openTasks} footnote="Tasks across success, ops, and support" />
      </div>

      <div className="merchant-grid">
        <article className="drawer-card">
          <div className="section-header">
            <div>
              <p className="section-kicker">Focus accounts</p>
              <h3>Portfolio spotlight</h3>
            </div>
            <span className="badge">{summary.focusAccounts} need attention</span>
          </div>
          <div className="merchant-list">
            {spotlight.map((merchant) => (
              <MerchantOverviewCard key={merchant.id} merchant={merchant} />
            ))}
          </div>
        </article>

        <article className="drawer-card">
          <div className="section-header">
            <div>
              <p className="section-kicker">Recent activity</p>
              <h3>Audit timeline</h3>
            </div>
          </div>
          <div className="activity-feed">
            {activity.map((item) => (
              <div className="activity-item" key={item.id}>
                <div className="activity-time">{item.time}</div>
                <div>
                  <strong>{formatAuditAction(item.action)}: {item.targetName}</strong>
                  <div className="muted">{item.actor} | {item.detail}</div>
                </div>
              </div>
            ))}
          </div>
        </article>
      </div>
    </section>
  );
}

function NotificationsSection({ notifications, merchants, deliverySettings, deliveryLogs, onToggleNotification, onDispatch, onSaveChannel, canManageDelivery }) {
  const unread = notifications.filter((item) => !item.isRead);
  const read = notifications.filter((item) => item.isRead);

  return (
    <section className="view-section active">
      <div className="metrics-row">
        <MetricCard label="Unread" value={unread.length} footnote="Needs acknowledgement" />
        <MetricCard label="Read" value={read.length} footnote="Already reviewed" />
        <MetricCard label="High priority" value={notifications.filter((item) => item.severity === "high").length} footnote="Urgent notifications" />
      </div>

      <div className="support-grid">
        <article className="drawer-card">
          <div className="section-header">
            <div>
              <p className="section-kicker">Inbox</p>
              <h3>Unread notifications</h3>
            </div>
          </div>
          <div className="alert-list">
            {unread.length ? (
              unread.map((item) => (
                <NotificationCard
                  key={item.id}
                  notification={item}
                  merchant={merchantById({ merchants }, item.merchantId)}
                  onToggle={onToggleNotification}
                  onDispatch={onDispatch}
                />
              ))
            ) : (
              <div className="empty-state">No unread notifications right now.</div>
            )}
          </div>
        </article>

        <article className="drawer-card">
          <div className="section-header">
            <div>
              <p className="section-kicker">History</p>
              <h3>Previously reviewed</h3>
            </div>
          </div>
          <div className="alert-list">
            {read.length ? (
              read.map((item) => (
                <NotificationCard
                  key={item.id}
                  notification={item}
                  merchant={merchantById({ merchants }, item.merchantId)}
                  onToggle={onToggleNotification}
                  onDispatch={onDispatch}
                />
              ))
            ) : (
              <div className="empty-state">No read notifications yet.</div>
            )}
          </div>
        </article>
      </div>

      <div className="support-grid">
        <article className="drawer-card">
          <div className="section-header">
            <div>
              <p className="section-kicker">Delivery channels</p>
              <h3>Outbound settings</h3>
            </div>
          </div>
          {!canManageDelivery ? <div className="banner-neutral">Only workspace leads can edit delivery channel targets.</div> : null}
          <div className="channel-grid">
            {Object.entries(deliverySettings).map(([channel, config]) => (
              <ChannelCard key={channel} channel={channel} config={config} onSave={onSaveChannel} disabled={!canManageDelivery} />
            ))}
          </div>
        </article>

        <article className="drawer-card">
          <div className="section-header">
            <div>
              <p className="section-kicker">Delivery history</p>
              <h3>Recent outbound events</h3>
            </div>
          </div>
          <div className="activity-feed">
            {deliveryLogs.length ? (
              deliveryLogs.slice(0, 12).map((log) => (
                <div className="activity-item" key={log.id}>
                  <div className="activity-time">{log.deliveredAt}</div>
                  <div>
                    <strong>{`${titleCase(log.channel)} -> ${log.target}`}</strong>
                    <div className="muted">{log.actor} | {log.title}</div>
                  </div>
                </div>
              ))
            ) : (
              <div className="empty-state">No outbound deliveries yet.</div>
            )}
          </div>
        </article>
      </div>
    </section>
  );
}

function MerchantsSection({
  merchants,
  state,
  merchantFilter,
  onFilterChange,
  selectedMerchant,
  onSelectMerchant,
  onAddNote,
  canCreateNotes
}) {
  const relatedNotes = state.notes.filter((note) => note.merchantId === selectedMerchant?.id);

  function handleSubmit(event) {
    event.preventDefault();
    if (!canCreateNotes) {
      return;
    }
    const formData = new FormData(event.currentTarget);
    const body = `${formData.get("body")}`.trim();
    if (!body || !selectedMerchant) {
      return;
    }
    onAddNote({
      merchantId: selectedMerchant.id,
      author: `${formData.get("author")}`.trim() || "Success Manager",
      body
    });
    event.currentTarget.reset();
  }

  return (
    <section className="view-section active">
      <div className="merchant-grid">
        <article className="merchant-panel glass-card">
          <div className="section-header">
            <div>
              <p className="section-kicker">Merchant portfolio</p>
              <h3>Account roster</h3>
            </div>
          </div>
          <div className="merchant-filters">
            {["all", "healthy", "watch", "risk"].map((filter) => (
              <button
                key={filter}
                className={`pill-button ${merchantFilter === filter ? "active-filter" : ""}`}
                type="button"
                onClick={() => onFilterChange(filter)}
              >
                {titleCase(filter)}
              </button>
            ))}
          </div>
          <div className="merchant-list">
            {merchants.length ? (
              merchants.map((merchant) => (
                <button
                  key={merchant.id}
                  className={`merchant-card ${merchant.id === selectedMerchant?.id ? "active" : ""}`}
                  type="button"
                  onClick={() => onSelectMerchant(merchant.id)}
                >
                  <div className="merchant-top">
                    <div className="merchant-main">
                      <p className="list-tag">{merchant.segment}</p>
                      <h3>{merchant.name}</h3>
                      <p className="merchant-summary">Owner: {merchant.manager} | Last touchpoint: {merchant.lastTouchpoint}</p>
                    </div>
                    <span className={healthClass(merchant.health)}>{merchant.health}</span>
                  </div>
                  <div className="merchant-chips">
                    <div className="merchant-chip"><strong>{formatCurrency(merchant.mrr)}</strong><span> MRR</span></div>
                    <div className="merchant-chip"><strong>{merchant.growth}%</strong><span> growth</span></div>
                    <div className="merchant-chip"><strong>{merchant.nextAction}</strong><span> next action</span></div>
                  </div>
                </button>
              ))
            ) : (
              <div className="empty-state">No merchants match your current search.</div>
            )}
          </div>
        </article>

        <article className="drawer-card glass-card">
          {selectedMerchant ? (
            <>
              <div className="drawer-top">
                <div>
                  <p className="section-kicker">Merchant detail</p>
                  <h3>{selectedMerchant.name}</h3>
                  <p className="detail-note">
                    {selectedMerchant.segment} merchant managed by {selectedMerchant.manager}. {selectedMerchant.notes}
                  </p>
                </div>
                <span className={`badge ${healthClass(selectedMerchant.health)}`}>Health {selectedMerchant.health}</span>
              </div>

              <div className="merchant-detail-grid">
                <DetailCard label="MRR" value={formatCurrency(selectedMerchant.mrr)} />
                <DetailCard label="Growth" value={`${selectedMerchant.growth}%`} />
                <DetailCard label="Issues" value={selectedMerchant.issues} />
                <DetailCard label="Next action" value={selectedMerchant.nextAction} />
              </div>

              <div className="performance-bars">
                <MetricBar label="Activation" value={selectedMerchant.metrics.activation} />
                <MetricBar label="Retention" value={selectedMerchant.metrics.retention} />
                <MetricBar label="Support" value={selectedMerchant.metrics.support} />
              </div>

              <div className="section-header">
                <div>
                  <p className="section-kicker">Activity</p>
                  <h3>Account timeline</h3>
                </div>
              </div>
              <div className="activity-feed">
                {selectedMerchant.activity.map((item, index) => (
                  <div className="activity-item" key={`${item.time}-${index}`}>
                    <div className="activity-time">{item.time}</div>
                    <div>{item.text}</div>
                  </div>
                ))}
              </div>

              <div className="section-header">
                <div>
                  <p className="section-kicker">Internal notes</p>
                  <h3>Success manager updates</h3>
                </div>
              </div>
              <div className="activity-feed">
                {relatedNotes.length ? (
                  relatedNotes.map((note) => (
                    <div className="activity-item" key={note.id}>
                      <div className="activity-time">{note.time}</div>
                      <div>
                        <strong>{note.author}</strong>
                        <div className="muted">{note.body}</div>
                      </div>
                    </div>
                  ))
                ) : (
                  <div className="empty-state">No notes yet for this merchant.</div>
                )}
              </div>

              {!canCreateNotes ? <div className="banner-neutral">Your role can review notes, but note creation is restricted.</div> : null}
              <form className="composer" onSubmit={handleSubmit}>
                <div className="composer-row">
                  <input name="author" type="text" placeholder="Your name" disabled={!canCreateNotes} />
                </div>
                <textarea name="body" placeholder="Add an internal note for this merchant" disabled={!canCreateNotes} />
                <button className="primary-button" type="submit" disabled={!canCreateNotes}>Save note</button>
              </form>
            </>
          ) : (
            <div className="empty-state">Select a merchant to inspect account details.</div>
          )}
        </article>
      </div>
    </section>
  );
}

function PlaybooksSection({ merchants, tasks, onAddTask, onAdvanceTask, canCreateTasks, canUpdateTasks }) {
  const columns = [
    { key: "today", title: "Today", note: "Urgent merchant work and live follow-ups." },
    { key: "thisWeek", title: "This week", note: "Growth programs and strategic actions." },
    { key: "done", title: "Done", note: "Closed loops and completed motions." }
  ];

  function handleSubmit(event) {
    event.preventDefault();
    if (!canCreateTasks) {
      return;
    }
    const formData = new FormData(event.currentTarget);
    onAddTask({
      title: `${formData.get("title")}`.trim(),
      merchantId: `${formData.get("merchantId")}`,
      owner: `${formData.get("owner")}`.trim(),
      stage: `${formData.get("stage")}`,
      priority: `${formData.get("priority")}`
    });
    event.currentTarget.reset();
  }

  return (
    <section className="view-section active">
      <div className="playbook-grid">
        <article className="playbook-board glass-card">
          <div className="section-header">
            <div>
              <p className="section-kicker">Success playbooks</p>
              <h3>Operational board</h3>
            </div>
          </div>
          {!canUpdateTasks ? <div className="banner-neutral">Your role can review tasks, but stage updates are restricted.</div> : null}
          <div className="task-column-grid">
            {columns.map((column) => {
              const columnTasks = tasks.filter((task) => task.stage === column.key);
              return (
                <section className="task-column" key={column.key}>
                  <p className="section-kicker">{column.note}</p>
                  <h4>{column.title}</h4>
                  <div className="task-list">
                    {columnTasks.length ? (
                      columnTasks.map((task) => (
                        <TaskCard
                          key={task.id}
                          task={task}
                          merchant={merchantById({ merchants }, task.merchantId)}
                          onAdvance={onAdvanceTask}
                          canAdvance={canUpdateTasks}
                        />
                      ))
                    ) : (
                      <div className="empty-state">No tasks here yet.</div>
                    )}
                  </div>
                </section>
              );
            })}
          </div>
        </article>

        <article className="drawer-card glass-card">
          <div className="section-header">
            <div>
              <p className="section-kicker">Add task</p>
              <h3>Queue the next merchant motion</h3>
            </div>
          </div>
          {!canCreateTasks ? <div className="banner-neutral">Task creation is limited for your role.</div> : null}
          <form className="composer" onSubmit={handleSubmit}>
            <div className="composer-row">
              <input name="title" type="text" placeholder="Task title" required disabled={!canCreateTasks} />
              <select name="merchantId" disabled={!canCreateTasks}>
                {merchants.map((merchant) => (
                  <option key={merchant.id} value={merchant.id}>{merchant.name}</option>
                ))}
              </select>
            </div>
            <div className="composer-row">
              <input name="owner" type="text" placeholder="Owner" required disabled={!canCreateTasks} />
              <select name="priority" disabled={!canCreateTasks}>
                <option value="high">High priority</option>
                <option value="medium">Medium priority</option>
                <option value="low">Low priority</option>
              </select>
              <select name="stage" disabled={!canCreateTasks}>
                <option value="today">Today</option>
                <option value="thisWeek">This week</option>
                <option value="done">Done</option>
              </select>
            </div>
            <p className="composer-note">Use this board to coordinate rescue plans, growth launches, onboarding, and postmortems.</p>
            <button className="primary-button" type="submit" disabled={!canCreateTasks}>Add playbook item</button>
          </form>
        </article>
      </div>
    </section>
  );
}

function CampaignsSection({ campaigns, merchants, onAddCampaign, onAdvanceCampaign, canCreateCampaigns, canUpdateCampaigns }) {
  function handleSubmit(event) {
    event.preventDefault();
    if (!canCreateCampaigns) {
      return;
    }
    const formData = new FormData(event.currentTarget);
    onAddCampaign({
      title: `${formData.get("title")}`.trim(),
      merchantId: `${formData.get("merchantId")}`,
      owner: `${formData.get("owner")}`.trim(),
      goal: `${formData.get("goal")}`.trim(),
      summary: `${formData.get("summary")}`.trim(),
      budget: Number(formData.get("budget")),
      reach: Number(formData.get("reach")),
      status: `${formData.get("status")}`
    });
    event.currentTarget.reset();
  }

  return (
    <section className="view-section active">
      <div className="campaign-grid">
        <article className="campaign-panel glass-card">
          <div className="section-header">
            <div>
              <p className="section-kicker">Campaign studio</p>
              <h3>Growth motions in flight</h3>
            </div>
          </div>
          {!canUpdateCampaigns ? <div className="banner-neutral">Campaign status updates are limited for your role.</div> : null}
          <div className="campaign-list">
            {campaigns.length ? (
              campaigns.map((campaign) => (
                <CampaignCard
                  key={campaign.id}
                  campaign={campaign}
                  merchant={merchantById({ merchants }, campaign.merchantId)}
                  onAdvance={onAdvanceCampaign}
                  canAdvance={canUpdateCampaigns}
                />
              ))
            ) : (
              <div className="empty-state">No campaigns match your current search.</div>
            )}
          </div>
        </article>

        <article className="drawer-card glass-card">
          <div className="section-header">
            <div>
              <p className="section-kicker">Schedule campaign</p>
              <h3>Create a new growth play</h3>
            </div>
          </div>
          {!canCreateCampaigns ? <div className="banner-neutral">Campaign creation is reserved for workspace leads.</div> : null}
          <form className="composer" onSubmit={handleSubmit}>
            <input name="title" type="text" placeholder="Campaign title" required disabled={!canCreateCampaigns} />
            <div className="composer-row">
              <select name="merchantId" disabled={!canCreateCampaigns}>
                {merchants.map((merchant) => (
                  <option key={merchant.id} value={merchant.id}>{merchant.name}</option>
                ))}
              </select>
              <input name="owner" type="text" placeholder="Owner" required disabled={!canCreateCampaigns} />
            </div>
            <input name="goal" type="text" placeholder="Goal" required disabled={!canCreateCampaigns} />
            <textarea name="summary" placeholder="Campaign summary" disabled={!canCreateCampaigns} />
            <div className="composer-row">
              <input name="budget" type="number" min="0" placeholder="Budget" required disabled={!canCreateCampaigns} />
              <input name="reach" type="number" min="0" placeholder="Projected reach" required disabled={!canCreateCampaigns} />
              <select name="status" disabled={!canCreateCampaigns}>
                <option value="Planning">Planning</option>
                <option value="Active">Active</option>
                <option value="Urgent">Urgent</option>
              </select>
            </div>
            <button className="primary-button" type="submit" disabled={!canCreateCampaigns}>Create campaign</button>
          </form>
        </article>
      </div>
    </section>
  );
}

function SupportSection({ tickets, merchants, onAddTicket, onToggleTicket, canCreateTickets, canUpdateTickets }) {
  function handleSubmit(event) {
    event.preventDefault();
    if (!canCreateTickets) {
      return;
    }
    const formData = new FormData(event.currentTarget);
    onAddTicket({
      title: `${formData.get("title")}`.trim(),
      merchantId: `${formData.get("merchantId")}`,
      assignee: `${formData.get("assignee")}`.trim(),
      priority: `${formData.get("priority")}`,
      status: `${formData.get("status")}`,
      detail: `${formData.get("detail")}`.trim()
    });
    event.currentTarget.reset();
  }

  const openTickets = tickets.filter((ticket) => ticket.status !== "Resolved").length;
  const highPriority = tickets.filter((ticket) => ticket.priority === "high").length;
  const resolved = tickets.filter((ticket) => ticket.status === "Resolved").length;

  return (
    <section className="view-section active">
      <div className="support-grid">
        <article className="support-panel glass-card">
          <div className="section-header">
            <div>
              <p className="section-kicker">Support desk</p>
              <h3>Merchant issues and escalations</h3>
            </div>
          </div>
          {!canUpdateTickets ? <div className="banner-neutral">Ticket resolution controls are restricted for your role.</div> : null}
          <div className="support-summary">
            <div className="ticket-pill"><strong>{openTickets}</strong><span> open tickets</span></div>
            <div className="ticket-pill"><strong>{highPriority}</strong><span> high priority</span></div>
            <div className="ticket-pill"><strong>{resolved}</strong><span> resolved</span></div>
          </div>
          <div className="ticket-list">
            {tickets.length ? (
              tickets.map((ticket) => (
                <TicketCard
                  key={ticket.id}
                  ticket={ticket}
                  merchant={merchantById({ merchants }, ticket.merchantId)}
                  onToggle={onToggleTicket}
                  canToggle={canUpdateTickets}
                />
              ))
            ) : (
              <div className="empty-state">No support tickets match your current search.</div>
            )}
          </div>
        </article>

        <article className="drawer-card glass-card">
          <div className="section-header">
            <div>
              <p className="section-kicker">Create escalation</p>
              <h3>Log a new support issue</h3>
            </div>
          </div>
          {!canCreateTickets ? <div className="banner-neutral">Ticket creation is reserved for support-enabled roles.</div> : null}
          <form className="composer" onSubmit={handleSubmit}>
            <input name="title" type="text" placeholder="Issue title" required disabled={!canCreateTickets} />
            <div className="composer-row">
              <select name="merchantId" disabled={!canCreateTickets}>
                {merchants.map((merchant) => (
                  <option key={merchant.id} value={merchant.id}>{merchant.name}</option>
                ))}
              </select>
              <input name="assignee" type="text" placeholder="Assignee" required disabled={!canCreateTickets} />
            </div>
            <div className="composer-row">
              <select name="priority" disabled={!canCreateTickets}>
                <option value="high">High priority</option>
                <option value="medium">Medium priority</option>
                <option value="low">Low priority</option>
              </select>
              <select name="status" disabled={!canCreateTickets}>
                <option value="Open">Open</option>
                <option value="Resolved">Resolved</option>
              </select>
            </div>
            <textarea name="detail" placeholder="Issue details" disabled={!canCreateTickets} />
            <button className="primary-button" type="submit" disabled={!canCreateTickets}>Create ticket</button>
          </form>
        </article>
      </div>
    </section>
  );
}

function RetentionSection({
  retentionPlays,
  merchants,
  summary,
  onAddRetention,
  onAdvanceRetention,
  canCreateRetention,
  canUpdateRetention
}) {
  const atRisk = retentionPlays.filter((play) => play.stage === "atRisk");
  const negotiating = retentionPlays.filter((play) => play.stage === "negotiating");
  const saved = retentionPlays.filter((play) => play.stage === "saved");
  const alerts = summary.retentionAlerts || [];
  const reminders = summary.renewalReminders || [];

  function handleSubmit(event) {
    event.preventDefault();
    if (!canCreateRetention) {
      return;
    }
    const formData = new FormData(event.currentTarget);
    onAddRetention({
      title: `${formData.get("title")}`.trim(),
      merchantId: `${formData.get("merchantId")}`,
      owner: `${formData.get("owner")}`.trim(),
      offer: `${formData.get("offer")}`.trim(),
      summary: `${formData.get("summary")}`.trim(),
      stage: `${formData.get("stage")}`,
      impact: `${formData.get("impact")}`,
      churnRisk: Number(formData.get("churnRisk")),
      renewalDate: `${formData.get("renewalDate")}`
    });
    event.currentTarget.reset();
  }

  return (
    <section className="view-section active">
      <div className="metrics-row">
        <MetricCard label="Renewals due soon" value={summary.renewalsDueSoon} footnote="Renewals within the next 60 days" />
        <MetricCard label="Avg churn risk" value={`${summary.avgChurnRisk}%`} footnote="Across all managed merchants" />
        <MetricCard label="Saved plays" value={saved.length} footnote="Retention plays already stabilized" />
      </div>

      <div className="retention-grid">
        <article className="drawer-card">
          <div className="section-header">
            <div>
              <p className="section-kicker">Alerts center</p>
              <h3>Automated churn alerts</h3>
            </div>
          </div>
          <div className="alert-list">
            {alerts.length ? (
              alerts.map((alert) => (
                <div className={`alert-card ${alert.severity}`} key={alert.id}>
                  <strong>{alert.title}</strong>
                  <p className="muted">{alert.detail}</p>
                  <span className="muted">
                    {Number.isFinite(alert.dueInDays) ? `${alert.dueInDays} days to renewal` : "Renewal date not set"}
                  </span>
                </div>
              ))
            ) : (
              <div className="empty-state">No automated churn alerts right now.</div>
            )}
          </div>
        </article>

        <article className="drawer-card">
          <div className="section-header">
            <div>
              <p className="section-kicker">Renewal reminders</p>
              <h3>Scheduled outreach queue</h3>
            </div>
          </div>
          <div className="alert-list">
            {reminders.length ? (
              reminders.map((reminder) => (
                <div className="alert-card neutral" key={reminder.id}>
                  <strong>{reminder.title}</strong>
                  <p className="muted">{reminder.detail}</p>
                  <span className="muted">
                    Owner: {reminder.owner} | Renewal: {reminder.renewalDate} | {reminder.dueInDays} days left
                  </span>
                </div>
              ))
            ) : (
              <div className="empty-state">No renewal reminders are due yet.</div>
            )}
          </div>
        </article>
      </div>

      <div className="retention-grid">
        <article className="drawer-card">
          <div className="section-header">
            <div>
              <p className="section-kicker">Retention board</p>
              <h3>Renewal and churn prevention workflow</h3>
            </div>
          </div>
          {!canUpdateRetention ? <div className="banner-neutral">Retention stage updates are restricted for your role.</div> : null}
          <div className="retention-columns">
            <RetentionColumn title="At risk" note="Needs immediate rescue work." plays={atRisk} merchants={merchants} onAdvance={onAdvanceRetention} canAdvance={canUpdateRetention} />
            <RetentionColumn title="Negotiating" note="Offer and renewal terms in motion." plays={negotiating} merchants={merchants} onAdvance={onAdvanceRetention} canAdvance={canUpdateRetention} />
            <RetentionColumn title="Saved" note="Stabilized and protected for renewal." plays={saved} merchants={merchants} onAdvance={onAdvanceRetention} canAdvance={canUpdateRetention} />
          </div>
        </article>

        <article className="drawer-card">
          <div className="section-header">
            <div>
              <p className="section-kicker">Open retention play</p>
              <h3>Launch a save motion</h3>
            </div>
          </div>
          {!canCreateRetention ? <div className="banner-neutral">Retention play creation is restricted for your role.</div> : null}
          <form className="composer" onSubmit={handleSubmit}>
            <input name="title" type="text" placeholder="Retention play title" required disabled={!canCreateRetention} />
            <div className="composer-row">
              <select name="merchantId" disabled={!canCreateRetention}>
                {merchants.map((merchant) => (
                  <option key={merchant.id} value={merchant.id}>{merchant.name}</option>
                ))}
              </select>
              <input name="owner" type="text" placeholder="Owner" required disabled={!canCreateRetention} />
            </div>
            <input name="offer" type="text" placeholder="Save offer" required disabled={!canCreateRetention} />
            <textarea name="summary" placeholder="Why this retention motion matters" disabled={!canCreateRetention} />
            <div className="composer-row">
              <select name="stage" disabled={!canCreateRetention}>
                <option value="atRisk">At risk</option>
                <option value="negotiating">Negotiating</option>
                <option value="saved">Saved</option>
              </select>
              <select name="impact" disabled={!canCreateRetention}>
                <option value="high">High impact</option>
                <option value="medium">Medium impact</option>
                <option value="low">Low impact</option>
              </select>
              <input name="churnRisk" type="number" min="0" max="100" placeholder="Churn risk %" required disabled={!canCreateRetention} />
            </div>
            <input name="renewalDate" type="date" required disabled={!canCreateRetention} />
            <button className="primary-button" type="submit" disabled={!canCreateRetention}>Create retention play</button>
          </form>
        </article>
      </div>
    </section>
  );
}

function RetentionColumn({ title, note, plays, merchants, onAdvance, canAdvance }) {
  return (
    <section className="retention-column">
      <p className="section-kicker">{note}</p>
      <h4>{title}</h4>
      <div className="task-list">
        {plays.length ? (
          plays.map((play) => (
            <RetentionCard key={play.id} play={play} merchant={merchantById({ merchants }, play.merchantId)} onAdvance={onAdvance} canAdvance={canAdvance} />
          ))
        ) : (
          <div className="empty-state">No retention plays here yet.</div>
        )}
      </div>
    </section>
  );
}

function RetentionCard({ play, merchant, onAdvance, canAdvance }) {
  const actionLabel = play.stage === "atRisk" ? "Move to negotiation" : play.stage === "negotiating" ? "Mark saved" : "Reopen risk";
  return (
    <article className="task-card">
      <div className="ticket-top">
        <div>
          <strong>{play.title}</strong>
          <span>{merchant?.name ?? "Unknown merchant"} | {play.owner}</span>
        </div>
        <span className={churnRiskClass(play.churnRisk)}>{play.churnRisk}% risk</span>
      </div>
      <p className="ticket-body">{play.summary}</p>
      <div className="retention-meta">
        <div className="task-pill"><strong>{play.offer}</strong><span> offer</span></div>
        <div className="task-pill"><strong>{play.renewalDate}</strong><span> renewal</span></div>
        <div className="task-pill"><strong>{titleCase(play.impact)}</strong><span> impact</span></div>
      </div>
      <div className="campaign-actions">
        <span className="muted">Stage: {titleCase(play.stage)}</span>
        <button className="ghost-button" type="button" onClick={() => onAdvance(play.id)} disabled={!canAdvance}>{actionLabel}</button>
      </div>
    </article>
  );
}

function AnalyticsSection({ state, summary }) {
  const segmentTotals = summarizeBySegment(state.merchants);
  const managerLoads = summarizeByManager(state.merchants);
  const performanceRows = state.merchants
    .map((merchant) => ({
      ...merchant,
      blended: Math.round((merchant.metrics.activation + merchant.metrics.retention + merchant.metrics.support) / 3)
    }))
    .sort((left, right) => right.blended - left.blended);
  const recommendationRows = summary.recommendations;

  return (
    <section className="view-section active">
      <div className="metrics-row">
        <MetricCard label="Healthy merchants" value={summary.healthyMerchants} footnote="Accounts in strong standing" />
        <MetricCard label="Watchlist merchants" value={summary.watchMerchants} footnote="Need closer monitoring" />
        <MetricCard label="Risk merchants" value={summary.riskMerchants} footnote="Need intervention" />
      </div>

      <div className="metrics-row">
        <MetricCard label="Retention plays" value={summary.retentionPlayCount} footnote="Open and completed save motions" />
        <MetricCard label="Renewals due soon" value={summary.renewalsDueSoon} footnote="Expiring within 60 days" />
        <MetricCard label="Average churn risk" value={`${summary.avgChurnRisk}%`} footnote="Across merchant retention profiles" />
      </div>

      <article className="drawer-card">
        <div className="section-header">
          <div>
            <p className="section-kicker">Action center</p>
            <h3>Recommended next moves</h3>
          </div>
        </div>
        <div className="insight-grid">
          {recommendationRows.map((item, index) => (
            <div className="insight-card" key={`${item.title}-${index}`}>
              <p className="section-kicker">{item.category}</p>
              <h3>{item.title}</h3>
              <p className="muted">{item.detail}</p>
            </div>
          ))}
        </div>
      </article>

      <div className="chart-grid">
        <article className="drawer-card chart-card">
          <div className="section-header">
            <div>
              <p className="section-kicker">Segment analytics</p>
              <h3>MRR by segment</h3>
            </div>
          </div>
          <SegmentRevenueChart rows={segmentTotals} />
        </article>

        <article className="drawer-card chart-card">
          <div className="section-header">
            <div>
              <p className="section-kicker">Team capacity</p>
              <h3>Managed accounts by owner</h3>
            </div>
          </div>
          <ManagerLoadChart rows={managerLoads} />
        </article>

        <article className="drawer-card chart-card">
          <div className="section-header">
            <div>
              <p className="section-kicker">Health signals</p>
              <h3>Portfolio performance blend</h3>
            </div>
          </div>
          <PerformanceBlendChart rows={performanceRows} />
        </article>
      </div>

      <article className="drawer-card">
        <div className="section-header">
          <div>
            <p className="section-kicker">Merchant scorecard</p>
            <h3>Blended performance ranking</h3>
          </div>
          <div className="report-actions">
            <button className="ghost-button small-button" type="button" onClick={() => downloadFile("merchant-scorecard.csv", toCsv(performanceRows))}>
              Export CSV
            </button>
            <button className="ghost-button small-button" type="button" onClick={() => downloadFile("audit-log.json", JSON.stringify(state.auditLogs || [], null, 2), "application/json")}>
              Export audit JSON
            </button>
          </div>
        </div>
        <div className="analytics-table">
          <div className="analytics-row analytics-head">
            <span>Merchant</span>
            <span>Segment</span>
            <span>Manager</span>
            <span>Health</span>
            <span>Blended score</span>
          </div>
          {performanceRows.map((merchant) => (
            <div className="analytics-row" key={merchant.id}>
              <span>{merchant.name}</span>
              <span>{merchant.segment}</span>
              <span>{merchant.manager}</span>
              <span className={healthClass(merchant.health)}>{merchant.health}</span>
              <strong>{merchant.blended}</strong>
            </div>
          ))}
        </div>
      </article>

      <article className="drawer-card">
        <div className="section-header">
          <div>
            <p className="section-kicker">Audit trail</p>
            <h3>Latest workspace events</h3>
          </div>
        </div>
        <div className="activity-feed">
          {(state.auditLogs || []).slice(0, 12).map((item) => (
            <div className="activity-item" key={item.id}>
              <div className="activity-time">{item.time}</div>
              <div>
                <strong>{formatAuditAction(item.action)}: {item.targetName}</strong>
                <div className="muted">{item.actor} | {item.detail}</div>
              </div>
            </div>
          ))}
        </div>
      </article>
    </section>
  );
}

function PulseItem({ value, label, meta, variant = "positive" }) {
  return (
    <div className="pulse-item">
      <div>
        <strong>{value}</strong>
        <span> {label}</span>
      </div>
      <span className={variant === "positive" ? "status-positive" : variant === "watch" ? "status-watch" : "status-risk"}>{meta}</span>
    </div>
  );
}

function NotificationCard({ notification, merchant, onToggle, onDispatch }) {
  return (
    <article className={`alert-card ${notification.severity}`}>
      <div className="ticket-top">
        <div>
          <strong>{notification.title}</strong>
          <span>{merchant?.name ?? "Unknown merchant"} | {titleCase(notification.sourceType)}</span>
        </div>
        <span className={notification.isRead ? "muted" : churnRiskClass(notification.severity === "high" ? 80 : 50)}>
          {notification.isRead ? "Read" : "Unread"}
        </span>
      </div>
      <p className="ticket-body">{notification.detail}</p>
      <div className="campaign-actions">
        <span className="muted">
          {Number.isFinite(notification.dueInDays) ? `${notification.dueInDays} days remaining` : "No due date"}
        </span>
        <div className="delivery-actions">
          <button className="ghost-button" type="button" onClick={() => onDispatch(notification.id, "email")}>Email</button>
          <button className="ghost-button" type="button" onClick={() => onDispatch(notification.id, "slack")}>Slack</button>
          <button className="ghost-button" type="button" onClick={() => onDispatch(notification.id, "inApp")}>In-app</button>
          <button className="ghost-button" type="button" onClick={() => onToggle(notification.id)}>
            {notification.isRead ? "Mark unread" : "Mark read"}
          </button>
        </div>
      </div>
    </article>
  );
}

function ChannelCard({ channel, config, onSave, disabled }) {
  const [target, setTarget] = useState(config.target);
  const [enabled, setEnabled] = useState(Boolean(config.enabled));

  useEffect(() => {
    setTarget(config.target);
    setEnabled(Boolean(config.enabled));
  }, [config.target, config.enabled]);

  function handleSubmit(event) {
    event.preventDefault();
    if (disabled) {
      return;
    }
    onSave(channel, { target, enabled });
  }

  return (
    <form className="channel-card" onSubmit={handleSubmit}>
      <div className="section-header">
        <div>
          <p className="section-kicker">{titleCase(channel)}</p>
          <h3>{enabled ? "Enabled" : "Disabled"}</h3>
        </div>
      </div>
      <label className="login-field">
        <span>Target</span>
        <input value={target} onChange={(event) => setTarget(event.target.value)} disabled={disabled} />
      </label>
      <label className="toggle-row">
        <input type="checkbox" checked={enabled} onChange={(event) => setEnabled(event.target.checked)} disabled={disabled} />
        <span>Channel enabled</span>
      </label>
      <button className="primary-button" type="submit" disabled={disabled}>Save channel</button>
    </form>
  );
}

function StatCard({ label, value, trend, footnote }) {
  return (
    <article className="stat-card">
      <div className="stat-card-head">
        <p className="stat-label">{label}</p>
        <span className={`stat-trend ${trend}`}>{titleCase(trend)}</span>
      </div>
      <strong className="stat-value">{value}</strong>
      <p className="stat-footnote">{footnote}</p>
    </article>
  );
}

function MetricCard({ label, value, footnote }) {
  return (
    <article className="metric-card">
      <span>{label}</span>
      <strong>{value}</strong>
      <span>{footnote}</span>
    </article>
  );
}

function MerchantOverviewCard({ merchant }) {
  return (
    <div className="merchant-card">
      <div className="merchant-top">
        <div className="merchant-main">
          <p className="list-tag">{merchant.segment}</p>
          <h3>{merchant.name}</h3>
        </div>
        <span className={healthClass(merchant.health)}>{merchant.health}</span>
      </div>
      <p className="merchant-summary">{merchant.nextAction}</p>
      <div className="merchant-chips">
        <div className="merchant-chip"><strong>{formatCurrency(merchant.mrr)}</strong><span> MRR</span></div>
        <div className="merchant-chip"><strong>{merchant.growth}%</strong><span> growth</span></div>
        <div className="merchant-chip"><strong>{merchant.issues}</strong><span> open issues</span></div>
      </div>
    </div>
  );
}

function DetailCard({ label, value }) {
  return (
    <div className="detail-card">
      <span>{label}</span>
      <strong>{value}</strong>
    </div>
  );
}

function MetricBar({ label, value }) {
  return (
    <div className="bar-row">
      <span>{label}</span>
      <div className="bar-track">
        <div className="bar-fill" style={{ width: `${value}%` }} />
      </div>
      <strong>{value}%</strong>
    </div>
  );
}

function TaskCard({ task, merchant, onAdvance, canAdvance }) {
  const actionLabel = task.stage === "today" ? "Move to week" : task.stage === "thisWeek" ? "Mark done" : "Reopen";
  return (
    <article className={`task-card ${task.stage === "done" ? "done" : ""}`}>
      <div className="ticket-top">
        <div>
          <strong>{task.title}</strong>
          <span>{merchant?.name ?? "Unknown merchant"} | {task.owner}</span>
        </div>
        <span className={`priority-${task.priority}`}>{titleCase(task.priority)}</span>
      </div>
      <div className="task-meta">
        <div className="task-pill">{merchant?.segment ?? "General"}</div>
        <button className="ghost-button" type="button" onClick={() => onAdvance(task.id)} disabled={!canAdvance}>{actionLabel}</button>
      </div>
    </article>
  );
}

function CampaignCard({ campaign, merchant, onAdvance, canAdvance }) {
  return (
    <article className="campaign-card">
      <div className="campaign-top">
        <div>
          <p className="list-tag">{merchant?.name ?? "Unknown merchant"}</p>
          <h3>{campaign.title}</h3>
        </div>
        <span className="badge">{campaign.status}</span>
      </div>
      <p className="campaign-copy">{campaign.summary || campaign.goal}</p>
      <div className="campaign-metrics">
        <div className="campaign-pill"><strong>{campaign.goal}</strong><span> goal</span></div>
        <div className="campaign-pill"><strong>{formatCurrency(campaign.budget)}</strong><span> budget</span></div>
        <div className="campaign-pill"><strong>{campaign.reach.toLocaleString()}</strong><span> reach</span></div>
      </div>
      <div className="campaign-actions">
        <span className="muted">Owner: {campaign.owner}</span>
        <button className="ghost-button" type="button" onClick={() => onAdvance(campaign.id)} disabled={!canAdvance}>Advance status</button>
      </div>
    </article>
  );
}

function TicketCard({ ticket, merchant, onToggle, canToggle }) {
  return (
    <article className={`ticket-card ${ticket.status === "Resolved" ? "resolved" : ""}`}>
      <div className="ticket-top">
        <div>
          <strong>{ticket.title}</strong>
          <span>{merchant?.name ?? "Unknown merchant"} | {ticket.created}</span>
        </div>
        <span className={`priority-${ticket.priority}`}>{titleCase(ticket.priority)}</span>
      </div>
      <p className="ticket-body">{ticket.detail}</p>
      <div className="ticket-actions">
        <div className="ticket-pill"><strong>{ticket.assignee}</strong><span> owner</span></div>
        <div className="ticket-pill"><strong>{ticket.status}</strong><span> status</span></div>
        <button className="ghost-button" type="button" onClick={() => onToggle(ticket.id)} disabled={!canToggle}>
          {ticket.status === "Resolved" ? "Reopen ticket" : "Mark resolved"}
        </button>
      </div>
    </article>
  );
}

function HealthDonutChart({ summary }) {
  const total = summary.healthyMerchants + summary.watchMerchants + summary.riskMerchants || 1;
  const radius = 56;
  const circumference = 2 * Math.PI * radius;
  const segments = [
    { label: "Healthy", value: summary.healthyMerchants, color: "#415034" },
    { label: "Watch", value: summary.watchMerchants, color: "#b36a1b" },
    { label: "Risk", value: summary.riskMerchants, color: "#9a4d42" }
  ];

  let offset = 0;

  return (
    <div className="chart-layout">
      <svg viewBox="0 0 160 160" className="donut-chart" aria-label="Merchant health distribution">
        <circle cx="80" cy="80" r={radius} fill="none" stroke="rgba(47, 40, 28, 0.08)" strokeWidth="18" />
        {segments.map((segment) => {
          const dash = (segment.value / total) * circumference;
          const element = (
            <circle
              key={segment.label}
              cx="80"
              cy="80"
              r={radius}
              fill="none"
              stroke={segment.color}
              strokeWidth="18"
              strokeDasharray={`${dash} ${circumference - dash}`}
              strokeDashoffset={-offset}
              transform="rotate(-90 80 80)"
              strokeLinecap="round"
            />
          );
          offset += dash;
          return element;
        })}
        <text x="80" y="76" textAnchor="middle" className="chart-center-value">{total}</text>
        <text x="80" y="96" textAnchor="middle" className="chart-center-label">accounts</text>
      </svg>
      <div className="chart-legend">
        {segments.map((segment) => (
          <div className="legend-row" key={segment.label}>
            <span className="legend-dot" style={{ backgroundColor: segment.color }} />
            <span>{segment.label}</span>
            <strong>{segment.value}</strong>
          </div>
        ))}
      </div>
    </div>
  );
}

function RevenueBarChart({ merchants }) {
  const maxMrr = Math.max(...merchants.map((merchant) => merchant.mrr), 1);

  return (
    <div className="chart-stack">
      {merchants
        .slice()
        .sort((left, right) => right.mrr - left.mrr)
        .map((merchant) => (
          <div className="chart-row" key={merchant.id}>
            <div className="chart-row-head">
              <span>{merchant.name}</span>
              <strong>{formatCurrency(merchant.mrr)}</strong>
            </div>
            <div className="chart-track">
              <div className="chart-bar olive-bar" style={{ width: `${(merchant.mrr / maxMrr) * 100}%` }} />
            </div>
          </div>
        ))}
    </div>
  );
}

function RiskScatter({ merchants }) {
  return (
    <svg viewBox="0 0 320 180" className="scatter-chart" aria-label="Merchant issues versus health">
      <line x1="32" y1="150" x2="300" y2="150" className="chart-axis" />
      <line x1="32" y1="20" x2="32" y2="150" className="chart-axis" />
      {merchants.map((merchant) => {
        const x = 50 + merchant.issues * 40;
        const y = 150 - merchant.health;
        return (
          <g key={merchant.id}>
            <circle cx={x} cy={y} r="8" className={`scatter-dot ${healthClass(merchant.health)}`} />
            <text x={x} y={Math.max(14, y - 12)} textAnchor="middle" className="scatter-label">{merchant.name}</text>
          </g>
        );
      })}
      <text x="300" y="172" textAnchor="end" className="chart-axis-label">Issue load</text>
      <text x="16" y="24" className="chart-axis-label">Health</text>
    </svg>
  );
}

function SegmentRevenueChart({ rows }) {
  const maxValue = Math.max(...rows.map((row) => row.mrr), 1);
  return (
    <div className="chart-stack">
      {rows.map((row) => (
        <div className="chart-row" key={row.segment}>
          <div className="chart-row-head">
            <span>{row.segment}</span>
            <strong>{formatCurrency(row.mrr)}</strong>
          </div>
          <div className="chart-track">
            <div className="chart-bar sky-bar" style={{ width: `${(row.mrr / maxValue) * 100}%` }} />
          </div>
        </div>
      ))}
    </div>
  );
}

function ManagerLoadChart({ rows }) {
  const maxValue = Math.max(...rows.map((row) => row.count), 1);
  return (
    <div className="chart-stack">
      {rows.map((row) => (
        <div className="chart-row" key={row.manager}>
          <div className="chart-row-head">
            <span>{row.manager}</span>
            <strong>{row.count} merchants</strong>
          </div>
          <div className="chart-track">
            <div className="chart-bar amber-bar" style={{ width: `${(row.count / maxValue) * 100}%` }} />
          </div>
        </div>
      ))}
    </div>
  );
}

function PerformanceBlendChart({ rows }) {
  const topRows = rows.slice(0, 5);
  const maxValue = Math.max(...topRows.map((row) => row.blended), 1);
  return (
    <div className="chart-stack">
      {topRows.map((row) => (
        <div className="chart-row" key={row.id}>
          <div className="chart-row-head">
            <span>{row.name}</span>
            <strong>{row.blended}</strong>
          </div>
          <div className="chart-track">
            <div className="chart-bar rose-bar" style={{ width: `${(row.blended / maxValue) * 100}%` }} />
          </div>
        </div>
      ))}
    </div>
  );
}

function readSession() {
  try {
    const saved = window.localStorage.getItem(SESSION_KEY);
    return saved ? JSON.parse(saved) : null;
  } catch {
    return null;
  }
}

function writeSession(session) {
  window.localStorage.setItem(SESSION_KEY, JSON.stringify(session));
}

function clearSession() {
  window.localStorage.removeItem(SESSION_KEY);
}

function hasPermission(permissions, permission) {
  return permissions.includes(permission);
}

function merchantById(state, merchantId) {
  return state.merchants.find((merchant) => merchant.id === merchantId);
}

function summarizeBySegment(merchants) {
  const totals = new Map();
  merchants.forEach((merchant) => {
    const current = totals.get(merchant.segment) || 0;
    totals.set(merchant.segment, current + merchant.mrr);
  });
  return [...totals.entries()]
    .map(([segment, mrr]) => ({ segment, mrr }))
    .sort((left, right) => right.mrr - left.mrr);
}

function summarizeByManager(merchants) {
  const totals = new Map();
  merchants.forEach((merchant) => {
    const current = totals.get(merchant.manager) || 0;
    totals.set(merchant.manager, current + 1);
  });
  return [...totals.entries()]
    .map(([manager, count]) => ({ manager, count }))
    .sort((left, right) => right.count - left.count);
}

function buildSummary(state) {
  const openTickets = state.tickets.filter((ticket) => ticket.status !== "Resolved");
  const riskMerchants = state.merchants.filter((merchant) => merchant.status === "risk");
  const watchMerchants = state.merchants.filter((merchant) => merchant.status === "watch");
  const retentionPlays = state.retentionPlays || [];
  const retentionAlerts = state.retentionAlerts || [];
  const renewalReminders = state.renewalReminders || [];
  const retentionProfiles = state.merchants.map((merchant) => merchant.retention?.churnRisk ?? 0);
  const renewalsDueSoon = state.merchants.filter((merchant) => daysUntil(merchant.retention?.renewalDate) <= 60).length;
  return {
    avgHealth: Math.round(average(state.merchants.map((merchant) => merchant.health))),
    totalMrr: sum(state.merchants.map((merchant) => merchant.mrr)),
    avgGrowth: Math.round(average(state.merchants.map((merchant) => merchant.growth))),
    openTasks: state.tasks.filter((task) => task.stage !== "done").length,
    openTickets: openTickets.length,
    activeCampaigns: state.campaigns.filter((campaign) => campaign.status === "Active").length,
    healthyMerchants: state.merchants.filter((merchant) => merchant.status === "healthy").length,
    watchMerchants: watchMerchants.length,
    riskMerchants: riskMerchants.length,
    focusAccounts: state.merchants.filter((merchant) => merchant.status !== "healthy").length,
    activation: Math.round(average(state.merchants.map((merchant) => merchant.metrics.activation))),
    retention: Math.round(average(state.merchants.map((merchant) => merchant.metrics.retention))),
    support: Math.round(average(state.merchants.map((merchant) => merchant.metrics.support))),
    retentionPlayCount: retentionPlays.length,
    renewalsDueSoon,
    avgChurnRisk: Math.round(average(retentionProfiles)),
    retentionAlerts,
    renewalReminders,
    recommendations: buildRecommendations({
      riskMerchants,
      watchMerchants,
      openTickets,
      merchants: state.merchants,
      campaigns: state.campaigns,
      retentionPlays,
      renewalsDueSoon
    })
  };
}

function average(values) {
  return values.length ? sum(values) / values.length : 0;
}

function sum(values) {
  return values.reduce((total, value) => total + value, 0);
}

function formatCurrency(value) {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: 0
  }).format(value);
}

function titleCase(value) {
  return value.replace(/([A-Z])/g, " $1").replace(/^./, (char) => char.toUpperCase()).trim();
}

function healthClass(score) {
  if (typeof score !== "number") {
    return "positive";
  }
  if (score >= 80) {
    return "positive";
  }
  if (score >= 65) {
    return "watch";
  }
  return "risk";
}

function portfolioLabel(score) {
  if (score >= 80) {
    return "Healthy portfolio";
  }
  if (score >= 65) {
    return "Needs monitoring";
  }
  return "Intervention needed";
}

function formatAuditAction(action) {
  return action
    .split("_")
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

function buildRecommendations({ riskMerchants, watchMerchants, openTickets, merchants, campaigns, retentionPlays, renewalsDueSoon }) {
  const topRisk = riskMerchants[0];
  const topWatch = watchMerchants.sort((left, right) => right.issues - left.issues)[0];
  const urgentCampaign = campaigns.find((campaign) => campaign.status === "Urgent");
  const topRevenue = merchants.slice().sort((left, right) => right.mrr - left.mrr)[0];
  const topRetention = retentionPlays.slice().sort((left, right) => right.churnRisk - left.churnRisk)[0];

  return [
    topRisk
      ? {
          category: "Retention",
          title: `Rescue ${topRisk.name}`,
          detail: `${topRisk.name} is at risk with health ${topRisk.health} and ${topRisk.issues} active issues. Prioritize an executive recovery plan.`
        }
      : {
          category: "Retention",
          title: "Portfolio is stable",
          detail: "No merchants are currently marked high risk. Keep monitoring the watchlist and recent support activity."
        },
    topWatch
      ? {
          category: "Watchlist",
          title: `Review ${topWatch.name}`,
          detail: `${topWatch.name} has ${topWatch.issues} open issues and sits on the watchlist. A proactive check-in could prevent escalation.`
        }
      : {
          category: "Watchlist",
          title: "Watchlist is clear",
          detail: "No merchants are currently in the watch state. Maintain the current account cadence."
        },
    urgentCampaign
      ? {
          category: "Growth",
          title: `Stabilize ${urgentCampaign.title}`,
          detail: `The urgent campaign for ${merchantNameFromCampaign(campaigns, merchants, urgentCampaign.id, urgentCampaign.merchantId)} needs close monitoring and clear owner follow-through.`
        }
      : {
          category: "Growth",
          title: "Expand a healthy account",
          detail: `${topRevenue?.name || "Your top merchant"} is a strong candidate for an upsell or lifecycle expansion motion this week.`
        },
    topRetention
      ? {
          category: "Retention",
          title: `${renewalsDueSoon} renewals need coverage`,
          detail: `${topRetention.title} is the highest-risk active save motion at ${topRetention.churnRisk}% churn risk.`
        }
      : {
          category: "Retention",
          title: "No retention plays open",
          detail: "Open a retention motion for any merchant with a renewal approaching and a rising risk profile."
        },
    {
      category: "Support",
      title: `${openTickets.length} open tickets need coverage`,
      detail: openTickets.length
        ? "Use the support queue and audit trail to close loops quickly on unresolved merchant issues."
        : "Support queue is clear right now. Good moment to invest time in proactive merchant growth work."
    }
  ];
}

function merchantNameFromCampaign(campaigns, merchants, campaignId, merchantId) {
  const campaign = campaigns.find((item) => item.id === campaignId);
  const merchant = merchants.find((item) => item.id === (campaign?.merchantId || merchantId));
  return merchant?.name || "the assigned merchant";
}

function daysUntil(dateString) {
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

function toCsv(rows) {
  const headers = ["Merchant", "Segment", "Manager", "Health", "Blended Score", "MRR", "Growth"];
  const lines = rows.map((row) =>
    [
      row.name,
      row.segment,
      row.manager,
      row.health,
      row.blended,
      row.mrr,
      row.growth
    ]
      .map((value) => `"${String(value).replace(/"/g, '""')}"`)
      .join(",")
  );
  return [headers.join(","), ...lines].join("\n");
}

function downloadFile(filename, contents, type = "text/csv;charset=utf-8;") {
  const blob = new Blob([contents], { type });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}

function churnRiskClass(score) {
  if (score >= 70) {
    return "risk";
  }
  if (score >= 40) {
    return "watch";
  }
  return "positive";
}

export default App;
