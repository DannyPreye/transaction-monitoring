import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "Waterline", template: "%s · Waterline" },
  description: "Bank alert emails in. Balances, risks and clear explanations out.",
  robots: { index: false },
};
export const viewport: Viewport = { themeColor: "#0a2836" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
