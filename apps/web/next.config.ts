import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  turbopack: {
    root: "../../",
  },
  // Security headers applied to every response from the server.
  // These tell the browser how to handle the site's content safely.
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: [
          // Prevent the site from being embedded in an iframe on another site (clickjacking protection)
          { key: "X-Frame-Options", value: "SAMEORIGIN" },
          // Stop the browser from guessing a file's type, which prevents certain injection attacks
          { key: "X-Content-Type-Options", value: "nosniff" },
          // Control how much referrer info is sent when a user clicks a link to another site
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          // Disable browser features this site doesn't use (camera, microphone, location, etc.)
          {
            key: "Permissions-Policy",
            value: "camera=(), microphone=(), geolocation=(), payment=(), usb=()",
          },
          // Prevent DNS prefetching, which can leak which external resources the page loads
          { key: "X-DNS-Prefetch-Control", value: "off" },
          // Content Security Policy: tells the browser exactly what sources are allowed to load
          // 'unsafe-inline' is required for Tailwind CSS and Next.js internals
          {
            key: "Content-Security-Policy",
            value: [
              "default-src 'self'",
              "script-src 'self' 'unsafe-inline' 'unsafe-eval'",
              "style-src 'self' 'unsafe-inline'",
              "font-src 'self' https://fonts.gstatic.com",
              "img-src 'self' data: https:",
              "connect-src 'self'",
              "frame-src 'none'",
              "object-src 'none'",
              "base-uri 'self'",
              "form-action 'self'",
            ].join("; "),
          },
        ],
      },
    ];
  },
};

export default nextConfig;
