/**
 * Self-hosted visitor tracking for AbrinCloud (no third-party scripts).
 * Sends one pageview per SPA route change to POST /api/track/visit and
 * reports dwell time of the previous page on every navigation.
 * The backend filters bots and never stores raw IPs — nothing personal leaves the browser.
 */

let lastPath = '';
let enteredAt = Date.now();

function send(payload: Record<string, unknown>) {
  try {
    fetch('/api/track/visit', {
      method: 'POST',
      body: JSON.stringify(payload),
      keepalive: true,
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d && d.vid) {
          try {
            sessionStorage.setItem('abrin_vid', String(d.vid));
          } catch {}
        }
      })
      .catch(() => {});
  } catch {
    // tracking must never break the site
  }
}

export function trackVisit(path: string) {
  try {
    if (path.startsWith('/admin')) return;
    const now = Date.now();
    const dwell = lastPath ? now - enteredAt : 0;
    if (dwell > 3000 && dwell < 30 * 60 * 1000) {
      let prevVid = '';
      try {
        prevVid = sessionStorage.getItem('abrin_vid') || '';
      } catch {}
      if (prevVid) send({ vid: prevVid, dwell_ms: dwell });
    }
    enteredAt = now;
    lastPath = path;
    send({ path, ref: document.referrer || '' });
  } catch {
    // noop
  }
}
