/** @type {import('next').NextConfig} */
const nextConfig = {
  /*
   * Every page tells the browser to send only this site's origin in the
   * Referer header, never a path or a query, on every request it makes,
   * same-origin ones included. Without it the browser's default sends the
   * full page address with same-origin requests, and the analytics request
   * (`/_vercel/insights/view`) is one: `/paywall/success?session_id=…` or
   * `/retest/<id>` would ride along in its header even though its body is
   * scrubbed (`src/lib/analytics-scrub.ts`). Other sites see the bare origin,
   * as they did before. A page may set something stricter (`/unsubscribe`
   * sets no-referrer), never looser. Keep it strict-origin, not no-referrer:
   * that would make a form posted before the page's script loads send
   * `Origin: null`, which server actions can't read.
   * `src/lib/analytics-scrub.test.ts` checks this rule and that no page
   * loosens it (the config and the source, not a served response).
   */
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [{ key: "Referrer-Policy", value: "strict-origin" }],
      },
    ];
  },
};

export default nextConfig;
