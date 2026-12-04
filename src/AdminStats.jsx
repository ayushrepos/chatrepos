const numberFormatter = new Intl.NumberFormat();

function formatNumber(value) {
  return numberFormatter.format(Number(value) || 0);
}

function formatBytes(value) {
  const bytes = Number(value) || 0;
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  return `${(bytes / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

function formatBucket(start, range) {
  const date = new Date(Number(start));
  if (range === "hourly") {
    return date.toLocaleTimeString([], { hour: "numeric" });
  }
  return date.toLocaleDateString([], { month: "short", day: "numeric" });
}

function formatDateTime(value) {
  const timestamp = Number(value);
  return timestamp > 0
    ? new Date(timestamp).toLocaleString([], {
        month: "short",
        day: "numeric",
        hour: "numeric",
        minute: "2-digit",
      })
    : "—";
}

function StatCard({ label, value, detail, tone = "" }) {
  return (
    <article className={`admin-stat-card${tone ? ` admin-stat-card--${tone}` : ""}`}>
      <span>{label}</span>
      <strong>{formatNumber(value)}</strong>
      <p>{detail}</p>
    </article>
  );
}

function BarChart({ title, eyebrow, points, valueKey, range, tone }) {
  const max = Math.max(1, ...points.map((point) => Number(point[valueKey]) || 0));
  const total = points.reduce((sum, point) => sum + (Number(point[valueKey]) || 0), 0);
  const first = points[0];
  const middle = points[Math.floor(points.length / 2)];
  const last = points[points.length - 1];
  const summary = `${title}: ${formatNumber(total)} total over ${
    range === "hourly" ? "the last 24 hours" : "the last 14 days"
  }`;

  return (
    <article className="admin-chart-card">
      <header>
        <div>
          <span>{eyebrow}</span>
          <h3>{title}</h3>
        </div>
        <strong>{formatNumber(total)}</strong>
      </header>
      <div className={`admin-chart-plot admin-chart-plot--${tone}`} role="img" aria-label={summary}>
        <span className="admin-chart-baseline" aria-hidden="true" />
        {points.map((point) => {
          const value = Number(point[valueKey]) || 0;
          const height = value > 0 ? Math.max(3, Math.round((value / max) * 100)) : 0;
          return (
            <span
              className="admin-chart-bar"
              key={point.start}
              style={{ height: `${height}%` }}
              title={`${formatBucket(point.start, range)}: ${formatNumber(value)}`}
              aria-hidden="true"
            />
          );
        })}
      </div>
      <div className="admin-chart-axis" aria-hidden="true">
        <span>{formatBucket(first.start, range)}</span>
        <span>{formatBucket(middle.start, range)}</span>
        <span>{formatBucket(last.start, range)}</span>
      </div>
    </article>
  );
}

function ShareBar({ label, value, total, tone }) {
  const percent = total > 0 ? Math.round((value / total) * 100) : 0;
  return (
    <li>
      <div>
        <span>{label}</span>
        <strong>
          {formatNumber(value)} <small>{percent}%</small>
        </strong>
      </div>
      <span className={`admin-share-track admin-share-track--${tone}`}>
        <span style={{ width: `${percent}%` }} />
      </span>
    </li>
  );
}

export default function AdminStats({
  stats,
  range,
  onRangeChange,
  loading,
  busy,
  onRefresh,
  onCleanup,
}) {
  if (!stats) {
    return (
      <section className="admin-stats" aria-label="Statistics">
        <div className="admin-empty">Loading real-time statistics…</div>
      </section>
    );
  }

  const { live, last24h, today, series, totals, topRooms, trackingSince, metricsReady } = stats;
  const points = range === "hourly" ? series.hourly : series.daily;
  const decisionTotal = last24h.approved + last24h.rejected + last24h.cancelled;
  const rangeLabel = range === "hourly" ? "last 24 hours" : "last 14 days";

  return (
    <section className="admin-stats" aria-label="Statistics">
      <div className="admin-stats-heading">
        <div>
          <span className="admin-eyebrow">LIVE ANALYTICS</span>
          <h2>Statistics</h2>
          <p>
            Real aggregates from Turso. {metricsReady ? "" : "Apply migration 006 to enable history. "}
            {trackingSince ? `Tracking since ${formatDateTime(trackingSince)}.` : ""}
          </p>
        </div>
        <div className="admin-stats-actions">
          <button type="button" onClick={onRefresh} disabled={loading || busy}>
            {loading ? "Refreshing…" : "Refresh stats"}
          </button>
          <button
            type="button"
            className="admin-cleanup-button"
            onClick={onCleanup}
            disabled={busy}
          >
            Clean inactive now
          </button>
        </div>
      </div>

      <div className="admin-stat-grid">
        <StatCard
          label="Active rooms"
          value={live.activeRooms}
          detail={`${formatNumber(live.groupRooms)} group · ${formatNumber(live.randomRooms)} random`}
          tone="accent"
        />
        <StatCard
          label="Online now"
          value={live.onlineParticipants}
          detail={`${formatNumber(live.activeParticipants)} active participant records`}
          tone="online"
        />
        <StatCard
          label="Waiting now"
          value={live.waitingUsers}
          detail={`${formatNumber(live.pendingRequests)} pending join requests`}
        />
        <StatCard
          label="Messages sent"
          value={last24h.messages}
          detail={`${formatNumber(today.messages)} today (UTC) · ${formatNumber(live.storedMessages)} stored`}
        />
        <StatCard
          label="New rooms"
          value={last24h.rooms}
          detail={`${formatNumber(live.lockedRooms)} locked now · ${formatNumber(totals.rooms_created || 0)} all time tracked`}
        />
        <StatCard
          label="Participants joined"
          value={last24h.joins}
          detail={`${formatNumber(today.joins)} today · ${formatNumber(last24h.leaves)} left`}
        />
        <StatCard
          label="People online"
          value={live.onlineVisitors}
          detail={`${formatNumber(live.onlineParticipants)} in active chats`}
          tone="online"
        />
        <StatCard
          label="Media stored"
          value={live.storedMedia}
          detail={`${formatBytes(live.storedMediaBytes)} of photos & voice notes`}
        />
      </div>

      <div className="admin-stats-subheading">
        <div>
          <h3>Activity graph</h3>
          <p>{rangeLabel}</p>
        </div>
        <div className="admin-range-toggle" role="group" aria-label="Chart range">
          <button
            type="button"
            className={range === "hourly" ? "admin-range-toggle--active" : ""}
            aria-pressed={range === "hourly"}
            onClick={() => onRangeChange("hourly")}
          >
            24 hours
          </button>
          <button
            type="button"
            className={range === "daily" ? "admin-range-toggle--active" : ""}
            aria-pressed={range === "daily"}
            onClick={() => onRangeChange("daily")}
          >
            14 days
          </button>
        </div>
      </div>

      <div className="admin-chart-grid">
        <BarChart
          title="Messages sent"
          eyebrow="CHAT VOLUME"
          points={points}
          valueKey="messages"
          range={range}
          tone="accent"
        />
        <BarChart
          title="Participants joined"
          eyebrow="ROOM ACTIVITY"
          points={points}
          valueKey="joins"
          range={range}
          tone="online"
        />
        <BarChart
          title="Rooms created"
          eyebrow="ROOM SUPPLY"
          points={points}
          valueKey="rooms"
          range={range}
          tone="blue"
        />
        <BarChart
          title="Join requests"
          eyebrow="HOST APPROVALS"
          points={points}
          valueKey="requests"
          range={range}
          tone="warning"
        />
      </div>

      <div className="admin-insight-grid">
        <article className="admin-insight-card">
          <header>
            <span>ROOM MIX</span>
            <h3>Live rooms</h3>
          </header>
          <ul className="admin-share-list">
            <ShareBar label="Group rooms" value={live.groupRooms} total={live.activeRooms} tone="accent" />
            <ShareBar label="Random rooms" value={live.randomRooms} total={live.activeRooms} tone="blue" />
            <ShareBar label="Locked rooms" value={live.lockedRooms} total={live.activeRooms} tone="warning" />
          </ul>
          {live.activeRooms === 0 && <p className="admin-insight-empty">No active rooms.</p>}
        </article>

        <article className="admin-insight-card">
          <header>
            <span>JOIN DECISIONS</span>
            <h3>Last 24 hours</h3>
          </header>
          <ul className="admin-share-list">
            <ShareBar label="Approved" value={last24h.approved} total={decisionTotal} tone="online" />
            <ShareBar label="Rejected" value={last24h.rejected} total={decisionTotal} tone="warning" />
            <ShareBar label="Cancelled / expired" value={last24h.cancelled} total={decisionTotal} tone="blue" />
          </ul>
          {decisionTotal === 0 && <p className="admin-insight-empty">No join decisions yet.</p>}
        </article>

        <article className="admin-insight-card admin-top-rooms">
          <header>
            <span>BUSIEST ROOMS</span>
            <h3>Message volume</h3>
          </header>
          {topRooms.length === 0 ? (
            <p className="admin-insight-empty">No active rooms.</p>
          ) : (
            <ul>
              {topRooms.map((room) => (
                <li key={room.id}>
                  <div>
                    <strong>{room.name}</strong>
                    <span>
                      {room.type === "group" ? "Group" : "Random"}
                      {room.locked ? " · Locked" : ""}
                    </span>
                  </div>
                  <div>
                    <strong>{formatNumber(room.messages)}</strong>
                    <span>{formatNumber(room.participants)} people</span>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </article>
      </div>
    </section>
  );
}
