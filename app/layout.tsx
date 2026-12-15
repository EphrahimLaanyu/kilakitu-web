import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "KilaKitu | Shop Smart, Live Better",
  description:
    "KilaKitu online storefront — browse products, manage your account, and place orders.",
  icons: {
    icon: "/favicon.png",
    shortcut: "/favicon.png",
    apple: "/favicon.png",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className="bg-slate-950 text-slate-100 antialiased selection:bg-amber-400 selection:text-slate-950">
        {children}
      </body>
    </html>
  );
}