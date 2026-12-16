import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  images: {
    domains: ["picsum.photos","res.cloudinary.com"], // Agrega el dominio aquí
  },
  async headers() {
    return [
      {
        // La pantalla de consentimiento OAuth nunca debe embeberse: un atacante
        // podría clickjackear el botón "Autorizar".
        source: "/oauth/:path*",
        headers: [
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
          { key: "Cache-Control", value: "no-store" },
          { key: "Referrer-Policy", value: "no-referrer" },
        ],
      },
    ];
  },
};

export default nextConfig;
